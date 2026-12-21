//! 系统托盘：菜单（显示主窗口 / 播放控制 / 退出）与「关闭到托盘」状态。
//!
//! 托盘里的播放控制不直接操作播放器，而是 emit `tray_action` 给前端，
//! 复用 playerStore 的既有逻辑（尊重当前队列、播放模式、历史统计）。

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager};

pub const TRAY_ID: &str = "main-tray";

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
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn emit_action(app: &AppHandle, action: &str) {
    let _ = app.emit("tray_action", serde_json::json!({ "action": action }));
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray-show", "显示主窗口", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let toggle_item = MenuItem::with_id(app, "tray-toggle", "播放 / 暂停", true, None::<&str>)?;
    let prev_item = MenuItem::with_id(app, "tray-previous", "上一首", true, None::<&str>)?;
    let next_item = MenuItem::with_id(app, "tray-next", "下一首", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray-quit", "退出 JlocalMusic", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &sep1,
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
