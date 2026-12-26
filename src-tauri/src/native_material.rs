//! macOS 原生窗口材质（NSVisualEffectView）。
//!
//! 整屏主题选择「Mac 液态玻璃（开发中）」且隐藏功能子开关「macOS 原生材质」打开时，在主窗口 WKWebView 后层插入
//! `NSVisualEffectView`（UnderWindowBackground + BehindWindow），前端把根节点与背景改成
//! 半透明遮罩，让系统毛玻璃透出来；关闭子开关、切换主题或卸载时移除该视图，回退 CSS 背景
//! 主题背景。仅 macOS 生效，其他平台为空操作。

#[cfg(target_os = "macos")]
mod macos {
    use objc2::class;
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::{ns_string, NSRect};
    use std::sync::Mutex;

    static MATERIAL_VIEW: Mutex<Option<usize>> = Mutex::new(None);

    // AppKit NSVisualEffectMaterialUnderWindowBackground = 13（macOS 10.12+）
    const MATERIAL_UNDER_WINDOW_BACKGROUND: isize = 13;
    // NSVisualEffectBlendingModeBehindWindow = 0
    const BLENDING_BEHIND_WINDOW: isize = 0;
    // NSVisualEffectStateActive = 1
    const STATE_ACTIVE: isize = 1;
    // NSViewWidthSizable (2) | NSViewHeightSizable (16)
    const AUTORESIZE_FILL: usize = 2 | 16;
    // NSWindowBelow = -1
    const WINDOW_BELOW: isize = -1;

    unsafe fn dark_appearance() -> *mut AnyObject {
        msg_send![
            class!(NSAppearance),
            appearanceNamed: ns_string!("NSAppearanceNameDarkAqua")
        ]
    }

    /// 在主线程安装/显示原生材质视图；重复调用幂等。
    unsafe fn install(ns_window: *mut AnyObject) -> Result<(), String> {
        if ns_window.is_null() {
            return Err("主窗口 NSWindow 为空".to_string());
        }
        let content_view: *mut AnyObject = msg_send![ns_window, contentView];
        if content_view.is_null() {
            return Err("主窗口 contentView 为空".to_string());
        }

        let mut guard = MATERIAL_VIEW.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(addr) = *guard {
            let existing = addr as *mut AnyObject;
            let superview: *mut AnyObject = msg_send![existing, superview];
            if !superview.is_null() {
                let _: () = msg_send![existing, setHidden: false];
                return Ok(());
            }
            // 旧视图已不在窗口层级（例如窗口重建），清掉记录后重建
            *guard = None;
        }

        let view: *mut AnyObject = msg_send![class!(NSVisualEffectView), new];
        if view.is_null() {
            return Err("创建 NSVisualEffectView 失败".to_string());
        }
        let bounds: NSRect = msg_send![content_view, bounds];
        let _: () = msg_send![view, setFrame: bounds];
        let _: () = msg_send![view, setAutoresizingMask: AUTORESIZE_FILL];
        let _: () = msg_send![view, setMaterial: MATERIAL_UNDER_WINDOW_BACKGROUND];
        let _: () = msg_send![view, setBlendingMode: BLENDING_BEHIND_WINDOW];
        let _: () = msg_send![view, setState: STATE_ACTIVE];
        let _: () = msg_send![view, setEmphasized: false];
        let appearance = dark_appearance();
        if !appearance.is_null() {
            let _: () = msg_send![view, setAppearance: appearance];
        }
        let nil: *mut AnyObject = std::ptr::null_mut();
        let _: () =
            msg_send![content_view, addSubview: view, positioned: WINDOW_BELOW, relativeTo: nil];
        *guard = Some(view as usize);
        tracing::info!("Installed macOS native material view (NSVisualEffectView) behind WebView");
        Ok(())
    }

    /// 在主线程移除原生材质视图并释放引用；重复调用幂等。
    unsafe fn uninstall() {
        let mut guard = MATERIAL_VIEW.lock().unwrap_or_else(|e| e.into_inner());
        let Some(addr) = guard.take() else {
            return;
        };
        let view = addr as *mut AnyObject;
        let superview: *mut AnyObject = msg_send![view, superview];
        if !superview.is_null() {
            let _: () = msg_send![view, removeFromSuperview];
        }
        let _: () = msg_send![view, release];
        tracing::info!("Removed macOS native material view; falling back to CSS background");
    }

    pub(super) async fn apply(window: tauri::WebviewWindow, enabled: bool) -> Result<bool, String> {
        let ns_window = window.ns_window().map_err(|e| e.to_string())? as usize;
        let (tx, rx) = tokio::sync::oneshot::channel();
        window
            .run_on_main_thread(move || {
                // SAFETY: run_on_main_thread 保证 AppKit 调用在主线程；指针来自当前主窗口。
                let result = unsafe {
                    if enabled {
                        install(ns_window as *mut AnyObject)
                    } else {
                        uninstall();
                        Ok(())
                    }
                };
                let _ = tx.send(result);
            })
            .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())??;
        Ok(enabled)
    }
}

/// 前端同步原生材质开关：仅主窗口生效；非 macOS 返回 false 空操作。
#[tauri::command]
pub async fn set_native_material(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        let Some(window) = app.get_webview_window("main") else {
            return Ok(false);
        };
        macos::apply(window, enabled).await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, enabled);
        Ok(false)
    }
}
