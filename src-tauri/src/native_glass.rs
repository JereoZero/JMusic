//! macOS 原生按钮玻璃装饰覆盖层桥接（SwiftUI dylib + C ABI）。
//!
//! 前端把需要叠加玻璃质感的关键控件/面板视口几何、悬停态与主题色快照通过
//! `native_glass_update` 传入，Swift 侧在主窗口 WKWebView 上方维护一个透明、点击穿透的
//! NSHostingView 图层；仅做边缘高光、折射色与罩层质感，不接管点击。关闭开关、进入 Mini
//! 或 dylib 不可用时全部安全空操作，前端回退纯 CSS 外观。

use tauri::AppHandle;

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::*;

    pub async fn update(_app: AppHandle, _snapshot: serde_json::Value) -> Result<bool, String> {
        Ok(false)
    }

    pub async fn hide(_app: AppHandle) -> Result<bool, String> {
        Ok(false)
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::*;
    use std::ffi::{c_char, c_int, c_void, CStr, CString};
    use std::path::PathBuf;
    use std::sync::OnceLock;

    type JsonFn = unsafe extern "C" fn(*const c_char) -> c_int;
    type HideFn = unsafe extern "C" fn() -> c_int;
    type AbiFn = unsafe extern "C" fn() -> c_int;

    const ABI_VERSION: i32 = 2;

    struct LoadedLib {
        _handle: usize,
        abi_version: i32,
        update: JsonFn,
        hide: HideFn,
    }

    // dlopen 句柄与 C 函数指针只在主线程调用；静态共享是安全的。
    unsafe impl Send for LoadedLib {}
    unsafe impl Sync for LoadedLib {}

    static LIB: OnceLock<Result<LoadedLib, String>> = OnceLock::new();

    fn dylib_candidates() -> Vec<PathBuf> {
        let mut candidates = Vec::new();
        if let Ok(custom) = std::env::var("JLOCAL_NATIVE_GLASS_DYLIB") {
            if !custom.trim().is_empty() {
                candidates.push(PathBuf::from(custom));
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("libjlocal_native_glass.dylib"));
                candidates.push(dir.join("../libjlocal_native_glass.dylib"));
                // .app/Contents/MacOS/jlocal -> .app/Contents/Frameworks|Resources
                candidates.push(dir.join("../Frameworks/libjlocal_native_glass.dylib"));
                candidates.push(dir.join("../Resources/libjlocal_native_glass.dylib"));
            }
        }
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("native/macos/libjlocal_native_glass.dylib"),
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
                format!("未找到 libjlocal_native_glass.dylib（已查找: {searched}）")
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
            let abi: AbiFn = unsafe { load_symbol(handle, b"jlocal_native_glass_abi_version\0")? };
            let abi_version = unsafe { abi() };
            if abi_version != ABI_VERSION {
                return Err(format!(
                    "原生玻璃覆盖层 ABI 版本不匹配: 期望 {ABI_VERSION}，实际 {abi_version}"
                ));
            }
            let update: JsonFn = unsafe { load_symbol(handle, b"jlocal_native_glass_update\0")? };
            let hide: HideFn = unsafe { load_symbol(handle, b"jlocal_native_glass_hide\0")? };
            Ok(LoadedLib {
                _handle: handle as usize,
                abi_version,
                update,
                hide,
            })
        };

        match load() {
            Ok(lib) => {
                tracing::info!(
                    "macOS 原生玻璃覆盖层已加载（SwiftUI dylib, ABI {}）",
                    lib.abi_version
                );
                Ok(lib)
            }
            Err(err) => {
                unsafe {
                    libc::dlclose(handle);
                }
                Err(err)
            }
        }
    }

    fn get_lib() -> Result<&'static LoadedLib, String> {
        match LIB.get_or_init(load_library) {
            Ok(lib) => Ok(lib),
            Err(err) => Err(err.clone()),
        }
    }

    async fn run_on_main_with_lib<F>(app: AppHandle, f: F) -> Result<bool, String>
    where
        F: FnOnce(&LoadedLib) -> Result<bool, String> + Send + 'static,
    {
        let lib = get_lib()?;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(f(lib));
        })
        .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())?
    }

    pub async fn update(app: AppHandle, snapshot: serde_json::Value) -> Result<bool, String> {
        let json = CString::new(snapshot.to_string()).map_err(|e| e.to_string())?;
        run_on_main_with_lib(app, move |lib| {
            let rc = unsafe { (lib.update)(json.as_ptr()) };
            if rc == 1 {
                Ok(true)
            } else {
                Err(format!("SwiftUI 玻璃覆盖层更新失败（返回 {rc}）"))
            }
        })
        .await
    }

    pub async fn hide(app: AppHandle) -> Result<bool, String> {
        if !matches!(LIB.get(), Some(Ok(_))) {
            return Ok(false);
        }
        run_on_main_with_lib(app, |lib| {
            let rc = unsafe { (lib.hide)() };
            if rc == 1 {
                Ok(true)
            } else {
                Err(format!("SwiftUI 玻璃覆盖层隐藏失败（返回 {rc}）"))
            }
        })
        .await
    }
}

pub use platform::{hide, update};

fn item_count(snapshot: &serde_json::Value) -> usize {
    snapshot
        .get("items")
        .and_then(|v| v.as_array())
        .map(|items| items.len())
        .unwrap_or(0)
}

/// 前端同步需要叠加原生玻璃高光/描边的固定控件几何；非 macOS 返回 false 空操作。
#[tauri::command]
pub async fn native_glass_update(
    app: AppHandle,
    snapshot: serde_json::Value,
) -> Result<bool, String> {
    let result = update(app, snapshot.clone()).await;
    match &result {
        Ok(true) => tracing::debug!("native_glass update: items={}", item_count(&snapshot)),
        Ok(false) => {}
        Err(err) => tracing::warn!("native_glass update 失败: {err}"),
    }
    result
}

/// 关闭原生玻璃覆盖层并隐藏；未加载 dylib 时安全空操作。
#[tauri::command]
pub async fn native_glass_hide(app: AppHandle) -> Result<bool, String> {
    let result = hide(app).await;
    if let Err(err) = &result {
        tracing::warn!("native_glass hide 失败: {err}");
    }
    result
}
