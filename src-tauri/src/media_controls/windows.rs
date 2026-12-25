//! Windows SMTC（System Media Transport Controls）实现。

use super::mapping;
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
        if mapping::is_blank(&info.title) {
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
