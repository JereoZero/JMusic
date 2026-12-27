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

#[cfg(target_os = "windows")]
unsafe fn set_windows_mini_blur_behind(
    hwnd_raw: *mut core::ffi::c_void,
    active: bool,
) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmEnableBlurBehindWindow, DWM_BB_BLURREGION, DWM_BB_ENABLE, DWM_BLURBEHIND,
    };
    use windows::Win32::Graphics::Gdi::{CreateRectRgn, DeleteObject, HGDIOBJ};

    let hwnd = HWND(hwnd_raw);
    unsafe {
        if active {
            // 空模糊区域 = 窗口底色完全透明；页面里专辑框自身的圆角就是可见外边缘，
            // 不会再被系统窗口的 1px 外框 / 默认圆角切出第二层边缘。
            let region = CreateRectRgn(0, 0, -1, -1);
            if region.0.is_null() {
                return Err("创建 Windows mini 透明区域失败".to_string());
            }
            let blur = DWM_BLURBEHIND {
                dwFlags: DWM_BB_ENABLE | DWM_BB_BLURREGION,
                fEnable: true.into(),
                hRgnBlur: region,
                fTransitionOnMaximized: false.into(),
            };
            let result = DwmEnableBlurBehindWindow(hwnd, &blur)
                .map_err(|e| format!("启用 Windows mini 透明表面失败: {e}"));
            let _ = DeleteObject(HGDIOBJ(region.0));
            result
        } else {
            let blur = DWM_BLURBEHIND {
                dwFlags: DWM_BB_ENABLE,
                fEnable: false.into(),
                ..Default::default()
            };
            DwmEnableBlurBehindWindow(hwnd, &blur)
                .map_err(|e| format!("关闭 Windows mini 透明表面失败: {e}"))
        }
    }
}

/// 关闭 Windows 11 系统背景材质（DWM 整窗亚克力 / Mica / Tabbed）。
///
/// 系统背景材质由 DWM 绘制在整个窗口矩形上，不会跟随页面里的圆角卡片形状：
/// 一旦开启，专辑框与队列卡片之间的透明间隙、卡片四角之外的透明区域都会被
/// 涂满磨砂底，视觉上两块卡片会粘成一块矩形，外轮廓还会露出四个直角尖角。
/// 因此 mini 窗口始终使用 DWM 空模糊区实现纯透明表面，队列卡片的玻璃观感完全
/// 由页面 CSS 的半透明表面负责。Windows 10 不支持该属性时返回错误，这里忽略即可。
#[cfg(target_os = "windows")]
unsafe fn ensure_windows_mini_system_backdrop_disabled(hwnd_raw: *mut core::ffi::c_void) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMSBT_NONE, DWMWA_SYSTEMBACKDROP_TYPE,
    };

    let value = DWMSBT_NONE;
    let hwnd = HWND(hwnd_raw);
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            &value as *const _ as *const core::ffi::c_void,
            std::mem::size_of_val(&value) as u32,
        );
    }
}

/// 为 Windows Mini 右键弹窗裁剪圆角窗口区域 + 整窗 Acrylic。
///
/// Acrylic 由 DWM 绘制在整个窗口矩形上，会填满 24px 透明投影边距与面板四角之外；
/// `DwmEnableBlurBehindWindow` 的 hRgnBlur 在 Windows 11 上只负责透明而不提供模糊。
/// 因此这里用 `SetWindowRgn` 把整个弹窗（含 Acrylic 背景）裁成与面板一致的圆角矩形，
/// 边距保持透明并可点穿，Acrylic 只出现在圆角面板内。
#[cfg(target_os = "windows")]
unsafe fn set_windows_popup_glass_region(
    hwnd_raw: *mut core::ffi::c_void,
    scale: f64,
    panel_width: f64,
    panel_height: f64,
    shadow_pad: f64,
    radius: f64,
) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn, HGDIOBJ};

    let pad = (shadow_pad * scale).round().max(0.0) as i32;
    let width = (panel_width * scale).round().max(1.0) as i32;
    let height = (panel_height * scale).round().max(1.0) as i32;
    // CreateRoundRectRgn 的椭圆宽高是圆角直径
    let diameter = (radius * 2.0 * scale).round().max(0.0) as i32;
    let hwnd = HWND(hwnd_raw);
    unsafe {
        let region = CreateRoundRectRgn(
            pad,
            pad,
            pad + width + 1,
            pad + height + 1,
            diameter,
            diameter,
        );
        if region.0.is_null() {
            return Err("创建 Mini 弹窗圆角区域失败".to_string());
        }
        // SetWindowRgn 成功后区域归系统所有，失败时由调用方释放
        if SetWindowRgn(hwnd, Some(region), true) == 0 {
            let _ = DeleteObject(HGDIOBJ(region.0));
            return Err("设置 Mini 弹窗圆角区域失败".to_string());
        }
        Ok(())
    }
}

#[tauri::command]
pub fn set_mini_popup_glass_region(
    window: tauri::WebviewWindow,
    panel_width: f64,
    panel_height: f64,
    shadow_pad: f64,
    radius: f64,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        let hwnd = window
            .hwnd()
            .map_err(|e| format!("获取 Mini 弹窗句柄失败: {e}"))?;
        unsafe {
            set_windows_popup_glass_region(
                hwnd.0,
                scale,
                panel_width,
                panel_height,
                shadow_pad,
                radius,
            )?;
        }
        // 设置窗口区域后重新应用 Acrylic，确认系统背景材质在圆角区域内继续绘制
        let effects = tauri::window::EffectsBuilder::new()
            .effect(tauri::window::Effect::Acrylic)
            .build();
        let _ = window.set_effects(effects);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, panel_width, panel_height, shadow_pad, radius);
        Ok(())
    }
}

/// Windows mini 窗口表面切换：
/// - 进入 mini：关闭系统无边框阴影（避免 Windows 额外画 1px 外框 + 系统圆角），
///   关闭系统背景材质并启用 DWM 空模糊区与 WebView2 透明背景，让专辑框 16px 圆角
///   直接成为窗口外边缘，队列卡片之间的 8px 间隙保持真正透明；
/// - 退出 mini：恢复系统阴影与不透明深色窗口底色，正常主窗口行为保持不变。
///
/// macOS / Linux 保留原有透明窗口实现，此命令为空操作。
#[tauri::command]
pub fn set_windows_mini_surface(app: tauri::AppHandle, active: bool) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };

    #[cfg(target_os = "windows")]
    {
        window
            .set_shadow(!active)
            .map_err(|e| format!("切换 Windows 窗口阴影失败: {e}"))?;
        let background = if active {
            // alpha=0 让 WebView2 透明；窗口层由 DWM blur behind 接管。
            tauri::window::Color(0, 0, 0, 0)
        } else {
            // 与界面深色底一致，避免退出 mini 恢复尺寸过渡帧露白。
            tauri::window::Color(9, 9, 11, 255)
        };
        window
            .set_background_color(Some(background))
            .map_err(|e| format!("切换 Windows 窗口背景失败: {e}"))?;
        let hwnd = window
            .hwnd()
            .map_err(|e| format!("获取主窗口句柄失败: {e}"))?;
        let hwnd_raw = hwnd.0;
        // DWM 调用需要在创建窗口的主线程上执行；同步 command 本身运行在主线程。
        // 先关掉可能遗留的系统背景材质，再切换透明/实体表面，避免整窗亚克力盖住圆角。
        unsafe { ensure_windows_mini_system_backdrop_disabled(hwnd_raw) };
        unsafe { set_windows_mini_blur_behind(hwnd_raw, active) }?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (&window, active);
    }

    Ok(())
}

/// macOS 主界面快速最大化 / 还原。
///
/// `tao` 的 `set_maximized` 在 macOS 上调用 `NSWindow.zoom:`，会走 AppKit 的缩放动画，
/// 在低功耗 Mac 上双击顶栏切换会显得慢半拍；这里直接 `setFrame:display:animate:NO`
/// 瞬间切到屏幕可用区域，并记录最大化前的普通 frame 以便还原。
#[cfg(target_os = "macos")]
mod macos_fast_zoom {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSRect;
    use std::ffi::c_void;
    use std::sync::Mutex;

    #[derive(Clone, Copy)]
    struct CustomZoom {
        normal_frame: NSRect,
        zoomed_frame: NSRect,
    }

    static CUSTOM_ZOOM: Mutex<Option<CustomZoom>> = Mutex::new(None);
    /// 屏幕坐标 / 标题栏边缘可能有 1px 取整误差
    const FRAME_TOLERANCE: f64 = 2.0;

    pub(super) fn frames_close(a: NSRect, b: NSRect) -> bool {
        (a.origin.x - b.origin.x).abs() <= FRAME_TOLERANCE
            && (a.origin.y - b.origin.y).abs() <= FRAME_TOLERANCE
            && (a.size.width - b.size.width).abs() <= FRAME_TOLERANCE
            && (a.size.height - b.size.height).abs() <= FRAME_TOLERANCE
    }

    unsafe fn screen_visible_frame(ns_window: *mut AnyObject) -> Option<NSRect> {
        let mut screen: *mut AnyObject = msg_send![ns_window, screen];
        if screen.is_null() {
            screen = msg_send![objc2::class!(NSScreen), mainScreen];
        }
        if screen.is_null() {
            return None;
        }
        let visible: NSRect = msg_send![screen, visibleFrame];
        Some(visible)
    }

    unsafe fn set_frame_without_animation(ns_window: *mut AnyObject, frame: NSRect) {
        let _: () = msg_send![ns_window, setFrame: frame, display: true, animate: false];
    }

    fn take_custom_zoom() -> Option<CustomZoom> {
        CUSTOM_ZOOM.lock().unwrap_or_else(|e| e.into_inner()).take()
    }

    /// 切换主窗口最大化 / 还原；macOS 不走原生 zoom 动画。
    pub unsafe fn toggle_fast(ns_window: *mut c_void) -> Result<(), String> {
        if ns_window.is_null() {
            return Err("主窗口 NSWindow 为空".to_string());
        }
        let ns_window = ns_window as *mut AnyObject;
        let Some(visible) = screen_visible_frame(ns_window) else {
            return Err("无法读取当前屏幕可用区域".to_string());
        };
        let frame: NSRect = msg_send![ns_window, frame];
        let native_zoomed: bool = msg_send![ns_window, isZoomed];

        // 原生绿灯缩放（用户点了交通灯）：继续交给 AppKit 处理，保证系统缩放状态一致
        if native_zoomed {
            take_custom_zoom();
            let nil: *mut AnyObject = std::ptr::null_mut();
            let _: () = msg_send![ns_window, zoom: nil];
            return Ok(());
        }

        // 上一次是快速最大化：直接还原到记录的普通 frame，不触发动画
        if let Some(custom) = take_custom_zoom() {
            if frames_close(frame, custom.zoomed_frame) {
                set_frame_without_animation(ns_window, custom.normal_frame);
                return Ok(());
            }
        }

        // 没有自定义记录但窗口已铺满屏幕：回退原生 zoom 处理
        if frames_close(frame, visible) {
            let nil: *mut AnyObject = std::ptr::null_mut();
            let _: () = msg_send![ns_window, zoom: nil];
            return Ok(());
        }

        let custom = CustomZoom {
            normal_frame: frame,
            zoomed_frame: visible,
        };
        *CUSTOM_ZOOM.lock().unwrap_or_else(|e| e.into_inner()) = Some(custom);
        set_frame_without_animation(ns_window, visible);
        Ok(())
    }

    /// 当前是否处于「自定义快速最大化」状态（需要与原生 window.is_maximized 一起判断）。
    pub unsafe fn is_custom_zoomed(ns_window: *mut c_void) -> bool {
        if ns_window.is_null() {
            return false;
        }
        let ns_window = ns_window as *mut AnyObject;
        let frame: NSRect = msg_send![ns_window, frame];
        let guard = CUSTOM_ZOOM.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .map(|custom| frames_close(frame, custom.zoomed_frame))
            .unwrap_or(false)
    }

    /// 进入 mini 前还原自定义最大化窗口；返回是否实际还原过。
    pub unsafe fn restore_custom_zoom(ns_window: *mut c_void) -> bool {
        if ns_window.is_null() {
            return false;
        }
        let ns_window = ns_window as *mut AnyObject;
        let frame: NSRect = msg_send![ns_window, frame];
        let mut guard = CUSTOM_ZOOM.lock().unwrap_or_else(|e| e.into_inner());
        let Some(custom) = guard.take() else {
            return false;
        };
        if !frames_close(frame, custom.zoomed_frame) {
            return false;
        }
        drop(guard);
        set_frame_without_animation(ns_window, custom.normal_frame);
        true
    }
}

#[cfg(target_os = "macos")]
async fn run_macos_window_main<T, F>(window: &tauri::WebviewWindow, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(*mut std::ffi::c_void) -> T + Send + 'static,
{
    let ns_window = window.ns_window().map_err(|e| e.to_string())? as usize;
    let (tx, rx) = tokio::sync::oneshot::channel();
    window
        .run_on_main_thread(move || {
            let result = f(ns_window as *mut std::ffi::c_void);
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())
}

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

/// 主界面最大化 / 还原：macOS 走无动画 `setFrame` 路径，避免 AppKit `zoom:` 动画拖慢顶栏双击；
/// 其他平台保持系统默认的最大化行为。
#[tauri::command]
pub async fn toggle_main_window_maximized_fast(app: tauri::AppHandle) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    #[cfg(target_os = "macos")]
    {
        if window.is_fullscreen().unwrap_or(false) {
            return Ok(());
        }
        return run_macos_window_main(&window, |ptr| unsafe { macos_fast_zoom::toggle_fast(ptr) })
            .await?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        if window.is_maximized().unwrap_or(false) {
            window.unmaximize().map_err(|e| e.to_string())
        } else {
            window.maximize().map_err(|e| e.to_string())
        }
    }
}

/// 查询窗口当前是否处于系统全屏或最大化状态。
/// mini 模式不支持全屏：前端在 mini 期间监测到 true 会立即切回正常模式。
#[tauri::command]
pub async fn is_window_fullscreen_or_maximized(app: tauri::AppHandle) -> Result<bool, String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(false);
    };
    if window.is_fullscreen().unwrap_or(false) || window.is_maximized().unwrap_or(false) {
        return Ok(true);
    }
    #[cfg(target_os = "macos")]
    {
        let custom_zoomed = run_macos_window_main(&window, |ptr| unsafe {
            macos_fast_zoom::is_custom_zoomed(ptr)
        })
        .await
        .unwrap_or(false);
        Ok(custom_zoomed)
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(false)
    }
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

    // macOS 自定义快速最大化不改变 NSWindow.isZoomed，需要先按记录的普通 frame 还原
    #[cfg(target_os = "macos")]
    {
        let restored_custom = run_macos_window_main(&window, |ptr| unsafe {
            macos_fast_zoom::restore_custom_zoom(ptr)
        })
        .await
        .unwrap_or(false);
        if restored_custom {
            changed = true;
            tokio::time::sleep(Duration::from_millis(MAXIMIZE_EXIT_SETTLE_MS)).await;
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

    #[cfg(target_os = "macos")]
    #[test]
    fn fast_zoom_frame_compare_tolerates_one_pixel_rounding() {
        use objc2_foundation::{NSPoint, NSRect, NSSize};

        let base = NSRect {
            origin: NSPoint { x: 0.0, y: 0.0 },
            size: NSSize {
                width: 1200.0,
                height: 800.0,
            },
        };
        let rounded = NSRect {
            origin: NSPoint { x: 1.0, y: 0.0 },
            size: NSSize {
                width: 1200.0,
                height: 800.0,
            },
        };
        let different = NSRect {
            origin: NSPoint { x: 4.0, y: 0.0 },
            size: NSSize {
                width: 1200.0,
                height: 800.0,
            },
        };
        assert!(super::macos_fast_zoom::frames_close(base, rounded));
        assert!(!super::macos_fast_zoom::frames_close(base, different));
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
