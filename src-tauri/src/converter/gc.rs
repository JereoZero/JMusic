//! 转换输出目录（`Unlocked`）的孤儿/失效身份目录回收（GC）。

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use tracing::warn;
use walkdir::WalkDir;

use crate::constants::{
    is_encrypted_extension, NORMAL_AUDIO_EXTENSIONS, UNSUPPORTED_AUDIO_EXTENSIONS,
};
use crate::database::Database;

use super::cache::{
    batch_cache_profile_key, is_normal_audio_file, is_valid_audio_file_sync, read_cache_manifest,
    source_cache_dir_name, CacheManifest, CACHE_MANIFEST_FILE, MANIFEST_KIND_BATCH_FFMPEG,
    MANIFEST_KIND_BATCH_UM,
};
use super::tool::{
    collect_audio_files_matching, filter_encrypted_paths, output_folder, output_parent_for,
    resolve_tool_from_db,
};
use super::ConvertKind;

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

/// GC 仅处理转换产物（普通音频）与 `.part` 临时文件；manifest 单独识别。
/// 其他文件一律保守跳过。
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
    collect_audio_files_matching(music_folder, |ext| {
        is_encrypted_extension(ext) || UNSUPPORTED_AUDIO_EXTENSIONS.contains(&ext)
    })
}

/// 当前仍有效的身份目录集合，以及缺少 profile 是否会影响安全判定。
pub(super) struct LiveIdentityDirs {
    dirs: HashSet<PathBuf>,
    encrypted_profile_required: bool,
    unsupported_profile_required: bool,
}

/// 计算当前仍然有效的转换输出身份目录：
/// ① DB 中仍存在且磁盘可读的加密源歌曲（按当前 path+size+mtime + um profile）；
/// ② 音乐文件夹中仍存在的加密/不支持格式源文件（分别按 um / ffmpeg profile）。
///
/// 某个 profile 无法计算时不再跳过整轮 GC：仍计算可用 profile 的 live 集合，
/// 仅保守跳过无法判定归属的目录（见 `cleanup_orphan_outputs_blocking`）。
pub(super) fn collect_live_identity_dirs(
    db_paths: &[String],
    music_folder: &str,
    music_path: &Path,
    out_dir: &Path,
    encrypted_profile: Option<&str>,
    unsupported_profile: Option<&str>,
) -> LiveIdentityDirs {
    let db_encrypted: Vec<PathBuf> = filter_encrypted_paths(db_paths.iter().cloned())
        .into_iter()
        .filter(|input| std::fs::metadata(input).is_ok())
        .collect();

    let mut disk_encrypted = Vec::new();
    let mut disk_unsupported = Vec::new();
    for input in collect_conversion_source_files(music_folder) {
        let encrypted = input
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(is_encrypted_extension);
        if encrypted {
            disk_encrypted.push(input);
        } else {
            disk_unsupported.push(input);
        }
    }

    let encrypted_profile_required = !db_encrypted.is_empty() || !disk_encrypted.is_empty();
    let unsupported_profile_required = !disk_unsupported.is_empty();
    if encrypted_profile_required && encrypted_profile.is_none() {
        warn!("Converted output GC: um profile unavailable; legacy/um dirs will be skipped");
    }
    if unsupported_profile_required && unsupported_profile.is_none() {
        warn!(
            "Converted output GC: ffmpeg profile unavailable; legacy/ffmpeg dirs will be skipped"
        );
    }

    let mut live = HashSet::new();
    let mut add_live = |input: &Path, profile: &str| {
        if let Ok(meta) = std::fs::metadata(input) {
            let dir = output_parent_for(music_path, out_dir, input)
                .join(source_cache_dir_name(input, &meta, profile));
            live.insert(normalize_for_gc(&dir));
        }
    };

    if let Some(profile) = encrypted_profile {
        for input in db_encrypted.iter().chain(disk_encrypted.iter()) {
            add_live(input, profile);
        }
    }
    if let Some(profile) = unsupported_profile {
        for input in &disk_unsupported {
            add_live(input, profile);
        }
    }
    LiveIdentityDirs {
        dirs: live,
        encrypted_profile_required,
        unsupported_profile_required,
    }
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

fn manifest_current_profile<'a>(
    kind: &str,
    encrypted_profile: Option<&'a str>,
    unsupported_profile: Option<&'a str>,
) -> Option<&'a str> {
    match kind {
        MANIFEST_KIND_BATCH_UM => encrypted_profile,
        MANIFEST_KIND_BATCH_FFMPEG => unsupported_profile,
        _ => None,
    }
}

fn expected_audio_extension_for_manifest_kind(kind: &str) -> Option<&'static str> {
    match kind {
        MANIFEST_KIND_BATCH_FFMPEG => Some("flac"),
        _ => None,
    }
}

fn collect_audio_stems(files: &[PathBuf]) -> HashSet<String> {
    files
        .iter()
        .filter_map(|path| {
            let name = path.file_name()?.to_str()?;
            if !is_normal_audio_file(name) {
                return None;
            }
            path.file_stem()
                .and_then(|stem| stem.to_str())
                .map(|stem| stem.to_ascii_lowercase())
        })
        .collect()
}

fn current_profile_has_audio(
    current_dir: &Path,
    old_stems: &HashSet<String>,
    expected_extension: Option<&str>,
) -> bool {
    if old_stems.is_empty() || !current_dir.is_dir() {
        return false;
    }
    let Ok(entries) = std::fs::read_dir(current_dir) else {
        return false;
    };
    let mut remaining: HashSet<String> = old_stems.clone();
    for child in entries.flatten() {
        let Ok(file_type) = child.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let name = child.file_name().to_string_lossy().to_string();
        if !is_normal_audio_file(&name) {
            continue;
        }
        let Some(stem) = Path::new(&name)
            .file_stem()
            .and_then(|value| value.to_str())
            .map(|value| value.to_ascii_lowercase())
        else {
            continue;
        };
        if !remaining.contains(&stem) {
            continue;
        }
        if let Some(expected) = expected_extension {
            let extension_matches = Path::new(&name)
                .extension()
                .and_then(|value| value.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case(expected));
            if !extension_matches {
                continue;
            }
        }
        if is_valid_audio_file_sync(&child.path()) {
            remaining.remove(&stem);
            if remaining.is_empty() {
                return true;
            }
        }
    }
    false
}

/// 旧 profile 目录是否已被同一源的当前 profile 有效产物取代：
/// 只有新目录已存在且包含同名音频的有效产物时才返回 true，避免在重转失败时
/// 提前删除旧缓存。
fn manifest_is_superseded(
    manifest: &CacheManifest,
    dir: &Path,
    music_path: &Path,
    out_dir: &Path,
    encrypted_profile: Option<&str>,
    unsupported_profile: Option<&str>,
    content_files: &[PathBuf],
) -> bool {
    let Some(profile) =
        manifest_current_profile(&manifest.kind, encrypted_profile, unsupported_profile)
    else {
        return false;
    };
    let source = Path::new(&manifest.source_path);
    let Ok(meta) = std::fs::metadata(source) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    let expected = normalize_for_gc(
        &output_parent_for(music_path, out_dir, source)
            .join(source_cache_dir_name(source, &meta, profile)),
    );
    if expected == normalize_for_gc(dir) || !expected.is_dir() {
        return false;
    }
    let old_stems = collect_audio_stems(content_files);
    current_profile_has_audio(
        &expected,
        &old_stems,
        expected_audio_extension_for_manifest_kind(&manifest.kind),
    )
}

pub(super) fn cleanup_orphan_outputs_blocking(
    db_paths_raw: &[String],
    music_folder: &str,
    music_path: &Path,
    out_dir: &Path,
    encrypted_profile: Option<&str>,
    unsupported_profile: Option<&str>,
) -> ConversionGcReport {
    let mut report = ConversionGcReport::default();
    if !out_dir.is_dir() {
        return report;
    }
    let live = collect_live_identity_dirs(
        db_paths_raw,
        music_folder,
        music_path,
        out_dir,
        encrypted_profile,
        unsupported_profile,
    );
    let db_paths: HashSet<PathBuf> = db_paths_raw
        .iter()
        .map(|path| normalize_for_gc(Path::new(path)))
        .collect();

    for entry in WalkDir::new(out_dir)
        .min_depth(1)
        .follow_links(false)
        .max_open(32)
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
        if live.dirs.contains(&normalize_for_gc(dir)) {
            continue;
        }

        // 只处理叶子身份目录：包含子目录、符号链接或未知文件的目录整体跳过。
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        let mut content_files: Vec<PathBuf> = Vec::new();
        let mut manifest_path: Option<PathBuf> = None;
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
            if child_name == CACHE_MANIFEST_FILE {
                manifest_path = Some(child.path());
            } else if is_gc_candidate_file(&child_name) {
                content_files.push(child.path());
            } else {
                safe_leaf = false;
                break;
            }
        }
        if !safe_leaf {
            continue;
        }

        let manifest_file_present = manifest_path.is_some();
        let manifest = if manifest_file_present {
            // manifest 损坏/版本不匹配时无法安全归类，整目录保守跳过。
            let Some(manifest) = read_cache_manifest(dir) else {
                continue;
            };
            Some(manifest)
        } else {
            None
        };

        let legacy_profile_missing = manifest.is_none()
            && ((live.encrypted_profile_required && encrypted_profile.is_none())
                || (live.unsupported_profile_required && unsupported_profile.is_none()));
        if legacy_profile_missing {
            continue;
        }

        let superseded = match &manifest {
            Some(manifest) => {
                if manifest_current_profile(&manifest.kind, encrypted_profile, unsupported_profile)
                    .is_none()
                {
                    continue;
                }
                if !matches!(
                    manifest.kind.as_str(),
                    MANIFEST_KIND_BATCH_UM | MANIFEST_KIND_BATCH_FFMPEG
                ) {
                    continue;
                }
                manifest_is_superseded(
                    manifest,
                    dir,
                    music_path,
                    out_dir,
                    encrypted_profile,
                    unsupported_profile,
                    &content_files,
                )
            }
            None => false,
        };

        let mut removed_in_dir = 0usize;
        let mut kept_any = false;
        for file in &content_files {
            if !superseded && db_paths.contains(&normalize_for_gc(file)) {
                report.kept_db_files += 1;
                kept_any = true;
                continue;
            }
            if std::fs::remove_file(file).is_ok() {
                report.removed_files += 1;
                removed_in_dir += 1;
            }
        }

        let all_content_removed = removed_in_dir == content_files.len();
        if !kept_any && all_content_removed {
            if let Some(manifest_path) = manifest_path {
                let _ = std::fs::remove_file(manifest_path);
            }
        }

        let should_remove_dir = !kept_any
            && all_content_removed
            && std::fs::read_dir(dir)
                .ok()
                .is_some_and(|mut entries| entries.next().is_none());
        if should_remove_dir && std::fs::remove_dir(dir).is_ok() {
            report.removed_dirs += 1;
            report.removed_dirs += prune_empty_output_parents(dir, out_dir);
        }
    }
    report
}

/// 转换批次结束后的孤儿输出 GC（仅清理 `{music_folder}/Unlocked` 下失效身份目录）。
///
/// 安全边界：
/// - 只处理 `Unlocked` 内 16 位小写 hex 的叶子目录（`<相对源目录>/<源身份 + profile hash>`）；
/// - 当前仍存在的加密源歌曲（DB）与不支持格式源文件对应的当前 profile 身份目录永远保留；
/// - 某类工具 profile 无法计算时，只跳过无法确定归属的旧目录（无 manifest 的目录），
///   其它 manifest 可归类、且 profile 可用的目录仍可正常回收；
/// - 目录内被 DB 引用的音频默认保留；仅当 manifest 证明同一源已由当前 profile
///   产出有效新文件时，旧 profile 目录才作为被取代缓存清理（并把缺失的 DB 记录清掉）；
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
    let out_dir_string = out_dir.to_string_lossy().to_string();

    let um_tool = resolve_tool_from_db(db, ConvertKind::Encrypted).await?;
    let ffmpeg_tool = resolve_tool_from_db(db, ConvertKind::Unsupported).await?;
    let encrypted_profile = um_tool.as_deref().and_then(|tool| {
        batch_cache_profile_key(ConvertKind::Encrypted, tool)
            .map_err(|e| warn!("Failed to fingerprint um for GC: {}", e))
            .ok()
    });
    let unsupported_profile = ffmpeg_tool.as_deref().and_then(|tool| {
        batch_cache_profile_key(ConvertKind::Unsupported, tool)
            .map_err(|e| warn!("Failed to fingerprint ffmpeg for GC: {}", e))
            .ok()
    });

    let music_folder = music_folder.to_string();
    let report = tokio::task::spawn_blocking(move || {
        cleanup_orphan_outputs_blocking(
            &db_paths,
            &music_folder,
            &music_path,
            &out_dir,
            encrypted_profile.as_deref(),
            unsupported_profile.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("转换输出 GC 任务失败: {}", e))?;

    if report.removed_files > 0 {
        // 被取代的旧 profile 产物即使已入库也会被删除；这里只清理确认已不存在的
        // 歌曲记录（DB 查询 + 磁盘存在性校验均在方法内部完成，仍存在的文件不受影响）。
        let known_present = HashSet::new();
        if let Err(e) = db
            .cleanup_nonexistent_songs_in_folder(&out_dir_string, &known_present)
            .await
        {
            warn!(
                "Failed to clean DB records for removed converted outputs: {}",
                e
            );
        }
    }
    Ok(report)
}
