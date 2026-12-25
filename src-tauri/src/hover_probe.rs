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

/// 上一帧的状态，用来去重——坐标和窗口尺寸都没变就不重复发事件。
///
/// 窗口尺寸必须计入去重键：前端用 `view_width / window.innerWidth` 换算页面缩放，
/// 窗口缩放后即使光标相对位置恰好相同，也要重新推送让前端重算 zoom 与命中元素。
#[derive(Clone, Copy, PartialEq)]
struct LastState {
    active: bool,
    x: f64,
    y: f64,
    inside: bool,
    view_width: f64,
    view_height: f64,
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

/// 读取 WindowServer 记录的真实窗口宽高及在屏状态。
///
/// 台前调度把窗口收进侧边缩略图时，AppKit 的 `NSWindow.frame` 仍停留在原桌面位置和原尺寸，
/// 但 WindowServer 里这个窗口的 `kCGWindowBounds` 会缩小成缩略图尺寸（且可能移到屏幕边缘）。
/// 返回 `None` 表示查询不到窗口信息，此时按“几何一致”保守处理，避免误伤普通非聚焦窗口。
fn window_server_metrics(ns_window: *mut AnyObject) -> Option<(f64, f64, bool)> {
    use core_foundation::base::{CFType, TCFType};
    use core_foundation::boolean::CFBoolean;
    use core_foundation::dictionary::CFDictionary;
    use core_foundation::number::CFNumber;
    use core_foundation::string::CFString;
    use core_graphics::window::{copy_window_info, kCGWindowListOptionIncludingWindow};

    let window_number: isize = unsafe { msg_send![ns_window, windowNumber] };
    if window_number <= 0 {
        return None;
    }

    let list = copy_window_info(kCGWindowListOptionIncludingWindow, window_number as u32)?;
    let entry_ptr = *list.get(0)?;
    let entry = unsafe { CFType::wrap_under_get_rule(entry_ptr as *const _) };
    let info =
        entry.downcast::<CFDictionary<*const std::ffi::c_void, *const std::ffi::c_void>>()?;

    let bounds_key = CFString::new("kCGWindowBounds");
    let bounds_ptr = *info.find(bounds_key.as_CFTypeRef())?;
    let bounds_obj = unsafe { CFType::wrap_under_get_rule(bounds_ptr as *const _) };
    let bounds =
        bounds_obj.downcast::<CFDictionary<*const std::ffi::c_void, *const std::ffi::c_void>>()?;

    let read_f64 = |key: &str| -> Option<f64> {
        let cf_key = CFString::new(key);
        let item_ptr = *bounds.find(cf_key.as_CFTypeRef())?;
        let item = unsafe { CFType::wrap_under_get_rule(item_ptr as *const _) };
        item.downcast::<CFNumber>().and_then(|n| n.to_f64())
    };

    let width = read_f64("Width")?;
    let height = read_f64("Height")?;

    let onscreen_key = CFString::new("kCGWindowIsOnscreen");
    let onscreen = info
        .find(onscreen_key.as_CFTypeRef())
        .map(|item_ptr| {
            let item = unsafe { CFType::wrap_under_get_rule(*item_ptr as *const _) };
            if let Some(flag) = item.downcast::<CFBoolean>() {
                return bool::from(flag);
            }
            item.downcast::<CFNumber>()
                .and_then(|n| n.to_f64())
                .map(|v| v != 0.0)
                .unwrap_or(true)
        })
        .unwrap_or(true);

    Some((width, height, onscreen))
}

fn geometry_matches(
    window_width: f64,
    window_height: f64,
    onscreen: bool,
    frame_width: f64,
    frame_height: f64,
) -> bool {
    if !onscreen {
        return false;
    }
    const TOLERANCE: f64 = 4.0;
    (window_width - frame_width).abs() <= TOLERANCE
        && (window_height - frame_height).abs() <= TOLERANCE
}

/// AppKit `NSWindow.frame` 与 WindowServer 实际显示的窗口几何是否一致。
/// 台前调度缩略图、窗口被系统缩放/收起、或 WindowServer 已标记窗口不在屏时返回 `false`，
/// 此时不应再根据 frame 合成 hover。
fn window_geometry_matches(ns_window: *mut AnyObject, frame: NSRect) -> bool {
    let Some((width, height, onscreen)) = window_server_metrics(ns_window) else {
        return true;
    };
    geometry_matches(width, height, onscreen, frame.size.width, frame.size.height)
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
                    view_width: 0.0,
                    view_height: 0.0,
                },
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

        // 台前调度把窗口收进侧边缩略图时，AppKit 的 NSWindow.frame 仍停在原位置
        // （AX / frame 还是完整窗口尺寸），但 WindowServer 实际显示的 CGWindow bounds
        // 已缩放并移到侧边栏。若继续按 frame 换算坐标，鼠标扫过窗口原来的位置就会在
        // 隐藏的列表里合成 hover（歌曲行高亮 / 歌词列表滚动等）。
        // 两者宽高不一致或 WindowServer 标记为不在屏时，不合成任何 hover。
        if !window_geometry_matches(ns_window, frame) {
            emit_if_changed(
                app,
                LastState {
                    active: false,
                    x: 0.0,
                    y: 0.0,
                    inside: false,
                    view_width,
                    view_height,
                },
            );
            return;
        }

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
                    view_width,
                    view_height,
                },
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
                view_width,
                view_height,
            },
        );
    }
}

fn state_changed(previous: Option<&LastState>, next: &LastState) -> bool {
    previous != Some(next)
}

fn emit_if_changed(app: &AppHandle, state: LastState) {
    let mut last = match LAST.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    if !state_changed(last.as_ref(), &state) {
        return;
    }
    *last = Some(state);
    drop(last);

    let payload = CursorProbe {
        x: state.x,
        y: state.y,
        inside: state.inside,
        active: state.active,
        view_width: state.view_width,
        view_height: state.view_height,
    };
    if let Err(e) = app.emit(EVENT_NAME, payload) {
        tracing::warn!("failed to emit cursor probe: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::{geometry_matches, state_changed, LastState};

    #[test]
    fn normal_visible_window_matches_appkit_frame() {
        assert!(geometry_matches(1197.0, 750.0, true, 1197.0, 750.0));
        assert!(geometry_matches(1199.0, 748.0, true, 1197.0, 750.0));
    }

    #[test]
    fn stage_manager_thumbnail_does_not_match_full_frame() {
        // 台前调度侧边缩略图：WindowServer 66x97，AppKit frame 仍为 1197x750。
        assert!(!geometry_matches(66.0, 97.0, true, 1197.0, 750.0));
    }

    #[test]
    fn offscreen_window_never_matches() {
        assert!(!geometry_matches(1197.0, 750.0, false, 1197.0, 750.0));
    }

    #[test]
    fn dedupe_key_includes_view_dimensions() {
        let base = LastState {
            active: false,
            x: 120.5,
            y: 80.25,
            inside: true,
            view_width: 1197.0,
            view_height: 750.0,
        };
        assert!(!state_changed(Some(&base), &base));
        // 光标坐标不变、仅窗口尺寸变化（缩放窗口）时必须重新推送，前端才能重算缩放与命中元素
        let resized = LastState {
            view_width: 1000.0,
            ..base
        };
        assert!(state_changed(Some(&base), &resized));
        let resized_height = LastState {
            view_height: 640.0,
            ..base
        };
        assert!(state_changed(Some(&base), &resized_height));
        assert!(state_changed(None, &base));
    }
}
