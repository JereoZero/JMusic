//! 系统托盘 / 菜单栏：显示主窗口、最小化、隐藏、正在播放歌名、播放控制与退出。
//!
//! 托盘里的播放控制不直接操作播放器，而是 emit `tray_action` 给前端，
//! 复用 playerStore 的既有逻辑（尊重当前队列、播放模式、历史统计）。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager};

pub const TRAY_ID: &str = "main-tray";

/// 当前播放歌曲名（空字符串表示未在播放），供托盘与 macOS Dock 菜单共享
static NOW_PLAYING_TITLE: Mutex<String> = Mutex::new(String::new());
/// 托盘里的歌名菜单项，切歌时直接更新文本，无需重建整个托盘
static NOW_PLAYING_ITEM: OnceLock<Mutex<MenuItem<tauri::Wry>>> = OnceLock::new();

/// 菜单里显示的正在播放文案；没有歌曲时给出明确占位
pub fn now_playing_label() -> String {
    let title = NOW_PLAYING_TITLE
        .lock()
        .map(|value| value.trim().to_string())
        .unwrap_or_default();
    if title.is_empty() {
        "未在播放".to_string()
    } else {
        format!("正在播放：{title}")
    }
}

/// 前端切歌 / 恢复播放状态时同步歌名到托盘和 Dock 菜单
pub fn update_now_playing_title(title: &str) {
    let trimmed = title.trim();
    if let Ok(mut guard) = NOW_PLAYING_TITLE.lock() {
        *guard = trimmed.to_string();
    }
    let label = now_playing_label();
    if let Some(item) = NOW_PLAYING_ITEM.get() {
        if let Ok(guard) = item.lock() {
            let _ = guard.set_text(label);
        }
    }
}

pub struct TrayState {
    close_to_tray: AtomicBool,
}

impl TrayState {
    pub fn new(close_to_tray: bool) -> Self {
        Self {
            close_to_tray: AtomicBool::new(close_to_tray),
        }
    }

    pub fn close_to_tray(&self) -> bool {
        self.close_to_tray.load(Ordering::SeqCst)
    }

    pub fn set_close_to_tray(&self, enabled: bool) {
        self.close_to_tray.store(enabled, Ordering::SeqCst);
    }
}

pub fn show_main_window(app: &AppHandle) {
    // 应用被 Cmd+H 隐藏时先取消隐藏；最小化窗口再 deminiaturize / show / focus
    #[cfg(target_os = "macos")]
    let _ = app.show();
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn minimize_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.minimize();
    }
}

/// 隐藏主界面：macOS 走应用级隐藏（与系统「隐藏」一致），其他平台隐藏到托盘
pub fn hide_main_window(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let _ = app.hide();
    }
    #[cfg(not(target_os = "macos"))]
    {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.hide();
        }
    }
}

pub fn emit_action(app: &AppHandle, action: &str) {
    let _ = app.emit("tray_action", serde_json::json!({ "action": action }));
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray-show", "显示主窗口", true, None::<&str>)?;
    let minimize_item = MenuItem::with_id(app, "tray-minimize", "最小化", true, None::<&str>)?;
    let hide_item = MenuItem::with_id(app, "tray-hide", "隐藏", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let now_playing_item = MenuItem::with_id(
        app,
        "tray-now-playing",
        now_playing_label(),
        false,
        None::<&str>,
    )?;
    let toggle_item = MenuItem::with_id(app, "tray-toggle", "播放 / 暂停", true, None::<&str>)?;
    let prev_item = MenuItem::with_id(app, "tray-previous", "上一首", true, None::<&str>)?;
    let next_item = MenuItem::with_id(app, "tray-next", "下一首", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray-quit", "退出 JlocalMusic", true, None::<&str>)?;

    let _ = NOW_PLAYING_ITEM.set(Mutex::new(now_playing_item.clone()));
    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &minimize_item,
            &hide_item,
            &sep1,
            &now_playing_item,
            &toggle_item,
            &prev_item,
            &next_item,
            &sep2,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("JlocalMusic")
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-show" => show_main_window(app),
            "tray-minimize" => minimize_main_window(app),
            "tray-hide" => hide_main_window(app),
            "tray-toggle" => emit_action(app, "toggle"),
            "tray-previous" => emit_action(app, "previous"),
            "tray-next" => emit_action(app, "next"),
            "tray-quit" => {
                app.exit(0);
            }
            _ => {}
        });

    // 托盘图标使用圆角透明底版本（64×64，适配 Retina 18pt 菜单栏高度）
    if let Ok(icon) = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-rounded.png")) {
        builder = builder.icon(icon);
    }

    match builder.build(app) {
        Ok(_) => Ok(()),
        Err(e) => {
            tracing::warn!("Tray icon init failed: {e}");
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn tray_icon_asset_is_valid_rounded_png() {
        let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-rounded.png"))
            .expect("tray-rounded.png should decode");
        assert_eq!(icon.width(), 64);
        assert_eq!(icon.height(), 64);
        // 四角像素必须完全透明，中心保持不透明
        assert_eq!(icon.rgba()[3], 0);
        let center = (32 * 64 + 32) * 4;
        assert_eq!(icon.rgba()[center + 3], 255);
    }
}
