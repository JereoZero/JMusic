//! macOS Dock 右键菜单扩展。
//!
//! Tauri / tao 默认没有实现 `applicationDockMenu:`，Dock 右键只有系统自带的
//! 「显示所有窗口 / 隐藏 / 退出」，窗口最小化后点「显示所有窗口」也不会把主窗口唤回。
//! 这里在启动时给 NSApp delegate 动态补上：
//! - `applicationDockMenu:`：在 Dock 菜单顶部追加「显示主界面」「最小化」、
//!   分隔线，以及正在播放歌名 / 播放暂停 / 上一首 / 下一首；
//! - 各 `jlocal...:` 菜单动作：唤起、最小化与播放控制。
//!
//! macOS 会在应用返回的菜单末尾追加系统项（选项 / 显示所有窗口 / 隐藏 / 退出），公开 API
//! 无法删除这些系统项；因此 Dock 菜单不再重复放自定义「隐藏」，由系统项统一提供。
//! 顶部菜单栏托盘里的「隐藏」仍由 `tray.rs` 独立维护。
//!
//! 另外 `RunEvent::Reopen` 也会调用同一个 `show_main_window`，覆盖直接点 Dock 图标的情况。

use std::sync::OnceLock;

use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{class, msg_send, sel};
use objc2_foundation::NSString;
use tauri::AppHandle;

static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

/// 给当前 NSApp delegate 类补上 `applicationDockMenu:` 与菜单项动作。
/// 返回是否至少成功添加了一个方法（重复调用时 class_addMethod 返回 NO）。
pub fn install(app: &AppHandle) -> bool {
    let _ = APP_HANDLE.set(app.clone());

    unsafe {
        let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        if ns_app.is_null() {
            return false;
        }
        let delegate: *mut AnyObject = msg_send![ns_app, delegate];
        if delegate.is_null() {
            return false;
        }
        let cls: *mut AnyClass = msg_send![delegate, class];
        if cls.is_null() {
            return false;
        }

        let dock_imp: Imp = std::mem::transmute(
            application_dock_menu
                as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject)
                    -> *mut AnyObject,
        );
        let show_imp: Imp = std::mem::transmute(
            show_main_window_action
                as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject),
        );
        let minimize_imp: Imp = std::mem::transmute(
            minimize_main_window_action
                as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject),
        );
        let toggle_imp: Imp = std::mem::transmute(
            toggle_playback_action
                as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject),
        );
        let previous_imp: Imp = std::mem::transmute(
            previous_track_action
                as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject),
        );
        let next_imp: Imp = std::mem::transmute(
            next_track_action
                as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject),
        );

        let added_dock = class_addMethod(
            cls,
            sel!(applicationDockMenu:),
            dock_imp,
            b"@@:@\0".as_ptr() as *const _,
        )
        .as_bool();
        let added_show = class_addMethod(
            cls,
            sel!(jlocalShowMainWindow:),
            show_imp,
            b"v@:@\0".as_ptr() as *const _,
        )
        .as_bool();
        let added_minimize = class_addMethod(
            cls,
            sel!(jlocalMinimizeMainWindow:),
            minimize_imp,
            b"v@:@\0".as_ptr() as *const _,
        )
        .as_bool();
        let added_toggle = class_addMethod(
            cls,
            sel!(jlocalTogglePlayback:),
            toggle_imp,
            b"v@:@\0".as_ptr() as *const _,
        )
        .as_bool();
        let added_previous = class_addMethod(
            cls,
            sel!(jlocalPreviousTrack:),
            previous_imp,
            b"v@:@\0".as_ptr() as *const _,
        )
        .as_bool();
        let added_next = class_addMethod(
            cls,
            sel!(jlocalNextTrack:),
            next_imp,
            b"v@:@\0".as_ptr() as *const _,
        )
        .as_bool();

        added_dock || added_show || added_minimize || added_toggle || added_previous || added_next
    }
}

unsafe fn add_menu_item_enabled(
    menu: *mut AnyObject,
    title: &str,
    action: Sel,
    enabled: bool,
) {
    let ns_title = NSString::from_str(title);
    let empty = NSString::from_str("");
    let item_alloc: *mut AnyObject = msg_send![class!(NSMenuItem), alloc];
    if item_alloc.is_null() {
        return;
    }
    let title_ptr = &*ns_title as *const NSString as *mut AnyObject;
    let empty_ptr = &*empty as *const NSString as *mut AnyObject;
    let item: *mut AnyObject = msg_send![
        item_alloc,
        initWithTitle: title_ptr,
        action: action,
        keyEquivalent: empty_ptr
    ];
    if item.is_null() {
        return;
    }
    if !enabled {
        let _: () = msg_send![item, setEnabled: false];
    }
    let _: () = msg_send![menu, addItem: item];
    let _: () = msg_send![item, release];
}

unsafe fn add_menu_item(menu: *mut AnyObject, title: &str, action: Sel) {
    add_menu_item_enabled(menu, title, action, true);
}

unsafe fn add_menu_separator(menu: *mut AnyObject) {
    let separator: *mut AnyObject = msg_send![class!(NSMenuItem), separatorItem];
    if !separator.is_null() {
        let _: () = msg_send![menu, addItem: separator];
    }
}

unsafe extern "C-unwind" fn application_dock_menu(
    _this: *mut AnyObject,
    _cmd: Sel,
    sender: *mut AnyObject,
) -> *mut AnyObject {
    let menu_alloc: *mut AnyObject = msg_send![class!(NSMenu), alloc];
    if menu_alloc.is_null() {
        return std::ptr::null_mut();
    }
    let menu: *mut AnyObject = msg_send![menu_alloc, init];
    if menu.is_null() {
        return std::ptr::null_mut();
    }

    add_menu_item(menu, "显示主界面", sel!(jlocalShowMainWindow:));
    add_menu_item(menu, "最小化", sel!(jlocalMinimizeMainWindow:));
    add_menu_separator(menu);
    // 禁用的标题项只做「正在播放」信息展示；复用已注册的 selector 但保持 enabled=false
    let now_playing = crate::tray::now_playing_label();
    add_menu_item_enabled(
        menu,
        &now_playing,
        sel!(jlocalShowMainWindow:),
        false,
    );
    add_menu_item(menu, "播放 / 暂停", sel!(jlocalTogglePlayback:));
    add_menu_item(menu, "上一首", sel!(jlocalPreviousTrack:));
    add_menu_item(menu, "下一首", sel!(jlocalNextTrack:));

    // 把我们追加的菜单项 target 指向 NSApp delegate（动作方法已动态加到它的类上）
    let delegate: *mut AnyObject = if !sender.is_null() {
        msg_send![sender, delegate]
    } else {
        std::ptr::null_mut()
    };
    if !delegate.is_null() {
        let count: usize = msg_send![menu, numberOfItems];
        for i in 0..count {
            let item: *mut AnyObject = msg_send![menu, itemAtIndex: i];
            if !item.is_null() {
                let _: () = msg_send![item, setTarget: delegate];
            }
        }
    }

    let _: *mut AnyObject = msg_send![menu, autorelease];
    menu
}

unsafe extern "C-unwind" fn show_main_window_action(
    _this: *mut AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) {
    if let Some(app) = APP_HANDLE.get() {
        crate::tray::show_main_window(app);
    }
}

unsafe extern "C-unwind" fn minimize_main_window_action(
    _this: *mut AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) {
    if let Some(app) = APP_HANDLE.get() {
        crate::tray::minimize_main_window(app);
    }
}
unsafe extern "C-unwind" fn toggle_playback_action(
    _this: *mut AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) {
    if let Some(app) = APP_HANDLE.get() {
        crate::tray::emit_action(app, "toggle");
    }
}

unsafe extern "C-unwind" fn previous_track_action(
    _this: *mut AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) {
    if let Some(app) = APP_HANDLE.get() {
        crate::tray::emit_action(app, "previous");
    }
}

unsafe extern "C-unwind" fn next_track_action(
    _this: *mut AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) {
    if let Some(app) = APP_HANDLE.get() {
        crate::tray::emit_action(app, "next");
    }
}
