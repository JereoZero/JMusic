//! 转换输出目录（`Unlocked`）的孤儿/失效身份目录回收（GC）。

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use walkdir::WalkDir;

use crate::constants::{
    is_encrypted_extension, NORMAL_AUDIO_EXTENSIONS, UNSUPPORTED_AUDIO_EXTENSIONS,
};
use crate::database::Database;

use super::cache::source_cache_dir_name;
use super::tool::{filter_encrypted_paths, output_folder, output_parent_for};

/// 转换输出 GC 结果统计（仅统计本次清理动作，便于测试与日志观察）。
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct ConversionGcReport {
    pub(super) removed_files: usize,
    pub(super) removed_dirs: usize,
    pub(super) kept_db_files: usize,
}

/// 规范化路径用于 GC 比较；路径尚不存在时尽量解析最近的已存在祖先。
pub(super) fn normalize_for_gc(path: &Path) -> PathBuf {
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
pub(super) fn is_identity_hash_dir_name(name: &str) -> bool {
    name.len() == 16
        && name
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

/// GC 仅处理转换产物（普通音频）与 `.part` 临时文件；其他文件一律保守跳过。
pub(super) fn is_gc_candidate_file(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .is_some_and(|ext| NORMAL_AUDIO_EXTENSIONS.contains(&ext.as_str()) || ext == "part")
}

/// 递归收集音乐文件夹中可能产生转换输出的现存源文件（加密格式 + 不支持格式）。
/// 过滤规则与 `collect_unsupported_files` 一致；仅用于 GC 判定当前仍有效的身份目录。
pub(super) fn collect_conversion_source_files(music_folder: &str) -> Vec<PathBuf> {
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
pub(super) fn collect_live_identity_dirs(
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
pub(super) fn prune_empty_output_parents(dir: &Path, out_dir: &Path) -> usize {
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

pub(super) fn cleanup_orphan_outputs_blocking(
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
pub(super) async fn cleanup_orphan_converted_outputs(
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
