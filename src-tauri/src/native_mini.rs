//! macOS 原生 Mini 播放器桥接（SwiftUI dylib + C ABI）。
//!
//! 前端在进入 Mini 时推送 JSON 快照，Swift 侧用透明无边框 NSPanel 展示；
//! Swift 侧的用户动作（播放控制、seek、队列、右键菜单等）通过静态回调转成
//! Tauri 事件 `native_mini_action` 发回前端，仍由前端 playerStore / Mini 状态机
//! 执行，避免出现两套播放与窗口状态。
//!
//! 非 macOS 平台或 dylib 加载失败时全部命令安全空操作，前端据此回退 React Mini。

use serde::Serialize;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMiniStatus {
    pub supported: bool,
    pub available: bool,
    pub loaded: bool,
    pub error: Option<String>,
    pub abi_version: Option<i32>,
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::*;

    pub fn init(_app: &AppHandle) {}

    pub fn status() -> NativeMiniStatus {
        NativeMiniStatus {
            supported: false,
            available: false,
            loaded: false,
            error: Some("Windows 端不可用".to_string()),
            abi_version: None,
        }
    }

    pub async fn show(_app: AppHandle, _snapshot: serde_json::Value) -> Result<bool, String> {
        Ok(false)
    }

    pub async fn update(_app: AppHandle, _snapshot: serde_json::Value) -> Result<bool, String> {
        Ok(false)
    }

    pub async fn hide(_app: AppHandle) -> Result<bool, String> {
        Ok(false)
    }

    pub async fn reveal_main(_app: AppHandle) -> Result<bool, String> {
        Ok(false)
    }

    pub async fn progress(_app: AppHandle, _position: f64, _duration: f64) -> Result<bool, String> {
        Ok(false)
    }

    pub fn present_sync() -> bool {
        false
    }

    pub fn minimize_sync() -> bool {
        false
    }

    pub async fn minimize(_app: AppHandle) -> Result<bool, String> {
        Ok(false)
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::*;
    use block2::RcBlock;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use objc2_foundation::{NSRect, NSString};
    use std::ffi::{c_char, c_int, c_void, CStr, CString};
    use std::path::PathBuf;
    use std::sync::Mutex;
    use std::sync::OnceLock;
    use tauri::{Emitter, Manager};

    type InitFn = unsafe extern "C" fn(Option<extern "C" fn(*const c_char)>) -> c_int;
    type JsonFn = unsafe extern "C" fn(*const c_char) -> c_int;
    type HideFn = unsafe extern "C" fn() -> c_int;
    type ProgressFn = unsafe extern "C" fn(f64, f64) -> c_int;

    const ABI_VERSION: i32 = 4;

    struct LoadedLib {
        _handle: usize,
        abi_version: i32,
        show: JsonFn,
        update: JsonFn,
        progress: ProgressFn,
        hide: HideFn,
        present: HideFn,
        minimize: HideFn,
    }

    // dlopen 句柄与 C 函数指针只在主线程调用；静态共享是安全的。
    unsafe impl Send for LoadedLib {}
    unsafe impl Sync for LoadedLib {}

    static LIB: OnceLock<Result<LoadedLib, String>> = OnceLock::new();
    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

    extern "C" fn action_callback(payload: *const c_char) {
        if payload.is_null() {
            return;
        }
        let action = unsafe { CStr::from_ptr(payload) }
            .to_string_lossy()
            .into_owned();
        let mut value = serde_json::from_str::<serde_json::Value>(&action)
            .unwrap_or_else(|_| serde_json::json!({ "action": action }));
        // Swift 侧调试日志通过同一回调回传（不发给前端），用于补齐拖动/缩放等只能由原生侧观测的事件。
        if value.get("action").and_then(|v| v.as_str()) == Some("log") {
            if let Some(message) = value.get("message").and_then(|v| v.as_str()) {
                tracing::info!("macOS 原生 Mini: {message}");
            }
            return;
        }
        // 退出动作附带 Swift 面板 frame；这里补上进入 Mini 前记录的主窗 frame，
        // 让前端按 Mini 相对主窗的位置计算方向性展开锚点（两端均为 Cocoa 屏幕坐标）。
        if value.get("action").and_then(|v| v.as_str()) == Some("exit") {
            let saved = *MAIN_FRAME.lock().unwrap_or_else(|e| e.into_inner());
            if let (Some(frame), Some(object)) = (saved, value.as_object_mut()) {
                object
                    .entry("mainFrame".to_string())
                    .or_insert_with(|| frame_json(frame));
            }
        }
        tracing::info!("macOS 原生 Mini 动作: {action}");
        if let Some(app) = APP_HANDLE.get() {
            if let Err(err) = app.emit("native_mini_action", value) {
                tracing::warn!("发送 native_mini_action 失败: {err}");
            }
        }
    }

    fn dylib_candidates() -> Vec<PathBuf> {
        let mut candidates = Vec::new();
        if let Ok(custom) = std::env::var("JLOCAL_NATIVE_MINI_DYLIB") {
            if !custom.trim().is_empty() {
                candidates.push(PathBuf::from(custom));
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("libjlocal_native_mini.dylib"));
                candidates.push(dir.join("../libjlocal_native_mini.dylib"));
                // .app/Contents/MacOS/jlocal -> .app/Contents/Frameworks|Resources
                candidates.push(dir.join("../Frameworks/libjlocal_native_mini.dylib"));
                candidates.push(dir.join("../Resources/libjlocal_native_mini.dylib"));
            }
        }
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("native/macos/libjlocal_native_mini.dylib"),
        );
        candidates
    }

    unsafe fn load_symbol<T: Copy>(handle: *mut c_void, name: &[u8]) -> Result<T, String> {
        let symbol = libc::dlsym(handle, name.as_ptr() as *const c_char);
        if symbol.is_null() {
            let err = libc::dlerror();
            let detail = if err.is_null() {
                "symbol not found".to_string()
            } else {
                CStr::from_ptr(err).to_string_lossy().into_owned()
            };
            return Err(format!(
                "缺少符号 {}: {detail}",
                String::from_utf8_lossy(&name[..name.len().saturating_sub(1)])
            ));
        }
        Ok(std::mem::transmute_copy(&symbol))
    }

    fn load_library() -> Result<LoadedLib, String> {
        let candidates = dylib_candidates();
        let path = candidates
            .iter()
            .find(|path| path.is_file())
            .cloned()
            .ok_or_else(|| {
                let searched = candidates
                    .iter()
                    .map(|p| p.display().to_string())
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("未找到 libjlocal_native_mini.dylib（已查找: {searched}）")
            })?;
        let c_path = CString::new(path.to_string_lossy().as_bytes())
            .map_err(|e| format!("dylib 路径包含 NUL: {e}"))?;

        let handle = unsafe { libc::dlopen(c_path.as_ptr(), libc::RTLD_NOW | libc::RTLD_LOCAL) };
        if handle.is_null() {
            let detail = unsafe {
                let err = libc::dlerror();
                if err.is_null() {
                    "dlopen failed".to_string()
                } else {
                    CStr::from_ptr(err).to_string_lossy().into_owned()
                }
            };
            return Err(format!("加载 {} 失败: {detail}", path.display()));
        }

        let load = || -> Result<LoadedLib, String> {
            let abi: unsafe extern "C" fn() -> c_int =
                unsafe { load_symbol(handle, b"jlocal_native_mini_abi_version\0")? };
            let abi_version = unsafe { abi() };
            if abi_version != ABI_VERSION {
                return Err(format!(
                    "原生 Mini ABI 版本不匹配: 期望 {ABI_VERSION}，实际 {abi_version}"
                ));
            }
            let init: InitFn = unsafe { load_symbol(handle, b"jlocal_native_mini_init\0")? };
            let show: JsonFn = unsafe { load_symbol(handle, b"jlocal_native_mini_show\0")? };
            let update: JsonFn = unsafe { load_symbol(handle, b"jlocal_native_mini_update\0")? };
            let progress: ProgressFn =
                unsafe { load_symbol(handle, b"jlocal_native_mini_progress\0")? };
            let hide: HideFn = unsafe { load_symbol(handle, b"jlocal_native_mini_hide\0")? };
            let present: HideFn = unsafe { load_symbol(handle, b"jlocal_native_mini_present\0")? };
            let minimize: HideFn =
                unsafe { load_symbol(handle, b"jlocal_native_mini_minimize\0")? };
            let init_rc = unsafe { init(Some(action_callback)) };
            if init_rc != 1 {
                return Err(format!("原生 Mini 初始化失败（返回 {init_rc}）"));
            }
            Ok(LoadedLib {
                _handle: handle as usize,
                abi_version,
                show,
                update,
                progress,
                hide,
                present,
                minimize,
            })
        };

        match load() {
            Ok(lib) => Ok(lib),
            Err(err) => {
                unsafe {
                    libc::dlclose(handle);
                }
                Err(err)
            }
        }
    }

    pub fn init(app: &AppHandle) {
        // Aura 使用 React Mini，不加载原生 SwiftUI Mini dylib，避免多余的原生覆盖层参与运行
        if cfg!(feature = "aura-beta") {
            tracing::info!("Aura 使用 React Mini，跳过 macOS 原生 Mini 初始化");
            return;
        }
        let _ = APP_HANDLE.set(app.clone());
        let result = LIB.get_or_init(load_library);
        match result {
            Ok(lib) => tracing::info!(
                "macOS 原生 Mini 已加载（SwiftUI dylib, ABI {}）",
                lib.abi_version
            ),
            Err(err) => tracing::warn!("macOS 原生 Mini 不可用，将回退 React Mini: {err}"),
        }
    }

    pub fn status() -> NativeMiniStatus {
        match LIB.get() {
            Some(Ok(lib)) => NativeMiniStatus {
                supported: true,
                available: true,
                loaded: true,
                error: None,
                abi_version: Some(lib.abi_version),
            },
            Some(Err(err)) => NativeMiniStatus {
                supported: true,
                available: false,
                loaded: false,
                error: Some(err.clone()),
                abi_version: None,
            },
            None => NativeMiniStatus {
                supported: true,
                available: false,
                loaded: false,
                error: Some("原生 Mini 模块尚未初始化".to_string()),
                abi_version: None,
            },
        }
    }

    fn with_lib<T>(f: impl FnOnce(&LoadedLib) -> Result<T, String>) -> Result<T, String> {
        match LIB.get() {
            Some(Ok(lib)) => f(lib),
            Some(Err(err)) => Err(err.clone()),
            None => Err("原生 Mini 模块尚未初始化".to_string()),
        }
    }

    /// 主窗口进入原生 Mini 时的退场淡出时长（easeOut，快速让出）。
    /// Swift 面板入场 340ms：延迟 40ms 后才淡入 220ms，两边只保留短重叠，减少双重曝光。
    const MAIN_FADEOUT_SECS: f64 = 0.16;
    /// 主窗口从原生 Mini 返回时的淡入时长（easeOut）；Swift 面板 140ms 提前淡出，
    /// 前端同时播 340ms 的 CSS 弹性归位。
    const MAIN_REVEAL_SECS: f64 = 0.26;

    /// 进入原生 Mini 前的主窗口 frame 快照（Cocoa 屏幕坐标，包含标题栏）。
    /// macOS 原生 Mini 路径不经过 React useMiniWindow 的窗口几何记录，
    /// 主窗口被 orderOut 后再 orderFront 时可能回到旧位置；这里在隐藏前保存、
    /// 返回主界面前原样恢复，保证拖动后的主窗口位置不会回退。
    static MAIN_FRAME: Mutex<Option<NSRect>> = Mutex::new(None);

    fn frames_differ(a: NSRect, b: NSRect) -> bool {
        (a.origin.x - b.origin.x).abs() > 0.5
            || (a.origin.y - b.origin.y).abs() > 0.5
            || (a.size.width - b.size.width).abs() > 0.5
            || (a.size.height - b.size.height).abs() > 0.5
    }

    fn format_frame(frame: NSRect) -> String {
        format!(
            "x={:.1},y={:.1},w={:.1},h={:.1}",
            frame.origin.x, frame.origin.y, frame.size.width, frame.size.height
        )
    }

    fn frame_json(frame: NSRect) -> serde_json::Value {
        serde_json::json!({
            "x": frame.origin.x,
            "y": frame.origin.y,
            "width": frame.size.width,
            "height": frame.size.height,
        })
    }

    fn main_window_ptr(app: &AppHandle) -> Option<usize> {
        let window = app.get_webview_window("main")?;
        window
            .ns_window()
            .ok()
            .filter(|ptr| !ptr.is_null())
            .map(|ptr| ptr as usize)
    }

    /// 用 NSAnimationContext 对主窗口 NSWindow.alphaValue 做原生淡入淡出。
    /// 主窗口内含 NSVisualEffectView 原生材质，单纯 CSS opacity 无法隐藏它，必须在 NSWindow 层处理。
    unsafe fn animate_main_window_alpha(
        window_ptr: usize,
        target_alpha: f64,
        duration: f64,
        timing_name: &'static str,
    ) {
        let ns_window = window_ptr as *mut AnyObject;
        if ns_window.is_null() {
            return;
        }
        let group: RcBlock<dyn Fn(*mut AnyObject)> =
            RcBlock::new(move |context: *mut AnyObject| {
                if context.is_null() {
                    return;
                }
                let _: () = msg_send![context, setDuration: duration];
                let name = NSString::from_str(timing_name);
                let timing: *mut AnyObject = msg_send![
                    class!(CAMediaTimingFunction),
                    functionWithName: &*name
                ];
                if !timing.is_null() {
                    let _: () = msg_send![context, setTimingFunction: timing];
                }
                let animator: *mut AnyObject = msg_send![ns_window, animator];
                if !animator.is_null() {
                    let _: () = msg_send![animator, setAlphaValue: target_alpha];
                }
            });
        let completion: RcBlock<dyn Fn()> = RcBlock::new(|| {});
        let _: () = msg_send![
            class!(NSAnimationContext),
            runAnimationGroup: &*group as *const _ as *mut AnyObject,
            completionHandler: &*completion as *const _ as *mut AnyObject
        ];
    }

    async fn run_on_main_with_lib<F>(app: AppHandle, f: F) -> Result<bool, String>
    where
        F: FnOnce(&LoadedLib) -> Result<bool, String> + Send + 'static,
    {
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(with_lib(f));
        })
        .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())?
    }

    pub async fn show(app: AppHandle, snapshot: serde_json::Value) -> Result<bool, String> {
        let json = CString::new(snapshot.to_string()).map_err(|e| e.to_string())?;
        let main_window = main_window_ptr(&app);
        run_on_main_with_lib(app, move |lib| {
            if let Some(ptr) = main_window {
                let frame: NSRect = unsafe { msg_send![ptr as *mut AnyObject, frame] };
                if frame.size.width > 1.0 && frame.size.height > 1.0 {
                    *MAIN_FRAME.lock().unwrap_or_else(|e| e.into_inner()) = Some(frame);
                    tracing::info!("macOS 原生 Mini: 记录主窗位置 {}", format_frame(frame));
                }
            }
            let rc = unsafe { (lib.show)(json.as_ptr()) };
            if rc == 1 {
                if let Some(ptr) = main_window {
                    unsafe {
                        animate_main_window_alpha(ptr, 0.0, MAIN_FADEOUT_SECS, "easeOut");
                    }
                }
                Ok(true)
            } else {
                Err(format!("SwiftUI Mini 显示失败（返回 {rc}）"))
            }
        })
        .await
    }

    pub async fn update(app: AppHandle, snapshot: serde_json::Value) -> Result<bool, String> {
        let json = CString::new(snapshot.to_string()).map_err(|e| e.to_string())?;
        run_on_main_with_lib(app, move |lib| {
            let rc = unsafe { (lib.update)(json.as_ptr()) };
            if rc == 1 {
                Ok(true)
            } else {
                Err(format!("SwiftUI Mini 更新失败（返回 {rc}）"))
            }
        })
        .await
    }

    pub async fn hide(app: AppHandle) -> Result<bool, String> {
        if !matches!(LIB.get(), Some(Ok(_))) {
            return Ok(false);
        }
        run_on_main_with_lib(app, |lib| {
            unsafe {
                (lib.hide)();
            }
            Ok(true)
        })
        .await
    }

    /// 从原生 Mini 返回主界面：主窗口若处于 alpha 0 / 隐藏状态，先在主线程落回 alpha 0 并置前，
    /// 再以 0.26s easeOut 淡入到 alpha 1，与 CSS 弹性归位一起形成交叉过渡。
    pub async fn reveal_main(app: AppHandle) -> Result<bool, String> {
        let Some(ptr) = main_window_ptr(&app) else {
            return Ok(false);
        };
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let result = unsafe {
                let ns_window = ptr as *mut AnyObject;
                if ns_window.is_null() {
                    Err("主窗口 NSWindow 指针为空".to_string())
                } else {
                    let miniaturized: bool = msg_send![ns_window, isMiniaturized];
                    if miniaturized {
                        let _: () =
                            msg_send![ns_window, deminiaturize: std::ptr::null_mut::<AnyObject>()];
                    }
                    let current: NSRect = msg_send![ns_window, frame];
                    let saved = *MAIN_FRAME.lock().unwrap_or_else(|e| e.into_inner());
                    if let Some(frame) = saved {
                        if frames_differ(current, frame) {
                            let _: () = msg_send![
                                ns_window,
                                setFrame: frame,
                                display: true,
                                animate: false
                            ];
                            tracing::info!(
                                "macOS 原生 Mini: 恢复主窗位置 {} -> {}",
                                format_frame(current),
                                format_frame(frame)
                            );
                        }
                    }
                    let _: () = msg_send![ns_window, setAlphaValue: 0.0_f64];
                    let _: () = msg_send![ns_window, orderFrontRegardless];
                    animate_main_window_alpha(ptr, 1.0, MAIN_REVEAL_SECS, "easeOut");
                    Ok(true)
                }
            };
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())?
    }

    /// 当前主线程上下文中直接恢复已创建的原生 Mini 面板（托盘 / Dock / Reopen 同步调用）
    pub fn present_sync() -> bool {
        match LIB.get() {
            Some(Ok(lib)) => unsafe { (lib.present)() == 1 },
            _ => false,
        }
    }

    /// 当前主线程上下文中直接最小化已创建的原生 Mini 面板（托盘 / Dock 菜单同步调用）
    pub fn minimize_sync() -> bool {
        match LIB.get() {
            Some(Ok(lib)) => unsafe { (lib.minimize)() == 1 },
            _ => false,
        }
    }

    pub async fn progress(app: AppHandle, position: f64, duration: f64) -> Result<bool, String> {
        if !matches!(LIB.get(), Some(Ok(_))) {
            return Ok(false);
        }
        run_on_main_with_lib(app, move |lib| {
            let rc = unsafe { (lib.progress)(position, duration) };
            if rc == 1 {
                Ok(true)
            } else {
                Err(format!("SwiftUI Mini 进度更新失败（返回 {rc}）"))
            }
        })
        .await
    }

    /// 原生 Mini 右键「最小化」：在 Swift 侧最小化面板（失败时退化为隐藏面板）
    pub async fn minimize(app: AppHandle) -> Result<bool, String> {
        if !matches!(LIB.get(), Some(Ok(_))) {
            return Ok(false);
        }
        run_on_main_with_lib(app, |lib| {
            let rc = unsafe { (lib.minimize)() };
            if rc == 1 {
                Ok(true)
            } else {
                Err(format!("SwiftUI Mini 最小化失败（返回 {rc}）"))
            }
        })
        .await
    }
}

#[cfg_attr(feature = "aura-beta", allow(unused_imports))]
pub use platform::{
    hide, init, minimize, minimize_sync, present_sync, progress, reveal_main, show, status, update,
};

#[cfg(not(feature = "aura-beta"))]
fn snapshot_summary(snapshot: &serde_json::Value) -> String {
    let field = |key: &str| {
        snapshot
            .get(key)
            .cloned()
            .unwrap_or(serde_json::Value::Null)
    };
    format!(
        "title={} artist={} playing={} queue={} lyrics={} mode={} liked={} duration={}",
        field("title"),
        field("artist"),
        field("isPlaying"),
        field("showQueue"),
        field("showLyrics"),
        field("playMode"),
        field("isLiked"),
        field("duration")
    )
}

#[cfg(not(feature = "aura-beta"))]
fn last_update_summary() -> &'static std::sync::Mutex<String> {
    static LAST: std::sync::OnceLock<std::sync::Mutex<String>> = std::sync::OnceLock::new();
    LAST.get_or_init(|| std::sync::Mutex::new(String::new()))
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn native_mini_status() -> NativeMiniStatus {
    status()
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn native_mini_show(app: AppHandle, snapshot: serde_json::Value) -> Result<bool, String> {
    let summary = snapshot_summary(&snapshot);
    let result = show(app, snapshot).await;
    match &result {
        Ok(true) => {
            if let Ok(mut last) = last_update_summary().lock() {
                *last = summary.clone();
            }
            tracing::info!("native_mini show: {summary}");
        }
        Ok(false) => {}
        Err(err) => tracing::warn!("native_mini show 失败（{summary}）: {err}"),
    }
    result
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn native_mini_update(
    app: AppHandle,
    snapshot: serde_json::Value,
) -> Result<bool, String> {
    let summary = snapshot_summary(&snapshot);
    let result = update(app, snapshot).await;
    match &result {
        Ok(true) => {
            let changed = last_update_summary()
                .lock()
                .map(|mut last| {
                    if *last == summary {
                        false
                    } else {
                        *last = summary.clone();
                        true
                    }
                })
                .unwrap_or(true);
            if changed {
                tracing::info!("native_mini update: {summary}");
            }
        }
        Ok(false) => {}
        Err(err) => tracing::warn!("native_mini update 失败（{summary}）: {err}"),
    }
    result
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn native_mini_progress(
    app: AppHandle,
    position: f64,
    duration: f64,
) -> Result<bool, String> {
    let result = progress(app, position, duration).await;
    if let Err(err) = &result {
        tracing::warn!("native_mini progress 失败: {err}");
    }
    result
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn native_mini_hide(app: AppHandle) -> Result<bool, String> {
    let result = hide(app).await;
    match &result {
        Ok(true) => {
            if let Ok(mut last) = last_update_summary().lock() {
                last.clear();
            }
            tracing::info!("native_mini hide");
        }
        Ok(false) => {}
        Err(err) => tracing::warn!("native_mini hide 失败: {err}"),
    }
    result
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn native_mini_reveal_main(app: AppHandle) -> Result<bool, String> {
    let result = reveal_main(app).await;
    match &result {
        Ok(true) => tracing::info!("native_mini reveal main"),
        Ok(false) => {}
        Err(err) => tracing::warn!("native_mini reveal main 失败: {err}"),
    }
    result
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn native_mini_minimize(app: AppHandle) -> Result<bool, String> {
    let result = minimize(app).await;
    match &result {
        Ok(true) => tracing::info!("native_mini minimize"),
        Ok(false) => {}
        Err(err) => tracing::warn!("native_mini minimize 失败: {err}"),
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_before_init_is_safe_and_unavailable() {
        let status = status();
        assert!(!status.available);
        assert!(!status.loaded);
        assert!(status.error.is_some());
        #[cfg(target_os = "macos")]
        assert!(status.supported);
        #[cfg(not(target_os = "macos"))]
        assert!(!status.supported);
    }

    #[test]
    fn sync_present_and_minimize_before_init_are_false() {
        assert!(!present_sync());
        assert!(!minimize_sync());
    }
}
