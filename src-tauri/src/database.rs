use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    Pool, Sqlite,
};
use tauri::AppHandle;
use tracing::{debug, error, info, warn};
use ts_rs::TS;

/// 复制 SQLite 数据库（主库 + `-wal` + `-shm`）到新位置。
///
/// 调用前必须已经 [`Database::checkpoint_and_close`]，否则 `-wal` 里还有未落盘的
/// 事务，拷过去会得到一个不完整的库。三个文件按顺序复制，任何一个失败都会
/// 返回 Err，由调用方回退到「继续用原位置」。
fn copy_db_files(from: &std::path::Path, to: &std::path::Path) -> Result<(), String> {
    let base = from
        .file_name()
        .ok_or_else(|| "源数据库路径没有文件名".to_string())?;
    let to_dir = to
        .parent()
        .ok_or_else(|| "目标数据库路径没有父目录".to_string())?;

    // 主库必须存在；-wal / -shm 是可选的（checkpoint 之后通常已被截断）
    std::fs::copy(from, to).map_err(|e| format!("复制 {} 失败: {}", base.to_string_lossy(), e))?;

    for suffix in ["-wal", "-shm"] {
        let src_name = format!("{}{}", base.to_string_lossy(), suffix);
        let src = from.with_file_name(&src_name);
        if src.exists() {
            let dst = to_dir.join(&src_name);
            // 附属文件复制失败不算致命：主库已是完整快照
            if let Err(e) = std::fs::copy(&src, &dst) {
                warn!("复制 {} 失败（忽略）: {}", src.display(), e);
            }
        }
    }

    // 把已有的升级前自动/手动快照一并带到新位置（不覆盖目标已有同名备份）
    let src_backups = crate::data_protection::backup_dir_for_db(from);
    let dst_backups = crate::data_protection::backup_dir_for_db(to);
    if src_backups.is_dir() {
        if let Err(e) = std::fs::create_dir_all(&dst_backups) {
            warn!("创建目标备份目录失败（忽略）: {}", e);
        } else if let Ok(entries) = std::fs::read_dir(&src_backups) {
            for entry in entries.flatten() {
                let path = entry.path();
                let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if !path.is_file() || !name.ends_with(".db") || !name.starts_with("music-") {
                    continue;
                }
                let dst = dst_backups.join(name);
                if !dst.exists() {
                    if let Err(e) = std::fs::copy(&path, &dst) {
                        warn!("复制历史备份 {} 失败（忽略）: {}", name, e);
                    }
                }
            }
        }
    }

    Ok(())
}

#[cfg(feature = "pro-formats")]
mod automix_analysis;
mod cleanup;
mod hidden;
mod history;
mod playlists;
mod settings;
mod songs;
#[cfg(test)]
pub(crate) mod test_support;

/// 歌曲数据结构
#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export)]
pub struct Song {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    /// 专辑歌手（标签 ALBUMARTIST / TPE2 / aART）；缺失时前端回退到歌曲歌手。
    /// None 表示旧库尚未回填（迁移会清空 file_mtime 触发一次重扫）；空文件无此标签也会保持 None。
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    #[sqlx(default)]
    pub album_artist: Option<String>,
    pub duration: f64,
    pub path: String,
    /// 封面 token/旧 base64：只在后端用于落库与生成缩略图，不通过 IPC 传输
    #[serde(skip)]
    #[ts(skip)]
    pub cover: Option<String>,
    pub created_at: DateTime<Utc>,
    /// 源文件 mtime（UNIX 毫秒）。用于增量扫描与「最近添加」排序。
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(type = "number", optional = nullable)]
    #[sqlx(default)]
    pub file_mtime: Option<i64>,
    /// 曲目号（专辑内序号）；标签与文件名都没有时为 None。
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(type = "number", optional = nullable)]
    #[sqlx(default)]
    pub track_number: Option<i64>,
    /// 源文件大小（字节），与 file_mtime 配合做增量扫描：
    /// mtime 相同但 size 不同也判定为文件已变（覆盖 cp -p / rsync -t / 恢复备份）。
    /// 不序列化到前端。
    #[serde(skip)]
    #[sqlx(default)]
    pub file_size: Option<i64>,
    /// 元数据是「解析失败」时的占位值（如 NCM 头部损坏、文件正被写入）。
    ///
    /// 只用于 upsert 决策，**不落库、不进 IPC**：占位记录不得覆盖库里已有的
    /// 正确元数据。否则一次失败的扫描就会把歌手/专辑/时长永久替换成
    /// 「无法播放 / 不支持的格式 / 0」，且只能等下次解析成功才恢复。
    #[serde(skip)]
    #[ts(skip)]
    #[sqlx(default)]
    pub is_placeholder: bool,
}

/// 数据库错误类型
#[derive(thiserror::Error, Debug)]
pub enum DatabaseError {
    #[error("SQL 错误: {0}")]
    Sql(#[from] sqlx::Error),
    #[error("IO 错误: {0}")]
    Io(#[from] std::io::Error),
    #[error("迁移错误: {0}")]
    Migrate(#[from] sqlx::migrate::MigrateError),
    /// 升级前自动备份失败（有待执行迁移时中止启动，保护原数据库）
    #[error("升级前数据备份失败，已中止迁移以保护原数据: {0}")]
    BackupFailed(String),
    /// 参数校验失败（如歌单名称为空/超长），消息直接面向用户展示
    #[error("{0}")]
    InvalidInput(String),
    /// 目标记录不存在（如歌单已被删除）
    #[error("{0}")]
    NotFound(String),
}
/// 数据库管理器
#[derive(Clone)]
pub struct Database {
    pub(crate) pool: Pool<Sqlite>,
    /// 当前数据库文件路径（升级前备份、备份状态查询使用）
    pub(crate) db_path: std::path::PathBuf,
}

impl Database {
    /// 打开指定路径的数据库并跑完迁移。
    ///
    /// 迁移失败时会在外层 [`Database::open_at`] 中被捕获，并尝试恢复升级前自动备份。
    async fn open_at_inner(db_path: &std::path::Path) -> Result<Self, DatabaseError> {
        crate::paths::ensure_db_dir_exists(db_path)
            .map_err(|e| DatabaseError::Io(std::io::Error::new(std::io::ErrorKind::NotFound, e)))?;

        // 只记录文件名而非完整 URL：完整路径会原样进日志/控制台
        // （用户可能直接复制日志到反馈渠道，路径含用户名等敏感信息）
        info!(
            "Initializing database: {}",
            db_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "music.db".to_string())
        );

        // 直接用路径构造连接选项，不走 `sqlite:...?mode=rwc` 字符串解析：
        // Windows 上 canonicalize 得到的 `\\?\` 前缀含 `?`，会被 sqlx 误当成
        // 查询参数起点而报 unknown query parameter。
        // 配置连接选项：启用外键约束（确保 ON DELETE CASCADE 生效）+ WAL 模式
        // busy_timeout: 遇到锁时等待 5s 而非立即报错
        // synchronous=Normal: WAL 模式下推荐配置，性能与安全兼顾
        // cache_size: 负值=KB，-65536=64MB 内存缓存
        let connect_options = SqliteConnectOptions::new()
            .filename(db_path)
            .create_if_missing(true)
            .foreign_keys(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
            .busy_timeout(std::time::Duration::from_secs(5))
            .synchronous(sqlx::sqlite::SqliteSynchronous::Normal)
            .pragma("cache_size", "-65536")
            .pragma("temp_store", "MEMORY");

        // M1 优化：SQLite 单写入模型，5 连接足够；减少内存占用与锁等待
        let pool = SqlitePoolOptions::new()
            .max_connections(5)
            .min_connections(1)
            .connect_with(connect_options)
            .await?;

        // 升级保护：在有老数据且存在未执行迁移 / 应用版本变化时，先做一致性快照。
        // 有未执行迁移却备份失败时直接中止，绝不冒险改结构。
        let (_, backup_reason) =
            crate::data_protection::run_auto_backup(&pool, db_path, env!("CARGO_PKG_VERSION"))
                .await?;

        // 运行迁移
        info!("Running database migrations...");
        if let Err(e) = sqlx::migrate!("./migrations").run(&pool).await {
            pool.close().await;
            return Err(DatabaseError::Migrate(e));
        }

        // 记录本次成功运行的新版本，作为下次升级备份的基线；写失败不阻断启动
        if let Err(e) =
            crate::data_protection::write_last_run_version(&pool, env!("CARGO_PKG_VERSION")).await
        {
            warn!("写入 last_run_app_version 失败: {e}");
        }
        if backup_reason.pending_migrations || backup_reason.version_changed {
            info!(
                "数据库版本保护完成（pending_migrations={}, version_changed={}）",
                backup_reason.pending_migrations, backup_reason.version_changed
            );
        }

        Ok(Self {
            pool,
            db_path: db_path.to_path_buf(),
        })
    }

    /// 打开数据库；若迁移失败，隔离当前故障库并尝试恢复最新自动备份后再试一次。
    async fn open_at(db_path: &std::path::Path) -> Result<Self, DatabaseError> {
        match Self::open_at_inner(db_path).await {
            Ok(db) => Ok(db),
            Err(first_err @ DatabaseError::Migrate(_)) => {
                // 仅对迁移失败做自动恢复：备份失败 / 权限 / IO 错误不在此列，
                // 避免把完好但未备份的数据库误换掉。
                match crate::data_protection::recover_after_failed_migration(db_path).await {
                    Ok(Some(quarantined)) => {
                        warn!(
                            "数据库迁移失败，已隔离故障库到 {}，尝试用最新自动备份恢复: {first_err}",
                            quarantined.display()
                        );
                        match Self::open_at_inner(db_path).await {
                            Ok(db) => Ok(db),
                            Err(second_err) => {
                                error!("恢复自动备份后重新迁移仍失败: {second_err}");
                                Err(second_err)
                            }
                        }
                    }
                    Ok(None) => Err(first_err),
                    Err(restore_err) => {
                        error!("恢复自动备份失败: {restore_err}");
                        Err(first_err)
                    }
                }
            }
            Err(e) => Err(e),
        }
    }

    /// 把 WAL 落盘并关闭连接池（迁移数据库位置前必须做，否则会拷到不完整的文件）。
    async fn checkpoint_and_close(self) -> Result<(), DatabaseError> {
        // TRUNCATE：把 -wal 里的内容全部写回主库并清空它，保证单文件即完整快照
        sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
            .execute(&self.pool)
            .await?;
        self.pool.close().await;
        Ok(())
    }

    /// 初始化数据库。
    ///
    /// # 数据库放在哪
    ///
    /// 数据库跟着**主音乐文件夹**走：`<主音乐文件夹>/.jlocal/music.db`。
    /// 这样重装 / 更新 App（`~/Library/Application Support` 被清掉）后，
    /// 只要音乐文件夹还在，设置、歌单、喜欢、播放历史都还在。
    ///
    /// # 鸡生蛋问题
    ///
    /// 「主音乐文件夹」这个设置本身就存在数据库里，所以启动时靠
    /// `app_data/library-root` 这个一行指针文件定位数据库：
    ///
    /// 1. 指针指向的 `<root>/.jlocal/music.db` 存在 → 直接用它；
    /// 2. 否则回退到旧版位置 `app_data/data/music.db`（没有就新建）。
    ///
    /// 打开后读出 `music_folder` 设置，若它与「当前数据库所在的音乐文件夹」不同
    /// 且目录可用，就把数据库**复制**过去并改写指针。
    ///
    /// # 为什么只在启动时搬
    ///
    /// 运行期换音乐文件夹时数据库连接池已经开着，换池会让正在进行的扫描
    /// 写进旧文件。启动时搬则没有任何并发写入，安全得多。
    ///
    /// # 失败方向
    ///
    /// 复制失败（只读盘、权限不足、磁盘满）一律**保持原状**：继续用当前数据库，
    /// 不改指针。旧库永不删除，所以任何一步失败都不会丢数据。
    pub async fn init(app_handle: &AppHandle) -> Result<Self, DatabaseError> {
        let legacy_path = crate::paths::get_legacy_database_path(app_handle)
            .map_err(|e| DatabaseError::Io(std::io::Error::new(std::io::ErrorKind::NotFound, e)))?;

        let pointer = crate::paths::read_library_root(app_handle);
        let pointed_db = pointer
            .as_ref()
            .map(|root| crate::paths::library_db_path(root));

        // 当前实际打开的位置
        let db_path = match &pointed_db {
            Some(p) if p.exists() => p.clone(),
            _ => legacy_path.clone(),
        };
        // 当前数据库寄存在哪个音乐文件夹里（None = 还在旧版 app_data 位置）
        let current_root = pointer.as_ref().filter(|_| db_path != legacy_path).cloned();

        let mut db = Self::open_at(&db_path).await?;

        // 读出用户配置的主音乐文件夹，判断是否需要搬过去
        let desired = match db.get_setting("music_folder").await {
            Ok(Some(folder)) if !folder.trim().is_empty() => {
                Some(std::path::PathBuf::from(folder.trim()))
            }
            _ => None,
        };

        if let Some(desired) = desired {
            let already_there = current_root.as_ref().is_some_and(|cur| {
                crate::paths::folders_equivalent(&cur.to_string_lossy(), &desired.to_string_lossy())
            });

            if !already_there && desired.is_dir() {
                let target = crate::paths::library_db_path(&desired);
                // 目标已有库 → 说明那个文件夹才是「它的数据」，直接切过去，绝不覆盖
                let need_copy = !target.exists();

                if let Err(e) = crate::paths::ensure_db_dir_exists(&target) {
                    warn!("跳过数据库迁移（无法创建 {}）: {}", target.display(), e);
                } else {
                    let copied = if need_copy {
                        match db.checkpoint_and_close().await {
                            Ok(()) => match copy_db_files(&db_path, &target) {
                                Ok(()) => {
                                    info!("数据库已复制到音乐文件夹: {}", target.display());
                                    true
                                }
                                Err(e) => {
                                    warn!("数据库复制失败，继续使用原位置: {}", e);
                                    false
                                }
                            },
                            Err(e) => {
                                warn!("关闭数据库失败，跳过迁移: {}", e);
                                false
                            }
                        }
                    } else {
                        match db.checkpoint_and_close().await {
                            Ok(()) => true,
                            Err(e) => {
                                warn!("关闭数据库失败，跳过切换: {}", e);
                                false
                            }
                        }
                    };

                    if copied {
                        // 先成功打开目标库再写指针：目标库打不开时回退原库，避免下次启动被
                        // 指到一个无法打开的库（复制/切换失败都不破坏原库）。
                        match Self::open_at(&target).await {
                            Ok(new_db) => {
                                if let Err(e) =
                                    crate::paths::write_library_root(app_handle, &desired)
                                {
                                    warn!("写入库指针失败（下次启动会重新尝试）: {}", e);
                                }
                                db = new_db;
                            }
                            Err(e) => {
                                warn!("目标位置数据库打开失败，回退原库: {}", e);
                                db = Self::open_at(&db_path).await?;
                            }
                        }
                    } else {
                        // 复制/关闭失败：把原库重新打开，保证数据库可用
                        db = Self::open_at(&db_path).await?;
                    }
                }
            }
        }

        info!("Database initialized successfully (foreign_keys + WAL enabled)");
        Ok(db)
    }
}

impl Database {
    /// 测试用构造方法：使用临时数据库文件，跳过 AppHandle 依赖
    /// 仅在 cfg(test) 下编译，不影响生产代码
    #[cfg(test)]
    pub async fn new_test(db_path: &std::path::Path) -> Result<Self, DatabaseError> {
        let connect_options = SqliteConnectOptions::new()
            .filename(db_path)
            .create_if_missing(true)
            .foreign_keys(true)
            .busy_timeout(std::time::Duration::from_secs(5));

        let pool = SqlitePoolOptions::new()
            .max_connections(2)
            .connect_with(connect_options)
            .await?;

        // sqlx::migrate! 在编译时嵌入迁移内容，运行时无需 migrations 目录
        sqlx::migrate!("./migrations").run(&pool).await?;

        Ok(Self {
            pool,
            db_path: db_path.to_path_buf(),
        })
    }
}

/// 歌单摘要（列表页展示用；曲目明细由 `get_playlist_songs` 返回）
#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export)]
pub struct PlaylistSummary {
    pub id: String,
    pub name: String,
    /// 歌单内仍存在于曲库的曲目数
    #[ts(type = "number")]
    pub song_count: i64,
    /// 封面代表曲目（自定义封面优先，否则 position 最小的歌曲路径；空歌单为 None）
    pub cover_path: Option<String>,
}

/// 播放历史数据结构
#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export)]
pub struct PlayHistory {
    // SQLite INTEGER 序列化为 JSON number（不会超 2^53），覆盖 ts-rs 10.x 默认的 bigint
    #[ts(type = "number")]
    pub id: i64,
    pub path: String,
    pub played_at: DateTime<Utc>,
    /// 歌曲总时长（秒），来自 `songs.duration`，不是本次已播放位置
    #[ts(type = "number | null")]
    pub duration: Option<f64>,
    pub completed: Option<i32>,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
}

/// 初始化数据库（供 main.rs 调用）
pub async fn init(app_handle: &AppHandle) -> Result<Database, DatabaseError> {
    Database::init(app_handle).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[tokio::test]
    async fn test_open_at_auto_backup_on_version_change_and_fresh_skip() {
        let tmp = TempDir::new().unwrap();
        let db_path = tmp.path().join("music.db");
        let backup_dir = crate::data_protection::backup_dir_for_db(&db_path);

        // 全新空库：迁移并记录版本，但不产生备份
        let db = Database::open_at(&db_path).await.unwrap();
        assert!(crate::data_protection::latest_auto_backup(&backup_dir).is_none());
        assert_eq!(
            db.get_setting(crate::data_protection::APP_VERSION_SETTING_KEY)
                .await
                .unwrap()
                .as_deref(),
            Some(env!("CARGO_PKG_VERSION"))
        );
        sqlx::query(
            "INSERT INTO songs (id, title, artist, album, duration, path) \
             VALUES ('1', 'A', 'a', 'b', 100, '/m/a.mp3')",
        )
        .execute(&db.pool)
        .await
        .unwrap();
        db.checkpoint_and_close().await.unwrap();

        // 同版本再次打开：无需备份
        let db = Database::open_at(&db_path).await.unwrap();
        assert!(crate::data_protection::latest_auto_backup(&backup_dir).is_none());
        db.checkpoint_and_close().await.unwrap();

        // 模拟旧版本升级：版本号与上次记录不同 → 自动生成快照并更新记录
        let db = Database::open_at(&db_path).await.unwrap();
        db.set_setting(crate::data_protection::APP_VERSION_SETTING_KEY, "0.14.0")
            .await
            .unwrap();
        db.checkpoint_and_close().await.unwrap();

        let db = Database::open_at(&db_path).await.unwrap();
        let backup = crate::data_protection::latest_auto_backup(&backup_dir);
        assert!(backup.is_some(), "版本变化时应生成升级前自动备份");
        assert_eq!(
            db.get_setting(crate::data_protection::APP_VERSION_SETTING_KEY)
                .await
                .unwrap()
                .as_deref(),
            Some(env!("CARGO_PKG_VERSION"))
        );
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM songs")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(count, 1, "升级备份流程不应丢失原有数据");
        db.checkpoint_and_close().await.unwrap();
    }
}
