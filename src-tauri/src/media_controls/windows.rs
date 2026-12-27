//! Windows SMTC（System Media Transport Controls）实现。

use super::mapping;
use super::MediaInfo;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use windows::core::{factory, HSTRING};
use windows::Foundation::{TimeSpan, TypedEventHandler};
use windows::Media::{
    MediaPlaybackStatus, MediaPlaybackType, PlaybackPositionChangeRequestedEventArgs,
    SystemMediaTransportControls, SystemMediaTransportControlsButton,
    SystemMediaTransportControlsButtonPressedEventArgs,
    SystemMediaTransportControlsTimelineProperties,
};
use windows::Storage::Streams::{
    DataWriter, InMemoryRandomAccessStream, RandomAccessStreamReference,
};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;

/// SMTC 按钮对应的内部媒体动作（与前端 `media_control` 事件约定的动作名）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MediaAction {
    Play,
    Pause,
    Stop,
    Next,
    Previous,
}

impl MediaAction {
    fn action_name(self) -> &'static str {
        match self {
            MediaAction::Play => "play",
            MediaAction::Pause => "pause",
            MediaAction::Stop => "stop",
            MediaAction::Next => "next",
            MediaAction::Previous => "previous",
        }
    }
}

struct WindowsMedia {
    controls: SystemMediaTransportControls,
    _token: Option<i64>,
    _seek_token: Option<i64>,
    /// 上一次成功提交的载荷，用于跳过完全重复的更新。
    last_info: Option<MediaInfo>,
    /// 上一次解码封面的规范化 base64 载荷（`None` 表示无封面），避免仅进度/状态变化时重复解码。
    cached_artwork_key: Option<String>,
    /// 与 `cached_artwork_key` 对应的缩略图引用；解码失败时保持 `None`，重复载荷不再重试。
    cached_thumbnail: Option<RandomAccessStreamReference>,
}

// SystemMediaTransportControls 是 agile WinRT 对象，可跨线程调用
unsafe impl Send for WindowsMedia {}

static MEDIA: Mutex<Option<WindowsMedia>> = Mutex::new(None);

/// 把 base64 专辑封面写入内存流并封装为 SMTC 缩略图引用。
///
/// 解码失败/空封面返回 None，调用方不设置 Thumbnail（更新前已 ClearAll，旧封面不会残留）。
fn thumbnail_from_base64(artwork_base64: &str) -> Option<RandomAccessStreamReference> {
    let payload = mapping::artwork_payload(artwork_base64)?;
    let bytes = mapping::decode_base64_payload(payload)?;
    let stream = InMemoryRandomAccessStream::new().ok()?;
    let writer = DataWriter::CreateDataWriter(&stream).ok()?;
    writer.WriteBytes(&bytes).ok()?;
    writer.StoreAsync().ok()?.join().ok()?;
    // 先解除 writer 与流的绑定，避免关闭 writer 时连带关闭内存流；随后回到流起始位置。
    let _ = writer.DetachStream();
    let _ = writer.Close();
    stream.Seek(0).ok()?;
    RandomAccessStreamReference::CreateFromStream(&stream).ok()
}

/// 清零时间线（停止/无曲目时使用）；无有效时长时避免系统保留旧曲目的进度条。
fn reset_timeline(controls: &SystemMediaTransportControls) -> windows::core::Result<()> {
    let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
    let zero = TimeSpan::ZERO;
    timeline.SetStartTime(zero)?;
    timeline.SetEndTime(zero)?;
    timeline.SetMinSeekTime(zero)?;
    timeline.SetMaxSeekTime(zero)?;
    timeline.SetPosition(zero)?;
    controls.UpdateTimelineProperties(&timeline)
}

/// 写入当前曲目的时长/进度/可 seek 区间（单位 100ns）。
fn apply_timeline(
    controls: &SystemMediaTransportControls,
    duration: Option<f64>,
    position: f64,
) -> windows::core::Result<()> {
    let (end_ticks, position_ticks) = mapping::timeline_ticks(duration, position);
    let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
    let zero = TimeSpan::ZERO;
    let end = TimeSpan::from_ticks(end_ticks);
    timeline.SetStartTime(zero)?;
    timeline.SetEndTime(end)?;
    timeline.SetMinSeekTime(zero)?;
    timeline.SetMaxSeekTime(end)?;
    timeline.SetPosition(TimeSpan::from_ticks(position_ticks))?;
    controls.UpdateTimelineProperties(&timeline)
}

/// 清空 SMTC 展示内容（元信息/封面/时间线）并置为 Stopped。
fn clear_display(controls: &SystemMediaTransportControls) -> windows::core::Result<()> {
    controls.SetPlaybackStatus(MediaPlaybackStatus::Stopped)?;
    let updater = controls.DisplayUpdater()?;
    updater.ClearAll()?;
    updater.Update()?;
    reset_timeline(controls)
}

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
        let controls: SystemMediaTransportControls = unsafe { interop.GetForWindow(HWND(hwnd.0))? };
        controls.SetIsEnabled(true)?;
        controls.SetIsPlayEnabled(true)?;
        controls.SetIsPauseEnabled(true)?;
        controls.SetIsStopEnabled(true)?;
        controls.SetIsNextEnabled(true)?;
        controls.SetIsPreviousEnabled(true)?;
        let updater = controls.DisplayUpdater()?;
        updater.SetType(MediaPlaybackType::Music)?;

        let app = app_handle.clone();
        let handler =
            TypedEventHandler::new(
                move |_sender,
                      args: windows::core::Ref<
                    SystemMediaTransportControlsButtonPressedEventArgs,
                >| {
                    let Some(args) = args.as_ref() else {
                        return Ok(());
                    };
                    if let Ok(button) = args.Button() {
                        let action = match button {
                            SystemMediaTransportControlsButton::Play => Some(MediaAction::Play),
                            SystemMediaTransportControlsButton::Pause => Some(MediaAction::Pause),
                            SystemMediaTransportControlsButton::Stop => Some(MediaAction::Stop),
                            SystemMediaTransportControlsButton::Next => Some(MediaAction::Next),
                            SystemMediaTransportControlsButton::Previous => {
                                Some(MediaAction::Previous)
                            }
                            _ => None,
                        };
                        if let Some(action) = action {
                            let _ = app.emit(
                                "media_control",
                                serde_json::json!({ "action": action.action_name() }),
                            );
                        }
                    }
                    Ok(())
                },
            );
        let token = controls.ButtonPressed(&handler)?;

        let seek_app = app_handle.clone();
        let seek_handler = TypedEventHandler::new(
            move |_sender, args: windows::core::Ref<PlaybackPositionChangeRequestedEventArgs>| {
                let Some(args) = args.as_ref() else {
                    return Ok(());
                };
                if let Ok(requested) = args.RequestedPlaybackPosition() {
                    let position = mapping::ticks_to_seconds(requested.duration);
                    let _ = seek_app.emit(
                        "media_control",
                        serde_json::json!({ "action": "seek", "position": position }),
                    );
                }
                Ok(())
            },
        );
        let seek_token = controls.PlaybackPositionChangeRequested(&seek_handler)?;

        Ok(WindowsMedia {
            controls,
            _token: Some(token),
            _seek_token: Some(seek_token),
            last_info: None,
            cached_artwork_key: None,
            cached_thumbnail: None,
        })
    })();

    match result {
        Ok(media) => match MEDIA.lock() {
            Ok(mut guard) => *guard = Some(media),
            Err(_) => tracing::warn!("Windows media controls init failed: MEDIA lock poisoned"),
        },
        Err(e) => tracing::warn!("Windows media controls init failed: {e}"),
    }
}

/// 按需更新 SMTC：仅元信息/封面变化时重建 `DisplayUpdater` 与缩略图，
/// 仅播放状态或时间线变化时走轻量路径。
#[allow(clippy::too_many_arguments)]
fn apply_update(
    controls: &SystemMediaTransportControls,
    metadata_changed: bool,
    playback_changed: bool,
    timeline_changed: bool,
    info: &MediaInfo,
    cached_artwork_key: &mut Option<String>,
    cached_thumbnail: &mut Option<RandomAccessStreamReference>,
) -> windows::core::Result<()> {
    if metadata_changed {
        let updater = controls.DisplayUpdater()?;
        // 先清空上一首的元信息/封面，再写入当前曲目，避免无封面新歌沿用旧缩略图。
        updater.ClearAll()?;
        updater.SetType(MediaPlaybackType::Music)?;
        let props = updater.MusicProperties()?;
        props.SetTitle(&HSTRING::from(info.title.as_str()))?;
        if !info.artist.is_empty() {
            props.SetArtist(&HSTRING::from(info.artist.as_str()))?;
        }
        if !info.album.is_empty() {
            props.SetAlbumTitle(&HSTRING::from(info.album.as_str()))?;
        }
        match info
            .artwork_base64
            .as_deref()
            .and_then(mapping::artwork_payload)
        {
            Some(payload) => {
                let cache_hit = cached_artwork_key.as_deref() == Some(payload);
                if !cache_hit {
                    let thumbnail = info
                        .artwork_base64
                        .as_deref()
                        .and_then(thumbnail_from_base64);
                    *cached_artwork_key = Some(payload.to_string());
                    *cached_thumbnail = thumbnail;
                }
                if let Some(thumbnail) = cached_thumbnail.as_ref() {
                    updater.SetThumbnail(thumbnail)?;
                }
            }
            None => {
                *cached_artwork_key = None;
                *cached_thumbnail = None;
            }
        }
        updater.Update()?;
    }
    if metadata_changed || playback_changed {
        controls.SetPlaybackStatus(if info.is_playing {
            MediaPlaybackStatus::Playing
        } else {
            MediaPlaybackStatus::Paused
        })?;
    }
    if metadata_changed || timeline_changed {
        apply_timeline(controls, info.duration, info.position)?;
    }
    Ok(())
}

pub fn update(_app_handle: &AppHandle, mut info: MediaInfo) -> Result<(), String> {
    let mut guard = MEDIA
        .lock()
        .map_err(|_| "Windows media controls lock poisoned".to_string())?;
    let Some(media) = guard.as_mut() else {
        return Err("Windows SMTC not initialized".to_string());
    };
    if mapping::is_blank(&info.title) {
        clear_display(&media.controls)
            .map_err(|e| format!("Windows media controls clear failed: {e}"))?;
        media.last_info = None;
        media.cached_artwork_key = None;
        media.cached_thumbnail = None;
        return Ok(());
    }
    // 前端同一首歌/同一封面后续会省略 artwork_base64，由后端沿用上次封面；显式空串仍会清空。
    mapping::resolve_artwork_update(media.last_info.as_ref(), &mut info);
    if media
        .last_info
        .as_ref()
        .is_some_and(|prev| mapping::same_now_playing(prev, &info))
    {
        return Ok(());
    }
    let (metadata_changed, playback_changed, timeline_changed) = match media.last_info.as_ref() {
        Some(prev) => (
            !mapping::same_display_metadata(prev, &info),
            prev.is_playing != info.is_playing,
            mapping::timeline_ticks(prev.duration, prev.position)
                != mapping::timeline_ticks(info.duration, info.position),
        ),
        None => (true, true, true),
    };
    if !metadata_changed && !playback_changed && !timeline_changed {
        // 差异仅在 100ns ticks 量化精度以下：没有平台侧有效变化，记录载荷避免重复计算。
        media.last_info = Some(info);
        return Ok(());
    }
    let result = apply_update(
        &media.controls,
        metadata_changed,
        playback_changed,
        timeline_changed,
        &info,
        &mut media.cached_artwork_key,
        &mut media.cached_thumbnail,
    );
    match result {
        Ok(()) => {
            media.last_info = Some(info);
            Ok(())
        }
        Err(e) => Err(format!("Windows media controls update failed: {e}")),
    }
}

pub fn clear(_app_handle: &AppHandle) -> Result<(), String> {
    let mut guard = MEDIA
        .lock()
        .map_err(|_| "Windows media controls lock poisoned".to_string())?;
    let Some(media) = guard.as_mut() else {
        return Err("Windows SMTC not initialized".to_string());
    };
    clear_display(&media.controls)
        .map_err(|e| format!("Windows media controls clear failed: {e}"))?;
    media.last_info = None;
    media.cached_artwork_key = None;
    media.cached_thumbnail = None;
    Ok(())
}
