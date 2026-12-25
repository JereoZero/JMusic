//! 外部格式工具集成：调用 `um`（unlock-music CLI）解锁加密歌曲，
//! 调用 `ffmpeg` 把 APE/WMA/WavPack/TTA 等不支持的格式转码为 FLAC。
//!
//! 设计原则：
//! - **不内置解密/解码实现**：工具由用户提供，避免把 DRM 绕过逻辑打进应用；
//! - 转换结果输出到 `{music_folder}/Unlocked`，原文件保持不变；
//! - 转换完成后只扫描输出目录（`CleanupScope::Folder`），复用现有扫描/入库链路；
//! - 全部通过 `Command` 直接传参，不经过 shell，避免注入。

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};

use md5::compute as md5_compute;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::process::Command;
use tracing::{info, warn};
use walkdir::WalkDir;

use crate::constants::{
    is_encrypted_extension, NORMAL_AUDIO_EXTENSIONS, UNSUPPORTED_AUDIO_EXTENSIONS,
};
use crate::database::Database;

/// 转换结果输出目录名（位于音乐文件夹下）。
pub const OUTPUT_DIR_NAME: &str = "Unlocked";
/// 单个文件的转换超时。
const PROCESS_TIMEOUT: Duration = Duration::from_secs(600);
/// 错误信息回传前截断，避免把整段 stderr 塞进 IPC。
const MAX_ERROR_CHARS: usize = 500;

/// 同一时间只允许一个转换任务，避免重复点击/多入口并发写同一输出目录。
static CONVERSION_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// 播放时解密缓存目录名（位于应用本地数据目录，不进入音乐库扫描范围）。
const PLAYBACK_CACHE_DIR: &str = "playback_cache";
/// 播放缓存的最大保留时间，过期文件在首次解密时顺带清理。
const PLAYBACK_CACHE_MAX_AGE: Duration = Duration::from_secs(30 * 24 * 60 * 60);
/// 播放解密串行化，避免同一首/多首同时解密互相干扰。
static PLAYBACK_DECRYPT_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static PLAYBACK_CACHE_CLEANED: AtomicBool = AtomicBool::new(false);

/// 面向界面的通用错误：不暴露解密/加密格式细节。
const UNSUPPORTED_PLAYBACK_ERROR: &str = "无法播放该文件（格式不受支持）";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ConvertKind {
    Encrypted,
    Unsupported,
}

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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionError {
    pub path: String,
    pub error: String,
}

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

/// 解析可执行文件：配置了路径就只认配置值（无效时返回 None，不静默回退）；
/// 未配置时从 PATH 与 macOS 常见 Homebrew 目录中查找。
pub fn resolve_tool(configured: Option<&str>, name: &str) -> Option<PathBuf> {
    if let Some(raw) = configured.map(str::trim).filter(|value| !value.is_empty()) {
        let path = PathBuf::from(raw);
        return is_executable_file(&path).then_some(path);
    }
    find_in_path(name)
}

fn find_in_path(name: &str) -> Option<PathBuf> {
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            let candidate = dir.join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
            // Windows 下 PATH 里通常只有带扩展名的 ffmpeg.exe / um.exe，dir.join("ffmpeg") 找不到
            #[cfg(windows)]
            {
                if Path::new(name).extension().is_none() {
                    for ext in ["exe", "cmd", "bat", "com"] {
                        let with_ext = dir.join(format!("{name}.{ext}"));
                        if is_executable_file(&with_ext) {
                            return Some(with_ext);
                        }
                    }
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        for dir in ["/opt/homebrew/bin", "/usr/local/bin"] {
            let candidate = Path::new(dir).join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn is_executable_file(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(path)
            .map(|meta| meta.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub fn output_folder(music_folder: &str) -> PathBuf {
    Path::new(music_folder).join(OUTPUT_DIR_NAME)
}

/// 输出子目录：保留输入相对音乐文件夹的目录结构，避免不同专辑同名文件互相覆盖。
/// 输入不在音乐文件夹下（异常/外部路径）时回退到输出根目录。
pub fn output_parent_for(music_folder: &Path, out_dir: &Path, input: &Path) -> PathBuf {
    let Some(parent) = input.parent() else {
        return out_dir.to_path_buf();
    };
    let Ok(relative) = parent.strip_prefix(music_folder) else {
        return out_dir.to_path_buf();
    };
    if relative.as_os_str().is_empty() {
        return out_dir.to_path_buf();
    }
    if relative
        .components()
        .any(|component| !matches!(component, Component::Normal(_)))
    {
        return out_dir.to_path_buf();
    }
    out_dir.join(relative)
}

/// 源文件身份原始标识：完整路径 + 大小 + 修改时间。
/// 路径、大小或 mtime 任一变化即视为不同源，避免不同文件串用转换缓存。
fn source_identity(input: &Path, meta: &std::fs::Metadata) -> String {
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    format!(
        "{}\u{0}{}\u{0}{}",
        input.to_string_lossy(),
        meta.len(),
        modified_ms
    )
}

/// 批次转换输出子目录名：身份键 md5 的前 8 字节（16 hex）。
/// 同 stem 的不同源落到不同子目录互不命中；同源二次转换仍落到同一目录，保留跳过行为。
fn source_cache_dir_name(input: &Path, meta: &std::fs::Metadata) -> String {
    let digest = md5_compute(source_identity(input, meta).as_bytes());
    digest[..8]
        .iter()
        .map(|byte| format!("{:02x}", byte))
        .collect()
}

/// 转换输出 GC 结果统计（仅统计本次清理动作，便于测试与日志观察）。
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
struct ConversionGcReport {
    removed_files: usize,
    removed_dirs: usize,
    kept_db_files: usize,
}

/// 规范化路径用于 GC 比较；路径尚不存在时尽量解析最近的已存在祖先。
fn normalize_for_gc(path: &Path) -> PathBuf {
    if let Ok(resolved) = std::fs::canonicalize(path) {
        return resolved;
    }
    let mut current = path.to_path_buf();
    let mut suffix: Vec<OsString> = Vec::new();
    loop {
        if let Ok(mut base) = std::fs::canonicalize(&current) {
            for part in suffix.iter().rev() {
                base.push(part);
            }
            return base;
        }
        let Some(name) = current.file_name().map(|name| name.to_os_string()) else {
            return path.to_path_buf();
        };
        suffix.push(name);
        if !current.pop() {
            return path.to_path_buf();
        }
    }
}

/// 身份键子目录名：`source_cache_dir_name` 生成的 16 位小写十六进制。
fn is_identity_hash_dir_name(name: &str) -> bool {
    name.len() == 16
        && name
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

/// GC 仅处理转换产物（普通音频）与 `.part` 临时文件；其他文件一律保守跳过。
fn is_gc_candidate_file(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .is_some_and(|ext| NORMAL_AUDIO_EXTENSIONS.contains(&ext.as_str()) || ext == "part")
}

/// 递归收集音乐文件夹中可能产生转换输出的现存源文件（加密格式 + 不支持格式）。
/// 过滤规则与 `collect_unsupported_files` 一致；仅用于 GC 判定当前仍有效的身份目录。
fn collect_conversion_source_files(music_folder: &str) -> Vec<PathBuf> {
    let mut result: Vec<PathBuf> = WalkDir::new(music_folder)
        .follow_links(true)
        .max_depth(50)
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            let name = entry.file_name();
            !name.to_string_lossy().starts_with('.') && name != "@eaDir"
        })
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| {
            entry
                .path()
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| {
                    let ext = ext.to_lowercase();
                    is_encrypted_extension(&ext)
                        || UNSUPPORTED_AUDIO_EXTENSIONS.contains(&ext.as_str())
                })
                .unwrap_or(false)
        })
        .map(|entry| entry.into_path())
        .collect();
    result.sort();
    result.dedup();
    result
}

/// 计算当前仍然有效的转换输出身份目录：
/// ① DB 中仍存在且磁盘可读的加密源歌曲（按当前 path+size+mtime 身份）；
/// ② 音乐文件夹中仍存在的加密/不支持格式源文件（防止未入库的现存源输出被误删）。
/// 只有「没有对应现存源且不在 DB」的旧产物才会被 GC 清理。
fn collect_live_identity_dirs(
    db_paths: &[String],
    music_folder: &str,
    music_path: &Path,
    out_dir: &Path,
) -> HashSet<PathBuf> {
    let mut live = HashSet::new();
    for input in filter_encrypted_paths(db_paths.iter().cloned()) {
        if let Ok(meta) = std::fs::metadata(&input) {
            let dir = output_parent_for(music_path, out_dir, &input)
                .join(source_cache_dir_name(&input, &meta));
            live.insert(normalize_for_gc(&dir));
        }
    }
    for input in collect_conversion_source_files(music_folder) {
        if let Ok(meta) = std::fs::metadata(&input) {
            let dir = output_parent_for(music_path, out_dir, &input)
                .join(source_cache_dir_name(&input, &meta));
            live.insert(normalize_for_gc(&dir));
        }
    }
    live
}

/// 删除空目录并向上清理 `out_dir` 内因删除身份目录而变空的父目录（不动 `out_dir` 本身）。
fn prune_empty_output_parents(dir: &Path, out_dir: &Path) -> usize {
    let out_norm = normalize_for_gc(out_dir);
    let mut current = dir.to_path_buf();
    let mut removed = 0;
    while let Some(parent) = current.parent().map(Path::to_path_buf) {
        if normalize_for_gc(&parent) == out_norm
            || !normalize_for_gc(&parent).starts_with(&out_norm)
        {
            break;
        }
        if std::fs::read_dir(&parent)
            .ok()
            .is_some_and(|mut entries| entries.next().is_none())
            && std::fs::remove_dir(&parent).is_ok()
        {
            removed += 1;
            current = parent;
        } else {
            break;
        }
    }
    removed
}

fn cleanup_orphan_outputs_blocking(
    db_paths_raw: &[String],
    music_folder: &str,
    music_path: &Path,
    out_dir: &Path,
) -> ConversionGcReport {
    let mut report = ConversionGcReport::default();
    if !out_dir.is_dir() {
        return report;
    }
    let live_dirs = collect_live_identity_dirs(db_paths_raw, music_folder, music_path, out_dir);
    let db_paths: HashSet<PathBuf> = db_paths_raw
        .iter()
        .map(|path| normalize_for_gc(Path::new(path)))
        .collect();

    for entry in WalkDir::new(out_dir)
        .min_depth(1)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
    {
        if !entry.file_type().is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if !is_identity_hash_dir_name(&name) {
            continue;
        }
        let dir = entry.path();
        if live_dirs.contains(&normalize_for_gc(dir)) {
            continue;
        }

        // 只处理叶子身份目录：包含子目录、符号链接或未知文件的目录整体跳过。
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        let mut files: Vec<PathBuf> = Vec::new();
        let mut safe_leaf = true;
        for child in entries {
            let Ok(child) = child else {
                safe_leaf = false;
                break;
            };
            let Ok(file_type) = child.file_type() else {
                safe_leaf = false;
                break;
            };
            if !file_type.is_file() {
                safe_leaf = false;
                break;
            }
            let child_name = child.file_name().to_string_lossy().to_string();
            if !is_gc_candidate_file(&child_name) {
                safe_leaf = false;
                break;
            }
            files.push(child.path());
        }
        if !safe_leaf {
            continue;
        }

        let had_files = !files.is_empty();
        let mut removed_in_dir = 0usize;
        for file in files {
            if db_paths.contains(&normalize_for_gc(&file)) {
                report.kept_db_files += 1;
                continue;
            }
            if std::fs::remove_file(&file).is_ok() {
                report.removed_files += 1;
                removed_in_dir += 1;
            }
        }
        let should_remove_dir = !had_files || removed_in_dir > 0;
        if should_remove_dir
            && std::fs::read_dir(dir)
                .ok()
                .is_some_and(|mut entries| entries.next().is_none())
            && std::fs::remove_dir(dir).is_ok()
        {
            report.removed_dirs += 1;
            report.removed_dirs += prune_empty_output_parents(dir, out_dir);
        }
    }
    report
}

/// 转换批次结束后的孤儿输出 GC（仅清理 `{music_folder}/Unlocked` 下失效身份目录）。
///
/// 安全边界：
/// - 只处理 `Unlocked` 内 16 位小写 hex 的叶子目录（`<相对源目录>/<源身份 hash>`）；
/// - 当前仍存在的加密源歌曲（DB）与不支持格式源文件对应的身份目录永远保留；
/// - 目录内任何仍被 DB 引用的音频文件永远保留（避免误删用户仍在曲库中的已转歌曲）；
/// - 目录含子目录、符号链接或未知文件时整体跳过；`Unlocked` 根下直接文件不碰。
async fn cleanup_orphan_converted_outputs(
    db: &Database,
    music_folder: &str,
) -> Result<ConversionGcReport, String> {
    let db_paths = db.get_all_song_paths().await.map_err(|e| e.to_string())?;
    let music_path = PathBuf::from(music_folder);
    let out_dir = output_folder(music_folder);
    if !out_dir.is_dir() {
        return Ok(ConversionGcReport::default());
    }
    let music_folder = music_folder.to_string();
    tokio::task::spawn_blocking(move || {
        cleanup_orphan_outputs_blocking(&db_paths, &music_folder, &music_path, &out_dir)
    })
    .await
    .map_err(|e| format!("转换输出 GC 任务失败: {}", e))
}

/// 从数据库路径中筛出加密歌曲（保持稳定排序，便于进度展示与测试）。
pub fn filter_encrypted_paths(paths: impl IntoIterator<Item = String>) -> Vec<PathBuf> {
    let mut result: Vec<PathBuf> = paths
        .into_iter()
        .filter(|path| {
            Path::new(path)
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(is_encrypted_extension)
        })
        .map(PathBuf::from)
        .collect();
    result.sort();
    result.dedup();
    result
}

/// 递归收集音乐文件夹中「已知但不支持」的音频文件。
/// 过滤规则与扫描器一致：跳过隐藏目录与 NAS 元数据目录，限制递归深度。
pub fn collect_unsupported_files(music_folder: &str) -> Vec<PathBuf> {
    let mut result: Vec<PathBuf> = WalkDir::new(music_folder)
        .follow_links(true)
        .max_depth(50)
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            let name = entry.file_name();
            !name.to_string_lossy().starts_with('.') && name != "@eaDir"
        })
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| {
            entry
                .path()
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.to_lowercase())
                .is_some_and(|ext| UNSUPPORTED_AUDIO_EXTENSIONS.contains(&ext.as_str()))
        })
        .map(|entry| entry.into_path())
        .collect();
    result.sort();
    result.dedup();
    result
}

/// 读取转换工具的配置并解析出可执行文件路径。
pub async fn resolve_tool_from_db(
    db: &Database,
    kind: ConvertKind,
) -> Result<Option<PathBuf>, String> {
    let (key, name) = tool_setting(kind);
    let configured = db
        .get_setting(key)
        .await
        .map_err(|e| format!("读取工具配置失败: {}", e))?;
    Ok(resolve_tool(configured.as_deref(), name))
}

fn tool_setting(kind: ConvertKind) -> (&'static str, &'static str) {
    match kind {
        ConvertKind::Encrypted => ("um_cli_path", "um"),
        ConvertKind::Unsupported => ("ffmpeg_path", "ffmpeg"),
    }
}

pub async fn get_status(db: &Database) -> Result<ConverterStatus, String> {
    let music_folder = db
        .get_setting("music_folder")
        .await
        .map_err(|e| e.to_string())?
        .filter(|value| !value.trim().is_empty());

    let encrypted_count =
        filter_encrypted_paths(db.get_all_song_paths().await.map_err(|e| e.to_string())?).len();

    let (unsupported_count, output_folder) = match music_folder.as_deref() {
        Some(folder) if Path::new(folder).is_dir() => {
            let folder_owned = folder.to_string();
            let files =
                tokio::task::spawn_blocking(move || collect_unsupported_files(&folder_owned))
                    .await
                    .map_err(|e| e.to_string())?;
            (files.len(), output_folder(folder))
        }
        _ => (0, PathBuf::new()),
    };

    let um_path = resolve_tool_from_db(db, ConvertKind::Encrypted)
        .await?
        .map(|path| path.to_string_lossy().to_string());
    let ffmpeg_path = resolve_tool_from_db(db, ConvertKind::Unsupported)
        .await?
        .map(|path| path.to_string_lossy().to_string());

    Ok(ConverterStatus {
        encrypted_count,
        unsupported_count,
        um_path,
        ffmpeg_path,
        output_folder: output_folder.to_string_lossy().to_string(),
    })
}

/// 播放前准备：加密文件先在底层解密到应用缓存目录，返回可直接交给播放器的路径。
/// 非加密文件原样返回，不产生任何额外 I/O。
pub async fn prepare_playback_path(db: &Database, input: &Path) -> Result<PathBuf, String> {
    if !is_encrypted_path(input) {
        return Ok(input.to_path_buf());
    }
    let cache_root = crate::paths::get_local_data_dir()
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?
        .join(PLAYBACK_CACHE_DIR);
    prepare_playback_path_in(db, input, &cache_root).await
}

async fn prepare_playback_path_in(
    db: &Database,
    input: &Path,
    cache_root: &Path,
) -> Result<PathBuf, String> {
    if !is_encrypted_path(input) {
        return Ok(input.to_path_buf());
    }

    let metadata = tokio::fs::metadata(input)
        .await
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?;
    let cache_dir = cache_root.join(format!(
        "{:x}",
        md5_compute(source_identity(input, &metadata).as_bytes())
    ));
    tokio::fs::create_dir_all(&cache_dir)
        .await
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?;

    schedule_cache_cleanup(cache_root.to_path_buf());

    let stem = input
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("audio");

    if let Some(existing) = find_existing_output(&cache_dir, stem).await {
        return Ok(existing);
    }

    let _guard = PLAYBACK_DECRYPT_LOCK.lock().await;
    // 等锁期间可能已有同一首歌完成解密
    if let Some(existing) = find_existing_output(&cache_dir, stem).await {
        return Ok(existing);
    }

    let output = if is_ncm_path(input) {
        // NCM 内置解密：不依赖外部 um，流式解出原始音频
        match run_ncm_decrypt(input, &cache_dir).await {
            Ok(path) => path,
            Err(e) => {
                warn!(
                    "NCM playback decrypt failed for {}: {}",
                    display_file_name(input),
                    truncate_error(&e)
                );
                return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
            }
        }
    } else {
        let tool = resolve_tool_from_db(db, ConvertKind::Encrypted)
            .await?
            .ok_or_else(|| UNSUPPORTED_PLAYBACK_ERROR.to_string())?;
        if let Err(e) = run_um(&tool, input, &cache_dir, stem).await {
            warn!(
                "Playback decrypt failed for {}: {}",
                display_file_name(input),
                truncate_error(&e)
            );
            return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
        }
        find_existing_output(&cache_dir, stem)
            .await
            .ok_or_else(|| UNSUPPORTED_PLAYBACK_ERROR.to_string())?
    };

    if !output.is_file() {
        return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
    }

    info!(
        "Decrypted encrypted song for playback: {}",
        display_file_name(input)
    );
    Ok(output)
}

fn display_file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "<unknown>".to_string())
}

fn is_ncm_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("ncm"))
}

/// 在 blocking 线程中流式解密 NCM 到缓存目录，返回实际输出文件路径。
///
/// 写入策略：先写同目录临时文件（`<stem>.<ext>.part`），`sync_all` 后再 rename 到
/// 最终名。rename 在同一文件系统内是原子的 —— 否则解码中途失败会留下半截文件，
/// 而 `find_existing_output` 只判断「文件存在」，下次播放会命中这个损坏缓存
/// （表现为播放失败或杂音，且永远不会自愈）。
async fn run_ncm_decrypt(input: &Path, out_dir: &Path) -> Result<PathBuf, String> {
    let input = input.to_path_buf();
    let out_dir = out_dir.to_path_buf();
    tokio::task::spawn_blocking(move || {
        let (mut decoder, headers) = ncm2mp3_core::NcmDecoder::open(&input)
            .map_err(|e| format!("NCM parse failed: {}", e))?;
        // 嗅探失败说明解出的音频头不是已知格式，通常是损坏文件，不能写入
        if headers.detected_format.extension() == "bin" {
            return Err("NCM audio format is unknown".to_string());
        }
        let extension = headers.effective_format().extension();
        let stem = input
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("audio");
        let output = out_dir.join(format!("{}.{}", stem, extension));
        // 临时名带 `.part`：`find_existing_output` 要求扩展名是可播放格式且 stem
        // 完全一致，因此半成品不会被误认成有效缓存。
        let tmp = out_dir.join(format!("{}.{}.part", stem, extension));

        let write_result = (|| -> Result<(), String> {
            let mut file = std::fs::File::create(&tmp)
                .map_err(|e| format!("Failed to create decrypted file: {}", e))?;
            decoder
                .decode_to_writer(&mut file)
                .map_err(|e| format!("NCM decode failed: {}", e))?;
            file.sync_all()
                .map_err(|e| format!("Failed to flush decrypted file: {}", e))?;
            // 0 字节输出说明解码实际没写出数据，不能落成有效缓存
            let size = file.metadata().map(|m| m.len()).unwrap_or(0);
            if size == 0 {
                return Err("NCM decode produced an empty file".to_string());
            }
            std::fs::rename(&tmp, &output)
                .map_err(|e| format!("Failed to finalize decrypted file: {}", e))?;
            Ok(())
        })();

        if let Err(e) = write_result {
            // 清理半截临时文件，避免缓存目录堆积无效数据
            let _ = std::fs::remove_file(&tmp);
            return Err(e);
        }
        Ok(output)
    })
    .await
    .map_err(|e| format!("NCM decode task failed: {}", e))?
}

fn is_encrypted_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(is_encrypted_extension)
}

fn schedule_cache_cleanup(root: PathBuf) {
    if PLAYBACK_CACHE_CLEANED.swap(true, Ordering::Relaxed) {
        return;
    }
    tokio::task::spawn_blocking(move || {
        let removed = cleanup_old_cache(&root, PLAYBACK_CACHE_MAX_AGE);
        if removed > 0 {
            info!("Playback cache cleanup removed {} expired file(s)", removed);
        }
    });
}

fn cleanup_old_cache(root: &Path, max_age: Duration) -> usize {
    let Ok(entries) = std::fs::read_dir(root) else {
        return 0;
    };
    let now = SystemTime::now();
    let mut removed = 0;
    for entry in entries.flatten() {
        let Ok(files) = std::fs::read_dir(entry.path()) else {
            continue;
        };
        for file in files.flatten() {
            let is_file = file
                .file_type()
                .map(|file_type| file_type.is_file())
                .unwrap_or(false);
            if !is_file {
                continue;
            }
            let expired = file
                .metadata()
                .ok()
                .and_then(|metadata| metadata.modified().ok())
                .and_then(|modified| now.duration_since(modified).ok())
                .is_some_and(|age| age >= max_age);
            if expired && std::fs::remove_file(file.path()).is_ok() {
                removed += 1;
            }
        }
    }
    removed
}

pub async fn run_conversion(
    db: &Database,
    app: &AppHandle,
    kind: ConvertKind,
) -> Result<ConversionSummary, String> {
    let _guard = CONVERSION_LOCK
        .try_lock()
        .map_err(|_| "已有转换任务在进行中，请稍后再试".to_string())?;

    let mut summary = convert_targets(db, kind, |progress| {
        let _ = app.emit("convert_progress", progress);
    })
    .await?;

    if summary.converted > 0 {
        // 只扫描输出目录：不会触发全局清理，也不会影响主曲库中其他歌曲。
        if let Err(e) = crate::scanner::scan_and_persist(
            db,
            &summary.output_folder,
            crate::scanner::CleanupScope::Folder,
            app,
        )
        .await
        {
            warn!("Scan converted output failed: {}", e);
            summary.scan_error = Some(e.to_string());
        }
    }

    info!(
        "Conversion finished: {} converted, {} skipped, {} failed",
        summary.converted, summary.skipped, summary.failed
    );

    Ok(summary)
}

/// 执行转换主循环。与事件发送、转换后扫描解耦，便于单元测试。
async fn convert_targets<F>(
    db: &Database,
    kind: ConvertKind,
    mut on_progress: F,
) -> Result<ConversionSummary, String>
where
    F: FnMut(ConvertProgress),
{
    let music_folder = db
        .get_setting("music_folder")
        .await
        .map_err(|e| e.to_string())?
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "请先设置音乐文件夹".to_string())?;
    let music_path = PathBuf::from(&music_folder);
    if !music_path.is_dir() {
        return Err(format!("音乐文件夹不存在: {}", music_folder));
    }

    let (_, tool_name) = tool_setting(kind);
    let tool = resolve_tool_from_db(db, kind)
        .await?
        .ok_or_else(|| format!("未找到 {}，请在设置中选择可执行文件", tool_name))?;

    let inputs = match kind {
        ConvertKind::Encrypted => {
            filter_encrypted_paths(db.get_all_song_paths().await.map_err(|e| e.to_string())?)
        }
        ConvertKind::Unsupported => {
            let folder = music_folder.clone();
            tokio::task::spawn_blocking(move || collect_unsupported_files(&folder))
                .await
                .map_err(|e| e.to_string())?
        }
    };

    let total = inputs.len();
    let out_dir = output_folder(&music_folder);
    tokio::fs::create_dir_all(&out_dir)
        .await
        .map_err(|e| format!("创建输出目录失败: {}", e))?;

    let mut summary = ConversionSummary {
        total,
        converted: 0,
        skipped: 0,
        failed: 0,
        output_folder: out_dir.to_string_lossy().to_string(),
        errors: Vec::new(),
        scan_error: None,
    };

    info!(
        "Starting {:?} conversion: {} file(s) -> {}",
        kind, total, summary.output_folder
    );

    let mut report = |processed: usize, current: &str, status: &str, error: Option<String>| {
        on_progress(ConvertProgress {
            kind,
            processed,
            total,
            current: current.to_string(),
            status: status.to_string(),
            error,
        });
    };

    for (index, input) in inputs.iter().enumerate() {
        let display = input
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| input.to_string_lossy().to_string());
        report(index, &display, "converting", None);

        if !input.is_file() {
            record_failure(&mut summary, input, "文件不存在");
            report(
                index + 1,
                &display,
                "failed",
                Some("文件不存在".to_string()),
            );
            continue;
        }

        let out_parent = output_parent_for(&music_path, &out_dir, input);
        let meta = match tokio::fs::metadata(input).await {
            Ok(meta) => meta,
            Err(e) => {
                let error = format!("读取文件信息失败: {}", e);
                record_failure(&mut summary, input, &error);
                report(index + 1, &display, "failed", Some(error));
                continue;
            }
        };
        // 同一源文件的输出落在身份键子目录；同 stem 不同源互不串用缓存。
        let source_dir = out_parent.join(source_cache_dir_name(input, &meta));
        if let Err(e) = tokio::fs::create_dir_all(&source_dir).await {
            let error = format!("创建输出目录失败: {}", e);
            record_failure(&mut summary, input, &error);
            report(index + 1, &display, "failed", Some(error));
            continue;
        }

        let stem = input
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("audio");

        if find_existing_output(&source_dir, stem).await.is_some() {
            summary.skipped += 1;
            report(index + 1, &display, "done", None);
            continue;
        }

        let result = match kind {
            ConvertKind::Encrypted => run_um(&tool, input, &source_dir, stem).await,
            ConvertKind::Unsupported => {
                let output = source_dir.join(format!("{}.flac", stem));
                run_ffmpeg(&tool, input, &output).await
            }
        };

        match result {
            Ok(()) => {
                summary.converted += 1;
                report(index + 1, &display, "done", None);
            }
            Err(error) => {
                record_failure(&mut summary, input, &error);
                report(index + 1, &display, "failed", Some(error));
            }
        }
    }

    // 批次结束顺带清理失效身份目录；GC 失败只记日志，不影响转换结果。
    match cleanup_orphan_converted_outputs(db, &music_folder).await {
        Ok(report) => {
            if report.removed_files > 0 || report.removed_dirs > 0 || report.kept_db_files > 0 {
                info!(
                    "Converted output GC: removed {} file(s), {} dir(s); kept {} DB-referenced file(s)",
                    report.removed_files, report.removed_dirs, report.kept_db_files
                );
            }
        }
        Err(e) => warn!("Converted output GC failed: {}", e),
    }

    Ok(summary)
}

fn record_failure(summary: &mut ConversionSummary, input: &Path, error: &str) {
    summary.failed += 1;
    summary.errors.push(ConversionError {
        path: input.to_string_lossy().to_string(),
        error: truncate_error(error),
    });
}

fn truncate_error(error: &str) -> String {
    let trimmed = error.trim();
    if trimmed.chars().count() <= MAX_ERROR_CHARS {
        return trimmed.to_string();
    }
    let mut result: String = trimmed.chars().take(MAX_ERROR_CHARS).collect();
    result.push('…');
    result
}

/// 递归收集 staging 目录下的普通音频文件（外部 um 可能保留子目录）。
fn collect_staged_audio_files(staging: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    for entry in WalkDir::new(staging).min_depth(1).into_iter() {
        let entry = entry.map_err(|e| format!("读取临时输出目录失败: {}", e))?;
        if !entry.file_type().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if is_normal_audio_file(&name) {
            files.push(entry.into_path());
        }
    }
    files.sort();
    Ok(files)
}

/// 调用外部 `um` 解密：先写入同目录的隔离 staging 目录，确认进程成功、文件非空后
/// 再原子 rename 到 `out_parent`。
///
/// 旧实现直接让 `um` 写 `out_parent` 并用 before/after 文件列表 diff 判断输出：
/// ① `um` 失败/崩溃留下的非空半截文件会留在缓存目录，下次 `find_existing_output`
/// 仅凭「非空」把它当有效缓存，永久命中坏文件且不再重试；② 覆盖同名输出时 diff
/// 为空，只能靠 stem 回退，无法区分「成功覆盖」与「旧残留」。staging 后失败或
/// 空文件都不会污染 `out_parent`，重试时能重新调用工具。
async fn run_um(tool: &Path, input: &Path, out_parent: &Path, _stem: &str) -> Result<(), String> {
    let staging = out_parent.join(format!(".um-staging-{}", uuid::Uuid::new_v4()));
    tokio::fs::create_dir_all(&staging)
        .await
        .map_err(|e| format!("创建临时输出目录失败: {}", e))?;

    let result = run_um_in_staging(tool, input, out_parent, &staging).await;
    if let Err(e) = tokio::fs::remove_dir_all(&staging).await {
        tracing::debug!("Failed to clean um staging dir {:?}: {}", staging, e);
    }
    result
}

async fn run_um_in_staging(
    tool: &Path,
    input: &Path,
    out_parent: &Path,
    staging: &Path,
) -> Result<(), String> {
    let output = run_command(
        tool,
        vec![
            "-o".into(),
            staging.as_os_str().to_owned(),
            input.as_os_str().to_owned(),
        ],
    )
    .await?;
    if !output.status.success() {
        return Err(command_error(&output));
    }

    let staging_path = staging.to_path_buf();
    let files = tokio::task::spawn_blocking(move || collect_staged_audio_files(&staging_path))
        .await
        .map_err(|e| format!("读取临时输出目录任务失败: {}", e))??;
    if files.is_empty() {
        return Err("转换完成但未找到输出文件".to_string());
    }

    // 校验全部产物非空后再统一搬运，避免把半截/空文件落成有效缓存。
    for src in &files {
        let meta = tokio::fs::metadata(src)
            .await
            .map_err(|e| format!("读取转换输出信息失败: {}", e))?;
        if meta.len() == 0 {
            return Err("转换输出为空文件".to_string());
        }
    }

    let mut moved: Vec<PathBuf> = Vec::with_capacity(files.len());
    for src in files {
        let Some(file_name) = src.file_name().map(|name| name.to_os_string()) else {
            return Err("转换输出文件名无效".to_string());
        };
        let dest = out_parent.join(&file_name);
        if tokio::fs::metadata(&dest).await.is_ok() {
            if let Err(e) = tokio::fs::remove_file(&dest).await {
                for path in moved {
                    let _ = tokio::fs::remove_file(path).await;
                }
                return Err(format!("替换旧输出文件失败: {}", e));
            }
        }
        if let Err(e) = tokio::fs::rename(&src, &dest).await {
            for path in moved {
                let _ = tokio::fs::remove_file(path).await;
            }
            return Err(format!("移动转换输出文件失败: {}", e));
        }
        moved.push(dest);
    }
    Ok(())
}

/// 最终输出对应的半成品临时文件：同目录、`.part` 后缀，扩展名不属于任何可播放格式，
/// 因此不会被 `find_existing_output` 误判为有效缓存。
fn part_path(output: &Path) -> PathBuf {
    let mut name = output
        .file_name()
        .map(|name| name.to_os_string())
        .unwrap_or_default();
    name.push(".part");
    output.with_file_name(name)
}

async fn remove_temp_file(path: &Path) {
    let _ = tokio::fs::remove_file(path).await;
}

/// 读取产物前 4 字节，校验 FLAC 魔数 `fLaC`（ffmpeg flac 编码器的固定容器头）。
async fn looks_like_flac(path: &Path) -> bool {
    use tokio::io::AsyncReadExt;
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return false;
    };
    let mut header = [0u8; 4];
    file.read_exact(&mut header).await.is_ok() && header == *b"fLaC"
}

async fn run_ffmpeg(tool: &Path, input: &Path, output: &Path) -> Result<(), String> {
    run_ffmpeg_with_timeout(tool, input, output, PROCESS_TIMEOUT).await
}

async fn run_ffmpeg_with_timeout(
    tool: &Path,
    input: &Path,
    output: &Path,
    timeout: Duration,
) -> Result<(), String> {
    let tmp = part_path(output);
    // 清掉上次崩溃遗留的同名半成品，避免旧半截内容被本次续写或干扰校验。
    remove_temp_file(&tmp).await;

    let exec = match run_command_with_timeout(
        tool,
        vec![
            "-hide_banner".into(),
            "-loglevel".into(),
            "error".into(),
            "-y".into(),
            "-i".into(),
            input.as_os_str().to_owned(),
            "-map".into(),
            "0:a:0".into(),
            "-vn".into(),
            "-map_metadata".into(),
            "0".into(),
            "-c:a".into(),
            "flac".into(),
            // 临时文件用 `.part` 后缀，muxer 必须显式指定，不能靠扩展名推断
            "-f".into(),
            "flac".into(),
            tmp.as_os_str().to_owned(),
        ],
        timeout,
    )
    .await
    {
        Ok(exec) => exec,
        Err(e) => {
            remove_temp_file(&tmp).await;
            return Err(e);
        }
    };

    if !exec.status.success() {
        remove_temp_file(&tmp).await;
        return Err(command_error(&exec));
    }

    // 校验临时产物：存在、非空、FLAC 魔数；任一不通过都不得落成有效缓存。
    let meta = match tokio::fs::metadata(&tmp).await {
        Ok(meta) => meta,
        Err(_) => {
            remove_temp_file(&tmp).await;
            return Err("转码完成但未找到输出文件".to_string());
        }
    };
    if meta.len() == 0 {
        remove_temp_file(&tmp).await;
        return Err("转码输出为空".to_string());
    }
    if !looks_like_flac(&tmp).await {
        remove_temp_file(&tmp).await;
        return Err("转码输出格式校验失败".to_string());
    }

    // 同目录 rename 是原子操作：只有校验通过的完整产物才会出现在最终路径上。
    if let Err(e) = tokio::fs::rename(&tmp, output).await {
        remove_temp_file(&tmp).await;
        return Err(format!("写入输出文件失败: {}", e));
    }
    Ok(())
}

/// 统一进程执行：直接传参，不经过 shell。
async fn run_command(
    tool: &Path,
    args: Vec<std::ffi::OsString>,
) -> Result<std::process::Output, String> {
    run_command_with_timeout(tool, args, PROCESS_TIMEOUT).await
}

async fn run_command_with_timeout(
    tool: &Path,
    args: Vec<std::ffi::OsString>,
    timeout: Duration,
) -> Result<std::process::Output, String> {
    let mut command = Command::new(tool);
    command
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // Windows：ffmpeg / ffprobe 等控制台工具默认会弹出终端窗口，转码时隐藏子进程窗口
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|e| format!("启动转换工具失败: {}", e))?;
    let mut stdout = child.stdout.take().ok_or("启动转换工具失败: 缺少 stdout")?;
    let mut stderr = child.stderr.take().ok_or("启动转换工具失败: 缺少 stderr")?;

    match tokio::time::timeout(timeout, child.wait()).await {
        Ok(Ok(status)) => {
            use tokio::io::AsyncReadExt;
            let mut out = Vec::new();
            stdout
                .read_to_end(&mut out)
                .await
                .map_err(|e| format!("读取转换工具输出失败: {}", e))?;
            let mut err = Vec::new();
            stderr
                .read_to_end(&mut err)
                .await
                .map_err(|e| format!("读取转换工具输出失败: {}", e))?;
            Ok(std::process::Output {
                status,
                stdout: out,
                stderr: err,
            })
        }
        Ok(Err(e)) => Err(format!("启动转换工具失败: {}", e)),
        Err(_) => {
            // 超时：显式 kill 子进程并 wait 回收，避免留下僵尸/泄露进程；
            // 半成品临时文件由调用方清理。
            let _ = child.kill().await;
            let _ = child.wait().await;
            Err("转换超时（超过 10 分钟）".to_string())
        }
    }
}

fn command_error(output: &std::process::Output) -> String {
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !stderr.trim().is_empty() {
        return truncate_error(&stderr);
    }
    truncate_error(&format!("转换工具退出码: {:?}", output.status.code()))
}

fn is_normal_audio_file(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_lowercase())
        .is_some_and(|ext| NORMAL_AUDIO_EXTENSIONS.contains(&ext.as_str()))
}

/// 读取文件头（最多 12 字节），用于轻量音频签名校验。
fn read_audio_header(path: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let mut file = std::fs::File::open(path)?;
    let mut buffer = [0u8; 12];
    let read = file.read(&mut buffer)?;
    Ok(buffer[..read].to_vec())
}

/// 按扩展名校验轻量音频文件头；只识别常见容器魔数，不解析完整容器。
fn has_valid_audio_header(extension: &str, header: &[u8]) -> bool {
    let starts_with = |magic: &[u8]| header.len() >= magic.len() && &header[..magic.len()] == magic;
    let at = |start: usize, end: usize| -> Option<&[u8]> {
        if header.len() >= end {
            Some(&header[start..end])
        } else {
            None
        }
    };
    let ext = extension.to_ascii_lowercase();
    match ext.as_str() {
        "flac" => starts_with(b"fLaC"),
        "wav" => {
            (starts_with(b"RIFF") || starts_with(b"RF64") || starts_with(b"BW64"))
                && at(8, 12) == Some(b"WAVE")
        }
        "ogg" | "opus" => starts_with(b"OggS"),
        "mp3" => {
            starts_with(b"ID3")
                || (header.len() >= 4
                    && header[0] == 0xFF
                    && (header[1] & 0xE0) == 0xE0
                    && (header[1] & 0x18) != 0x08
                    && (header[1] & 0x06) != 0
                    && (header[2] & 0xF0) != 0xF0
                    && (header[2] & 0x0C) != 0x0C)
        }
        "m4a" | "alac" => at(4, 8) == Some(b"ftyp"),
        "aac" => {
            (header.len() >= 2 && header[0] == 0xFF && (header[1] & 0xF6) == 0xF0)
                || starts_with(b"ID3")
                || at(4, 8) == Some(b"ftyp")
        }
        "aif" | "aiff" => {
            starts_with(b"FORM") && matches!(at(8, 12), Some(b"AIFF") | Some(b"AIFC"))
        }
        "caf" => starts_with(b"caff"),
        "dsf" => starts_with(b"DSD "),
        "dff" => starts_with(b"FRM8"),
        "dsd" => starts_with(b"DSD ") || starts_with(b"FRM8") || starts_with(b"DSDIFF"),
        _ => false,
    }
}

/// 输出目录中是否已有同名的可播放文件（大小写不敏感，避免重复转换）。
///
/// 空文件或音频文件头损坏的文件不能当作有效缓存 —— 旧版本/异常中断留下的
/// 非空截断文件若被命中，播放会一直失败且不会触发重新转换；命中校验失败时
/// 删除该损坏缓存并返回 None，让调用方重新生成。
async fn find_existing_output(dir: &Path, stem: &str) -> Option<PathBuf> {
    let mut entries = tokio::fs::read_dir(dir).await.ok()?;
    while let Ok(Some(entry)) = entries.next_entry().await {
        let is_file = entry
            .file_type()
            .await
            .map(|file_type| file_type.is_file())
            .unwrap_or(false);
        if !is_file {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let path = Path::new(&name);
        let entry_stem = path.file_stem().and_then(|value| value.to_str());
        let extension = path.extension().and_then(|value| value.to_str());
        if !entry_stem.is_some_and(|value| value.eq_ignore_ascii_case(stem))
            || !is_normal_audio_file(&name)
        {
            continue;
        }
        let non_empty = entry.metadata().await.map(|m| m.len() > 0).unwrap_or(false);
        if !non_empty {
            continue;
        }
        let Some(extension) = extension else {
            continue;
        };
        let header = match read_audio_header(&entry.path()) {
            Ok(header) => header,
            Err(e) => {
                tracing::warn!(
                    "Failed to read audio cache header {:?}: {}",
                    entry.path(),
                    e
                );
                continue;
            }
        };
        if !has_valid_audio_header(extension, &header) {
            tracing::warn!(
                "Removing audio cache with invalid header: {:?}",
                entry.path()
            );
            if let Err(e) = tokio::fs::remove_file(entry.path()).await {
                tracing::warn!(
                    "Failed to remove invalid audio cache {:?}: {}",
                    entry.path(),
                    e
                );
            }
            continue;
        }
        return Some(entry.path());
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// 递归收集目录下的可播放音频文件（输出按身份 hash 子目录存放，不能直接按裸文件名找）。
    fn collect_output_files(dir: PathBuf) -> Vec<PathBuf> {
        let mut result = Vec::new();
        let Ok(entries) = fs::read_dir(dir) else {
            return result;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                result.extend(collect_output_files(path));
            } else if is_normal_audio_file(&entry.file_name().to_string_lossy()) {
                result.push(path);
            }
        }
        result.sort();
        result
    }

    /// 递归统计目录下残留的 `.part` 半成品临时文件。
    fn count_part_files(dir: &Path) -> usize {
        let mut count = 0;
        let Ok(entries) = fs::read_dir(dir) else {
            return 0;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                count += count_part_files(&path);
            } else if path
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext == "part")
            {
                count += 1;
            }
        }
        count
    }

    #[test]
    fn output_parent_keeps_relative_subdirectory() {
        let music = Path::new("/music");
        let out = Path::new("/music/Unlocked");
        let input = Path::new("/music/Artist/Album/song.ncm");
        assert_eq!(
            output_parent_for(music, out, input),
            PathBuf::from("/music/Unlocked/Artist/Album")
        );
    }

    #[test]
    fn output_parent_falls_back_outside_music_folder() {
        let music = Path::new("/music");
        let out = Path::new("/music/Unlocked");
        assert_eq!(
            output_parent_for(music, out, Path::new("/elsewhere/song.ncm")),
            PathBuf::from("/music/Unlocked")
        );
        assert_eq!(
            output_parent_for(music, out, Path::new("/music")),
            PathBuf::from("/music/Unlocked")
        );
    }

    #[test]
    fn filters_encrypted_paths() {
        let paths = vec![
            "/music/a.ncm".to_string(),
            "/music/b.flac".to_string(),
            "/music/c.mflac".to_string(),
            "/music/d.NCM".to_string(),
        ];
        assert_eq!(
            filter_encrypted_paths(paths),
            vec![
                PathBuf::from("/music/a.ncm"),
                PathBuf::from("/music/c.mflac"),
                PathBuf::from("/music/d.NCM"),
            ]
        );
    }

    #[test]
    fn collects_only_unsupported_files() {
        let tmp = tempfile::TempDir::new().unwrap();
        fs::write(tmp.path().join("song.wma"), b"x").unwrap();
        fs::write(tmp.path().join("song.flac"), b"x").unwrap();
        fs::create_dir(tmp.path().join(".hidden")).unwrap();
        fs::write(tmp.path().join(".hidden").join("ghost.ape"), b"x").unwrap();

        let files = collect_unsupported_files(tmp.path().to_str().unwrap());
        assert_eq!(files.len(), 1);
        assert!(files[0].ends_with("song.wma"));
    }

    #[cfg(unix)]
    #[test]
    fn resolves_configured_executable() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::TempDir::new().unwrap();
        let binary = tmp.path().join("fake-um");
        fs::write(&binary, b"#!/bin/sh\n").unwrap();
        fs::set_permissions(&binary, fs::Permissions::from_mode(0o755)).unwrap();

        assert_eq!(
            resolve_tool(Some(binary.to_str().unwrap()), "um"),
            Some(binary.clone())
        );
        assert_eq!(resolve_tool(Some("/no/such/tool"), "um"), None);
    }

    #[tokio::test]
    async fn finds_existing_output_case_insensitively() {
        let tmp = tempfile::TempDir::new().unwrap();
        fs::write(tmp.path().join("Song.FLAC"), b"fLaC").unwrap();
        let found = find_existing_output(tmp.path(), "song").await;
        assert!(found.is_some());
        assert!(find_existing_output(tmp.path(), "other").await.is_none());
    }

    #[tokio::test]
    async fn find_existing_output_skips_empty_and_partial_files() {
        // 回归 #4：空文件是写入中断的残留；`.part` 是原子写入的临时名。
        // 两者都不能当作有效缓存 —— 命中会让播放一直失败且不会自愈。
        let tmp = tempfile::TempDir::new().unwrap();
        fs::write(tmp.path().join("song.flac"), b"").unwrap();
        fs::write(tmp.path().join("other.mp3.part"), b"half").unwrap();

        assert!(
            find_existing_output(tmp.path(), "song").await.is_none(),
            "空文件不得当作有效缓存"
        );
        assert!(
            find_existing_output(tmp.path(), "other").await.is_none(),
            "半成品 .part 文件不得当作有效缓存"
        );
    }

    #[test]
    fn audio_header_validation_accepts_known_magic_and_rejects_garbage() {
        assert!(has_valid_audio_header("flac", b"fLaC"));
        assert!(has_valid_audio_header("FLAC", b"fLaC\0\0\0\0"));
        assert!(has_valid_audio_header("wav", b"RIFF\0\0\0\0WAVE"));
        assert!(has_valid_audio_header("wav", b"RF64\0\0\0\0WAVE"));
        assert!(has_valid_audio_header("ogg", b"OggS\0\0"));
        assert!(has_valid_audio_header("opus", b"OggS\0\0"));
        assert!(has_valid_audio_header("mp3", b"ID3\x04\0\0"));
        assert!(has_valid_audio_header("mp3", &[0xFF, 0xFB, 0x90, 0x00]));
        assert!(has_valid_audio_header("m4a", b"\0\0\0\x18ftypM4A "));
        assert!(has_valid_audio_header("alac", b"\0\0\0\x18ftypM4A "));
        assert!(has_valid_audio_header("aac", &[0xFF, 0xF1, 0x50, 0x80]));
        assert!(has_valid_audio_header("aiff", b"FORM\0\0\0\0AIFF"));
        assert!(has_valid_audio_header("caf", b"caff\0\x01\0\0"));
        assert!(has_valid_audio_header("dsf", b"DSD \x1c\0\0\0"));
        assert!(has_valid_audio_header("dff", b"FRM8\0\0\0\0"));
        assert!(has_valid_audio_header("dsd", b"DSD \x1c\0\0\0"));
        assert!(!has_valid_audio_header("flac", b"garbage"));
        assert!(!has_valid_audio_header("flac", b"fLa"));
        assert!(!has_valid_audio_header("mp3", &[0xFF, 0xFF]));
        assert!(!has_valid_audio_header("mp3", &[0xFF, 0xFF, 0xFF, 0xFF]));
        assert!(!has_valid_audio_header("wav", b"RIFF\0\0\0\0XXXX"));
        assert!(!has_valid_audio_header("unknown", b"fLaC"));
        assert!(!has_valid_audio_header("flac", b""));
    }

    #[tokio::test]
    async fn find_existing_output_rejects_corrupt_nonempty_cache_and_removes_it() {
        let tmp = tempfile::TempDir::new().unwrap();
        let corrupt = tmp.path().join("song.flac");
        // 非空的旧损坏缓存（文件头不是 fLaC）
        fs::write(&corrupt, b"corrupted-cache").unwrap();
        assert!(
            find_existing_output(tmp.path(), "song").await.is_none(),
            "非空但文件头损坏的缓存不得命中"
        );
        assert!(!corrupt.exists(), "损坏缓存应被删除以便重新生成");

        let valid = tmp.path().join("good.mp3");
        fs::write(&valid, b"ID3\x04\0\0\0\0\0\0").unwrap();
        assert_eq!(find_existing_output(tmp.path(), "good").await, Some(valid));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn corrupt_existing_output_is_removed_and_reconverted() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let music = tmp.path().join("music");
        fs::create_dir_all(&music).unwrap();
        let tool = tmp.path().join("fake-um");
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");
        db.set_setting("music_folder", music.to_str().unwrap())
            .await
            .unwrap();
        db.set_setting("um_cli_path", tool.to_str().unwrap())
            .await
            .unwrap();

        let input = music.join("song.ncm");
        fs::write(&input, b"encrypted").unwrap();
        let song = crate::database::Song {
            id: "encrypted-corrupt".to_string(),
            title: "Song".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 1.0,
            path: input.to_string_lossy().to_string(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        let out_dir = music.join(OUTPUT_DIR_NAME);
        let meta = fs::metadata(&input).unwrap();
        let source_dir =
            output_parent_for(&music, &out_dir, &input).join(source_cache_dir_name(&input, &meta));
        fs::create_dir_all(&source_dir).unwrap();
        let corrupt = source_dir.join("song.flac");
        fs::write(&corrupt, b"non-empty-corrupted-cache").unwrap();

        let summary = convert_targets(&db, ConvertKind::Encrypted, |_| {})
            .await
            .unwrap();
        assert_eq!(summary.converted, 1, "命中损坏缓存时应重新转换");
        assert_eq!(summary.skipped, 0);
        assert_eq!(fs::read(&corrupt).unwrap(), b"fLaC");
    }

    fn test_song(id: &str, path: &Path) -> crate::database::Song {
        crate::database::Song {
            id: id.to_string(),
            title: id.to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 1.0,
            path: path.to_string_lossy().to_string(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        }
    }

    #[tokio::test]
    async fn conversion_gc_removes_orphans_and_keeps_live_db_and_unknown_files() {
        let tmp = tempfile::TempDir::new().unwrap();
        let music = tmp.path().join("music");
        let out_dir = music.join(OUTPUT_DIR_NAME);
        fs::create_dir_all(&out_dir).unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();

        // 现存加密源（DB 中有记录）→ 当前身份目录必须保留
        let album = music.join("album");
        fs::create_dir_all(&album).unwrap();
        let encrypted = album.join("live.ncm");
        fs::write(&encrypted, b"encrypted").unwrap();
        db.upsert_songs(&[test_song("enc-live", &encrypted)])
            .await
            .unwrap();
        let enc_meta = fs::metadata(&encrypted).unwrap();
        let enc_dir = output_parent_for(&music, &out_dir, &encrypted)
            .join(source_cache_dir_name(&encrypted, &enc_meta));
        fs::create_dir_all(&enc_dir).unwrap();
        fs::write(enc_dir.join("live.flac"), b"fLaC").unwrap();

        // 磁盘上仍存在但尚未入库的加密源 → 其当前身份目录同样必须保留
        let unlisted = music.join("unlisted.ncm");
        fs::write(&unlisted, b"encrypted-untracked").unwrap();
        let unlisted_meta = fs::metadata(&unlisted).unwrap();
        let unlisted_dir = output_parent_for(&music, &out_dir, &unlisted)
            .join(source_cache_dir_name(&unlisted, &unlisted_meta));
        fs::create_dir_all(&unlisted_dir).unwrap();
        fs::write(unlisted_dir.join("unlisted.flac"), b"fLaC").unwrap();

        // 现存不支持格式源（磁盘上有文件）→ 当前身份目录必须保留
        let unsupported = album.join("raw.wma");
        fs::write(&unsupported, b"wma-source").unwrap();
        let unsup_meta = fs::metadata(&unsupported).unwrap();
        let unsup_dir = output_parent_for(&music, &out_dir, &unsupported)
            .join(source_cache_dir_name(&unsupported, &unsup_meta));
        fs::create_dir_all(&unsup_dir).unwrap();
        fs::write(unsup_dir.join("raw.flac"), b"fLaC").unwrap();

        // 无对应源、也不在 DB 的孤儿身份目录（含空父目录）→ 应清理
        let orphan_dir = out_dir.join("gone").join("0000000000000001");
        fs::create_dir_all(&orphan_dir).unwrap();
        fs::write(orphan_dir.join("orphan.flac"), b"fLaC").unwrap();
        let empty_dir = out_dir.join("0000000000000002");
        fs::create_dir(&empty_dir).unwrap();

        // 无对应源但输出仍在 DB 中 → 文件与目录必须保留
        let kept_dir = out_dir.join("kept").join("0000000000000003");
        fs::create_dir_all(&kept_dir).unwrap();
        let kept_file = kept_dir.join("kept.flac");
        fs::write(&kept_file, b"fLaC").unwrap();
        db.upsert_songs(&[test_song("db-kept", &kept_file)])
            .await
            .unwrap();

        // 身份目录内出现未知文件 → 整个目录保守跳过
        let unknown_dir = out_dir.join("0000000000000004");
        fs::create_dir(&unknown_dir).unwrap();
        fs::write(unknown_dir.join("cover.jpg"), b"jpg").unwrap();
        fs::write(unknown_dir.join("song.flac"), b"fLaC").unwrap();

        // Unlocked 根下的旧格式直接文件不碰
        let legacy = out_dir.join("legacy.flac");
        fs::write(&legacy, b"fLaC").unwrap();

        let report = cleanup_orphan_converted_outputs(&db, music.to_str().unwrap())
            .await
            .unwrap();
        assert_eq!(report.removed_files, 1);
        assert_eq!(
            report.removed_dirs, 3,
            "孤儿身份目录 + 空父目录 gone + 空身份目录"
        );
        assert_eq!(report.kept_db_files, 1);

        assert!(enc_dir.join("live.flac").is_file());
        assert!(unlisted_dir.join("unlisted.flac").is_file());
        assert!(unsup_dir.join("raw.flac").is_file());
        assert!(kept_file.is_file(), "DB 引用的已转歌曲不得删除");
        assert!(unknown_dir.join("song.flac").is_file());
        assert!(unknown_dir.join("cover.jpg").is_file());
        assert!(legacy.is_file());
        assert!(!orphan_dir.exists());
        assert!(!out_dir.join("gone").exists());
        assert!(!empty_dir.exists());
    }

    #[tokio::test]
    async fn conversion_gc_removes_stale_identity_dir_after_source_changes() {
        let tmp = tempfile::TempDir::new().unwrap();
        let music = tmp.path().join("music");
        let out_dir = music.join(OUTPUT_DIR_NAME);
        fs::create_dir_all(&out_dir).unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        let source = music.join("song.wma");
        fs::write(&source, b"v1").unwrap();
        let old_meta = fs::metadata(&source).unwrap();
        let old_dir = output_parent_for(&music, &out_dir, &source)
            .join(source_cache_dir_name(&source, &old_meta));
        fs::create_dir_all(&old_dir).unwrap();
        fs::write(old_dir.join("song.flac"), b"fLaC").unwrap();

        // 源内容/大小变化 → 产生新身份目录；旧目录无对应现存源且不在 DB
        fs::write(&source, b"version-two-changed").unwrap();
        let new_meta = fs::metadata(&source).unwrap();
        let new_dir = output_parent_for(&music, &out_dir, &source)
            .join(source_cache_dir_name(&source, &new_meta));
        assert_ne!(old_dir, new_dir);
        fs::create_dir_all(&new_dir).unwrap();
        fs::write(new_dir.join("song.flac"), b"fLaC").unwrap();

        let report = cleanup_orphan_converted_outputs(&db, music.to_str().unwrap())
            .await
            .unwrap();
        assert_eq!(report.removed_files, 1);
        assert_eq!(report.removed_dirs, 1);
        assert!(!old_dir.exists(), "源身份变化后的旧哈希目录应清理");
        assert!(
            new_dir.join("song.flac").is_file(),
            "当前身份的产物必须保留"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn convert_targets_runs_gc_and_keeps_new_output() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let music = tmp.path().join("music");
        fs::create_dir_all(&music).unwrap();
        let tool = tmp.path().join("fake-um");
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.set_setting("music_folder", music.to_str().unwrap())
            .await
            .unwrap();
        db.set_setting("um_cli_path", tool.to_str().unwrap())
            .await
            .unwrap();
        let input = music.join("song.ncm");
        fs::write(&input, b"encrypted").unwrap();
        db.upsert_songs(&[test_song("gc-e2e", &input)])
            .await
            .unwrap();

        let out_dir = music.join(OUTPUT_DIR_NAME);
        let orphan_dir = out_dir.join("stale").join("eeeeeeeeeeeeeeee");
        fs::create_dir_all(&orphan_dir).unwrap();
        fs::write(orphan_dir.join("stale.flac"), b"fLaC").unwrap();

        let summary = convert_targets(&db, ConvertKind::Encrypted, |_| {})
            .await
            .unwrap();
        assert_eq!(summary.converted, 1);
        assert_eq!(collect_output_files(out_dir.clone()).len(), 1);
        assert!(!orphan_dir.exists(), "转换批次结束应清理孤儿身份目录");
        assert!(!out_dir.join("stale").exists(), "空父目录应一并清理");
    }

    #[tokio::test]
    async fn status_counts_encrypted_and_unsupported() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");
        db.set_setting("music_folder", tmp.path().to_str().unwrap())
            .await
            .unwrap();
        fs::write(tmp.path().join("song.wma"), b"x").unwrap();

        let song = crate::database::Song {
            id: "encrypted-1".to_string(),
            title: "Song".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 1.0,
            path: tmp.path().join("song.ncm").to_string_lossy().to_string(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        let status = get_status(&db).await.unwrap();
        assert_eq!(status.encrypted_count, 1);
        assert_eq!(status.unsupported_count, 1);
        assert_eq!(
            status.output_folder,
            tmp.path().join("Unlocked").to_string_lossy()
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn converts_encrypted_song_and_skips_on_second_run() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let music = tmp.path().join("music");
        fs::create_dir_all(&music).unwrap();
        let tool = tmp.path().join("fake-um");
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");
        db.set_setting("music_folder", music.to_str().unwrap())
            .await
            .unwrap();
        db.set_setting("um_cli_path", tool.to_str().unwrap())
            .await
            .unwrap();

        let input = music.join("song.ncm");
        fs::write(&input, b"encrypted").unwrap();
        let song = crate::database::Song {
            id: "encrypted-1".to_string(),
            title: "Song".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 1.0,
            path: input.to_string_lossy().to_string(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        let summary = convert_targets(&db, ConvertKind::Encrypted, |_| {})
            .await
            .unwrap();
        assert_eq!(summary.total, 1);
        assert_eq!(summary.converted, 1);
        let outputs = collect_output_files(music.join("Unlocked"));
        assert_eq!(outputs.len(), 1);
        assert_eq!(fs::read(&outputs[0]).unwrap(), b"fLaC");
        assert!(input.is_file(), "原加密文件不得删除");

        let again = convert_targets(&db, ConvertKind::Encrypted, |_| {})
            .await
            .unwrap();
        assert_eq!(again.converted, 0);
        assert_eq!(again.skipped, 1);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn unsupported_same_stem_different_sources_isolated_and_second_run_skips() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let music = tmp.path().join("music");
        fs::create_dir_all(&music).unwrap();
        let tool = tmp.path().join("fake-ffmpeg");
        // 参数约定：-i <输入> ... <输出>；产物内容带上输入basename，便于区分两个源
        fs::write(
            &tool,
            b"#!/bin/sh\ninput=\"\"; out=\"\"; prev=\"\"\nfor a in \"$@\"; do\n  if [ \"$prev\" = \"-i\" ]; then input=\"$a\"; fi\n  prev=\"$a\"; out=\"$a\"\ndone\nprintf 'fLaC-%s' \"$(basename \"$input\")\" > \"$out\"\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");
        db.set_setting("music_folder", music.to_str().unwrap())
            .await
            .unwrap();
        db.set_setting("ffmpeg_path", tool.to_str().unwrap())
            .await
            .unwrap();

        // 同 stem、不同源扩展名，位于同一源目录
        fs::write(music.join("same.wma"), b"wma-source").unwrap();
        fs::write(music.join("same.ape"), b"ape-source").unwrap();

        let summary = convert_targets(&db, ConvertKind::Unsupported, |_| {})
            .await
            .unwrap();
        assert_eq!(summary.total, 2);
        assert_eq!(summary.converted, 2);
        assert_eq!(summary.failed, 0);

        let outputs = collect_output_files(music.join("Unlocked"));
        assert_eq!(outputs.len(), 2, "两个源都应产出独立输出");
        let contents: Vec<String> = outputs
            .iter()
            .map(|p| fs::read_to_string(p).unwrap())
            .collect();
        assert!(contents.contains(&"fLaC-same.wma".to_string()));
        assert!(contents.contains(&"fLaC-same.ape".to_string()));
        // 两个输出必须落在不同身份子目录，互不串用
        assert_ne!(
            outputs[0].parent(),
            outputs[1].parent(),
            "同 stem 不同源不得落在同一缓存目录"
        );
        assert_eq!(count_part_files(&music.join("Unlocked")), 0);

        // 同源第二次运行直接命中缓存，不再启动转换工具
        let again = convert_targets(&db, ConvertKind::Unsupported, |_| {})
            .await
            .unwrap();
        assert_eq!(again.converted, 0);
        assert_eq!(again.skipped, 2);
        assert_eq!(collect_output_files(music.join("Unlocked")).len(), 2);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn ffmpeg_failure_leaves_no_valid_cache_and_cleans_temp() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let tool = tmp.path().join("fake-ffmpeg");
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"\"; for a in \"$@\"; do out=\"$a\"; done\nprintf 'partial' > \"$out\"\nexit 1\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let input = tmp.path().join("song.wma");
        fs::write(&input, b"x").unwrap();
        let out_dir = tmp.path().join("Unlocked");
        fs::create_dir_all(&out_dir).unwrap();
        let output = out_dir.join("song.flac");

        let err = run_ffmpeg(&tool, &input, &output).await.unwrap_err();
        assert!(!err.is_empty());
        assert!(!output.exists(), "失败后不得留下最终产物");
        assert!(!part_path(&output).exists(), "半成品临时文件必须被清理");
        assert_eq!(collect_output_files(out_dir.clone()).len(), 0);
        assert_eq!(count_part_files(&out_dir), 0);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn ffmpeg_non_flac_output_rejected_and_temp_cleaned() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let tool = tmp.path().join("fake-ffmpeg");
        // 退出码 0 但产物不是 FLAC 容器头，校验必须拒绝且不落最终文件
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"\"; for a in \"$@\"; do out=\"$a\"; done\nprintf 'notflac' > \"$out\"\nexit 0\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let input = tmp.path().join("song.wma");
        fs::write(&input, b"x").unwrap();
        let output = tmp.path().join("song.flac");

        let err = run_ffmpeg(&tool, &input, &output).await.unwrap_err();
        assert!(err.contains("格式校验失败"));
        assert!(!output.exists(), "校验失败不得留下最终产物");
        assert!(!part_path(&output).exists(), "半成品临时文件必须被清理");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn ffmpeg_timeout_kills_child_and_cleans_temp() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let tool = tmp.path().join("slow-ffmpeg");
        // 写出半成品后挂起；pid 记录到临时文件旁，用于校验子进程已被终止回收
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"\"; for a in \"$@\"; do out=\"$a\"; done\nprintf 'partial' > \"$out\"\necho $$ > \"$out.pid\"\nexec sleep 30\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let input = tmp.path().join("song.wma");
        fs::write(&input, b"x").unwrap();
        let output = tmp.path().join("song.flac");

        let err = run_ffmpeg_with_timeout(&tool, &input, &output, Duration::from_millis(150))
            .await
            .unwrap_err();
        assert!(err.contains("超时"));
        assert!(!output.exists(), "超时后不得留下最终产物");
        assert!(!part_path(&output).exists(), "半成品临时文件必须被清理");

        let pid_file = tmp.path().join("song.flac.part.pid");
        if let Ok(pid_text) = fs::read_to_string(&pid_file) {
            let pid = pid_text.trim().parse::<i32>().unwrap();
            let alive = std::process::Command::new("kill")
                .args(["-0", &pid.to_string()])
                .status()
                .map(|status| status.success())
                .unwrap_or(false);
            assert!(!alive, "超时后子进程必须被终止并回收");
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn prepares_playback_cache_for_encrypted_song() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let tool = tmp.path().join("fake-um");
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");
        db.set_setting("um_cli_path", tool.to_str().unwrap())
            .await
            .unwrap();

        let input = tmp.path().join("song.qmcflac");
        fs::write(&input, b"encrypted").unwrap();
        let cache = tmp.path().join("playback_cache");

        let first = prepare_playback_path_in(&db, &input, &cache).await.unwrap();
        assert!(first.starts_with(&cache));
        assert!(first.is_file());
        assert_eq!(fs::read(&first).unwrap(), b"fLaC");

        // 第二次直接命中缓存，不再启动工具
        let second = prepare_playback_path_in(&db, &input, &cache).await.unwrap();
        assert_eq!(second, first);
        assert!(input.is_file(), "原加密文件不得删除");
    }

    #[tokio::test]
    async fn non_encrypted_playback_path_is_unchanged() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");
        let input = tmp.path().join("song.flac");
        fs::write(&input, b"fLaC").unwrap();

        let result = prepare_playback_path_in(&db, &input, &tmp.path().join("cache"))
            .await
            .unwrap();
        assert_eq!(result, input);
    }

    /// 用真实 NCM 文件做一次端到端解密验证（通过环境变量提供 fixture，CI 无文件时跳过）。
    #[tokio::test]
    async fn decrypts_real_ncm_file_when_fixture_provided() {
        let Some(fixture) = std::env::var_os("JLOCAL_NCM_TEST_FILE") else {
            return;
        };
        let tmp = tempfile::TempDir::new().unwrap();
        let output = run_ncm_decrypt(Path::new(&fixture), tmp.path())
            .await
            .expect("NCM decrypt failed");
        assert!(output.is_file());
        let data = fs::read(&output).unwrap();
        assert!(data.len() > 1024, "decrypted audio too small");
        assert!(
            data.starts_with(b"fLaC") || data.starts_with(b"ID3") || data[0] == 0xFF,
            "unexpected decrypted audio magic"
        );
        // 播放器实际使用的解码器必须能探测该文件（模拟 player.play 的核心步骤）
        crate::dsd_decoder::DsdDecoder::new(output.to_str().unwrap())
            .expect("decoded NCM audio is not playable by DsdDecoder");
    }

    /// 用真实 NCM 文件跑一次 kira 播放链路（通过环境变量启用，CI 默认跳过）。
    #[tokio::test]
    async fn plays_decrypted_ncm_with_kira_when_requested() {
        let Some(fixture) = std::env::var_os("JLOCAL_NCM_AUDIO_TEST") else {
            return;
        };
        let tmp = tempfile::TempDir::new().unwrap();
        let output = run_ncm_decrypt(Path::new(&fixture), tmp.path())
            .await
            .expect("NCM decrypt failed");

        let decoder = crate::dsd_decoder::DsdDecoder::new(output.to_str().unwrap())
            .expect("decoder probe failed");
        let sound = kira::sound::streaming::StreamingSoundData::from_decoder(decoder);
        let mut manager =
            kira::AudioManager::<kira::DefaultBackend>::new(kira::AudioManagerSettings::default())
                .expect("audio manager init failed");
        let mut handle = manager.play(sound).expect("kira play failed");
        tokio::time::sleep(Duration::from_millis(500)).await;
        handle.stop(kira::Tween::default());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn um_command_arguments_and_output_detection() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let tool = tmp.path().join("fake-um");
        // 参数约定：um -o <输出目录> <输入文件>
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        let input = tmp.path().join("song.ncm");
        fs::write(&input, b"encrypted").unwrap();
        let out_dir = tmp.path().join("Unlocked");
        fs::create_dir_all(&out_dir).unwrap();

        run_um(&tool, &input, &out_dir, "song").await.unwrap();
        assert_eq!(fs::read(out_dir.join("song.flac")).unwrap(), b"fLaC");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn um_failure_does_not_leave_partial_output_and_retry_succeeds() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let tool = tmp.path().join("fake-um");
        let input = tmp.path().join("song.ncm");
        fs::write(&input, b"encrypted").unwrap();
        let out_dir = tmp.path().join("Unlocked");
        fs::create_dir_all(&out_dir).unwrap();

        // 外部工具写出非空半截文件后失败
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"$2\"; printf 'fLaCpartial' > \"$out/song.flac\"; exit 1\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(run_um(&tool, &input, &out_dir, "song").await.is_err());
        assert!(
            !out_dir.join("song.flac").exists(),
            "失败产物不得出现在真实输出目录"
        );
        assert_eq!(collect_output_files(out_dir.clone()).len(), 0);
        assert!(
            !fs::read_dir(&out_dir).unwrap().any(|e| e
                .unwrap()
                .file_name()
                .to_string_lossy()
                .starts_with(".um-staging-")),
            "staging 临时目录应被清理"
        );

        // 工具修复/重试成功：同一输出可正常落盘
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"$2\"; printf 'fLaCgood' > \"$out/song.flac\"\n",
        )
        .unwrap();
        run_um(&tool, &input, &out_dir, "song").await.unwrap();
        assert_eq!(fs::read(out_dir.join("song.flac")).unwrap(), b"fLaCgood");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn um_output_replaces_existing_same_name_after_staging() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::TempDir::new().unwrap();
        let tool = tmp.path().join("fake-um");
        let input = tmp.path().join("song.ncm");
        fs::write(&input, b"encrypted").unwrap();
        let out_dir = tmp.path().join("Unlocked");
        fs::create_dir_all(&out_dir).unwrap();
        fs::write(out_dir.join("song.flac"), b"stale").unwrap();
        fs::write(
            &tool,
            b"#!/bin/sh\nout=\"$2\"; printf 'fLaCnew' > \"$out/song.flac\"\n",
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

        run_um(&tool, &input, &out_dir, "song").await.unwrap();
        assert_eq!(fs::read(out_dir.join("song.flac")).unwrap(), b"fLaCnew");
    }

    #[tokio::test]
    async fn ffmpeg_converts_wma_to_flac() {
        let Some(ffmpeg) = resolve_tool(None, "ffmpeg") else {
            // CI 未安装 ffmpeg 时跳过；本机已安装时覆盖真实转码链路
            return;
        };
        let tmp = tempfile::TempDir::new().unwrap();
        let input = tmp.path().join("tone.wma");
        let generated = std::process::Command::new(&ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=0.5",
                "-c:a",
                "wmav2",
            ])
            .arg(&input)
            .output()
            .unwrap();
        if !generated.status.success() {
            return;
        }

        let output = tmp.path().join("tone.flac");
        run_ffmpeg(&ffmpeg, &input, &output).await.unwrap();
        let data = fs::read(&output).unwrap();
        assert_eq!(&data[..4], b"fLaC");
    }
}
