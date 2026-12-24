use crate::constants::{
    is_encrypted_extension, is_playable_extension, ENCRYPTED_AUDIO_EXTENSIONS,
    UNSUPPORTED_AUDIO_EXTENSIONS,
};
use crate::database::Database;
use crate::database::Song;
use crate::metadata::MetadataExtractor;
use chrono::Utc;
use rayon::prelude::*;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter};
use tracing::{debug, error, info, warn};
use ts_rs::TS;
use uuid::Uuid;
use walkdir::WalkDir;

/// 全局扫描锁：启动扫描与设置页「重新扫描」共用，避免两个扫描并发遍历/
/// 落库（旧扫描晚到会把刚清理的旧目录歌曲重新写回，形成幽灵记录）。
static SCAN_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// 扫描取消标记。换音乐文件夹时置位，旧扫描在阶段边界自行退出；
/// 新扫描获得锁后重置。
static SCAN_CANCEL: AtomicBool = AtomicBool::new(false);

/// 请求取消当前正在进行的扫描（若有）。幂等，可随时调用。
pub fn request_cancel() {
    SCAN_CANCEL.store(true, Ordering::SeqCst);
}

fn is_cancelled() -> bool {
    SCAN_CANCEL.load(Ordering::SeqCst)
}

/// 在扫描锁内执行一段库变更加固逻辑（如换曲库后的记录清理）。
///
/// 换音乐文件夹时 `set_setting` 会先 [`request_cancel`]，但取消是协作式的：
/// 旧扫描可能还在锁内继续写库。若清理在锁外执行，旧扫描晚到会把刚清理掉的
/// 旧目录歌曲重新写回，形成「列表可见、所有操作却被路径校验拒绝」的幽灵记录。
/// 本函数保证清理与扫描串行。
pub async fn with_scan_lock<F, Fut, T>(f: F) -> T
where
    F: FnOnce() -> Fut,
    Fut: std::future::Future<Output = T>,
{
    let _guard = SCAN_LOCK.lock().await;
    f().await
}

/// 扫描进度 emit 的间隔（避免高频 emit 淹没前端）
const WALK_EMIT_INTERVAL: usize = 200;
const METADATA_EMIT_INTERVAL: usize = 50;
/// NCM 内嵌封面上限（20 MB），与普通音频嵌入封面保持一致。
const MAX_NCM_COVER_BYTES: usize = 20 * 1024 * 1024;

/// 扫描的内部结果（只在后端使用，不再通过 IPC 回传整库歌曲）。
pub struct ScanResult {
    pub normal_songs: Vec<Song>,
    pub encrypted_songs: Vec<Song>,
    pub metadata_errors: Vec<String>,
    /// 增量扫描跳过的未变文件数（mtime 匹配，无需重新提取元数据）
    pub skipped: usize,
}

/// 扫描**并写库**完成后广播给前端、同时作为 `scan_folder` 返回值的统计。
///
/// 为什么只回传统计而不是完整歌曲列表：`Song` 含 base64 封面（单张可达 20MB），
/// 大曲库下整库回传会让后端内存、serde JSON、IPC、前端 JS 各持一份，直接拖垮应用；
/// 而前端只消费计数。
///
/// 前端据此重新拉取曲库。为什么需要这个事件：启动时的自动扫描是后台异步任务
/// （main.rs 的 setup 里 spawn），而前端挂载时的 `get_songs` 几乎必然先返回 ——
/// 空库首启时它是毫秒级的，扫描却要走文件系统 + 提取元数据。没有完成通知，
/// 界面会一直停在「曲库为空」，用户只能手动下拉刷新或进设置重新扫描。
#[derive(Debug, Clone, Copy, Serialize, TS)]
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
}

/// 扫描失败时广播给前端的负载
#[derive(Debug, Clone, Serialize)]
pub struct ScanErrorPayload {
    pub message: String,
}

/// 广播「扫描并写库完成」事件。
///
/// ⚠️ 必须在调用方**写库完成之后**调用：前端收到事件会立即重新拉取曲库，
/// 若在写库前发出，拉到的仍是旧数据（等于没修）。
pub fn emit_scan_complete(app_handle: &AppHandle, summary: ScanSummary) {
    let _ = app_handle.emit("scan_complete", summary);
}

/// 广播「扫描失败」事件。
pub fn emit_scan_error(app_handle: &AppHandle, message: impl Into<String>) {
    let _ = app_handle.emit(
        "scan_error",
        ScanErrorPayload {
            message: message.into(),
        },
    );
}

/// 清理「已不存在的歌曲记录」的范围。
#[derive(Debug, Clone, Copy)]
pub enum CleanupScope {
    /// 扫描主文件夹：全局清理所有已不在磁盘上的歌曲记录
    Global,
    /// 扫描子文件夹：只清理该文件夹范围，避免误删其他文件夹（如未挂载的外接盘）的歌曲
    Folder,
}

/// 扫描音乐文件夹并把结果写入数据库，返回**统计摘要**。
///
/// **启动时的自动扫描（main.rs）与设置页的「重新扫描」（`scan_folder` 命令）共用本函数。**
/// 这两条路径此前各自实现了一遍，已经分叉过：一方漏了缩略图回收、另一方漏了自动隐藏
/// 加密歌曲，且返回给前端的计数被 `mem::take` 搬空。后续扫描逻辑的调整只需改这里。
///
/// 返回摘要而不是完整歌曲列表：`Song` 含 base64 封面，整库回传会让 IPC/内存
/// 随曲库规模线性膨胀，而前端只需要计数。
pub async fn scan_and_persist(
    db: &Database,
    folder: &str,
    cleanup_scope: CleanupScope,
    app_handle: &AppHandle,
) -> anyhow::Result<ScanSummary> {
    // 单飞：启动扫描与手动扫描串行执行。换音乐文件夹时 set_setting 会先
    // request_cancel()，旧扫描在阶段边界退出并释放锁，新扫描随后开始。
    let _guard = SCAN_LOCK.lock().await;
    SCAN_CANCEL.store(false, Ordering::SeqCst);

    // 0. 扫描根必须可达 —— 必须在任何清理之前判定。
    //    若根目录不存在（外接盘未挂载 / 路径失效），下面按路径前缀判定的清理
    //    会把整个曲库都视为「不在根下」而删光；即便不清范围外记录，
    //    cleanup_nonexistent_songs 也会因所有文件 exists()==false 而误删
    //    （其内部虽有父目录护栏，但根目录消失时父目录同样不存在，护栏会拦住 ——
    //    这里的前置检查是第二道防线，也避免无意义的遍历）。
    let scan_path = std::path::Path::new(folder);
    if !scan_path.exists() {
        anyhow::bail!("Directory does not exist: {}", folder);
    }
    if !scan_path.is_dir() {
        anyhow::bail!("Path is not a directory: {}", folder);
    }
    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 1. 清理已不存在的歌曲记录
    let cleanup_result = match cleanup_scope {
        CleanupScope::Global => db.cleanup_nonexistent_songs().await,
        CleanupScope::Folder => db.cleanup_nonexistent_songs_in_folder(folder).await,
    };
    match cleanup_result {
        Ok(removed) => info!("Removed {} non-existent songs", removed),
        Err(e) => error!("Failed to cleanup non-existent songs: {}", e),
    }

    // 2. 全局清理时，同时清掉「不在当前曲库根下」的记录。
    //
    //    换过音乐文件夹（旧版本遗留、或本次未走 set_setting 的路径）后，旧目录的
    //    歌曲记录仍在库里，但路径校验会因路径不在新目录内而全部拒绝 ——
    //    列表里可见、播放/收藏/删除却都返回 Access denied。
    //    旧文件通常仍在磁盘上，所以上一步的 cleanup_nonexistent_songs 不会清理它们。
    //
    //    ⚠️ 只在 Global 范围执行：扫描子文件夹时 folder 是子路径，用它当基准
    //    会把主目录下的其他歌曲全部误判为「范围外」。调用方保证 Global 时
    //    folder 就是当前 music_folder 的原值。
    if matches!(cleanup_scope, CleanupScope::Global) {
        match db.cleanup_songs_outside_folder(folder).await {
            Ok(removed) => {
                if removed > 0 {
                    info!("Removed {} song(s) outside the music folder", removed);
                }
            }
            Err(e) => error!("Failed to cleanup songs outside music folder: {}", e),
        }
    }

    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 3. 扫描（增量：mtime + size 均未变的文件跳过元数据提取）
    let existing_mtimes = db.get_all_song_mtimes().await.unwrap_or_else(|e| {
        warn!(
            "Failed to load existing mtimes, falling back to full scan: {}",
            e
        );
        Default::default()
    });
    let scanner = FolderScanner::new();
    let result = match scanner
        .scan(folder, existing_mtimes, app_handle.clone())
        .await
    {
        Ok(result) => result,
        Err(e) => {
            if e.to_string() != "Scan cancelled" {
                emit_scan_error(app_handle, e.to_string());
            }
            return Err(e);
        }
    };

    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 4. 落库；同时累计真实写入/失败数，供前端区分「发现 N 首」与「成功入库 N 首」
    let mut saved = 0usize;
    let mut save_failed = 0usize;

    if !result.normal_songs.is_empty() {
        match db.upsert_songs(&result.normal_songs).await {
            Ok((success, errors)) => {
                saved += success;
                save_failed += errors;
                if errors > 0 {
                    warn!("{} normal songs failed to insert", errors);
                }
                info!("Saved {} normal songs, {} errors", success, errors);
            }
            Err(e) => {
                save_failed += result.normal_songs.len();
                error!("Failed to save normal songs: {}", e);
            }
        }
    }

    // 加密歌曲（ncm/qmc）入库后自动隐藏：它们无法直接播放，留在列表里只会让用户困惑。
    // hide_songs_batch 内部会跳过「用户手动取消过隐藏」的路径，故可无条件调用。
    if !result.encrypted_songs.is_empty() {
        // 先提取 paths，避免 clone 整个 Vec<Song>
        let encrypted_paths: Vec<String> = result
            .encrypted_songs
            .iter()
            .map(|s| s.path.clone())
            .collect();
        match db.upsert_songs(&result.encrypted_songs).await {
            Ok((success, errors)) => {
                saved += success;
                save_failed += errors;
                if success > 0 {
                    if let Err(e) = db.hide_songs_batch(encrypted_paths, true).await {
                        error!("Failed to auto-hide encrypted songs: {}", e);
                    }
                }
                if errors > 0 {
                    warn!("{} encrypted songs failed to insert", errors);
                }
            }
            Err(e) => {
                save_failed += result.encrypted_songs.len();
                error!("Failed to save encrypted songs: {}", e);
            }
        }
    }

    // 5. 回收孤儿/失效缩略图与封面文件：歌曲被移出曲库后，缓存没有任何清理
    //    路径，会随每次库变更持续累积占用磁盘。取数失败时跳过，避免误删整个缓存。
    //
    //    用 get_all_song_paths（无 WHERE 过滤）而不是 get_all_song_mtimes：
    //    后者带 `WHERE file_mtime IS NOT NULL`，会把 mtime 为 NULL 的历史记录
    //    误判为「不在曲库」而删掉它们的缩略图。这里也只需 path 一列，更省。
    match db.get_all_song_paths().await {
        Ok(valid_paths) => {
            if let Err(e) = tokio::task::spawn_blocking(move || {
                crate::thumbnail::cleanup_orphan_thumbnails(&valid_paths);
                crate::thumbnail::enforce_thumbnail_cache_limit();
            })
            .await
            {
                warn!("Orphan thumbnail cleanup task failed: {}", e);
            }
        }
        Err(e) => warn!("Skipping orphan thumbnail cleanup: {}", e),
    }

    match db.get_all_cover_tokens().await {
        Ok(tokens) => {
            if let Err(e) = tokio::task::spawn_blocking(move || {
                crate::cover_store::cleanup_orphan_covers(&tokens)
            })
            .await
            {
                warn!("Orphan cover cleanup task failed: {}", e);
            }
        }
        Err(e) => warn!("Skipping orphan cover cleanup: {}", e),
    }

    if save_failed > 0 {
        warn!(
            "Scan finished with {} song(s) failing to persist ({} saved)",
            save_failed, saved
        );
    }

    // 取消后不再广播完成事件：调用方会启动一次新扫描，由新扫描负责最终落库与通知。
    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 曲库结构可能已变化（新增/移除了符号链接）→ 先让路径校验的白名单缓存失效，
    // 否则新出现的链接在缓存过期前不被认可，其下的歌曲 / 歌词会返回 Access denied。
    crate::path_validator::invalidate_secondary_targets_cache();

    // 本次新增/更新歌曲中实际带封面、带歌词的数量，供手动刷新的右下角提示展示。
    // 只统计本次真正重新提取过元数据的歌曲（增量扫描跳过的未变文件不计入）。
    let covers = result
        .normal_songs
        .iter()
        .chain(result.encrypted_songs.iter())
        .filter(|song| song.cover.is_some())
        .count();
    let lyric_paths: Vec<PathBuf> = result
        .normal_songs
        .iter()
        .map(|song| PathBuf::from(&song.path))
        .collect();
    let lyrics = if lyric_paths.is_empty() {
        0
    } else {
        let music_root = db
            .get_setting("music_folder")
            .await
            .ok()
            .flatten()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| folder.to_string());
        tokio::task::spawn_blocking(move || {
            let secondary_targets = crate::path_validator::get_secondary_targets(&music_root);
            lyric_paths
                .par_iter()
                .filter(|path| {
                    crate::lyrics::get_lyrics(path, &music_root, &secondary_targets).is_some()
                })
                .count()
        })
        .await
        .unwrap_or(0)
    };

    let summary = ScanSummary {
        normal: result.normal_songs.len(),
        encrypted: result.encrypted_songs.len(),
        skipped: result.skipped,
        metadata_errors: result.metadata_errors.len(),
        saved,
        save_failed,
        covers,
        lyrics,
    };

    // 6. 通知前端重新拉取曲库 —— **必须在落库之后**，否则前端拉到的仍是旧数据
    emit_scan_complete(app_handle, summary);

    Ok(summary)
}

/// 按路径子集强制刷新歌曲元数据（界面内「刷新」）。
///
/// 强制重新读取音频标签 / 内嵌封面（不按 mtime 跳过），写回 `songs` 表，
/// 并重新统计封面与歌词数量。文件不存在或元数据解析失败时不会删除库中记录，
/// 由既有 `upsert_songs` 的占位记录保护逻辑保留旧标签。
pub async fn refresh_song_metadata(
    db: &Database,
    paths: &[String],
) -> anyhow::Result<RefreshSummary> {
    let _guard = SCAN_LOCK.lock().await;

    let (music_folder, secondary_targets) =
        crate::commands::common::get_music_folder_and_targets(db)
            .await
            .map_err(anyhow::Error::msg)?;

    let mut seen = HashSet::new();
    let unique_paths: Vec<String> = paths
        .iter()
        .filter(|path| seen.insert(path.as_str()))
        .cloned()
        .collect();
    let valid_paths = crate::path_validator::filter_paths_in_music_folder(
        &unique_paths,
        &music_folder,
        &secondary_targets,
    );

    let requested = valid_paths.len();
    if requested == 0 {
        return Ok(RefreshSummary {
            requested: 0,
            refreshed: 0,
            failed: 0,
            covers: 0,
            lyrics: 0,
        });
    }

    let music_root = db
        .get_setting("music_folder")
        .await
        .ok()
        .flatten()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| music_folder.clone());

    let pool_paths = valid_paths.clone();
    let (songs, metadata_errors, missing) = tokio::task::spawn_blocking(move || {
        let missing = AtomicUsize::new(0);
        let processed = AtomicUsize::new(0);
        let total = pool_paths.len();
        let collect = || -> Vec<(Song, Option<String>)> {
            pool_paths
                .par_iter()
                .filter_map(|path_str| {
                    let path = Path::new(path_str);
                    let metadata = match std::fs::metadata(path) {
                        Ok(m) if m.is_file() => m,
                        _ => {
                            missing.fetch_add(1, Ordering::Relaxed);
                            processed.fetch_add(1, Ordering::Relaxed);
                            return None;
                        }
                    };
                    let file_mtime = metadata
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as i64)
                        .unwrap_or(0);
                    let file_size = Some(metadata.len() as i64);
                    let ext = path
                        .extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.to_lowercase())
                        .unwrap_or_default();
                    let is_supported = is_playable_extension(&ext)
                        && !is_encrypted_extension(&ext);
                    let result = if is_supported {
                        Some(FolderScanner::process_normal_file(path, file_mtime, file_size))
                    } else if is_encrypted_extension(&ext)
                        || FolderScanner::is_unsupported_format(&ext)
                    {
                        FolderScanner::process_unsupported_file(
                            path,
                            &ext,
                            Some(file_mtime),
                            file_size,
                        )
                        .map(|song| (song, None))
                    } else {
                        None
                    };
                    let done = processed.fetch_add(1, Ordering::Relaxed) + 1;
                    if done == total {
                        debug!("Refreshing metadata finished: {} requested", total);
                    }
                    result
                })
                .collect()
        };

        let scan_threads = std::thread::available_parallelism()
            .map(|n| n.get().min(6))
            .unwrap_or(4);
        let results = match rayon::ThreadPoolBuilder::new()
            .num_threads(scan_threads)
            .build()
        {
            Ok(pool) => pool.install(collect),
            Err(_) => collect(),
        };

        let mut songs = Vec::with_capacity(results.len());
        let mut metadata_errors = 0usize;
        for (song, warn_msg) in results {
            if warn_msg.is_some() {
                metadata_errors += 1;
            }
            songs.push(song);
        }
        (songs, metadata_errors, missing.load(Ordering::Relaxed))
    })
    .await?;

    let covers = songs.iter().filter(|song| song.cover.is_some()).count();
    let lyric_paths: Vec<PathBuf> = songs
        .iter()
        .filter(|song| {
            Path::new(&song.path)
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| {
                    let ext = e.to_lowercase();
                    is_playable_extension(&ext) && !is_encrypted_extension(&ext)
                })
                .unwrap_or(false)
        })
        .map(|song| PathBuf::from(&song.path))
        .collect();
    let lyrics = if lyric_paths.is_empty() {
        0
    } else {
        let root = music_root;
        tokio::task::spawn_blocking(move || {
            let secondary = crate::path_validator::get_secondary_targets(&root);
            lyric_paths
                .par_iter()
                .filter(|path| crate::lyrics::get_lyrics(path, &root, &secondary).is_some())
                .count()
        })
        .await
        .unwrap_or(0)
    };

    let mut saved = 0usize;
    let mut save_failed = 0usize;
    if !songs.is_empty() {
        match db.upsert_songs(&songs).await {
            Ok((success, errors)) => {
                saved = success;
                save_failed = errors;
            }
            Err(e) => {
                save_failed = songs.len();
                error!("Failed to save refreshed songs: {}", e);
            }
        }
    }

    let failed = missing + metadata_errors + save_failed;
    Ok(RefreshSummary {
        requested,
        refreshed: saved,
        failed,
        covers,
        lyrics,
    })
}

/// 从文件名前缀解析曲目号（标签缺失时的兜底）：`01 - 晴天`、`1. 晴天`、`Track 03` 等。
fn parse_track_number_from_filename(filename: &str) -> Option<i64> {
    let trimmed = filename.trim_start();
    let digits_end = trimmed
        .char_indices()
        .find(|(_, c)| !c.is_ascii_digit())
        .map(|(idx, _)| idx)
        .unwrap_or(trimmed.len());
    if digits_end == 0 || digits_end > 4 {
        return None;
    }
    let rest = trimmed[digits_end..].trim_start();
    let separator_ok = rest.is_empty()
        || rest.starts_with('-')
        || rest.starts_with('.')
        || rest.starts_with('_')
        || rest.starts_with(' ')
        || rest.starts_with('、');
    if !separator_ok {
        return None;
    }
    trimmed[..digits_end]
        .parse::<i64>()
        .ok()
        .filter(|n| (1..=999).contains(n))
}

pub struct FolderScanner;

/// 文件身份标识，用于扫描去重。
///
/// # 为什么不用 `path.canonicalize()`
///
/// 同一文件可能经不同路径到达（符号链接、大小写差异、挂载点别名），必须去重。
/// 原实现用 canonicalize 后的路径作键，但它要逐级解析路径上每个组件 ——
/// 实测比一次 stat **贵约 5.8 倍**（6000 文件：realpath 577ms vs stat 99ms），
/// 而 `(dev, ino)` 直接取自那次本来就要做的 stat，零额外成本。
///
/// # 行为差异
///
/// 硬链接（同一 inode 对应多个路径）会被去重，只入库一次。
/// 音乐库中硬链接极罕见，且「同一份音频只出现一次」本身更符合预期。
#[cfg(unix)]
type FileId = (u64, u64);

#[cfg(unix)]
fn file_id(_path: &Path, metadata: &std::fs::Metadata) -> FileId {
    use std::os::unix::fs::MetadataExt;
    (metadata.dev(), metadata.ino())
}

/// 非 Unix 平台回退到 canonicalize（Windows 支持已推迟，此分支当前不会执行）
#[cfg(not(unix))]
type FileId = PathBuf;

#[cfg(not(unix))]
fn file_id(path: &Path, _metadata: &std::fs::Metadata) -> FileId {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

impl FolderScanner {
    pub fn new() -> Self {
        Self
    }

    /// 扫描文件夹，提取音频元数据
    /// existing_mtimes: DB 中已存储的 {path: (file_mtime, file_size)}，
    ///                  两者均未变的文件跳过元数据提取
    /// app_handle: 用于向前端 emit 扫描**进度**事件（scan_progress）
    ///
    /// 注意：本函数只负责扫描，**不写库**，因此不发 `scan_complete` —— 完成事件
    /// 由调用方在 upsert 落库后通过 [`emit_scan_complete`] 发出，否则前端会在
    /// 数据写入前就去拉取曲库。
    ///
    /// existing_mtimes 按值接收：内部要把它移进 spawn_blocking 的闭包，按值接收
    /// 让调用方直接移交所有权，省掉一次全量 HashMap 克隆（约 1MB / 10k 首）。
    pub async fn scan(
        &self,
        folder_path: &str,
        existing_mtimes: HashMap<String, (i64, Option<i64>)>,
        app_handle: AppHandle,
    ) -> anyhow::Result<ScanResult> {
        let folder_path = folder_path.to_string();
        let existing_mtimes = Arc::new(existing_mtimes);
        let app_handle_clone = app_handle.clone();
        tokio::task::spawn_blocking(move || {
            Self::scan_blocking(&folder_path, &existing_mtimes, &app_handle_clone)
        })
        .await?
    }

    fn scan_blocking(
        folder_path: &str,
        existing_mtimes: &HashMap<String, (i64, Option<i64>)>,
        app_handle: &AppHandle,
    ) -> anyhow::Result<ScanResult> {
        let scan_path = Path::new(folder_path);
        if !scan_path.exists() {
            anyhow::bail!("Directory does not exist: {}", folder_path);
        }
        if !scan_path.is_dir() {
            anyhow::bail!("Path is not a directory: {}", folder_path);
        }
        info!("Starting folder scan");

        if is_cancelled() {
            anyhow::bail!("Scan cancelled");
        }

        // 阶段 1：WalkDir 遍历收集候选文件路径 + mtime + size（IO 密集，单线程足够）
        let mut supported_files: Vec<(PathBuf, i64, Option<i64>)> = Vec::with_capacity(500);
        let mut encrypted_files: Vec<(PathBuf, String, Option<i64>, i64)> = Vec::with_capacity(50);
        let mut visited: HashSet<FileId> = HashSet::new();
        let mut scanned = 0usize;
        let mut skipped = 0usize;

        // M5 优化：filter_entry 跳过隐藏目录(.git/.DS_Store)和 NAS 元数据目录(@eaDir)
        // 深度上限与路径校验白名单共用 MAX_SCAN_DEPTH，配合 visited 去重防止目录爆炸
        for entry in WalkDir::new(folder_path)
            .follow_links(true)
            .max_depth(crate::constants::MAX_SCAN_DEPTH)
            .into_iter()
            .filter_entry(|e| {
                // depth 0 是扫描根自身，必须无条件放行：
                // filter_entry 对根条目同样生效，若音乐文件夹名为 `.music` 之类的
                // 隐藏目录，会被整体 skip_current_dir 过滤掉，扫描静默返回 0 首且无提示。
                if e.depth() == 0 {
                    return true;
                }
                let name = e.file_name();
                !name.to_string_lossy().starts_with('.') && name != "@eaDir"
            })
            .filter_map(|e| match e {
                Ok(entry) => Some(entry),
                // 原先直接 `.ok()` 把遍历错误整个静默丢掉：权限不足、符号链接成环、
                // 遍历中途目录被删，都会让整棵子树凭空消失，用户只看到「深层目录扫不到」
                // 却无从排查。这里记一条 warning，路径与原因都能在日志里看到。
                Err(err) => {
                    warn!("WalkDir skipped entry: {}", err);
                    None
                }
            })
        {
            let path = entry.path();

            // 一次 stat 同时拿到：是否为文件、去重标识、mtime、size。
            // 原实现对每个文件做了 is_file() + canonicalize() + metadata() 三套系统调用，
            // 其中 canonicalize 要逐级解析路径上每个组件，实测比 stat 贵约 5.8 倍
            // （6000 文件：realpath 577ms vs stat 99ms）—— 而这些信息一次 stat 全都有。
            let metadata = match std::fs::metadata(path) {
                Ok(m) => m,
                Err(e) => {
                    // stat 失败（权限不足 / 竞态删除）→ 跳过。入库了也打不开该文件。
                    debug!("Failed to stat {:?}: {}", path, e);
                    continue;
                }
            };

            if !metadata.is_file() {
                continue;
            }

            if !visited.insert(file_id(path, &metadata)) {
                continue;
            }

            scanned += 1;

            // 每 1000 个文件检查一次取消，避免换目录后旧扫描继续遍历大目录树
            if scanned.is_multiple_of(1000) && is_cancelled() {
                anyhow::bail!("Scan cancelled");
            }

            // 阶段 1 进度反馈：每 WALK_EMIT_INTERVAL 个文件 emit 一次
            if scanned.is_multiple_of(WALK_EMIT_INTERVAL) {
                let _ = app_handle.emit(
                    "scan_progress",
                    serde_json::json!({
                        "phase": "walking",
                        "scanned": scanned,
                        "supported": supported_files.len(),
                        "skipped": skipped,
                    }),
                );
            }

            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                let ext_lower = ext.to_lowercase();

                let is_supported =
                    is_playable_extension(&ext_lower) && !is_encrypted_extension(&ext_lower);
                let is_encrypted = is_encrypted_extension(&ext_lower);

                if is_supported {
                    // 路径必须以合法 UTF-8 入库：DB 的 path 列是 TEXT、IPC 也是 UTF-8，
                    // 而 to_string_lossy 会把非法字节替换成 U+FFFD，得到的路径再也无法
                    // 打开该文件（歌曲会显示在列表里却永远播放失败）。
                    // macOS 的 APFS/HFS+ 强制 UTF-8，主要影响 exFAT/SMB 挂载点，
                    // 此时宁可跳过并记录日志，也不写入必然失效的记录。
                    let Some(path_str) = path.to_str().map(str::to_string) else {
                        warn!("Skipping file with non-UTF-8 path: {:?}", path.file_name());
                        continue;
                    };

                    // mtime + size 用于增量扫描判断（毫秒精度，避免同秒内修改被漏判）。
                    // 复用上面那次 stat 的结果，不再重复调用 metadata()。
                    let mtime = metadata
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as i64)
                        .unwrap_or(0);
                    let size = Some(metadata.len() as i64);

                    // 增量扫描：mtime 与 size 均未变才跳过。
                    // 仅比 mtime 会漏判「内容变但 mtime 不变」的情况——cp -p / rsync -t /
                    // 恢复备份都会保留原 mtime，导致 DB 元数据永久陈旧。
                    // size 为 None（历史记录尚未回填）时保守重扫一次。
                    if let Some(&(existing_mtime, existing_size)) = existing_mtimes.get(&path_str) {
                        if existing_mtime == mtime
                            && existing_size.is_some()
                            && existing_size == size
                        {
                            skipped += 1;
                            continue;
                        }
                    }

                    supported_files.push((path.to_path_buf(), mtime, size));
                } else if is_encrypted || Self::is_unsupported_format(&ext_lower) {
                    // 复用阶段 1 那次 stat：原实现在 process_unsupported_file 里
                    // 又 stat 一遍（加密/不支持文件每个都多一次系统调用）
                    let file_mtime = metadata
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as i64);
                    let file_size = metadata.len() as i64;

                    // 加密 / 不支持格式同样按 mtime + size 增量跳过：此前每次扫描都会
                    // 重新生成并 upsert 全部占位条目（NCM 还会重新解析封面），既浪费时间，
                    // 又会让刷新反馈把未变化的加密文件误计为「更新」。
                    if let Some(path_str) = path.to_str() {
                        if let Some(&(existing_mtime, existing_size)) =
                            existing_mtimes.get(path_str)
                        {
                            if existing_mtime == file_mtime.unwrap_or(0)
                                && existing_size.is_some()
                                && existing_size == Some(file_size)
                            {
                                skipped += 1;
                                continue;
                            }
                        }
                    }
                    encrypted_files.push((path.to_path_buf(), ext_lower, file_mtime, file_size));
                }
            }
        }

        info!(
            "WalkDir completed. Scanned: {}, Supported (changed): {}, Encrypted: {}, Skipped (unchanged): {}",
            scanned,
            supported_files.len(),
            encrypted_files.len(),
            skipped
        );

        // 阶段 1 完成：emit 汇总
        let _ = app_handle.emit(
            "scan_progress",
            serde_json::json!({
                "phase": "walking_done",
                "scanned": scanned,
                "supported": supported_files.len(),
                "encrypted": encrypted_files.len(),
                "skipped": skipped,
            }),
        );

        if is_cancelled() {
            anyhow::bail!("Scan cancelled");
        }

        // 阶段 2：rayon 并行提取元数据（CPU 密集，多核并行加速）
        // 用 AtomicUsize 计数，定期 emit 进度（AppHandle 是 Send + Sync，可安全传入 rayon 闭包）
        // 线程数限制在 min(核数, 6)：机械硬盘 / 网络盘上全核并发随机读标签与封面会拖慢
        // 播放线程和界面响应；6 路已足够压满普通 SSD 的元数据解析吞吐。
        let total = supported_files.len();
        let processed = AtomicUsize::new(0);
        let collect_results = || -> Vec<(Song, Option<String>)> {
            supported_files
                .par_iter()
                .map(|(path, mtime, size)| {
                    let r = Self::process_normal_file(path, *mtime, *size);
                    let done = processed.fetch_add(1, Ordering::Relaxed) + 1;
                    if done.is_multiple_of(METADATA_EMIT_INTERVAL) || done == total {
                        let _ = app_handle.emit(
                            "scan_progress",
                            serde_json::json!({
                                "phase": "metadata",
                                "processed": done,
                                "total": total,
                            }),
                        );
                    }
                    r
                })
                .collect()
        };
        let scan_threads = std::thread::available_parallelism()
            .map(|n| n.get().min(6))
            .unwrap_or(4);
        let results = match rayon::ThreadPoolBuilder::new()
            .num_threads(scan_threads)
            .build()
        {
            Ok(pool) => pool.install(collect_results),
            Err(err) => {
                tracing::warn!(
                    "Failed to build bounded scan pool ({}), falling back to global rayon pool",
                    err
                );
                collect_results()
            }
        };

        if is_cancelled() {
            anyhow::bail!("Scan cancelled");
        }

        let mut normal_songs = Vec::with_capacity(results.len());
        let mut metadata_errors = Vec::with_capacity(20);

        for (song, warn_msg) in results {
            // 元数据提取失败不再丢弃整首，只把原因汇总起来供 UI 提示
            if let Some(msg) = warn_msg {
                metadata_errors.push(msg);
            }
            normal_songs.push(song);
        }

        // 阶段 3：处理加密/不支持文件（轻量级，串行即可）；
        // mtime/size 由阶段 1 的 stat 直接带下来，不再重复系统调用
        let encrypted_songs: Vec<Song> = encrypted_files
            .into_iter()
            .filter_map(|(path, ext, file_mtime, file_size)| {
                Self::process_unsupported_file(&path, &ext, file_mtime, Some(file_size))
            })
            .collect();

        info!(
            "Folder scan completed. Scanned: {}, Normal: {}, Encrypted: {}, MetadataErrors: {}, Skipped: {}",
            scanned,
            normal_songs.len(),
            encrypted_songs.len(),
            metadata_errors.len(),
            skipped
        );

        Ok(ScanResult {
            normal_songs,
            encrypted_songs,
            metadata_errors,
            skipped,
        })
    }

    /// 处理单个正常音频文件，返回 `(Song, 可选的元数据错误信息)`。
    ///
    /// **元数据提取失败时不再丢弃整首**：改用文件名兜底（标题 = 文件名、
    /// 歌手/专辑 = Unknown、时长尝试用 symphonia 估算），并把失败原因一并返回
    /// 供上层汇总提示。此前直接 `return Err` 会让「标签损坏但音频流可解」的文件
    /// **永远不入库** —— 用户在列表里根本看不到它，也就无从发现播放器其实能播它。
    fn process_normal_file(
        path: &Path,
        file_mtime: i64,
        file_size: Option<i64>,
    ) -> (Song, Option<String>) {
        let path_str = path.to_string_lossy().to_string();

        let (metadata, extract_error) = match MetadataExtractor::extract_blocking(&path_str) {
            Ok(m) => (Some(m), None),
            Err(e) => {
                let err_msg = format!(
                    "Failed to extract metadata from {:?}: {}",
                    path.file_name(),
                    e
                );
                warn!("{}", err_msg);
                (None, Some(err_msg))
            }
        };

        // 时长：优先用标签里的时长，缺失或为 0 时用 symphonia 估算
        let duration = match metadata.as_ref().map(|m| m.duration) {
            Some(d) if d > 0.0 => d,
            _ => Self::get_duration_from_symphonia(&path_str).unwrap_or(0.0),
        };

        let filename = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Unknown")
            .to_string();

        // 封面落盘：DB 只存 `file:{文件名}` 短 token，避免 base64 让 SQLite 膨胀。
        // 落盘失败时回退到旧格式（宁可这条记录大一点，也不要丢封面）。
        let cover = metadata
            .as_ref()
            .and_then(|m| m.cover.as_deref())
            .map(|cover_base64| {
                match crate::cover_store::save_cover_from_base64(&path_str, cover_base64) {
                    Ok(token) => token,
                    Err(e) => {
                        debug!("Failed to persist cover for {:?}: {}", path.file_name(), e);
                        cover_base64.to_string()
                    }
                }
            });

        let song = Song {
            id: Uuid::new_v4().to_string(),
            title: metadata
                .as_ref()
                .and_then(|m| m.title.clone())
                .unwrap_or_else(|| filename.clone()),
            artist: metadata
                .as_ref()
                .and_then(|m| m.artist.clone())
                .unwrap_or_else(|| "Unknown Artist".to_string()),
            album: metadata
                .as_ref()
                .and_then(|m| m.album.clone())
                .unwrap_or_else(|| "Unknown Album".to_string()),
            album_artist: metadata
                .as_ref()
                .and_then(|m| m.album_artist.clone())
                .filter(|s| !s.trim().is_empty()),
            duration,
            path: path_str,
            cover,
            created_at: Utc::now(),
            file_mtime: Some(file_mtime),
            file_size,
            track_number: metadata
                .as_ref()
                .and_then(|m| m.track_number)
                .map(i64::from)
                .or_else(|| parse_track_number_from_filename(&filename)),
            // 元数据提取失败时（标签损坏、文件正在写入、瞬时 IO 错误）落库的
            // 是「文件名 / Unknown Artist」这类兜底占位值：必须标记为占位记录，
            // 否则一次瞬时失败会用占位值永久覆盖库里已有的正确标签
            // （与其他字段一样只应刷新封面与 mtime/size，解析恢复后自愈）。
            is_placeholder: metadata.is_none(),
        };

        (song, extract_error)
    }

    fn get_duration_from_symphonia(path: &str) -> Option<f64> {
        use std::fs::File;
        use std::path::PathBuf;
        use symphonia::core::codecs::CODEC_TYPE_NULL;
        use symphonia::core::formats::FormatOptions;
        use symphonia::core::io::MediaSourceStream;
        use symphonia::core::meta::MetadataOptions;
        use symphonia::core::probe::Hint;

        let path = PathBuf::from(path);
        let file = match File::open(&path) {
            Ok(f) => f,
            Err(e) => {
                debug!(
                    "Failed to open file for duration detection: {:?}: {}",
                    path, e
                );
                return None;
            }
        };
        let mss = MediaSourceStream::new(Box::new(file), Default::default());

        let mut hint = Hint::new();
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }

        let format_opts = FormatOptions::default();
        let metadata_opts = MetadataOptions::default();

        let probed = match symphonia::default::get_probe().format(
            &hint,
            mss,
            &format_opts,
            &metadata_opts,
        ) {
            Ok(p) => p,
            Err(e) => {
                debug!("Failed to probe audio format: {:?}: {}", path, e);
                return None;
            }
        };
        let format_reader = probed.format;

        let track = format_reader
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)?;

        let codec_params = &track.codec_params;

        codec_params.time_base.and_then(|tb| {
            codec_params.n_frames.map(|frames| {
                // tb.denom == 0 会导致除零产生 infinity
                if tb.denom == 0 {
                    return 0.0;
                }
                let secs = frames as f64 * tb.numer as f64 / tb.denom as f64;
                if secs.is_finite() && secs >= 0.0 {
                    secs
                } else {
                    0.0
                }
            })
        })
    }

    fn is_unsupported_format(ext: &str) -> bool {
        UNSUPPORTED_AUDIO_EXTENSIONS.contains(&ext)
            || ENCRYPTED_AUDIO_EXTENSIONS.contains(&ext)
            || matches!(ext, "kgm" | "mgg" | "vpr" | "kwm")
    }

    fn process_unsupported_file(
        path: &Path,
        ext: &str,
        file_mtime: Option<i64>,
        file_size: Option<i64>,
    ) -> Option<Song> {
        // 非 UTF-8 路径无法在 DB(TEXT)/IPC(UTF-8) 中正确往返，跳过而非写入 U+FFFD 占位路径
        let path_str = path.to_str()?.to_string();

        let filename = path
            .file_stem()
            .and_then(|n| n.to_str())
            .unwrap_or("Unknown")
            .to_string();

        // NCM 头部自带完整元数据与封面：优先解析，避免曲库显示
        // 「文件名 [网易云加密格式] / 无法播放 / 不支持的格式」这类占位信息。
        if ext.eq_ignore_ascii_case("ncm") {
            match Self::process_ncm_file(path, &path_str, &filename, file_mtime, file_size) {
                Some(song) => return Some(song),
                None => debug!("Failed to parse NCM metadata: {:?}", path.file_name()),
            }
        }

        let format_note = match ext {
            "ncm" => "网易云加密格式",
            "qmc" | "qmc0" | "qmc3" => "QQ音乐加密格式",
            "ape" => "APE格式",
            "wv" | "wvc" => "WavPack格式",
            "wma" => "WMA格式",
            "tta" => "TTA格式",
            "kgm" => "酷狗加密格式",
            "mflac" => "QQ音乐无损加密",
            "mgg" => "QQ音乐加密",
            "vpr" => "酷狗加密",
            "kwm" => "酷我加密",
            _ => "不支持",
        };

        let song = Song {
            id: Uuid::new_v4().to_string(),
            title: format!("{} [{}]", filename, format_note),
            artist: "无法播放".to_string(),
            album: "不支持的格式".to_string(),
            album_artist: None,
            duration: 0.0,
            path: path_str,
            cover: None,
            created_at: Utc::now(),
            file_mtime,
            file_size,
            track_number: None,
            // 占位元数据：NCM 解析失败时不得覆盖库里已有的正确值
            is_placeholder: true,
        };

        Some(song)
    }

    /// 解析 NCM 头部元数据与封面；失败时返回 None，由调用方回退到文件名占位信息。
    fn process_ncm_file(
        path: &Path,
        path_str: &str,
        filename: &str,
        file_mtime: Option<i64>,
        file_size: Option<i64>,
    ) -> Option<Song> {
        let (_, headers) = ncm2mp3_core::NcmDecoder::open(path).ok()?;
        let metadata = headers.metadata;

        let title = metadata.title.trim();
        let title = if title.is_empty() {
            filename.to_string()
        } else {
            title.to_string()
        };
        let artist = if metadata.artists.is_empty() {
            "Unknown Artist".to_string()
        } else {
            metadata.artists.join(" / ")
        };
        let album = {
            let album = metadata.album.trim();
            if album.is_empty() {
                "Unknown Album".to_string()
            } else {
                album.to_string()
            }
        };
        let duration = metadata
            .duration
            .map(|millis| millis as f64 / 1000.0)
            .unwrap_or(0.0);

        let cover = headers.cover.as_ref().and_then(|cover| {
            if cover.data.is_empty() {
                return None;
            }
            if cover.data.len() > MAX_NCM_COVER_BYTES {
                debug!(
                    "Skipping NCM cover for {:?}: {} bytes exceeds limit",
                    path.file_name(),
                    cover.data.len()
                );
                return None;
            }
            match crate::cover_store::save_cover_for_song(path_str, &cover.data) {
                Ok(token) => Some(token),
                Err(e) => {
                    debug!(
                        "Failed to persist NCM cover for {:?}: {}",
                        path.file_name(),
                        e
                    );
                    None
                }
            }
        });

        Some(Song {
            id: Uuid::new_v4().to_string(),
            title,
            artist,
            album,
            album_artist: None,
            duration,
            path: path_str.to_string(),
            cover,
            created_at: Utc::now(),
            file_mtime,
            file_size,
            track_number: None,
            is_placeholder: false,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn process_normal_file_marks_extraction_failure_as_placeholder() {
        // 回归：普通音频文件元数据提取失败时误标 is_placeholder=false，
        // 会让「文件名 / Unknown Artist / 时长 0」覆盖库里已有的正确标签。
        let tmp = tempfile::TempDir::new().unwrap();
        let path = tmp.path().join("broken.mp3");
        std::fs::write(&path, b"not really an audio file").unwrap();

        let (song, extract_error) = FolderScanner::process_normal_file(&path, 123, Some(23));
        assert!(extract_error.is_some(), "非法音频应报告提取失败");
        assert!(
            song.is_placeholder,
            "提取失败必须是占位记录，才不会被非占位 upsert 覆盖正确元数据"
        );
        assert_eq!(song.title, "broken", "占位记录用文件名兜底");
    }

    #[test]
    fn scan_summary_serializes_all_counts() {
        // 前后端契约：这些字段名必须与 ScanSummary.ts 一致
        let summary = ScanSummary {
            normal: 3,
            encrypted: 1,
            skipped: 2,
            metadata_errors: 1,
            saved: 3,
            save_failed: 1,
            covers: 2,
            lyrics: 1,
        };
        let value = serde_json::to_value(summary).expect("ScanSummary 应可序列化");

        assert_eq!(value["normal"], 3);
        assert_eq!(value["encrypted"], 1);
        assert_eq!(value["skipped"], 2);
        assert_eq!(value["metadata_errors"], 1);
        assert_eq!(value["saved"], 3);
        assert_eq!(value["save_failed"], 1);
        assert_eq!(value["covers"], 2);
        assert_eq!(value["lyrics"], 1);
    }

    /// 真实 NCM fixture 由环境变量提供；无 fixture 时跳过（CI 不依赖本地文件）。
    #[test]
    fn ncm_metadata_parsed_when_fixture_provided() {
        let Some(fixture) = std::env::var_os("JLOCAL_NCM_TEST_FILE") else {
            return;
        };
        let path = PathBuf::from(fixture);
        let metadata = std::fs::metadata(&path).expect("fixture metadata");
        let mtime = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as i64);

        let song = FolderScanner::process_unsupported_file(
            &path,
            "ncm",
            mtime,
            Some(metadata.len() as i64),
        )
        .expect("NCM should be parsed");

        assert!(
            !song.title.contains("网易云加密格式"),
            "title: {}",
            song.title
        );
        assert_ne!(song.artist, "无法播放");
        assert!(!song.album.is_empty());
        assert!(song.duration > 0.0, "duration: {}", song.duration);
        println!(
            "NCM metadata: title={:?}, artist={:?}, album={:?}, duration={}, cover={}",
            song.title,
            song.artist,
            song.album,
            song.duration,
            song.cover.is_some()
        );
    }
}
