//! 系统「正在播放」与媒体键集成（macOS MediaPlayer / Windows SMTC）。
//!
//! - 前端在切歌 / 播放暂停 / seek 时调用 `update_media_controls` 同步元信息
//! - 系统媒体键（耳机线控、键盘 F7/F8/F9、控制中心、锁屏）触发的事件通过
//!   `media_control` 事件转给前端，复用现有 playerStore 控制逻辑
//! - 其他平台为 no-op（不阻塞应用启动）
//!
//! 平台实现按目录拆分：`media_controls/macos.rs` / `windows.rs` / `fallback.rs`，
//! 平台无关的纯映射与清洗逻辑在 `media_controls/mapping.rs`。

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

mod mapping;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod fallback;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
use fallback as platform;
#[cfg(target_os = "macos")]
use macos as platform;
#[cfg(target_os = "windows")]
use windows as platform;

pub fn init(app_handle: &AppHandle) {
    platform::init(app_handle);
}

/// 同步系统「正在播放」状态。
///
/// 完全重复的载荷由平台层去重跳过；返回值用于命令层反馈失败。
/// macOS 主线程闭包内的系统调用错误通过 oneshot 带回（S6-17）；Windows 返回实际 SMTC 更新结果。
#[cfg(target_os = "macos")]
pub async fn update(app_handle: &AppHandle, info: MediaInfo) -> Result<(), String> {
    platform::update(app_handle, info).await
}

#[cfg(not(target_os = "macos"))]
pub fn update(app_handle: &AppHandle, info: MediaInfo) -> Result<(), String> {
    platform::update(app_handle, info)
}

#[cfg(target_os = "macos")]
pub async fn clear(app_handle: &AppHandle) -> Result<(), String> {
    platform::clear(app_handle).await
}

#[cfg(not(target_os = "macos"))]
pub fn clear(app_handle: &AppHandle) -> Result<(), String> {
    platform::clear(app_handle)
}
