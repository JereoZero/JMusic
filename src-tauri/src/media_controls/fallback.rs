//! 非 macOS / Windows 平台：无系统媒体控制集成，全部 no-op（不阻塞应用启动）。

use super::MediaInfo;
use tauri::AppHandle;

pub fn init(_app_handle: &AppHandle) {}

pub fn update(_app_handle: &AppHandle, _info: MediaInfo) -> Result<(), String> {
    Ok(())
}

pub fn clear(_app_handle: &AppHandle) -> Result<(), String> {
    Ok(())
}
