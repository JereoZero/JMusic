use std::path::{Path, PathBuf};
use std::process::Command;

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::Accessor;
use serde::Serialize;
use tauri::{AppHandle, State};
use ts_rs::TS;

use super::common::{validate_path_in_music_folder, ApiResponse};
use crate::constants::is_playable_extension;
use crate::database::Database;
use crate::scanner::{scan_and_persist, CleanupScope, ScanSummary};

/// 单首歌曲的文件与音频属性（右键「歌曲属性」使用）。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct SongFileInfo {
    pub path: String,
    pub file_name: String,
    pub extension: String,
    #[ts(type = "number")]
    pub file_size: u64,
    pub duration: f64,
    pub bitrate_kbps: Option<u32>,
    pub sample_rate_hz: Option<u32>,
    pub channels: Option<u32>,
    pub bit_depth: Option<u32>,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub track_number: Option<u32>,
    #[ts(type = "number | null")]
    pub modified_at_ms: Option<i64>,
}

/// 拖入文件 / 文件夹后的导入结果。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct DropImportResult {
    /// 因为歌曲不在主目录（或既有副文件夹）下而自动新增的副文件夹目标路径
    pub added_secondary_folders: Vec<String>,
    /// 非音频文件 / 不存在的路径等被忽略的项
    pub ignored_paths: Vec<String>,
    pub summary: ScanSummary,
}

fn build_song_file_info(path: &Path) -> Result<SongFileInfo, String> {
    let fs_meta = std::fs::metadata(path).map_err(|e| format!("无法读取文件信息: {e}"))?;
    let file_name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let extension = path
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    let mut info = SongFileInfo {
        path: path.to_string_lossy().to_string(),
        file_name,
        extension,
        file_size: fs_meta.len(),
        duration: 0.0,
        bitrate_kbps: None,
        sample_rate_hz: None,
        channels: None,
        bit_depth: None,
        title: None,
        artist: None,
        album: None,
        track_number: None,
        modified_at_ms: fs_meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64),
    };

    // 音频属性与标签是锦上添花：加密格式 / 损坏文件读取失败时仍返回基本文件信息
    if let Ok(tagged_file) = Probe::open(path).and_then(|probe| probe.read()) {
        let properties = tagged_file.properties();
        info.duration = properties.duration().as_secs_f64();
        info.bitrate_kbps = properties.audio_bitrate();
        info.sample_rate_hz = properties.sample_rate();
        info.channels = properties.channels().map(u32::from);
        info.bit_depth = properties.bit_depth().map(u32::from);

        if let Some(tag) = tagged_file.primary_tag() {
            info.title = tag.title().map(|s| s.to_string());
            info.artist = tag.artist().map(|s| s.to_string());
            info.album = tag.album().map(|s| s.to_string());
            info.track_number = tag.track();
        }
    }

    Ok(info)
}

#[tauri::command]
pub async fn get_song_file_info(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<SongFileInfo>, String> {
    if let Err(err) = validate_path_in_music_folder(&db, &path).await {
        return Ok(ApiResponse::err(err));
    }
    let path_buf = PathBuf::from(&path);
    match tokio::task::spawn_blocking(move || build_song_file_info(&path_buf)).await {
        Ok(Ok(info)) => Ok(ApiResponse::ok(info)),
        Ok(Err(err)) => Ok(ApiResponse::err(err)),
        Err(err) => Ok(ApiResponse::err(err)),
    }
}

fn spawn_reveal(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn()
            .map_err(|e| format!("无法在访达中显示: {e}"))?;
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new("explorer.exe");
        cmd.raw_arg(format!("/select,\"{}\"", path.to_string_lossy()));
        cmd.spawn()
            .map_err(|e| format!("无法在资源管理器中显示: {e}"))?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let target = path.parent().unwrap_or(path);
        Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("无法打开所在文件夹: {e}"))?;
        return Ok(());
    }
}

/// 在系统文件管理器中选中并显示歌曲文件。
#[tauri::command]
pub async fn reveal_song_in_folder(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<()>, String> {
    if let Err(err) = validate_path_in_music_folder(&db, &path).await {
        return Ok(ApiResponse::err(err));
    }
    let path_buf = PathBuf::from(&path);
    if !path_buf.exists() {
        return Ok(ApiResponse::err("文件不存在或已被移动"));
    }
    match spawn_reveal(&path_buf) {
        Ok(()) => Ok(ApiResponse::ok(())),
        Err(err) => Ok(ApiResponse::err(err)),
    }
}

fn canonical_or_original(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

fn is_within(path: &Path, base: &Path) -> bool {
    path == base || path.starts_with(base)
}

/// 把拖入窗口的歌曲 / 文件夹纳入曲库：
/// - 文件位于主目录或已有副文件夹内：只触发扫描；
/// - 文件位于主目录外：自动把歌曲所在目录添加为主目录的副文件夹；
/// - 拖入的文件夹位于主目录外：自动把该文件夹添加为副文件夹；
/// - 多个拖入项落在同一目录或父子目录时自动去重。
#[tauri::command]
pub async fn import_dropped_paths(
    app: AppHandle,
    db: State<'_, Database>,
    paths: Vec<String>,
) -> Result<ApiResponse<DropImportResult>, String> {
    if paths.is_empty() {
        return Ok(ApiResponse::err("没有可导入的路径"));
    }

    let primary_folder = crate::paths::resolve_music_folder(&app, &db)
        .await
        .map_err(|e| e.to_string())?;
    let primary_path = PathBuf::from(&primary_folder);
    if let Err(err) = std::fs::create_dir_all(&primary_path) {
        return Ok(ApiResponse::err(format!("无法创建音乐主目录: {err}")));
    }

    let input_paths = paths.clone();
    let primary_for_blocking = primary_path.clone();
    let blocking_result = tokio::task::spawn_blocking(
        move || -> Result<(Vec<String>, Vec<String>, bool), String> {
            let primary_canon = canonical_or_original(&primary_for_blocking);
            let existing_targets: Vec<PathBuf> =
                super::misc::collect_secondary_folders(&primary_for_blocking)
                    .into_iter()
                    .filter_map(|(_, target)| Path::new(&target).canonicalize().ok())
                    .collect();

            let mut ignored: Vec<String> = Vec::new();
            let mut candidate_dirs: Vec<PathBuf> = Vec::new();
            let mut accepted = false;

            for raw in input_paths {
                let raw_path = PathBuf::from(&raw);
                if !raw_path.exists() {
                    ignored.push(raw);
                    continue;
                }
                let canonical = canonical_or_original(&raw_path);
                if canonical.is_dir() {
                    accepted = true;
                    let inside_library = is_within(&canonical, &primary_canon)
                        || existing_targets
                            .iter()
                            .any(|target| is_within(&canonical, target));
                    if !inside_library {
                        candidate_dirs.push(canonical);
                    }
                } else if canonical.is_file() {
                    let ext = canonical
                        .extension()
                        .map(|s| s.to_string_lossy().to_lowercase())
                        .unwrap_or_default();
                    if ext.is_empty() || !is_playable_extension(&ext) {
                        ignored.push(raw);
                        continue;
                    }
                    accepted = true;
                    let inside_library = is_within(&canonical, &primary_canon)
                        || existing_targets
                            .iter()
                            .any(|target| is_within(&canonical, target));
                    if !inside_library {
                        if let Some(parent) = canonical.parent() {
                            candidate_dirs.push(parent.to_path_buf());
                        }
                    }
                } else {
                    ignored.push(raw);
                }
            }

            // 去重 + 只保留最外层目录（拖入同一文件夹里的多首歌只建一个副文件夹）
            candidate_dirs.sort_by_key(|dir| dir.components().count());
            let mut unique_dirs: Vec<PathBuf> = Vec::new();
            for dir in candidate_dirs {
                if unique_dirs.iter().any(|existing| existing == &dir) {
                    continue;
                }
                if unique_dirs.iter().any(|existing| is_within(&dir, existing)) {
                    continue;
                }
                unique_dirs.push(dir);
            }

            let mut added_secondary: Vec<String> = Vec::new();
            for dir in unique_dirs {
                match super::misc::create_secondary_folder_link(&primary_for_blocking, &dir) {
                    Ok(_link) => added_secondary.push(dir.to_string_lossy().to_string()),
                    Err(err) => return Err(err),
                }
            }
            if !added_secondary.is_empty() {
                crate::path_validator::invalidate_secondary_targets_cache();
            }

            Ok((added_secondary, ignored, accepted))
        },
    )
    .await
    .map_err(|e| e.to_string())?;

    let (added_secondary_folders, ignored_paths, accepted) = match blocking_result {
        Ok(result) => result,
        Err(err) => return Ok(ApiResponse::err(err)),
    };

    let summary = if accepted {
        match scan_and_persist(
            &db,
            &primary_folder.to_string_lossy(),
            CleanupScope::Global,
            &app,
        )
        .await
        {
            Ok(summary) => summary,
            Err(err) => return Ok(ApiResponse::err(format!("扫描导入的歌曲失败: {err}"))),
        }
    } else {
        ScanSummary {
            normal: 0,
            encrypted: 0,
            skipped: 0,
            metadata_errors: 0,
            saved: 0,
            save_failed: 0,
            covers: 0,
            lyrics: 0,
        }
    };

    Ok(ApiResponse::ok(DropImportResult {
        added_secondary_folders,
        ignored_paths,
        summary,
    }))
}
