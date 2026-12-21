//! macOS 窗口缩放状态自检。
//!
//! 背景（macOS 27.3 实测）：
//! 旧实现曾在 mini 模式调用 `NSWindow.setContentAspectRatio` 锁定 / 解除 1:1 比例。
//! AppKit 在设置宽高比时会把 `NSWindow.resizeIncrements` 从 (1, 1) 改成 (0, 0)，
//! 而用 `NSZeroSize` 解除宽高比并不会把它恢复。之后用户拖动窗口边缘时，
//! `_resizeChangedForDirectTouch` 用 (0, 0) 的 increments 计算新 frame，得到 NaN，
//! `-[NSWindow _reallySetFrame:]` 抛 `NSInternalInconsistencyException`，
//! 表现为窗口怎么拖都无法放大缩小，只能重启应用。
//!
//! 现在源码已不再调用宽高比 API，mini 模式改用 resize 事件 + setSize 保持正方形；
//! 这里再加一层零成本的兜底：启动时与每次 mini 切换后检查 `resizeIncrements`，
//! 只要发现非正数 / 非有限值就恢复成 (1, 1)，无需用户重启即可自愈。

use std::time::Duration;
use tauri::Manager;

/// 判断 AppKit 的 resizeIncrements 是否已损坏（<= 0 或 NaN / Inf）。
/// 正常窗口初始值为 (1, 1)；一旦变成 (0, 0)，系统拖拽缩放会算出 NaN frame。
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn resize_increments_invalid(width: f64, height: f64) -> bool {
    !width.is_finite() || !height.is_finite() || width <= 0.0 || height <= 0.0
}

/// 在 macOS 主线程上修复 NSWindow 的 resizeIncrements。
///
/// # Safety
/// 必须在主线程调用，且 `ns_window` 必须是有效的 NSWindow 指针。
#[cfg(target_os = "macos")]
unsafe fn repair_ns_window_resize_increments(ns_window: *mut std::ffi::c_void) -> bool {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSSize;

    if ns_window.is_null() {
        return false;
    }
    let ns_window = ns_window as *mut AnyObject;
    let increments: NSSize = msg_send![ns_window, resizeIncrements];
    if !resize_increments_invalid(increments.width, increments.height) {
        return false;
    }

    let one = NSSize {
        width: 1.0,
        height: 1.0,
    };
    let _: () = msg_send![ns_window, setResizeIncrements: one];
    let after: NSSize = msg_send![ns_window, resizeIncrements];
    tracing::warn!(
        "Detected invalid NSWindow.resizeIncrements ({}, {}), restored to ({}, {})",
        increments.width,
        increments.height,
        after.width,
        after.height
    );
    true
}

/// 启动时（主线程）自检一次；仅 macOS 生效，其他平台为空操作。
#[cfg(target_os = "macos")]
pub fn repair_on_startup(window: &tauri::WebviewWindow) {
    if let Ok(ns_window) = window.ns_window() {
        // SAFETY: setup 钩子在主线程执行，ns_window 来自当前窗口。
        unsafe {
            repair_ns_window_resize_increments(ns_window);
        }
    }
}

/// 前端在启动与每次 mini 模式切换后调用：检查并修复窗口缩放状态。
/// 返回值：是否实际执行过修复（无需修复 / 非 macOS 返回 false）。
#[tauri::command]
pub async fn ensure_window_resizable_state(app: tauri::AppHandle) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let Some(window) = app.get_webview_window("main") else {
            return Ok(false);
        };
        let ns_window = window.ns_window().map_err(|e| e.to_string())? as usize;
        let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
        window
            .run_on_main_thread(move || {
                // SAFETY: run_on_main_thread 保证在主线程执行；指针来自当前窗口。
                let healed = unsafe {
                    repair_ns_window_resize_increments(ns_window as *mut std::ffi::c_void)
                };
                let _ = tx.send(healed);
            })
            .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Ok(false)
    }
}

/// 全屏退出轮询：最多等待 4 秒（80 × 50ms），覆盖 macOS 原生全屏退出动画。
const FULLSCREEN_EXIT_POLL_ATTEMPTS: u32 = 80;
const FULLSCREEN_EXIT_POLL_MS: u64 = 50;
/// macOS 退出原生全屏后还会切 Space / 重排窗口 frame，额外等一小段再让前端改尺寸。
const FULLSCREEN_EXIT_SETTLE_MS: u64 = 180;
/// 最大化退出轮询与落定等待（Windows 最大化时直接 setSize 会出现尺寸不生效 / 残影）。
const MAXIMIZE_EXIT_POLL_ATTEMPTS: u32 = 20;
const MAXIMIZE_EXIT_POLL_MS: u64 = 30;
const MAXIMIZE_EXIT_SETTLE_MS: u64 = 60;

/// 查询窗口当前是否处于系统全屏或最大化状态。
/// mini 模式不支持全屏：前端在 mini 期间监测到 true 会立即切回正常模式。
#[tauri::command]
pub async fn is_window_fullscreen_or_maximized(app: tauri::AppHandle) -> Result<bool, String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(false);
    };
    Ok(window.is_fullscreen().unwrap_or(false) || window.is_maximized().unwrap_or(false))
}

/// 进入 mini 模式前准备窗口（macOS / Windows / Linux 通用）：
/// 1. 如果处于系统全屏（macOS 原生全屏 / Windows setFullscreen），先退出全屏并等待系统完成切换；
/// 2. 如果窗口处于最大化（Windows Win+↑ / macOS 缩放），先还原；
/// 3. 等窗口 frame 稳定后再返回，前端随后才读取 innerSize / 关闭 resizable / setSize。
///
/// 背景：全屏或最大化状态下直接 `setSize(320×320)` 在 macOS 会与全屏 Space 动画冲突，
/// 在 Windows 会被最大化状态吞掉或留下错误 frame，进入 mini 后出现窗口尺寸错乱 / 白屏。
/// 返回值：是否真的退出了全屏或最大化（便于前端日志与测试观察）。
#[tauri::command]
pub async fn prepare_mini_window(app: tauri::AppHandle) -> Result<bool, String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(false);
    };
    let mut changed = false;

    if window.is_fullscreen().unwrap_or(false) {
        window
            .set_fullscreen(false)
            .map_err(|e| format!("退出全屏失败: {e}"))?;
        changed = true;
        for _ in 0..FULLSCREEN_EXIT_POLL_ATTEMPTS {
            tokio::time::sleep(Duration::from_millis(FULLSCREEN_EXIT_POLL_MS)).await;
            if !window.is_fullscreen().unwrap_or(false) {
                break;
            }
        }
        if window.is_fullscreen().unwrap_or(false) {
            // 动画被系统打断时再补一次退出请求，尽量不让后续 resize 发生在全屏态
            let _ = window.set_fullscreen(false);
            tokio::time::sleep(Duration::from_millis(FULLSCREEN_EXIT_SETTLE_MS)).await;
        } else {
            tokio::time::sleep(Duration::from_millis(FULLSCREEN_EXIT_SETTLE_MS)).await;
        }
    }

    if window.is_maximized().unwrap_or(false) {
        window
            .unmaximize()
            .map_err(|e| format!("退出最大化失败: {e}"))?;
        changed = true;
        for _ in 0..MAXIMIZE_EXIT_POLL_ATTEMPTS {
            tokio::time::sleep(Duration::from_millis(MAXIMIZE_EXIT_POLL_MS)).await;
            if !window.is_maximized().unwrap_or(false) {
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(MAXIMIZE_EXIT_SETTLE_MS)).await;
    }

    if changed {
        tracing::info!("Prepared main window (exited fullscreen/maximized)");
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::resize_increments_invalid;

    #[test]
    fn normal_resize_increments_are_valid() {
        assert!(!resize_increments_invalid(1.0, 1.0));
        assert!(!resize_increments_invalid(2.0, 2.0));
    }

    #[test]
    fn mini_prepare_wait_bounds_are_bounded() {
        // 轮询必须有上限，避免窗口状态异常时永久卡住进入 mini 流程
        assert!(
            super::FULLSCREEN_EXIT_POLL_ATTEMPTS * super::FULLSCREEN_EXIT_POLL_MS as u32 <= 5000
        );
        assert!(super::MAXIMIZE_EXIT_POLL_ATTEMPTS * super::MAXIMIZE_EXIT_POLL_MS as u32 <= 1000);
    }

    #[test]
    fn zero_or_non_finite_resize_increments_are_detected() {
        // AppKit 设置 contentAspectRatio 后遗留的损坏值
        assert!(resize_increments_invalid(0.0, 0.0));
        assert!(resize_increments_invalid(0.0, 1.0));
        assert!(resize_increments_invalid(1.0, -1.0));
        assert!(resize_increments_invalid(f64::NAN, 1.0));
        assert!(resize_increments_invalid(1.0, f64::INFINITY));
    }
}
