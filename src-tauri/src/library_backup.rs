//! 曲库用户数据备份 / 恢复，以及缺失歌曲重定位的数据库事务。
//!
//! 备份内容是「无法通过重新扫描恢复」的用户数据：
//! 喜欢、隐藏/取消隐藏、歌单、播放次数、播放历史。歌曲本身只记录路径等索引信息，
//! 用于跨文件夹 / 跨机器恢复时把旧路径映射到当前曲库中的实际路径。
//!
//! 恢复策略：
//! 1. 调用方先扫描当前音乐文件夹，保证 `songs` 表是当前磁盘的真实反映；
//! 2. 用 [`resolve_backup_paths`] 建立旧路径 → 新路径映射（精确路径、相对路径、
//!    文件名唯一 / 同父目录名匹配，兼容 Windows 反斜杠与大小写差异）；
//! 3. [`Database::restore_library_metadata`] 在一个事务内替换全部用户数据；
//!    未匹配上的旧歌曲列入报告，不会生成孤儿记录。

use crate::database::{Database, DatabaseError};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

pub const BACKUP_SCHEMA_VERSION: u32 = 3;

/// 只支持当前最新 schema 的备份文件。
pub fn is_supported_backup_schema(schema: u32) -> bool {
    schema == BACKUP_SCHEMA_VERSION
}

#[derive(Deserialize)]
struct BackupSchemaHeader {
    schema: u32,
}

/// 解析备份文件：先按 schema 明确拒绝旧版本，再严格按当前格式反序列化。
pub fn parse_backup(raw: &str) -> Result<LibraryBackup, String> {
    let header: BackupSchemaHeader =
        serde_json::from_str(raw).map_err(|e| format!("备份文件格式无效: {e}"))?;
    if !is_supported_backup_schema(header.schema) {
        return Err(format!(
            "不支持的备份版本（schema={}，当前仅支持 {}）",
            header.schema, BACKUP_SCHEMA_VERSION
        ));
    }
    serde_json::from_str(raw).map_err(|e| format!("备份文件格式无效: {e}"))
}

const RESTORE_HISTORY_LIMIT: usize = 10_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupSong {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: f64,
}

/// 备份时的副文件夹（主目录下的符号链接/junction）。
///
/// `name` 是相对主文件夹的链接名（如 "MyDisk"），`target` 是它当时指向的真实目录。
/// 恢复时无需还原原目标，只要用户为新机器上的每个 `name` 手动选择新目录，旧路径
/// `旧主目录/name/相对路径` 就能映射到 `新主目录/<新链接名>/相对路径`。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BackupSecondaryFolder {
    pub name: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupPlaylist {
    pub name: String,
    pub songs: Vec<String>,
    /// 用户自定义歌单封面所选歌曲路径
    pub cover_song_path: Option<String>,
}

/// 自定义歌手头像所选歌曲路径映射
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BackupArtistCover {
    pub artist_key: String,
    pub song_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupPlayCount {
    pub path: String,
    pub count: i64,
    pub last_played: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupPlayHistory {
    pub path: String,
    pub duration: Option<i64>,
    pub completed: bool,
    pub played_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryBackup {
    pub schema: u32,
    pub exported_at: String,
    pub app_version: String,
    pub music_folder: String,
    pub secondary_folders: Vec<BackupSecondaryFolder>,
    pub songs: Vec<BackupSong>,
    pub liked: Vec<String>,
    pub hidden: Vec<String>,
    pub unhidden_overrides: Vec<String>,
    pub playlists: Vec<BackupPlaylist>,
    pub play_counts: Vec<BackupPlayCount>,
    pub play_history: Vec<BackupPlayHistory>,
    pub artist_covers: Vec<BackupArtistCover>,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
pub struct RestoreStats {
    pub total_songs: usize,
    pub matched_songs: usize,
    pub unmatched: Vec<String>,
    pub liked: usize,
    pub hidden: usize,
    pub unhidden_overrides: usize,
    pub playlists: usize,
    pub playlist_songs: usize,
    pub playlist_covers: usize,
    pub artist_covers: usize,
    pub play_counts: usize,
    pub play_history: usize,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
pub struct RelocateReport {
    pub relocated: Vec<RelocatedSong>,
    pub skipped: Vec<SkippedSong>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RelocatedSong {
    pub old_path: String,
    pub new_path: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SkippedSong {
    pub old_path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MissingSong {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: f64,
}

fn normalize_path(path: &str) -> String {
    path.replace('\\', "/").to_lowercase()
}

fn components_any(path: &str) -> Vec<&str> {
    path.split(['/', '\\'])
        .filter(|part| !part.is_empty() && *part != ".")
        .collect()
}

fn file_name_any(path: &str) -> Option<String> {
    path.rsplit(['/', '\\'])
        .find(|part| !part.is_empty())
        .map(|s| s.to_lowercase())
}

fn parent_dir_name_any(path: &str) -> Option<String> {
    let comps = components_any(path);
    if comps.len() >= 2 {
        Some(comps[comps.len() - 2].to_lowercase())
    } else {
        None
    }
}

/// 旧路径相对备份时音乐根目录的组件路径（大小写不敏感匹配根，兼容 Windows 路径）。
fn relative_to_backup_root(old_path: &str, backup_root: &str) -> Option<Vec<String>> {
    if backup_root.trim().is_empty() {
        return None;
    }
    let root_comps = components_any(backup_root);
    let path_comps = components_any(old_path);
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

/// 建立备份旧路径 → 当前曲库路径的映射。
///
/// 匹配顺序：
/// 1. 规范化后的完整路径（分隔符 / 大小写差异）直接命中；
/// 2. 旧路径相对 `backup.music_folder` 的部分拼到 `current_folder` 下命中；
/// 3. 文件名在当前曲库中唯一命中；同名多个时取父目录名也相同者。
pub fn resolve_backup_paths(
    backup: &LibraryBackup,
    existing_songs: &[String],
    current_folder: &Path,
) -> (HashMap<String, String>, Vec<String>, usize) {
    let roots = vec![(backup.music_folder.clone(), current_folder.to_path_buf())];
    resolve_backup_paths_with_roots(backup, existing_songs, &roots)
}

/// 与 [`resolve_backup_paths`] 相同，但接受多个（旧根 → 新根）映射：
/// 主文件夹以及用户手动为每个副文件夹指定的新位置。映射按顺序尝试，
/// 旧路径在哪个根下就拼到对应的新根下，跨 Windows / macOS 分隔符与大小写差异。
pub fn resolve_backup_paths_with_roots(
    backup: &LibraryBackup,
    existing_songs: &[String],
    roots: &[(String, PathBuf)],
) -> (HashMap<String, String>, Vec<String>, usize) {
    let existing_by_norm: HashMap<String, String> = existing_songs
        .iter()
        .map(|p| (normalize_path(p), p.clone()))
        .collect();
    let mut by_file_name: HashMap<String, Vec<String>> = HashMap::new();
    for path in existing_songs {
        if let Some(name) = file_name_any(path) {
            by_file_name.entry(name).or_default().push(path.clone());
        }
    }

    let mut mapping = HashMap::new();
    let mut unmatched = Vec::new();
    let mut matched_count = 0usize;

    for song in &backup.songs {
        let old_path = &song.path;
        if let Some(hit) = existing_by_norm.get(&normalize_path(old_path)) {
            mapping.insert(old_path.clone(), hit.clone());
            matched_count += 1;
            continue;
        }

        // 相对各旧根目录 → 对应的新根目录（长根优先，避免主目录吞掉副文件夹前缀）
        let mut ordered_roots: Vec<&(String, PathBuf)> = roots.iter().collect();
        ordered_roots.sort_by_key(|b| std::cmp::Reverse(b.0.len()));
        for (old_root, new_root) in ordered_roots {
            if let Some(rel) = relative_to_backup_root(old_path, old_root) {
                let mut candidate = new_root.clone();
                for part in &rel {
                    candidate.push(part);
                }
                let candidate_str = candidate.to_string_lossy().to_string();
                if let Some(hit) = existing_by_norm.get(&normalize_path(&candidate_str)) {
                    mapping.insert(old_path.clone(), hit.clone());
                    matched_count += 1;
                    break;
                }
            }
            if mapping.contains_key(old_path) {
                break;
            }
        }
        if mapping.contains_key(old_path) {
            continue;
        }

        // 文件名兜底
        let mut found = None;
        if let Some(name) = file_name_any(old_path) {
            if let Some(candidates) = by_file_name.get(&name) {
                if candidates.len() == 1 {
                    found = Some(candidates[0].clone());
                } else if let Some(old_parent) = parent_dir_name_any(old_path) {
                    let same_parent: Vec<&String> = candidates
                        .iter()
                        .filter(|c| parent_dir_name_any(c).as_deref() == Some(old_parent.as_str()))
                        .collect();
                    if same_parent.len() == 1 {
                        found = Some(same_parent[0].clone());
                    }
                }
            }
        }
        if let Some(hit) = found {
            mapping.insert(old_path.clone(), hit);
            matched_count += 1;
        } else {
            unmatched.push(old_path.clone());
        }
    }

    (mapping, unmatched, matched_count)
}

impl Database {
    /// 导出当前曲库的用户数据。
    pub async fn backup_library(&self, music_folder: &str) -> Result<LibraryBackup, DatabaseError> {
        let secondary_folders =
            crate::commands::misc::collect_secondary_folders(Path::new(music_folder))
                .into_iter()
                .map(|(name, target)| BackupSecondaryFolder { name, target })
                .collect();
        let songs = self.get_songs().await?;
        let backup_songs = songs
            .into_iter()
            .map(|s| BackupSong {
                path: s.path,
                title: s.title,
                artist: s.artist,
                album: s.album,
                duration: s.duration,
            })
            .collect();

        let liked: Vec<String> =
            sqlx::query_scalar("SELECT path FROM liked_songs ORDER BY liked_at")
                .fetch_all(&self.pool)
                .await?;
        let hidden: Vec<String> =
            sqlx::query_scalar("SELECT path FROM hidden_songs ORDER BY hidden_at")
                .fetch_all(&self.pool)
                .await?;
        let unhidden_overrides: Vec<String> =
            sqlx::query_scalar("SELECT path FROM unhidden_overrides ORDER BY created_at")
                .fetch_all(&self.pool)
                .await?;

        let mut playlists = Vec::new();
        for summary in self.get_playlists().await? {
            let playlist_songs = self.get_playlist_songs(&summary.id).await?;
            // summary.cover_path 是「自定义封面或首曲回退」后的展示口径，不能区分用户是否
            // 真的自定义过封面；备份必须记录原始的 cover_song_path。
            let cover_song_path: Option<String> =
                sqlx::query_scalar("SELECT cover_song_path FROM playlists WHERE id = ?")
                    .bind(&summary.id)
                    .fetch_optional(&self.pool)
                    .await?
                    .flatten()
                    .filter(|path: &String| !path.trim().is_empty());
            playlists.push(BackupPlaylist {
                name: summary.name,
                songs: playlist_songs.into_iter().map(|s| s.path).collect(),
                cover_song_path,
            });
        }

        let artist_covers =
            sqlx::query("SELECT artist_key, song_path FROM artist_covers ORDER BY artist_key")
                .fetch_all(&self.pool)
                .await?
                .into_iter()
                .map(|row| {
                    Ok(BackupArtistCover {
                        artist_key: row.try_get::<String, _>("artist_key")?,
                        song_path: row.try_get::<String, _>("song_path")?,
                    })
                })
                .collect::<Result<Vec<_>, sqlx::Error>>()?;

        let count_rows = sqlx::query(
            "SELECT path, count, CAST(last_played AS TEXT) AS last_played FROM play_counts ORDER BY path",
        )
        .fetch_all(&self.pool)
        .await?;
        let play_counts = count_rows
            .into_iter()
            .map(|row| {
                Ok(BackupPlayCount {
                    path: row.try_get::<String, _>("path")?,
                    count: row.try_get::<i64, _>("count")?,
                    last_played: row.try_get::<Option<String>, _>("last_played")?,
                })
            })
            .collect::<Result<Vec<_>, sqlx::Error>>()?;

        let history_rows = sqlx::query(
            r#"
            SELECT path, duration, COALESCE(completed, 0) AS completed,
                   CAST(played_at AS TEXT) AS played_at
            FROM play_history
            ORDER BY played_at DESC, id DESC
            LIMIT ?
            "#,
        )
        .bind(RESTORE_HISTORY_LIMIT as i64)
        .fetch_all(&self.pool)
        .await?;
        let play_history = history_rows
            .into_iter()
            .map(|row| {
                Ok(BackupPlayHistory {
                    path: row.try_get::<String, _>("path")?,
                    duration: row.try_get::<Option<i64>, _>("duration")?,
                    completed: row.try_get::<i64, _>("completed")? != 0,
                    played_at: row.try_get::<Option<String>, _>("played_at")?,
                })
            })
            .collect::<Result<Vec<_>, sqlx::Error>>()?;

        Ok(LibraryBackup {
            schema: BACKUP_SCHEMA_VERSION,
            exported_at: chrono::Utc::now().to_rfc3339(),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            music_folder: music_folder.to_string(),
            secondary_folders,
            songs: backup_songs,
            liked,
            hidden,
            unhidden_overrides,
            playlists,
            play_counts,
            play_history,
            artist_covers,
        })
    }

    /// 用备份内容替换当前全部用户数据（喜欢 / 隐藏 / 歌单 / 播放次数 / 历史）。
    ///
    /// 只恢复能映射到当前 `songs` 表的路径；全部操作在单个事务中完成。
    pub async fn restore_library_metadata(
        &self,
        backup: &LibraryBackup,
        mapping: &HashMap<String, String>,
    ) -> Result<RestoreStats, DatabaseError> {
        let mut tx = self.pool.begin().await?;

        for table in [
            "playlist_songs",
            "playlists",
            "artist_covers",
            "liked_songs",
            "hidden_songs",
            "unhidden_overrides",
            "play_counts",
            "play_history",
        ] {
            sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {table}")))
                .execute(&mut *tx)
                .await?;
        }

        let mut stats = RestoreStats::default();

        for old in &backup.liked {
            if let Some(path) = mapping.get(old) {
                let res = sqlx::query("INSERT OR IGNORE INTO liked_songs (path) VALUES (?)")
                    .bind(path)
                    .execute(&mut *tx)
                    .await?;
                stats.liked += res.rows_affected() as usize;
            }
        }
        for old in &backup.hidden {
            if let Some(path) = mapping.get(old) {
                let res = sqlx::query("INSERT OR IGNORE INTO hidden_songs (path) VALUES (?)")
                    .bind(path)
                    .execute(&mut *tx)
                    .await?;
                stats.hidden += res.rows_affected() as usize;
            }
        }
        for old in &backup.unhidden_overrides {
            if let Some(path) = mapping.get(old) {
                let res = sqlx::query("INSERT OR IGNORE INTO unhidden_overrides (path) VALUES (?)")
                    .bind(path)
                    .execute(&mut *tx)
                    .await?;
                stats.unhidden_overrides += res.rows_affected() as usize;
            }
        }

        for playlist in &backup.playlists {
            let id = uuid::Uuid::new_v4().to_string();
            sqlx::query("INSERT INTO playlists (id, name) VALUES (?, ?)")
                .bind(&id)
                .bind(&playlist.name)
                .execute(&mut *tx)
                .await?;
            stats.playlists += 1;

            let mut seen = HashSet::new();
            let mut restored_paths: HashSet<&str> = HashSet::new();
            let mut position = 0i64;
            for old in &playlist.songs {
                let Some(path) = mapping.get(old) else {
                    continue;
                };
                if !seen.insert(path.as_str()) {
                    continue;
                }
                let res = sqlx::query(
                    "INSERT OR IGNORE INTO playlist_songs (playlist_id, path, position) VALUES (?, ?, ?)",
                )
                .bind(&id)
                .bind(path)
                .bind(position)
                .execute(&mut *tx)
                .await?;
                if res.rows_affected() > 0 {
                    restored_paths.insert(path.as_str());
                    stats.playlist_songs += 1;
                    position += 1;
                }
            }

            // 自定义歌单封面必须仍属于恢复后的这个歌单；映射丢失或曲目不在歌单时
            // 留 NULL，读侧自然回退到首曲封面（绝不写入悬空路径）。
            if let Some(old_cover) = playlist.cover_song_path.as_deref() {
                if let Some(cover_path) = mapping.get(old_cover) {
                    if restored_paths.contains(cover_path.as_str()) {
                        sqlx::query("UPDATE playlists SET cover_song_path = ? WHERE id = ?")
                            .bind(cover_path)
                            .bind(&id)
                            .execute(&mut *tx)
                            .await?;
                        stats.playlist_covers += 1;
                    }
                }
            }
        }

        for cover in &backup.artist_covers {
            let key = cover.artist_key.trim().to_lowercase();
            if key.is_empty() {
                continue;
            }
            let Some(path) = mapping.get(&cover.song_path) else {
                continue;
            };
            // 仅当映射目标确实存在当前 songs 表时才写入，避免违反 artist_covers 外键。
            let res = sqlx::query(
                "INSERT OR REPLACE INTO artist_covers (artist_key, song_path)                  SELECT ?, ? WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)",
            )
            .bind(&key)
            .bind(path)
            .bind(path)
            .execute(&mut *tx)
            .await?;
            stats.artist_covers += res.rows_affected() as usize;
        }

        for count in &backup.play_counts {
            let Some(path) = mapping.get(&count.path) else {
                continue;
            };
            let last_played = count
                .last_played
                .as_deref()
                .filter(|s| !s.trim().is_empty());
            let res = sqlx::query(
                "INSERT OR REPLACE INTO play_counts (path, count, last_played) \
                 VALUES (?, ?, COALESCE(?, CURRENT_TIMESTAMP))",
            )
            .bind(path)
            .bind(count.count)
            .bind(last_played)
            .execute(&mut *tx)
            .await?;
            stats.play_counts += res.rows_affected() as usize;
        }

        for (idx, history) in backup.play_history.iter().enumerate() {
            if idx >= RESTORE_HISTORY_LIMIT {
                break;
            }
            let Some(path) = mapping.get(&history.path) else {
                continue;
            };
            let played_at = history
                .played_at
                .as_deref()
                .filter(|s| !s.trim().is_empty());
            let res = sqlx::query(
                r#"
                INSERT INTO play_history (path, duration, completed, played_at)
                SELECT ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP)
                WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)
                "#,
            )
            .bind(path)
            .bind(history.duration.unwrap_or(0))
            .bind(if history.completed { 1 } else { 0 })
            .bind(played_at)
            .bind(path)
            .execute(&mut *tx)
            .await?;
            stats.play_history += res.rows_affected() as usize;
        }

        tx.commit().await?;
        Ok(stats)
    }

    /// 把歌曲记录从旧路径迁移到新路径（单事务，保留全部关联用户数据）。
    pub async fn relocate_song_path(
        &self,
        old_path: &str,
        new_path: &str,
    ) -> Result<(), DatabaseError> {
        if old_path == new_path {
            return Ok(());
        }
        let mut tx = self.pool.begin().await?;

        let old_exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM songs WHERE path = ?")
            .bind(old_path)
            .fetch_optional(&mut *tx)
            .await?;
        if old_exists.is_none() {
            return Err(DatabaseError::NotFound(format!(
                "旧路径不在曲库中: {old_path}"
            )));
        }
        let new_exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM songs WHERE path = ?")
            .bind(new_path)
            .fetch_optional(&mut *tx)
            .await?;
        if new_exists.is_some() {
            return Err(DatabaseError::InvalidInput(format!(
                "目标路径已存在歌曲记录: {new_path}"
            )));
        }

        let new_id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            r#"
            INSERT INTO songs (id, title, artist, album, album_artist, duration, path, cover, created_at, file_mtime, file_size, track_number)
            SELECT ?, title, artist, album, album_artist, duration, ?, cover, created_at, file_mtime, file_size, track_number
            FROM songs WHERE path = ?
            "#,
        )
        .bind(&new_id)
        .bind(new_path)
        .bind(old_path)
        .execute(&mut *tx)
        .await?;

        for sql in [
            "UPDATE liked_songs SET path = ? WHERE path = ?",
            "UPDATE playlist_songs SET path = ? WHERE path = ?",
            "UPDATE unhidden_overrides SET path = ? WHERE path = ?",
            "UPDATE play_counts SET path = ? WHERE path = ?",
            "UPDATE play_history SET path = ? WHERE path = ?",
        ] {
            sqlx::query(sql)
                .bind(new_path)
                .bind(old_path)
                .execute(&mut *tx)
                .await?;
        }

        // 歌单封面曲目是逻辑引用（无外键）：迁到新路径，否则封面 JOIN 失效回退首曲。
        // cover_song_path 无唯一约束，多首/多歌单指向同一路径不构成冲突。
        sqlx::query(
            "UPDATE playlists SET cover_song_path = ?, \
             updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') \
             WHERE cover_song_path = ?",
        )
        .bind(new_path)
        .bind(old_path)
        .execute(&mut *tx)
        .await?;

        // 歌手自定义封面有 FK ON DELETE CASCADE：必须在删除旧 songs 行前把 song_path
        // 迁到新路径，否则旧行被级联删除、歌手封面映射丢失。artist_key 为主键，不存在
        // 重复键冲突；song_path 无唯一约束，UPDATE 不会触发 UNIQUE 冲突。
        sqlx::query("UPDATE artist_covers SET song_path = ? WHERE song_path = ?")
            .bind(new_path)
            .bind(old_path)
            .execute(&mut *tx)
            .await?;

        // hidden_songs 没有外键；若新旧路径都被标记隐藏，保留新路径并删除旧行
        sqlx::query(
            "DELETE FROM hidden_songs WHERE path = ? AND EXISTS (SELECT 1 FROM hidden_songs WHERE path = ?)",
        )
        .bind(old_path)
        .bind(new_path)
        .execute(&mut *tx)
        .await?;
        sqlx::query("UPDATE hidden_songs SET path = ? WHERE path = ?")
            .bind(new_path)
            .bind(old_path)
            .execute(&mut *tx)
            .await?;

        sqlx::query("DELETE FROM songs WHERE path = ?")
            .bind(old_path)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Song;
    use chrono::Utc;
    use tempfile::TempDir;

    fn sample_backup() -> LibraryBackup {
        LibraryBackup {
            schema: BACKUP_SCHEMA_VERSION,
            exported_at: "2026-01-01T00:00:00Z".to_string(),
            app_version: "0.11.2".to_string(),
            music_folder: r"E:\Music".to_string(),
            secondary_folders: vec![],
            songs: vec![
                BackupSong {
                    path: r"E:\Music\AlbumA\one.mp3".to_string(),
                    title: "one".into(),
                    artist: "a".into(),
                    album: "AlbumA".into(),
                    duration: 10.0,
                },
                BackupSong {
                    path: r"E:\Music\AlbumB\two.mp3".to_string(),
                    title: "two".into(),
                    artist: "b".into(),
                    album: "AlbumB".into(),
                    duration: 20.0,
                },
                BackupSong {
                    path: r"E:\Music\AlbumB\missing.mp3".to_string(),
                    title: "missing".into(),
                    artist: "b".into(),
                    album: "AlbumB".into(),
                    duration: 30.0,
                },
            ],
            liked: vec![
                r"E:\Music\AlbumA\one.mp3".into(),
                r"E:\Music\AlbumB\missing.mp3".into(),
            ],
            hidden: vec![r"E:\Music\AlbumB\two.mp3".into()],
            unhidden_overrides: vec![r"E:\Music\AlbumA\one.mp3".into()],
            playlists: vec![BackupPlaylist {
                name: "我的最爱".into(),
                songs: vec![
                    r"E:\Music\AlbumA\one.mp3".into(),
                    r"E:\Music\AlbumB\two.mp3".into(),
                ],
                cover_song_path: Some(r"E:\Music\AlbumB\two.mp3".into()),
            }],
            play_counts: vec![BackupPlayCount {
                path: r"E:\Music\AlbumA\one.mp3".into(),
                count: 5,
                last_played: None,
            }],
            play_history: vec![BackupPlayHistory {
                path: r"E:\Music\AlbumB\two.mp3".into(),
                duration: Some(20),
                completed: true,
                played_at: None,
            }],
            artist_covers: vec![],
        }
    }

    fn song(id: &str, path: &str) -> Song {
        Song {
            id: id.to_string(),
            title: "t".into(),
            artist: "a".into(),
            album: "al".into(),
            album_artist: None,
            duration: 1.0,
            path: path.into(),
            cover: None,
            created_at: Utc::now(),
            file_mtime: Some(123),
            file_size: Some(456),
            track_number: None,
            is_placeholder: false,
        }
    }

    #[test]
    fn resolve_paths_matches_by_relative_root_and_filename() {
        let backup = sample_backup();
        let existing = vec![
            "/new/root/albuma/ONE.mp3".to_string(),
            "/other/place/AlbumB/two.mp3".to_string(),
        ];
        let (mapping, unmatched, matched) =
            resolve_backup_paths(&backup, &existing, Path::new("/new/root"));
        assert_eq!(matched, 2);
        assert_eq!(
            mapping.get(r"E:\Music\AlbumA\one.mp3").map(String::as_str),
            Some("/new/root/albuma/ONE.mp3")
        );
        // 根目录不匹配时按文件名 + 父目录名兜底
        assert_eq!(
            mapping.get(r"E:\Music\AlbumB\two.mp3").map(String::as_str),
            Some("/other/place/AlbumB/two.mp3")
        );
        assert_eq!(unmatched, vec![r"E:\Music\AlbumB\missing.mp3".to_string()]);
    }

    #[test]
    fn resolve_paths_prefers_exact_and_skips_ambiguous_filenames() {
        let mut backup = sample_backup();
        backup.songs.truncate(1);
        backup.songs[0].path = "C:/Music/track.mp3".into();
        backup.music_folder = "C:/Music".into();
        let existing = vec![
            "/lib/Disc1/track.mp3".to_string(),
            "/lib/Disc2/track.mp3".to_string(),
        ];
        let (mapping, unmatched, matched) =
            resolve_backup_paths(&backup, &existing, Path::new("/lib"));
        assert_eq!(matched, 0);
        assert!(mapping.is_empty());
        assert_eq!(unmatched.len(), 1);

        let existing_exact = vec!["c:\\music\\TRACK.mp3".to_string()];
        let (mapping, _, matched) =
            resolve_backup_paths(&backup, &existing_exact, Path::new("/lib"));
        assert_eq!(matched, 1);
        assert_eq!(
            mapping.get("C:/Music/track.mp3").unwrap(),
            "c:\\music\\TRACK.mp3"
        );
    }

    #[test]
    fn resolve_paths_maps_secondary_folder_to_manual_new_location() {
        let mut backup = sample_backup();
        backup.secondary_folders = vec![BackupSecondaryFolder {
            name: "MyDisk".into(),
            target: r"D:\MusicLibrary".into(),
        }];
        backup.songs = vec![BackupSong {
            path: r"E:\Music\MyDisk\AlbumA\one.mp3".into(),
            title: "one".into(),
            artist: "a".into(),
            album: "AlbumA".into(),
            duration: 10.0,
        }];
        let existing = vec!["/Users/me/NewMain/MyDiskNew/AlbumA/ONE.mp3".to_string()];
        let roots = vec![
            (r"E:\Music".to_string(), PathBuf::from("/Users/me/NewMain")),
            (
                r"E:\Music\MyDisk".to_string(),
                PathBuf::from("/Users/me/NewMain/MyDiskNew"),
            ),
        ];
        let (mapping, unmatched, matched) =
            resolve_backup_paths_with_roots(&backup, &existing, &roots);
        assert_eq!(matched, 1);
        assert!(unmatched.is_empty());
        assert_eq!(
            mapping
                .get(r"E:\Music\MyDisk\AlbumA\one.mp3")
                .map(String::as_str),
            Some("/Users/me/NewMain/MyDiskNew/AlbumA/ONE.mp3")
        );
    }

    #[tokio::test]
    async fn backup_and_restore_roundtrip_with_path_mapping() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        let songs = vec![
            song("1", "/new/root/AlbumA/one.mp3"),
            song("2", "/other/place/AlbumB/two.mp3"),
        ];
        db.upsert_songs(&songs).await.unwrap();
        db.toggle_like("/new/root/AlbumA/one.mp3", true)
            .await
            .unwrap();
        db.add_songs_to_playlist(
            &db.create_playlist("P1").await.unwrap().id,
            &["/new/root/AlbumA/one.mp3".to_string()],
        )
        .await
        .unwrap();
        db.increment_play_count("/new/root/AlbumA/one.mp3")
            .await
            .unwrap();
        db.increment_play_count("/new/root/AlbumA/one.mp3")
            .await
            .unwrap();
        db.add_play_history("/other/place/AlbumB/two.mp3", 20, true)
            .await
            .unwrap();

        // 模拟从旧 Windows 曲库导出的备份
        let backup = sample_backup();
        let existing: Vec<String> = db
            .get_songs()
            .await
            .unwrap()
            .into_iter()
            .map(|s| s.path)
            .collect();
        let (mapping, unmatched, matched) =
            resolve_backup_paths(&backup, &existing, Path::new("/new/root"));
        assert_eq!(matched, 2);
        assert_eq!(unmatched.len(), 1);
        let stats = db
            .restore_library_metadata(&backup, &mapping)
            .await
            .unwrap();
        assert_eq!(stats.liked, 1);
        assert_eq!(stats.hidden, 1);
        assert_eq!(stats.unhidden_overrides, 1);
        assert_eq!(stats.playlists, 1);
        assert_eq!(stats.playlist_songs, 2);
        assert_eq!(stats.playlist_covers, 1);
        assert_eq!(stats.artist_covers, 0);
        assert_eq!(stats.play_counts, 1);
        assert_eq!(stats.play_history, 1);

        assert_eq!(
            db.get_liked_paths().await.unwrap(),
            vec!["/new/root/AlbumA/one.mp3".to_string()]
        );
        assert_eq!(
            db.get_hidden_paths().await.unwrap(),
            vec!["/other/place/AlbumB/two.mp3".to_string()]
        );
        assert_eq!(
            db.get_song_play_count("/new/root/AlbumA/one.mp3")
                .await
                .unwrap(),
            5
        );
        let playlists = db.get_playlists().await.unwrap();
        assert_eq!(playlists.len(), 1);
        assert_eq!(playlists[0].name, "我的最爱");
        // 全局隐藏口径：歌单里被隐藏的歌曲不计入 song_count
        assert_eq!(playlists[0].song_count, 1);
        let history = db.get_play_history(Some(10)).await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].path, "/other/place/AlbumB/two.mp3");
        assert_eq!(history[0].completed, Some(1));

        // 再导出一遍，数据一致
        let exported = db.backup_library("/new/root").await.unwrap();
        assert_eq!(exported.songs.len(), 2);
        assert_eq!(exported.playlists.len(), 1);
        assert_eq!(exported.liked.len(), 1);
        assert_eq!(exported.play_history.len(), 1);
    }

    #[tokio::test]
    async fn backup_exports_playlist_cover_and_artist_cover_and_restores_mapped_paths() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        let p1 = "/lib/p1.mp3";
        let cover = "/lib/cover.mp3";
        db.upsert_songs(&[song("1", p1), song("2", cover)])
            .await
            .unwrap();
        let playlist = db.create_playlist("带封面歌单").await.unwrap();
        db.add_songs_to_playlist(&playlist.id, &[p1.to_string(), cover.to_string()])
            .await
            .unwrap();
        db.set_playlist_cover(&playlist.id, Some(cover))
            .await
            .unwrap();
        db.set_artist_cover("Artist A", Some(cover)).await.unwrap();

        let backup = db.backup_library("/lib").await.unwrap();
        assert_eq!(backup.schema, BACKUP_SCHEMA_VERSION);
        assert_eq!(backup.schema, 3);
        assert_eq!(backup.playlists.len(), 1);
        assert_eq!(backup.playlists[0].cover_song_path.as_deref(), Some(cover));
        assert_eq!(
            backup.artist_covers,
            vec![BackupArtistCover {
                artist_key: "artist a".into(),
                song_path: cover.into(),
            }]
        );

        // 模拟备份来自旧机器，映射到当前曲库的新路径
        let new_p1 = "/current/p1.mp3";
        let new_cover = "/current/cover.mp3";
        let db2 = Database::new_test(&dir.path().join("test2.db"))
            .await
            .unwrap();
        db2.upsert_songs(&[song("a", new_p1), song("b", new_cover)])
            .await
            .unwrap();
        let mut mapping = HashMap::new();
        mapping.insert(p1.to_string(), new_p1.to_string());
        mapping.insert(cover.to_string(), new_cover.to_string());
        let stats = db2
            .restore_library_metadata(&backup, &mapping)
            .await
            .unwrap();
        assert_eq!(stats.playlists, 1);
        assert_eq!(stats.playlist_covers, 1);
        assert_eq!(stats.artist_covers, 1);

        let playlists = db2.get_playlists().await.unwrap();
        assert_eq!(playlists.len(), 1);
        assert_eq!(playlists[0].cover_path.as_deref(), Some(new_cover));
        let covers = db2.get_artist_covers().await.unwrap();
        assert_eq!(covers.get("artist a").map(String::as_str), Some(new_cover));
    }

    #[tokio::test]
    async fn restore_skips_cover_mappings_outside_playlist_or_missing_song() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        let a = "/new/root/AlbumA/one.mp3";
        let b = "/new/root/AlbumB/two.mp3";
        db.upsert_songs(&[song("1", a), song("2", b)])
            .await
            .unwrap();

        let mut backup = sample_backup();
        // 歌单只含 one.mp3，但封面指向 two.mp3（映射后不在该歌单内）→ 应回退 NULL
        backup.playlists[0].songs = vec![r"E:\Music\AlbumA\one.mp3".into()];
        backup.playlists[0].cover_song_path = Some(r"E:\Music\AlbumB\two.mp3".into());
        backup.artist_covers = vec![
            BackupArtistCover {
                artist_key: "Singer".into(),
                song_path: r"E:\Music\AlbumA\one.mp3".into(),
            },
            BackupArtistCover {
                artist_key: "Missing".into(),
                song_path: r"E:\Music\AlbumB\missing.mp3".into(),
            },
        ];
        let existing = vec![a.to_string(), b.to_string()];
        let (mapping, _, _) = resolve_backup_paths(&backup, &existing, Path::new("/new/root"));
        let stats = db
            .restore_library_metadata(&backup, &mapping)
            .await
            .unwrap();
        assert_eq!(stats.playlist_covers, 0);
        assert_eq!(stats.artist_covers, 1);

        let cover: Option<Option<String>> =
            sqlx::query_scalar("SELECT cover_song_path FROM playlists LIMIT 1")
                .fetch_optional(&db.pool)
                .await
                .unwrap();
        assert_eq!(
            cover.flatten(),
            None,
            "封面曲不在歌单内时应保持 NULL 回退首曲"
        );
        let covers = db.get_artist_covers().await.unwrap();
        assert_eq!(covers.len(), 1);
        assert_eq!(covers.get("singer").map(String::as_str), Some(a));
    }

    #[test]
    fn old_schema_backup_is_rejected() {
        let raw = r#"{
            "schema": 2,
            "exported_at": "2026-01-01T00:00:00Z",
            "app_version": "1.7.8",
            "music_folder": "/music",
            "songs": [],
            "playlists": [{"name": "旧歌单", "songs": []}]
        }"#;
        let err = parse_backup(raw).unwrap_err();
        assert!(err.contains("不支持的备份版本"), "{err}");
        assert!(!is_supported_backup_schema(2));
        assert!(is_supported_backup_schema(BACKUP_SCHEMA_VERSION));

        let mut current = serde_json::to_value(sample_backup()).unwrap();
        current["schema"] = serde_json::json!(2);
        let err = parse_backup(&current.to_string()).unwrap_err();
        assert!(err.contains("不支持的备份版本"), "{err}");
    }

    #[test]
    fn backup_missing_current_field_is_rejected() {
        let mut current = serde_json::to_value(sample_backup()).unwrap();
        current.as_object_mut().unwrap().remove("artist_covers");
        let err = parse_backup(&current.to_string()).unwrap_err();
        assert!(err.contains("备份文件格式无效"), "{err}");
        assert!(err.contains("artist_covers"), "{err}");
    }

    #[tokio::test]
    async fn relocate_song_path_moves_all_user_data() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        let old = "/lib/old/song.mp3";
        db.upsert_songs(&[song("1", old)]).await.unwrap();
        db.toggle_like(old, true).await.unwrap();
        let playlist = db.create_playlist("P").await.unwrap();
        db.add_songs_to_playlist(&playlist.id, &[old.to_string()])
            .await
            .unwrap();
        db.increment_play_count(old).await.unwrap();
        db.add_play_history(old, 12, false).await.unwrap();
        db.hide_songs_batch(vec![old.to_string()], false)
            .await
            .unwrap();

        let new = "/new/location/song.mp3";
        db.relocate_song_path(old, new).await.unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].path, new);
        let (mtime, size): (Option<i64>, Option<i64>) =
            sqlx::query_as("SELECT file_mtime, file_size FROM songs WHERE path = ?")
                .bind(new)
                .fetch_one(&db.pool)
                .await
                .unwrap();
        assert_eq!(mtime, Some(123));
        assert_eq!(size, Some(456));
        assert_eq!(db.get_liked_paths().await.unwrap(), vec![new.to_string()]);
        assert_eq!(db.get_hidden_paths().await.unwrap(), vec![new.to_string()]);
        assert_eq!(db.get_song_play_count(new).await.unwrap(), 1);
        assert_eq!(
            db.get_playlist_songs(&playlist.id).await.unwrap()[0].path,
            new
        );
        let history = db.get_play_history(Some(10)).await.unwrap();
        assert_eq!(history[0].path, new);
    }

    #[tokio::test]
    async fn relocate_song_path_rejects_existing_target() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        db.upsert_songs(&[song("1", "/lib/a.mp3"), song("2", "/lib/b.mp3")])
            .await
            .unwrap();
        let err = db
            .relocate_song_path("/lib/a.mp3", "/lib/b.mp3")
            .await
            .unwrap_err();
        assert!(err.to_string().contains("已存在"));
        assert_eq!(db.get_songs().await.unwrap().len(), 2);
    }

    #[tokio::test]
    async fn relocate_migrates_playlist_cover_and_artist_cover() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        let old = "/lib/old/song.mp3";
        let new = "/new/location/song.mp3";
        db.upsert_songs(&[song("1", old)]).await.unwrap();

        let playlist = db.create_playlist("P").await.unwrap();
        db.add_songs_to_playlist(&playlist.id, &[old.to_string()])
            .await
            .unwrap();
        db.set_playlist_cover(&playlist.id, Some(old))
            .await
            .unwrap();
        db.set_artist_cover("Artist A", Some(old)).await.unwrap();

        db.relocate_song_path(old, new).await.unwrap();

        // 歌单封面跟随迁移，JOIN 仍能取到新路径（未失效回退首曲）
        let playlists = db.get_playlists().await.unwrap();
        assert_eq!(playlists.len(), 1);
        assert_eq!(playlists[0].cover_path.as_deref(), Some(new));

        // 歌手封面未被 FK CASCADE 删除，且指向新路径
        let covers = db.get_artist_covers().await.unwrap();
        assert_eq!(covers.len(), 1);
        assert_eq!(covers.get("artist a").map(String::as_str), Some(new));

        // 旧路径在封面引用中不再残留
        let leftover_artist: Option<i64> =
            sqlx::query_scalar("SELECT 1 FROM artist_covers WHERE song_path = ?")
                .bind(old)
                .fetch_optional(&db.pool)
                .await
                .unwrap();
        assert!(leftover_artist.is_none());
        let leftover_playlist: Option<i64> =
            sqlx::query_scalar("SELECT 1 FROM playlists WHERE cover_song_path = ?")
                .bind(old)
                .fetch_optional(&db.pool)
                .await
                .unwrap();
        assert!(leftover_playlist.is_none());
    }

    #[tokio::test]
    async fn relocate_keeps_other_artist_cover_and_migrates_existing_mapping() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        let old1 = "/lib/old/one.mp3";
        let new1 = "/new/one.mp3";
        let other = "/lib/other.mp3";
        db.upsert_songs(&[song("1", old1), song("2", other)])
            .await
            .unwrap();
        // B 已映射到另一首已存在歌曲；A 映射到待迁移歌曲
        db.set_artist_cover("B", Some(other)).await.unwrap();
        db.set_artist_cover("A", Some(old1)).await.unwrap();

        db.relocate_song_path(old1, new1).await.unwrap();

        let covers = db.get_artist_covers().await.unwrap();
        // 原有 B→other 保留；A→old1 迁到 new1；不丢数据、不报唯一冲突
        assert_eq!(covers.len(), 2);
        assert_eq!(covers.get("b").map(String::as_str), Some(other));
        assert_eq!(covers.get("a").map(String::as_str), Some(new1));
    }
}
