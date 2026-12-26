//! 播放解密缓存（NCM 内置解密 / `um` 回退）与音频缓存有效性校验。

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use md5::compute as md5_compute;
use serde::{Deserialize, Serialize};
use tracing::{info, warn};
use walkdir::WalkDir;

use crate::constants::{is_encrypted_extension, NORMAL_AUDIO_EXTENSIONS};
use crate::database::Database;

use super::process::{command_error, run_command, truncate_error};
use super::tool::resolve_tool_from_db;
use super::ConvertKind;

/// 播放时解密缓存目录名（位于应用本地数据目录，不进入音乐库扫描范围）。
const PLAYBACK_CACHE_DIR: &str = "playback_cache";
/// 播放缓存的最大保留时间，过期文件在首次解密时顺带清理。
const PLAYBACK_CACHE_MAX_AGE: Duration = Duration::from_secs(30 * 24 * 60 * 60);
/// 播放解密串行化，避免同一首/多首同时解密互相干扰。
static PLAYBACK_DECRYPT_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static PLAYBACK_CACHE_CLEANED: AtomicBool = AtomicBool::new(false);
/// 当前活跃的预取请求（最多一个）；前台解密/新预取会取消它，避免慢预取阻塞前台（S6-20）。
static ACTIVE_PREFETCH: std::sync::Mutex<Option<PlaybackCancelToken>> = std::sync::Mutex::new(None);

/// 面向界面的通用错误：不暴露解密/加密格式细节。
const UNSUPPORTED_PLAYBACK_ERROR: &str = "无法播放该文件（格式不受支持）";
/// 预取被前台播放/新预取取代时的内部取消标记（不进入界面错误）。
const PLAYBACK_PREFETCH_CANCELLED: &str = "playback prefetch cancelled";

struct PlaybackCancelState {
    cancelled: AtomicBool,
    notify: tokio::sync::Notify,
}

#[derive(Clone)]
struct PlaybackCancelToken {
    state: Arc<PlaybackCancelState>,
}

impl PlaybackCancelToken {
    fn new() -> Self {
        Self {
            state: Arc::new(PlaybackCancelState {
                cancelled: AtomicBool::new(false),
                notify: tokio::sync::Notify::new(),
            }),
        }
    }

    fn cancel(&self) {
        if !self.state.cancelled.swap(true, Ordering::AcqRel) {
            // notify_one 会保留许可：取消发生在 cancelled() 注册等待之前也不会丢唤醒
            self.state.notify.notify_one();
        }
    }

    fn is_cancelled(&self) -> bool {
        self.state.cancelled.load(Ordering::Acquire)
    }

    async fn cancelled(&self) {
        if self.is_cancelled() {
            return;
        }
        self.state.notify.notified().await;
    }
}

/// 一次 gapless 预取请求的取消句柄（S6-20）。
#[derive(Clone)]
pub struct PlaybackPrefetch {
    token: PlaybackCancelToken,
}

impl PlaybackPrefetch {
    pub fn is_cancelled(&self) -> bool {
        self.token.is_cancelled()
    }
}

/// 开始一次预取请求：取消上一个仍在等待/解密的预取，使新请求拥有最新令牌。
pub fn begin_playback_prefetch() -> PlaybackPrefetch {
    let prefetch = PlaybackPrefetch {
        token: PlaybackCancelToken::new(),
    };
    if let Ok(mut active) = ACTIVE_PREFETCH.lock() {
        if let Some(previous) = active.replace(prefetch.token.clone()) {
            previous.cancel();
        }
    }
    prefetch
}

/// 取消当前活跃预取（前台播放/无下一首取消预取时调用）。
pub fn cancel_active_playback_prefetch() {
    if let Ok(mut active) = ACTIVE_PREFETCH.lock() {
        if let Some(previous) = active.take() {
            previous.cancel();
        }
    }
}

pub fn is_playback_prefetch_cancelled(error: &str) -> bool {
    error == PLAYBACK_PREFETCH_CANCELLED
}

fn check_playback_cancelled(cancel: Option<&PlaybackCancelToken>) -> Result<(), String> {
    if cancel.is_some_and(|token| token.is_cancelled()) {
        Err(PLAYBACK_PREFETCH_CANCELLED.to_string())
    } else {
        Ok(())
    }
}

struct CancellableWriter<'a> {
    file: &'a mut std::fs::File,
    cancel: Option<&'a PlaybackCancelToken>,
}

impl Write for CancellableWriter<'_> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if self.cancel.is_some_and(|token| token.is_cancelled()) {
            // 不能用 Interrupted：write_all 会自动重试 Interrupted，永久取消时会死循环。
            return Err(std::io::Error::other(PLAYBACK_PREFETCH_CANCELLED));
        }
        self.file.write(buf)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.file.flush()
    }
}

/// 缓存布局/产物约定版本；输出规则变化时递增，使旧目录自然成为孤儿。
pub(super) const CACHE_SCHEMA_VERSION: &str = "v1";

/// 身份目录内的隐藏元数据文件：记录源路径、profile 与实际产物名。
/// 点文件会被音乐扫描器跳过，GC 只把它当作目录元数据处理。
pub(super) const CACHE_MANIFEST_FILE: &str = ".jlocal-cache.json";
pub(super) const MANIFEST_KIND_BATCH_UM: &str = "batch-um";
pub(super) const MANIFEST_KIND_BATCH_FFMPEG: &str = "batch-ffmpeg-flac";
pub(super) const MANIFEST_KIND_PLAYBACK_NCM: &str = "playback-ncm";
pub(super) const MANIFEST_KIND_PLAYBACK_UM: &str = "playback-um";

/// 缓存身份目录元数据。
///
/// 目录名本身已经包含源身份 + profile 的哈希；manifest 额外记录实际产物名与
/// 源身份，用于：
/// 1. 精确校验缓存命中（旧目录里混入其它格式文件不会被当成有效产物）；
/// 2. 工具暂时不可用时回退查找同一源的已有播放缓存；
/// 3. GC 识别「同一源已由当前 profile 重新产出」的旧 profile 目录，
///    即便旧产物已入库也允许替换清理。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub(super) struct CacheManifest {
    pub(super) schema_version: String,
    pub(super) kind: String,
    pub(super) source_path: String,
    pub(super) source_identity: String,
    pub(super) profile_key: String,
    pub(super) outputs: Vec<String>,
}

impl CacheManifest {
    pub(super) fn new(
        kind: &str,
        input: &Path,
        meta: &std::fs::Metadata,
        profile_key: &str,
        outputs: &[PathBuf],
    ) -> Self {
        let mut output_names: Vec<String> = outputs
            .iter()
            .filter_map(|path| path.file_name())
            .map(|name| name.to_string_lossy().to_string())
            .filter(|name| !name.is_empty())
            .collect();
        output_names.sort();
        output_names.dedup();
        Self {
            schema_version: CACHE_SCHEMA_VERSION.to_string(),
            kind: kind.to_string(),
            source_path: input.to_string_lossy().to_string(),
            source_identity: source_identity(input, meta),
            profile_key: profile_key.to_string(),
            outputs: output_names,
        }
    }

    pub(super) fn matches(
        &self,
        kind: &str,
        input: &Path,
        meta: &std::fs::Metadata,
        profile_key: &str,
    ) -> bool {
        self.schema_version == CACHE_SCHEMA_VERSION
            && self.kind == kind
            && self.profile_key == profile_key
            && self.source_path == input.to_string_lossy()
            && self.source_identity == source_identity(input, meta)
    }
}

pub(super) fn read_cache_manifest(dir: &Path) -> Option<CacheManifest> {
    let raw = std::fs::read(dir.join(CACHE_MANIFEST_FILE)).ok()?;
    let manifest: CacheManifest = serde_json::from_slice(&raw).ok()?;
    if manifest.schema_version != CACHE_SCHEMA_VERSION {
        return None;
    }
    Some(manifest)
}

pub(super) async fn write_cache_manifest(dir: &Path, manifest: &CacheManifest) {
    let bytes = match serde_json::to_vec(manifest) {
        Ok(bytes) => bytes,
        Err(e) => {
            warn!("Failed to serialize cache manifest {:?}: {}", dir, e);
            return;
        }
    };
    if let Err(e) = tokio::fs::write(dir.join(CACHE_MANIFEST_FILE), bytes).await {
        warn!("Failed to write cache manifest {:?}: {}", dir, e);
    }
}

fn modified_ms(meta: &std::fs::Metadata) -> u128 {
    meta.modified()
        .ok()
        .and_then(|time| time.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

/// 源文件身份原始标识：完整路径 + 大小 + 修改时间。
/// 路径、大小或 mtime 任一变化即视为不同源，避免不同文件串用转换缓存。
pub(super) fn source_identity(input: &Path, meta: &std::fs::Metadata) -> String {
    format!(
        "{}\u{0}{}\u{0}{}",
        input.to_string_lossy(),
        meta.len(),
        modified_ms(meta)
    )
}

/// 外部工具指纹：解析后的真实路径 + 文件大小 + mtime。
/// 换配置路径、替换二进制或升级工具都会得到不同指纹，使旧缓存不再命中。
pub(super) fn tool_fingerprint(tool: &Path) -> Result<String, String> {
    let canonical = std::fs::canonicalize(tool).map_err(|e| format!("解析工具路径失败: {}", e))?;
    let meta = std::fs::metadata(&canonical).map_err(|e| format!("读取工具信息失败: {}", e))?;
    if !meta.is_file() {
        return Err("工具路径不是文件".to_string());
    }
    Ok(format!(
        "{}\u{0}{}\u{0}{}",
        canonical.to_string_lossy(),
        meta.len(),
        modified_ms(&meta)
    ))
}

/// NCM 内置解码播放缓存 profile：输出格式由 NCM 头决定，仅需隔离解码器规则版本。
pub(super) fn ncm_playback_profile_key() -> String {
    format!("playback-ncm\u{0}{}", CACHE_SCHEMA_VERSION)
}

/// 外部 `um` 播放缓存 profile。
pub(super) fn um_playback_profile_key(tool: &Path) -> Result<String, String> {
    Ok(format!(
        "playback-um\u{0}{}\u{0}{}",
        CACHE_SCHEMA_VERSION,
        tool_fingerprint(tool)?
    ))
}

/// 批量转换缓存 profile：转换器类型 + 已知输出格式 + 工具指纹 + 缓存规则版本。
pub(super) fn batch_cache_profile_key(kind: ConvertKind, tool: &Path) -> Result<String, String> {
    let pipeline = match kind {
        ConvertKind::Encrypted => "batch-um",
        ConvertKind::Unsupported => "batch-ffmpeg-flac",
    };
    Ok(format!(
        "{}\u{0}{}\u{0}{}",
        pipeline,
        CACHE_SCHEMA_VERSION,
        tool_fingerprint(tool)?
    ))
}

fn cache_identity(input: &Path, meta: &std::fs::Metadata, profile_key: &str) -> String {
    format!("{}\u{0}{}", source_identity(input, meta), profile_key)
}

/// 批次转换输出子目录名：源身份 + 输出 profile 的 md5 前 8 字节（16 hex）。
/// 同 stem 的不同源、不同转换工具/输出 profile 落到不同目录互不命中；
/// 只有源身份与 profile 都相同的二次转换才复用缓存。
pub(super) fn source_cache_dir_name(
    input: &Path,
    meta: &std::fs::Metadata,
    profile_key: &str,
) -> String {
    let digest = md5_compute(cache_identity(input, meta, profile_key).as_bytes());
    digest[..8]
        .iter()
        .map(|byte| format!("{:02x}", byte))
        .collect()
}

/// 播放解密缓存目录名：源身份 + 输出 profile 的完整 md5。
fn playback_cache_dir_name(input: &Path, meta: &std::fs::Metadata, profile_key: &str) -> String {
    format!(
        "{:x}",
        md5_compute(cache_identity(input, meta, profile_key).as_bytes())
    )
}

/// 播放前准备（前台）：加密文件先在底层解密到应用缓存目录，返回可直接交给播放器的路径。
/// 先取消进行中的 gapless 预取，保证前台加密曲不被慢预取阻塞（S6-20）；
/// 非加密文件原样返回，不产生任何额外 I/O。
pub async fn prepare_playback_path(db: &Database, input: &Path) -> Result<PathBuf, String> {
    cancel_active_playback_prefetch();
    if !is_encrypted_path(input) {
        return Ok(input.to_path_buf());
    }
    let cache_root = crate::paths::get_local_data_dir()
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?
        .join(PLAYBACK_CACHE_DIR);
    prepare_playback_path_in(db, input, &cache_root).await
}

/// 预取专用准备：带预取取消令牌，供 gapless 下一首预解码使用（S6-20）。
pub async fn prepare_playback_path_prefetch(
    db: &Database,
    input: &Path,
    prefetch: &PlaybackPrefetch,
) -> Result<PathBuf, String> {
    let cache_root = crate::paths::get_local_data_dir()
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?
        .join(PLAYBACK_CACHE_DIR);
    prepare_playback_path_prefetch_in(db, input, &cache_root, prefetch).await
}

pub(super) async fn prepare_playback_path_prefetch_in(
    db: &Database,
    input: &Path,
    cache_root: &Path,
    prefetch: &PlaybackPrefetch,
) -> Result<PathBuf, String> {
    prepare_playback_path_inner(db, input, cache_root, Some(&prefetch.token)).await
}

pub(super) async fn prepare_playback_path_in(
    db: &Database,
    input: &Path,
    cache_root: &Path,
) -> Result<PathBuf, String> {
    prepare_playback_path_inner(db, input, cache_root, None).await
}

/// 前台入口的测试版本：与生产 `prepare_playback_path` 一样先取消活跃预取。
#[cfg(test)]
pub(super) async fn prepare_playback_path_foreground_in(
    db: &Database,
    input: &Path,
    cache_root: &Path,
) -> Result<PathBuf, String> {
    cancel_active_playback_prefetch();
    prepare_playback_path_in(db, input, cache_root).await
}

async fn prepare_playback_path_inner(
    db: &Database,
    input: &Path,
    cache_root: &Path,
    cancel: Option<&PlaybackCancelToken>,
) -> Result<PathBuf, String> {
    check_playback_cancelled(cancel)?;
    if !is_encrypted_path(input) {
        return Ok(input.to_path_buf());
    }

    let metadata = tokio::fs::metadata(input)
        .await
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?;
    let stem = input
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("audio");
    let ncm = is_ncm_path(input);

    let (manifest_kind, profile_key, um_tool) = if ncm {
        (MANIFEST_KIND_PLAYBACK_NCM, ncm_playback_profile_key(), None)
    } else {
        let resolved = resolve_tool_from_db(db, ConvertKind::Encrypted).await?;
        let resolved_profile =
            resolved
                .as_deref()
                .and_then(|tool| match um_playback_profile_key(tool) {
                    Ok(profile) => Some(profile),
                    Err(e) => {
                        warn!(
                            "Failed to fingerprint um tool for playback {}: {}",
                            display_file_name(input),
                            truncate_error(&e)
                        );
                        None
                    }
                });
        match resolved_profile {
            Some(profile) => (MANIFEST_KIND_PLAYBACK_UM, profile, resolved),
            None => {
                // 工具暂时缺失/不可执行时，不直接判失败：优先复用同一源已解密的
                // 播放缓存（旧版本行为）；没有可用缓存才报不支持。
                if let Some(cached) =
                    find_playback_cache_fallback(cache_root, input, &metadata, stem).await
                {
                    info!(
                        "Reusing cached playback output without um for {}",
                        display_file_name(input)
                    );
                    return Ok(cached);
                }
                return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
            }
        }
    };
    check_playback_cancelled(cancel)?;
    let cache_dir = cache_root.join(playback_cache_dir_name(input, &metadata, &profile_key));
    tokio::fs::create_dir_all(&cache_dir)
        .await
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?;
    check_playback_cancelled(cancel)?;

    schedule_cache_cleanup(cache_root.to_path_buf());

    if let Some(existing) = find_trusted_cached_output(
        &cache_dir,
        stem,
        None,
        manifest_kind,
        &profile_key,
        input,
        &metadata,
    )
    .await
    {
        return Ok(existing);
    }
    check_playback_cancelled(cancel)?;

    let _guard = PLAYBACK_DECRYPT_LOCK.lock().await;
    // 等锁期间可能已有同一首歌完成解密；若预取已被取消则在拿锁后立即退出，
    // 让排在前台等待者后面的过期预取快速释放锁（S6-20）。
    check_playback_cancelled(cancel)?;
    if let Some(existing) = find_trusted_cached_output(
        &cache_dir,
        stem,
        None,
        manifest_kind,
        &profile_key,
        input,
        &metadata,
    )
    .await
    {
        return Ok(existing);
    }
    check_playback_cancelled(cancel)?;

    let output = if ncm {
        // NCM 内置解密：不依赖外部 um，流式解出原始音频；预取取消时写入器立即中断。
        let path = match run_ncm_decrypt_cancellable(input, &cache_dir, cancel.cloned()).await {
            Ok(path) => path,
            Err(e) if is_playback_prefetch_cancelled(&e) => return Err(e),
            Err(e) => {
                warn!(
                    "NCM playback decrypt failed for {}: {}",
                    display_file_name(input),
                    truncate_error(&e)
                );
                return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
            }
        };
        let manifest = CacheManifest::new(
            manifest_kind,
            input,
            &metadata,
            &profile_key,
            std::slice::from_ref(&path),
        );
        write_cache_manifest(&cache_dir, &manifest).await;
        path
    } else {
        let Some(tool) = um_tool.as_deref() else {
            return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
        };
        let outputs = match run_um_cancellable(tool, input, &cache_dir, stem, cancel.cloned()).await
        {
            Ok(outputs) => outputs,
            Err(e) if is_playback_prefetch_cancelled(&e) => return Err(e),
            Err(e) => {
                warn!(
                    "Playback decrypt failed for {}: {}",
                    display_file_name(input),
                    truncate_error(&e)
                );
                return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
            }
        };
        let manifest = CacheManifest::new(manifest_kind, input, &metadata, &profile_key, &outputs);
        write_cache_manifest(&cache_dir, &manifest).await;
        find_existing_output(&cache_dir, stem, None, Some(&manifest))
            .await
            .ok_or_else(|| UNSUPPORTED_PLAYBACK_ERROR.to_string())?
    };
    check_playback_cancelled(cancel)?;

    if !output.is_file() {
        return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
    }

    // 新 profile 缓存已落盘且校验通过后，回收同一源旧的 playback profile 目录；
    // 失败只记日志，过期兜底仍由 cleanup_old_cache 负责。
    let removed_dirs =
        cleanup_obsolete_playback_cache_entries(cache_root, input, &profile_key, &cache_dir);
    if removed_dirs > 0 {
        info!(
            "Removed {} obsolete playback cache dir(s) for {}",
            removed_dirs,
            display_file_name(input)
        );
    }

    info!(
        "Decrypted encrypted song for playback: {}",
        display_file_name(input)
    );
    Ok(output)
}

pub(super) async fn find_trusted_cached_output(
    dir: &Path,
    stem: &str,
    expected_extension: Option<&str>,
    manifest_kind: &str,
    profile_key: &str,
    input: &Path,
    meta: &std::fs::Metadata,
) -> Option<PathBuf> {
    let manifest_path = dir.join(CACHE_MANIFEST_FILE);
    if manifest_path.is_file() {
        // 有 manifest 时必须与当前源/profile/实际产物完全一致；损坏的 manifest
        // 不得退回“任意音频文件都算命中”，直接当作缓存未命中重新解密。
        let manifest = read_cache_manifest(dir)?;
        if !manifest.matches(manifest_kind, input, meta, profile_key) {
            return None;
        }
        find_existing_output(dir, stem, expected_extension, Some(&manifest)).await
    } else {
        // 兼容旧版本没有 manifest 的目录
        find_existing_output(dir, stem, expected_extension, None).await
    }
}

async fn find_playback_cache_fallback(
    cache_root: &Path,
    input: &Path,
    meta: &std::fs::Metadata,
    stem: &str,
) -> Option<PathBuf> {
    let mut entries = tokio::fs::read_dir(cache_root).await.ok()?;
    let mut dirs = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        if entry
            .file_type()
            .await
            .map(|file_type| file_type.is_dir())
            .unwrap_or(false)
        {
            dirs.push(entry.path());
        }
    }
    dirs.sort();
    for dir in dirs {
        let Some(manifest) = read_cache_manifest(&dir) else {
            continue;
        };
        if manifest.kind != MANIFEST_KIND_PLAYBACK_UM
            || manifest.source_path != input.to_string_lossy()
            || manifest.source_identity != source_identity(input, meta)
        {
            continue;
        }
        if let Some(found) = find_existing_output(&dir, stem, None, Some(&manifest)).await {
            return Some(found);
        }
    }
    None
}

fn is_playback_cache_leaf_file(name: &str) -> bool {
    if name == CACHE_MANIFEST_FILE || is_normal_audio_file(name) {
        return true;
    }
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("part"))
}

fn cleanup_obsolete_playback_cache_entries(
    root: &Path,
    input: &Path,
    current_profile_key: &str,
    current_dir: &Path,
) -> usize {
    let Ok(entries) = std::fs::read_dir(root) else {
        return 0;
    };
    let source_path = input.to_string_lossy();
    let current_dir = normalize_path_for_cache_compare(current_dir);
    let mut removed = 0usize;
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }
        let dir = entry.path();
        if normalize_path_for_cache_compare(&dir) == current_dir {
            continue;
        }
        let Some(manifest) = read_cache_manifest(&dir) else {
            continue;
        };
        if !matches!(
            manifest.kind.as_str(),
            MANIFEST_KIND_PLAYBACK_UM | MANIFEST_KIND_PLAYBACK_NCM
        ) || manifest.source_path != source_path
            || manifest.profile_key == current_profile_key
        {
            continue;
        }
        let Ok(children) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut paths = Vec::new();
        let mut safe_leaf = true;
        for child in children {
            let Ok(child) = child else {
                safe_leaf = false;
                break;
            };
            let Ok(child_type) = child.file_type() else {
                safe_leaf = false;
                break;
            };
            if !child_type.is_file() {
                safe_leaf = false;
                break;
            }
            let name = child.file_name().to_string_lossy().to_string();
            if !is_playback_cache_leaf_file(&name) {
                safe_leaf = false;
                break;
            }
            paths.push(child.path());
        }
        if !safe_leaf {
            continue;
        }
        for path in paths {
            let _ = std::fs::remove_file(path);
        }
        if std::fs::remove_dir(&dir).is_ok() {
            removed += 1;
        }
    }
    removed
}

fn normalize_path_for_cache_compare(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn display_file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "<unknown>".to_string())
}

fn is_ncm_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("ncm"))
}

/// 在 blocking 线程中流式解密 NCM 到缓存目录，返回实际输出文件路径。
///
/// 写入策略：先写同目录临时文件（`<stem>.<ext>.part`），`sync_all` 后再 rename 到
/// 最终名。rename 在同一文件系统内是原子的 —— 否则解码中途失败会留下半截文件，
/// 而 `find_existing_output` 只判断「文件存在」，下次播放会命中这个损坏缓存
/// （表现为播放失败或杂音，且永远不会自愈）。
#[cfg(test)]
pub(super) async fn run_ncm_decrypt(input: &Path, out_dir: &Path) -> Result<PathBuf, String> {
    run_ncm_decrypt_cancellable(input, out_dir, None).await
}

async fn run_ncm_decrypt_cancellable(
    input: &Path,
    out_dir: &Path,
    cancel: Option<PlaybackCancelToken>,
) -> Result<PathBuf, String> {
    let input = input.to_path_buf();
    let out_dir = out_dir.to_path_buf();
    tokio::task::spawn_blocking(move || {
        check_playback_cancelled(cancel.as_ref())?;
        let (mut decoder, headers) = ncm2mp3_core::NcmDecoder::open(&input)
            .map_err(|e| format!("NCM parse failed: {}", e))?;
        // 嗅探失败说明解出的音频头不是已知格式，通常是损坏文件，不能写入
        if headers.detected_format.extension() == "bin" {
            return Err("NCM audio format is unknown".to_string());
        }
        let extension = headers.effective_format().extension();
        let stem = input
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("audio");
        let output = out_dir.join(format!("{}.{}", stem, extension));
        // 临时名带 `.part`：`find_existing_output` 要求扩展名是可播放格式且 stem
        // 完全一致，因此半成品不会被误认成有效缓存。
        let tmp = out_dir.join(format!("{}.{}.part", stem, extension));

        let write_result = (|| -> Result<(), String> {
            check_playback_cancelled(cancel.as_ref())?;
            let mut file = std::fs::File::create(&tmp)
                .map_err(|e| format!("Failed to create decrypted file: {}", e))?;
            {
                // 写入器在每次 32KB 块写入前检查取消标记：过期预取会立即中断，不再解码整首（S6-20）。
                let mut writer = CancellableWriter {
                    file: &mut file,
                    cancel: cancel.as_ref(),
                };
                decoder.decode_to_writer(&mut writer).map_err(|e| {
                    if cancel.as_ref().is_some_and(|token| token.is_cancelled()) {
                        PLAYBACK_PREFETCH_CANCELLED.to_string()
                    } else {
                        format!("NCM decode failed: {}", e)
                    }
                })?;
            }
            check_playback_cancelled(cancel.as_ref())?;
            // 保持 sync_all：播放缓存可重建，但掉电后若留下头有效、尾部截断的文件，
            // 现有 find_existing_output 只校验文件头无法识别。详见 S6-20 sync_all 评估记录。
            file.sync_all()
                .map_err(|e| format!("Failed to flush decrypted file: {}", e))?;
            check_playback_cancelled(cancel.as_ref())?;
            // 0 字节输出说明解码实际没写出数据，不能落成有效缓存
            let size = file.metadata().map(|m| m.len()).unwrap_or(0);
            if size == 0 {
                return Err("NCM decode produced an empty file".to_string());
            }
            std::fs::rename(&tmp, &output)
                .map_err(|e| format!("Failed to finalize decrypted file: {}", e))?;
            Ok(())
        })();

        if let Err(e) = write_result {
            // 清理半截临时文件，避免缓存目录堆积无效数据
            let _ = std::fs::remove_file(&tmp);
            return Err(e);
        }
        Ok(output)
    })
    .await
    .map_err(|e| format!("NCM decode task failed: {}", e))?
}

/// 递归收集 staging 目录下的普通音频文件（外部 um 可能保留子目录）。
fn collect_staged_audio_files(staging: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    for entry in WalkDir::new(staging).min_depth(1).max_open(32).into_iter() {
        let entry = entry.map_err(|e| format!("读取临时输出目录失败: {}", e))?;
        if !entry.file_type().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if is_normal_audio_file(&name) {
            files.push(entry.into_path());
        }
    }
    files.sort();
    Ok(files)
}

/// 调用外部 `um` 解密：先写入同目录的隔离 staging 目录，确认进程成功、文件非空后
/// 再原子 rename 到 `out_parent`。
///
/// 旧实现直接让 `um` 写 `out_parent` 并用 before/after 文件列表 diff 判断输出：
/// ① `um` 失败/崩溃留下的非空半截文件会留在缓存目录，下次 `find_existing_output`
/// 仅凭「非空」把它当有效缓存，永久命中坏文件且不再重试；② 覆盖同名输出时 diff
/// 为空，只能靠 stem 回退，无法区分「成功覆盖」与「旧残留」。staging 后失败或
/// 空文件都不会污染 `out_parent`，重试时能重新调用工具。
pub(super) async fn run_um(
    tool: &Path,
    input: &Path,
    out_parent: &Path,
    _stem: &str,
) -> Result<Vec<PathBuf>, String> {
    run_um_cancellable(tool, input, out_parent, _stem, None).await
}

async fn run_um_cancellable(
    tool: &Path,
    input: &Path,
    out_parent: &Path,
    _stem: &str,
    cancel: Option<PlaybackCancelToken>,
) -> Result<Vec<PathBuf>, String> {
    if cancel.as_ref().is_some_and(|token| token.is_cancelled()) {
        return Err(PLAYBACK_PREFETCH_CANCELLED.to_string());
    }
    let staging = out_parent.join(format!(".um-staging-{}", uuid::Uuid::new_v4()));
    tokio::fs::create_dir_all(&staging)
        .await
        .map_err(|e| format!("创建临时输出目录失败: {}", e))?;

    let result = if let Some(token) = cancel.as_ref() {
        // 预取取消时丢弃等待中的子进程 future（run_command 设置 kill_on_drop(true) 会终止 um），
        // 随后统一清理 staging 目录（S6-20）。
        tokio::select! {
            biased;
            _ = token.cancelled() => Err(PLAYBACK_PREFETCH_CANCELLED.to_string()),
            result = run_um_in_staging(tool, input, out_parent, &staging) => result,
        }
    } else {
        run_um_in_staging(tool, input, out_parent, &staging).await
    };
    if let Err(e) = tokio::fs::remove_dir_all(&staging).await {
        tracing::debug!("Failed to clean um staging dir {:?}: {}", staging, e);
    }
    result
}

async fn run_um_in_staging(
    tool: &Path,
    input: &Path,
    out_parent: &Path,
    staging: &Path,
) -> Result<Vec<PathBuf>, String> {
    let output = run_command(
        tool,
        vec![
            "-o".into(),
            staging.as_os_str().to_owned(),
            input.as_os_str().to_owned(),
        ],
    )
    .await?;
    if !output.status.success() {
        return Err(command_error(&output));
    }

    let staging_path = staging.to_path_buf();
    let files = tokio::task::spawn_blocking(move || collect_staged_audio_files(&staging_path))
        .await
        .map_err(|e| format!("读取临时输出目录任务失败: {}", e))??;
    if files.is_empty() {
        return Err("转换完成但未找到输出文件".to_string());
    }

    // 校验全部产物非空后再统一搬运，避免把半截/空文件落成有效缓存。
    for src in &files {
        let meta = tokio::fs::metadata(src)
            .await
            .map_err(|e| format!("读取转换输出信息失败: {}", e))?;
        if meta.len() == 0 {
            return Err("转换输出为空文件".to_string());
        }
    }

    let mut moved: Vec<PathBuf> = Vec::with_capacity(files.len());
    for src in files {
        let Some(file_name) = src.file_name().map(|name| name.to_os_string()) else {
            return Err("转换输出文件名无效".to_string());
        };
        let dest = out_parent.join(&file_name);
        if tokio::fs::metadata(&dest).await.is_ok() {
            if let Err(e) = tokio::fs::remove_file(&dest).await {
                for path in moved {
                    let _ = tokio::fs::remove_file(path).await;
                }
                return Err(format!("替换旧输出文件失败: {}", e));
            }
        }
        if let Err(e) = tokio::fs::rename(&src, &dest).await {
            for path in moved {
                let _ = tokio::fs::remove_file(path).await;
            }
            return Err(format!("移动转换输出文件失败: {}", e));
        }
        moved.push(dest);
    }
    Ok(moved)
}

fn is_encrypted_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(is_encrypted_extension)
}

fn schedule_cache_cleanup(root: PathBuf) {
    if PLAYBACK_CACHE_CLEANED.swap(true, Ordering::Relaxed) {
        return;
    }
    tokio::task::spawn_blocking(move || {
        let removed = cleanup_old_cache(&root, PLAYBACK_CACHE_MAX_AGE);
        if removed > 0 {
            info!("Playback cache cleanup removed {} expired file(s)", removed);
        }
    });
}

pub(super) fn cleanup_old_cache(root: &Path, max_age: Duration) -> usize {
    let Ok(entries) = std::fs::read_dir(root) else {
        return 0;
    };
    let now = SystemTime::now();
    let mut removed = 0;
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }
        let dir = entry.path();
        let Ok(files) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut removed_in_dir = 0usize;
        for file in files.flatten() {
            let is_file = file
                .file_type()
                .map(|file_type| file_type.is_file())
                .unwrap_or(false);
            if !is_file {
                continue;
            }
            let expired = file
                .metadata()
                .ok()
                .and_then(|metadata| metadata.modified().ok())
                .and_then(|modified| now.duration_since(modified).ok())
                .is_some_and(|age| age >= max_age);
            if expired && std::fs::remove_file(file.path()).is_ok() {
                removed += 1;
                removed_in_dir += 1;
            }
        }
        // 仅回收「本轮删过过期文件」或「早已超过保留期的空目录」：
        // prepare_playback_path_in 会先 create_dir_all 再调度本清理，刚创建的空目录
        // 不能被误删，否则并发解密会因目录消失失败。
        let old_empty_dir = removed_in_dir == 0
            && std::fs::metadata(&dir)
                .ok()
                .and_then(|metadata| metadata.modified().ok())
                .and_then(|modified| now.duration_since(modified).ok())
                .is_some_and(|age| age >= max_age);
        if (removed_in_dir > 0 || old_empty_dir)
            && std::fs::read_dir(&dir)
                .ok()
                .is_some_and(|mut entries| entries.next().is_none())
        {
            let _ = std::fs::remove_dir(&dir);
        }
    }
    removed
}

pub(super) fn is_normal_audio_file(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_lowercase())
        .is_some_and(|ext| NORMAL_AUDIO_EXTENSIONS.contains(&ext.as_str()))
}

/// 读取文件头（最多 12 字节），用于轻量音频签名校验。
fn read_audio_header(path: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let mut file = std::fs::File::open(path)?;
    let mut buffer = [0u8; 12];
    let read = file.read(&mut buffer)?;
    Ok(buffer[..read].to_vec())
}

/// 按扩展名校验轻量音频文件头；只识别常见容器魔数，不解析完整容器。
pub(super) fn has_valid_audio_header(extension: &str, header: &[u8]) -> bool {
    let starts_with = |magic: &[u8]| header.len() >= magic.len() && &header[..magic.len()] == magic;
    let at = |start: usize, end: usize| -> Option<&[u8]> {
        if header.len() >= end {
            Some(&header[start..end])
        } else {
            None
        }
    };
    let ext = extension.to_ascii_lowercase();
    match ext.as_str() {
        "flac" => starts_with(b"fLaC"),
        "wav" => {
            (starts_with(b"RIFF") || starts_with(b"RF64") || starts_with(b"BW64"))
                && at(8, 12) == Some(b"WAVE")
        }
        "ogg" | "opus" => starts_with(b"OggS"),
        "mp3" => {
            starts_with(b"ID3")
                || (header.len() >= 4
                    && header[0] == 0xFF
                    && (header[1] & 0xE0) == 0xE0
                    && (header[1] & 0x18) != 0x08
                    && (header[1] & 0x06) != 0
                    && (header[2] & 0xF0) != 0xF0
                    && (header[2] & 0x0C) != 0x0C)
        }
        "m4a" | "alac" => at(4, 8) == Some(b"ftyp"),
        "aac" => {
            (header.len() >= 2 && header[0] == 0xFF && (header[1] & 0xF6) == 0xF0)
                || starts_with(b"ID3")
                || at(4, 8) == Some(b"ftyp")
        }
        "aif" | "aiff" => {
            starts_with(b"FORM") && matches!(at(8, 12), Some(b"AIFF") | Some(b"AIFC"))
        }
        "caf" => starts_with(b"caff"),
        "dsf" => starts_with(b"DSD "),
        "dff" => starts_with(b"FRM8"),
        "dsd" => starts_with(b"DSD ") || starts_with(b"FRM8") || starts_with(b"DSDIFF"),
        _ => false,
    }
}

/// 同步版轻量校验：非空 + 扩展名有对应音频魔数；供 GC 判定新 profile 产物是否已就绪。
pub(super) fn is_valid_audio_file_sync(path: &Path) -> bool {
    let non_empty = std::fs::metadata(path)
        .map(|meta| meta.len() > 0)
        .unwrap_or(false);
    if !non_empty {
        return false;
    }
    let Some(extension) = path.extension().and_then(|value| value.to_str()) else {
        return false;
    };
    let Ok(header) = read_audio_header(path) else {
        return false;
    };
    has_valid_audio_header(extension, &header)
}

/// 输出目录中是否已有同名的可播放文件（大小写不敏感，避免重复转换）。
///
/// `expected_extension` 为 `Some` 时只接受精确匹配的扩展名（如 FFmpeg 固定产出 `.flac`），
/// 其它格式的旧文件不会挡住正确格式的转换；`None` 用于工具 profile 已隔离、输出后缀
/// 由工具/源决定的场景。多个候选按路径排序后取第一个，避免依赖目录遍历顺序。
///
/// 空文件或音频文件头损坏的文件不能当作有效缓存 —— 旧版本/异常中断留下的
/// 非空截断文件若被命中，播放会一直失败且不会触发重新转换；命中校验失败时
/// 删除该损坏缓存并返回 None，让调用方重新生成。
pub(super) async fn find_existing_output(
    dir: &Path,
    stem: &str,
    expected_extension: Option<&str>,
    manifest: Option<&CacheManifest>,
) -> Option<PathBuf> {
    let allowed_names: Option<std::collections::HashSet<String>> = manifest.map(|manifest| {
        manifest
            .outputs
            .iter()
            .filter(|name| {
                !name.is_empty()
                    && Path::new(name.as_str())
                        .file_name()
                        .and_then(|file_name| file_name.to_str())
                        .is_some_and(|file_name| file_name == name.as_str())
            })
            .map(|name| name.to_ascii_lowercase())
            .collect()
    });
    let mut entries = tokio::fs::read_dir(dir).await.ok()?;
    let mut candidates = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        let is_file = entry
            .file_type()
            .await
            .map(|file_type| file_type.is_file())
            .unwrap_or(false);
        if !is_file {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let path = Path::new(&name);
        let entry_stem = path.file_stem().and_then(|value| value.to_str());
        let extension = path.extension().and_then(|value| value.to_str());
        if !entry_stem.is_some_and(|value| value.eq_ignore_ascii_case(stem))
            || !is_normal_audio_file(&name)
        {
            continue;
        }
        if let Some(allowed) = &allowed_names {
            if !allowed.contains(&name.to_ascii_lowercase()) {
                continue;
            }
        }
        if let Some(expected) = expected_extension {
            if !extension.is_some_and(|ext| ext.eq_ignore_ascii_case(expected)) {
                continue;
            }
        }
        candidates.push(entry.path());
    }
    candidates.sort();

    for path in candidates {
        let non_empty = tokio::fs::metadata(&path)
            .await
            .map(|m| m.len() > 0)
            .unwrap_or(false);
        if !non_empty {
            continue;
        }
        let Some(extension) = path.extension().and_then(|value| value.to_str()) else {
            continue;
        };
        let header = match read_audio_header(&path) {
            Ok(header) => header,
            Err(e) => {
                tracing::warn!("Failed to read audio cache header {:?}: {}", path, e);
                continue;
            }
        };
        if !has_valid_audio_header(extension, &header) {
            tracing::warn!("Removing audio cache with invalid header: {:?}", path);
            if let Err(e) = tokio::fs::remove_file(&path).await {
                tracing::warn!("Failed to remove invalid audio cache {:?}: {}", path, e);
            }
            continue;
        }
        return Some(path);
    }
    None
}

#[cfg(test)]
mod prefetch_tests {
    use super::*;
    use crate::database::Database;
    use tokio::time::Duration;

    static PREFETCH_TEST_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    #[test]
    fn cancellable_writer_stops_writing_after_cancel() {
        let tmp = tempfile::TempDir::new().unwrap();
        let path = tmp.path().join("out.part");
        let mut file = std::fs::File::create(&path).unwrap();
        let token = PlaybackCancelToken::new();
        {
            let mut writer = CancellableWriter {
                file: &mut file,
                cancel: Some(&token),
            };
            writer.write_all(b"abc").unwrap();
            token.cancel();
            let err = writer.write_all(b"def").unwrap_err();
            assert_eq!(err.kind(), std::io::ErrorKind::Other);
        }
        drop(file);
        assert_eq!(std::fs::read(&path).unwrap(), b"abc");
    }

    #[tokio::test]
    async fn new_prefetch_cancels_previous_and_foreground_cancels_active() {
        let _guard = PREFETCH_TEST_LOCK.lock().await;
        let first = begin_playback_prefetch();
        assert!(!first.is_cancelled());
        let second = begin_playback_prefetch();
        assert!(first.is_cancelled(), "新预取必须取消旧预取");
        assert!(!second.is_cancelled());
        cancel_active_playback_prefetch();
        assert!(second.is_cancelled(), "前台播放/无下一首必须取消活跃预取");
    }

    #[tokio::test]
    async fn cancelled_prefetch_returns_cancelled_without_touching_disk() {
        let _guard = PREFETCH_TEST_LOCK.lock().await;
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        let prefetch = begin_playback_prefetch();
        prefetch.token.cancel();
        let input = tmp.path().join("missing.ncm");
        let cache = tmp.path().join("playback_cache");
        let err = prepare_playback_path_prefetch_in(&db, &input, &cache, &prefetch)
            .await
            .unwrap_err();
        assert!(is_playback_prefetch_cancelled(&err));
        assert!(!cache.exists(), "已取消的预取不应创建缓存目录");
    }

    #[cfg(unix)]
    fn write_fake_um(path: &Path, script: &str) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::write(path, script).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn cancelled_um_prefetch_returns_promptly_and_cleans_staging() {
        let _guard = PREFETCH_TEST_LOCK.lock().await;
        let tmp = tempfile::TempDir::new().unwrap();
        let started = tmp.path().join("started");
        let tool = tmp.path().join("slow-um");
        write_fake_um(
            &tool,
            &format!(
                "#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${{base%.*}}\"\ntouch \"{}\"\nsleep 30\nprintf 'fLaC' > \"$out/$stem.flac\"\n",
                started.display()
            ),
        );
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.set_setting("um_cli_path", tool.to_str().unwrap())
            .await
            .unwrap();
        let input = tmp.path().join("song.qmcflac");
        std::fs::write(&input, b"encrypted").unwrap();
        let cache = tmp.path().join("playback_cache");

        let prefetch = begin_playback_prefetch();
        let db_for_task = db.clone();
        let input_for_task = input.clone();
        let cache_for_task = cache.clone();
        let task = tokio::spawn(async move {
            prepare_playback_path_prefetch_in(
                &db_for_task,
                &input_for_task,
                &cache_for_task,
                &prefetch,
            )
            .await
        });
        for _ in 0..150 {
            if started.exists() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(started.exists(), "fake um 应已启动");

        cancel_active_playback_prefetch();
        let result = tokio::time::timeout(Duration::from_secs(2), task)
            .await
            .expect("取消后预取应迅速返回，不能等 sleep 30")
            .unwrap();
        assert!(is_playback_prefetch_cancelled(&result.unwrap_err()));
        let has_staging = WalkDir::new(&cache).into_iter().flatten().any(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with(".um-staging")
        });
        assert!(!has_staging, "取消后必须清理 um staging 目录");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn foreground_decrypt_preempts_slow_um_prefetch() {
        let _guard = PREFETCH_TEST_LOCK.lock().await;
        let tmp = tempfile::TempDir::new().unwrap();
        let started = tmp.path().join("slow-started");
        let tool = tmp.path().join("priority-um");
        write_fake_um(
            &tool,
            &format!(
                "#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${{base%.*}}\"\ncase \"$base\" in slow*) touch \"{}\" && sleep 30 ;; esac\nprintf 'fLaC' > \"$out/$stem.flac\"\n",
                started.display()
            ),
        );
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        db.set_setting("um_cli_path", tool.to_str().unwrap())
            .await
            .unwrap();
        let slow_input = tmp.path().join("slow.qmcflac");
        let fast_input = tmp.path().join("fast.qmcflac");
        std::fs::write(&slow_input, b"encrypted").unwrap();
        std::fs::write(&fast_input, b"encrypted").unwrap();
        let cache = tmp.path().join("playback_cache");

        let prefetch = begin_playback_prefetch();
        let db_for_task = db.clone();
        let slow_for_task = slow_input.clone();
        let cache_for_task = cache.clone();
        let slow_task = tokio::spawn(async move {
            prepare_playback_path_prefetch_in(
                &db_for_task,
                &slow_for_task,
                &cache_for_task,
                &prefetch,
            )
            .await
        });
        for _ in 0..150 {
            if started.exists() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(started.exists(), "slow 预取应已占用解密锁");

        let foreground = tokio::time::timeout(
            Duration::from_secs(2),
            prepare_playback_path_foreground_in(&db, &fast_input, &cache),
        )
        .await
        .expect("前台加密曲必须优先于慢预取，不能被 sleep 30 阻塞")
        .expect("前台解密应成功");
        assert!(foreground.is_file());
        assert_eq!(std::fs::read(&foreground).unwrap(), b"fLaC");

        let slow_result = tokio::time::timeout(Duration::from_secs(2), slow_task)
            .await
            .expect("前台抢占后旧预取应已取消")
            .unwrap();
        assert!(is_playback_prefetch_cancelled(&slow_result.unwrap_err()));
    }
}
