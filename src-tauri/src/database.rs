use chrono::{DateTime, Utc};
use rayon::prelude::*;
use serde::Serialize;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    Pool, Sqlite,
};
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, Ordering};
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

/// 沿祖先链向上找到第一个**真实存在**的目录。
fn nearest_existing_ancestor(path: &std::path::Path) -> Option<std::path::PathBuf> {
    let mut cur = path.parent();
    while let Some(dir) = cur {
        if dir.exists() {
            return Some(dir.to_path_buf());
        }
        cur = dir.parent();
    }
    None
}

/// 祖先链上是否存在**悬空符号链接**（`lstat` 是链接、但跟随目标后不可达）。
///
/// 二级文件夹以符号链接的形式挂在曲库根下；外接盘未挂载时，该链接本身仍在，
/// 但 `exists()`（跟随目标）返回 `false`。这类「不存在」是**环境暂时不可达**，
/// 而不是用户删除了文件/目录，必须与真实删除区分开。
///
/// 判定方式：沿祖先链向上，遇到真实存在的目录即可停止（其上方的祖先必然可达）；
/// 只要途中发现某个目录不存在但 `lstat` 报告它是符号链接，就说明链断在这里。
fn has_dangling_symlink_ancestor(path: &std::path::Path) -> bool {
    let mut cur = path.parent();
    while let Some(dir) = cur {
        if dir.exists() {
            return false;
        }
        if std::fs::symlink_metadata(dir)
            .map(|meta| meta.file_type().is_symlink())
            .unwrap_or(false)
        {
            return true;
        }
        cur = dir.parent();
    }
    false
}

/// 判断一个「文件不存在」的路径是否可以**确定**为已被删除，从而安全地清理其 DB 记录。
///
/// 判定成立条件（任一）：
///
/// 1. **父目录仍然存在** —— 文件确实从存在的目录里消失了。
/// 2. 父目录也不存在，但**最近存在的祖先仍在曲库根 `music_root` 内** —— 典型场景是
///    用户删掉了整个专辑目录（`Music/Album1/`）：路径的父目录与自身都不存在，
///    而最近存在的祖先就是 `Music`（曲库根本身）或其下的其他子目录。此时曲库区域
///    可达、文件确实没了，可以清理。
///
/// 若都不成立则一律跳过：外接盘/网络盘未挂载、或二级文件夹的符号链接目标临时
/// 不可达时，该区域下**所有**歌曲的 `Path::exists()` 都会返回 `false`。若据此清理，
/// 会把整盘歌曲连同 `liked_songs` / `play_counts` / `play_history`
/// （经 FK ON DELETE CASCADE）一并永久删除，而源文件其实并未删除——属于不可恢复
/// 的数据丢失。
///
/// ⚠️ 二级文件夹的符号链接目标不可达时，最近存在的祖先**仍会落在曲库根内**
/// （链接就挂在根下），单靠条件 2 会误判为「已删除」。因此条件 2 之前必须先排除
/// 悬空符号链接祖孙链（见 [`has_dangling_symlink_ancestor`]）。
///
/// 缺少条件 2 时，整目录被删的歌曲记录将**永不清理**（列表可见、播放/收藏/删除
/// 却全被路径校验拒绝），见 #3。
fn is_path_confirmably_deleted(path: &str, music_root: Option<&std::path::Path>) -> bool {
    let file_path = std::path::Path::new(path);

    // 父目录存在 → 该文件确实从存在的目录中消失了，可安全清理
    if let Some(parent) = file_path.parent() {
        if parent.exists() {
            return true;
        }
    }

    // 祖先链断在悬空符号链接上（外接盘未挂载的二级文件夹）→ 环境不可达，不是删除
    if has_dangling_symlink_ancestor(file_path) {
        return false;
    }

    // 父目录也不存在：只有当最近存在的祖先仍在曲库根内，才说明「曲库区域可达、
    // 只是这个目录被删了」，而不是整片区域（外接盘/链接目标）不可达。
    let (Some(root), Some(ancestor)) = (music_root, nearest_existing_ancestor(file_path)) else {
        return false;
    };
    ancestor.starts_with(root)
}

/// 判断 `path` 是否位于任一 `bases` 等价形式之下（组件级比较）。
///
/// 先比原始形式（零 IO）；都不匹配时再 canonicalize（解析符号链接、`.`/`..`）
/// 比一次。文件可能已不存在（换目录前被删、或旧盘不可达），此时退一步只解析
/// 父目录再拼回文件名 —— 否则「等价路径」保护会在文件缺失时失效。
fn is_path_under_any(path: &std::path::Path, bases: &[std::path::PathBuf]) -> bool {
    if bases.iter().any(|base| path.starts_with(base)) {
        return true;
    }

    if let Ok(canon) = path.canonicalize() {
        return bases.iter().any(|base| canon.starts_with(base));
    }

    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
        return false;
    };
    let Ok(parent_canon) = parent.canonicalize() else {
        return false;
    };
    let joined = parent_canon.join(name);
    bases.iter().any(|base| joined.starts_with(base))
}

/// 在 blocking 线程池中筛出「文件缺失且可确认已删除」的路径。
///
/// 存在性检查是同步 IO，放在 rayon 并行池里执行，避免阻塞 tokio 执行器；
/// 判定规则见 `is_path_confirmably_deleted`。
async fn filter_confirmably_deleted(
    paths: Vec<String>,
    music_root: Option<std::path::PathBuf>,
) -> Result<Vec<String>, DatabaseError> {
    tokio::task::spawn_blocking(move || {
        paths
            .into_par_iter()
            .filter(|path| !std::path::Path::new(path).exists())
            .filter(|path| is_path_confirmably_deleted(path, music_root.as_deref()))
            .collect()
    })
    .await
    .map_err(|e| DatabaseError::Io(std::io::Error::other(e.to_string())))
}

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

/// `INSERT ... ON CONFLICT(path)` 的更新子句。
///
/// `is_placeholder = true` 表示这次扫描没能解析出元数据（NCM 头部损坏、
/// 文件正在被写入、瞬时 IO 错误等）。此时**只刷新封面与增量扫描字段**，
/// 绝不覆盖已有的标题/歌手/专辑/时长 —— 否则库里正确的元数据会被占位值
/// （「无法播放」「不支持的格式」、时长 0）永久替换，且没有自愈路径。
///
/// 新路径仍然正常插入占位记录，保证文件在列表里可见。
fn upsert_conflict_clause(is_placeholder: bool) -> &'static str {
    if is_placeholder {
        " ON CONFLICT(path) DO UPDATE SET \
         cover = COALESCE(excluded.cover, songs.cover), \
         file_mtime = COALESCE(excluded.file_mtime, songs.file_mtime), \
         file_size = COALESCE(excluded.file_size, songs.file_size), \
         track_number = COALESCE(excluded.track_number, songs.track_number)"
    } else {
        " ON CONFLICT(path) DO UPDATE SET \
         title = excluded.title, \
         artist = excluded.artist, \
         album = excluded.album, \
         album_artist = excluded.album_artist, \
         duration = excluded.duration, \
         cover = COALESCE(excluded.cover, songs.cover), \
         file_mtime = COALESCE(excluded.file_mtime, songs.file_mtime), \
         file_size = COALESCE(excluded.file_size, songs.file_size), \
         track_number = COALESCE(excluded.track_number, songs.track_number)"
    }
}

/// 播放历史上限（轮转封顶）。前端历史视图最多展示数百条，一万条足够回溯；
/// 超出后按 played_at 丢最旧行，防止该表随使用时长无上限膨胀。
const PLAY_HISTORY_MAX: i64 = 10_000;

/// 歌单名称长度上限（按 Unicode 字符计，足够常见中英文歌单名）。
const PLAYLIST_NAME_MAX_CHARS: usize = 60;

/// 播放历史写入计数：轮转不必每次播放都跑一遍 1 万行的 NOT IN 删除，
/// 每 100 次（以及进程内首次写入）清理一次即可，最多多保留 99 行。
static PLAY_HISTORY_WRITES: AtomicU64 = AtomicU64::new(0);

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

        // 创建连接字符串
        let db_url = format!("sqlite:{}?mode=rwc", db_path.to_string_lossy());
        // 只记录文件名而非完整 URL：完整路径会原样进日志/控制台
        // （用户可能直接复制日志到反馈渠道，路径含用户名等敏感信息）
        info!(
            "Initializing database: {}",
            db_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "music.db".to_string())
        );

        // 配置连接选项：启用外键约束（确保 ON DELETE CASCADE 生效）+ WAL 模式
        // busy_timeout: 遇到锁时等待 5s 而非立即报错
        // synchronous=Normal: WAL 模式下推荐配置，性能与安全兼顾
        // cache_size: 负值=KB，-65536=64MB 内存缓存
        let connect_options = SqliteConnectOptions::from_str(&db_url)
            .map_err(DatabaseError::from)?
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

    /// 获取所有歌曲（不含封面）
    pub async fn get_songs(&self) -> Result<Vec<Song>, DatabaseError> {
        let songs = sqlx::query_as::<_, Song>(
            r#"
            SELECT 
                s.id,
                s.title,
                s.artist,
                s.album,
                s.album_artist,
                s.duration,
                s.path,
                NULL as cover,
                s.created_at,
                s.file_mtime,
                s.track_number
            FROM songs s
            ORDER BY s.created_at DESC, s.rowid DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(songs)
    }

    /// 获取歌曲封面
    pub async fn get_song_cover(&self, path: &str) -> Result<Option<String>, DatabaseError> {
        // 行存在但 cover 为 NULL 时，fetch_optional 仍返回 Some(row)；
        // 必须按 Option<Option<String>> 解码再 flatten，否则会把合法的「无封面」
        // 当成解码错误，导致上层永远走不到同专辑封面回退。
        let cover: Option<Option<String>> =
            sqlx::query_scalar("SELECT cover FROM songs WHERE path = ?")
                .bind(path)
                .fetch_optional(&self.pool)
                .await?;

        Ok(cover.flatten())
    }

    /// 同专辑封面回退：当前歌曲无封面时，复用同专辑其他歌曲已经提取好的封面 token。
    /// 常见于专辑里只有部分曲目内嵌了封面（如 Live 版 FLAC 有图、MP3 无图）。
    pub async fn get_album_cover_fallback(
        &self,
        path: &str,
    ) -> Result<Option<String>, DatabaseError> {
        let cover: Option<String> = sqlx::query_scalar(
            "SELECT other.cover
             FROM songs cur
             JOIN songs other
               ON other.album = cur.album
              AND other.album != ''
              AND other.path != cur.path
             WHERE cur.path = ?
               AND other.cover IS NOT NULL
               AND other.cover != ''
             ORDER BY (other.artist = cur.artist) DESC, other.rowid ASC
             LIMIT 1",
        )
        .bind(path)
        .fetch_optional(&self.pool)
        .await?
        .flatten();
        Ok(cover)
    }

    /// 批量获取歌曲封面（单次 IN 查询替代 N 次 get_song_cover）
    /// 返回的 HashMap 包含 paths 中所有路径：DB 有记录则映射到 cover（可能为 None），DB 无记录则不包含该 key
    pub async fn get_song_covers_batch(
        &self,
        paths: &[String],
    ) -> Result<std::collections::HashMap<String, Option<String>>, DatabaseError> {
        if paths.is_empty() {
            return Ok(std::collections::HashMap::new());
        }
        // SQLite 默认参数上限 999，MAX_BATCH_SIZE=100 远低于此
        let placeholders = (0..paths.len()).map(|_| "?").collect::<Vec<_>>().join(",");
        let sql = format!(
            "SELECT path, cover FROM songs WHERE path IN ({})",
            placeholders
        );
        let mut query = sqlx::query_as::<_, (String, Option<String>)>(&sql);
        for path in paths {
            query = query.bind(path);
        }
        let rows = query.fetch_all(&self.pool).await?;
        Ok(rows.into_iter().collect())
    }

    /// 更新歌曲封面
    pub async fn update_song_cover(&self, path: &str, cover: &str) -> Result<(), DatabaseError> {
        sqlx::query("UPDATE songs SET cover = ? WHERE path = ?")
            .bind(cover)
            .bind(path)
            .execute(&self.pool)
            .await?;

        Ok(())
    }

    /// 批量更新封面 token（fallback 提取到同目录封面后一次性写回）。
    pub async fn update_song_covers_batch(
        &self,
        covers: &[(String, String)],
    ) -> Result<(), DatabaseError> {
        if covers.is_empty() {
            return Ok(());
        }
        let mut tx = self.pool.begin().await?;
        for (path, cover) in covers {
            sqlx::query("UPDATE songs SET cover = ? WHERE path = ?")
                .bind(cover)
                .bind(path)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// 清空歌曲封面（旧 base64 损坏、无法迁移时使用）
    pub async fn clear_song_cover(&self, path: &str) -> Result<(), DatabaseError> {
        sqlx::query("UPDATE songs SET cover = NULL WHERE path = ?")
            .bind(path)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// 读取仍需迁移的历史 base64 封面（`file:` token 已是新格式）。
    pub async fn get_legacy_cover_rows(
        &self,
        limit: i64,
    ) -> Result<Vec<(String, String)>, DatabaseError> {
        let limit = limit.clamp(1, 100);
        let rows = sqlx::query_as::<_, (String, String)>(
            "SELECT path, cover FROM songs \
             WHERE cover IS NOT NULL AND cover != '' AND cover NOT LIKE 'file:%' \
             LIMIT ?",
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    /// 当前库中所有已落盘的封面 token（供孤儿封面清理使用）。
    pub async fn get_all_cover_tokens(&self) -> Result<Vec<String>, DatabaseError> {
        let tokens =
            sqlx::query_scalar::<_, String>("SELECT cover FROM songs WHERE cover LIKE 'file:%'")
                .fetch_all(&self.pool)
                .await?;
        Ok(tokens)
    }

    /// 获取喜欢的歌曲路径
    pub async fn get_liked_paths(&self) -> Result<Vec<String>, DatabaseError> {
        let paths = sqlx::query_scalar::<_, String>("SELECT path FROM liked_songs")
            .fetch_all(&self.pool)
            .await?;

        Ok(paths)
    }

    /// 获取喜欢的歌曲（通过 JOIN 查询）
    pub async fn get_liked_songs(&self) -> Result<Vec<Song>, DatabaseError> {
        let songs = sqlx::query_as::<_, Song>(
            r#"
            SELECT
                s.id,
                s.title,
                s.artist,
                s.album,
                s.album_artist,
                s.duration,
                s.path,
                NULL as cover,
                s.created_at,
                s.file_mtime,
                s.track_number
            FROM songs s
            INNER JOIN liked_songs l ON s.path = l.path
            ORDER BY s.title
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(songs)
    }

    /// 切换喜欢状态
    ///
    /// liked_songs.path 有外键指向 songs(path)（ON DELETE CASCADE），
    /// 且连接启用了 `foreign_keys(true)`。直接 INSERT 一个不在 songs 中的路径
    /// 会抛 `FOREIGN KEY constraint failed`。因此用 EXISTS 子查询把「歌曲必须已入库」
    /// 这一条件交给 SQL 原子处理：未入库时插入 0 行（静默忽略）而非报错。
    pub async fn toggle_like(&self, path: &str, liked: bool) -> Result<(), DatabaseError> {
        if liked {
            sqlx::query(
                r#"
                INSERT OR IGNORE INTO liked_songs (path)
                SELECT ? WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)
                "#,
            )
            .bind(path)
            .bind(path)
            .execute(&self.pool)
            .await?;
        } else {
            sqlx::query("DELETE FROM liked_songs WHERE path = ?")
                .bind(path)
                .execute(&self.pool)
                .await?;
        }

        Ok(())
    }

    /// 清空所有喜欢
    pub async fn clear_liked_songs(&self) -> Result<usize, DatabaseError> {
        let result = sqlx::query("DELETE FROM liked_songs")
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() as usize)
    }

    /// 插入或更新歌曲 - 返回 (成功数, 失败数)
    /// 使用 QueryBuilder 分批批量插入，避免 N+1 逐条写入
    ///
    /// 按 `&[Song]` 接收而非 `Vec<Song>`：调用方（扫描落库）需要把 `ScanResult`
    /// 原样返回给前端展示「发现/更新 N 首」，若按值接收就必须 `mem::take` 搬空
    /// Vec（前端会看到 0 首）或整体 clone（Song 含 base64 封面，可达 MB 级）。
    pub async fn upsert_songs(&self, songs: &[Song]) -> Result<(usize, usize), DatabaseError> {
        if songs.is_empty() {
            return Ok((0, 0));
        }

        let total = songs.len();
        let mut count = 0usize;
        let mut errors = 0usize;

        // 分批处理：每批 100 首（8 列 × 100 = 800 变量，远低于 SQLite SQLITE_MAX_VARIABLE_NUMBER 限制）
        for chunk in songs.chunks(100) {
            let mut tx = self.pool.begin().await?;
            let mut batch_ok = true;
            // 本批累计数：**只有事务提交成功才计入总数**。
            // 直接累加到 count 会让「前一组成功、后一组失败」的批次在回滚后
            // 被逐条重插时再累加一次，导致返回的入库数虚高（影响 ScanSummary）。
            let mut chunk_count = 0usize;

            // 占位记录与非占位记录走不同的冲突更新策略（见 upsert_conflict_clause）
            for is_placeholder in [false, true] {
                let group: Vec<&Song> = chunk
                    .iter()
                    .filter(|song| song.is_placeholder == is_placeholder)
                    .collect();
                if group.is_empty() {
                    continue;
                }

                let mut query_builder = sqlx::QueryBuilder::new(
                    "INSERT INTO songs (id, title, artist, album, album_artist, duration, path, cover, file_mtime, file_size, track_number) ",
                );
                query_builder.push_values(group, |mut b, song| {
                    b.push_bind(&song.id)
                        .push_bind(&song.title)
                        .push_bind(&song.artist)
                        .push_bind(&song.album)
                        .push_bind(&song.album_artist)
                        .push_bind(song.duration)
                        .push_bind(&song.path)
                        .push_bind(&song.cover)
                        .push_bind(song.file_mtime)
                        .push_bind(song.file_size)
                        .push_bind(song.track_number);
                });
                query_builder.push(upsert_conflict_clause(is_placeholder));

                match query_builder.build().execute(&mut *tx).await {
                    Ok(result) => chunk_count += result.rows_affected() as usize,
                    Err(e) => {
                        error!("Batch upsert failed ({} songs): {}", chunk.len(), e);
                        batch_ok = false;
                        break;
                    }
                }
            }

            if batch_ok {
                tx.commit().await?;
                count += chunk_count;
                continue;
            }

            // 回退到逐条插入以保证部分成功。前几组的计数已随事务回滚作废，重新统计。
            chunk_count = 0;
            if let Err(rb_err) = tx.rollback().await {
                warn!(
                    "Failed to rollback transaction after batch upsert failure: {}",
                    rb_err
                );
            }
            for song in chunk {
                let sql = format!(
                    r#"INSERT INTO songs (id, title, artist, album, album_artist, duration, path, cover, file_mtime, file_size, track_number)
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11){}"#,
                    upsert_conflict_clause(song.is_placeholder)
                );
                match sqlx::query(&sql)
                    .bind(&song.id)
                    .bind(&song.title)
                    .bind(&song.artist)
                    .bind(&song.album)
                    .bind(&song.album_artist)
                    .bind(song.duration)
                    .bind(&song.path)
                    .bind(&song.cover)
                    .bind(song.file_mtime)
                    .bind(song.file_size)
                    .bind(song.track_number)
                    .execute(&self.pool)
                    .await
                {
                    Ok(_) => chunk_count += 1,
                    Err(e) => {
                        errors += 1;
                        error!(
                            "Failed to insert song {:?}: {}",
                            std::path::Path::new(&song.path).file_name(),
                            e
                        );
                    }
                }
            }
            count += chunk_count;
        }

        info!(
            "Inserted/Updated {} songs (total {}), {} errors",
            count, total, errors
        );

        Ok((count, errors))
    }

    /// 获取所有歌曲的 file_mtime 与 file_size，用于增量扫描。
    ///
    /// 返回 `path -> (mtime, size)`；两者都参与「文件是否变更」的判定：
    /// 仅比 mtime 会在 cp -p / rsync -t / 恢复备份等「内容变但 mtime 不变」的场景漏判。
    pub async fn get_all_song_mtimes(
        &self,
    ) -> Result<std::collections::HashMap<String, (i64, Option<i64>)>, DatabaseError> {
        let rows = sqlx::query_as::<_, (String, Option<i64>, Option<i64>)>(
            "SELECT path, file_mtime, file_size FROM songs WHERE file_mtime IS NOT NULL",
        )
        .fetch_all(&self.pool)
        .await?;

        let map = rows
            .into_iter()
            .filter_map(|(path, mtime, size)| mtime.map(|m| (path, (m, size))))
            .collect();
        Ok(map)
    }

    /// 获取库中**全部**歌曲路径。
    ///
    /// 与 [`Self::get_all_song_mtimes`] 的区别：那个带 `WHERE file_mtime IS NOT NULL`
    /// 且返回 mtime/size，供增量扫描比对用；本函数返回无过滤的完整路径集。
    ///
    /// 用途：缩略图回收需要「当前曲库的全部路径」作为有效集。
    /// 复用 mtime 版本会把 `file_mtime IS NULL` 的歌曲（旧版本升级、或 stat 失败的历史
    /// 记录）误判为「不在曲库」，导致其缩略图被当作孤儿删除。
    pub async fn get_all_song_paths(&self) -> Result<Vec<String>, DatabaseError> {
        let paths = sqlx::query_scalar::<_, String>("SELECT path FROM songs")
            .fetch_all(&self.pool)
            .await?;
        Ok(paths)
    }

    /// 增加播放次数
    ///
    /// play_counts 是播放次数的唯一真源（count + last_played）。
    /// 其 path 有外键指向 songs(path)（ON DELETE CASCADE），播放未入库文件时
    /// 直接 INSERT 会抛 `FOREIGN KEY constraint failed`。用 EXISTS 子查询守卫，
    /// 未入库时插入 0 行，而不是让整个写入失败。
    pub async fn increment_play_count(&self, path: &str) -> Result<(), DatabaseError> {
        sqlx::query(
            r#"
            INSERT INTO play_counts (path, count, last_played)
            SELECT ?, 1, CURRENT_TIMESTAMP
            WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)
            ON CONFLICT(path) DO UPDATE SET 
                count = count + 1,
                last_played = CURRENT_TIMESTAMP
            "#,
        )
        .bind(path)
        .bind(path)
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    /// 记录完整的播放历史
    ///
    /// play_history.path 有外键指向 songs(path)（ON DELETE CASCADE），
    /// 播放未入库文件时直接 INSERT 会抛 `FOREIGN KEY constraint failed`。
    /// 用 EXISTS 子查询守卫：未入库时插入 0 行（历史记录本就通过 JOIN songs 展示，
    /// 不存在于 songs 的记录也查不出来）。
    pub async fn add_play_history(
        &self,
        path: &str,
        duration: i64,
        completed: bool,
    ) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;

        sqlx::query(
            r#"
            INSERT INTO play_history (path, duration, completed)
            SELECT ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)
            "#,
        )
        .bind(path)
        .bind(duration)
        .bind(if completed { 1 } else { 0 })
        .bind(path)
        .execute(&mut *tx)
        .await?;

        // 轮转：每 100 次写入（及进程内首次写入）清理一次，避免每次播放
        // 都对 1 万行做 NOT IN 删除；代价是最多多保留 99 条旧记录。
        let writes = PLAY_HISTORY_WRITES.fetch_add(1, Ordering::Relaxed) + 1;
        if writes == 1 || writes.is_multiple_of(100) {
            Self::trim_play_history(&mut tx, PLAY_HISTORY_MAX).await?;
        }

        tx.commit().await?;

        debug!(
            "Recorded play history: {} duration={}s completed={}",
            path, duration, completed
        );

        Ok(())
    }

    /// 保留最新 `max` 条播放历史，删除更旧的。
    ///
    /// 按 played_at DESC + id DESC 保序（同一秒内多条靠 id 决定新旧）。
    /// 表内记录未超上限时子查询覆盖全部行 → NOT IN 不命中任何行 → 0 删除，
    /// 开销仅为一次索引扫描，远小于无轮转时长期膨胀的磁盘代价。
    async fn trim_play_history(
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
        max: i64,
    ) -> Result<(), DatabaseError> {
        sqlx::query(
            r#"
            DELETE FROM play_history
            WHERE id NOT IN (
                SELECT id FROM play_history ORDER BY played_at DESC, id DESC LIMIT ?1
            )
            "#,
        )
        .bind(max)
        .execute(&mut **tx)
        .await?;
        Ok(())
    }

    /// 一次性取回所有歌曲的播放次数（path -> count），供前端启动时拉取并做 O(1) 查询。
    /// 只返回 count > 0 的行；play_counts 以 path 为主键，查询量只与有播放记录的歌曲数相关。
    pub async fn get_play_count_map(&self) -> Result<HashMap<String, i64>, DatabaseError> {
        let rows = sqlx::query_as::<_, (String, i64)>(
            "SELECT path, count FROM play_counts WHERE count > 0",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows.into_iter().collect())
    }

    /// 获取播放次数统计
    /// 获取每首歌最近一次播放时间（path -> UNIX 毫秒），用于「最近播放」排序。
    pub async fn get_play_last_played_map(&self) -> Result<HashMap<String, i64>, DatabaseError> {
        let rows = sqlx::query_as::<_, (String, Option<i64>)>(
            "SELECT path, CAST(strftime('%s', last_played) AS INTEGER) * 1000 \
             FROM play_counts WHERE last_played IS NOT NULL",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .filter_map(|(path, ts)| ts.map(|v| (path, v)))
            .collect())
    }

    /// 仅测试用：验证 `increment_play_count` 的双真源同步（前端只通过
    /// [`Self::get_play_count_map`] 一次性读取整表）
    #[cfg(test)]
    pub async fn get_play_counts(&self) -> Result<Vec<(String, i64)>, DatabaseError> {
        let counts = sqlx::query_as::<_, (String, i64)>(
            "SELECT path, count FROM play_counts ORDER BY count DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(counts)
    }

    /// 获取歌曲的播放次数
    /// 仅测试用（同上）
    #[cfg(test)]
    pub async fn get_song_play_count(&self, path: &str) -> Result<i64, DatabaseError> {
        let count: Option<i64> = sqlx::query_scalar("SELECT count FROM play_counts WHERE path = ?")
            .bind(path)
            .fetch_optional(&self.pool)
            .await?;

        Ok(count.unwrap_or(0))
    }

    /// 获取播放历史
    pub async fn get_play_history(
        &self,
        limit: Option<i64>,
    ) -> Result<Vec<PlayHistory>, DatabaseError> {
        let limit = limit.filter(|&l| l > 0).unwrap_or(100).min(1000);

        let history = sqlx::query_as::<_, PlayHistory>(
            r#"
            SELECT 
                h.*,
                s.title,
                s.artist,
                s.album
            FROM play_history h
            JOIN songs s ON h.path = s.path
            ORDER BY h.played_at DESC, h.id DESC
            LIMIT ?
            "#,
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;

        Ok(history)
    }

    /// 获取最后播放的歌曲（restoreLastSong 后端兜底：前端无 lastSongPath 时使用）
    pub async fn get_last_played_song(&self) -> Result<Option<Song>, DatabaseError> {
        let song = sqlx::query_as::<_, Song>(
            r#"
            SELECT
                s.id,
                s.title,
                s.artist,
                s.album,
                s.album_artist,
                s.duration,
                s.path,
                NULL as cover,
                s.created_at
            FROM play_counts p
            JOIN songs s ON p.path = s.path
            ORDER BY p.last_played DESC
            LIMIT 1
            "#,
        )
        .fetch_optional(&self.pool)
        .await?;

        Ok(song)
    }

    /// 清空播放历史与播放次数。
    ///
    /// 注意 `play_counts.last_played` 会被一并清掉，这会影响
    /// [`Self::get_last_played_song`] 的兜底 —— 清空历史后不再有「上次播放」是合理的。
    pub async fn clear_play_history(&self) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM play_history")
            .execute(&mut *tx)
            .await?;

        sqlx::query("DELETE FROM play_counts")
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        Ok(())
    }

    /// 清理不存在的歌曲 - 分批处理，只查path避免全量加载
    /// 利用 FK ON DELETE CASCADE：删除 songs 时自动清理 play_counts/play_history/liked_songs；
    /// hidden_songs 无 FK 级联，需显式批量删除。
    ///
    /// ⚠️ 数据安全护栏：仅删除「父目录仍存在」的缺失文件。
    /// 若某缺失路径的父目录也不存在（如外接盘未挂载、二级文件夹符号链接目标
    /// 临时不可达），说明整片区域处于临时不可判定状态，此时 `!exists()` 是因为
    /// 挂载点消失而非文件真正被删除。直接删除会级联清掉整盘歌曲的喜欢/播放历史/
    /// 播放次数，且文件既未真正删、记录不可恢复。故一律跳过，待下次可达时再判定。
    pub async fn cleanup_nonexistent_songs(&self) -> Result<usize, DatabaseError> {
        let paths: Vec<String> = sqlx::query_scalar("SELECT path FROM songs")
            .fetch_all(&self.pool)
            .await?;

        // 曲库根：用于判定「整个专辑目录被删」这类父目录也不存在的场景
        // （见 is_path_confirmably_deleted）。读不到设置时退回最保守的判定。
        let music_root = match self.get_setting("music_folder").await {
            Ok(Some(folder)) if !folder.trim().is_empty() => Some(std::path::PathBuf::from(folder)),
            _ => None,
        };

        let non_existent = filter_confirmably_deleted(paths, music_root).await?;

        let removed_count = self.delete_songs_by_paths(&non_existent).await?;

        info!(
            "Cleanup complete: removed {} non-existent songs",
            removed_count
        );
        Ok(removed_count)
    }

    /// 清理指定文件夹下不存在的歌曲（限定范围，避免扫描子文件夹时误删其他文件夹的歌曲）
    pub async fn cleanup_nonexistent_songs_in_folder(
        &self,
        folder_path: &str,
    ) -> Result<usize, DatabaseError> {
        // 空文件夹路径防御：避免 pattern="%" 匹配全表
        if folder_path.trim().is_empty() {
            return Ok(0);
        }

        // 只查询该文件夹下的歌曲路径
        // 规范化：去掉尾部路径分隔符，确保 pattern 以 "/%" 结尾，
        // 避免 "/music/foo%" 误匹配 "/music/foobar" 等兄弟文件夹
        let normalized = folder_path.trim_end_matches('/');
        let escaped = normalized
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let pattern = format!("{}/%", escaped);
        let paths: Vec<String> =
            sqlx::query_scalar("SELECT path FROM songs WHERE path LIKE ?1 ESCAPE '\\'")
                .bind(&pattern)
                .fetch_all(&self.pool)
                .await?;

        if paths.is_empty() {
            return Ok(0);
        }

        // 扫描根即本次清理的判定基准：根下的子目录被整体删除时，
        // 最近存在的祖先就是这个根，可确认为真实删除（见 is_path_confirmably_deleted）。
        let non_existent =
            filter_confirmably_deleted(paths, Some(std::path::PathBuf::from(normalized))).await?;

        let removed_count = self.delete_songs_by_paths(&non_existent).await?;

        info!(
            "Cleanup in folder complete: removed {} non-existent songs",
            removed_count
        );
        Ok(removed_count)
    }

    /// 删除不在 `folder` 下的歌曲记录，返回删除数。
    ///
    /// # 用途：用户更换音乐文件夹
    ///
    /// 换目录后，旧目录的歌曲记录仍在库里，但路径校验
    /// （[`crate::path_validator::is_path_in_music_folder`]）会因路径不在新目录内
    /// 而全部拒绝 —— 它们在列表里可见，播放 / 收藏 / 取歌词 / 删除却都返回
    /// "Access denied"，且没有自愈路径。这里把它们的记录清掉。
    ///
    /// 与 [`Self::cleanup_nonexistent_songs`] 的区别：那个按「文件是否还在磁盘上」
    /// 判定，这个按「是否还在当前曲库根下」判定 —— 换曲库时旧文件通常**仍在**磁盘上，
    /// 所以前者不会清理它们。
    ///
    /// ⚠️ 会经 FK ON DELETE CASCADE 一并删除这些歌曲的喜欢/播放历史/播放次数，
    /// 因此调用方必须确保这是用户的明确意图（更换音乐文件夹），而非被动状态变化。
    pub async fn cleanup_songs_outside_folder(&self, folder: &str) -> Result<usize, DatabaseError> {
        if folder.trim().is_empty() {
            return Ok(0);
        }

        let paths: Vec<String> = sqlx::query_scalar("SELECT path FROM songs")
            .fetch_all(&self.pool)
            .await?;

        // 用 Path::starts_with 做**组件级**比较，而不是字符串前缀：
        // 后者会把 /Music2/a.mp3 误判为 /Music 的子路径。
        // 二级文件夹的歌曲在 DB 里存的是链接路径（`{music_folder}/link/x.mp3`），
        // 因此仍能通过组件级前缀检查，不会被误删。
        //
        // 同时兼顾「等价路径」：用户可能选中与当前曲库**指向同一目录**的另一种写法
        // （符号链接 / `.` `..` / 尾部斜杠）。若只按原始字符串判定，整库都会被判成
        // 范围外 → 级联删除喜欢/播放历史且不可恢复。这里把原始形式与 canonicalize
        // 形式都当作基准：只有两种形式**都**判定为「在外」才真正清理。
        let base = std::path::Path::new(folder);
        let base_aliases = crate::paths::folder_aliases(folder);

        // canonicalize 是同步 IO：原始形式不匹配的路径才走慢路径，且整体放到
        // blocking 池，避免阻塞 tokio 执行器。
        let outside: Vec<String> = tokio::task::spawn_blocking(move || {
            paths
                .into_par_iter()
                .filter(|p| !is_path_under_any(std::path::Path::new(p), &base_aliases))
                .collect()
        })
        .await
        .map_err(|e| DatabaseError::Io(std::io::Error::other(e.to_string())))?;

        if outside.is_empty() {
            return Ok(0);
        }

        // ⚠️ 护栏：新目录必须「看起来像个音乐库」（至少含一个可播放音频文件）才删除。
        //
        // 系统选择器选中的目录必然是目录，所以仅判断「是目录」对最常见的误操作
        // （选错一个空目录）完全无效：所有歌曲都判为范围外 → 整库记录连同喜欢/
        // 播放历史被级联删除且不可恢复。失败方向必须安全：判不过就跳过清理，
        // 后果只是旧记录暂时留着（下次目录有内容后自动清掉），而不是删光。
        //
        // 放在这个唯一删除入口，设置页与启动扫描两个调用点自动都被覆盖 ——
        // 只修调用方的话，被跳过的清理会在下次启动扫描时补删。
        if !crate::paths::folder_contains_audio(base) {
            warn!(
                "Skipped cleanup of {} song(s): '{}' does not look like a music folder \
                 (no playable audio file found). Wrong directory selected?",
                outside.len(),
                folder
            );
            return Ok(0);
        }

        info!(
            "Removing {} song(s) outside the current music folder ({})",
            outside.len(),
            folder
        );
        self.delete_songs_by_paths(&outside).await
    }

    /// 按路径批量删除歌曲记录，返回实际删除的 songs 行数。
    ///
    /// 每批 50 条：既避开 SQLite 的变量数上限，也让长事务尽早释放写锁。
    /// 删除 songs 时 FK ON DELETE CASCADE 会自动清理 play_counts /
    /// play_history / liked_songs；hidden_songs 没有外键，需显式删除。
    async fn delete_songs_by_paths(&self, paths: &[String]) -> Result<usize, DatabaseError> {
        let mut removed_count = 0usize;

        for chunk in paths.chunks(50) {
            let placeholders = vec!["?"; chunk.len()].join(",");
            let mut tx = self.pool.begin().await?;

            let sql_hidden = format!("DELETE FROM hidden_songs WHERE path IN ({})", placeholders);
            let mut query = sqlx::query(&sql_hidden);
            for path in chunk {
                query = query.bind(path);
            }
            query.execute(&mut *tx).await?;

            let sql_songs = format!("DELETE FROM songs WHERE path IN ({})", placeholders);
            let mut query = sqlx::query(&sql_songs);
            for path in chunk {
                query = query.bind(path);
            }
            let result = query.execute(&mut *tx).await?;
            removed_count += result.rows_affected() as usize;

            tx.commit().await?;
        }

        Ok(removed_count)
    }

    // ==================== 隐藏歌曲管理 ====================

    /// 隐藏歌曲
    ///
    /// - `is_auto = true`（扫描时自动隐藏加密歌曲）：**跳过**用户手动取消过隐藏的路径
    ///   （见 [`unhidden_overrides`]），且只对已入库歌曲生效
    /// - `is_auto = false`（用户在 UI 主动隐藏）：表达最新意愿，同时清除该路径的
    ///   「取消隐藏」标记，之后扫描不会再自动隐藏它
    pub async fn hide_song(&self, path: &str, is_auto: bool) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;

        if is_auto {
            // EXISTS 守卫：hidden_songs 对 songs 没有外键，不守时会把未入库路径写进来，
            // 导致 get_hidden_count 与 get_hidden_songs（INNER JOIN）口径不一致。
            sqlx::query(
                r#"
                INSERT OR IGNORE INTO hidden_songs (path)
                SELECT ?1
                WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?1)
                  AND NOT EXISTS (SELECT 1 FROM unhidden_overrides WHERE path = ?1)
                "#,
            )
            .bind(path)
            .execute(&mut *tx)
            .await?;
        } else {
            sqlx::query("DELETE FROM unhidden_overrides WHERE path = ?")
                .bind(path)
                .execute(&mut *tx)
                .await?;

            // INSERT ... SELECT ... WHERE：同样守卫「歌曲必须已入库」
            sqlx::query(
                r#"
                INSERT OR REPLACE INTO hidden_songs (path)
                SELECT ?1 WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?1)
                "#,
            )
            .bind(path)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        debug!("Song hidden (auto: {})", is_auto);
        Ok(())
    }

    /// 取消隐藏歌曲
    ///
    /// 除了删除 hidden_songs 的记录，还会写入 [`unhidden_overrides`] ——
    /// 否则下次扫描的自动隐藏会把用户的取消操作静默撤销。
    pub async fn unhide_song(&self, path: &str) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM hidden_songs WHERE path = ?")
            .bind(path)
            .execute(&mut *tx)
            .await?;

        // EXISTS 守卫：unhidden_overrides 有外键指向 songs(path)，未入库路径会触发
        // FOREIGN KEY constraint failed
        sqlx::query(
            "INSERT OR IGNORE INTO unhidden_overrides (path) \
             SELECT ? WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)",
        )
        .bind(path)
        .bind(path)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        debug!("Song unhidden");
        Ok(())
    }

    /// 检查歌曲是否被隐藏
    /// 仅测试用：生产代码前端无入口（隐藏状态整表存前端 store），
    /// 测试用它验证 EXISTS 过滤与 [`Self::get_hidden_paths`] 口径一致
    #[cfg(test)]
    pub async fn is_song_hidden(&self, path: &str) -> Result<bool, DatabaseError> {
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM hidden_songs WHERE path = ?")
            .bind(path)
            .fetch_one(&self.pool)
            .await?;

        Ok(count > 0)
    }

    /// 获取所有隐藏的歌曲路径
    ///
    /// 用 EXISTS 过滤未入库路径，与计数口径一致
    /// （hidden_songs 对 songs 没有外键，历史数据可能含未入库路径，不过滤会出现
    /// 「计数/路径数量」与「列表长度」不一致）。
    pub async fn get_hidden_paths(&self) -> Result<Vec<String>, DatabaseError> {
        let paths = sqlx::query_scalar::<_, String>(
            "SELECT h.path FROM hidden_songs h \
             WHERE EXISTS (SELECT 1 FROM songs WHERE songs.path = h.path) \
             ORDER BY h.hidden_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(paths)
    }

    /// 批量隐藏歌曲
    ///
    /// - `is_auto = true`：跳过 [`unhidden_overrides`] 中的路径，让用户手动取消隐藏的
    ///   意愿不会被下一次扫描静默撤销
    /// - `is_auto = false`：清除这些路径的「取消隐藏」标记（用户改主意了）
    pub async fn hide_songs_batch(
        &self,
        paths: Vec<String>,
        is_auto: bool,
    ) -> Result<usize, DatabaseError> {
        if paths.is_empty() {
            return Ok(0);
        }

        let mut tx = self.pool.begin().await?;

        let paths = if is_auto {
            let overridden: std::collections::HashSet<String> =
                sqlx::query_scalar("SELECT path FROM unhidden_overrides")
                    .fetch_all(&mut *tx)
                    .await?
                    .into_iter()
                    .collect();
            if overridden.is_empty() {
                paths
            } else {
                paths
                    .into_iter()
                    .filter(|p| !overridden.contains(p))
                    .collect()
            }
        } else {
            for chunk in paths.chunks(500) {
                let placeholders = vec!["?"; chunk.len()].join(",");
                let sql = format!(
                    "DELETE FROM unhidden_overrides WHERE path IN ({})",
                    placeholders
                );
                let mut query = sqlx::query(&sql);
                for path in chunk {
                    query = query.bind(path);
                }
                query.execute(&mut *tx).await?;
            }
            paths
        };

        let mut count = 0usize;

        // EXISTS 守卫：hidden_songs 对 songs 没有外键，直接写入未入库路径会让
        // get_hidden_count（COUNT(*)）与 get_hidden_songs（INNER JOIN）/
        // get_hidden_paths（EXISTS）口径不一致 —— 界面显示「隐藏 N 首」但列表只有 M 首，
        // 而且这些路径不在 songs 表里，扫描也永远清不到它们。
        let mut existing: Vec<String> = Vec::new();
        for chunk in paths.chunks(400) {
            let placeholders = vec!["?"; chunk.len()].join(",");
            let sql = format!("SELECT path FROM songs WHERE path IN ({})", placeholders);
            let mut query = sqlx::query_scalar::<_, String>(&sql);
            for path in chunk {
                query = query.bind(path);
            }
            existing.extend(query.fetch_all(&mut *tx).await?);
        }
        if existing.is_empty() {
            tx.commit().await?;
            return Ok(0);
        }
        let paths = existing;

        // 每条记录只绑定 path；400 条远低于 SQLite 单语句变量上限 999。
        // 使用 INSERT OR IGNORE：已存在的记录不会被覆盖，保留原有的 hidden_at。
        for chunk in paths.chunks(400) {
            let placeholders = (0..chunk.len())
                .map(|_| "(?)")
                .collect::<Vec<_>>()
                .join(",");
            let sql = format!(
                "INSERT OR IGNORE INTO hidden_songs (path) VALUES {}",
                placeholders
            );
            let mut query = sqlx::query(&sql);
            for path in chunk {
                query = query.bind(path);
            }
            let result = query.execute(&mut *tx).await?;
            count += result.rows_affected() as usize;
        }

        tx.commit().await?;
        info!("Batch hidden {} songs", count);
        Ok(count)
    }

    /// 批量取消隐藏
    pub async fn unhide_songs_batch(&self, paths: Vec<String>) -> Result<usize, DatabaseError> {
        if paths.is_empty() {
            return Ok(0);
        }

        let mut tx = self.pool.begin().await?;
        let mut count = 0usize;

        for chunk in paths.chunks(400) {
            let placeholders = vec!["?"; chunk.len()].join(",");

            // 记录「用户取消过隐藏」，否则下次扫描的自动隐藏会把这次操作静默撤销。
            // 一条 SQL 处理整批：`SELECT ... WHERE path IN (...)` 从 songs 取交集，
            // 未入库路径天然被排除，从而满足外键约束（unhidden_overrides.path → songs.path）。
            // （逐个路径单独 INSERT 会产生 N 次数据库往返，没有必要。）
            let sql_override = format!(
                "INSERT OR IGNORE INTO unhidden_overrides (path) \
                 SELECT path FROM songs WHERE path IN ({})",
                placeholders
            );
            let mut query = sqlx::query(&sql_override);
            for path in chunk {
                query = query.bind(path);
            }
            query.execute(&mut *tx).await?;

            let sql = format!("DELETE FROM hidden_songs WHERE path IN ({})", placeholders);
            let mut query = sqlx::query(&sql);
            for path in chunk {
                query = query.bind(path);
            }
            let result = query.execute(&mut *tx).await?;
            count += result.rows_affected() as usize;
        }

        tx.commit().await?;
        info!("Batch unhidden {} songs", count);
        Ok(count)
    }

    /// 清空隐藏列表
    ///
    /// 同时清空「取消隐藏」标记：用户点的是「清空隐藏列表」，期望回到初始状态，
    /// 而不是让之前的取消隐藏意愿继续阻止后续扫描自动隐藏加密歌曲。
    pub async fn clear_hidden_songs(&self) -> Result<usize, DatabaseError> {
        let mut tx = self.pool.begin().await?;

        let result = sqlx::query("DELETE FROM hidden_songs")
            .execute(&mut *tx)
            .await?;

        sqlx::query("DELETE FROM unhidden_overrides")
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;

        let count = result.rows_affected() as usize;
        info!("Cleared {} hidden songs", count);
        Ok(count)
    }

    /// 获取隐藏歌曲数量
    /// 仅测试用（同 is_song_hidden）
    #[cfg(test)]
    pub async fn get_hidden_count(&self) -> Result<i64, DatabaseError> {
        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM hidden_songs h \
             WHERE EXISTS (SELECT 1 FROM songs WHERE songs.path = h.path)",
        )
        .fetch_one(&self.pool)
        .await?;

        Ok(count)
    }

    // ==================== 歌单管理 ====================

    /// 校验并规范化歌单名称：去首尾空白、非空、长度有上限。
    fn normalize_playlist_name(name: &str) -> Result<String, DatabaseError> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(DatabaseError::InvalidInput("歌单名称不能为空".to_string()));
        }
        if trimmed.chars().count() > PLAYLIST_NAME_MAX_CHARS {
            return Err(DatabaseError::InvalidInput(format!(
                "歌单名称不能超过 {} 个字符",
                PLAYLIST_NAME_MAX_CHARS
            )));
        }
        Ok(trimmed.to_string())
    }

    /// 创建歌单，返回新歌单摘要（0 首、无封面）。
    pub async fn create_playlist(&self, name: &str) -> Result<PlaylistSummary, DatabaseError> {
        let name = Self::normalize_playlist_name(name)?;
        let id = uuid::Uuid::new_v4().to_string();
        let sort_order: i64 =
            sqlx::query_scalar("SELECT COALESCE(MIN(sort_order), 1) - 1 FROM playlists")
                .fetch_one(&self.pool)
                .await?;
        sqlx::query("INSERT INTO playlists (id, name, sort_order) VALUES (?, ?, ?)")
            .bind(&id)
            .bind(&name)
            .bind(sort_order)
            .execute(&self.pool)
            .await?;
        debug!("Created playlist: {} ({})", name, id);
        Ok(PlaylistSummary {
            id,
            name,
            song_count: 0,
            cover_path: None,
        })
    }

    /// 重命名歌单（同步刷新 updated_at 供列表排序）。
    pub async fn rename_playlist(&self, id: &str, name: &str) -> Result<(), DatabaseError> {
        let name = Self::normalize_playlist_name(name)?;
        let result = sqlx::query(
            "UPDATE playlists SET name = ?, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?",
        )
        .bind(&name)
        .bind(id)
        .execute(&self.pool)
        .await?;
        if result.rows_affected() == 0 {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }
        Ok(())
    }

    /// 删除歌单（playlist_songs 经外键 ON DELETE CASCADE 一并清理）。
    pub async fn delete_playlist(&self, id: &str) -> Result<(), DatabaseError> {
        let result = sqlx::query("DELETE FROM playlists WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        if result.rows_affected() == 0 {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }
        Ok(())
    }

    /// 获取全部歌单摘要（最近更新的在前；含曲目数与封面代表曲目）。
    ///
    /// cover_path 优先取用户自定义的封面曲目（仍在该歌单中时），否则回退到歌单内
    /// position 最小的歌曲路径（前端用该曲封面做歌单封面）。
    /// 计数与封面都只取仍存在于 songs 的行 —— 关联表有外键级联，正常不会出现孤儿，
    /// 这里 JOIN 兜底保证口径与「歌单详情」列表一致。
    pub async fn get_playlists(&self) -> Result<Vec<PlaylistSummary>, DatabaseError> {
        let playlists = sqlx::query_as::<_, PlaylistSummary>(
            r#"
            SELECT
                p.id,
                p.name,
                (SELECT COUNT(*)
                   FROM playlist_songs ps
                   JOIN songs s ON s.path = ps.path
                  WHERE ps.playlist_id = p.id
                    AND NOT EXISTS (
                      SELECT 1 FROM hidden_songs h WHERE h.path = ps.path
                    )) AS song_count,
                COALESCE(
                  (SELECT ps.path
                     FROM playlist_songs ps
                     JOIN songs s ON s.path = ps.path
                    WHERE ps.playlist_id = p.id
                      AND ps.path = p.cover_song_path
                    LIMIT 1),
                  (SELECT ps.path
                     FROM playlist_songs ps
                    WHERE ps.playlist_id = p.id
                    ORDER BY ps.position ASC, ps.added_at ASC, ps.rowid ASC
                    LIMIT 1)
                ) AS cover_path
            FROM playlists p
            ORDER BY p.sort_order ASC, p.updated_at DESC, p.rowid DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(playlists)
    }

    /// 设置 / 重置歌单封面曲目。
    ///
    /// `path` 必须是该歌单内仍存在于曲库的歌曲；传 `None` 恢复默认首曲封面。
    pub async fn set_playlist_cover(
        &self,
        id: &str,
        path: Option<&str>,
    ) -> Result<(), DatabaseError> {
        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM playlists WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        if exists.is_none() {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }

        if let Some(cover_path) = path {
            let in_playlist: Option<i64> = sqlx::query_scalar(
                "SELECT 1
                   FROM playlist_songs ps
                   JOIN songs s ON s.path = ps.path
                  WHERE ps.playlist_id = ? AND ps.path = ?",
            )
            .bind(id)
            .bind(cover_path)
            .fetch_optional(&self.pool)
            .await?;
            if in_playlist.is_none() {
                return Err(DatabaseError::InvalidInput(
                    "所选封面歌曲不在该歌单中".to_string(),
                ));
            }
        }

        sqlx::query(
            "UPDATE playlists SET cover_song_path = ?, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?",
        )
        .bind(path)
        .bind(id)
        .execute(&self.pool)
        .await?;
        debug!("Updated playlist cover: {} -> {:?}", id, path);
        Ok(())
    }

    /// 获取全部自定义歌手头像映射：artist_key（小写）→ 选用的歌曲路径。
    pub async fn get_artist_covers(&self) -> Result<HashMap<String, String>, DatabaseError> {
        let rows: Vec<(String, String)> =
            sqlx::query_as("SELECT artist_key, song_path FROM artist_covers")
                .fetch_all(&self.pool)
                .await?;
        Ok(rows.into_iter().collect())
    }

    /// 设置 / 重置歌手头像封面。
    ///
    /// `artist_key` 为歌手分组键（统一转小写存储）；`song_path` 必须是曲库中存在的歌曲，
    /// 传 `None` 删除自定义映射、恢复默认头像。
    pub async fn set_artist_cover(
        &self,
        artist_key: &str,
        song_path: Option<&str>,
    ) -> Result<(), DatabaseError> {
        let key = artist_key.trim().to_lowercase();
        if key.is_empty() {
            return Err(DatabaseError::InvalidInput("歌手标识不能为空".to_string()));
        }

        if let Some(cover_path) = song_path {
            let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM songs WHERE path = ?")
                .bind(cover_path)
                .fetch_optional(&self.pool)
                .await?;
            if exists.is_none() {
                return Err(DatabaseError::InvalidInput(
                    "所选封面歌曲不存在于曲库中".to_string(),
                ));
            }
            sqlx::query(
                "INSERT INTO artist_covers (artist_key, song_path) VALUES (?, ?)
                 ON CONFLICT(artist_key) DO UPDATE SET song_path = excluded.song_path",
            )
            .bind(&key)
            .bind(cover_path)
            .execute(&self.pool)
            .await?;
        } else {
            sqlx::query("DELETE FROM artist_covers WHERE artist_key = ?")
                .bind(&key)
                .execute(&self.pool)
                .await?;
        }
        debug!("Updated artist cover: {} -> {:?}", key, song_path);
        Ok(())
    }

    /// 获取歌单内歌曲（按加入顺序 / position 升序）。
    pub async fn get_playlist_songs(&self, playlist_id: &str) -> Result<Vec<Song>, DatabaseError> {
        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM playlists WHERE id = ?")
            .bind(playlist_id)
            .fetch_optional(&self.pool)
            .await?;
        if exists.is_none() {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }

        let songs = sqlx::query_as::<_, Song>(
            r#"
            SELECT
                s.id,
                s.title,
                s.artist,
                s.album,
                s.album_artist,
                s.duration,
                s.path,
                NULL as cover,
                s.created_at
            FROM playlist_songs ps
            JOIN songs s ON s.path = ps.path
            WHERE ps.playlist_id = ?
            ORDER BY ps.position ASC, ps.added_at ASC, ps.rowid ASC
            "#,
        )
        .bind(playlist_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(songs)
    }

    /// 获取歌单内歌曲路径（可按 playlist_id 限定；None 返回全部歌单去重后的歌曲路径）。
    pub async fn get_playlist_song_paths(
        &self,
        playlist_id: Option<&str>,
    ) -> Result<Vec<String>, DatabaseError> {
        let paths = if let Some(id) = playlist_id {
            sqlx::query_scalar::<_, String>(
                r#"
                SELECT DISTINCT ps.path
                FROM playlist_songs ps
                JOIN playlists p ON p.id = ps.playlist_id
                WHERE ps.playlist_id = ?
                "#,
            )
            .bind(id)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query_scalar::<_, String>("SELECT DISTINCT path FROM playlist_songs")
                .fetch_all(&self.pool)
                .await?
        };
        Ok(paths)
    }

    /// 查询包含指定歌曲的歌单 ID 列表（按歌单最近更新排序），用于「正在播放」定位歌单。
    pub async fn get_playlists_containing_song(
        &self,
        path: &str,
    ) -> Result<Vec<String>, DatabaseError> {
        let ids = sqlx::query_scalar::<_, String>(
            r#"
            SELECT ps.playlist_id
            FROM playlist_songs ps
            JOIN playlists p ON p.id = ps.playlist_id
            WHERE ps.path = ?
            ORDER BY p.updated_at DESC, p.rowid DESC
            "#,
        )
        .bind(path)
        .fetch_all(&self.pool)
        .await?;
        Ok(ids)
    }

    /// 向歌单批量添加歌曲，返回实际新增数。
    ///
    /// - 输入路径去重并保持顺序；
    /// - 仅添加已入库歌曲（EXISTS 守卫，避免触发外键失败）；
    /// - 已在歌单中的歌曲由 `INSERT OR IGNORE` 跳过（(playlist_id, path) 主键）；
    /// - 新歌 position 从当前最大值 +1 递增，保证追加在末尾、原有顺序不变。
    pub async fn add_songs_to_playlist(
        &self,
        playlist_id: &str,
        paths: &[String],
    ) -> Result<usize, DatabaseError> {
        let mut tx = self.pool.begin().await?;

        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM playlists WHERE id = ?")
            .bind(playlist_id)
            .fetch_optional(&mut *tx)
            .await?;
        if exists.is_none() {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }

        let max_position: Option<i64> =
            sqlx::query_scalar("SELECT MAX(position) FROM playlist_songs WHERE playlist_id = ?")
                .bind(playlist_id)
                .fetch_one(&mut *tx)
                .await?;
        let mut next_position = max_position.map(|p| p + 1).unwrap_or(0);

        let mut seen = std::collections::HashSet::new();
        let mut added = 0usize;

        for path in paths {
            if !seen.insert(path.as_str()) {
                continue;
            }
            let result = sqlx::query(
                r#"
                INSERT OR IGNORE INTO playlist_songs (playlist_id, path, position)
                SELECT ?1, ?2, ?3
                WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?2)
                "#,
            )
            .bind(playlist_id)
            .bind(path)
            .bind(next_position)
            .execute(&mut *tx)
            .await?;
            if result.rows_affected() > 0 {
                added += 1;
                next_position += 1;
            }
        }

        if added > 0 {
            sqlx::query("UPDATE playlists SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?")
                .bind(playlist_id)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;
        debug!("Added {} song(s) to playlist {}", added, playlist_id);
        Ok(added)
    }

    /// 从歌单移除单曲（幂等：歌曲不在歌单时不报错）。
    pub async fn remove_song_from_playlist(
        &self,
        playlist_id: &str,
        path: &str,
    ) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;
        let result = sqlx::query("DELETE FROM playlist_songs WHERE playlist_id = ? AND path = ?")
            .bind(playlist_id)
            .bind(path)
            .execute(&mut *tx)
            .await?;
        if result.rows_affected() > 0 {
            // 被移出的正好是自定义封面曲目时清空指向，避免重新加入后又意外恢复旧封面
            sqlx::query(
                "UPDATE playlists SET cover_song_path = NULL
                  WHERE id = ? AND cover_song_path IS NOT NULL
                    AND NOT EXISTS (
                      SELECT 1 FROM playlist_songs ps
                       WHERE ps.playlist_id = playlists.id AND ps.path = playlists.cover_song_path
                    )",
            )
            .bind(playlist_id)
            .execute(&mut *tx)
            .await?;
            sqlx::query("UPDATE playlists SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?")
                .bind(playlist_id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// 从歌单批量移除歌曲，返回实际移除数。
    pub async fn remove_songs_from_playlist(
        &self,
        playlist_id: &str,
        paths: &[String],
    ) -> Result<usize, DatabaseError> {
        if paths.is_empty() {
            return Ok(0);
        }
        let mut tx = self.pool.begin().await?;
        let mut removed = 0usize;

        for chunk in paths.chunks(400) {
            let placeholders = vec!["?"; chunk.len()].join(",");
            let sql = format!(
                "DELETE FROM playlist_songs WHERE playlist_id = ? AND path IN ({})",
                placeholders
            );
            let mut query = sqlx::query(&sql);
            query = query.bind(playlist_id);
            for path in chunk {
                query = query.bind(path);
            }
            let result = query.execute(&mut *tx).await?;
            removed += result.rows_affected() as usize;
        }

        if removed > 0 {
            // 自定义封面曲目被移出时清空指向，下次读取自动回退到首曲封面
            sqlx::query(
                "UPDATE playlists SET cover_song_path = NULL
                  WHERE id = ? AND cover_song_path IS NOT NULL
                    AND NOT EXISTS (
                      SELECT 1 FROM playlist_songs ps
                       WHERE ps.playlist_id = playlists.id AND ps.path = playlists.cover_song_path
                    )",
            )
            .bind(playlist_id)
            .execute(&mut *tx)
            .await?;
            sqlx::query("UPDATE playlists SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?")
                .bind(playlist_id)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;
        debug!("Removed {} song(s) from playlist {}", removed, playlist_id);
        Ok(removed)
    }

    /// 调整歌单内歌曲顺序（拖拽排序）。
    ///
    /// `ordered_paths` 中的歌曲按给定顺序排在最前，未出现在列表里的歌单内歌曲
    /// 按原有顺序追加到末尾 —— 前端只展示了未隐藏歌曲时也不会丢失其余歌曲。
    pub async fn reorder_playlist_songs(
        &self,
        playlist_id: &str,
        ordered_paths: &[String],
    ) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;
        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM playlists WHERE id = ?")
            .bind(playlist_id)
            .fetch_optional(&mut *tx)
            .await?;
        if exists.is_none() {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }

        let current: Vec<String> = sqlx::query_scalar(
            "SELECT path FROM playlist_songs WHERE playlist_id = ?
             ORDER BY position ASC, added_at ASC, rowid ASC",
        )
        .bind(playlist_id)
        .fetch_all(&mut *tx)
        .await?;

        let current_set: std::collections::HashSet<&str> =
            current.iter().map(|p| p.as_str()).collect();
        let mut final_order: Vec<String> = Vec::with_capacity(current.len());
        let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
        for path in ordered_paths {
            if current_set.contains(path.as_str()) && seen.insert(path.clone()) {
                final_order.push(path.clone());
            }
        }
        for path in current {
            if seen.insert(path.clone()) {
                final_order.push(path);
            }
        }

        for (index, path) in final_order.iter().enumerate() {
            sqlx::query(
                "UPDATE playlist_songs SET position = ? WHERE playlist_id = ? AND path = ?",
            )
            .bind(index as i64)
            .bind(playlist_id)
            .bind(path)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query(
            "UPDATE playlists SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?",
        )
        .bind(playlist_id)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        debug!("Reordered playlist {}", playlist_id);
        Ok(())
    }

    /// 按给定顺序重排歌单列表（左侧歌单页拖拽排序）。
    pub async fn reorder_playlists(&self, ordered_ids: &[String]) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;
        for (index, id) in ordered_ids.iter().enumerate() {
            sqlx::query("UPDATE playlists SET sort_order = ? WHERE id = ?")
                .bind(index as i64)
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// 复制歌单（含曲目顺序与自定义封面），返回新歌单摘要。
    pub async fn duplicate_playlist(&self, id: &str) -> Result<PlaylistSummary, DatabaseError> {
        let source: Option<(String, Option<String>)> =
            sqlx::query_as("SELECT name, cover_song_path FROM playlists WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;
        let (source_name, source_cover) =
            source.ok_or_else(|| DatabaseError::NotFound("歌单不存在或已被删除".to_string()))?;

        let paths: Vec<String> = sqlx::query_scalar(
            "SELECT path FROM playlist_songs WHERE playlist_id = ?
             ORDER BY position ASC, added_at ASC, rowid ASC",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?;

        let suffix = " (副本)";
        let max_base_chars = PLAYLIST_NAME_MAX_CHARS.saturating_sub(suffix.chars().count());
        let base: String = source_name.chars().take(max_base_chars).collect();
        let new_name = format!("{}{}", base.trim_end(), suffix);
        let new_id = uuid::Uuid::new_v4().to_string();

        let mut tx = self.pool.begin().await?;
        let sort_order: i64 =
            sqlx::query_scalar("SELECT COALESCE(MIN(sort_order), 1) - 1 FROM playlists")
                .fetch_one(&mut *tx)
                .await?;
        sqlx::query("INSERT INTO playlists (id, name, sort_order) VALUES (?, ?, ?)")
            .bind(&new_id)
            .bind(&new_name)
            .bind(sort_order)
            .execute(&mut *tx)
            .await?;
        for (index, path) in paths.iter().enumerate() {
            sqlx::query(
                "INSERT OR IGNORE INTO playlist_songs (playlist_id, path, position) VALUES (?, ?, ?)",
            )
            .bind(&new_id)
            .bind(path)
            .bind(index as i64)
            .execute(&mut *tx)
            .await?;
        }
        if let Some(cover) = source_cover {
            if paths.iter().any(|p| p == &cover) {
                sqlx::query("UPDATE playlists SET cover_song_path = ? WHERE id = ?")
                    .bind(&cover)
                    .bind(&new_id)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        tx.commit().await?;

        let summary = sqlx::query_as::<_, PlaylistSummary>(
            r#"
            SELECT
                p.id,
                p.name,
                (SELECT COUNT(*)
                   FROM playlist_songs ps
                   JOIN songs s ON s.path = ps.path
                  WHERE ps.playlist_id = p.id
                    AND NOT EXISTS (
                      SELECT 1 FROM hidden_songs h WHERE h.path = ps.path
                    )) AS song_count,
                COALESCE(
                  (SELECT ps.path
                     FROM playlist_songs ps
                     JOIN songs s ON s.path = ps.path
                    WHERE ps.playlist_id = p.id
                      AND ps.path = p.cover_song_path
                    LIMIT 1),
                  (SELECT ps.path
                     FROM playlist_songs ps
                    WHERE ps.playlist_id = p.id
                    ORDER BY ps.position ASC, ps.added_at ASC, ps.rowid ASC
                    LIMIT 1)
                ) AS cover_path
            FROM playlists p
            WHERE p.id = ?
            "#,
        )
        .bind(&new_id)
        .fetch_one(&self.pool)
        .await?;

        debug!("Duplicated playlist {} -> {} ({})", id, new_name, new_id);
        Ok(summary)
    }

    // ==================== 设置管理 ====================

    /// 获取设置
    pub async fn get_setting(&self, key: &str) -> Result<Option<String>, DatabaseError> {
        let value: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
            .bind(key)
            .fetch_optional(&self.pool)
            .await?;

        Ok(value)
    }

    /// 保存设置
    pub async fn set_setting(&self, key: &str, value: &str) -> Result<(), DatabaseError> {
        sqlx::query(
            r#"
            INSERT INTO settings (key, value) 
            VALUES (?1, ?2)
            ON CONFLICT(key) DO UPDATE SET 
                value = excluded.value,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(key)
        .bind(value)
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    // ==================== 日志管理 ====================
    // 日志已迁移至 `crate::app_log`（内存环形缓冲 + tracing subscriber），
    // 不再走 SQLite：原 app_logs 表零写入方，且无上限轮转会持续膨胀。

    /// 测试用构造方法：使用临时数据库文件，跳过 AppHandle 依赖
    /// 仅在 cfg(test) 下编译，不影响生产代码
    #[cfg(test)]
    pub async fn new_test(db_path: &std::path::Path) -> Result<Self, DatabaseError> {
        let db_url = format!("sqlite:{}?mode=rwc", db_path.to_string_lossy());
        let connect_options = SqliteConnectOptions::from_str(&db_url)
            .map_err(DatabaseError::from)?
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
    #[ts(type = "number | null")]
    pub duration: Option<i64>,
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

    /// 构造测试 Song
    fn make_song(path: &str, title: &str) -> Song {
        Song {
            id: format!("id-{}", path),
            title: title.to_string(),
            artist: "TestArtist".to_string(),
            album: "TestAlbum".to_string(),
            album_artist: None,
            duration: 180.0,
            path: path.to_string(),
            cover: None,
            created_at: Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        }
    }

    /// 创建临时数据库并应用迁移
    async fn setup_db() -> (Database, TempDir) {
        let tmp = TempDir::new().expect("Failed to create temp dir");
        let db_path = tmp.path().join("test.db");
        let db = Database::new_test(&db_path)
            .await
            .expect("Failed to init test db");
        (db, tmp)
    }

    #[tokio::test]
    async fn test_get_songs_empty() {
        let (db, _tmp) = setup_db().await;
        let songs = db.get_songs().await.expect("get_songs failed");
        assert!(songs.is_empty(), "空库应返回空 Vec");
    }

    #[tokio::test]
    async fn test_upsert_and_get_songs() {
        let (db, _tmp) = setup_db().await;
        let song = make_song("/music/a.mp3", "SongA");
        let (success, errors) = db
            .upsert_songs(std::slice::from_ref(&song))
            .await
            .expect("upsert failed");
        assert_eq!(success, 1);
        assert_eq!(errors, 0);

        let songs = db.get_songs().await.expect("get_songs failed");
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].path, "/music/a.mp3");
        assert_eq!(songs[0].title, "SongA");
    }

    #[tokio::test]
    async fn test_upsert_songs_conflict_update() {
        // 同 path 不同 title 应触发 ON CONFLICT(path) DO UPDATE
        let (db, _tmp) = setup_db().await;
        let s1 = make_song("/music/dup.mp3", "OldTitle");
        db.upsert_songs(&[s1]).await.unwrap();

        let mut s2 = make_song("/music/dup.mp3", "NewTitle");
        s2.artist = "NewArtist".to_string();
        db.upsert_songs(&[s2]).await.unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1, "同 path 应去重");
        assert_eq!(songs[0].title, "NewTitle");
        assert_eq!(songs[0].artist, "NewArtist");
    }

    #[tokio::test]
    async fn test_upsert_placeholder_does_not_overwrite_real_metadata() {
        // 回归 #5：NCM 解析失败时写入的占位记录不得覆盖库里已有的正确元数据。
        // 否则一次失败的扫描（头部损坏 / 文件正被写入 / 瞬时 IO 错误）会把
        // 歌手、专辑、时长永久替换成「无法播放 / 不支持的格式 / 0」。
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/a.ncm", "真实标题")])
            .await
            .unwrap();

        let mut placeholder = make_song("/music/a.ncm", "a [网易云加密格式]");
        placeholder.artist = "无法播放".to_string();
        placeholder.album = "不支持的格式".to_string();
        placeholder.duration = 0.0;
        placeholder.is_placeholder = true;
        db.upsert_songs(&[placeholder]).await.unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, "真实标题", "占位记录不得覆盖正确标题");
        assert_eq!(songs[0].artist, "TestArtist", "占位记录不得覆盖正确歌手");
        assert_eq!(songs[0].album, "TestAlbum", "占位记录不得覆盖正确专辑");
        assert_eq!(songs[0].duration, 180.0, "占位记录不得把时长清零");
    }

    #[tokio::test]
    async fn test_upsert_placeholder_inserts_new_row() {
        // 新路径的占位记录仍应入库，保证文件在列表里可见
        let (db, _tmp) = setup_db().await;
        let mut placeholder = make_song("/music/new.ncm", "new [网易云加密格式]");
        placeholder.artist = "无法播放".to_string();
        placeholder.album = "不支持的格式".to_string();
        placeholder.is_placeholder = true;

        db.upsert_songs(&[placeholder]).await.unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1, "新路径的占位记录必须入库");
        assert_eq!(songs[0].title, "new [网易云加密格式]");
    }

    #[tokio::test]
    async fn test_upsert_real_metadata_replaces_placeholder() {
        // 解析成功后应覆盖旧占位值（自愈路径）
        let (db, _tmp) = setup_db().await;
        let mut placeholder = make_song("/music/b.ncm", "b [网易云加密格式]");
        placeholder.artist = "无法播放".to_string();
        placeholder.album = "不支持的格式".to_string();
        placeholder.is_placeholder = true;
        db.upsert_songs(&[placeholder]).await.unwrap();

        db.upsert_songs(&[make_song("/music/b.ncm", "解析成功")])
            .await
            .unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, "解析成功");
        assert_eq!(songs[0].artist, "TestArtist");
    }

    #[tokio::test]
    async fn test_upsert_songs_fallback_counts_once() {
        // 回归：占位组批量失败时，先前已计入的非占位组会随事务回滚，
        // 旧的累加方式在逐条重插后还会再加一次 —— 返回的入库数虚高，
        // 直接让 ScanSummary 的「成功入库 N 首」失真。
        let (db, _tmp) = setup_db().await;

        let real = make_song("/music/real.mp3", "Real"); // 非占位组，先执行成功
        let mut ph1 = make_song("/music/p1.ncm", "P1");
        ph1.is_placeholder = true;
        let mut ph2 = make_song("/music/p2.ncm", "P2");
        ph2.is_placeholder = true;
        ph2.id = ph1.id.clone(); // 主键冲突 → 占位组整批失败，触发逐条回退

        let (success, errors) = db.upsert_songs(&[real, ph1, ph2]).await.unwrap();

        assert_eq!(success, 2, "实际入库 real + ph1，返回值不得重复计数");
        assert_eq!(errors, 1, "ph2 主键冲突应计入 errors");
        assert_eq!(db.get_songs().await.unwrap().len(), 2);
    }

    #[tokio::test]
    async fn test_legacy_cover_queries() {
        // 新封面格式是 `file:` token；旧库里的 base64 需要能被单独筛出并迁移。
        let (db, _tmp) = setup_db().await;
        let mut song = make_song("/music/cover.mp3", "Cover");
        song.cover = Some("bGVnYWN5".to_string());
        db.upsert_songs(&[song]).await.unwrap();

        let legacy = db.get_legacy_cover_rows(10).await.unwrap();
        assert_eq!(legacy.len(), 1);
        assert_eq!(legacy[0].1, "bGVnYWN5");

        db.update_song_cover("/music/cover.mp3", "file:new.jpg")
            .await
            .unwrap();
        assert!(db.get_legacy_cover_rows(10).await.unwrap().is_empty());
        assert_eq!(
            db.get_all_cover_tokens().await.unwrap(),
            vec!["file:new.jpg"]
        );

        db.update_song_covers_batch(&[(
            "/music/cover.mp3".to_string(),
            "file:batch.jpg".to_string(),
        )])
        .await
        .unwrap();
        assert_eq!(
            db.get_all_cover_tokens().await.unwrap(),
            vec!["file:batch.jpg"]
        );

        db.clear_song_cover("/music/cover.mp3").await.unwrap();
        assert!(db.get_all_cover_tokens().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_album_cover_fallback_reuses_same_album_cover() {
        let (db, _tmp) = setup_db().await;
        let mut with_cover = make_song("/music/live.flac", "Live");
        with_cover.album = "同一张专辑".to_string();
        with_cover.cover = Some("file:shared.jpg".to_string());
        let mut without_cover = make_song("/music/studio.mp3", "Studio");
        without_cover.album = "同一张专辑".to_string();
        without_cover.cover = None;
        db.upsert_songs(&[with_cover, without_cover]).await.unwrap();

        assert_eq!(
            db.get_album_cover_fallback("/music/studio.mp3").await.unwrap(),
            Some("file:shared.jpg".to_string())
        );
        assert_eq!(
            db.get_album_cover_fallback("/music/live.flac").await.unwrap(),
            None,
            "已有封面的歌曲不应再回退到其他曲目"
        );
    }

    #[tokio::test]
    async fn test_get_song_cover_treats_null_cover_as_none() {
        let (db, _tmp) = setup_db().await;
        let mut song = make_song("/music/no-cover.mp3", "No Cover");
        song.cover = None;
        db.upsert_songs(&[song]).await.unwrap();

        // 回归：歌曲行存在而 cover 为 NULL 时必须返回 Ok(None)，
        // 不能因 Option 解码失败阻断后续的提取/同专辑封面回退。
        assert_eq!(
            db.get_song_cover("/music/no-cover.mp3").await.unwrap(),
            None
        );
        assert_eq!(db.get_song_cover("/music/missing.mp3").await.unwrap(), None);
    }

    #[tokio::test]
    async fn test_toggle_like() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/like.mp3", "Liked")])
            .await
            .unwrap();

        // 点赞
        db.toggle_like("/music/like.mp3", true).await.unwrap();
        let liked = db.get_liked_songs().await.unwrap();
        assert_eq!(liked.len(), 1);
        assert_eq!(liked[0].path, "/music/like.mp3");

        // 取消点赞
        db.toggle_like("/music/like.mp3", false).await.unwrap();
        let liked = db.get_liked_songs().await.unwrap();
        assert!(liked.is_empty(), "取消后应无喜欢歌曲");
    }

    #[tokio::test]
    async fn test_get_play_counts_empty() {
        let (db, _tmp) = setup_db().await;
        let counts = db.get_play_counts().await.unwrap();
        assert!(counts.is_empty());
    }

    #[tokio::test]
    async fn test_increment_play_count_and_get() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/count.mp3", "Counted")])
            .await
            .unwrap();

        db.increment_play_count("/music/count.mp3").await.unwrap();
        db.increment_play_count("/music/count.mp3").await.unwrap();

        let counts = db.get_play_counts().await.unwrap();
        assert_eq!(counts.len(), 1);
        assert_eq!(counts[0].0, "/music/count.mp3");
        assert_eq!(counts[0].1, 2);

        // 一次性整表 map（前端启动时只发这一条查询）
        let map = db.get_play_count_map().await.unwrap();
        assert_eq!(map.get("/music/count.mp3"), Some(&2));

        // 单首播放次数查询
        let n = db.get_song_play_count("/music/count.mp3").await.unwrap();
        assert_eq!(n, 2);

        // 不存在的歌曲应返回 0
        let n = db.get_song_play_count("/nonexistent.mp3").await.unwrap();
        assert_eq!(n, 0);
    }

    #[tokio::test]
    async fn test_get_last_played_song_empty() {
        let (db, _tmp) = setup_db().await;
        let song = db.get_last_played_song().await.unwrap();
        assert!(song.is_none(), "空库（无播放记录）应返回 None");
    }

    #[tokio::test]
    async fn test_get_last_played_song_after_play() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/last.mp3", "LastSong")])
            .await
            .unwrap();
        db.increment_play_count("/music/last.mp3").await.unwrap();

        let last = db
            .get_last_played_song()
            .await
            .unwrap()
            .expect("应返回最后播放歌曲");
        assert_eq!(last.path, "/music/last.mp3");
        assert_eq!(last.title, "LastSong");
    }

    #[tokio::test]
    async fn test_get_last_played_song_excludes_unplayed() {
        // 未播放的歌曲不应被返回
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/silent.mp3", "Silent")])
            .await
            .unwrap();
        let last = db.get_last_played_song().await.unwrap();
        assert!(last.is_none(), "歌曲未播放，应返回 None");
    }

    #[tokio::test]
    async fn test_add_and_get_play_history() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/hist.mp3", "HistSong")])
            .await
            .unwrap();

        db.add_play_history("/music/hist.mp3", 180, true)
            .await
            .unwrap();
        db.add_play_history("/music/hist.mp3", 90, false)
            .await
            .unwrap();

        let history = db.get_play_history(None).await.unwrap();
        assert_eq!(history.len(), 2);
        // 同一秒内的多条记录（CURRENT_TIMESTAMP 只到秒）必须按 id 倒序，
        // 否则「刚刚播放的」可能排在旧记录后面，与 trim 口径也不一致。
        assert!(history[0].id > history[1].id, "同一时间戳应新记录在前");
        assert_eq!(history[0].completed, Some(0));
        assert_eq!(history[1].completed, Some(1));
        assert_eq!(history[0].title.as_deref(), Some("HistSong"));
    }

    #[tokio::test]
    async fn test_play_history_same_timestamp_orders_newest_first() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;

        db.add_play_history("/music/a.mp3", 10, false)
            .await
            .unwrap();
        db.add_play_history("/music/b.mp3", 20, false)
            .await
            .unwrap();
        db.add_play_history("/music/a.mp3", 30, true).await.unwrap();

        // 强制三条记录落在同一秒，模拟连续快速切歌
        sqlx::query("UPDATE play_history SET played_at = '2026-01-01 00:00:00'")
            .execute(&db.pool)
            .await
            .unwrap();

        let history = db.get_play_history(Some(10)).await.unwrap();
        let ids: Vec<i64> = history.iter().map(|h| h.id).collect();
        assert_eq!(ids.len(), 3);
        assert!(
            ids.windows(2).all(|w| w[0] > w[1]),
            "同一秒记录应按 id 倒序: {:?}",
            ids
        );
        assert_eq!(history[0].duration, Some(30), "最新一条在最前");
    }

    // ===== 外键约束回归测试：播放/喜欢未入库文件时不应抛 FOREIGN KEY constraint failed =====

    #[tokio::test]
    async fn test_toggle_like_unknown_song_ignored() {
        let (db, _tmp) = setup_db().await;
        // 路径不在 songs 表中（如尚未扫描入库的文件）→ 不应报错，且不写入
        db.toggle_like("/music/not_scanned.mp3", true)
            .await
            .expect("未入库歌曲点赞不应触发外键错误");
        assert!(db.get_liked_paths().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_increment_play_count_unknown_song_ignored() {
        let (db, _tmp) = setup_db().await;
        db.increment_play_count("/music/not_scanned.mp3")
            .await
            .expect("未入库歌曲递增播放次数不应触发外键错误");
        assert!(db.get_play_counts().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_add_play_history_unknown_song_ignored() {
        let (db, _tmp) = setup_db().await;
        db.add_play_history("/music/not_scanned.mp3", 180, true)
            .await
            .expect("未入库歌曲记录播放历史不应触发外键错误");
        assert!(db.get_play_history(None).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_clear_liked_songs() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[
            make_song("/music/a.mp3", "A"),
            make_song("/music/b.mp3", "B"),
        ])
        .await
        .unwrap();
        db.toggle_like("/music/a.mp3", true).await.unwrap();
        db.toggle_like("/music/b.mp3", true).await.unwrap();

        let removed = db.clear_liked_songs().await.unwrap();
        assert_eq!(removed, 2);
        let liked = db.get_liked_songs().await.unwrap();
        assert!(liked.is_empty());
    }

    // ===== cleanup_nonexistent_songs 数据安全护栏 =====

    #[tokio::test]
    async fn test_cleanup_removes_song_whose_parent_dir_still_exists() {
        // 父目录仍在、文件被删 → 属于真实删除，应清理
        let (db, tmp) = setup_db().await;
        let album = tmp.path().join("album");
        std::fs::create_dir_all(&album).unwrap();
        let song_path = album.join("gone.mp3");
        std::fs::write(&song_path, b"fake").unwrap();

        db.upsert_songs(&[make_song(&song_path.to_string_lossy(), "Gone")])
            .await
            .unwrap();
        db.toggle_like(&song_path.to_string_lossy(), true)
            .await
            .unwrap();

        // 删除文件，保留父目录
        std::fs::remove_file(&song_path).unwrap();

        let removed = db.cleanup_nonexistent_songs().await.unwrap();
        assert_eq!(removed, 1, "父目录存在时缺失文件应被清理");
        assert!(db.get_songs().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_cleanup_keeps_songs_when_whole_tree_unreachable() {
        // 父目录也不存在（外接盘未挂载 / 二级文件夹符号链接目标消失）→ 不可判定，
        // 必须保留记录，否则会级联删掉 liked_songs 等用户数据且不可恢复
        let (db, tmp) = setup_db().await;
        let unmounted = tmp.path().join("not-mounted-drive").join("album");
        let song_path = unmounted.join("song.mp3");

        db.upsert_songs(&[make_song(&song_path.to_string_lossy(), "OnUnmountedDrive")])
            .await
            .unwrap();
        db.toggle_like(&song_path.to_string_lossy(), true)
            .await
            .unwrap();
        db.increment_play_count(&song_path.to_string_lossy())
            .await
            .unwrap();

        // 整个挂载点都不存在
        let removed = db.cleanup_nonexistent_songs().await.unwrap();

        assert_eq!(removed, 0, "整片区域不可达时不得清理");
        assert_eq!(db.get_songs().await.unwrap().len(), 1, "歌曲记录应保留");
        assert!(
            !db.get_liked_songs().await.unwrap().is_empty(),
            "喜欢记录不得被级联删除"
        );
        assert!(
            !db.get_play_counts().await.unwrap().is_empty(),
            "播放次数不得被级联删除"
        );
    }

    #[tokio::test]
    async fn test_cleanup_removes_songs_when_whole_album_dir_deleted() {
        // 回归 #3：用户删掉整个专辑目录（父目录也不存在）后，记录此前永不清理 ——
        // 列表里一直可见，而播放/收藏/删除全被路径校验拒绝，且无自愈路径。
        // 曲库根本身仍可达时，应判定为「文件确实已被删除」并清理。
        let (db, tmp) = setup_db().await;
        let music = tmp.path().join("Music");
        let album = music.join("Album1");
        std::fs::create_dir_all(&album).unwrap();
        let song_path = album.join("song.mp3");
        std::fs::write(&song_path, b"fake").unwrap();

        db.set_setting("music_folder", music.to_str().unwrap())
            .await
            .unwrap();
        db.upsert_songs(&[make_song(&song_path.to_string_lossy(), "Gone")])
            .await
            .unwrap();
        db.toggle_like(&song_path.to_string_lossy(), true)
            .await
            .unwrap();

        // 删除整个专辑目录（连同文件），曲库根仍在
        std::fs::remove_dir_all(&album).unwrap();

        let removed = db.cleanup_nonexistent_songs().await.unwrap();

        assert_eq!(removed, 1, "曲库根可达时，整目录被删的歌曲应被清理");
        assert!(db.get_songs().await.unwrap().is_empty(), "记录应被清理");
        assert!(
            db.get_liked_paths().await.unwrap().is_empty(),
            "喜欢记录应随歌曲级联删除"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn test_cleanup_keeps_songs_under_dangling_symlink() {
        // 回归（严重）：二级文件夹是符号链接、其目标所在的外接盘未挂载时，
        // 链接本身仍在但 exists() 为 false。若只用「最近存在的祖先仍在曲库根内」
        // 判定，会把它当成「整目录被删」——最近存在的祖先正是曲库根本身 ——
        // 从而误删整盘歌曲连同喜欢/播放历史（不可恢复）。
        let (db, tmp) = setup_db().await;
        let music = tmp.path().join("Music");
        std::fs::create_dir_all(&music).unwrap();
        db.set_setting("music_folder", music.to_str().unwrap())
            .await
            .unwrap();

        // 指向一个不存在的位置，模拟未挂载的外接盘
        let dangling_target = tmp.path().join("not-mounted").join("album");
        let link = music.join("ext");
        std::os::unix::fs::symlink(&dangling_target, &link).unwrap();

        let song_path = link.join("song.mp3");
        db.upsert_songs(&[make_song(&song_path.to_string_lossy(), "OnUnmountedDrive")])
            .await
            .unwrap();
        db.toggle_like(&song_path.to_string_lossy(), true)
            .await
            .unwrap();

        let removed = db.cleanup_nonexistent_songs().await.unwrap();

        assert_eq!(removed, 0, "悬空符号链接下的歌曲不得被清理");
        assert_eq!(db.get_songs().await.unwrap().len(), 1, "记录应保留");
        assert!(
            !db.get_liked_paths().await.unwrap().is_empty(),
            "喜欢记录不得被级联删除"
        );
    }

    #[cfg(unix)]
    #[test]
    fn test_has_dangling_symlink_ancestor() {
        let tmp = TempDir::new().unwrap();
        let real = tmp.path().join("real");
        std::fs::create_dir_all(&real).unwrap();
        let dangling = tmp.path().join("dangling");
        std::os::unix::fs::symlink(tmp.path().join("nowhere"), &dangling).unwrap();

        assert!(
            has_dangling_symlink_ancestor(&dangling.join("a.mp3")),
            "悬空符号链接下的路径应被识别"
        );
        assert!(
            !has_dangling_symlink_ancestor(&real.join("a.mp3")),
            "真实目录下的路径不应被识别"
        );
        assert!(
            !has_dangling_symlink_ancestor(&real.join("gone").join("a.mp3")),
            "普通缺失目录（非链接）不应被识别"
        );
    }

    #[test]
    fn test_is_path_confirmably_deleted() {
        let tmp = TempDir::new().unwrap();
        let dir = tmp.path().join("exists");
        std::fs::create_dir_all(&dir).unwrap();

        // 父目录存在 + 文件不存在 → 可判定为已删除
        assert!(is_path_confirmably_deleted(
            &dir.join("missing.mp3").to_string_lossy(),
            None
        ));
        // 父目录也不存在、且没有曲库根可参照 → 不可判定
        assert!(!is_path_confirmably_deleted(
            &tmp.path()
                .join("no-such-dir")
                .join("a.mp3")
                .to_string_lossy(),
            None
        ));

        // 整个专辑目录被删，但曲库根本身仍在 → 曲库区域可达，可判定为已删除
        let music = tmp.path().join("Music");
        std::fs::create_dir_all(&music).unwrap();
        assert!(is_path_confirmably_deleted(
            &music.join("Album1").join("a.mp3").to_string_lossy(),
            Some(&music)
        ));
        // 曲库根之外（如外接盘未挂载，最近存在的祖先是 /Volumes 或 tmp）→ 不可判定
        let unmounted = tmp.path().join("not-mounted").join("Music");
        assert!(!is_path_confirmably_deleted(
            &unmounted.join("a.mp3").to_string_lossy(),
            Some(&unmounted)
        ));
    }

    // ===== search_songs（FTS5）=====

    /// 插入一首可自定义 artist/album 的歌曲
    async fn insert_song(db: &Database, path: &str, title: &str, artist: &str, album: &str) {
        let mut song = make_song(path, title);
        song.artist = artist.to_string();
        song.album = album.to_string();
        db.upsert_songs(&[song]).await.expect("upsert failed");
    }

    // ===== 播放历史轮转 =====

    #[tokio::test]
    async fn test_trim_play_history_keeps_newest_and_respects_max() {
        // 回归：play_history 此前无上限，每次播放插入且永不清理，
        // 长期使用会持续膨胀。轮转必须「丢最旧、保最新、封顶」。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;

        for i in 0..10 {
            db.add_play_history("/music/a.mp3", 60, true).await.unwrap();
            // played_at 默认 CURRENT_TIMESTAMP 秒精度，同秒多条靠 id 决定新旧；
            // 用固定基准时间，避免机器负载高时断言里的 now 漂移导致偶发失败
            sqlx::query("UPDATE play_history SET played_at = datetime('2026-01-01 00:00:00', '+' || ? || ' seconds') WHERE id = (SELECT MAX(id) FROM play_history)")
                .bind(i)
                .execute(&db.pool)
                .await
                .unwrap();
        }

        let mut tx = db.pool.begin().await.unwrap();
        Database::trim_play_history(&mut tx, 4).await.unwrap();
        tx.commit().await.unwrap();

        let remaining: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM play_history")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(remaining, 4, "应封顶到 max");

        // 保留的必须是最新 4 条（+9/+8/+7/+6 秒），最旧的 +0~+5 被丢弃
        let oldest_kept: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM play_history WHERE played_at < '2026-01-01 00:00:06'",
        )
        .fetch_one(&db.pool)
        .await
        .unwrap();
        assert_eq!(oldest_kept, 0, "保留的应全是最新记录，最旧的已删除");
    }

    #[tokio::test]
    async fn test_trim_play_history_noop_when_under_max() {
        // 未超上限时不得误删
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        db.add_play_history("/music/a.mp3", 60, true).await.unwrap();

        let mut tx = db.pool.begin().await.unwrap();
        Database::trim_play_history(&mut tx, 100).await.unwrap();
        tx.commit().await.unwrap();

        let remaining: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM play_history")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(remaining, 1, "未超上限时不应删除");
    }

    // ===== 隐藏歌曲：计数口径与「取消隐藏」记忆 =====

    #[tokio::test]
    async fn test_hidden_count_matches_list() {
        // 回归：hidden_songs 对 songs 没有外键，可能残留未入库路径的记录，
        // 而 get_hidden_count 原先直接 COUNT(*) → 界面显示的数量比列表多。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        db.hide_song("/music/a.mp3", false).await.unwrap();

        // 直接写入一条指向未入库路径的隐藏记录（模拟历史数据）
        sqlx::query("INSERT INTO hidden_songs (path) VALUES ('/music/ghost.mp3')")
            .execute(&db.pool)
            .await
            .unwrap();

        assert_eq!(
            db.get_hidden_count().await.unwrap(),
            1,
            "计数必须与列表口径一致（排除未入库路径）"
        );
        assert_eq!(
            db.get_hidden_paths().await.unwrap(),
            vec!["/music/a.mp3".to_string()],
            "路径列表同样要排除未入库路径"
        );
    }

    #[tokio::test]
    async fn test_auto_hide_skips_manually_unhidden() {
        // 回归：加密歌曲每次扫描都会被自动隐藏，而用户取消隐藏原先只是 DELETE，
        // 没有任何地方记住「用户取消过」→ 下次扫描又把同一首歌隐藏回来。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/enc.ncm", "Enc", "X", "Y").await;

        // 首次扫描：自动隐藏
        db.hide_songs_batch(vec!["/music/enc.ncm".to_string()], true)
            .await
            .unwrap();
        assert!(db.is_song_hidden("/music/enc.ncm").await.unwrap());

        // 用户手动取消隐藏
        db.unhide_song("/music/enc.ncm").await.unwrap();
        assert!(!db.is_song_hidden("/music/enc.ncm").await.unwrap());

        // 再次扫描：自动隐藏必须跳过它
        db.hide_songs_batch(vec!["/music/enc.ncm".to_string()], true)
            .await
            .unwrap();
        assert!(
            !db.is_song_hidden("/music/enc.ncm").await.unwrap(),
            "用户取消过隐藏的歌曲不应被再次自动隐藏"
        );

        // 用户又主动隐藏 → 表达最新意愿，取消隐藏标记应被清除
        db.hide_song("/music/enc.ncm", false).await.unwrap();
        assert!(db.is_song_hidden("/music/enc.ncm").await.unwrap());
        db.hide_songs_batch(vec!["/music/enc.ncm".to_string()], true)
            .await
            .unwrap();
        assert!(
            db.is_song_hidden("/music/enc.ncm").await.unwrap(),
            "用户重新隐藏后应保持隐藏"
        );
    }

    #[tokio::test]
    async fn test_batch_unhide_remembers_override() {
        // 批量取消隐藏（前端多选）同样要写入取消隐藏标记
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.ncm", "A", "X", "Y").await;

        db.hide_songs_batch(vec!["/music/a.ncm".to_string()], true)
            .await
            .unwrap();
        db.unhide_songs_batch(vec!["/music/a.ncm".to_string()])
            .await
            .unwrap();
        db.hide_songs_batch(vec!["/music/a.ncm".to_string()], true)
            .await
            .unwrap();

        assert!(
            !db.is_song_hidden("/music/a.ncm").await.unwrap(),
            "批量取消隐藏同样应阻止后续自动隐藏"
        );
    }

    #[tokio::test]
    async fn test_unhide_unknown_song_does_not_error() {
        // unhidden_overrides 有外键指向 songs(path)，未入库路径必须被 EXISTS 守卫拦下
        let (db, _tmp) = setup_db().await;
        db.unhide_song("/music/not-scanned.mp3")
            .await
            .expect("未入库歌曲取消隐藏不应触发外键错误");
    }

    #[tokio::test]
    async fn test_hide_songs_batch_skips_unknown_paths() {
        // 回归 #14：hidden_songs 对 songs 没有外键，未入库路径不得写入 ——
        // 否则 get_hidden_count（COUNT(*)）与 get_hidden_songs（INNER JOIN）/
        // get_hidden_paths（EXISTS）口径不一致，界面「隐藏 N 首」但列表只有 M 首。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/known.mp3", "Known", "X", "Y").await;

        let hidden = db
            .hide_songs_batch(
                vec![
                    "/music/known.mp3".to_string(),
                    "/music/never-scanned.mp3".to_string(),
                ],
                false,
            )
            .await
            .unwrap();

        assert_eq!(hidden, 1, "只有已入库路径应被隐藏");
        assert_eq!(db.get_hidden_count().await.unwrap(), 1);
        assert_eq!(
            db.get_hidden_paths().await.unwrap(),
            vec!["/music/known.mp3".to_string()]
        );
    }

    #[tokio::test]
    async fn test_clear_hidden_songs_clears_overrides() {
        // 「清空隐藏列表」应回到初始状态：连取消隐藏的标记一起清掉，
        // 否则后续扫描不会再自动隐藏加密歌曲
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.ncm", "A", "X", "Y").await;

        db.hide_songs_batch(vec!["/music/a.ncm".to_string()], true)
            .await
            .unwrap();
        db.unhide_song("/music/a.ncm").await.unwrap();

        db.clear_hidden_songs().await.unwrap();

        db.hide_songs_batch(vec!["/music/a.ncm".to_string()], true)
            .await
            .unwrap();
        assert!(
            db.is_song_hidden("/music/a.ncm").await.unwrap(),
            "清空隐藏列表后应恢复自动隐藏行为"
        );
    }

    // ===== 更换音乐文件夹：清理不在新目录下的记录 =====

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder() {
        // 回归：换音乐文件夹后，旧目录的记录仍在库里但路径校验全部失败
        // （列表可见、操作全被拒），且旧文件还在磁盘上，cleanup_nonexistent_songs 不会清。
        // 目录用真实临时目录（护栏要求「新目录含音频」），DB 里混放新旧目录的记录。
        let (db, _tmp) = setup_db().await;
        let new_dir = TempDir::new().unwrap();
        std::fs::write(new_dir.path().join("song.flac"), b"x").unwrap();
        let new_str = new_dir.path().to_str().unwrap();

        let keep_path = format!("{}/c.mp3", new_str); // 在新目录下 → 保留
        insert_song(&db, "/old/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/old/sub/b.mp3", "B", "X", "Y").await;
        insert_song(&db, &keep_path, "C", "X", "Y").await;
        db.toggle_like("/old/a.mp3", true).await.unwrap();

        let removed = db.cleanup_songs_outside_folder(new_str).await.unwrap();

        assert_eq!(removed, 2, "只应删除不在新目录下的记录");
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].path, keep_path);
        assert!(
            db.get_liked_paths().await.unwrap().is_empty(),
            "被清理歌曲的喜欢记录应随之级联删除"
        );
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_skipped_when_new_folder_has_no_audio() {
        // 🔴 核心护栏回归：用户用系统选择器选错了一个**空目录**（存在、是目录，
        // 但没有任何音频文件）→ 所有歌曲都被判为「范围外」→ 若不拦截，整库记录
        // 连同喜欢/播放历史被级联删除且不可恢复。
        let (db, _tmp) = setup_db().await;
        let empty_dir = TempDir::new().unwrap(); // 存在且是目录，但没有音频
        let empty_str = empty_dir.path().to_str().unwrap();

        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        db.toggle_like("/music/a.mp3", true).await.unwrap();

        let removed = db.cleanup_songs_outside_folder(empty_str).await.unwrap();

        assert_eq!(removed, 0, "新目录无音频 → 必须跳过清理");
        assert_eq!(db.get_songs().await.unwrap().len(), 2, "记录不得被删");
        assert_eq!(
            db.get_liked_paths().await.unwrap(),
            vec!["/music/a.mp3".to_string()],
            "喜欢记录不得被级联删除"
        );
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_skipped_when_new_folder_missing() {
        // 新目录不存在（外接盘未挂载 / 拼写错误）时，路径 is_dir() 已为 false
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;

        let removed = db
            .cleanup_songs_outside_folder("/definitely-not-a-real-folder-xyz")
            .await
            .unwrap();

        assert_eq!(removed, 0);
        assert_eq!(db.get_songs().await.unwrap().len(), 1, "记录不得被删");
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_keeps_sibling_prefix() {
        // 组件级 vs 字符串前缀：/Music2/b.mp3 的字符串前缀形如 /Music...，
        // 若用字符串 starts_with 会被误判为曲库内而漏删。
        let (db, _tmp) = setup_db().await;
        let base = TempDir::new().unwrap();
        std::fs::write(base.path().join("a.flac"), b"x").unwrap();
        let base_str = base.path().to_str().unwrap();

        // 在新曲库根下（按真实路径前缀），应保留
        let keep_path = format!("{}/a.mp3", base_str);
        insert_song(&db, &keep_path, "A", "X", "Y").await;
        // 伪造一个「字符串前缀像但组件级不是」的兄弟目录路径，应被清理
        insert_song(&db, &format!("{}2/b.mp3", base_str), "B", "X", "Y").await;

        let removed = db.cleanup_songs_outside_folder(base_str).await.unwrap();

        assert_eq!(removed, 1, "{base_str}2/b.mp3 不是组件级子路径，应被清理");
        let paths: Vec<String> = db
            .get_songs()
            .await
            .unwrap()
            .into_iter()
            .map(|s| s.path)
            .collect();
        assert_eq!(paths, vec![keep_path]);
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_keeps_equivalent_dotdot_path() {
        // 回归 #2：用户把曲库重新设成「指向同一目录的另一种写法」（此处为含 `..` 的
        // 等价路径）时，纯字符串前缀比较会把整库判成范围外 → 级联删除喜欢/播放历史
        // 且不可恢复。等价路径必须视为「仍在曲库内」。
        let (db, _tmp) = setup_db().await;
        let music = TempDir::new().unwrap();
        std::fs::write(music.path().join("a.flac"), b"x").unwrap();
        let music_str = music.path().to_str().unwrap();

        let song_path = format!("{}/a.mp3", music_str);
        insert_song(&db, &song_path, "A", "X", "Y").await;
        db.toggle_like(&song_path, true).await.unwrap();

        // 等价写法：Music/../Music（字符串不同，canonicalize 后相同）
        let equivalent = music.path().join("..").join(
            music
                .path()
                .file_name()
                .expect("temp dir should have a name"),
        );
        let removed = db
            .cleanup_songs_outside_folder(equivalent.to_str().unwrap())
            .await
            .unwrap();

        assert_eq!(removed, 0, "等价路径不得触发清理");
        assert_eq!(
            db.get_liked_paths().await.unwrap(),
            vec![song_path],
            "喜欢记录不得被级联删除"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_keeps_equivalent_symlink_path() {
        // 回归 #2 的符号链接形态：旧曲库是符号链接路径，新设置选了它的真实目录。
        // DB 里存的是链接路径，canonicalize 后才与真实目录对齐，只有做等价比较
        // 才能避免把整库判成范围外。
        let (db, _tmp) = setup_db().await;
        let real = TempDir::new().unwrap();
        let real_str = real.path().to_str().unwrap();
        let song_real = real.path().join("a.mp3");
        std::fs::write(&song_real, b"fake").unwrap();

        let link_parent = TempDir::new().unwrap();
        let link = link_parent.path().join("MusicLink");
        std::os::unix::fs::symlink(real.path(), &link).unwrap();
        let song_via_link = link.join("a.mp3").to_string_lossy().to_string();

        insert_song(&db, &song_via_link, "A", "X", "Y").await;
        db.toggle_like(&song_via_link, true).await.unwrap();

        // 新曲库根是真实目录，与 DB 里的链接路径指向同一目录
        let removed = db.cleanup_songs_outside_folder(real_str).await.unwrap();

        assert_eq!(removed, 0, "符号链接等价路径不得触发清理");
        assert_eq!(
            db.get_liked_paths().await.unwrap(),
            vec![song_via_link],
            "喜欢记录不得被级联删除"
        );
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_keeps_secondary_link_songs() {
        // 二级文件夹的歌曲在 DB 里存的是**链接路径**（{music_folder}/link/x.mp3），
        // 因此换/保持目录时不应被误删
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/Music/link/x.mp3", "X", "X", "Y").await;
        insert_song(&db, "/Music/y.mp3", "Y", "X", "Y").await;

        let removed = db.cleanup_songs_outside_folder("/Music").await.unwrap();

        assert_eq!(removed, 0, "链接路径仍在曲库根下，不应被清理");
        assert_eq!(db.get_songs().await.unwrap().len(), 2);
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_empty_folder_is_noop() {
        // 空目录路径防御：不能因为 path 为空就把整个曲库删掉
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/Music/a.mp3", "A", "X", "Y").await;

        assert_eq!(db.cleanup_songs_outside_folder("").await.unwrap(), 0);
        assert_eq!(db.cleanup_songs_outside_folder("   ").await.unwrap(), 0);
        assert_eq!(db.get_songs().await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn test_clear_play_history_resets_counts() {
        // 回归：原先只删 play_history，次数仍留着 → 用户点「清空播放历史」后次数没清。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        db.increment_play_count("/music/a.mp3").await.unwrap();
        db.add_play_history("/music/a.mp3", 180, true)
            .await
            .unwrap();

        db.clear_play_history().await.unwrap();

        assert!(db.get_play_history(None).await.unwrap().is_empty());
        assert!(db.get_play_counts().await.unwrap().is_empty());
        assert_eq!(
            db.get_song_play_count("/music/a.mp3").await.unwrap(),
            0,
            "play_counts.count 应被复位"
        );
        assert!(
            db.get_last_played_song().await.unwrap().is_none(),
            "清空历史后不应再有「上次播放」兜底"
        );
    }

    // ===== 歌单管理 =====

    #[tokio::test]
    async fn test_playlists_crud_and_ordering() {
        let (db, _tmp) = setup_db().await;
        assert!(db.get_playlists().await.unwrap().is_empty());

        let p1 = db.create_playlist("  我的跑步歌单  ").await.unwrap();
        assert_eq!(p1.name, "我的跑步歌单", "名称应去除首尾空白");
        assert_eq!(p1.song_count, 0);
        assert!(p1.cover_path.is_none());

        let p2 = db.create_playlist("通勤").await.unwrap();
        let list = db.get_playlists().await.unwrap();
        assert_eq!(list.len(), 2);
        // 最近创建/更新的在前（同一秒内由 rowid / 毫秒时间戳兜底）
        assert_eq!(list[0].id, p2.id);
        assert_eq!(list[1].id, p1.id);

        db.rename_playlist(&p1.id, "夜跑").await.unwrap();
        let list = db.get_playlists().await.unwrap();
        assert_eq!(list[0].id, p1.id, "重命名会刷新 updated_at，最近更新在前");
        assert_eq!(list[0].name, "夜跑");

        db.delete_playlist(&p2.id).await.unwrap();
        let list = db.get_playlists().await.unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, p1.id);
    }

    #[tokio::test]
    async fn test_playlist_name_validation_and_missing_targets() {
        let (db, _tmp) = setup_db().await;
        assert!(matches!(
            db.create_playlist("   ").await,
            Err(DatabaseError::InvalidInput(_))
        ));
        let too_long = "长".repeat(PLAYLIST_NAME_MAX_CHARS + 1);
        assert!(matches!(
            db.create_playlist(&too_long).await,
            Err(DatabaseError::InvalidInput(_))
        ));

        let p = db.create_playlist("A").await.unwrap();
        assert!(matches!(
            db.rename_playlist("no-such-id", "B").await,
            Err(DatabaseError::NotFound(_))
        ));
        assert!(matches!(
            db.rename_playlist(&p.id, "   ").await,
            Err(DatabaseError::InvalidInput(_))
        ));
        assert!(matches!(
            db.delete_playlist("no-such-id").await,
            Err(DatabaseError::NotFound(_))
        ));
        assert!(matches!(
            db.get_playlist_songs("no-such-id").await,
            Err(DatabaseError::NotFound(_))
        ));
        assert!(matches!(
            db.add_songs_to_playlist("no-such-id", &["/music/a.mp3".to_string()])
                .await,
            Err(DatabaseError::NotFound(_))
        ));
        // 空歌单详情为 Ok(空)
        assert!(db.get_playlist_songs(&p.id).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_playlist_songs_add_dedupes_keeps_order_and_removes() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        insert_song(&db, "/music/c.mp3", "C", "X", "Y").await;
        let p = db.create_playlist("歌单").await.unwrap();

        // 重复输入与未入库路径：只新增已入库且不重复的歌曲
        let added = db
            .add_songs_to_playlist(
                &p.id,
                &[
                    "/music/a.mp3".to_string(),
                    "/music/b.mp3".to_string(),
                    "/music/a.mp3".to_string(),
                    "/music/unknown.mp3".to_string(),
                ],
            )
            .await
            .unwrap();
        assert_eq!(added, 2);

        // 再次添加已有歌曲不重复计入
        assert_eq!(
            db.add_songs_to_playlist(&p.id, &["/music/a.mp3".to_string()])
                .await
                .unwrap(),
            0
        );
        assert_eq!(
            db.add_songs_to_playlist(&p.id, &["/music/c.mp3".to_string()])
                .await
                .unwrap(),
            1
        );

        let songs = db.get_playlist_songs(&p.id).await.unwrap();
        assert_eq!(
            songs.iter().map(|s| s.path.as_str()).collect::<Vec<_>>(),
            vec!["/music/a.mp3", "/music/b.mp3", "/music/c.mp3"],
            "应按加入顺序（position）排列"
        );

        // 摘要：数量与封面取首曲
        let summary = db
            .get_playlists()
            .await
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(summary.song_count, 3);
        assert_eq!(summary.cover_path.as_deref(), Some("/music/a.mp3"));

        // 移除单曲（幂等）
        db.remove_song_from_playlist(&p.id, "/music/a.mp3")
            .await
            .unwrap();
        db.remove_song_from_playlist(&p.id, "/music/a.mp3")
            .await
            .unwrap();
        let songs = db.get_playlist_songs(&p.id).await.unwrap();
        assert_eq!(
            songs.iter().map(|s| s.path.as_str()).collect::<Vec<_>>(),
            vec!["/music/b.mp3", "/music/c.mp3"]
        );
        let summary = db
            .get_playlists()
            .await
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(summary.cover_path.as_deref(), Some("/music/b.mp3"));

        // 批量移除
        let removed = db
            .remove_songs_from_playlist(
                &p.id,
                &["/music/b.mp3".to_string(), "/music/c.mp3".to_string()],
            )
            .await
            .unwrap();
        assert_eq!(removed, 2);
        assert!(db.get_playlist_songs(&p.id).await.unwrap().is_empty());
        let summary = db
            .get_playlists()
            .await
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(summary.song_count, 0);
        assert!(summary.cover_path.is_none());
    }

    #[tokio::test]
    async fn test_artist_cover_set_reset_validation_and_cascade() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "歌手甲", "专辑A").await;
        insert_song(&db, "/music/b.mp3", "B", "歌手甲", "专辑B").await;
        assert!(db.get_artist_covers().await.unwrap().is_empty());

        // 歌手键去掉首尾空白并转小写后存储
        db.set_artist_cover("  歌手甲 ", Some("/music/b.mp3"))
            .await
            .unwrap();
        let covers = db.get_artist_covers().await.unwrap();
        assert_eq!(
            covers.get("歌手甲").map(String::as_str),
            Some("/music/b.mp3")
        );

        // 重复设置覆盖旧值
        db.set_artist_cover("歌手甲", Some("/music/a.mp3"))
            .await
            .unwrap();
        assert_eq!(
            db.get_artist_covers()
                .await
                .unwrap()
                .get("歌手甲")
                .map(String::as_str),
            Some("/music/a.mp3")
        );

        // 不存在的歌曲 / 空歌手键拒绝
        assert!(matches!(
            db.set_artist_cover("歌手甲", Some("/music/missing.mp3"))
                .await,
            Err(DatabaseError::InvalidInput(_))
        ));
        assert!(matches!(
            db.set_artist_cover("   ", Some("/music/a.mp3")).await,
            Err(DatabaseError::InvalidInput(_))
        ));

        // 所选歌曲从曲库删除时映射随外键级联清理
        sqlx::query("DELETE FROM songs WHERE path = ?")
            .bind("/music/a.mp3")
            .execute(&db.pool)
            .await
            .unwrap();
        assert!(db.get_artist_covers().await.unwrap().is_empty());

        // 删除映射（恢复默认头像）幂等
        db.set_artist_cover("歌手甲", Some("/music/b.mp3"))
            .await
            .unwrap();
        db.set_artist_cover("歌手甲", None).await.unwrap();
        assert!(db.get_artist_covers().await.unwrap().is_empty());
        db.set_artist_cover("歌手甲", None).await.unwrap();
    }

    #[tokio::test]
    async fn test_playlist_custom_cover_validation_and_fallback() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        insert_song(&db, "/music/c.mp3", "C", "X", "Y").await;
        let p = db.create_playlist("封面测试").await.unwrap();
        db.add_songs_to_playlist(
            &p.id,
            &["/music/a.mp3".to_string(), "/music/b.mp3".to_string()],
        )
        .await
        .unwrap();

        let cover_of = |list: Vec<PlaylistSummary>| {
            list.into_iter()
                .find(|item| item.id == p.id)
                .unwrap()
                .cover_path
        };
        // 默认封面取 position 最小的首曲
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3")
        );

        // 选歌单内的歌曲作为封面：摘要封面切换，但歌曲顺序不变
        db.set_playlist_cover(&p.id, Some("/music/b.mp3"))
            .await
            .unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/b.mp3")
        );
        let songs = db.get_playlist_songs(&p.id).await.unwrap();
        assert_eq!(
            songs.iter().map(|s| s.path.as_str()).collect::<Vec<_>>(),
            vec!["/music/a.mp3", "/music/b.mp3"]
        );

        // 不在歌单中的歌曲 / 不存在的歌单 / 不存在的歌曲均拒绝
        assert!(matches!(
            db.set_playlist_cover(&p.id, Some("/music/c.mp3")).await,
            Err(DatabaseError::InvalidInput(_))
        ));
        assert!(matches!(
            db.set_playlist_cover(&p.id, Some("/music/unknown.mp3"))
                .await,
            Err(DatabaseError::InvalidInput(_))
        ));
        assert!(matches!(
            db.set_playlist_cover("no-such-id", Some("/music/a.mp3"))
                .await,
            Err(DatabaseError::NotFound(_))
        ));

        // 恢复默认：回到首曲封面
        db.set_playlist_cover(&p.id, None).await.unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3")
        );

        // 自定义封面曲目被移出歌单：自动回退首曲封面，并清空旧指向（重新加入不会恢复旧封面）
        db.set_playlist_cover(&p.id, Some("/music/b.mp3"))
            .await
            .unwrap();
        db.remove_song_from_playlist(&p.id, "/music/b.mp3")
            .await
            .unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3")
        );
        db.add_songs_to_playlist(&p.id, &["/music/b.mp3".to_string()])
            .await
            .unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3"),
            "移出封面曲目后旧指向应被清理，重新加入不应恢复旧封面"
        );

        // 批量移出同样清理
        db.set_playlist_cover(&p.id, Some("/music/b.mp3"))
            .await
            .unwrap();
        db.remove_songs_from_playlist(&p.id, &["/music/b.mp3".to_string()])
            .await
            .unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3")
        );
    }

    #[tokio::test]
    async fn test_playlist_cascades_on_song_and_playlist_delete() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        let p = db.create_playlist("歌单").await.unwrap();
        db.add_songs_to_playlist(
            &p.id,
            &["/music/a.mp3".to_string(), "/music/b.mp3".to_string()],
        )
        .await
        .unwrap();

        // 删除歌曲记录 → playlist_songs 级联清理，歌单仍在、计数下降（不留孤儿行）
        sqlx::query("DELETE FROM songs WHERE path = ?")
            .bind("/music/a.mp3")
            .execute(&db.pool)
            .await
            .unwrap();
        let songs = db.get_playlist_songs(&p.id).await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].path, "/music/b.mp3");

        // 删除歌单 → 关联行级联清理
        db.delete_playlist(&p.id).await.unwrap();
        let rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM playlist_songs")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(rows, 0, "删除歌单后不应残留关联行");
    }
    #[tokio::test]
    async fn test_get_playlists_containing_song_matches_all_playlists() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        let p1 = db.create_playlist("歌单一").await.unwrap();
        let p2 = db.create_playlist("歌单二").await.unwrap();
        db.add_songs_to_playlist(
            &p1.id,
            &["/music/a.mp3".to_string(), "/music/b.mp3".to_string()],
        )
        .await
        .unwrap();
        db.add_songs_to_playlist(&p2.id, &["/music/b.mp3".to_string()])
            .await
            .unwrap();

        assert_eq!(
            db.get_playlists_containing_song("/music/a.mp3")
                .await
                .unwrap(),
            vec![p1.id.clone()]
        );
        let both = db
            .get_playlists_containing_song("/music/b.mp3")
            .await
            .unwrap();
        assert_eq!(both.len(), 2);
        assert!(both.contains(&p1.id) && both.contains(&p2.id));
        assert!(db
            .get_playlists_containing_song("/music/none.mp3")
            .await
            .unwrap()
            .is_empty());
    }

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
