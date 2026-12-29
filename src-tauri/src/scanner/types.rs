//! 扫描相关公共类型：结果载体、统计摘要、错误负载与清理范围。

use crate::database::Song;
use serde::Serialize;
use ts_rs::TS;

/// 扫描的内部结果（只在后端使用，不再通过 IPC 回传整库歌曲）。
pub struct ScanResult {
    pub normal_songs: Vec<Song>,
    pub encrypted_songs: Vec<Song>,
    pub metadata_errors: Vec<String>,
    /// 增量扫描跳过的未变文件数（mtime 匹配，无需重新提取元数据）
    pub skipped: usize,
    /// 本次 WalkDir 实际见到的全部文件路径（含增量跳过/不支持格式）。
    /// 供扫描后清理直接复用，避免对全库再 stat 一遍（#250）。
    pub seen_paths: Vec<String>,
}

/// 扫描**并写库**完成后广播给前端、同时作为 `scan_folder` 返回值的统计与封面变更信息。
///
/// 为什么只回传统计而不是完整歌曲列表：`Song` 含 base64 封面（单张可达 20MB），
/// 大曲库下整库回传会让后端内存、serde JSON、IPC、前端 JS 各持一份，直接拖垮应用；
/// 而前端只消费计数与少量发生变化的封面路径（未变化时为空）。
///
/// 前端据此重新拉取曲库。为什么需要这个事件：启动时的自动扫描是后台异步任务
/// （main.rs 的 setup 里 spawn），而前端挂载时的 `get_songs` 几乎必然先返回 ——
/// 空库首启时它是毫秒级的，扫描却要走文件系统 + 提取元数据。没有完成通知，
/// 界面会一直停在「曲库为空」，用户只能手动下拉刷新或进设置重新扫描。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct ScanSummary {
    /// 本次发现的正常歌曲数
    pub normal: usize,
    /// 本次发现的加密歌曲数
    pub encrypted: usize,
    /// 因 mtime + size 均未变而跳过元数据提取的文件数
    pub skipped: usize,
    /// 元数据提取失败的文件数
    pub metadata_errors: usize,
    /// 实际成功写入/更新的正常 + 加密歌曲数
    pub saved: usize,
    /// 写库失败的歌曲数
    pub save_failed: usize,
    /// 本次新增/更新歌曲中带封面的数量
    pub covers: usize,
    /// 本次新增/更新歌曲中带歌词（.lrc 或内嵌）的数量
    pub lyrics: usize,
    /// 资料目录同步是否实际改写了应用缓存中的歌手头像内容。
    /// 未变化时前端保留已加载头像缓存，避免扫描完成后头像重新请求与闪空。
    pub artist_avatars_changed: bool,
    /// 本次扫描/资料目录同步中封面 token 发生变化或被移除的已存在歌曲路径。
    /// 供前端只失效受影响的封面缓存，未变化时保留已加载封面。
    /// 为 `None` 表示扫描前后封面快照不完整、无法判断变化范围，前端应回退为全量失效。
    pub changed_cover_paths: Option<Vec<String>>,
}

/// 按路径子集强制刷新歌曲元数据后的统计（界面内「刷新」用）。
///
/// 与 [`ScanSummary`] 不同：不遍历文件夹、不做 mtime 增量跳过，也不清理库中记录；
/// 只对给定路径重新提取标签/封面并重新统计歌词，供「我喜欢」「专辑」「歌单」等
/// 界面刷新各自范围内的歌曲信息与封面。
#[derive(Debug, Clone, Copy, Serialize, TS)]
#[ts(export)]
pub struct RefreshSummary {
    /// 去重且通过路径校验后实际尝试刷新的歌曲数
    pub requested: usize,
    /// 成功写回数据库的歌曲数
    pub refreshed: usize,
    /// 刷新失败/文件缺失/元数据提取异常的数量
    pub failed: usize,
    /// 刷新歌曲中带封面的数量
    pub covers: usize,
    /// 刷新歌曲中带歌词（.lrc 或内嵌）的数量
    pub lyrics: usize,
    /// 全库资料目录同步是否改到了本次刷新路径之外的歌曲封面（前端需扩大缓存失效范围）
    pub external_covers_changed: bool,
    /// 资料目录同步是否实际改写了应用缓存中的歌手头像内容（未变化时前端保留头像缓存）
    pub artist_avatars_changed: bool,
}

/// 扫描失败时广播给前端的负载
#[derive(Debug, Clone, Serialize)]
pub struct ScanErrorPayload {
    pub message: String,
}

/// 清理「已不存在的歌曲记录」的范围。
#[derive(Debug, Clone, Copy)]
pub enum CleanupScope {
    /// 扫描主文件夹：全局清理所有已不在磁盘上的歌曲记录
    Global,
    /// 扫描子文件夹：只清理该文件夹范围，避免误删其他文件夹（如未挂载的外接盘）的歌曲
    Folder,
}
