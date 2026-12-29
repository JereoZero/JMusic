//! 文件夹遍历扫描：WalkDir 候选收集、增量判定、rayon 并行元数据提取、
//! 正常/加密/不支持格式的单曲处理，以及 NCM 头部解析。
//!
//! 本模块只负责扫描与元数据提取，**不写库**；落库与事件广播由根模块编排。
//!
//! ## 增量扫描策略（#230）
//!
//! 默认只用 `file_mtime + file_size` 判定文件未变并跳过元数据提取，**不做内容哈希，
//! 也不做随机抽查**。原因是：全量哈希或头尾小块采样哈希都需要对每首未变歌曲执行
//! `open + read`（在 NAS/HDD 上会抵消 #250 的增量扫描收益与 #254 的降频目标），
//! 若要持久化基线还需新增 DB 指纹列、迁移并为旧库一次性补齐；而「mtime 与 size
//! 都不变的内容改写」（恢复备份、`rsync -t` 后同尺寸重打标签）属于极边缘场景。
//!
//! 因此保留 mtime + size 快路径，并明确接受该漏判：
//! - 任一 `mtime` 或 `size` 变化仍会触发重扫（覆盖绝大多数替换/编辑场景）；
//! - 已在库歌曲可通过专辑/歌手/歌单/喜欢等视图的「刷新」强制重读元数据
//!   （走 `refresh_song_metadata`，不做 mtime 增量跳过）；
//! - 用户也可让文件 mtime 变化（如 `touch`）后重新扫描。
//!
//! 若未来需要自动发现「同 mtime 同 size」改写，应单独立项：DB 保存内容指纹 +
//! 有上限的低频抽查预算，不能让默认扫描重新变成全量读文件。

use crate::constants::{
    is_encrypted_extension, is_library_audio_extension, is_unsupported_audio_extension,
    ENCRYPTED_AUDIO_EXTENSIONS, MAX_SCAN_DEPTH, UNSUPPORTED_PLACEHOLDER_ALBUM,
    UNSUPPORTED_PLACEHOLDER_ARTIST,
};
use crate::database::Song;
use crate::metadata::MetadataExtractor;
use crate::scanner::types::ScanResult;
use crate::scanner::ScanEmitter;
use chrono::Utc;
use rayon::prelude::*;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tracing::{debug, info, warn};
use uuid::Uuid;
use walkdir::WalkDir;

/// 扫描进度 emit 的间隔（避免高频 emit 淹没前端）
const WALK_EMIT_INTERVAL: usize = 200;
const METADATA_EMIT_INTERVAL: usize = 50;
/// NCM 内嵌封面上限（20 MB），与普通音频嵌入封面保持一致。
const MAX_NCM_COVER_BYTES: usize = 20 * 1024 * 1024;
/// 单次遍历允许同时保持打开的目录句柄上限。
///
/// walkdir 3 默认不限制（跟随符号链接时每层最多占 2 个 fd）；macOS 默认
/// 256 fd 软限制下，极深目录可能触发 EMFILE。超出后 walkdir 会缓冲目录项
/// 并改用完整路径继续遍历，不影响正常音乐目录。
const WALK_MAX_OPEN: usize = 32;

/// 增量扫描跳过判定（#230 策略）：仅当 `mtime` 与 `size` 都已知且完全一致时跳过。
///
/// 不读取文件内容；`size` 为 `None`（历史记录尚未回填）时保守重扫一次。
pub(crate) fn should_skip_unchanged(
    existing: Option<&(i64, Option<i64>)>,
    mtime: i64,
    size: Option<i64>,
) -> bool {
    matches!(
        existing,
        Some(&(existing_mtime, Some(existing_size)))
            if existing_mtime == mtime && size == Some(existing_size)
    )
}

pub struct FolderScanner {
    /// 单次遍历+元数据提取的总时限。超时在阶段边界返回错误且不写库/不清理，
    /// 避免 NAS/外置盘慢 IO 长时间卡死扫描（#253）。
    timeout: Duration,
}

pub(crate) fn default_scan_timeout() -> Duration {
    std::env::var("JLOCAL_SCAN_TIMEOUT_MS")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .filter(|ms| *ms > 0)
        .map(Duration::from_millis)
        .unwrap_or_else(|| Duration::from_secs(30 * 60))
}

/// 文件身份标识，用于扫描去重。
///
/// # 为什么不用 `path.canonicalize()`
///
/// 同一文件可能经不同路径到达（符号链接、大小写差异、挂载点别名），必须去重。
/// 原实现用 canonicalize 后的路径作键，但它要逐级解析路径上每个组件 ——
/// 实测比一次 stat **贵约 5.8 倍**（6000 文件：realpath 577ms vs stat 99ms），
/// 而 `(dev, ino)` 直接取自那次本来就要做的 stat，零额外成本。
///
/// # 行为差异
///
/// 硬链接（同一 inode 对应多个路径）会被去重，只入库一次。
/// 音乐库中硬链接极罕见，且「同一份音频只出现一次」本身更符合预期。
#[cfg(unix)]
type FileId = (u64, u64);

#[cfg(unix)]
fn file_id(path: &Path, _metadata: &walkdir::Metadata) -> FileId {
    use std::os::unix::fs::MetadataExt;
    // walkdir 3 的 Metadata 是自带的跨平台封装，不暴露 dev/ino；Unix 上 stat 很便宜，
    // 这里按路径补一次查询即可（Windows 走下面的 canonicalize 回退分支）。
    match std::fs::metadata(path) {
        Ok(md) => (md.dev(), md.ino()),
        Err(_) => (u64::MAX, 0),
    }
}

/// 非 Unix 平台回退到 canonicalize（Windows 支持已推迟，此分支当前不会执行）
#[cfg(not(unix))]
type FileId = PathBuf;

#[cfg(not(unix))]
fn file_id(path: &Path, _metadata: &walkdir::Metadata) -> FileId {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

impl FolderScanner {
    pub fn new() -> Self {
        Self {
            timeout: default_scan_timeout(),
        }
    }

    #[cfg(test)]
    pub fn with_timeout(timeout: Duration) -> Self {
        Self { timeout }
    }

    /// 扫描文件夹，提取音频元数据
    /// existing_mtimes: DB 中已存储的 {path: (file_mtime, file_size)}，
    ///                  两者均未变的文件跳过元数据提取
    /// app_handle: 用于向前端 emit 扫描**进度**事件（scan_progress）
    ///
    /// 注意：本函数只负责扫描，**不写库**，因此不发 `scan_complete` —— 完成事件
    /// 由调用方在 upsert 落库后通过根模块的 `emit_scan_complete` 发出，否则前端会在
    /// 数据写入前就去拉取曲库。
    ///
    /// existing_mtimes 按值接收：内部要把它移进 spawn_blocking 的闭包，按值接收
    /// 让调用方直接移交所有权，省掉一次全量 HashMap 克隆（约 1MB / 10k 首）。
    pub async fn scan<E>(
        &self,
        folder_path: &str,
        existing_mtimes: HashMap<String, (i64, Option<i64>)>,
        app_handle: E,
    ) -> anyhow::Result<ScanResult>
    where
        E: ScanEmitter + Clone + 'static,
    {
        let folder_path = folder_path.to_string();
        let existing_mtimes = Arc::new(existing_mtimes);
        let app_handle_clone = app_handle.clone();
        let timeout = self.timeout;
        tokio::task::spawn_blocking(move || {
            Self::scan_blocking(&folder_path, &existing_mtimes, &app_handle_clone, timeout)
        })
        .await?
    }

    fn scan_blocking<E: ScanEmitter + ?Sized>(
        folder_path: &str,
        existing_mtimes: &HashMap<String, (i64, Option<i64>)>,
        app_handle: &E,
        timeout: Duration,
    ) -> anyhow::Result<ScanResult> {
        let scan_started = Instant::now();
        let scan_path = Path::new(folder_path);
        if !scan_path.exists() {
            anyhow::bail!("Directory does not exist: {}", folder_path);
        }
        if !scan_path.is_dir() {
            anyhow::bail!("Path is not a directory: {}", folder_path);
        }
        info!("Starting folder scan");

        if crate::scanner::is_cancelled() {
            anyhow::bail!("Scan cancelled");
        }

        // 阶段 1：WalkDir 遍历收集候选文件路径 + mtime + size（IO 密集，单线程足够）
        let mut supported_files: Vec<(PathBuf, i64, Option<i64>)> = Vec::with_capacity(500);
        let mut encrypted_files: Vec<(PathBuf, String, Option<i64>, i64)> = Vec::with_capacity(50);
        let mut seen_paths: Vec<String> = Vec::with_capacity(500);
        let mut visited: HashSet<FileId> = HashSet::new();
        let mut scanned = 0usize;
        let mut skipped = 0usize;

        // M5 优化：filter_entry 跳过隐藏目录(.git/.DS_Store)和 NAS 元数据目录(@eaDir)
        // 深度上限与路径校验白名单共用 MAX_SCAN_DEPTH，配合 visited 去重防止目录爆炸
        for entry in WalkDir::new(folder_path)
            .follow_links(true)
            .max_depth(MAX_SCAN_DEPTH)
            .max_open(WALK_MAX_OPEN)
            .into_iter()
            .filter_entry(|e| {
                // depth 0 是扫描根自身，必须无条件放行：
                // filter_entry 对根条目同样生效，若音乐文件夹名为 `.music` 之类的
                // 隐藏目录，会被整体 skip_current_dir 过滤掉，扫描静默返回 0 首且无提示。
                if e.depth() == 0 {
                    return true;
                }
                let name = e.file_name();
                !name.to_string_lossy().starts_with('.') && name != "@eaDir"
            })
            .filter_map(|e| match e {
                Ok(entry) => Some(entry),
                // 原先直接 `.ok()` 把遍历错误整个静默丢掉：权限不足、符号链接成环、
                // 遍历中途目录被删，都会让整棵子树凭空消失，用户只看到「深层目录扫不到」
                // 却无从排查。这里记一条 warning，路径与原因都能在日志里看到。
                Err(err) => {
                    warn!("WalkDir skipped entry: {}", err);
                    None
                }
            })
        {
            if scan_started.elapsed() > timeout {
                anyhow::bail!(
                    "Scan timed out after {}ms (slow I/O or offline volume)",
                    timeout.as_millis()
                );
            }
            if crate::scanner::is_cancelled() {
                anyhow::bail!("Scan cancelled");
            }

            let path = entry.path();

            // 是否为文件、mtime、size 直接复用 WalkDir 条目携带的元数据：
            // Windows 上 walkdir 从目录枚举句柄的 FileFullDirectoryInfo 直接填充，
            // 不再为每个文件单独 fs::metadata（实测杀软过滤环境下每次 open 约 9–10ms，
            // 141 首增量旧库仅 stat 就要 2s+；也避免与首屏封面预载争抢文件句柄）。
            // 非 Windows 平台 walkdir 仍按路径查询，语义与原 std::fs::metadata 一致。
            let metadata = match entry.metadata() {
                Ok(m) => m,
                Err(e) => {
                    // stat 失败（权限不足 / 竞态删除）→ 跳过。入库了也打不开该文件。
                    debug!("Failed to stat {:?}: {}", path, e);
                    continue;
                }
            };

            if !metadata.is_file() {
                continue;
            }

            // 记录本次实际见到的文件路径（含后续增量跳过/不支持格式），
            // 后面清理缺失记录时可跳过这些路径，免去全库二次 stat。
            if let Some(path_str) = path.to_str() {
                seen_paths.push(path_str.to_string());
            }

            scanned += 1;

            // 每 1000 个文件检查一次取消，避免换目录后旧扫描继续遍历大目录树
            if scanned.is_multiple_of(1000) && crate::scanner::is_cancelled() {
                anyhow::bail!("Scan cancelled");
            }

            // 阶段 1 进度反馈：每 WALK_EMIT_INTERVAL 个文件 emit 一次
            if scanned.is_multiple_of(WALK_EMIT_INTERVAL) {
                app_handle.emit_progress(serde_json::json!({
                    "phase": "walking",
                    "scanned": scanned,
                    "supported": supported_files.len(),
                    "skipped": skipped,
                }));
            }

            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                let ext_lower = ext.to_lowercase();

                let is_supported = is_library_audio_extension(&ext_lower);
                let is_encrypted = is_encrypted_extension(&ext_lower);

                if is_supported {
                    // 路径必须以合法 UTF-8 入库：DB 的 path 列是 TEXT、IPC 也是 UTF-8，
                    // 而 to_string_lossy 会把非法字节替换成 U+FFFD，得到的路径再也无法
                    // 打开该文件（歌曲会显示在列表里却永远播放失败）。
                    // macOS 的 APFS/HFS+ 强制 UTF-8，主要影响 exFAT/SMB 挂载点，
                    // 此时宁可跳过并记录日志，也不写入必然失效的记录。
                    let Some(path_str) = path.to_str().map(str::to_string) else {
                        warn!("Skipping file with non-UTF-8 path: {:?}", path.file_name());
                        continue;
                    };

                    // mtime + size 用于增量扫描判断（毫秒精度，避免同秒内修改被漏判）。
                    // 复用上面那次 stat 的结果，不再重复调用 metadata()。
                    let mtime = metadata
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as i64)
                        .unwrap_or(0);
                    let size = Some(metadata.len() as i64);

                    // 增量扫描（#230 策略）：仅 mtime + size 都未变才跳过，不做内容哈希/抽查。
                    // 同 mtime 同 size 的原地改写（恢复备份 / 同尺寸重打标签）不会触发重扫；
                    // 可用视图「刷新」强制重读元数据，或改变 mtime 后重新扫描。详见模块文档。
                    // 先去重/跳过判断再取 file_id：Windows 的 file_id 回退 canonicalize 会逐文件
                    // open，已确认未变的文件不需要为去重再付出一次句柄开销。
                    if should_skip_unchanged(existing_mtimes.get(&path_str), mtime, size) {
                        skipped += 1;
                        continue;
                    }
                    if !visited.insert(file_id(path, &metadata)) {
                        continue;
                    }

                    supported_files.push((path.to_path_buf(), mtime, size));
                } else if is_encrypted || Self::is_unsupported_format(&ext_lower) {
                    // 复用阶段 1 那次 stat：原实现在 process_unsupported_file 里
                    // 又 stat 一遍（加密/不支持文件每个都多一次系统调用）
                    let file_mtime = metadata
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as i64);
                    let file_size = metadata.len() as i64;

                    // 加密 / 不支持格式同样按 #230 策略以 mtime + size 增量跳过：此前每次扫描都会
                    // 重新生成并 upsert 全部占位条目（NCM 还会重新解析封面），既浪费时间，
                    // 又会让刷新反馈把未变化的加密文件误计为「更新」。
                    if let Some(path_str) = path.to_str() {
                        if should_skip_unchanged(
                            existing_mtimes.get(path_str),
                            file_mtime.unwrap_or(0),
                            Some(file_size),
                        ) {
                            skipped += 1;
                            continue;
                        }
                    }
                    if !visited.insert(file_id(path, &metadata)) {
                        continue;
                    }
                    encrypted_files.push((path.to_path_buf(), ext_lower, file_mtime, file_size));
                }
            }
        }

        info!(
            "WalkDir completed. Scanned: {}, Supported (changed): {}, Encrypted: {}, Skipped (unchanged): {}",
            scanned,
            supported_files.len(),
            encrypted_files.len(),
            skipped
        );

        // 阶段 1 完成：emit 汇总
        app_handle.emit_progress(serde_json::json!({
            "phase": "walking_done",
            "scanned": scanned,
            "supported": supported_files.len(),
            "encrypted": encrypted_files.len(),
            "skipped": skipped,
        }));

        if crate::scanner::is_cancelled() {
            anyhow::bail!("Scan cancelled");
        }

        // 阶段 2：rayon 并行提取元数据（CPU 密集，多核并行加速）
        // 用 AtomicUsize 计数，定期 emit 进度（AppHandle 是 Send + Sync，可安全传入 rayon 闭包）
        // 线程数限制在 min(核数, 6)：机械硬盘 / 网络盘上全核并发随机读标签与封面会拖慢
        // 播放线程和界面响应；6 路已足够压满普通 SSD 的元数据解析吞吐。
        let total = supported_files.len();
        let processed = AtomicUsize::new(0);
        let aborted_by_timeout = AtomicBool::new(false);
        let collect_results = || -> Vec<(Song, Option<String>)> {
            supported_files
                .par_iter()
                .filter_map(|(path, mtime, size)| {
                    if crate::scanner::is_cancelled() {
                        return None;
                    }
                    if scan_started.elapsed() > timeout {
                        aborted_by_timeout.store(true, Ordering::Relaxed);
                        return None;
                    }
                    let r = Self::process_normal_file(path, *mtime, *size);
                    let done = processed.fetch_add(1, Ordering::Relaxed) + 1;
                    if done.is_multiple_of(METADATA_EMIT_INTERVAL) || done == total {
                        app_handle.emit_progress(serde_json::json!({
                            "phase": "metadata",
                            "processed": done,
                            "total": total,
                        }));
                    }
                    Some(r)
                })
                .collect()
        };
        let scan_threads = std::thread::available_parallelism()
            .map(|n| n.get().min(6))
            .unwrap_or(4);
        let results = match rayon::ThreadPoolBuilder::new()
            .num_threads(scan_threads)
            .build()
        {
            Ok(pool) => pool.install(collect_results),
            Err(err) => {
                tracing::warn!(
                    "Failed to build bounded scan pool ({}), falling back to global rayon pool",
                    err
                );
                collect_results()
            }
        };

        if crate::scanner::is_cancelled() {
            anyhow::bail!("Scan cancelled");
        }
        if aborted_by_timeout.load(Ordering::Relaxed) || scan_started.elapsed() > timeout {
            anyhow::bail!(
                "Scan timed out after {}ms (slow I/O or offline volume)",
                timeout.as_millis()
            );
        }

        let mut normal_songs = Vec::with_capacity(results.len());
        let mut metadata_errors = Vec::with_capacity(20);

        for (song, warn_msg) in results {
            // 元数据提取失败不再丢弃整首，只把原因汇总起来供 UI 提示
            if let Some(msg) = warn_msg {
                metadata_errors.push(msg);
            }
            normal_songs.push(song);
        }

        // 阶段 3：处理加密/不支持文件（轻量级，串行即可）；
        // mtime/size 由阶段 1 的 stat 直接带下来，不再重复系统调用
        let encrypted_songs: Vec<Song> = encrypted_files
            .into_iter()
            .filter_map(|(path, ext, file_mtime, file_size)| {
                Self::process_unsupported_file(&path, &ext, file_mtime, Some(file_size))
            })
            .collect();

        info!(
            "Folder scan completed. Scanned: {}, Normal: {}, Encrypted: {}, MetadataErrors: {}, Skipped: {}",
            scanned,
            normal_songs.len(),
            encrypted_songs.len(),
            metadata_errors.len(),
            skipped
        );

        Ok(ScanResult {
            normal_songs,
            encrypted_songs,
            metadata_errors,
            skipped,
            seen_paths,
        })
    }

    /// 处理单个正常音频文件，返回 `(Song, 可选的元数据错误信息)`。
    ///
    /// **元数据提取失败时不再丢弃整首**：改用文件名兜底（标题 = 文件名、
    /// 歌手/专辑 = Unknown、时长尝试用 symphonia 估算），并把失败原因一并返回
    /// 供上层汇总提示。此前直接 `return Err` 会让「标签损坏但音频流可解」的文件
    /// **永远不入库** —— 用户在列表里根本看不到它，也就无从发现播放器其实能播它。
    pub(crate) fn process_normal_file(
        path: &Path,
        file_mtime: i64,
        file_size: Option<i64>,
    ) -> (Song, Option<String>) {
        let path_str = path.to_string_lossy().to_string();

        let (metadata, extract_error) = match MetadataExtractor::extract_blocking(&path_str) {
            Ok(m) => (Some(m), None),
            Err(e) => {
                let err_msg = format!(
                    "Failed to extract metadata from {:?}: {}",
                    path.file_name(),
                    e
                );
                warn!("{}", err_msg);
                (None, Some(err_msg))
            }
        };

        // 时长：优先用标签里的时长，缺失或为 0 时用 symphonia 估算
        let duration = match metadata.as_ref().map(|m| m.duration) {
            Some(d) if d > 0.0 => d,
            _ => Self::get_duration_from_symphonia(&path_str).unwrap_or(0.0),
        };

        let filename = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Unknown")
            .to_string();

        // 封面落盘：DB 只存 `file:{文件名}` 短 token，落盘失败则不写封面，
        // 由后续按需提取/刷新补齐。
        let cover = metadata
            .as_ref()
            .and_then(|m| m.cover.as_deref())
            .and_then(|cover_bytes| {
                match crate::cover_store::save_cover_for_song(&path_str, cover_bytes) {
                    Ok(token) => Some(token),
                    Err(e) => {
                        debug!("Failed to persist cover for {:?}: {}", path.file_name(), e);
                        None
                    }
                }
            });

        let song = Song {
            id: Uuid::new_v4().to_string(),
            title: metadata
                .as_ref()
                .and_then(|m| m.title.clone())
                .unwrap_or_else(|| filename.clone()),
            artist: metadata
                .as_ref()
                .and_then(|m| m.artist.clone())
                .unwrap_or_else(|| "Unknown Artist".to_string()),
            album: metadata
                .as_ref()
                .and_then(|m| m.album.clone())
                .unwrap_or_else(|| "Unknown Album".to_string()),
            album_artist: metadata
                .as_ref()
                .and_then(|m| m.album_artist.clone())
                .filter(|s| !s.trim().is_empty()),
            duration,
            path: path_str,
            cover,
            created_at: Utc::now(),
            file_mtime: Some(file_mtime),
            file_size,
            track_number: metadata
                .as_ref()
                .and_then(|m| m.track_number)
                .map(i64::from)
                .or_else(|| parse_track_number_from_filename(&filename)),
            // 元数据提取失败时（标签损坏、文件正在写入、瞬时 IO 错误）落库的
            // 是「文件名 / Unknown Artist」这类兜底占位值：必须标记为占位记录，
            // 否则一次瞬时失败会用占位值永久覆盖库里已有的正确标签
            // （与其他字段一样只应刷新封面与 mtime/size，解析恢复后自愈）。
            is_placeholder: metadata.is_none(),
        };

        (song, extract_error)
    }

    fn get_duration_from_symphonia(path: &str) -> Option<f64> {
        use std::fs::File;
        use std::path::PathBuf;
        use symphonia::core::codecs::CODEC_TYPE_NULL;
        use symphonia::core::formats::FormatOptions;
        use symphonia::core::io::MediaSourceStream;
        use symphonia::core::meta::MetadataOptions;
        use symphonia::core::probe::Hint;

        let path = PathBuf::from(path);
        let file = match File::open(&path) {
            Ok(f) => f,
            Err(e) => {
                debug!(
                    "Failed to open file for duration detection: {:?}: {}",
                    path, e
                );
                return None;
            }
        };
        let mss = MediaSourceStream::new(Box::new(file), Default::default());

        let mut hint = Hint::new();
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }

        let format_opts = FormatOptions::default();
        let metadata_opts = MetadataOptions::default();

        let probed = match symphonia::default::get_probe().format(
            &hint,
            mss,
            &format_opts,
            &metadata_opts,
        ) {
            Ok(p) => p,
            Err(e) => {
                debug!("Failed to probe audio format: {:?}: {}", path, e);
                return None;
            }
        };
        let format_reader = probed.format;

        let track = format_reader
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)?;

        let codec_params = &track.codec_params;

        codec_params.time_base.and_then(|tb| {
            codec_params.n_frames.map(|frames| {
                // tb.denom == 0 会导致除零产生 infinity
                if tb.denom == 0 {
                    return 0.0;
                }
                let secs = frames as f64 * tb.numer as f64 / tb.denom as f64;
                if secs.is_finite() && secs >= 0.0 {
                    secs
                } else {
                    0.0
                }
            })
        })
    }

    pub(crate) fn is_unsupported_format(ext: &str) -> bool {
        let ext_lower = ext.to_lowercase();
        let ext = ext_lower.as_str();
        is_unsupported_audio_extension(ext)
            || ENCRYPTED_AUDIO_EXTENSIONS.contains(&ext)
            || matches!(ext, "kgm" | "mgg" | "vpr" | "kwm")
    }

    pub(crate) fn process_unsupported_file(
        path: &Path,
        ext: &str,
        file_mtime: Option<i64>,
        file_size: Option<i64>,
    ) -> Option<Song> {
        // 非 UTF-8 路径无法在 DB(TEXT)/IPC(UTF-8) 中正确往返，跳过而非写入 U+FFFD 占位路径
        let path_str = path.to_str()?.to_string();

        let filename = path
            .file_stem()
            .and_then(|n| n.to_str())
            .unwrap_or("Unknown")
            .to_string();

        // NCM 头部自带完整元数据与封面：优先解析，避免曲库显示
        // 「文件名 [网易云加密格式] / 无法播放 / 不支持的格式」这类占位信息。
        if ext.eq_ignore_ascii_case("ncm") {
            match Self::process_ncm_file(path, &path_str, &filename, file_mtime, file_size) {
                Some(song) => return Some(song),
                None => debug!("Failed to parse NCM metadata: {:?}", path.file_name()),
            }
        }

        let format_note = match ext {
            "ncm" => "网易云加密格式",
            "qmc" | "qmc0" | "qmc3" => "QQ音乐加密格式",
            "ape" => "APE格式",
            "tak" => "TAK格式",
            "mpc" => "MPC格式",
            "wv" | "wvc" => "WavPack格式",
            "wma" => "WMA格式",
            "tta" => "TTA格式",
            "mka" => "MKA格式",
            "ac3" => "AC3格式",
            "eac3" => "EAC3格式",
            "dts" => "DTS格式",
            "dtshd" => "DTS-HD格式",
            "kgm" => "酷狗加密格式",
            "mflac" => "QQ音乐无损加密",
            "mgg" => "QQ音乐加密",
            "vpr" => "酷狗加密",
            "kwm" => "酷我加密",
            _ => "不支持",
        };

        let song = Song {
            id: Uuid::new_v4().to_string(),
            title: format!("{} [{}]", filename, format_note),
            artist: UNSUPPORTED_PLACEHOLDER_ARTIST.to_string(),
            album: UNSUPPORTED_PLACEHOLDER_ALBUM.to_string(),
            album_artist: None,
            duration: 0.0,
            path: path_str,
            cover: None,
            created_at: Utc::now(),
            file_mtime,
            file_size,
            track_number: None,
            // 占位元数据：NCM 解析失败时不得覆盖库里已有的正确值
            is_placeholder: true,
        };

        Some(song)
    }

    /// 解析 NCM 头部元数据与封面；失败时返回 None，由调用方回退到文件名占位信息。
    fn process_ncm_file(
        path: &Path,
        path_str: &str,
        filename: &str,
        file_mtime: Option<i64>,
        file_size: Option<i64>,
    ) -> Option<Song> {
        let (_, headers) = ncm2mp3_core::NcmDecoder::open(path).ok()?;
        let metadata = headers.metadata;

        let title = metadata.title.trim();
        let title = if title.is_empty() {
            filename.to_string()
        } else {
            title.to_string()
        };
        let artist = if metadata.artists.is_empty() {
            "Unknown Artist".to_string()
        } else {
            metadata.artists.join(" / ")
        };
        let album = {
            let album = metadata.album.trim();
            if album.is_empty() {
                "Unknown Album".to_string()
            } else {
                album.to_string()
            }
        };
        let duration = metadata
            .duration
            .map(|millis| millis as f64 / 1000.0)
            .unwrap_or(0.0);

        let cover = headers.cover.as_ref().and_then(|cover| {
            if cover.data.is_empty() {
                return None;
            }
            if cover.data.len() > MAX_NCM_COVER_BYTES {
                debug!(
                    "Skipping NCM cover for {:?}: {} bytes exceeds limit",
                    path.file_name(),
                    cover.data.len()
                );
                return None;
            }
            match crate::cover_store::save_cover_for_song(path_str, &cover.data) {
                Ok(token) => Some(token),
                Err(e) => {
                    debug!(
                        "Failed to persist NCM cover for {:?}: {}",
                        path.file_name(),
                        e
                    );
                    None
                }
            }
        });

        Some(Song {
            id: Uuid::new_v4().to_string(),
            title,
            artist,
            album,
            album_artist: None,
            duration,
            path: path_str.to_string(),
            cover,
            created_at: Utc::now(),
            file_mtime,
            file_size,
            track_number: None,
            is_placeholder: false,
        })
    }
}

/// 从文件名前缀解析曲目号（标签缺失时的兜底）：`01 - 晴天`、`1. 晴天`、`Track 03` 等。
fn parse_track_number_from_filename(filename: &str) -> Option<i64> {
    let trimmed = filename.trim_start();
    let digits_end = trimmed
        .char_indices()
        .find(|(_, c)| !c.is_ascii_digit())
        .map(|(idx, _)| idx)
        .unwrap_or(trimmed.len());
    if digits_end == 0 || digits_end > 4 {
        return None;
    }
    let rest = trimmed[digits_end..].trim_start();
    let separator_ok = rest.is_empty()
        || rest.starts_with('-')
        || rest.starts_with('.')
        || rest.starts_with('_')
        || rest.starts_with(' ')
        || rest.starts_with('、');
    if !separator_ok {
        return None;
    }
    trimmed[..digits_end]
        .parse::<i64>()
        .ok()
        .filter(|n| (1..=999).contains(n))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn process_normal_file_marks_extraction_failure_as_placeholder() {
        // 回归：普通音频文件元数据提取失败时误标 is_placeholder=false，
        // 会让「文件名 / Unknown Artist / 时长 0」覆盖库里已有的正确标签。
        let tmp = tempfile::TempDir::new().unwrap();
        let path = tmp.path().join("broken.mp3");
        std::fs::write(&path, b"not really an audio file").unwrap();

        let (song, extract_error) = FolderScanner::process_normal_file(&path, 123, Some(23));
        assert!(extract_error.is_some(), "非法音频应报告提取失败");
        assert!(
            song.is_placeholder,
            "提取失败必须是占位记录，才不会被非占位 upsert 覆盖正确元数据"
        );
        assert_eq!(song.title, "broken", "占位记录用文件名兜底");
    }

    /// 真实 APE 夹具扫描：Pro 版按正常歌曲入库并解析标签/封面，标准版保持
    /// 「APE格式」占位记录（不改变标准版行为）。
    #[tokio::test]
    async fn ape_fixtures_scan_as_normal_songs_only_in_pro_build() {
        let tmp = tempfile::TempDir::new().unwrap();
        let fixture_dir =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        std::fs::copy(
            fixture_dir.join("ape_16_stereo_tagged.ape"),
            tmp.path().join("tagged.ape"),
        )
        .unwrap();
        std::fs::copy(
            fixture_dir.join("ape_16_stereo_c2000.ape"),
            tmp.path().join("plain.ape"),
        )
        .unwrap();

        let result = FolderScanner::with_timeout(Duration::from_secs(30))
            .scan(tmp.path().to_str().unwrap(), HashMap::new(), TestEmitter)
            .await
            .unwrap();

        if cfg!(feature = "pro-formats") {
            assert!(result.encrypted_songs.is_empty());
            assert!(
                result.metadata_errors.is_empty(),
                "unexpected metadata errors: {:?}",
                result.metadata_errors
            );
            assert_eq!(result.normal_songs.len(), 2);
            let tagged = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("tagged.ape"))
                .expect("tagged.ape song");
            assert_eq!(tagged.title, "APE Tagged Fixture");
            assert_eq!(tagged.artist, "JlocalMusic Test");
            assert_eq!(tagged.album, "Format Base 1D");
            assert_eq!(tagged.album_artist.as_deref(), Some("JlocalMusic"));
            assert_eq!(tagged.track_number, Some(7));
            assert!((tagged.duration - 1.0).abs() < 0.01);
            assert!(tagged.cover.is_some(), "tagged APE cover should persist");
            assert!(!tagged.is_placeholder);

            let plain = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("plain.ape"))
                .expect("plain.ape song");
            assert_eq!(plain.title, "plain");
            assert_eq!(plain.artist, "Unknown Artist");
            assert_eq!(plain.album, "Unknown Album");
            assert!(plain.cover.is_none());
            assert!((plain.duration - 1.0).abs() < 0.01);
            assert!(!plain.is_placeholder);
        } else {
            assert!(result.normal_songs.is_empty());
            assert!(result.metadata_errors.is_empty());
            assert_eq!(result.encrypted_songs.len(), 2);
            for song in &result.encrypted_songs {
                assert!(song.is_placeholder);
                assert!(song.title.contains("[APE格式]"), "title: {}", song.title);
                assert_eq!(song.artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
                assert_eq!(song.album, UNSUPPORTED_PLACEHOLDER_ALBUM);
                assert!(song.cover.is_none());
            }
        }
    }

    /// 真实 TAK 夹具扫描：Pro 版按正常歌曲入库并解析标签/封面，标准版保持
    /// 「TAK格式」占位记录（不改变标准版行为）。
    #[tokio::test]
    async fn tak_fixtures_scan_as_normal_songs_only_in_pro_build() {
        let tmp = tempfile::TempDir::new().unwrap();
        let fixture_dir =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        std::fs::copy(
            fixture_dir.join("tak_16_stereo_tagged.tak"),
            tmp.path().join("tagged.tak"),
        )
        .unwrap();
        std::fs::copy(
            fixture_dir.join("tak_16_stereo_p2.tak"),
            tmp.path().join("plain.tak"),
        )
        .unwrap();

        let result = FolderScanner::with_timeout(Duration::from_secs(30))
            .scan(tmp.path().to_str().unwrap(), HashMap::new(), TestEmitter)
            .await
            .unwrap();

        if cfg!(feature = "pro-formats") {
            assert!(result.encrypted_songs.is_empty());
            assert!(
                result.metadata_errors.is_empty(),
                "unexpected metadata errors: {:?}",
                result.metadata_errors
            );
            assert_eq!(result.normal_songs.len(), 2);
            let tagged = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("tagged.tak"))
                .expect("tagged.tak song");
            assert_eq!(tagged.title, "TAK Tagged Fixture");
            assert_eq!(tagged.artist, "JlocalMusic Test");
            assert_eq!(tagged.album, "Format Base 1D");
            assert_eq!(tagged.album_artist.as_deref(), Some("JlocalMusic"));
            assert_eq!(tagged.track_number, Some(8));
            assert!((tagged.duration - 1.0).abs() < 0.01);
            assert!(tagged.cover.is_some(), "tagged TAK cover should persist");
            assert!(!tagged.is_placeholder);

            let plain = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("plain.tak"))
                .expect("plain.tak song");
            assert_eq!(plain.title, "plain");
            assert_eq!(plain.artist, "Unknown Artist");
            assert_eq!(plain.album, "Unknown Album");
            assert!(plain.cover.is_none());
            assert!((plain.duration - 1.0).abs() < 0.01);
            assert!(!plain.is_placeholder);
        } else {
            assert!(result.normal_songs.is_empty());
            assert!(result.metadata_errors.is_empty());
            assert_eq!(result.encrypted_songs.len(), 2);
            for song in &result.encrypted_songs {
                assert!(song.is_placeholder);
                assert!(song.title.contains("[TAK格式]"), "title: {}", song.title);
                assert_eq!(song.artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
                assert_eq!(song.album, UNSUPPORTED_PLACEHOLDER_ALBUM);
                assert!(song.cover.is_none());
            }
        }
    }

    /// 真实 MPC 夹具扫描：SV7/SV8 在 Pro 版按 1.000s 正常歌曲入库，标准版保持
    /// 「MPC格式」占位；`.mp+`/`.mpp` 旧扩展名不放开。
    #[tokio::test]
    async fn mpc_fixtures_scan_as_normal_songs_only_in_pro_build() {
        let tmp = tempfile::TempDir::new().unwrap();
        let fixture_dir =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        for name in [
            "mpc_sv7_stereo.mpc",
            "mpc_sv7_tagged.mpc",
            "mpc_sv8_stereo.mpc",
            "mpc_sv8_tagged.mpc",
        ] {
            std::fs::copy(fixture_dir.join(name), tmp.path().join(name)).unwrap();
        }
        std::fs::copy(
            fixture_dir.join("mpc_sv7_stereo.mpc"),
            tmp.path().join("legacy.mp+"),
        )
        .unwrap();
        std::fs::copy(
            fixture_dir.join("mpc_sv8_stereo.mpc"),
            tmp.path().join("legacy.mpp"),
        )
        .unwrap();

        let result = FolderScanner::with_timeout(Duration::from_secs(30))
            .scan(tmp.path().to_str().unwrap(), HashMap::new(), TestEmitter)
            .await
            .unwrap();

        if cfg!(feature = "pro-formats") {
            assert!(result.encrypted_songs.is_empty());
            assert!(
                result.metadata_errors.is_empty(),
                "unexpected metadata errors: {:?}",
                result.metadata_errors
            );
            assert_eq!(result.normal_songs.len(), 4);
            assert!(
                result
                    .normal_songs
                    .iter()
                    .all(|song| song.path.ends_with(".mpc")),
                "legacy .mp+ / .mpp must not enter the library"
            );
            for song in &result.normal_songs {
                assert!((song.duration - 1.0).abs() < 0.001, "{}", song.path);
                assert!(!song.is_placeholder);
            }
            let tagged = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("mpc_sv7_tagged.mpc"))
                .expect("tagged SV7 song");
            assert_eq!(tagged.title, "MPC Tagged Fixture");
            assert_eq!(tagged.artist, "JlocalMusic Test");
            assert_eq!(tagged.album, "Format Base 1D");
            assert_eq!(tagged.album_artist.as_deref(), Some("JlocalMusic"));
            assert_eq!(tagged.track_number, Some(6));
            assert!(tagged.cover.is_some(), "tagged MPC cover should persist");
            let plain = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("mpc_sv8_stereo.mpc"))
                .expect("plain SV8 song");
            assert_eq!(plain.title, "mpc_sv8_stereo");
            assert_eq!(plain.artist, "Unknown Artist");
            assert_eq!(plain.album, "Unknown Album");
            assert!(plain.cover.is_none());
        } else {
            assert!(result.normal_songs.is_empty());
            assert!(result.metadata_errors.is_empty());
            assert_eq!(result.encrypted_songs.len(), 4);
            assert!(
                result
                    .encrypted_songs
                    .iter()
                    .all(|song| song.path.ends_with(".mpc")),
                "legacy .mp+ / .mpp must remain ignored"
            );
            for song in &result.encrypted_songs {
                assert!(song.is_placeholder);
                assert!(song.title.contains("[MPC格式]"), "title: {}", song.title);
                assert_eq!(song.artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
                assert_eq!(song.album, UNSUPPORTED_PLACEHOLDER_ALBUM);
                assert!(song.cover.is_none());
            }
        }
    }

    /// 真实 MKA 夹具扫描：统一「不支持」清单中的 `.mka` 在标准版/开关关闭时按
    /// 「MKA格式」占位进入隐藏列表（`.mkv` 仍静默忽略）；Pro 开启开关后正常入库，
    /// 截断样本产生元数据错误而非占位或静音补齐。
    #[tokio::test]
    async fn mka_fixtures_scan_as_placeholder_by_default_and_normal_when_enabled() {
        let tmp = tempfile::TempDir::new().unwrap();
        let fixture_dir =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        for name in [
            "mka_cover.mka",
            "mka_stereo_flac.mka",
            "mka_stereo_aac.mka",
            "mka_multitrack_default.mka",
            "negative_truncated.mka",
        ] {
            std::fs::copy(fixture_dir.join(name), tmp.path().join(name)).unwrap();
        }
        std::fs::write(tmp.path().join("ignored.mkv"), b"not an mka fixture").unwrap();

        {
            let _guard = crate::format_switches::test_support::lock_default();
            let result = FolderScanner::with_timeout(Duration::from_secs(30))
                .scan(tmp.path().to_str().unwrap(), HashMap::new(), TestEmitter)
                .await
                .unwrap();
            assert!(result.normal_songs.is_empty());
            assert!(result.metadata_errors.is_empty());
            assert_eq!(
                result.encrypted_songs.len(),
                5,
                "all .mka fixtures should be placeholders while disabled"
            );
            assert!(
                result
                    .encrypted_songs
                    .iter()
                    .all(|song| song.path.ends_with(".mka")),
                ".mkv must remain silently ignored"
            );
            for song in &result.encrypted_songs {
                assert!(song.is_placeholder);
                assert!(song.title.contains("[MKA格式]"), "title: {}", song.title);
                assert_eq!(song.artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
                assert_eq!(song.album, UNSUPPORTED_PLACEHOLDER_ALBUM);
                assert!(song.cover.is_none());
            }
        }

        #[cfg(feature = "pro-formats")]
        {
            let _guard = crate::format_switches::test_support::lock_with(|switches| {
                switches.mka = true;
            });
            let result = FolderScanner::with_timeout(Duration::from_secs(30))
                .scan(tmp.path().to_str().unwrap(), HashMap::new(), TestEmitter)
                .await
                .unwrap();
            assert!(result.encrypted_songs.is_empty());
            assert_eq!(
                result.metadata_errors.len(),
                1,
                "truncated MKA should be reported as a metadata error: {:?}",
                result.metadata_errors
            );
            assert!(
                result
                    .metadata_errors
                    .iter()
                    .any(|message| message.contains("negative_truncated.mka")),
                "unexpected metadata error: {:?}",
                result.metadata_errors
            );
            assert_eq!(
                result.normal_songs.len(),
                5,
                "4 readable MKA + 1 truncated MKA falling back to filename metadata"
            );
            assert!(result
                .normal_songs
                .iter()
                .filter(|song| !song.path.ends_with("negative_truncated.mka"))
                .all(|song| song.path.ends_with(".mka") && !song.is_placeholder));
            let truncated_song = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("negative_truncated.mka"))
                .expect("truncated MKA fallback song");
            assert!(truncated_song.is_placeholder);
            assert_eq!(truncated_song.title, "negative_truncated");
            assert_eq!(truncated_song.artist, "Unknown Artist");
            assert_eq!(truncated_song.album, "Unknown Album");
            assert_eq!(truncated_song.duration, 0.0);

            let cover = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("mka_cover.mka"))
                .expect("mka_cover song");
            assert_eq!(cover.title, "MKA Cover Fixture");
            assert_eq!(cover.artist, "JlocalMusic Test");
            assert_eq!(cover.album, "Format Base 1D");
            assert_eq!(cover.track_number, Some(5));
            assert!((cover.duration - 1.0).abs() < 0.02);
            assert!(cover.cover.is_some());

            let multitrack = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("mka_multitrack_default.mka"))
                .expect("mka multitrack song");
            assert_eq!(multitrack.title, "MKA Multitrack Default Fixture");
            assert!((multitrack.duration - 1.0).abs() < 0.02);

            let aac = result
                .normal_songs
                .iter()
                .find(|song| song.path.ends_with("mka_stereo_aac.mka"))
                .expect("mka AAC song");
            assert_eq!(aac.title, "MKA Lossy Fixture");
            assert_eq!(aac.artist, "JlocalMusic Test");
            assert_eq!(aac.album, "Format Base 1D");
            assert_eq!(aac.track_number, Some(9));
            assert!((1.0..1.05).contains(&aac.duration));
            assert!(aac.cover.is_none());
        }
    }

    /// 裸流夹具扫描：标准版/开关关闭时按各扩展名占位进入隐藏列表；Pro 开启对应
    /// 开关后以文件名/Unknown 元数据正常入库并带估算/头部对齐时长。
    #[tokio::test]
    async fn raw_stream_fixtures_scan_as_placeholders_by_default_and_normal_when_enabled() {
        let tmp = tempfile::TempDir::new().unwrap();
        let fixture_dir =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        let fixtures = [
            ("ac3_stereo_192k.ac3", "[AC3格式]", 1.010_f64),
            ("eac3_stereo_192k.eac3", "[EAC3格式]", 1.012322_f64),
            ("dts_stereo_768k.dts", "[DTS格式]", 1.011378_f64),
            ("dtshd_wrapped_stereo.dtshd", "[DTS-HD格式]", 1.0_f64),
        ];
        for (name, _, _) in fixtures {
            std::fs::copy(fixture_dir.join(name), tmp.path().join(name)).unwrap();
        }
        std::fs::write(tmp.path().join("ignored.thd"), b"deferred raw format").unwrap();

        {
            let _guard = crate::format_switches::test_support::lock_default();
            let result = FolderScanner::with_timeout(Duration::from_secs(30))
                .scan(tmp.path().to_str().unwrap(), HashMap::new(), TestEmitter)
                .await
                .unwrap();
            assert!(result.normal_songs.is_empty());
            assert!(result.metadata_errors.is_empty());
            assert_eq!(
                result.encrypted_songs.len(),
                4,
                "all raw stream fixtures should be placeholders while disabled"
            );
            for (name, label, _) in fixtures {
                let song = result
                    .encrypted_songs
                    .iter()
                    .find(|song| song.path.ends_with(name))
                    .unwrap_or_else(|| panic!("missing placeholder {name}"));
                assert!(song.is_placeholder);
                assert!(
                    song.title.contains(label),
                    "{name} title should contain {label}, got {}",
                    song.title
                );
                assert_eq!(song.artist, UNSUPPORTED_PLACEHOLDER_ARTIST);
                assert_eq!(song.album, UNSUPPORTED_PLACEHOLDER_ALBUM);
                assert!(song.cover.is_none());
            }
            assert!(
                result
                    .encrypted_songs
                    .iter()
                    .all(|song| !song.path.ends_with("ignored.thd")),
                ".thd stays deferred and is not scanned as placeholder"
            );
        }

        #[cfg(feature = "pro-formats")]
        {
            let _guard = crate::format_switches::test_support::lock_with(|switches| {
                switches.ac3 = true;
                switches.eac3 = true;
                switches.dts = true;
                switches.dtshd = true;
            });
            let result = FolderScanner::with_timeout(Duration::from_secs(30))
                .scan(tmp.path().to_str().unwrap(), HashMap::new(), TestEmitter)
                .await
                .unwrap();
            assert!(result.encrypted_songs.is_empty());
            assert!(
                result.metadata_errors.is_empty(),
                "unexpected metadata errors: {:?}",
                result.metadata_errors
            );
            assert_eq!(result.normal_songs.len(), 4);
            for (name, _, expected_duration) in fixtures {
                let song = result
                    .normal_songs
                    .iter()
                    .find(|song| song.path.ends_with(name))
                    .unwrap_or_else(|| panic!("missing normal song {name}"));
                assert!(!song.is_placeholder, "{name}");
                let stem = std::path::Path::new(name)
                    .file_stem()
                    .and_then(|stem| stem.to_str())
                    .unwrap();
                assert_eq!(song.title, stem, "{name}");
                assert_eq!(song.artist, "Unknown Artist", "{name}");
                assert_eq!(song.album, "Unknown Album", "{name}");
                assert!(song.cover.is_none(), "{name}");
                assert!(
                    (song.duration - expected_duration).abs() < 0.001,
                    "{name} duration {} vs {expected_duration}",
                    song.duration
                );
            }
        }
    }

    /// 真实 NCM fixture 由环境变量提供；无 fixture 时跳过（CI 不依赖本地文件）。
    #[test]
    fn ncm_metadata_parsed_when_fixture_provided() {
        let Some(fixture) = std::env::var_os("JLOCAL_NCM_TEST_FILE") else {
            return;
        };
        let path = PathBuf::from(fixture);
        let metadata = std::fs::metadata(&path).expect("fixture metadata");
        let mtime = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as i64);

        let song = FolderScanner::process_unsupported_file(
            &path,
            "ncm",
            mtime,
            Some(metadata.len() as i64),
        )
        .expect("NCM should be parsed");

        assert!(
            !song.title.contains("网易云加密格式"),
            "title: {}",
            song.title
        );
        assert_ne!(song.artist, "无法播放");
        assert!(!song.album.is_empty());
        assert!(song.duration > 0.0, "duration: {}", song.duration);
        println!(
            "NCM metadata: title={:?}, artist={:?}, album={:?}, duration={}, cover={}",
            song.title,
            song.artist,
            song.album,
            song.duration,
            song.cover.is_some()
        );
    }
    #[derive(Clone)]
    struct TestEmitter;
    impl crate::scanner::ScanEmitter for TestEmitter {
        fn emit_progress(&self, _payload: serde_json::Value) {}
        fn emit_scan_complete(&self, _summary: crate::scanner::ScanSummary) {}
        fn emit_scan_error(&self, _message: String) {}
    }

    #[tokio::test]
    async fn scan_with_expired_timeout_fails_fast_without_panicking() {
        let tmp = tempfile::TempDir::new().unwrap();
        std::fs::write(tmp.path().join("a.mp3"), b"not audio").unwrap();
        let err = match FolderScanner::with_timeout(Duration::ZERO)
            .scan(tmp.path().to_str().unwrap(), HashMap::new(), TestEmitter)
            .await
        {
            Ok(_) => panic!("expected scan timeout error"),
            Err(e) => e,
        };
        assert!(err.to_string().contains("timed out"), "err={err}");
    }

    #[tokio::test]
    async fn scan_result_records_seen_paths_including_incremental_skips() {
        let tmp = tempfile::TempDir::new().unwrap();
        let file = tmp.path().join("a.mp3");
        std::fs::write(&file, b"not audio").unwrap();
        let path_str = file.to_string_lossy().to_string();
        let meta = std::fs::metadata(&file).unwrap();
        let mtime = meta
            .modified()
            .unwrap()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64;
        let mut existing = HashMap::new();
        existing.insert(path_str.clone(), (mtime, Some(meta.len() as i64)));
        let result = FolderScanner::with_timeout(Duration::from_secs(10))
            .scan(tmp.path().to_str().unwrap(), existing, TestEmitter)
            .await
            .unwrap();
        assert_eq!(result.skipped, 1, "mtime/size 相同应走增量跳过");
        assert_eq!(result.seen_paths, vec![path_str]);
    }

    fn mtime_ms(metadata: &std::fs::Metadata) -> i64 {
        metadata
            .modified()
            .unwrap()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64
    }

    fn existing_entry(file: &Path) -> (String, (i64, Option<i64>)) {
        let meta = std::fs::metadata(file).unwrap();
        (
            file.to_str().unwrap().to_string(),
            (mtime_ms(&meta), Some(meta.len() as i64)),
        )
    }

    fn restore_mtime(file: &Path, modified: std::time::SystemTime) {
        std::fs::OpenOptions::new()
            .write(true)
            .open(file)
            .unwrap()
            .set_times(std::fs::FileTimes::new().set_modified(modified))
            .unwrap();
    }

    #[test]
    fn incremental_skip_policy_only_judges_mtime_and_size() {
        let existing = (1_000_i64, Some(4_i64));
        assert!(should_skip_unchanged(Some(&existing), 1_000, Some(4)));
        assert!(!should_skip_unchanged(Some(&existing), 1_001, Some(4)));
        assert!(!should_skip_unchanged(Some(&existing), 1_000, Some(5)));
        assert!(!should_skip_unchanged(Some(&(1_000, None)), 1_000, Some(4)));
        assert!(!should_skip_unchanged(Some(&existing), 1_000, None));
        assert!(!should_skip_unchanged(None, 1_000, Some(4)));
    }

    #[tokio::test]
    async fn incremental_scan_skips_same_mtime_size_rewrite_by_policy() {
        // #230 策略结论：不做内容哈希/抽查，同 mtime 同 size 的原地改写会被跳过。
        let tmp = tempfile::TempDir::new().unwrap();
        let file = tmp.path().join("rewritten.mp3");
        std::fs::write(&file, b"AAAA").unwrap();
        let (path_str, entry) = existing_entry(&file);
        let original_modified = std::fs::metadata(&file).unwrap().modified().unwrap();

        // 改内容但保持 4 字节，并把 mtime 恢复为原值（等价于恢复备份/同尺寸重打标签）。
        std::fs::write(&file, b"BBBB").unwrap();
        restore_mtime(&file, original_modified);
        let after = std::fs::metadata(&file).unwrap();
        assert_eq!(
            (mtime_ms(&after), Some(after.len() as i64)),
            entry,
            "构造前提：mtime 与 size 都必须未变"
        );

        let mut existing = HashMap::new();
        existing.insert(path_str.clone(), entry);
        let result = FolderScanner::with_timeout(Duration::from_secs(10))
            .scan(tmp.path().to_str().unwrap(), existing, TestEmitter)
            .await
            .unwrap();
        assert_eq!(result.skipped, 1, "同 mtime 同 size 应按策略跳过");
        assert!(result.normal_songs.is_empty());
        assert_eq!(result.seen_paths, vec![path_str]);
    }

    #[tokio::test]
    async fn incremental_scan_detects_size_change_with_preserved_mtime() {
        let tmp = tempfile::TempDir::new().unwrap();
        let file = tmp.path().join("resized.mp3");
        std::fs::write(&file, b"AAAA").unwrap();
        let (path_str, entry) = existing_entry(&file);
        let original_modified = std::fs::metadata(&file).unwrap().modified().unwrap();

        std::fs::write(&file, b"BBBBBB").unwrap();
        restore_mtime(&file, original_modified);

        let mut existing = HashMap::new();
        existing.insert(path_str.clone(), entry);
        let result = FolderScanner::with_timeout(Duration::from_secs(10))
            .scan(tmp.path().to_str().unwrap(), existing, TestEmitter)
            .await
            .unwrap();
        assert_eq!(result.skipped, 0, "size 变化必须绕过增量跳过");
        assert_eq!(result.normal_songs.len(), 1);
        assert_eq!(result.normal_songs[0].path, path_str);
    }

    #[tokio::test]
    async fn incremental_scan_detects_mtime_change_with_same_size() {
        let tmp = tempfile::TempDir::new().unwrap();
        let file = tmp.path().join("touched.mp3");
        std::fs::write(&file, b"AAAA").unwrap();
        let (path_str, entry) = existing_entry(&file);
        let original_modified = std::fs::metadata(&file).unwrap().modified().unwrap();

        std::fs::write(&file, b"BBBB").unwrap();
        restore_mtime(&file, original_modified + Duration::from_secs(2));

        let mut existing = HashMap::new();
        existing.insert(path_str.clone(), entry);
        let result = FolderScanner::with_timeout(Duration::from_secs(10))
            .scan(tmp.path().to_str().unwrap(), existing, TestEmitter)
            .await
            .unwrap();
        assert_eq!(result.skipped, 0, "mtime 变化必须绕过增量跳过");
        assert_eq!(result.normal_songs.len(), 1);
        assert_eq!(result.normal_songs[0].path, path_str);
    }

    #[tokio::test]
    async fn forced_refresh_metadata_bypasses_incremental_skip() {
        // 兜底验证：同 mtime 同 size 改写后，强制刷新元数据不做增量跳过。
        use crate::database::{Database, Song};
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path().join("music");
        std::fs::create_dir_all(&root).unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.set_setting("music_folder", root.to_str().unwrap())
            .await
            .unwrap();

        let file = root.join("same-size.mp3");
        std::fs::write(&file, b"AAAA").unwrap();
        let (path_str, entry) = existing_entry(&file);
        let original_modified = std::fs::metadata(&file).unwrap().modified().unwrap();
        let stale = Song {
            id: "old".into(),
            title: "Old".into(),
            artist: "Artist".into(),
            album: "Album".into(),
            album_artist: None,
            duration: 1.0,
            path: path_str.clone(),
            cover: None,
            created_at: Utc::now(),
            file_mtime: Some(1),
            file_size: Some(4),
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[stale]).await.unwrap();

        std::fs::write(&file, b"BBBB").unwrap();
        restore_mtime(&file, original_modified);
        let after = std::fs::metadata(&file).unwrap();
        assert_eq!(
            (mtime_ms(&after), Some(after.len() as i64)),
            entry,
            "构造前提：mtime 与 size 都必须未变"
        );

        let summary = crate::scanner::refresh_song_metadata(&db, std::slice::from_ref(&path_str))
            .await
            .unwrap();
        assert_eq!(summary.requested, 1);
        assert_eq!(summary.refreshed, 1, "强制刷新不应被 mtime+size 跳过");
        let stored = db.get_all_song_mtimes().await.unwrap();
        let (stored_mtime, stored_size) = stored.get(&path_str).copied().unwrap();
        assert_eq!(stored_mtime, mtime_ms(&after));
        assert_eq!(stored_size, Some(4));
    }
}
