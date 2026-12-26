//! 曲库工具命令：备份 / 恢复、缺失歌曲检测与重定位、文件夹监听开关。
//!
//! 文件选择 / 保存对话框由后端通过 tauri-plugin-dialog 弹出，前端只展示结果，
//! 避免依赖未安装的 JS dialog 插件。

use super::common::ApiResponse;
use crate::data_protection::{DataBackupRecord, DataProtectionStatus};
use crate::database::Database;
use crate::folder_watch::{self, FolderWatcherState};
use crate::library_backup::{
    parse_backup, BackupSecondaryFolder, MissingSong, RelocateReport, RelocatedSong, RestoreStats,
    SkippedSong,
};
use crate::scanner::{self, CleanupScope};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use walkdir::WalkDir;

fn components_any(path: &str) -> Vec<&str> {
    path.split(['/', '\\'])
        .filter(|part| !part.is_empty() && *part != ".")
        .collect()
}

fn relative_components(path: &str, root: &Path) -> Option<Vec<String>> {
    let root_str = root.to_string_lossy();
    let root_comps = components_any(&root_str);
    let path_comps = components_any(path);
    if root_comps.is_empty() || path_comps.len() <= root_comps.len() {
        return None;
    }
    for (a, b) in root_comps.iter().zip(path_comps.iter()) {
        if !a.eq_ignore_ascii_case(b) {
            return None;
        }
    }
    let rel: Vec<String> = path_comps[root_comps.len()..]
        .iter()
        .map(|s| s.to_string())
        .collect();
    if rel.iter().any(|c| c == "..") {
        return None;
    }
    Some(rel)
}

fn normalize_rel(path: &str) -> String {
    path.replace('\\', "/").to_lowercase()
}

#[derive(Debug, Clone)]
pub(crate) struct WalkedAudioFile {
    /// 相对新根目录的路径（系统分隔符）
    pub rel: PathBuf,
    pub file_name_lower: String,
    pub parent_dir_lower: Option<String>,
}

pub(crate) fn collect_audio_files(root: &Path) -> Vec<WalkedAudioFile> {
    let mut files = Vec::new();
    // walkdir 3 默认不限制打开目录句柄数；限制上限避免极深目录触发 EMFILE。
    for entry in WalkDir::new(root)
        .follow_links(false)
        .max_open(32)
        .into_iter()
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        if !crate::constants::is_playable_extension(ext) {
            continue;
        }
        let Ok(rel) = path.strip_prefix(root) else {
            continue;
        };
        let file_name_lower = path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.to_lowercase())
            .unwrap_or_default();
        let parent_dir_lower = rel
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .map(|s| s.to_lowercase());
        files.push(WalkedAudioFile {
            rel: rel.to_path_buf(),
            file_name_lower,
            parent_dir_lower,
        });
    }
    files
}

/// 纯匹配逻辑：把缺失歌曲按「旧相对路径 → 文件名唯一 → 同名时父目录名相同」匹配到新目录文件。
pub(crate) fn plan_relocations(
    missing: &[MissingSong],
    old_primary: &Path,
    new_prefix: &Path,
    walked: &[WalkedAudioFile],
) -> (Vec<RelocatedSong>, Vec<SkippedSong>) {
    use std::collections::HashMap;

    let by_rel: HashMap<String, &WalkedAudioFile> = walked
        .iter()
        .map(|f| (normalize_rel(&f.rel.to_string_lossy()), f))
        .collect();
    let mut by_name: HashMap<&str, Vec<&WalkedAudioFile>> = HashMap::new();
    for file in walked {
        by_name
            .entry(file.file_name_lower.as_str())
            .or_default()
            .push(file);
    }

    let mut relocated = Vec::new();
    let mut skipped = Vec::new();

    for song in missing {
        let mut chosen: Option<&WalkedAudioFile> = None;

        if let Some(rel_comps) = relative_components(&song.path, old_primary) {
            let rel_norm = normalize_rel(&rel_comps.join("/"));
            if let Some(hit) = by_rel.get(&rel_norm) {
                chosen = Some(*hit);
            }
        }

        if chosen.is_none() {
            if let Some(name) = Path::new(&song.path)
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_lowercase())
            {
                if let Some(candidates) = by_name.get(name.as_str()) {
                    if candidates.len() == 1 {
                        chosen = Some(candidates[0]);
                    } else {
                        let old_parent = relative_components(&song.path, old_primary)
                            .and_then(|c| c.len().checked_sub(2).map(|i| c[i].to_lowercase()));
                        let same_parent: Vec<&&WalkedAudioFile> = candidates
                            .iter()
                            .filter(|f| {
                                old_parent.is_some()
                                    && f.parent_dir_lower.as_deref() == old_parent.as_deref()
                            })
                            .collect();
                        if same_parent.len() == 1 {
                            chosen = Some(*same_parent[0]);
                        } else {
                            skipped.push(SkippedSong {
                                old_path: song.path.clone(),
                                reason: "新目录中存在多个同名文件，无法确定对应关系".to_string(),
                            });
                            continue;
                        }
                    }
                }
            }
        }

        match chosen {
            Some(file) => {
                let new_path = new_prefix.join(&file.rel);
                relocated.push(RelocatedSong {
                    old_path: song.path.clone(),
                    new_path: new_path.to_string_lossy().to_string(),
                });
            }
            None => skipped.push(SkippedSong {
                old_path: song.path.clone(),
                reason: "新目录中未找到匹配的音频文件".to_string(),
            }),
        }
    }

    (relocated, skipped)
}

fn ensure_json_extension(path: PathBuf) -> PathBuf {
    if path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("json"))
        .unwrap_or(false)
    {
        path
    } else {
        let mut name = path
            .file_name()
            .map(|n| n.to_os_string())
            .unwrap_or_default();
        name.push(".json");
        path.with_file_name(name)
    }
}

// ==================== 升级前数据保护（自动备份） ====================

/// 查询升级前自动备份状态与最近备份列表。
#[tauri::command]
pub async fn get_data_protection_status(
    app: AppHandle,
) -> Result<ApiResponse<DataProtectionStatus>, String> {
    let db = app.state::<Database>();
    let status = crate::data_protection::get_status(&db).await?;
    Ok(ApiResponse::ok(status))
}

/// 立即生成一份手动数据库快照（不参与自动备份轮转）。
#[tauri::command]
pub async fn backup_database_now(app: AppHandle) -> Result<ApiResponse<DataBackupRecord>, String> {
    let db = app.state::<Database>();
    let record = crate::data_protection::create_manual_backup(&db).await?;
    tracing::info!("Manual database backup created: {}", record.file_name);
    Ok(ApiResponse::ok(record))
}

/// 在系统文件管理器中打开数据库备份目录。
#[tauri::command]
pub async fn open_data_backup_folder(app: AppHandle) -> Result<ApiResponse<String>, String> {
    let db = app.state::<Database>();
    let dir = crate::data_protection::ensure_backup_dir(&db)?;
    let dir_string = dir.to_string_lossy().to_string();

    #[cfg(target_os = "macos")]
    let child = std::process::Command::new("open").arg(&dir).spawn();
    #[cfg(target_os = "windows")]
    let child = std::process::Command::new("explorer").arg(&dir).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let child = std::process::Command::new("xdg-open").arg(&dir).spawn();

    child.map_err(|e| format!("无法打开备份目录: {e}"))?;
    Ok(ApiResponse::ok(dir_string))
}

/// 弹出保存对话框并导出备份。返回保存路径；用户取消时 `data` 为 null。
#[tauri::command]
pub async fn export_library_backup(app: AppHandle) -> Result<ApiResponse<Option<String>>, String> {
    let db = app.state::<Database>();
    let folder = crate::paths::resolve_music_folder(&app, &db).await?;

    let default_name = format!(
        "jlocal-backup-{}.json",
        chrono::Local::now().format("%Y%m%d-%H%M%S")
    );
    let dialog_app = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .add_filter("JlocalMusic 备份", &["json"])
            .set_file_name(&default_name)
            .blocking_save_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(file_path) = picked else {
        return Ok(ApiResponse::ok(None));
    };
    let path = ensure_json_extension(
        file_path
            .into_path()
            .map_err(|e| format!("无效的保存路径: {e}"))?,
    );

    let backup = db
        .backup_library(&folder.to_string_lossy())
        .await
        .map_err(|e| format!("导出备份失败: {e}"))?;
    let json = serde_json::to_string_pretty(&backup).map_err(|e| format!("序列化备份失败: {e}"))?;
    let path_for_write = path.clone();
    tokio::task::spawn_blocking(move || std::fs::write(&path_for_write, json))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("写入备份文件失败: {e}"))?;

    tracing::info!("Library backup exported to {}", path.display());
    Ok(ApiResponse::ok(Some(path.to_string_lossy().to_string())))
}

/// 弹出文件选择框并导入备份。恢复前会重新扫描当前曲库以建立最新歌曲索引。
/// 用户取消时 `data` 为 null。
#[tauri::command]
pub async fn import_library_backup(
    app: AppHandle,
) -> Result<ApiResponse<Option<RestoreStats>>, String> {
    let dialog_app = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .add_filter("JlocalMusic 备份", &["json"])
            .blocking_pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(file_path) = picked else {
        return Ok(ApiResponse::ok(None));
    };
    let path = file_path
        .into_path()
        .map_err(|e| format!("无效的文件路径: {e}"))?;
    let raw = tokio::fs::read_to_string(&path)
        .await
        .map_err(|e| format!("读取备份文件失败: {e}"))?;
    let backup = parse_backup(&raw)?;

    let db = app.state::<Database>();
    let folder = crate::paths::resolve_music_folder(&app, &db).await?;
    if !folder.is_dir() {
        return Err(format!(
            "当前音乐文件夹不可访问，无法恢复: {}",
            folder.display()
        ));
    }
    // 先扫描当前曲库，保证映射目标存在
    scanner::scan_and_persist(&db, &folder.to_string_lossy(), CleanupScope::Global, &app)
        .await
        .map_err(|e| format!("恢复前扫描曲库失败: {e}"))?;

    let existing: Vec<String> = db
        .get_songs()
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|s| s.path)
        .collect();
    let (mapping, unmatched, matched) =
        crate::library_backup::resolve_backup_paths(&backup, &existing, &folder);
    let mut stats = db
        .restore_library_metadata(&backup, &mapping)
        .await
        .map_err(|e| format!("写入恢复数据失败: {e}"))?;
    stats.total_songs = backup.songs.len();
    stats.matched_songs = matched;
    stats.unmatched = unmatched;

    tracing::info!(
        "Library backup restored: matched {}/{} songs, {} playlists",
        stats.matched_songs,
        stats.total_songs,
        stats.playlists
    );
    Ok(ApiResponse::ok(Some(stats)))
}

/// 恢复备份时的副文件夹选择：备份里的旧链接名 → 用户手动选择的新目录。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreSecondaryFolder {
    pub name: String,
    pub target: String,
}

/// 选择备份文件后返回的预览信息，供前端展示并让用户手动指定主 / 副文件夹。
#[derive(Debug, Clone, Serialize)]
pub struct BackupRestorePreview {
    pub file_path: String,
    pub app_version: String,
    pub exported_at: String,
    pub music_folder: String,
    pub secondary_folders: Vec<BackupSecondaryFolder>,
    pub total_songs: usize,
    pub playlist_count: usize,
    pub liked_count: usize,
    pub current_primary_music_folder: String,
    pub current_secondary_folders: Vec<BackupSecondaryFolder>,
}

/// 打开文件选择框读取备份并返回预览（不会修改当前曲库）。
#[tauri::command]
pub async fn pick_library_backup_file(
    app: AppHandle,
) -> Result<ApiResponse<Option<BackupRestorePreview>>, String> {
    let dialog_app = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .add_filter("JlocalMusic 备份", &["json"])
            .blocking_pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(file_path) = picked else {
        return Ok(ApiResponse::ok(None));
    };
    let path = file_path
        .into_path()
        .map_err(|e| format!("无效的文件路径: {e}"))?;
    let raw = tokio::fs::read_to_string(&path)
        .await
        .map_err(|e| format!("读取备份文件失败: {e}"))?;
    let backup = parse_backup(&raw)?;

    let db = app.state::<Database>();
    let current_primary = crate::paths::resolve_music_folder(&app, &db)
        .await
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let current_secondaries = if current_primary.is_empty() {
        Vec::new()
    } else {
        let primary = PathBuf::from(&current_primary);
        tokio::task::spawn_blocking(move || {
            crate::commands::misc::collect_secondary_folders(&primary)
        })
        .await
        .unwrap_or_default()
        .into_iter()
        .map(|(name, target)| BackupSecondaryFolder { name, target })
        .collect()
    };

    Ok(ApiResponse::ok(Some(BackupRestorePreview {
        file_path: path.to_string_lossy().to_string(),
        app_version: backup.app_version,
        exported_at: backup.exported_at,
        music_folder: backup.music_folder,
        secondary_folders: backup.secondary_folders,
        total_songs: backup.songs.len(),
        playlist_count: backup.playlists.len(),
        liked_count: backup.liked.len(),
        current_primary_music_folder: current_primary,
        current_secondary_folders: current_secondaries,
    })))
}

/// 按用户手动指定的主文件夹与副文件夹恢复备份（支持 Windows ↔ macOS 跨平台迁移）。
///
/// 备份中的歌曲路径是「旧主目录 / 旧副文件夹链接名 / 相对路径」。这里先登记用户为每个
/// 旧副文件夹选择的新目录（主目录外→创建符号链接/junction；主目录内→直接使用），
/// 扫描后按多个（旧根 → 新根）映射把喜欢 / 歌单 / 播放次数 / 历史重新关联到新歌曲。
#[tauri::command]
pub async fn restore_library_backup_from_file(
    app: AppHandle,
    file_path: String,
    primary_folder: String,
    secondary_folders: Vec<RestoreSecondaryFolder>,
) -> Result<ApiResponse<RestoreStats>, String> {
    let raw = tokio::fs::read_to_string(&file_path)
        .await
        .map_err(|e| format!("读取备份文件失败: {e}"))?;
    let backup = parse_backup(&raw)?;

    let primary_path = PathBuf::from(primary_folder.trim());
    if !primary_path.is_dir() {
        return Err("所选主文件夹不存在或不是目录".to_string());
    }
    let canonical_primary = primary_path
        .canonicalize()
        .map_err(|e| format!("无法解析主文件夹: {e}"))?;

    // 先校验所有选择的副文件夹，避免恢复中途失败留下半改状态
    let mut chosen_secondaries = Vec::new();
    for item in secondary_folders {
        let target = item.target.trim();
        if target.is_empty() {
            continue;
        }
        let target_path = PathBuf::from(target);
        if !target_path.is_dir() {
            return Err(format!(
                "副文件夹「{}」所选路径不存在或不是目录: {}",
                item.name, target
            ));
        }
        let canonical_target = target_path
            .canonicalize()
            .map_err(|e| format!("无法解析副文件夹「{}」: {e}", item.name))?;
        chosen_secondaries.push((item.name, target_path, canonical_target));
    }

    // 父目录目标先建链接、子目录目标后建（统一模型会把子目录识别为被父链接覆盖，
    // 返回父链接下的相对路径作为重定位根）；同深度按备份中的名称稳定排序。
    chosen_secondaries.sort_by(|a, b| {
        a.2.components()
            .count()
            .cmp(&b.2.components().count())
            .then_with(|| a.0.cmp(&b.0))
    });

    let db = app.state::<Database>();
    let primary_str = primary_path.to_string_lossy().to_string();
    let old_primary = db
        .get_setting("music_folder")
        .await
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty());
    let primary_changed = old_primary
        .as_deref()
        .map(|old| !crate::paths::folders_equivalent(old, &primary_str))
        .unwrap_or(true);
    if primary_changed {
        db.set_setting("music_folder", &primary_str)
            .await
            .map_err(|e| format!("保存主文件夹失败: {e}"))?;
        if let Some(old) = old_primary.filter(|old| Path::new(old).is_dir()) {
            tracing::info!(
                "Music folder changed during restore: {} -> {}",
                old,
                primary_str
            );
            scanner::request_cancel();
            let db_cleanup = db.inner().clone();
            let new_folder = primary_str.clone();
            let cleanup = scanner::with_scan_lock(|| async move {
                db_cleanup.cleanup_songs_outside_folder(&new_folder).await
            })
            .await;
            if let Err(e) = cleanup {
                tracing::warn!("Cleanup old music folder songs failed: {}", e);
            }
        }
    }

    let mut roots = vec![(backup.music_folder.clone(), primary_path.clone())];
    for (name, target_path, canonical_target) in chosen_secondaries {
        let new_root = if canonical_target == canonical_primary
            || canonical_target.starts_with(&canonical_primary)
        {
            // 新副文件夹就在新主文件夹内部：扫描主目录时已能覆盖，无需再建链接
            target_path.clone()
        } else {
            let primary_clone = primary_path.clone();
            let target_clone = target_path.clone();
            let link_path = tokio::task::spawn_blocking(move || {
                super::misc::create_secondary_folder_link(&primary_clone, &target_clone)
            })
            .await
            .map_err(|e| e.to_string())??;
            PathBuf::from(link_path)
        };
        let old_root = format!(
            "{}/{}",
            backup.music_folder.trim_end_matches(['/', '\\']),
            name.trim_matches(['/', '\\'])
        );
        roots.push((old_root, new_root));
    }
    crate::path_validator::invalidate_secondary_targets_cache();

    scanner::scan_and_persist(&db, &primary_str, CleanupScope::Global, &app)
        .await
        .map_err(|e| format!("恢复前扫描曲库失败: {e}"))?;

    let existing: Vec<String> = db
        .get_songs()
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|s| s.path)
        .collect();
    let (mapping, unmatched, matched) =
        crate::library_backup::resolve_backup_paths_with_roots(&backup, &existing, &roots);
    let mut stats = db
        .restore_library_metadata(&backup, &mapping)
        .await
        .map_err(|e| format!("写入恢复数据失败: {e}"))?;
    stats.total_songs = backup.songs.len();
    stats.matched_songs = matched;
    stats.unmatched = unmatched;

    tracing::info!(
        "Library backup restored (manual folders): matched {}/{} songs, {} playlists",
        stats.matched_songs,
        stats.total_songs,
        stats.playlists
    );
    Ok(ApiResponse::ok(stats))
}

/// 扫描数据库中的歌曲，返回磁盘上已不存在的条目。
#[tauri::command]
pub async fn get_missing_songs(
    db: tauri::State<'_, Database>,
) -> Result<ApiResponse<Vec<MissingSong>>, String> {
    let songs = db.get_songs().await.map_err(|e| e.to_string())?;
    let missing = tokio::task::spawn_blocking(move || {
        songs
            .into_iter()
            .filter(|song| !Path::new(&song.path).is_file())
            .map(|song| MissingSong {
                path: song.path,
                title: song.title,
                artist: song.artist,
                album: song.album,
                duration: song.duration,
            })
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(ApiResponse::ok(missing))
}

/// 弹出文件夹选择框，用于缺失歌曲重定位。
#[tauri::command]
pub async fn pick_relocation_folder(app: AppHandle) -> Result<ApiResponse<Option<String>>, String> {
    let picked = tokio::task::spawn_blocking(move || app.dialog().file().blocking_pick_folder())
        .await
        .map_err(|e| e.to_string())?;
    let Some(folder) = picked else {
        return Ok(ApiResponse::ok(None));
    };
    let path = folder
        .into_path()
        .map_err(|e| format!("无效的文件夹路径: {e}"))?;
    Ok(ApiResponse::ok(Some(path.to_string_lossy().to_string())))
}

/// 在新根目录中查找缺失歌曲并迁移数据库路径（保留喜欢 / 歌单 / 播放次数 / 历史）。
#[tauri::command]
pub async fn relocate_missing_songs(
    app: AppHandle,
    db: tauri::State<'_, Database>,
    new_root: String,
) -> Result<ApiResponse<RelocateReport>, String> {
    let new_root_path = PathBuf::from(&new_root);
    if !new_root_path.is_dir() {
        return Err("所选路径不是有效文件夹".to_string());
    }
    let primary = crate::paths::resolve_music_folder(&app, &db).await?;

    let songs = db.get_songs().await.map_err(|e| e.to_string())?;
    let missing: Vec<MissingSong> = tokio::task::spawn_blocking(move || {
        songs
            .into_iter()
            .filter(|song| !Path::new(&song.path).is_file())
            .map(|song| MissingSong {
                path: song.path,
                title: song.title,
                artist: song.artist,
                album: song.album,
                duration: song.duration,
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())?;

    if missing.is_empty() {
        return Ok(ApiResponse::ok(RelocateReport::default()));
    }

    let canonical_primary = primary.canonicalize().unwrap_or_else(|_| primary.clone());
    let canonical_new = new_root_path
        .canonicalize()
        .map_err(|e| format!("无法解析目标文件夹: {e}"))?;

    // 在主目录内直接用配置路径前缀；在主目录外则登记为副文件夹链接
    let new_prefix =
        if canonical_new == canonical_primary || canonical_new.starts_with(&canonical_primary) {
            new_root_path.clone()
        } else {
            let primary_clone = primary.clone();
            let target_clone = new_root_path.clone();
            let link_path = tokio::task::spawn_blocking(move || {
                super::misc::create_secondary_folder_link(&primary_clone, &target_clone)
            })
            .await
            .map_err(|e| e.to_string())??;
            crate::path_validator::invalidate_secondary_targets_cache();
            PathBuf::from(link_path)
        };

    let root_for_walk = canonical_new.clone();
    let walked = tokio::task::spawn_blocking(move || collect_audio_files(&root_for_walk))
        .await
        .map_err(|e| e.to_string())?;

    let (planned, mut skipped) = plan_relocations(&missing, &primary, &new_prefix, &walked);

    let mut relocated = Vec::new();
    for item in planned {
        match db.relocate_song_path(&item.old_path, &item.new_path).await {
            Ok(()) => relocated.push(item),
            Err(e) => skipped.push(SkippedSong {
                old_path: item.old_path,
                reason: format!("写入数据库失败: {e}"),
            }),
        }
    }

    // 歌曲重定位后同步迁移资料目录里的歌词 / 专辑封面 / 偏移侧车到新相对路径
    if !relocated.is_empty() {
        let primary_for_assets = primary.clone();
        let relocated_for_assets = relocated.clone();
        match tokio::task::spawn_blocking(move || {
            crate::library_data::migrate_song_assets(&primary_for_assets, &relocated_for_assets)
        })
        .await
        {
            Ok(moved) if moved > 0 => {
                tracing::info!("Migrated {} library data asset(s) after relocation", moved);
            }
            Ok(_) => {}
            Err(e) => tracing::warn!("Library asset relocation task failed: {}", e),
        }
    }

    tracing::info!(
        "Relocated {} missing song(s), skipped {}",
        relocated.len(),
        skipped.len()
    );
    Ok(ApiResponse::ok(RelocateReport { relocated, skipped }))
}

#[tauri::command]
pub fn get_folder_watch_enabled(state: tauri::State<'_, FolderWatcherState>) -> ApiResponse<bool> {
    ApiResponse::ok(state.enabled())
}

#[tauri::command]
pub async fn set_folder_watch_enabled(
    db: tauri::State<'_, Database>,
    state: tauri::State<'_, FolderWatcherState>,
    enabled: bool,
) -> Result<ApiResponse<()>, String> {
    folder_watch::set_enabled(&db, &state, enabled).await?;
    Ok(ApiResponse::ok(()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn missing(path: &str) -> MissingSong {
        MissingSong {
            path: path.to_string(),
            title: "t".into(),
            artist: "a".into(),
            album: "al".into(),
            duration: 1.0,
        }
    }

    #[test]
    fn plan_relocations_prefers_relative_path_then_unique_filename() {
        let missing_songs = vec![
            missing("/lib/AlbumA/one.mp3"),
            missing("/lib/AlbumB/two.mp3"),
            missing("/lib/AlbumC/not_there.mp3"),
        ];
        let walked = vec![
            WalkedAudioFile {
                rel: PathBuf::from("AlbumA/one.mp3"),
                file_name_lower: "one.mp3".into(),
                parent_dir_lower: Some("albuma".into()),
            },
            WalkedAudioFile {
                rel: PathBuf::from("MovedDisc/two.mp3"),
                file_name_lower: "two.mp3".into(),
                parent_dir_lower: Some("moveddisc".into()),
            },
        ];
        let (relocated, skipped) = plan_relocations(
            &missing_songs,
            Path::new("/lib"),
            Path::new("/new"),
            &walked,
        );
        assert_eq!(relocated.len(), 2);
        let new_root = Path::new("/new");
        assert_eq!(
            relocated[0].new_path,
            new_root.join("AlbumA/one.mp3").to_string_lossy()
        );
        assert_eq!(
            relocated[1].new_path,
            new_root.join("MovedDisc/two.mp3").to_string_lossy()
        );
        assert_eq!(skipped.len(), 1);
        assert_eq!(skipped[0].old_path, "/lib/AlbumC/not_there.mp3");
    }

    #[test]
    fn plan_relocations_uses_parent_dir_to_disambiguate_same_name() {
        let missing_songs = vec![missing("/lib/AlbumB/same.mp3")];
        let walked = vec![
            WalkedAudioFile {
                rel: PathBuf::from("Disc1/same.mp3"),
                file_name_lower: "same.mp3".into(),
                parent_dir_lower: Some("disc1".into()),
            },
            WalkedAudioFile {
                rel: PathBuf::from("AlbumB/same.mp3"),
                file_name_lower: "same.mp3".into(),
                parent_dir_lower: Some("albumb".into()),
            },
        ];
        let (relocated, skipped) = plan_relocations(
            &missing_songs,
            Path::new("/lib"),
            Path::new("/new"),
            &walked,
        );
        assert_eq!(relocated.len(), 1);
        assert_eq!(
            relocated[0].new_path,
            Path::new("/new").join("AlbumB/same.mp3").to_string_lossy()
        );
        assert!(skipped.is_empty());

        // 无可区分信息时跳过，而不是乱配
        let ambiguous = vec![missing("/lib/AlbumX/same.mp3")];
        let (relocated, skipped) =
            plan_relocations(&ambiguous, Path::new("/lib"), Path::new("/new"), &walked);
        assert!(relocated.is_empty());
        assert_eq!(skipped.len(), 1);
    }

    #[test]
    fn collect_audio_files_skips_non_audio() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("a.mp3"), b"x").unwrap();
        std::fs::write(dir.path().join("cover.jpg"), b"x").unwrap();
        std::fs::create_dir(dir.path().join("Sub")).unwrap();
        std::fs::write(dir.path().join("Sub").join("b.flac"), b"x").unwrap();
        let files = collect_audio_files(dir.path());
        assert_eq!(files.len(), 2);
        assert!(files
            .iter()
            .any(|f| f.rel == PathBuf::from("Sub").join("b.flac")));
    }
}
