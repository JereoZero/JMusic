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
    writer.StoreAsync().ok()?.get().ok()?;
    // 先解除 writer 与流的绑定，避免关闭 writer 时连带关闭内存流；随后回到流起始位置。
    let _ = writer.DetachStream();
    let _ = writer.Close();
    stream.Seek(0).ok()?;
    RandomAccessStreamReference::CreateFromStream(&stream).ok()
}

/// 清零时间线（停止/无曲目时使用）；无有效时长时避免系统保留旧曲目的进度条。
fn reset_timeline(controls: &SystemMediaTransportControls) -> windows::core::Result<()> {
    let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
    let zero = TimeSpan { Duration: 0 };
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
    let zero = TimeSpan { Duration: 0 };
    let end = TimeSpan {
        Duration: end_ticks,
    };
    timeline.SetStartTime(zero)?;
    timeline.SetEndTime(end)?;
    timeline.SetMinSeekTime(zero)?;
    timeline.SetMaxSeekTime(end)?;
    timeline.SetPosition(TimeSpan {
        Duration: position_ticks,
    })?;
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
                    let position = mapping::ticks_to_seconds(requested.Duration);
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
        if mapping::is_blank(&info.title) {
            clear_display(controls)?;
            return Ok(());
        }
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
        if let Some(artwork_base64) = info.artwork_base64.as_deref() {
            if let Some(thumbnail) = thumbnail_from_base64(artwork_base64) {
                updater.SetThumbnail(&thumbnail)?;
            }
        }
        updater.Update()?;
        controls.SetPlaybackStatus(if info.is_playing {
            MediaPlaybackStatus::Playing
        } else {
            MediaPlaybackStatus::Paused
        })?;
        apply_timeline(controls, info.duration, info.position)?;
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
    if let Err(e) = clear_display(&media.controls) {
        tracing::debug!("Windows media controls clear failed: {e}");
    }
}
