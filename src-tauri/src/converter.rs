//! 外部格式工具集成：调用 `um`（unlock-music CLI）解锁加密歌曲，
//! 调用 `ffmpeg` 把当前构建仍不支持的格式（标准构建的 APE/WMA/WavPack/TTA；
//! Pro 构建的 WVC 等）转码为 FLAC。
//!
//! 设计原则：
//! - **不内置解密/解码实现**：工具由用户提供，避免把 DRM 绕过逻辑打进应用；
//! - 转换结果输出到 `{music_folder}/Unlocked`，原文件保持不变；
//! - 转换完成后只扫描输出目录（`CleanupScope::Folder`），复用现有扫描/入库链路；
//! - 全部通过 `Command` 直接传参，不经过 shell，避免注入。
//!
//! 子模块职责（#192 拆分）：
//! - [`tool`]：工具发现/配置解析/状态、输出路径、加密与不支持格式输入筛选；
//! - [`cache`]：播放解密缓存（NCM 内置解密 / `um` 回退）、缓存清理与音频产物有效性校验；
//! - [`batch`]：批量转换主循环、`um` staging 落盘与 FFmpeg 转码/校验；
//! - [`process`]：外部子进程执行、超时回收与错误文本截断；
//! - [`gc`]：`Unlocked` 下孤儿/失效身份目录回收。
//!
//! 对外 API 保持原路径（`crate::converter::*`）不变。

use serde::Serialize;

#[cfg(not(feature = "aura-beta"))]
mod batch;
mod cache;
#[cfg(not(feature = "aura-beta"))]
mod gc;
mod process;
mod tool;

#[cfg(not(feature = "aura-beta"))]
pub use batch::run_conversion;
pub use cache::{
    begin_playback_prefetch, cancel_active_playback_prefetch, is_playback_prefetch_cancelled,
    prepare_playback_path, prepare_playback_path_prefetch,
};
#[allow(unused_imports)]
#[cfg(not(feature = "aura-beta"))]
pub use tool::{
    collect_unsupported_files, filter_encrypted_paths, get_status, output_folder,
    output_parent_for, OUTPUT_DIR_NAME,
};
#[allow(unused_imports)] // 保持原单文件模块的 crate::converter::* 导出兼容
pub use tool::{resolve_tool, resolve_tool_from_db};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ConvertKind {
    Encrypted,
    Unsupported,
}

#[cfg(not(feature = "aura-beta"))]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionSummary {
    pub total: usize,
    pub converted: usize,
    pub skipped: usize,
    pub failed: usize,
    pub output_folder: String,
    pub errors: Vec<ConversionError>,
    /// 转换完成后扫描输出目录失败时的错误（转换本身可能已成功）。
    pub scan_error: Option<String>,
}

#[cfg(not(feature = "aura-beta"))]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionError {
    pub path: String,
    pub error: String,
}

#[cfg(not(feature = "aura-beta"))]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertProgress {
    pub kind: ConvertKind,
    pub processed: usize,
    pub total: usize,
    pub current: String,
    /// converting / done / failed
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConverterStatus {
    pub encrypted_count: usize,
    pub unsupported_count: usize,
    /// 实际解析到的可执行文件路径（未检测到为 None）
    pub um_path: Option<String>,
    pub ffmpeg_path: Option<String>,
    pub output_folder: String,
}

#[cfg(all(test, not(feature = "aura-beta")))]
mod tests;
