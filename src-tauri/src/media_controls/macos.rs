//! macOS MediaPlayer（Now Playing）实现。

use super::mapping;
use super::MediaInfo;
use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{class, msg_send, sel};
use objc2_foundation::{NSMutableDictionary, NSNumber, NSPoint, NSRect, NSSize, NSString};
use std::cell::{Cell, RefCell};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter};

#[allow(clippy::duplicated_attributes)]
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
    /// 上一次成功写入的 Now Playing 元信息与字典，用于跳过重复载荷并复用字典
    static NOW_PLAYING_CACHE: RefCell<Option<NowPlayingCache>> = const { RefCell::new(None) };
    /// 最近一次构建的封面对象（按规范化 base64 载荷缓存，含 App Logo 兜底）
    static ARTWORK_CACHE: RefCell<Option<ArtworkCache>> = const { RefCell::new(None) };
    /// 是否已清空系统 Now Playing（避免重复的 clear/空白标题调用重复操作）
    static LAST_CLEARED: Cell<bool> = const { Cell::new(false) };
}

struct NowPlayingCache {
    info: MediaInfo,
    dict: Retained<NSMutableDictionary<AnyObject, AnyObject>>,
}

struct ArtworkCache {
    key: Option<String>,
    artwork: Option<Retained<AnyObject>>,
}

enum DictChoice {
    Skip,
    Reuse(Retained<NSMutableDictionary<AnyObject, AnyObject>>),
    Rebuild,
}

pub fn init(app_handle: &AppHandle) {
    if INITIALIZED.swap(true, Ordering::SeqCst) {
        return;
    }
    // MPRemoteCommandCenter 必须在主线程访问
    let app = app_handle.clone();
    let _ = app_handle.run_on_main_thread(move || unsafe {
        let center: *mut AnyObject = msg_send![class!(MPRemoteCommandCenter), sharedCommandCenter];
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

/// 把 base64 专辑封面转成 MPMediaItemArtwork；解码失败/空封面返回 None。
/// 系统自带回退是固定小尺寸的 App 图标，只有提供 artwork 才能显示大专辑图。
unsafe fn build_data_artwork(artwork_base64: &str) -> Option<Retained<AnyObject>> {
    let payload = mapping::artwork_payload(artwork_base64)?;
    let bytes = mapping::decode_base64_payload(payload)?;
    let data: *mut AnyObject = msg_send![
        class!(NSData),
        dataWithBytes: bytes.as_ptr(),
        length: bytes.len()
    ];
    if data.is_null() {
        return None;
    }
    let image_alloc: *mut AnyObject = msg_send![class!(NSImage), alloc];
    if image_alloc.is_null() {
        return None;
    }
    let image: *mut AnyObject = msg_send![image_alloc, initWithData: data];
    let image = Retained::from_raw(image)?;
    make_artwork(image)
}

/// 用 NSImage 构造 512x512 的 MPMediaItemArtwork（block 内保留图像，避免被提前释放）。
unsafe fn make_artwork(image: Retained<AnyObject>) -> Option<Retained<AnyObject>> {
    let bounds = NSSize {
        width: 512.0,
        height: 512.0,
    };
    let image_for_block = image.clone();
    let handler: RcBlock<dyn Fn(NSSize) -> *mut AnyObject> =
        RcBlock::new(move |_size: NSSize| -> *mut AnyObject {
            &*image_for_block as *const AnyObject as *mut AnyObject
        });
    let artwork_alloc: *mut AnyObject = msg_send![class!(MPMediaItemArtwork), alloc];
    if artwork_alloc.is_null() {
        return None;
    }
    let artwork: *mut AnyObject = msg_send![
        artwork_alloc,
        initWithBoundsSize: bounds,
        requestHandler: &*handler as *const _ as *mut AnyObject
    ];
    Retained::from_raw(artwork)
}

/// 新歌封面尚未加载时不再让系统回退成很小的默认图标：
/// 把 App 图标画在 512x512 深色画布中央（四周留 64px，整体小一圈）作为「正在播放」占位封面。
unsafe fn build_fallback_artwork() -> Option<Retained<AnyObject>> {
    let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
    if app.is_null() {
        return None;
    }
    let icon: *mut AnyObject = msg_send![app, applicationIconImage];
    if icon.is_null() {
        return None;
    }
    let canvas_size = NSSize {
        width: 512.0,
        height: 512.0,
    };
    let canvas_alloc: *mut AnyObject = msg_send![class!(NSImage), alloc];
    if canvas_alloc.is_null() {
        return None;
    }
    let canvas: *mut AnyObject = msg_send![canvas_alloc, initWithSize: canvas_size];
    let canvas = Retained::from_raw(canvas)?;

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
        origin: NSPoint { x: inset, y: inset },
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

    make_artwork(canvas)
}

unsafe fn set_dict_artwork(
    dict: &NSMutableDictionary<AnyObject, AnyObject>,
    artwork: &Retained<AnyObject>,
) {
    let ptr = &**artwork as *const AnyObject as *mut AnyObject;
    let _: () = msg_send![&**dict, setObject: ptr, forKey: MPMediaItemPropertyArtwork];
}

/// 按封面载荷缓存 artwork，重复更新（暂停/恢复/seek/仅元信息变化）不重复解码 base64 与构造 NSImage。
unsafe fn resolve_artwork(artwork_base64: Option<&str>) -> Option<Retained<AnyObject>> {
    let key = artwork_base64
        .and_then(mapping::artwork_payload)
        .map(str::to_owned);
    let cached = ARTWORK_CACHE.with(|cell| {
        let borrow = cell.borrow();
        borrow
            .as_ref()
            .filter(|cache| cache.key == key)
            .map(|cache| cache.artwork.clone())
    });
    if let Some(artwork) = cached {
        return artwork;
    }
    let artwork = match artwork_base64 {
        Some(raw) => build_data_artwork(raw).or_else(|| build_fallback_artwork()),
        None => build_fallback_artwork(),
    };
    let artwork_for_cache = artwork.clone();
    ARTWORK_CACHE.with(|cell| {
        *cell.borrow_mut() = Some(ArtworkCache {
            key,
            artwork: artwork_for_cache,
        });
    });
    artwork
}

fn clear_on_main() -> Result<(), String> {
    unsafe {
        let center: *mut AnyObject = msg_send![class!(MPNowPlayingInfoCenter), defaultCenter];
        if center.is_null() {
            return Err("MPNowPlayingInfoCenter unavailable".to_string());
        }
        let already_cleared = LAST_CLEARED.with(|flag| flag.get())
            && NOW_PLAYING_CACHE.with(|cell| cell.borrow().is_none());
        if already_cleared {
            return Ok(());
        }
        let _: () = msg_send![center, setNowPlayingInfo: std::ptr::null_mut::<AnyObject>()];
        let _: () = msg_send![center, setPlaybackState: 3usize];
    }
    NOW_PLAYING_CACHE.with(|cell| {
        *cell.borrow_mut() = None;
    });
    LAST_CLEARED.with(|flag| flag.set(true));
    Ok(())
}

fn update_on_main(info: &MediaInfo) -> Result<(), String> {
    if mapping::is_blank(&info.title) {
        return clear_on_main();
    }
    // 前端同一首歌/同一封面后续会省略 artwork_base64，由后端沿用上次封面；显式空串仍会清空。
    let mut effective = info.clone();
    NOW_PLAYING_CACHE.with(|cell| {
        if let Some(cache) = cell.borrow().as_ref() {
            mapping::resolve_artwork_update(Some(&cache.info), &mut effective);
        }
    });
    let info = &effective;
    unsafe {
        let center: *mut AnyObject = msg_send![class!(MPNowPlayingInfoCenter), defaultCenter];
        if center.is_null() {
            return Err("MPNowPlayingInfoCenter unavailable".to_string());
        }
        let choice = NOW_PLAYING_CACHE.with(|cell| {
            let borrow = cell.borrow();
            match borrow.as_ref() {
                Some(cache) if mapping::same_now_playing(&cache.info, info) => DictChoice::Skip,
                Some(cache)
                    if mapping::same_display_metadata(&cache.info, info)
                        && mapping::same_duration(&cache.info, info) =>
                {
                    DictChoice::Reuse(cache.dict.clone())
                }
                _ => DictChoice::Rebuild,
            }
        });
        let dict = match choice {
            DictChoice::Skip => return Ok(()),
            DictChoice::Reuse(dict) => {
                set_dict_number(
                    &dict,
                    MPNowPlayingInfoPropertyElapsedPlaybackTime,
                    mapping::clamp_position(info.position),
                );
                set_dict_number(
                    &dict,
                    MPNowPlayingInfoPropertyPlaybackRate,
                    mapping::playback_rate(info.is_playing),
                );
                dict
            }
            DictChoice::Rebuild => {
                let dict = NSMutableDictionary::<AnyObject, AnyObject>::new();
                set_dict_string(&dict, MPMediaItemPropertyTitle, &info.title);
                if !info.artist.is_empty() {
                    set_dict_string(&dict, MPMediaItemPropertyArtist, &info.artist);
                }
                if !info.album.is_empty() {
                    set_dict_string(&dict, MPMediaItemPropertyAlbumTitle, &info.album);
                }
                if let Some(duration) = mapping::valid_duration(info.duration) {
                    set_dict_number(&dict, MPMediaItemPropertyPlaybackDuration, duration);
                }
                set_dict_number(
                    &dict,
                    MPNowPlayingInfoPropertyElapsedPlaybackTime,
                    mapping::clamp_position(info.position),
                );
                set_dict_number(
                    &dict,
                    MPNowPlayingInfoPropertyPlaybackRate,
                    mapping::playback_rate(info.is_playing),
                );
                if let Some(artwork) = resolve_artwork(info.artwork_base64.as_deref()) {
                    set_dict_artwork(&dict, &artwork);
                }
                dict
            }
        };

        let dict_ptr = &*dict as *const _ as *mut AnyObject;
        let _: () = msg_send![center, setNowPlayingInfo: dict_ptr];
        // MPNowPlayingPlaybackState: 1 = Playing, 2 = Paused
        let state = mapping::playback_state_code(info.is_playing);
        let _: () = msg_send![center, setPlaybackState: state];
        let cache_info = info.clone();
        NOW_PLAYING_CACHE.with(|cell| {
            *cell.borrow_mut() = Some(NowPlayingCache {
                info: cache_info,
                dict,
            });
        });
    }
    LAST_CLEARED.with(|flag| flag.set(false));
    Ok(())
}

/// 把主线程闭包的结果通过 oneshot 带回异步命令层（S6-17）。
///
/// `dispatch` 只负责把任务排到主线程（不阻塞主线程）；闭包内的真实执行错误、
/// 派发失败与任务被丢弃都会以 `Err` 返回给命令层，由命令层统一去重记录并回传前端。
async fn run_on_main_result<T, F, D>(task: F, dispatch: D) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
    D: FnOnce(Box<dyn FnOnce() + Send + 'static>) -> Result<(), String>,
{
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<T, String>>();
    let wrapped: Box<dyn FnOnce() + Send + 'static> = Box::new(move || {
        let _ = tx.send(task());
    });
    dispatch(wrapped)?;
    rx.await
        .map_err(|_| "main-thread media control task cancelled".to_string())?
}

pub async fn update(app_handle: &AppHandle, info: MediaInfo) -> Result<(), String> {
    let handle = app_handle.clone();
    run_on_main_result(
        move || update_on_main(&info),
        move |task| {
            handle
                .run_on_main_thread(task)
                .map_err(|error| format!("dispatch media controls update failed: {error}"))
        },
    )
    .await
}

pub async fn clear(app_handle: &AppHandle) -> Result<(), String> {
    let handle = app_handle.clone();
    run_on_main_result(clear_on_main, move |task| {
        handle
            .run_on_main_thread(task)
            .map_err(|error| format!("dispatch media controls clear failed: {error}"))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::run_on_main_result;

    #[tokio::test]
    async fn run_on_main_result_propagates_closure_error() {
        let result: Result<(), String> = run_on_main_result(
            || Err("simulated main-thread failure".to_string()),
            |task| {
                task();
                Ok(())
            },
        )
        .await;
        assert_eq!(result.unwrap_err(), "simulated main-thread failure");
    }

    #[tokio::test]
    async fn run_on_main_result_propagates_success() {
        let result: Result<u32, String> = run_on_main_result(
            || Ok(7),
            |task| {
                task();
                Ok(())
            },
        )
        .await;
        assert_eq!(result.unwrap(), 7);
    }

    #[tokio::test]
    async fn run_on_main_result_reports_dispatch_failure() {
        let result: Result<(), String> =
            run_on_main_result(|| Ok(()), |_task| Err("dispatch failed".to_string())).await;
        assert_eq!(result.unwrap_err(), "dispatch failed");
    }

    #[tokio::test]
    async fn run_on_main_result_reports_cancelled_task() {
        let result: Result<(), String> = run_on_main_result(|| Ok(()), |_task| Ok(())).await;
        assert_eq!(
            result.unwrap_err(),
            "main-thread media control task cancelled"
        );
    }
}
