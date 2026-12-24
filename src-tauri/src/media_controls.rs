//! 系统「正在播放」与媒体键集成（macOS MediaPlayer / Windows SMTC）。
//!
//! - 前端在切歌 / 播放暂停 / seek 时调用 `update_media_controls` 同步元信息
//! - 系统媒体键（耳机线控、键盘 F7/F8/F9、控制中心、锁屏）触发的事件通过
//!   `media_control` 事件转给前端，复用现有 playerStore 控制逻辑
//! - 其他平台为 no-op（不阻塞应用启动）

use serde::Deserialize;
use tauri::AppHandle;

#[derive(Debug, Clone, Deserialize)]
pub struct MediaInfo {
    pub title: String,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub position: f64,
    #[serde(default)]
    pub is_playing: bool,
    /// 当前专辑封面（base64，不带 data URI 前缀）；macOS 用来填充系统「正在播放」小组件
    #[serde(default)]
    pub artwork_base64: Option<String>,
}

pub fn init(app_handle: &AppHandle) {
    platform::init(app_handle);
}

pub fn update(app_handle: &AppHandle, info: MediaInfo) {
    platform::update(app_handle, info);
}

pub fn clear(app_handle: &AppHandle) {
    platform::clear(app_handle);
}

#[cfg(target_os = "macos")]
mod platform {
    use super::MediaInfo;
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send, sel};
    use objc2_foundation::{NSMutableDictionary, NSNumber, NSPoint, NSRect, NSSize, NSString};
    use std::cell::RefCell;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::{AppHandle, Emitter};

    #[link(name = "MediaPlayer", kind = "framework")]
    #[link(name = "AppKit", kind = "framework")]
    extern "C" {
        static MPMediaItemPropertyTitle: *mut AnyObject;
        static MPMediaItemPropertyArtist: *mut AnyObject;
        static MPMediaItemPropertyAlbumTitle: *mut AnyObject;
        static MPMediaItemPropertyPlaybackDuration: *mut AnyObject;
        static MPNowPlayingInfoPropertyElapsedPlaybackTime: *mut AnyObject;
        static MPNowPlayingInfoPropertyPlaybackRate: *mut AnyObject;
        static MPMediaItemPropertyArtwork: *mut AnyObject;
    }


    static INITIALIZED: AtomicBool = AtomicBool::new(false);

    thread_local! {
        /// 保留 addTargetWithHandler 返回的 token，避免被释放后 handler 失效
        static COMMAND_TOKENS: RefCell<Vec<Retained<AnyObject>>> = const { RefCell::new(Vec::new()) };
    }

    pub fn init(app_handle: &AppHandle) {
        if INITIALIZED.swap(true, Ordering::SeqCst) {
            return;
        }
        // MPRemoteCommandCenter 必须在主线程访问
        let app = app_handle.clone();
        let _ = app_handle.run_on_main_thread(move || unsafe {
            let center: *mut AnyObject =
                msg_send![class!(MPRemoteCommandCenter), sharedCommandCenter];
            if center.is_null() {
                return;
            }
            attach_command(center, sel!(playCommand), "play", &app, false);
            attach_command(center, sel!(pauseCommand), "pause", &app, false);
            attach_command(center, sel!(togglePlayPauseCommand), "toggle", &app, false);
            attach_command(center, sel!(stopCommand), "stop", &app, false);
            attach_command(center, sel!(nextTrackCommand), "next", &app, false);
            attach_command(center, sel!(previousTrackCommand), "previous", &app, false);
            attach_command(
                center,
                sel!(changePlaybackPositionCommand),
                "seek",
                &app,
                true,
            );
        });
    }

    unsafe fn attach_command(
        center: *mut AnyObject,
        selector: objc2::runtime::Sel,
        action: &'static str,
        app: &AppHandle,
        is_seek: bool,
    ) {
        let command: *mut AnyObject = msg_send![center, performSelector: selector];
        if command.is_null() {
            return;
        }
        let _: () = msg_send![command, setEnabled: true];

        let app_clone = app.clone();
        let block: RcBlock<dyn Fn(*mut AnyObject) -> isize> =
            RcBlock::new(move |event: *mut AnyObject| -> isize {
                let payload = if is_seek {
                    let position: f64 = if event.is_null() {
                        0.0
                    } else {
                        msg_send![event, positionTime]
                    };
                    serde_json::json!({ "action": "seek", "position": position })
                } else {
                    serde_json::json!({ "action": action })
                };
                let _ = app_clone.emit("media_control", payload);
                0
            });
        let token: Retained<AnyObject> =
            msg_send![command, addTargetWithHandler: &*block as *const _ as *mut AnyObject];
        COMMAND_TOKENS.with(|tokens| tokens.borrow_mut().push(token));
    }

    unsafe fn set_dict_string(
        dict: &NSMutableDictionary<AnyObject, AnyObject>,
        key: *mut AnyObject,
        value: &str,
    ) {
        let string = NSString::from_str(value);
        let ptr = &*string as *const NSString as *mut AnyObject;
        let _: () = msg_send![&**dict, setObject: ptr, forKey: key];
    }

    unsafe fn set_dict_number(
        dict: &NSMutableDictionary<AnyObject, AnyObject>,
        key: *mut AnyObject,
        value: f64,
    ) {
        let number = NSNumber::new_f64(value);
        let ptr = &*number as *const NSNumber as *mut AnyObject;
        let _: () = msg_send![&**dict, setObject: ptr, forKey: key];
    }

    /// 把 base64 专辑封面转成 MPMediaItemArtwork 并写入正在播放字典。
    /// 系统自带回退是固定小尺寸的 App 图标，只有提供 artwork 才能显示大专辑图。
    unsafe fn set_dict_artwork(
        dict: &NSMutableDictionary<AnyObject, AnyObject>,
        artwork_base64: &str,
    ) -> bool {
        let trimmed = artwork_base64.trim();
        if trimmed.is_empty() {
            return false;
        }
        let payload = trimmed.split(',').next_back().unwrap_or(trimmed);
        let bytes = match STANDARD.decode(payload) {
            Ok(bytes) if !bytes.is_empty() => bytes,
            _ => return false,
        };
        let data: *mut AnyObject = msg_send![
            class!(NSData),
            dataWithBytes: bytes.as_ptr(),
            length: bytes.len()
        ];
        if data.is_null() {
            return false;
        }
        let image_alloc: *mut AnyObject = msg_send![class!(NSImage), alloc];
        if image_alloc.is_null() {
            return false;
        }
        let image: *mut AnyObject = msg_send![image_alloc, initWithData: data];
        let Some(image) = Retained::from_raw(image) else {
            return false;
        };
        let artwork = make_artwork(image);
        if artwork.is_null() {
            return false;
        }
        let _: () = msg_send![&**dict, setObject: artwork, forKey: MPMediaItemPropertyArtwork];
        true
    }

    /// 用 NSImage 构造 512x512 的 MPMediaItemArtwork（block 内保留图像，避免被提前释放）。
    unsafe fn make_artwork(image: Retained<AnyObject>) -> *mut AnyObject {
        let bounds = NSSize {
            width: 512.0,
            height: 512.0,
        };
        let image_for_block = image.clone();
        let handler: RcBlock<dyn Fn(NSSize) -> *mut AnyObject> = RcBlock::new(
            move |_size: NSSize| -> *mut AnyObject {
                &*image_for_block as *const AnyObject as *mut AnyObject
            },
        );
        let artwork_alloc: *mut AnyObject = msg_send![class!(MPMediaItemArtwork), alloc];
        if artwork_alloc.is_null() {
            return std::ptr::null_mut();
        }
        let artwork: *mut AnyObject = msg_send![
            artwork_alloc,
            initWithBoundsSize: bounds,
            requestHandler: &*handler as *const _ as *mut AnyObject
        ];
        artwork
    }

    /// 新歌封面尚未加载时不再让系统回退成很小的默认图标：
    /// 把 App 图标画在 512x512 深色画布中央（四周留 64px，整体小一圈）作为「正在播放」占位封面。
    unsafe fn set_dict_fallback_artwork(dict: &NSMutableDictionary<AnyObject, AnyObject>) -> bool {
        let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        if app.is_null() {
            return false;
        }
        let icon: *mut AnyObject = msg_send![app, applicationIconImage];
        if icon.is_null() {
            return false;
        }
        let canvas_size = NSSize {
            width: 512.0,
            height: 512.0,
        };
        let canvas_alloc: *mut AnyObject = msg_send![class!(NSImage), alloc];
        if canvas_alloc.is_null() {
            return false;
        }
        let canvas: *mut AnyObject = msg_send![canvas_alloc, initWithSize: canvas_size];
        let Some(canvas) = Retained::from_raw(canvas) else {
            return false;
        };

        let _: () = msg_send![&*canvas, lockFocus];
        let background: *mut AnyObject = msg_send![
            class!(NSColor),
            colorWithCalibratedRed: 0.075f64,
            green: 0.078f64,
            blue: 0.094f64,
            alpha: 1.0f64
        ];
        if !background.is_null() {
            let _: () = msg_send![background, setFill];
            let full_rect = NSRect {
                origin: NSPoint { x: 0.0, y: 0.0 },
                size: canvas_size,
            };
            let _: () = msg_send![class!(NSBezierPath), fillRect: full_rect];
        }
        let inset = 64.0f64;
        let icon_rect = NSRect {
            origin: NSPoint {
                x: inset,
                y: inset,
            },
            size: NSSize {
                width: canvas_size.width - inset * 2.0,
                height: canvas_size.height - inset * 2.0,
            },
        };
        let zero_rect = NSRect {
            origin: NSPoint { x: 0.0, y: 0.0 },
            size: NSSize {
                width: 0.0,
                height: 0.0,
            },
        };
        // NSCompositingOperationSourceOver = 2
        let _: () = msg_send![
            icon,
            drawInRect: icon_rect,
            fromRect: zero_rect,
            operation: 2usize,
            fraction: 1.0f64
        ];
        let _: () = msg_send![&*canvas, unlockFocus];

        let artwork = make_artwork(canvas);
        if artwork.is_null() {
            return false;
        }
        let _: () = msg_send![&**dict, setObject: artwork, forKey: MPMediaItemPropertyArtwork];
        true
    }

    fn update_on_main(info: &MediaInfo) {
        unsafe {
            let center: *mut AnyObject = msg_send![class!(MPNowPlayingInfoCenter), defaultCenter];
            if center.is_null() {
                return;
            }
            if info.title.trim().is_empty() {
                let _: () = msg_send![center, setNowPlayingInfo: std::ptr::null_mut::<AnyObject>()];
                let _: () = msg_send![center, setPlaybackState: 3usize];
                return;
            }
            let dict = NSMutableDictionary::<AnyObject, AnyObject>::new();
            set_dict_string(&dict, MPMediaItemPropertyTitle, &info.title);
            if !info.artist.is_empty() {
                set_dict_string(&dict, MPMediaItemPropertyArtist, &info.artist);
            }
            if !info.album.is_empty() {
                set_dict_string(&dict, MPMediaItemPropertyAlbumTitle, &info.album);
            }
            if let Some(duration) = info.duration.filter(|d| d.is_finite() && *d > 0.0) {
                set_dict_number(&dict, MPMediaItemPropertyPlaybackDuration, duration);
            }
            set_dict_number(
                &dict,
                MPNowPlayingInfoPropertyElapsedPlaybackTime,
                info.position.max(0.0),
            );
            set_dict_number(
                &dict,
                MPNowPlayingInfoPropertyPlaybackRate,
                if info.is_playing { 1.0 } else { 0.0 },
            );
            let mut has_artwork = false;
            if let Some(artwork_base64) = info.artwork_base64.as_deref() {
                has_artwork = set_dict_artwork(&dict, artwork_base64);
            }
            if !has_artwork {
                // 无封面 / 解码失败：使用放大居中并小一圈的 App Logo 兜底
                set_dict_fallback_artwork(&dict);
            }

            let dict_ptr = &*dict as *const _ as *mut AnyObject;
            let _: () = msg_send![center, setNowPlayingInfo: dict_ptr];
            // MPNowPlayingPlaybackState: 1 = Playing, 2 = Paused
            let state: usize = if info.is_playing { 1 } else { 2 };
            let _: () = msg_send![center, setPlaybackState: state];
        }
    }

    pub fn update(app_handle: &AppHandle, info: MediaInfo) {
        let _ = app_handle.run_on_main_thread(move || {
            update_on_main(&info);
        });
    }

    pub fn clear(app_handle: &AppHandle) {
        let _ = app_handle.run_on_main_thread(|| unsafe {
            let center: *mut AnyObject = msg_send![class!(MPNowPlayingInfoCenter), defaultCenter];
            if center.is_null() {
                return;
            }
            let _: () = msg_send![center, setNowPlayingInfo: std::ptr::null_mut::<AnyObject>()];
            let _: () = msg_send![center, setPlaybackState: 3usize];
        });
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use super::MediaInfo;
    use std::sync::Mutex;
    use tauri::{AppHandle, Emitter, Manager};
    use windows::core::{factory, HSTRING};
    use windows::Foundation::TypedEventHandler;
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButton, SystemMediaTransportControlsButtonPressedEventArgs,
    };
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;

    struct WindowsMedia {
        controls: SystemMediaTransportControls,
        _token: Option<i64>,
    }

    // SystemMediaTransportControls 是 agile WinRT 对象，可跨线程调用
    unsafe impl Send for WindowsMedia {}

    static MEDIA: Mutex<Option<WindowsMedia>> = Mutex::new(None);

    pub fn init(app_handle: &AppHandle) {
        let Some(window) = app_handle.get_webview_window("main") else {
            tracing::warn!("Media controls init skipped: main window not found");
            return;
        };
        let Ok(hwnd) = window.hwnd() else {
            tracing::warn!("Media controls init skipped: hwnd unavailable");
            return;
        };
        let result = (|| -> windows::core::Result<WindowsMedia> {
            let interop: ISystemMediaTransportControlsInterop =
                factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>()?;
            let controls: SystemMediaTransportControls =
                unsafe { interop.GetForWindow(HWND(hwnd.0))? };
            controls.SetIsEnabled(true)?;
            controls.SetIsPlayEnabled(true)?;
            controls.SetIsPauseEnabled(true)?;
            controls.SetIsStopEnabled(true)?;
            controls.SetIsNextEnabled(true)?;
            controls.SetIsPreviousEnabled(true)?;
            let updater = controls.DisplayUpdater()?;
            updater.SetType(MediaPlaybackType::Music)?;

            let app = app_handle.clone();
            let handler = TypedEventHandler::new(
                move |_sender,
                      args: windows::core::Ref<
                    SystemMediaTransportControlsButtonPressedEventArgs,
                >| {
                    let Some(args) = args.as_ref() else {
                        return Ok(());
                    };
                    if let Ok(button) = args.Button() {
                        let action = if button == SystemMediaTransportControlsButton::Play {
                            Some("play")
                        } else if button == SystemMediaTransportControlsButton::Pause {
                            Some("pause")
                        } else if button == SystemMediaTransportControlsButton::Stop {
                            Some("stop")
                        } else if button == SystemMediaTransportControlsButton::Next {
                            Some("next")
                        } else if button == SystemMediaTransportControlsButton::Previous {
                            Some("previous")
                        } else {
                            None
                        };
                        if let Some(action) = action {
                            let _ =
                                app.emit("media_control", serde_json::json!({ "action": action }));
                        }
                    }
                    Ok(())
                },
            );
            let token = controls.ButtonPressed(&handler)?;
            Ok(WindowsMedia {
                controls,
                _token: Some(token),
            })
        })();

        match result {
            Ok(media) => {
                if let Ok(mut guard) = MEDIA.lock() {
                    *guard = Some(media);
                }
            }
            Err(e) => tracing::warn!("Windows media controls init failed: {e}"),
        }
    }

    pub fn update(_app_handle: &AppHandle, info: MediaInfo) {
        let Ok(guard) = MEDIA.lock() else {
            return;
        };
        let Some(media) = guard.as_ref() else {
            return;
        };
        let controls = &media.controls;
        let result = (|| -> windows::core::Result<()> {
            if info.title.trim().is_empty() {
                controls.SetPlaybackStatus(MediaPlaybackStatus::Stopped)?;
                let updater = controls.DisplayUpdater()?;
                updater.ClearAll()?;
                updater.Update()?;
                return Ok(());
            }
            let updater = controls.DisplayUpdater()?;
            updater.SetType(MediaPlaybackType::Music)?;
            let props = updater.MusicProperties()?;
            props.SetTitle(&HSTRING::from(info.title.as_str()))?;
            props.SetArtist(&HSTRING::from(info.artist.as_str()))?;
            props.SetAlbumTitle(&HSTRING::from(info.album.as_str()))?;
            updater.Update()?;
            controls.SetPlaybackStatus(if info.is_playing {
                MediaPlaybackStatus::Playing
            } else {
                MediaPlaybackStatus::Paused
            })?;
            Ok(())
        })();
        if let Err(e) = result {
            tracing::debug!("Windows media controls update failed: {e}");
        }
    }

    pub fn clear(_app_handle: &AppHandle) {
        let Ok(guard) = MEDIA.lock() else {
            return;
        };
        let Some(media) = guard.as_ref() else {
            return;
        };
        let _ = media
            .controls
            .SetPlaybackStatus(MediaPlaybackStatus::Stopped);
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod platform {
    use super::MediaInfo;
    use tauri::AppHandle;

    pub fn init(_app_handle: &AppHandle) {}
    pub fn update(_app_handle: &AppHandle, _info: MediaInfo) {}
    pub fn clear(_app_handle: &AppHandle) {}
}
