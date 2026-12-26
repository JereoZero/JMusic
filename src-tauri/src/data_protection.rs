//! 升级前数据保护：数据库自动快照、失败隔离恢复与备份状态查询。
//!
//! 目标：安装新版本时，即使新版本的数据库迁移失败或切换了应用数据目录，
//! 用户的歌单 / 喜欢 / 播放历史 / 设置也不会损坏。
//!
//! 机制：
//! 1. 启动打开数据库后、执行迁移前，若检测到「有未执行迁移」或「应用版本变化」，
//!    先用 SQLite `VACUUM INTO` 生成一份事务一致的单文件快照，存放于数据库旁的
//!    `backups/` 目录（跟随音乐文件夹，重装 App 不会丢）；并对快照执行
//!    `PRAGMA quick_check` 校验。
//! 2. 自动快照只保留最近 [`AUTO_BACKUP_KEEP`] 份，手动备份不计入轮转。
//! 3. 迁移失败时，把故障数据库文件改名隔离（不删除）并尝试恢复最新自动快照；
//!    恢复后的旧库仍保持原版本结构，用户可降级旧版本或手动恢复。
//! 4. 迁移成功后在 `settings.last_run_app_version` 记录当前版本，避免每次启动重复备份。

use chrono::Local;
use serde::Serialize;
use sqlx::{Connection, SqliteConnection, SqlitePool};
use std::path::{Path, PathBuf};
use std::str::FromStr;

use crate::database::{Database, DatabaseError};

/// 备份目录名（位于数据库文件同级）。
pub const BACKUP_DIR_NAME: &str = "backups";
/// 自动备份文件名前缀。
const AUTO_BACKUP_PREFIX: &str = "music-auto-";
/// 手动备份文件名前缀。
const MANUAL_BACKUP_PREFIX: &str = "music-manual-";
/// 保留的自动备份份数。
pub const AUTO_BACKUP_KEEP: usize = 8;
/// 记录上次运行版本的 settings 键。
pub const APP_VERSION_SETTING_KEY: &str = "last_run_app_version";

/// 备份用途。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackupKind {
    /// 版本升级 / 迁移前自动备份（参与轮转）。
    Auto,
    /// 用户手动点击「立即备份」（不参与自动轮转）。
    Manual,
}

/// 一次自动备份检查的结果。
#[derive(Debug, Clone, Copy)]
pub struct AutoBackupReason {
    pub pending_migrations: bool,
    pub version_changed: bool,
}

/// 备份文件摘要（前端展示用）。
#[derive(Debug, Clone, Serialize)]
pub struct DataBackupRecord {
    pub file_name: String,
    pub path: String,
    pub created_at: String,
    pub size_bytes: u64,
    pub is_auto: bool,
}

/// 数据保护状态（设置页展示用）。
#[derive(Debug, Clone, Serialize)]
pub struct DataProtectionStatus {
    pub backup_dir: String,
    pub auto_backup_enabled: bool,
    pub keep_count: usize,
    pub backups: Vec<DataBackupRecord>,
    pub last_run_app_version: Option<String>,
    pub current_app_version: String,
}

/// 数据库旁路的备份目录：`<db_dir>/backups`。
pub fn backup_dir_for_db(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .map(|p| p.join(BACKUP_DIR_NAME))
        .unwrap_or_else(|| PathBuf::from(BACKUP_DIR_NAME))
}

fn sanitize_version(version: &str) -> String {
    let cleaned: String = version
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "unknown".to_string()
    } else {
        cleaned
    }
}

fn sidecar_path(path: &Path, suffix: &str) -> PathBuf {
    if suffix.is_empty() {
        path.to_path_buf()
    } else {
        PathBuf::from(format!("{}{}", path.to_string_lossy(), suffix))
    }
}

/// 当前数据库是否存在用户表（全新空库不算「有老数据」）。
async fn has_user_tables(pool: &SqlitePool) -> Result<bool, String> {
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master \
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_sqlx_migrations'",
    )
    .fetch_one(pool)
    .await
    .map_err(|e| format!("读取数据库表结构失败: {e}"))?;
    Ok(count > 0)
}

/// 是否有尚未执行的 sqlx 迁移。旧版没有 `_sqlx_migrations` 表时视为有待执行迁移。
pub async fn has_pending_migrations(pool: &SqlitePool) -> Result<bool, String> {
    let migrator = sqlx::migrate!("./migrations");
    if migrator.migrations.is_empty() {
        return Ok(false);
    }

    let history_exists: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = '_sqlx_migrations'",
    )
    .fetch_one(pool)
    .await
    .map_err(|e| format!("读取迁移记录失败: {e}"))?;

    if history_exists == 0 {
        return Ok(true);
    }

    let applied: Vec<i64> =
        sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE success = 1")
            .fetch_all(pool)
            .await
            .map_err(|e| format!("读取已执行迁移失败: {e}"))?;

    Ok(migrator
        .migrations
        .iter()
        .any(|m| !applied.contains(&m.version)))
}

async fn settings_table_exists(pool: &SqlitePool) -> Result<bool, String> {
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'settings'",
    )
    .fetch_one(pool)
    .await
    .map_err(|e| format!("读取 settings 表状态失败: {e}"))?;
    Ok(count > 0)
}

/// 读取上次运行版本（表不存在或没有记录时返回 None）。
pub async fn read_last_run_version(pool: &SqlitePool) -> Result<Option<String>, String> {
    if !settings_table_exists(pool).await? {
        return Ok(None);
    }
    let value: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
        .bind(APP_VERSION_SETTING_KEY)
        .fetch_optional(pool)
        .await
        .map_err(|e| format!("读取上次运行版本失败: {e}"))?;
    Ok(value.filter(|v| !v.trim().is_empty()))
}

/// 迁移成功后写入当前版本，作为下次升级检测的基线。
pub async fn write_last_run_version(pool: &SqlitePool, version: &str) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO settings (key, value) VALUES (?, ?) \
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
    )
    .bind(APP_VERSION_SETTING_KEY)
    .bind(version)
    .execute(pool)
    .await
    .map_err(|e| format!("写入运行版本失败: {e}"))?;
    Ok(())
}

/// 判断本次启动是否需要自动备份。
///
/// - 全新空库：不备份；
/// - 有老数据且存在未执行迁移：备份（`pending_migrations = true`）；
/// - 有老数据且应用版本与上次记录不同：备份（`version_changed = true`）。
pub async fn auto_backup_reason(
    pool: &SqlitePool,
    current_version: &str,
) -> Result<Option<AutoBackupReason>, String> {
    if !has_user_tables(pool).await? {
        return Ok(None);
    }
    let pending_migrations = has_pending_migrations(pool).await?;
    let last_version = read_last_run_version(pool).await?;
    let version_changed = last_version.as_deref() != Some(current_version);
    if pending_migrations || version_changed {
        Ok(Some(AutoBackupReason {
            pending_migrations,
            version_changed,
        }))
    } else {
        Ok(None)
    }
}

/// 用 SQLite 只读连接校验备份文件可打开且通过 `PRAGMA quick_check`。
async fn verify_backup_file(path: &Path) -> Result<(), String> {
    let url = format!("sqlite:{}?mode=ro", path.to_string_lossy());
    let options = sqlx::sqlite::SqliteConnectOptions::from_str(&url)
        .map_err(|e| format!("备份校验参数无效: {e}"))?;
    let mut conn = SqliteConnection::connect_with(&options)
        .await
        .map_err(|e| format!("备份文件无法打开: {e}"))?;
    let result: String = sqlx::query_scalar("PRAGMA quick_check")
        .fetch_one(&mut conn)
        .await
        .map_err(|e| format!("备份完整性校验失败: {e}"))?;
    let _ = conn.close().await;
    if result == "ok" {
        Ok(())
    } else {
        Err(format!("备份完整性校验未通过: {result}"))
    }
}

fn next_backup_path(dir: &Path, kind: BackupKind, version: &str) -> PathBuf {
    let prefix = match kind {
        BackupKind::Auto => AUTO_BACKUP_PREFIX,
        BackupKind::Manual => MANUAL_BACKUP_PREFIX,
    };
    let stamp = Local::now().format("%Y%m%d-%H%M%S").to_string();
    let base = format!("{prefix}v{}-{stamp}", sanitize_version(version));
    for n in 1..=999u32 {
        let name = if n == 1 {
            format!("{base}.db")
        } else {
            format!("{base}-{n}.db")
        };
        let candidate = dir.join(name);
        if !candidate.exists() {
            return candidate;
        }
    }
    dir.join(format!("{base}-overflow.db"))
}

fn list_backup_files(dir: &Path) -> Vec<DataBackupRecord> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut records = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let is_auto = name.starts_with(AUTO_BACKUP_PREFIX);
        let is_manual = name.starts_with(MANUAL_BACKUP_PREFIX);
        if (!is_auto && !is_manual) || !name.ends_with(".db") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let created_at = meta
            .modified()
            .ok()
            .map(|t| {
                chrono::DateTime::<Local>::from(t)
                    .format("%Y-%m-%d %H:%M:%S")
                    .to_string()
            })
            .unwrap_or_default();
        records.push((
            meta.modified().ok(),
            DataBackupRecord {
                file_name: name.to_string(),
                path: path.to_string_lossy().to_string(),
                created_at,
                size_bytes: meta.len(),
                is_auto,
            },
        ));
    }
    records.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.file_name.cmp(&a.1.file_name))
    });
    records.into_iter().map(|(_, r)| r).collect()
}

fn prune_auto_backups(dir: &Path, keep: usize) {
    let auto: Vec<DataBackupRecord> = list_backup_files(dir)
        .into_iter()
        .filter(|r| r.is_auto)
        .collect();
    for stale in auto.into_iter().skip(keep.max(1)) {
        if let Err(e) = std::fs::remove_file(&stale.path) {
            tracing::warn!("清理旧自动备份失败 {}: {}", stale.file_name, e);
        }
    }
}

/// 创建一份一致性数据库快照并校验。
///
/// 注意：必须在迁移之前、且此时没有其他写入方时调用（启动阶段满足）。
pub async fn create_backup(
    pool: &SqlitePool,
    db_path: &Path,
    app_version: &str,
    kind: BackupKind,
) -> Result<PathBuf, String> {
    let dir = backup_dir_for_db(db_path);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("无法创建备份目录 {}: {e}", dir.display()))?;

    let candidate = next_backup_path(&dir, kind, app_version);
    let escaped = candidate.to_string_lossy().replace('\'', "''");
    let sql = format!("VACUUM INTO '{escaped}'");
    if let Err(e) = sqlx::query(sqlx::AssertSqlSafe(sql)).execute(pool).await {
        let _ = std::fs::remove_file(&candidate);
        return Err(format!("生成数据库快照失败: {e}"));
    }

    if let Err(e) = verify_backup_file(&candidate).await {
        let _ = std::fs::remove_file(&candidate);
        return Err(e);
    }

    if kind == BackupKind::Auto {
        prune_auto_backups(&dir, AUTO_BACKUP_KEEP);
    }

    Ok(candidate)
}

/// 查找最新一份自动备份文件（按修改时间倒序）。
pub fn latest_auto_backup(backup_dir: &Path) -> Option<PathBuf> {
    list_backup_files(backup_dir)
        .into_iter()
        .find(|r| r.is_auto)
        .map(|r| PathBuf::from(r.path))
}

/// 用备份文件替换故障数据库：原数据库主文件及 `-wal/-shm` 先改名隔离，再换入备份。
///
/// 返回隔离故障库的路径（用于日志与人工排查），备份文件本身保持不动。
pub fn restore_backup_file(backup: &Path, db_path: &Path) -> Result<PathBuf, String> {
    if !backup.is_file() {
        return Err(format!("备份文件不存在: {}", backup.display()));
    }
    let parent = db_path
        .parent()
        .ok_or_else(|| "数据库路径没有父目录".to_string())?;
    std::fs::create_dir_all(parent).map_err(|e| format!("无法创建数据库目录: {e}"))?;

    let stamp = Local::now().format("%Y%m%d-%H%M%S").to_string();
    let stem = db_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("music");
    let failed_db = parent.join(format!("{stem}.failed-{stamp}.db"));
    let temp_path = parent.join(format!(".{stem}.restore-{stamp}.tmp"));

    std::fs::copy(backup, &temp_path).map_err(|e| format!("复制备份文件失败: {e}"))?;

    // 先隔离故障库主文件与 sidecar；记录已移动项以便失败时回滚
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    for suffix in ["", "-wal", "-shm"] {
        let src = sidecar_path(db_path, suffix);
        if src.exists() {
            let dst = sidecar_path(&failed_db, suffix);
            if let Err(e) = std::fs::rename(&src, &dst) {
                for (orig, quarantined) in moved.iter().rev() {
                    let _ = std::fs::rename(quarantined, orig);
                }
                let _ = std::fs::remove_file(&temp_path);
                return Err(format!("隔离故障数据库失败（{}）: {e}", src.display()));
            }
            moved.push((src, dst));
        }
    }

    if let Err(e) = std::fs::rename(&temp_path, db_path) {
        for (orig, quarantined) in moved.iter().rev() {
            let _ = std::fs::rename(quarantined, orig);
        }
        let _ = std::fs::remove_file(&temp_path);
        return Err(format!("写入恢复后的数据库失败: {e}"));
    }

    Ok(failed_db)
}

/// 迁移失败时恢复最新自动备份：恢复前再次校验备份完整性，成功返回被隔离的故障库路径。
///
/// 没有可用自动备份时返回 `Ok(None)`。
pub async fn restore_latest_auto_backup_verified(
    db_path: &Path,
) -> Result<Option<PathBuf>, String> {
    let dir = backup_dir_for_db(db_path);
    let Some(backup) = latest_auto_backup(&dir) else {
        return Ok(None);
    };
    verify_backup_file(&backup).await?;
    restore_backup_file(&backup, db_path).map(Some)
}

// ==================== 供命令层调用的高层接口 ====================

/// 手动立即备份当前数据库。
pub async fn create_manual_backup(db: &Database) -> Result<DataBackupRecord, String> {
    let path = create_backup(
        &db.pool,
        &db.db_path,
        env!("CARGO_PKG_VERSION"),
        BackupKind::Manual,
    )
    .await?;
    let record = list_backup_files(&backup_dir_for_db(&db.db_path))
        .into_iter()
        .find(|r| path.as_path() == Path::new(&r.path))
        .ok_or_else(|| "备份已生成但读取摘要失败".to_string())?;
    Ok(record)
}

/// 查询备份目录、最近备份列表与上次运行版本。
pub async fn get_status(db: &Database) -> Result<DataProtectionStatus, String> {
    let dir = backup_dir_for_db(&db.db_path);
    let last_run_app_version = read_last_run_version(&db.pool).await.ok().flatten();
    Ok(DataProtectionStatus {
        backup_dir: dir.to_string_lossy().to_string(),
        auto_backup_enabled: true,
        keep_count: AUTO_BACKUP_KEEP,
        backups: list_backup_files(&dir),
        last_run_app_version,
        current_app_version: env!("CARGO_PKG_VERSION").to_string(),
    })
}

/// 确保备份目录存在并返回路径（打开目录命令使用）。
pub fn ensure_backup_dir(db: &Database) -> Result<PathBuf, String> {
    let dir = backup_dir_for_db(&db.db_path);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("无法创建备份目录 {}: {e}", dir.display()))?;
    Ok(dir)
}

/// 数据库升级失败时的恢复入口（供 database.rs 调用）。
pub async fn recover_after_failed_migration(db_path: &Path) -> Result<Option<PathBuf>, String> {
    restore_latest_auto_backup_verified(db_path).await
}

/// 启动阶段自动备份：需要时生成快照并返回快照路径。
pub async fn run_auto_backup(
    pool: &SqlitePool,
    db_path: &Path,
    current_version: &str,
) -> Result<(Option<PathBuf>, AutoBackupReason), DatabaseError> {
    let reason = match auto_backup_reason(pool, current_version).await {
        Ok(Some(reason)) => reason,
        Ok(None) => {
            return Ok((
                None,
                AutoBackupReason {
                    pending_migrations: false,
                    version_changed: false,
                },
            ))
        }
        Err(e) => {
            // 读不出 schema 往往意味着数据库本身异常；交给迁移路径报错
            tracing::warn!("检查升级前备份需求失败: {e}");
            return Ok((
                None,
                AutoBackupReason {
                    pending_migrations: false,
                    version_changed: false,
                },
            ));
        }
    };

    match create_backup(pool, db_path, current_version, BackupKind::Auto).await {
        Ok(path) => {
            tracing::info!(
                "自动备份完成（pending_migrations={}, version_changed={}）: {}",
                reason.pending_migrations,
                reason.version_changed,
                path.display()
            );
            Ok((Some(path), reason))
        }
        Err(e) => {
            if reason.pending_migrations {
                // 有待执行迁移但备份失败：不能冒险改结构，返回错误保护原数据
                Err(DatabaseError::BackupFailed(e))
            } else {
                // 仅版本号变化、无 schema 迁移：记录日志，不阻断启动
                tracing::warn!("版本升级前自动备份失败（无待执行迁移，继续启动）: {e}");
                Ok((None, reason))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
    use tempfile::TempDir;

    async fn setup_migrated_db(path: &Path) -> SqlitePool {
        let url = format!("sqlite:{}?mode=rwc", path.to_string_lossy());
        let options = SqliteConnectOptions::from_str(&url)
            .unwrap()
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(2)
            .connect_with(options)
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    async fn insert_song(pool: &SqlitePool, path: &str, title: &str) {
        sqlx::query("INSERT INTO songs (id, title, artist, album, duration, path) VALUES (?, ?, 'a', 'b', 100, ?)")
            .bind(format!("id-{path}"))
            .bind(title)
            .bind(path)
            .execute(pool)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn auto_backup_reason_skips_fresh_db_and_detects_version_change() {
        let tmp = TempDir::new().unwrap();

        // 全新空库（尚未执行任何迁移）不触发备份
        let fresh_path = tmp.path().join("fresh.db");
        let fresh_url = format!("sqlite:{}?mode=rwc", fresh_path.to_string_lossy());
        let fresh_pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(SqliteConnectOptions::from_str(&fresh_url).unwrap())
            .await
            .unwrap();
        assert!(auto_backup_reason(&fresh_pool, "0.16.0")
            .await
            .unwrap()
            .is_none());
        fresh_pool.close().await;

        // 老库（已有表结构与数据）版本变化时需要备份
        let db_path = tmp.path().join("music.db");
        let pool = setup_migrated_db(&db_path).await;
        insert_song(&pool, "/music/a.mp3", "A").await;
        let reason = auto_backup_reason(&pool, "0.16.0").await.unwrap().unwrap();
        assert!(!reason.pending_migrations);
        assert!(reason.version_changed);

        write_last_run_version(&pool, "0.16.0").await.unwrap();
        assert!(auto_backup_reason(&pool, "0.16.0").await.unwrap().is_none());
        pool.close().await;
    }

    #[tokio::test]
    async fn create_backup_is_valid_and_preserves_data() {
        let tmp = TempDir::new().unwrap();
        let db_path = tmp.path().join("music.db");
        let pool = setup_migrated_db(&db_path).await;
        insert_song(&pool, "/music/a.mp3", "晴天").await;

        let backup = create_backup(&pool, &db_path, "0.15.1", BackupKind::Auto)
            .await
            .unwrap();
        assert!(backup.is_file());
        assert_eq!(backup.parent().unwrap(), backup_dir_for_db(&db_path));

        // 归档库应该包含同一首歌（备份是独立的单文件快照）
        let url = format!("sqlite:{}?mode=ro", backup.to_string_lossy());
        let options = SqliteConnectOptions::from_str(&url).unwrap();
        let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
        let title: String =
            sqlx::query_scalar("SELECT title FROM songs WHERE path = '/music/a.mp3'")
                .fetch_one(&mut conn)
                .await
                .unwrap();
        assert_eq!(title, "晴天");
        let _ = conn.close().await;
        pool.close().await;
    }

    #[tokio::test]
    async fn auto_backups_rotate_but_manual_backups_are_kept() {
        let tmp = TempDir::new().unwrap();
        let db_path = tmp.path().join("music.db");
        let pool = setup_migrated_db(&db_path).await;
        insert_song(&pool, "/music/a.mp3", "A").await;

        let manual = create_backup(&pool, &db_path, "0.15.1", BackupKind::Manual)
            .await
            .unwrap();
        for _ in 0..(AUTO_BACKUP_KEEP + 3) {
            create_backup(&pool, &db_path, "0.15.1", BackupKind::Auto)
                .await
                .unwrap();
        }
        let records = list_backup_files(&backup_dir_for_db(&db_path));
        let autos = records.iter().filter(|r| r.is_auto).count();
        let manuals = records.iter().filter(|r| !r.is_auto).count();
        assert_eq!(autos, AUTO_BACKUP_KEEP);
        assert_eq!(manuals, 1);
        assert!(manual.is_file());
        pool.close().await;
    }

    #[tokio::test]
    async fn restore_replaces_failed_db_and_quarantines_original() {
        let tmp = TempDir::new().unwrap();
        let db_path = tmp.path().join("music.db");
        let pool = setup_migrated_db(&db_path).await;
        insert_song(&pool, "/music/a.mp3", "A").await;
        let backup = create_backup(&pool, &db_path, "0.15.1", BackupKind::Auto)
            .await
            .unwrap();
        pool.close().await;

        // 用垃圾内容破坏主库，确认能恢复且故障库被保留
        std::fs::write(&db_path, b"broken-db-content").unwrap();
        let failed = restore_backup_file(&backup, &db_path).unwrap();
        assert!(failed.is_file());
        assert_eq!(std::fs::read(&failed).unwrap(), b"broken-db-content");

        let options = SqliteConnectOptions::from_str(&format!(
            "sqlite:{}?mode=ro",
            db_path.to_string_lossy()
        ))
        .unwrap();
        let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM songs")
            .fetch_one(&mut conn)
            .await
            .unwrap();
        assert_eq!(count, 1);
        let _ = conn.close().await;
    }

    #[tokio::test]
    async fn restore_latest_auto_backup_ignores_manual_backups() {
        let tmp = TempDir::new().unwrap();
        let db_path = tmp.path().join("music.db");
        let pool = setup_migrated_db(&db_path).await;
        insert_song(&pool, "/music/a.mp3", "A").await;
        let dir = backup_dir_for_db(&db_path);
        assert!(latest_auto_backup(&dir).is_none());
        create_backup(&pool, &db_path, "0.15.1", BackupKind::Manual)
            .await
            .unwrap();
        assert!(latest_auto_backup(&dir).is_none());
        create_backup(&pool, &db_path, "0.15.1", BackupKind::Auto)
            .await
            .unwrap();
        assert!(latest_auto_backup(&dir).is_some());
        pool.close().await;
    }
}
