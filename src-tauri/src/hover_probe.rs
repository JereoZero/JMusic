//! 未聚焦窗口的 hover 探测（仅 macOS）。
//!
//! WKWebView 在窗口不是 key window 时不会派发 mousemove / mouseover
//! （Apple FB9961727，无开关可关），表现为「必须先点一下软件，按钮才有反应」。
//!
//! 这里在后台线程按固定节奏把系统光标位置换算成 webview 内的坐标，通过
//! `cursor-probe` 事件推给前端，由前端合成 hover 状态（见
//! `src/hooks/useCursorProbe.ts`）。
//!
//! 只在应用处于**非激活**状态时工作：窗口一旦成为 key window，WKWebView
//! 自己就能正常派发事件，此时再合成反而会与原生事件打架。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use objc2::class;
use objc2::msg_send;
use objc2::runtime::AnyObject;
use objc2_foundation::{NSPoint, NSRect};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

/// 约 30Hz：够撑起顺滑的 hover 反馈，又不至于让主线程忙不过来。
const POLL_INTERVAL: Duration = Duration::from_millis(32);

const EVENT_NAME: &str = "cursor-probe";

/// 上一帧的状态，用来去重——坐标没变就不重复发事件。
#[derive(Clone, Copy, PartialEq)]
struct LastState {
    active: bool,
    x: f64,
    y: f64,
    inside: bool,
}

static LAST: Mutex<Option<LastState>> = Mutex::new(None);

/// 主线程是否还在处理上一帧。避免主线程繁忙时事件堆积。
static PENDING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy, Serialize)]
pub struct CursorProbe {
    /// 光标在 webview 内的横坐标（AppKit point，未除以 webview 缩放）
    x: f64,
    /// 同上，纵坐标以左上为原点（CSS 习惯）
    y: f64,
    /// 光标是否落在 webview 矩形内
    inside: bool,
    /// 应用是否处于激活状态。为 true 时前端必须清掉所有合成 hover
    active: bool,
    /// webview 矩形宽度（AppKit point），前端据此换算页面缩放
    view_width: f64,
    /// webview 矩形高度
    view_height: f64,
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(POLL_INTERVAL);

        if PENDING.swap(true, Ordering::SeqCst) {
            continue;
        }

        let handle = app.clone();
        if let Err(e) = app.run_on_main_thread(move || {
            PENDING.store(false, Ordering::SeqCst);
            probe_once(&handle);
        }) {
            PENDING.store(false, Ordering::SeqCst);
            tracing::warn!("cursor probe dispatch failed: {e}");
        }
    });
}

fn probe_once(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(ns_window) = window.ns_window() else {
        return;
    };
    let ns_window = ns_window as *mut AnyObject;

    // SAFETY: 全部 AppKit 调用都在主线程执行（run_on_main_thread），
    // 且只在拿到非空对象指针后继续。
    unsafe {
        let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        if ns_app.is_null() {
            return;
        }
        let active: bool = msg_send![ns_app, isActive];

        // 激活状态下 webview 自己派发事件，只需要通知前端清理残留的合成 hover
        if active {
            emit_if_changed(
                app,
                LastState {
                    active: true,
                    x: 0.0,
                    y: 0.0,
                    inside: false,
                },
                0.0,
                0.0,
            );
            return;
        }

        let content: *mut AnyObject = msg_send![ns_window, contentView];
        if content.is_null() {
            return;
        }
        let bounds: NSRect = msg_send![content, bounds];
        let view_width = bounds.size.width;
        let view_height = bounds.size.height;
        if view_width <= 0.0 || view_height <= 0.0 {
            return;
        }

        // 系统光标位置：屏幕坐标系（主屏左下为原点），与 window.frame 同一套坐标
        let location: NSPoint = msg_send![class!(NSEvent), mouseLocation];
        let frame: NSRect = msg_send![ns_window, frame];
        let in_frame = location.x >= frame.origin.x
            && location.x <= frame.origin.x + frame.size.width
            && location.y >= frame.origin.y
            && location.y <= frame.origin.y + frame.size.height;

        if !in_frame {
            emit_if_changed(
                app,
                LastState {
                    active: false,
                    x: 0.0,
                    y: 0.0,
                    inside: false,
                },
                view_width,
                view_height,
            );
            return;
        }

        let in_window: NSPoint = msg_send![ns_window, convertPointFromScreen: location];
        let null: *mut AnyObject = std::ptr::null_mut();
        let in_content: NSPoint = msg_send![content, convertPoint: in_window, fromView: null];

        // contentView 未翻转时原点在左下，需要翻成 CSS 的左上原点
        let flipped: bool = msg_send![content, isFlipped];
        let x = in_content.x;
        let y = if flipped {
            in_content.y
        } else {
            view_height - in_content.y
        };
        let inside = x >= 0.0 && y >= 0.0 && x <= view_width && y <= view_height;

        emit_if_changed(
            app,
            LastState {
                active: false,
                x,
                y,
                inside,
            },
            view_width,
            view_height,
        );
    }
}

fn emit_if_changed(app: &AppHandle, state: LastState, view_width: f64, view_height: f64) {
    let mut last = match LAST.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    if *last == Some(state) {
        return;
    }
    *last = Some(state);
    drop(last);

    let payload = CursorProbe {
        x: state.x,
        y: state.y,
        inside: state.inside,
        active: state.active,
        view_width,
        view_height,
    };
    if let Err(e) = app.emit(EVENT_NAME, payload) {
        tracing::warn!("failed to emit cursor probe: {e}");
    }
}
