//! 可选文件夹监听：低频轮询主目录 + 副文件夹目标目录的「目录指纹」。
//!
//! 不引入 `notify`/inotify 依赖，也不 stat 每个音频文件：只遍历目录并哈希
//! 「目录路径 + 目录 mtime」。新增 / 删除 / 重命名文件或子目录都会改变父目录
//! mtime 或目录集合，因此能触发扫描；仅修改已有文件内容不会自动重扫（用
//! 增量扫描判断文件是否变化需要额外 stat，按低算力取舍）。
//!
//! 变化后 debounce 1.5s 再调用 [`scanner::scan_and_persist`]，复用扫描单飞锁、
//! `scan_complete` 事件与前端自动刷新逻辑。

use crate::database::Database;
use crate::scanner::{self, CleanupScope};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;
use tracing::{debug, info, warn};
use walkdir::WalkDir;

pub const POLL_INTERVAL: Duration = Duration::from_secs(10);
pub const DEBOUNCE_DELAY: Duration = Duration::from_millis(1500);
const PRIMARY_SETTING_KEY: &str = "folder_watch";

#[derive(Clone)]
pub struct FolderWatcherState {
    enabled: Arc<AtomicBool>,
    notify: Arc<Notify>,
}

impl FolderWatcherState {
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled: Arc::new(AtomicBool::new(enabled)),
            notify: Arc::new(Notify::new()),
        }
    }

    pub fn enabled(&self) -> bool {
        self.enabled.load(Ordering::SeqCst)
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::SeqCst);
        self.notify.notify_one();
    }
}

/// 计算曲库的目录指纹。遍历失败（目录暂时不可达）时忽略该条目。
pub fn compute_folder_fingerprint(primary: &Path, secondary_targets: &[PathBuf]) -> u64 {
    let mut hasher = DefaultHasher::new();
    let mut roots: Vec<PathBuf> = Vec::with_capacity(1 + secondary_targets.len());
    roots.push(primary.to_path_buf());
    roots.extend(secondary_targets.iter().cloned());

    for root in roots {
        if !root.is_dir() {
            continue;
        }
        // 不跟随符号链接：主目录下的副文件夹链接指向 secondary_targets，
        // 后者会被单独遍历，避免同一批目录被计算两次。
        let walker = WalkDir::new(&root)
            .follow_links(false)
            .into_iter()
            .filter_entry(|entry| {
                !(entry.file_type().is_dir()
                    && matches!(entry.file_name().to_str(), Some(".jlocal")))
            });
        for entry in walker.flatten() {
            if !entry.file_type().is_dir() {
                continue;
            }
            entry.path().hash(&mut hasher);
            if let Ok(meta) = entry.metadata() {
                if let Ok(modified) = meta.modified() {
                    modified
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_nanos()
                        .hash(&mut hasher);
                }
            }
        }
    }

    hasher.finish()
}

async fn compute_fingerprint_async(primary: String, targets: Vec<PathBuf>) -> u64 {
    tokio::task::spawn_blocking(move || compute_folder_fingerprint(Path::new(&primary), &targets))
        .await
        .unwrap_or(0)
}

async fn wait_or_notify(notify: &Notify, delay: Duration) {
    tokio::select! {
        _ = tokio::time::sleep(delay) => {}
        _ = notify.notified() => {}
    }
}

pub fn spawn(app_handle: AppHandle, db: Database, state: FolderWatcherState) {
    tauri::async_runtime::spawn(async move {
        run_loop(app_handle, db, state).await;
    });
}

async fn run_loop(app_handle: AppHandle, db: Database, state: FolderWatcherState) {
    let mut has_baseline = false;
    let mut baseline = 0u64;

    loop {
        if !state.enabled() {
            has_baseline = false;
            state.notify.notified().await;
            continue;
        }

        let (primary, targets) =
            match crate::commands::common::get_music_folder_and_targets(&db).await {
                Ok(pair) => pair,
                Err(e) => {
                    debug!("Folder watcher: music folder unavailable ({e})");
                    wait_or_notify(&state.notify, POLL_INTERVAL).await;
                    continue;
                }
            };

        if !Path::new(&primary).is_dir() {
            debug!("Folder watcher: music folder not reachable: {primary}");
            wait_or_notify(&state.notify, POLL_INTERVAL).await;
            continue;
        }

        let fingerprint = compute_fingerprint_async(primary.clone(), targets.clone()).await;
        if !has_baseline {
            baseline = fingerprint;
            has_baseline = true;
        } else if fingerprint != baseline {
            // debounce：等待文件复制/移动稳定后再确认一次
            wait_or_notify(&state.notify, DEBOUNCE_DELAY).await;
            if !state.enabled() {
                has_baseline = false;
                continue;
            }
            let after = compute_fingerprint_async(primary.clone(), targets.clone()).await;
            if after != fingerprint {
                baseline = after;
            } else {
                baseline = fingerprint;
                info!("Folder watcher detected change in {primary}, rescanning");
                match scanner::scan_and_persist(&db, &primary, CleanupScope::Global, &app_handle)
                    .await
                {
                    Ok(summary) => {
                        info!(
                            "Folder watcher rescan complete: saved={} skipped={}",
                            summary.saved, summary.skipped
                        );
                        let _ = app_handle.emit(
                            "folder_watch_scan",
                            serde_json::json!({
                                "saved": summary.saved,
                                "skipped": summary.skipped,
                                "normal": summary.normal,
                                "encrypted": summary.encrypted,
                            }),
                        );
                    }
                    Err(e) => {
                        warn!("Folder watcher rescan failed: {e}");
                    }
                }
            }
        }

        wait_or_notify(&state.notify, POLL_INTERVAL).await;
    }
}

/// 设置键名（供命令层读写 DB）
pub const FOLDER_WATCH_SETTING_KEY: &str = PRIMARY_SETTING_KEY;

/// 启动时读取已保存的监听开关（DB 读取失败按关闭处理）
pub async fn load_initial_enabled(db: &Database) -> bool {
    matches!(
        db.get_setting(FOLDER_WATCH_SETTING_KEY).await,
        Ok(Some(value)) if value == "true" || value == "1"
    )
}

/// 命令层统一入口：持久化设置、更新运行状态并唤醒监听循环。
pub async fn set_enabled(
    db: &Database,
    state: &FolderWatcherState,
    enabled: bool,
) -> Result<(), String> {
    db.set_setting(
        FOLDER_WATCH_SETTING_KEY,
        if enabled { "true" } else { "false" },
    )
    .await
    .map_err(|e| format!("保存文件夹监听设置失败: {e}"))?;
    state.set_enabled(enabled);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn fingerprint_changes_when_directory_structure_changes() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.mp3"), b"1").unwrap();
        let fp1 = compute_folder_fingerprint(root, &[]);

        std::fs::create_dir(root.join("NewAlbum")).unwrap();
        let fp2 = compute_folder_fingerprint(root, &[]);
        assert_ne!(fp1, fp2);

        std::fs::write(root.join("NewAlbum").join("b.mp3"), b"2").unwrap();
        let fp3 = compute_folder_fingerprint(root, &[]);
        assert_ne!(fp2, fp3);
        assert_eq!(fp3, compute_folder_fingerprint(root, &[]));
    }

    #[test]
    fn fingerprint_includes_secondary_targets() {
        let root = TempDir::new().unwrap();
        let secondary = TempDir::new().unwrap();
        let fp1 = compute_folder_fingerprint(root.path(), &[secondary.path().to_path_buf()]);
        std::fs::create_dir(secondary.path().join("Sub")).unwrap();
        let fp2 = compute_folder_fingerprint(root.path(), &[secondary.path().to_path_buf()]);
        assert_ne!(fp1, fp2);
    }

    #[tokio::test]
    async fn load_initial_enabled_reads_setting() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        assert!(!load_initial_enabled(&db).await);
        db.set_setting(FOLDER_WATCH_SETTING_KEY, "true")
            .await
            .unwrap();
        assert!(load_initial_enabled(&db).await);
    }
}
