//! 按路径子集强制刷新歌曲元数据（界面内「刷新」）：不遍历文件夹、不做 mtime 增量
//! 跳过，也不清理库中记录；只对给定路径重新提取标签/封面并重新统计歌词。

#![cfg_attr(feature = "aura-beta", allow(dead_code))]

use crate::constants::{
    is_encrypted_extension, is_library_audio_extension, is_unsupported_audio_extension,
};
use crate::database::{Database, Song};
use crate::scanner::folder::FolderScanner;
use crate::scanner::types::RefreshSummary;
use rayon::prelude::*;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{Instant, UNIX_EPOCH};
use tracing::{debug, error, warn};

/// 按路径子集强制刷新歌曲元数据（界面内「刷新」）。
///
/// 强制重新读取音频标签 / 内嵌封面（不按 mtime 跳过），写回 `songs` 表，
/// 并重新统计封面与歌词数量。文件不存在或元数据解析失败时不会删除库中记录，
/// 由既有 `upsert_songs` 的占位记录保护逻辑保留旧标签。
pub async fn refresh_song_metadata(
    db: &Database,
    paths: &[String],
) -> anyhow::Result<RefreshSummary> {
    let _guard = crate::scanner::SCAN_LOCK.lock().await;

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
            external_covers_changed: false,
            artist_avatars_changed: false,
        });
    }

    let music_root = db
        .get_setting("music_folder")
        .await
        .ok()
        .flatten()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| music_folder.clone());

    // 与 scan_and_persist 对齐：旧版本/标准版留下的「不支持」占位若当前构建
    // 已支持该扩展名（Pro 的 wma/ape/tak/mpc/wv/tta），单曲刷新也要解除占位并解除历史隐藏。
    let unsupported_placeholder_paths: HashSet<String> = db
        .get_unsupported_placeholder_paths()
        .await
        .unwrap_or_default()
        .into_iter()
        .collect();
    let legacy_supported_placeholders: HashSet<String> = unsupported_placeholder_paths
        .iter()
        .filter(|path| {
            Path::new(path)
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(is_library_audio_extension)
        })
        .cloned()
        .collect();

    let legacy_placeholders_for_scan = legacy_supported_placeholders.clone();
    let pool_paths = valid_paths.clone();
    let (songs, metadata_errors, missing, aborted) = tokio::task::spawn_blocking(move || {
        let missing = AtomicUsize::new(0);
        let processed = AtomicUsize::new(0);
        let aborted_by_timeout = AtomicBool::new(false);
        let started = Instant::now();
        let timeout = crate::scanner::folder::default_scan_timeout();
        let total = pool_paths.len();
        let collect = || -> Vec<(Song, Option<String>)> {
            pool_paths
                .par_iter()
                .filter_map(|path_str| {
                    if crate::scanner::is_cancelled() {
                        return None;
                    }
                    if started.elapsed() > timeout {
                        aborted_by_timeout.store(true, Ordering::Relaxed);
                        return None;
                    }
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
                    let is_supported = is_library_audio_extension(&ext);
                    let result = if is_supported {
                        Some(FolderScanner::process_normal_file(
                            path, file_mtime, file_size,
                        ))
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
        // 新识别为受支持格式的历史占位即使后续读取标签仍失败，也允许覆盖旧占位字段。
        if !legacy_placeholders_for_scan.is_empty() {
            for song in &mut songs {
                if song.is_placeholder && legacy_placeholders_for_scan.contains(&song.path) {
                    song.is_placeholder = false;
                }
            }
        }
        let aborted = aborted_by_timeout.load(Ordering::Relaxed)
            || crate::scanner::is_cancelled()
            || started.elapsed() > timeout;
        (
            songs,
            metadata_errors,
            missing.load(Ordering::Relaxed),
            aborted,
        )
    })
    .await?;

    if aborted {
        if crate::scanner::is_cancelled() {
            anyhow::bail!("Scan cancelled");
        }
        anyhow::bail!(
            "Scan timed out after {}ms (slow I/O or offline volume)",
            crate::scanner::folder::default_scan_timeout().as_millis()
        );
    }

    let covers = songs.iter().filter(|song| song.cover.is_some()).count();
    let lyric_paths: Vec<PathBuf> = songs
        .iter()
        .filter(|song| {
            Path::new(&song.path)
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| {
                    let ext = e.to_lowercase();
                    is_library_audio_extension(&ext)
                })
                .unwrap_or(false)
        })
        .map(|song| PathBuf::from(&song.path))
        .collect();
    // 刷新前记录库内全部封面 token，刷新成功后对比出被替换的旧 token 并立即回收，
    // 避免封面内容变化（内容寻址生成新文件名）后旧文件一直残留到下次全量扫描。
    let old_cover_tokens = db.get_all_cover_tokens().await.unwrap_or_default();

    // 反向：已有正常歌曲的扩展名当前被关闭/不受支持时，显式覆盖为占位并自动隐藏。
    let downgraded_paths: HashSet<String> = songs
        .iter()
        .filter(|song| {
            !unsupported_placeholder_paths.contains(&song.path)
                && Path::new(&song.path)
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(is_unsupported_audio_extension)
        })
        .map(|song| song.path.clone())
        .collect();

    let mut saved = 0usize;
    let mut save_failed = 0usize;
    let mut upsert_ok = false;
    if !songs.is_empty() {
        let (downgraded_songs, regular_songs): (Vec<&Song>, Vec<&Song>) = songs
            .iter()
            .partition(|song| downgraded_paths.contains(&song.path));
        if !downgraded_songs.is_empty() {
            let songs_to_save: Vec<Song> = downgraded_songs
                .iter()
                .map(|song| (**song).clone())
                .collect();
            let downgraded_to_hide: Vec<String> = downgraded_songs
                .iter()
                .map(|song| song.path.clone())
                .collect();
            match db
                .upsert_songs_as_unsupported_placeholders(&songs_to_save)
                .await
            {
                Ok((success, errors)) => {
                    saved += success;
                    save_failed += errors;
                    if success > 0 && !downgraded_to_hide.is_empty() {
                        // 与全量扫描一致：格式确定性关闭时清除旧的「取消隐藏」标记再隐藏。
                        if let Err(e) = db.hide_songs_batch(downgraded_to_hide, false).await {
                            error!("Failed to auto-hide downgraded unsupported songs: {}", e);
                        }
                    }
                }
                Err(e) => {
                    save_failed += songs_to_save.len();
                    error!("Failed to save downgraded unsupported songs: {}", e);
                }
            }
        }
        if !regular_songs.is_empty() {
            let songs_to_save: Vec<Song> =
                regular_songs.iter().map(|song| (**song).clone()).collect();
            match db.upsert_songs(&songs_to_save).await {
                Ok((success, errors)) => {
                    saved += success;
                    save_failed += errors;
                    upsert_ok = true;
                }
                Err(e) => {
                    save_failed += songs_to_save.len();
                    error!("Failed to save refreshed songs: {}", e);
                }
            }
        }
    }
    if upsert_ok && !legacy_supported_placeholders.is_empty() {
        let promoted_paths: Vec<String> = songs
            .iter()
            .filter(|song| legacy_supported_placeholders.contains(&song.path))
            .map(|song| song.path.clone())
            .collect();
        if !promoted_paths.is_empty() {
            if let Err(e) = db.unhide_songs_batch(promoted_paths).await {
                warn!(
                    "Failed to unhide refreshed legacy placeholder paths now supported: {}",
                    e
                );
            }
        }
    }

    // 落库后同步主音乐文件夹的持久化资料目录（歌词 / 专辑封面 / 歌手头像）：
    // 外部工具（JfixMusic / 手动修改）的新文件会被导入，专辑封面使用资料目录权威版本。
    crate::library_data::set_active_primary_root(&music_root);
    let library_sync = crate::library_data::sync_library_data(db, &music_root).await;
    let requested_paths: HashSet<&str> = unique_paths.iter().map(String::as_str).collect();
    let external_covers_changed = library_sync
        .changed_cover_paths
        .iter()
        .any(|path| !requested_paths.contains(path.as_str()));
    let artist_avatars_changed = library_sync.artist_avatars_changed;

    let lyrics = if lyric_paths.is_empty() {
        0
    } else {
        let root = music_root.clone();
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

    if saved > 0 {
        match db.get_all_cover_tokens().await {
            Ok(current_cover_tokens) => {
                let old = old_cover_tokens.clone();
                if let Err(e) = tokio::task::spawn_blocking(move || {
                    crate::cover_store::cleanup_replaced_covers(&old, &current_cover_tokens);
                    // 刷新入库后引用快照已更新，此时再做预算淘汰，避免误删本轮新封面。
                    crate::cover_store::enforce_cover_cache_budget();
                })
                .await
                {
                    warn!("Replaced cover cleanup task failed: {}", e);
                }
            }
            Err(e) => warn!("Skipping replaced cover cleanup: {}", e),
        }
    }

    let failed = missing + metadata_errors + save_failed;
    Ok(RefreshSummary {
        requested,
        refreshed: saved,
        failed,
        covers,
        lyrics,
        external_covers_changed,
        artist_avatars_changed,
    })
}
