//! 曲库扫描编排：取消信号、单飞锁、扫描落库与统计摘要。
//!
//! 子模块划分：
//! - [`types`]：结果载体、统计摘要、错误负载与清理范围等公共类型；
//! - [`folder`]：文件夹遍历、增量判定、并行元数据提取与单曲处理（`FolderScanner`）；
//! - [`refresh`]：按路径子集强制刷新元数据（界面内「刷新」）。
//!
//! 对外入口：本模块导出 [`scan_and_persist`] 与扫描相关公共类型/子模块入口。

mod folder;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod refresh;
mod types;

pub use folder::FolderScanner;
#[cfg_attr(feature = "aura-beta", allow(unused_imports))]
pub use refresh::refresh_song_metadata;
#[cfg_attr(feature = "aura-beta", allow(unused_imports))]
pub use types::{CleanupScope, RefreshSummary, ScanErrorPayload, ScanSummary};

use crate::constants::{is_library_audio_extension, is_unsupported_audio_extension};
use crate::database::{Database, Song};
use rayon::prelude::*;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::Mutex;
use tracing::{error, info, warn};

/// 全局扫描锁：启动扫描与设置页「重新扫描」共用，避免两个扫描并发遍历/
/// 落库（旧扫描晚到会把刚清理的旧目录歌曲重新写回，形成幽灵记录）。
pub(crate) static SCAN_LOCK: Mutex<()> = Mutex::const_new(());

/// 扫描取消标记。换音乐文件夹时置位，旧扫描在阶段边界自行退出；
/// 新扫描获得锁后重置。
static SCAN_CANCEL: AtomicBool = AtomicBool::new(false);

/// 请求取消当前正在进行的扫描（若有）。幂等，可随时调用。
pub fn request_cancel() {
    SCAN_CANCEL.store(true, Ordering::SeqCst);
}

pub(crate) fn is_cancelled() -> bool {
    SCAN_CANCEL.load(Ordering::SeqCst)
}

/// 在扫描锁内执行一段库变更加固逻辑（如换曲库后的记录清理）。
///
/// 换音乐文件夹时 `set_setting` 会先 [`request_cancel`]，但取消是协作式的：
/// 旧扫描可能还在锁内继续写库。若清理在锁外执行，旧扫描晚到会把刚清理掉的
/// 旧目录歌曲重新写回，形成「列表可见、所有操作却被路径校验拒绝」的幽灵记录。
/// 本函数保证清理与扫描串行。
pub async fn with_scan_lock<F, Fut, T>(f: F) -> T
where
    F: FnOnce() -> Fut,
    Fut: std::future::Future<Output = T>,
{
    let _guard = SCAN_LOCK.lock().await;
    f().await
}

/// 扫描事件发射器抽象：生产环境由 Tauri AppHandle 实现；性能基准测试可注入空实现。
pub trait ScanEmitter: Send + Sync {
    fn emit_progress(&self, payload: serde_json::Value);
    fn emit_scan_complete(&self, summary: ScanSummary);
    fn emit_scan_error(&self, message: String);
}

impl<R: Runtime> ScanEmitter for AppHandle<R> {
    fn emit_progress(&self, payload: serde_json::Value) {
        let _ = self.emit("scan_progress", payload);
    }

    fn emit_scan_complete(&self, summary: ScanSummary) {
        let _ = self.emit("scan_complete", summary);
    }

    fn emit_scan_error(&self, message: String) {
        let _ = self.emit("scan_error", ScanErrorPayload { message });
    }
}

/// 广播「扫描并写库完成」事件。
///
/// ⚠️ 必须在调用方**写库完成之后**调用：前端收到事件会立即重新拉取曲库，
/// 若在写库前发出，拉到的仍是旧数据（等于没修）。
pub fn emit_scan_complete<E: ScanEmitter + ?Sized>(emitter: &E, summary: ScanSummary) {
    emitter.emit_scan_complete(summary);
}

/// 广播「扫描失败」事件。
pub fn emit_scan_error<E: ScanEmitter + ?Sized>(emitter: &E, message: impl Into<String>) {
    emitter.emit_scan_error(message.into());
}

/// 扫描音乐文件夹并把结果写入数据库，返回**统计摘要**。
///
/// **启动时的自动扫描（main.rs）与设置页的「重新扫描」（`scan_folder` 命令）共用本函数。**
/// 这两条路径此前各自实现了一遍，已经分叉过：一方漏了缩略图回收、另一方漏了自动隐藏
/// 加密歌曲，且返回给前端的计数被 `mem::take` 搬空。后续扫描逻辑的调整只需改这里。
///
/// 返回摘要而不是完整歌曲列表：`Song` 含 base64 封面，整库回传会让 IPC/内存
/// 返回需要自动隐藏的加密/占位歌曲路径。
///
/// `encrypted_songs` 同时承载无法解析的占位记录和可内置解密、已解析元数据的 NCM：
/// 只有占位记录（`is_placeholder`）才应自动隐藏，可播放的 NCM 首次导入后直接显示。
fn auto_hide_encrypted_song_paths(songs: &[crate::database::Song]) -> Vec<String> {
    songs
        .iter()
        .filter(|song| song.is_placeholder)
        .map(|song| song.path.clone())
        .collect()
}

/// 对比扫描前后的封面 token 快照，找出需要让前端精确失效的歌曲路径。
///
/// - 已存在路径：封面 token 变化（换图/清空封面）才列出；
/// - 扫描期间被清理掉的旧路径：列为失效，避免前端残留旧封面；
/// - 新增路径不在结果里：前端本来没有该路径的封面缓存。
fn compute_changed_cover_paths(
    before: &[(String, Option<String>)],
    after: &[(String, Option<String>)],
) -> Vec<String> {
    let before_map: std::collections::HashMap<String, Option<String>> =
        before.iter().cloned().collect();
    let after_map: std::collections::HashMap<String, Option<String>> =
        after.iter().cloned().collect();
    let mut changed = Vec::new();
    for (path, after_cover) in &after_map {
        if let Some(before_cover) = before_map.get(path) {
            if before_cover != after_cover {
                changed.push(path.clone());
            }
        }
    }
    for path in before_map.keys() {
        if !after_map.contains_key(path) {
            changed.push(path.clone());
        }
    }
    changed.sort();
    changed.dedup();
    changed
}

/// 两侧快照都完整时才计算精确变化路径；任一侧缺失都返回 `None`，
/// 由前端回退为全量失效，避免只拿到单侧全量路径时误判变化范围。
fn resolve_changed_cover_paths(
    before: Option<&[(String, Option<String>)]>,
    after: Option<&[(String, Option<String>)]>,
) -> Option<Vec<String>> {
    match (before, after) {
        (Some(before), Some(after)) => Some(compute_changed_cover_paths(before, after)),
        _ => None,
    }
}

/// 找出扫描阶段值得预热缩略图的歌曲路径：
/// - 新增且带封面的路径（`before` 中不存在）；
/// - 已存在且封面 token 真正变化的路径。
///
/// 仅元数据变化、封面未变 / 封面被清空 / 已移除 / 无封面的路径都不预热。
/// 任一侧快照缺失时无法可靠判断封面是否变化，返回空集合，避免无差别重解码全库；
/// 首屏封面仍由前端有界预取兜底。
fn compute_scan_prewarm_targets(
    before: Option<&[(String, Option<String>)]>,
    after: Option<&[(String, Option<String>)]>,
) -> std::collections::HashSet<String> {
    let (Some(before), Some(after)) = (before, after) else {
        return std::collections::HashSet::new();
    };
    let before_map: std::collections::HashMap<&str, &Option<String>> = before
        .iter()
        .map(|(path, cover)| (path.as_str(), cover))
        .collect();
    let mut targets = std::collections::HashSet::new();
    for (path, after_cover) in after {
        if after_cover.is_none() {
            continue;
        }
        match before_map.get(path.as_str()) {
            Some(before_cover) if *before_cover == after_cover => {}
            _ => {
                targets.insert(path.clone());
            }
        }
    }
    targets
}

/// 随曲库规模线性膨胀，而前端只需要计数。
pub async fn scan_and_persist<E>(
    db: &Database,
    folder: &str,
    cleanup_scope: CleanupScope,
    app_handle: &E,
) -> anyhow::Result<ScanSummary>
where
    E: ScanEmitter + Clone + 'static,
{
    // 单飞：启动扫描与手动扫描串行执行。换音乐文件夹时 set_setting 会先
    // request_cancel()，旧扫描在阶段边界退出并释放锁，新扫描随后开始。
    let _guard = SCAN_LOCK.lock().await;
    SCAN_CANCEL.store(false, Ordering::SeqCst);

    // 音乐主文件夹（资料目录 JlocalData 的根）：优先 DB 配置，扫描子目录时也指向主目录
    let library_data_root = db
        .get_setting("music_folder")
        .await
        .ok()
        .flatten()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| folder.to_string());
    crate::library_data::set_active_primary_root(&library_data_root);

    // 0. 扫描根必须可达 —— 必须在任何清理/探测之前判定。
    //    若根目录不存在（外接盘未挂载 / 路径失效），下面按路径前缀判定的清理
    //    会把整个曲库都视为「不在根下」而删光。
    let scan_path = std::path::Path::new(folder);
    if !scan_path.exists() {
        anyhow::bail!("Directory does not exist: {}", folder);
    }
    if !scan_path.is_dir() {
        anyhow::bail!("Path is not a directory: {}", folder);
    }
    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 0.5 卷/挂载探测（#253）：在遍历与清理之前判断根目录是否只是空挂载点。
    //     DB 里仍有记录但目录里既无音频、也无卷标记（且抽查记录文件都不存在）时，
    //     视为外置盘/NAS 离线，直接报错返回，保留全部 DB 记录等卷恢复。
    //     探测本身走 blocking timeout，慢 IO 不会无限卡死。
    let db_paths_snapshot = db.get_all_song_paths().await.unwrap_or_default();
    let canonical_scan_path = scan_path.canonicalize().ok();
    let path_under_scan_root = |p: &str| {
        let path = std::path::Path::new(p);
        path.starts_with(scan_path)
            || canonical_scan_path
                .as_deref()
                .is_some_and(|root| path.starts_with(root))
    };
    let has_db_songs_under_root = match cleanup_scope {
        CleanupScope::Global => !db_paths_snapshot.is_empty(),
        CleanupScope::Folder => db_paths_snapshot.iter().any(|p| path_under_scan_root(p)),
    };
    // 只在扫描根范围内的记录里抽查，避免切换曲库后旧目录文件存在被误当作新卷可用。
    let has_existing_db_file = db_paths_snapshot
        .iter()
        .filter(|p| path_under_scan_root(p))
        .take(16)
        .any(|p| std::path::Path::new(p).exists());
    let marker_root = db
        .get_setting("music_folder")
        .await
        .ok()
        .flatten()
        .filter(|value| !value.trim().is_empty())
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| scan_path.to_path_buf());
    if let Err(message) = crate::path_validator::probe_library_volume_with_timeout(
        scan_path.to_path_buf(),
        marker_root,
        has_db_songs_under_root,
        has_existing_db_file,
        crate::path_validator::library_probe_timeout(),
    )
    .await
    {
        emit_scan_error(app_handle, message.clone());
        anyhow::bail!(message);
    }

    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 记录扫描前的封面 token 快照：扫描会落库新歌曲、清理失效记录并由资料目录
    // 同步替换外部封面；结束后只把这些真正变化/移除的路径交给前端失效，避免
    // 无差别清空全部封面缓存导致已预热封面重新加载/闪烁。
    let cover_pairs_before = match db.get_all_song_cover_pairs().await {
        Ok(pairs) => Some(pairs),
        Err(e) => {
            warn!(
                "Failed to snapshot song covers before scan; all covers will be invalidated after scan: {}",
                e
            );
            None
        }
    };

    // 旧版本把 NCM 也随其他加密格式一起自动隐藏；NCM 当前支持内置解密播放，
    // 且成功解析后会以非占位记录入库。扫描前恢复这些被误隐藏的可播放 NCM。
    match db.unhide_auto_hidden_ncm_songs().await {
        Ok(restored) if restored > 0 => info!(
            "Restored {} playable NCM song(s) previously auto-hidden",
            restored
        ),
        Ok(_) => {}
        Err(e) => warn!("Failed to restore auto-hidden playable NCM songs: {}", e),
    }

    // 1. 先扫描（增量：mtime + size 均未变的文件跳过元数据提取；同 mtime 同 size 的内容
    //    改写按 #230 策略不做哈希/抽查，见 scanner::folder 模块文档）。
    //    清理移到扫描之后：只有「扫描完整成功」才动 DB，且直接复用本次 WalkDir
    //    见到的 seen_paths，不再对全库每首歌曲重复 stat（#250）。
    let mut existing_mtimes: std::collections::HashMap<String, (i64, Option<i64>)> =
        db.get_all_song_mtimes().await.unwrap_or_else(|e| {
            warn!(
                "Failed to load existing mtimes, falling back to full scan: {}",
                e
            );
            Default::default()
        });
    // 旧版本（或标准版）曾把某些格式写成「不支持」占位并自动隐藏。
    // 当前构建如果已把这些扩展名纳入曲库白名单（例如 Pro 的 wma/ape/tak/mpc/wv/tta），
    // 必须强制重扫这些旧占位路径，并在落库成功后解除其历史隐藏状态。
    let unsupported_placeholder_paths: std::collections::HashSet<String> = db
        .get_unsupported_placeholder_paths()
        .await
        .unwrap_or_default()
        .into_iter()
        .collect();
    let legacy_supported_placeholders: std::collections::HashSet<String> =
        unsupported_placeholder_paths
            .iter()
            .filter(|path| {
                std::path::Path::new(path)
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(is_library_audio_extension)
            })
            .cloned()
            .collect();
    // 反向变化：Pro 运行时关闭某个扩展格式（或标准版打开含 Pro 格式记录的曲库）后，
    // 库里此前按正常歌曲入库的同扩展名记录需要强制降级为「不支持格式」占位并自动隐藏。
    // 只处理「当前不受支持且还不是占位」的路径，已有占位仍按 mtime+size 增量跳过。
    let downgraded_unsupported_paths: std::collections::HashSet<String> = existing_mtimes
        .keys()
        .filter(|path| {
            !unsupported_placeholder_paths.contains(*path)
                && std::path::Path::new(path)
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(is_unsupported_audio_extension)
        })
        .cloned()
        .collect();
    if !legacy_supported_placeholders.is_empty() {
        existing_mtimes.retain(|path, _| !legacy_supported_placeholders.contains(path));
    }
    if !downgraded_unsupported_paths.is_empty() {
        info!(
            "Rescanning {} song(s) whose format is currently unsupported",
            downgraded_unsupported_paths.len()
        );
        existing_mtimes.retain(|path, _| !downgraded_unsupported_paths.contains(path));
    }
    let scanner = FolderScanner::new();
    let mut result = match scanner
        .scan(folder, existing_mtimes, app_handle.clone())
        .await
    {
        Ok(result) => result,
        Err(e) => {
            if e.to_string() != "Scan cancelled" {
                emit_scan_error(app_handle, e.to_string());
            }
            return Err(e);
        }
    };

    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 2. 清理已不存在的歌曲记录：仅处理「DB 有、本次遍历没见到」的候选路径，
    //    这些路径仍逐个走数据安全护栏（父目录/悬空链接）判定。
    let seen_paths: std::collections::HashSet<String> = result.seen_paths.iter().cloned().collect();
    app_handle.emit_progress(serde_json::json!({ "phase": "cleanup" }));
    let cleanup_result = match cleanup_scope {
        CleanupScope::Global => db.cleanup_nonexistent_songs(&seen_paths).await,
        CleanupScope::Folder => {
            db.cleanup_nonexistent_songs_in_folder(folder, &seen_paths)
                .await
        }
    };
    match cleanup_result {
        Ok(removed) => info!("Removed {} non-existent songs", removed),
        Err(e) => error!("Failed to cleanup non-existent songs: {}", e),
    }

    // 3. 全局清理时，同时清掉「不在当前曲库根下」的记录。
    //    ⚠️ 只在 Global 范围执行：扫描子文件夹时 folder 是子路径，用它当基准
    //    会把主目录下的其他歌曲全部误判为「范围外」。调用方保证 Global 时
    //    folder 就是当前 music_folder 的原值。
    if matches!(cleanup_scope, CleanupScope::Global) {
        match db.cleanup_songs_outside_folder(folder).await {
            Ok(removed) => {
                if removed > 0 {
                    info!("Removed {} song(s) outside the music folder", removed);
                }
            }
            Err(e) => error!("Failed to cleanup songs outside music folder: {}", e),
        }
    }

    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 4. 落库；同时累计真实写入/失败数，供前端区分「发现 N 首」与「成功入库 N 首」
    let mut saved = 0usize;
    let mut save_failed = 0usize;

    // 历史占位记录被重新识别为受支持格式时，新扫描可能因元数据仍无法解析
    // 而带回 is_placeholder=true；此时必须允许覆盖旧占位字段，否则会永远停在
    // 「无法播放 / 不支持的格式」。仅对本次确认要迁移的旧占位路径放开。
    if !legacy_supported_placeholders.is_empty() {
        for song in &mut result.normal_songs {
            if song.is_placeholder && legacy_supported_placeholders.contains(&song.path) {
                song.is_placeholder = false;
            }
        }
    }

    if !result.normal_songs.is_empty() {
        let mut upsert_ok = false;
        match db.upsert_songs(&result.normal_songs).await {
            Ok((success, errors)) => {
                saved += success;
                save_failed += errors;
                upsert_ok = true;
                if errors > 0 {
                    warn!("{} normal songs failed to insert", errors);
                }
                info!("Saved {} normal songs, {} errors", success, errors);
            }
            Err(e) => {
                save_failed += result.normal_songs.len();
                error!("Failed to save normal songs: {}", e);
            }
        }
        if upsert_ok && !legacy_supported_placeholders.is_empty() {
            let promoted_paths: Vec<String> = result
                .normal_songs
                .iter()
                .filter(|song| legacy_supported_placeholders.contains(&song.path))
                .map(|song| song.path.clone())
                .collect();
            if !promoted_paths.is_empty() {
                if let Err(e) = db.unhide_songs_batch(promoted_paths).await {
                    warn!(
                        "Failed to unhide legacy placeholder paths now supported: {}",
                        e
                    );
                }
            }
        }
    }

    // 加密/占位歌曲入库后自动隐藏：占位记录无法直接播放，留在列表里只会让用户困惑。
    // 成功解析元数据的 NCM（is_placeholder=false）支持内置解密播放，不再自动隐藏；
    // 解析失败的 NCM 占位与其他加密格式仍按原规则隐藏。
    // hide_songs_batch 内部会跳过「用户手动取消过隐藏」的路径，故可无条件调用。
    if !result.encrypted_songs.is_empty() {
        let (downgraded_songs, regular_encrypted_songs): (Vec<&Song>, Vec<&Song>) = result
            .encrypted_songs
            .iter()
            .partition(|song| downgraded_unsupported_paths.contains(&song.path));
        // 已正常入库的歌曲因格式被关闭而降级：必须显式覆盖旧标签，避免占位保护保留可播假象。
        if !downgraded_songs.is_empty() {
            let songs_to_save: Vec<Song> = downgraded_songs.into_iter().cloned().collect();
            let downgraded_paths = auto_hide_encrypted_song_paths(&songs_to_save);
            match db
                .upsert_songs_as_unsupported_placeholders(&songs_to_save)
                .await
            {
                Ok((success, errors)) => {
                    saved += success;
                    save_failed += errors;
                    if success > 0 && !downgraded_paths.is_empty() {
                        // 确定性降级：清除「取消隐藏」标记，否则之前开启格式时
                        // 系统自动解除隐藏留下的标记会让自动隐藏静默跳过这些歌曲。
                        if let Err(e) = db.hide_songs_batch(downgraded_paths, false).await {
                            error!("Failed to auto-hide downgraded unsupported songs: {}", e);
                        }
                    }
                    if errors > 0 {
                        warn!("{} downgraded placeholder songs failed to insert", errors);
                    }
                }
                Err(e) => {
                    save_failed += songs_to_save.len();
                    error!("Failed to save downgraded unsupported songs: {}", e);
                }
            }
        }
        if !regular_encrypted_songs.is_empty() {
            let songs_to_save: Vec<Song> = regular_encrypted_songs.into_iter().cloned().collect();
            let encrypted_paths = auto_hide_encrypted_song_paths(&result.encrypted_songs);
            match db.upsert_songs(&songs_to_save).await {
                Ok((success, errors)) => {
                    saved += success;
                    save_failed += errors;
                    if success > 0 && !encrypted_paths.is_empty() {
                        if let Err(e) = db.hide_songs_batch(encrypted_paths, true).await {
                            error!("Failed to auto-hide encrypted songs: {}", e);
                        }
                    }
                    if errors > 0 {
                        warn!("{} encrypted songs failed to insert", errors);
                    }
                }
                Err(e) => {
                    save_failed += songs_to_save.len();
                    error!("Failed to save encrypted songs: {}", e);
                }
            }
        }
    }

    // 4.5 同步主音乐文件夹的持久化资料目录（歌词 / 专辑封面 / 歌手头像）：
    //     导入外部工具放入的数据、补齐旧缓存中已有但资料目录缺失的文件；
    //     专辑封面可能替换 DB token，必须在后续孤儿清理前完成。
    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }
    let library_sync = crate::library_data::sync_library_data(db, &library_data_root).await;

    let cover_pairs_after = match db.get_all_song_cover_pairs().await {
        Ok(pairs) => Some(pairs),
        Err(e) => {
            warn!(
                "Failed to snapshot song covers after scan; frontend will invalidate all caches: {}",
                e
            );
            None
        }
    };
    let changed_cover_paths =
        resolve_changed_cover_paths(cover_pairs_before.as_deref(), cover_pairs_after.as_deref());

    // 5. 回收孤儿/失效缩略图与封面文件：歌曲被移出曲库后，缓存没有任何清理
    //    路径，会随每次库变更持续累积占用磁盘。取数失败时跳过，避免误删整个缓存；
    //    成功取到空列表表示曲库确实为空，此时清理函数会回收全部孤儿（不会跳过）。
    //
    //    用 get_all_song_paths（无 WHERE 过滤）而不是 get_all_song_mtimes：
    //    后者带 `WHERE file_mtime IS NOT NULL`，会把 mtime 为 NULL 的历史记录
    //    误判为「不在曲库」而删掉它们的缩略图。这里也只需 path 一列，更省。
    match db.get_all_song_paths().await {
        Ok(valid_paths) => {
            let song_count = valid_paths.len();
            if let Err(e) = tokio::task::spawn_blocking(move || {
                crate::thumbnail::cleanup_orphan_thumbnails(&valid_paths);
                // 曲库规模变化后同步刷新封面预算（结合磁盘剩余空间）
                crate::cover_store::refresh_cover_cache_budget(song_count);
            })
            .await
            {
                warn!("Orphan thumbnail cleanup task failed: {}", e);
            }
        }
        Err(e) => warn!("Skipping orphan thumbnail cleanup: {}", e),
    }

    match db.get_all_cover_tokens().await {
        Ok(tokens) => {
            if let Err(e) = tokio::task::spawn_blocking(move || {
                // cleanup_orphan_covers 内会先同步 DB 引用快照，再执行孤儿清理与预算淘汰
                crate::cover_store::cleanup_orphan_covers(&tokens);
                crate::cover_store::enforce_cover_cache_budget();
            })
            .await
            {
                warn!("Orphan cover cleanup task failed: {}", e);
            }
        }
        Err(e) => warn!("Skipping orphan cover cleanup: {}", e),
    }

    // 5.5 扫描阶段预热首屏缩略图：本次新增/更新封面的歌曲在 scan_complete 之前
    //     先完成 112 + 512 两档持久化缩略图，保证冷启动首次进入列表后立即拖动
    //     滚动条也能直接命中磁盘缓存，不必在拖动过程中等逐张解码。
    //     只处理新增或封面 token 真正变化的路径（首次全量扫描即全部新增歌曲）；
    //     增量扫描里仅元数据变化的歌曲不会重复生成。相同封面内容合并解码，最多 4 线程。
    let prewarm_targets =
        compute_scan_prewarm_targets(cover_pairs_before.as_deref(), cover_pairs_after.as_deref());
    let covers_to_prewarm: Vec<(String, String)> = cover_pairs_after
        .as_deref()
        .map(|pairs| {
            pairs
                .iter()
                .filter_map(|(path, cover)| {
                    let token = cover.as_deref()?;
                    prewarm_targets
                        .contains(path.as_str())
                        .then(|| (path.clone(), token.to_string()))
                })
                .collect()
        })
        .unwrap_or_default();
    if !covers_to_prewarm.is_empty() {
        let target_count = covers_to_prewarm.len();
        let started = std::time::Instant::now();
        match tokio::task::spawn_blocking(move || {
            crate::thumbnail::prewarm_thumbnails_for_scan_covers(covers_to_prewarm)
        })
        .await
        {
            Ok(written) => info!(
                "Prewarmed {} scan cover thumbnail(s) for {} song(s) in {}ms",
                written,
                target_count,
                started.elapsed().as_millis()
            ),
            Err(e) => warn!("Scan cover thumbnail prewarm task failed: {}", e),
        }
    }

    // 5.6 缩略图缓存预算必须在预热写入之后执行，确保本次刚生成的缩略图计入
    //     256MB 上限，而不是等下次扫描才回收。
    if let Err(e) =
        tokio::task::spawn_blocking(crate::thumbnail::enforce_thumbnail_cache_limit).await
    {
        warn!("Thumbnail cache limit enforcement task failed: {}", e);
    }

    if save_failed > 0 {
        warn!(
            "Scan finished with {} song(s) failing to persist ({} saved)",
            save_failed, saved
        );
    }

    // 取消后不再广播完成事件：调用方会启动一次新扫描，由新扫描负责最终落库与通知。
    if is_cancelled() {
        anyhow::bail!("Scan cancelled");
    }

    // 曲库结构可能已变化（新增/移除了符号链接）→ 先让路径校验的白名单缓存失效，
    // 否则新出现的链接在缓存过期前不被认可，其下的歌曲 / 歌词会返回 Access denied。
    crate::path_validator::invalidate_secondary_targets_cache();

    // 本次新增/更新歌曲中实际带封面、带歌词的数量，供手动刷新的右下角提示展示。
    // 只统计本次真正重新提取过元数据的歌曲（增量扫描跳过的未变文件不计入）。
    let covers = result
        .normal_songs
        .iter()
        .chain(result.encrypted_songs.iter())
        .filter(|song| song.cover.is_some())
        .count();
    let lyric_paths: Vec<PathBuf> = result
        .normal_songs
        .iter()
        .map(|song| PathBuf::from(&song.path))
        .collect();
    let lyrics = if lyric_paths.is_empty() {
        0
    } else {
        let music_root = db
            .get_setting("music_folder")
            .await
            .ok()
            .flatten()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| folder.to_string());
        tokio::task::spawn_blocking(move || {
            let secondary_targets = crate::path_validator::get_secondary_targets(&music_root);
            lyric_paths
                .par_iter()
                .filter(|path| {
                    crate::lyrics::get_lyrics(path, &music_root, &secondary_targets).is_some()
                })
                .count()
        })
        .await
        .unwrap_or(0)
    };

    let summary = ScanSummary {
        normal: result.normal_songs.len(),
        encrypted: result.encrypted_songs.len(),
        skipped: result.skipped,
        metadata_errors: result.metadata_errors.len(),
        saved,
        save_failed,
        covers,
        lyrics,
        artist_avatars_changed: library_sync.artist_avatars_changed,
        changed_cover_paths,
    };

    // 6. 通知前端重新拉取曲库 —— **必须在落库之后**，否则前端拉到的仍是旧数据
    emit_scan_complete(app_handle, summary.clone());

    Ok(summary)
}

#[cfg(test)]
mod bench;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_summary_serializes_all_counts() {
        // 前后端契约：这些字段名必须与 ScanSummary.ts 一致
        let summary = ScanSummary {
            normal: 3,
            encrypted: 1,
            skipped: 2,
            metadata_errors: 1,
            saved: 3,
            save_failed: 1,
            covers: 2,
            lyrics: 1,
            artist_avatars_changed: true,
            changed_cover_paths: Some(vec!["/music/changed.flac".into()]),
        };
        let value = serde_json::to_value(summary).expect("ScanSummary 应可序列化");

        assert_eq!(value["normal"], 3);
        assert_eq!(value["encrypted"], 1);
        assert_eq!(value["skipped"], 2);
        assert_eq!(value["metadata_errors"], 1);
        assert_eq!(value["saved"], 3);
        assert_eq!(value["save_failed"], 1);
        assert_eq!(value["covers"], 2);
        assert_eq!(value["lyrics"], 1);
        assert_eq!(value["artist_avatars_changed"], true);
        assert_eq!(
            value["changed_cover_paths"],
            serde_json::json!(["/music/changed.flac"])
        );
    }

    #[test]
    fn changed_cover_paths_only_reports_real_cover_token_changes_and_removals() {
        let before = vec![
            (
                "/music/same-cover.flac".to_string(),
                Some("hash-a".to_string()),
            ),
            (
                "/music/same-cover-meta.flac".to_string(),
                Some("hash-b".to_string()),
            ),
            (
                "/music/changed-cover.flac".to_string(),
                Some("hash-old".to_string()),
            ),
            (
                "/music/cleared-cover.flac".to_string(),
                Some("hash-c".to_string()),
            ),
            (
                "/music/removed-cover.flac".to_string(),
                Some("hash-d".to_string()),
            ),
            ("/music/no-cover.flac".to_string(), None),
        ];
        let after = vec![
            (
                "/music/same-cover.flac".to_string(),
                Some("hash-a".to_string()),
            ),
            (
                "/music/same-cover-meta.flac".to_string(),
                Some("hash-b".to_string()),
            ),
            (
                "/music/changed-cover.flac".to_string(),
                Some("hash-new".to_string()),
            ),
            ("/music/cleared-cover.flac".to_string(), None),
            ("/music/no-cover.flac".to_string(), None),
            (
                "/music/added-cover.flac".to_string(),
                Some("hash-new-song".to_string()),
            ),
        ];

        let changed = compute_changed_cover_paths(&before, &after);
        assert_eq!(
            changed,
            vec![
                "/music/changed-cover.flac".to_string(),
                "/music/cleared-cover.flac".to_string(),
                "/music/removed-cover.flac".to_string(),
            ]
        );
    }

    #[test]
    fn changed_cover_paths_returns_none_when_either_snapshot_is_missing() {
        let before = vec![("/music/a.flac".to_string(), Some("hash-a".to_string()))];
        let after = vec![("/music/a.flac".to_string(), Some("hash-b".to_string()))];

        assert_eq!(
            resolve_changed_cover_paths(Some(&before), Some(&after)),
            Some(vec!["/music/a.flac".to_string()])
        );
        assert_eq!(resolve_changed_cover_paths(None, Some(&after)), None);
        assert_eq!(resolve_changed_cover_paths(Some(&before), None), None);
        assert_eq!(resolve_changed_cover_paths(None, None), None);
    }

    #[test]
    fn scan_prewarm_targets_only_include_added_or_cover_changed_paths() {
        let before = vec![
            (
                "/music/same-cover.flac".to_string(),
                Some("hash-a".to_string()),
            ),
            (
                "/music/same-cover-meta.flac".to_string(),
                Some("hash-b".to_string()),
            ),
            (
                "/music/changed-cover.flac".to_string(),
                Some("hash-old".to_string()),
            ),
            (
                "/music/cleared-cover.flac".to_string(),
                Some("hash-c".to_string()),
            ),
            (
                "/music/removed-cover.flac".to_string(),
                Some("hash-d".to_string()),
            ),
            ("/music/no-cover.flac".to_string(), None),
        ];
        let after = vec![
            (
                "/music/same-cover.flac".to_string(),
                Some("hash-a".to_string()),
            ),
            (
                "/music/same-cover-meta.flac".to_string(),
                Some("hash-b".to_string()),
            ),
            (
                "/music/changed-cover.flac".to_string(),
                Some("hash-new".to_string()),
            ),
            ("/music/cleared-cover.flac".to_string(), None),
            ("/music/no-cover.flac".to_string(), None),
            (
                "/music/added-cover.flac".to_string(),
                Some("hash-new-song".to_string()),
            ),
            ("/music/added-no-cover.flac".to_string(), None),
        ];

        let targets = compute_scan_prewarm_targets(Some(&before), Some(&after));
        let expected: std::collections::HashSet<String> = [
            "/music/changed-cover.flac".to_string(),
            "/music/added-cover.flac".to_string(),
        ]
        .into_iter()
        .collect();
        assert_eq!(targets, expected);
    }

    #[test]
    fn scan_prewarm_targets_empty_when_either_snapshot_missing() {
        let before = vec![("/music/a.flac".to_string(), Some("hash-a".to_string()))];
        let after = vec![("/music/a.flac".to_string(), Some("hash-b".to_string()))];

        assert_eq!(
            compute_scan_prewarm_targets(Some(&before), Some(&after)),
            ["/music/a.flac".to_string()].into_iter().collect()
        );
        assert!(compute_scan_prewarm_targets(None, Some(&after)).is_empty());
        assert!(compute_scan_prewarm_targets(Some(&before), None).is_empty());
        assert!(compute_scan_prewarm_targets(None, None).is_empty());
    }
    #[derive(Clone)]
    struct NoopScanEmitter;
    impl ScanEmitter for NoopScanEmitter {
        fn emit_progress(&self, _payload: serde_json::Value) {}
        fn emit_scan_complete(&self, _summary: ScanSummary) {}
        fn emit_scan_error(&self, _message: String) {}
    }

    #[tokio::test]
    async fn empty_mountpoint_scan_preserves_db_and_recovers_when_volume_returns() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path().join("mount");
        std::fs::create_dir_all(&root).unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        let old_path = root.join("old.mp3").to_string_lossy().to_string();
        let old_song = crate::database::Song {
            id: "old".into(),
            title: "Old".into(),
            artist: "Artist".into(),
            album: "Album".into(),
            album_artist: None,
            duration: 1.0,
            path: old_path.clone(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: Some(1),
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[old_song]).await.unwrap();

        // 挂载点目录存在但为空（外置盘/NAS 未挂载）：必须报错且不删 DB 记录
        let err = scan_and_persist(
            &db,
            root.to_str().unwrap(),
            CleanupScope::Global,
            &NoopScanEmitter,
        )
        .await
        .unwrap_err();
        assert!(
            err.to_string().contains("未挂载") || err.to_string().contains("为空"),
            "err={err}"
        );
        assert_eq!(db.get_songs().await.unwrap().len(), 1);

        // 卷恢复后再次扫描：应写入新曲并清理掉旧记录
        std::fs::write(root.join("new.mp3"), b"not audio").unwrap();
        let summary = scan_and_persist(
            &db,
            root.to_str().unwrap(),
            CleanupScope::Global,
            &NoopScanEmitter,
        )
        .await
        .unwrap();
        assert_eq!(summary.saved, 1);
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert!(songs[0].path.ends_with("new.mp3"));
    }

    #[tokio::test]
    async fn oga_files_are_scanned_as_normal_songs() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path().join("music");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("tone.oga"), b"fake ogg audio").unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        let summary = scan_and_persist(
            &db,
            root.to_str().unwrap(),
            CleanupScope::Global,
            &NoopScanEmitter,
        )
        .await
        .unwrap();

        assert_eq!(summary.normal, 1, "OGA 应走正常曲库扫描分支");
        assert_eq!(summary.encrypted, 0);
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert!(songs[0].path.ends_with("tone.oga"));
        assert!(
            db.get_hidden_paths().await.unwrap().is_empty(),
            "OGA 不应被自动隐藏"
        );
    }

    #[test]
    fn only_placeholder_encrypted_songs_are_auto_hidden() {
        use crate::database::test_support::make_song;

        let playable_ncm = make_song("/music/playable.ncm", "Playable NCM");
        let mut broken_ncm = make_song("/music/broken.ncm", "Broken NCM");
        broken_ncm.is_placeholder = true;
        let mut qmc_placeholder = make_song("/music/encrypted.qmc0", "QMC");
        qmc_placeholder.is_placeholder = true;

        assert_eq!(
            auto_hide_encrypted_song_paths(&[playable_ncm, broken_ncm, qmc_placeholder,]),
            vec![
                "/music/broken.ncm".to_string(),
                "/music/encrypted.qmc0".to_string(),
            ]
        );
    }

    #[tokio::test]
    async fn legacy_auto_hidden_playable_ncm_is_restored_on_scan() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path().join("music");
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("playable.ncm");
        std::fs::write(&file, b"existing placeholder bytes").unwrap();
        let meta = std::fs::metadata(&file).unwrap();
        let mtime = meta
            .modified()
            .unwrap()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64;
        let path_str = file.to_string_lossy().to_string();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.upsert_songs(&[crate::database::Song {
            id: "legacy-ncm".into(),
            title: "Playable NCM".into(),
            artist: "Artist".into(),
            album: "Album".into(),
            album_artist: None,
            duration: 180.0,
            path: path_str.clone(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: Some(mtime),
            file_size: Some(meta.len() as i64),
            track_number: None,
            is_placeholder: false,
        }])
        .await
        .unwrap();
        db.hide_song(&path_str, true).await.unwrap();
        assert!(db.is_song_hidden(&path_str).await.unwrap());

        scan_and_persist(
            &db,
            root.to_str().unwrap(),
            CleanupScope::Global,
            &NoopScanEmitter,
        )
        .await
        .unwrap();

        assert!(
            !db.is_song_hidden(&path_str).await.unwrap(),
            "扫描应恢复旧版误隐藏的可播放 NCM"
        );
    }

    #[tokio::test]
    async fn legacy_unsupported_placeholder_is_promoted_when_format_becomes_supported() {
        use crate::constants::{UNSUPPORTED_PLACEHOLDER_ALBUM, UNSUPPORTED_PLACEHOLDER_ARTIST};
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path().join("music");
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("sample.wma");
        std::fs::write(&file, b"fake wma audio").unwrap();
        let meta = std::fs::metadata(&file).unwrap();
        let mtime = meta
            .modified()
            .unwrap()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64;
        let size = meta.len() as i64;
        let path_str = file.to_string_lossy().to_string();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.upsert_songs(&[crate::database::Song {
            id: "legacy-wma".into(),
            title: "sample [WMA格式]".into(),
            artist: UNSUPPORTED_PLACEHOLDER_ARTIST.into(),
            album: UNSUPPORTED_PLACEHOLDER_ALBUM.into(),
            album_artist: None,
            duration: 0.0,
            path: path_str.clone(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: Some(mtime),
            file_size: Some(size),
            track_number: None,
            is_placeholder: true,
        }])
        .await
        .unwrap();
        db.hide_song(&path_str, true).await.unwrap();

        // 故意不改文件 mtime/size：验证升级迁移不依赖增量指纹变化。
        let summary = scan_and_persist(
            &db,
            root.to_str().unwrap(),
            CleanupScope::Global,
            &NoopScanEmitter,
        )
        .await
        .unwrap();
        let songs = db.get_songs().await.unwrap();
        let hidden = db.get_hidden_paths().await.unwrap();
        assert_eq!(songs.len(), 1);

        if cfg!(feature = "pro-formats") {
            assert_eq!(summary.normal, 1, "Pro 应将旧 WMA 占位强制重扫为正常歌曲");
            assert!(
                !songs[0].title.contains("WMA格式"),
                "旧占位标题应被替换: {}",
                songs[0].title
            );
            assert_ne!(songs[0].artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
            assert_ne!(songs[0].album, UNSUPPORTED_PLACEHOLDER_ALBUM);
            assert!(
                hidden.is_empty(),
                "Pro 重扫后应解除旧占位的自动隐藏: {hidden:?}"
            );
            assert!(db
                .get_unsupported_placeholder_paths()
                .await
                .unwrap()
                .is_empty());
        } else {
            assert_eq!(summary.normal, 0);
            assert_eq!(songs[0].artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
            assert_eq!(songs[0].album, UNSUPPORTED_PLACEHOLDER_ALBUM);
            assert!(
                hidden.contains(&path_str),
                "标准版应继续隐藏 WMA 占位: {hidden:?}"
            );
            assert_eq!(
                db.get_unsupported_placeholder_paths().await.unwrap(),
                vec![path_str]
            );
        }
    }

    #[tokio::test]
    async fn legacy_unsupported_placeholder_is_promoted_on_refresh_when_format_becomes_supported() {
        use crate::constants::{UNSUPPORTED_PLACEHOLDER_ALBUM, UNSUPPORTED_PLACEHOLDER_ARTIST};
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path().join("music");
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("sample.wma");
        std::fs::write(&file, b"fake wma audio").unwrap();
        let meta = std::fs::metadata(&file).unwrap();
        let mtime = meta
            .modified()
            .unwrap()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64;
        let size = meta.len() as i64;
        let path_str = file.to_string_lossy().to_string();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.set_setting("music_folder", root.to_str().unwrap())
            .await
            .unwrap();
        db.upsert_songs(&[crate::database::Song {
            id: "legacy-wma-refresh".into(),
            title: "sample [WMA格式]".into(),
            artist: UNSUPPORTED_PLACEHOLDER_ARTIST.into(),
            album: UNSUPPORTED_PLACEHOLDER_ALBUM.into(),
            album_artist: None,
            duration: 0.0,
            path: path_str.clone(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: Some(mtime),
            file_size: Some(size),
            track_number: None,
            is_placeholder: true,
        }])
        .await
        .unwrap();
        db.hide_song(&path_str, true).await.unwrap();

        let summary = refresh_song_metadata(&db, std::slice::from_ref(&path_str))
            .await
            .unwrap();
        let songs = db.get_songs().await.unwrap();
        let hidden = db.get_hidden_paths().await.unwrap();
        assert_eq!(summary.requested, 1);
        assert_eq!(songs.len(), 1);

        if cfg!(feature = "pro-formats") {
            assert_eq!(summary.refreshed, 1, "Pro 单曲刷新应重扫旧 WMA 占位");
            assert!(
                !songs[0].title.contains("WMA格式"),
                "旧占位标题应被替换: {}",
                songs[0].title
            );
            assert_ne!(songs[0].artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
            assert_ne!(songs[0].album, UNSUPPORTED_PLACEHOLDER_ALBUM);
            assert!(
                hidden.is_empty(),
                "Pro 单曲刷新后应解除旧占位的自动隐藏: {hidden:?}"
            );
            assert!(db
                .get_unsupported_placeholder_paths()
                .await
                .unwrap()
                .is_empty());
        } else {
            assert_eq!(summary.refreshed, 1);
            assert_eq!(songs[0].artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
            assert_eq!(songs[0].album, UNSUPPORTED_PLACEHOLDER_ALBUM);
            assert!(
                hidden.contains(&path_str),
                "标准版应继续隐藏 WMA 占位: {hidden:?}"
            );
            assert_eq!(
                db.get_unsupported_placeholder_paths().await.unwrap(),
                vec![path_str]
            );
        }
    }

    #[cfg(test)]
    fn downgrade_fixture_extension() -> (&'static str, &'static str) {
        if cfg!(feature = "pro-formats") {
            ("mka", "MKA格式")
        } else {
            ("wma", "WMA格式")
        }
    }

    #[tokio::test]
    async fn normal_song_is_downgraded_when_format_becomes_unsupported() {
        use crate::constants::{UNSUPPORTED_PLACEHOLDER_ALBUM, UNSUPPORTED_PLACEHOLDER_ARTIST};
        let _guard = crate::format_switches::test_support::lock_with(|switches| {
            // 只切 MKA：WMA 旧占位迁移用例不持锁且依赖 wma 默认开启，避免并行测试互相干扰。
            switches.mka = false;
        });
        let (ext, label) = downgrade_fixture_extension();
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path().join("music");
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join(format!("sample.{ext}"));
        std::fs::write(&file, b"fake audio payload").unwrap();
        let meta = std::fs::metadata(&file).unwrap();
        let mtime = meta
            .modified()
            .unwrap()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64;
        let size = meta.len() as i64;
        let path_str = file.to_string_lossy().to_string();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.upsert_songs(&[Song {
            id: "normal-format".into(),
            title: "Normal Song".into(),
            artist: "Real Artist".into(),
            album: "Real Album".into(),
            album_artist: Some("Real AlbumArtist".into()),
            duration: 180.0,
            path: path_str.clone(),
            cover: None,
            created_at: chrono::Utc::now(),
            file_mtime: Some(mtime),
            file_size: Some(size),
            track_number: Some(2),
            is_placeholder: false,
        }])
        .await
        .unwrap();
        // 模拟此前开启格式时系统解除隐藏留下的 override，确定性降级仍应重新隐藏。
        db.hide_song(&path_str, true).await.unwrap();
        db.unhide_song(&path_str).await.unwrap();

        let summary = scan_and_persist(
            &db,
            root.to_str().unwrap(),
            CleanupScope::Global,
            &NoopScanEmitter,
        )
        .await
        .unwrap();
        assert_eq!(summary.normal, 0);
        assert_eq!(summary.encrypted, 1);
        assert_eq!(summary.saved, 1);
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, format!("sample [{label}]"));
        assert_eq!(songs[0].artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
        assert_eq!(songs[0].album, UNSUPPORTED_PLACEHOLDER_ALBUM);
        assert_eq!(songs[0].duration, 0.0);
        assert_eq!(songs[0].album_artist, None);
        assert_eq!(songs[0].track_number, None);
        assert!(db.is_song_hidden(&path_str).await.unwrap());
        assert_eq!(
            db.get_unsupported_placeholder_paths().await.unwrap(),
            vec![path_str]
        );
    }

    #[tokio::test]
    async fn refresh_downgrades_normal_song_when_format_becomes_unsupported() {
        use crate::constants::{UNSUPPORTED_PLACEHOLDER_ALBUM, UNSUPPORTED_PLACEHOLDER_ARTIST};
        let _guard = crate::format_switches::test_support::lock_with(|switches| {
            switches.mka = false;
        });
        let (ext, label) = downgrade_fixture_extension();
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path().join("music");
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join(format!("refresh.{ext}"));
        std::fs::write(&file, b"fake audio payload").unwrap();
        let meta = std::fs::metadata(&file).unwrap();
        let mtime = meta
            .modified()
            .unwrap()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64;
        let size = meta.len() as i64;
        let path_str = file.to_string_lossy().to_string();

        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.set_setting("music_folder", root.to_str().unwrap())
            .await
            .unwrap();
        db.upsert_songs(&[Song {
            id: "refresh-format".into(),
            title: "Refresh Song".into(),
            artist: "Real Artist".into(),
            album: "Real Album".into(),
            album_artist: Some("Real AlbumArtist".into()),
            duration: 180.0,
            path: path_str.clone(),
            cover: Some("cover-token".into()),
            created_at: chrono::Utc::now(),
            file_mtime: Some(mtime),
            file_size: Some(size),
            track_number: Some(5),
            is_placeholder: false,
        }])
        .await
        .unwrap();
        db.hide_song(&path_str, true).await.unwrap();
        db.unhide_song(&path_str).await.unwrap();

        let summary = refresh_song_metadata(&db, std::slice::from_ref(&path_str))
            .await
            .unwrap();
        assert_eq!(summary.requested, 1);
        assert_eq!(summary.refreshed, 1);
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, format!("refresh [{label}]"));
        assert_eq!(songs[0].artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
        assert_eq!(songs[0].album, UNSUPPORTED_PLACEHOLDER_ALBUM);
        assert_eq!(songs[0].album_artist, None);
        assert_eq!(songs[0].track_number, None);
        assert_eq!(songs[0].duration, 0.0);
        assert_eq!(db.get_song_cover(&path_str).await.unwrap(), None);
        assert!(db.is_song_hidden(&path_str).await.unwrap());
    }
}
