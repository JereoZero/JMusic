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
/// Windows 托盘右键菜单的菜单句柄持有者，供自定义弹窗定位复用同一份菜单和事件链
#[cfg(target_os = "windows")]
static TRAY_MENU: OnceLock<Mutex<Menu<tauri::Wry>>> = OnceLock::new();

/// Windows 托盘右键菜单：原生 TrackPopupMenu 以光标为基准且不带 `TPM_WORKAREA`，
/// 光标位于任务栏托盘图标上时，菜单最下面几项会被任务栏盖住。
/// 这里改为以光标所在显示器的工作区底边（任务栏上沿）作为菜单底边，
/// 让整个菜单悬浮在任务栏上方。
#[cfg(target_os = "windows")]
mod windows_tray_menu {
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, PostMessageW, SetForegroundWindow, TrackPopupMenu, HMENU, TPM_BOTTOMALIGN,
        TPM_LEFTALIGN, TPM_RIGHTBUTTON, TPM_WORKAREA, WM_NULL,
    };

    pub fn popup_above_taskbar(tray_hwnd: isize, hmenu: isize) {
        unsafe {
            let mut cursor = POINT::default();
            if GetCursorPos(&mut cursor).is_err() {
                return;
            }
            let monitor = MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            let bottom = if GetMonitorInfoW(monitor, &mut info).as_bool() {
                info.rcWork.bottom
            } else {
                cursor.y
            };
            let hwnd = HWND(tray_hwnd as *mut core::ffi::c_void);
            let hmenu = HMENU(hmenu as *mut core::ffi::c_void);
            // 前台窗口 + WM_NULL 让菜单在点击别处时正常收起。
            let _ = SetForegroundWindow(hwnd);
            let _ = TrackPopupMenu(
                hmenu,
                TPM_BOTTOMALIGN | TPM_LEFTALIGN | TPM_WORKAREA | TPM_RIGHTBUTTON,
                cursor.x,
                bottom,
                Some(0),
                hwnd,
                None,
            );
            let _ = PostMessageW(Some(hwnd), WM_NULL, WPARAM(0), LPARAM(0));
        }
    }
}

/// 用同一份托盘菜单在任务栏上方弹出；不传 `TPM_RETURNCMD`，菜单命令仍走
/// muda 的菜单 subclass → Tauri `on_menu_event`，与系统原先的菜单事件链一致。
#[cfg(target_os = "windows")]
fn show_tray_menu_above_taskbar(tray: &tauri::tray::TrayIcon<tauri::Wry>) {
    let Some(menu) = TRAY_MENU.get() else {
        return;
    };
    let Ok(guard) = menu.lock() else {
        return;
    };
    let Ok(hmenu) = tauri::menu::ContextMenu::hpopupmenu(&*guard) else {
        return;
    };
    drop(guard);
    let _ = tray.with_inner_tray_icon(move |inner| {
        windows_tray_menu::popup_above_taskbar(inner.window_handle() as isize, hmenu);
    });
}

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

#[cfg(any(target_os = "windows", target_os = "macos"))]
fn is_tray_left_click_release(
    button: tauri::tray::MouseButton,
    button_state: tauri::tray::MouseButtonState,
) -> bool {
    matches!(
        (button, button_state),
        (
            tauri::tray::MouseButton::Left,
            tauri::tray::MouseButtonState::Up
        )
    )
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
    #[cfg(target_os = "windows")]
    {
        let _ = TRAY_MENU.set(Mutex::new(menu.clone()));
    }

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("JlocalMusic")
        // 左键不弹菜单，直接显示主窗口（由下方事件回调处理）；右键菜单保持：
        // macOS 走 tray-icon 默认菜单，Windows 走自定义定位弹出。
        .show_menu_on_left_click(false)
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
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        builder = builder.on_tray_icon_event(|tray, event| {
            if let tauri::tray::TrayIconEvent::Click {
                button,
                button_state,
                ..
            } = event
            {
                if is_tray_left_click_release(button, button_state) {
                    show_main_window(tray.app_handle());
                    return;
                }
                #[cfg(target_os = "windows")]
                if matches!(
                    (button, button_state),
                    (
                        tauri::tray::MouseButton::Right,
                        tauri::tray::MouseButtonState::Up
                    )
                ) {
                    show_tray_menu_above_taskbar(tray);
                }
                #[cfg(not(target_os = "windows"))]
                let _ = (button, button_state);
            }
        });
    }

    // 托盘图标使用圆角透明底版本（64×64，适配 Retina 18pt 菜单栏高度）
    if let Ok(icon) = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-rounded.png")) {
        builder = builder.icon(icon);
    }

    match builder.build(app) {
        Ok(tray) => {
            #[cfg(target_os = "windows")]
            {
                // 关闭 tray-icon 自带的右键弹菜单（无 TPM_WORKAREA），改由上面的回调定位。
                let _ = tray.with_inner_tray_icon(|inner| {
                    inner.set_show_menu_on_right_click(false);
                });
            }
            #[cfg(not(target_os = "windows"))]
            let _ = tray;
            Ok(())
        }
        Err(e) => {
            tracing::warn!("Tray icon init failed: {e}");
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    #[test]
    fn tray_left_click_release_only_shows_window_on_left_up() {
        use tauri::tray::{MouseButton, MouseButtonState};

        assert!(super::is_tray_left_click_release(
            MouseButton::Left,
            MouseButtonState::Up
        ));
        assert!(!super::is_tray_left_click_release(
            MouseButton::Left,
            MouseButtonState::Down
        ));
        assert!(!super::is_tray_left_click_release(
            MouseButton::Right,
            MouseButtonState::Up
        ));
    }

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
