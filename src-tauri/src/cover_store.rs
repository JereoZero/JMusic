//! 封面文件缓存。
//!
//! 封面写入本地 `covers/` 目录，DB 的 `cover` 列只存 `file:{文件名}`
//! 这样的短 token；读取侧只认这一种格式。

#![cfg_attr(feature = "aura-beta", allow(dead_code))]

use base64::{engine::general_purpose::STANDARD, Engine as _};
use md5::compute as md5_compute;
use std::collections::HashSet;
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime};
use tracing::{debug, info, warn};
use uuid::Uuid;

/// DB 中「封面已落盘」的 token 前缀。
pub const COVER_TOKEN_PREFIX: &str = "file:";

/// 提取 `file:` token 中的封面内容哈希，用于跨歌曲合并「同一张封面」：
/// 普通 token 为 `路径哈希_内容哈希.jpg`，共享 token 为 `shared_内容哈希.jpg`。
/// 非 `file:` 或格式不符合时返回 None，由调用方按原 token 独立处理。
pub(crate) fn cover_token_content_hash(value: &str) -> Option<&str> {
    let name = value.strip_prefix(COVER_TOKEN_PREFIX)?;
    let stem = name.strip_suffix(".jpg")?;
    if let Some(shared) = stem.strip_prefix("shared_") {
        return (!shared.is_empty()).then_some(shared);
    }
    let (_path_hash, data_hash) = stem.split_once('_')?;
    (!data_hash.is_empty()).then_some(data_hash)
}

/// 孤儿封面清理的最小存活时间：避免删除刚写入、DB 尚未更新的文件。
const ORPHAN_MIN_AGE: Duration = Duration::from_secs(60 * 60);

/// 封面原图磁盘缓存默认预算（曲库很小 / 磁盘空间未知时回落值）。
///
/// 普通封面约 0.3–1 MB，384 MB 可容纳约 400–1000 张；缩略图走独立缓存目录，
/// 不计入此预算。实际预算由 [`cover_cache_budget_for_library`] 按曲库歌曲数与
/// 磁盘剩余空间自适应计算，最终限制在 [`MIN_COVER_CACHE_BYTES`] 与
/// [`MAX_COVER_CACHE_BYTES`] 之间（磁盘吃紧时可低于下限）。
const DEFAULT_COVER_CACHE_BYTES: u64 = 384 * 1024 * 1024;
const MIN_COVER_CACHE_BYTES: u64 = 192 * 1024 * 1024;
const MAX_COVER_CACHE_BYTES: u64 = 1536 * 1024 * 1024;
/// 每首歌预留的封面原图空间（约等于一张 1000×1000 JPEG 的常见上限）。
const COVER_CACHE_BYTES_PER_SONG: u64 = 384 * 1024;
/// 磁盘自适应保护：最多使用剩余可用空间的 1/10，给数据库 / 日志 / 其他缓存留余量。
const DISK_FREE_BUDGET_DIVISOR: u64 = 10;

/// 当前生效的封面原图预算（进程内共享；扫描后按曲库规模 / 磁盘空间刷新）。
static COVER_CACHE_BUDGET_BYTES: AtomicU64 = AtomicU64::new(DEFAULT_COVER_CACHE_BYTES);

/// 当前 DB 仍引用的封面文件名快照：预算淘汰时跳过这些文件，避免删除正在使用的封面
/// 导致读侧重提取。由扫描 / 迁移在成功读取 DB token 列表后刷新。
static REFERENCED_COVERS: LazyLock<Mutex<HashSet<String>>> =
    LazyLock::new(|| Mutex::new(HashSet::new()));

/// 磁盘封面缓存统计（按文件大小估算，不查曲库）。
///
/// 经 `get_cover_cache_stats` 命令暴露给设置页调试面板展示。
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverCacheStats {
    pub file_count: usize,
    pub total_bytes: u64,
}

/// 原图封面落盘目录（本地数据目录下的 `covers/`），解析结果由共享缓存目录模块持有。
fn get_covers_dir() -> Result<PathBuf, String> {
    crate::cover_cache_dir::resolve_data_subdir("covers")
}

/// 供持久化资料目录同步模块复用的缓存目录解析。
pub(crate) fn cache_dir() -> Result<PathBuf, String> {
    get_covers_dir()
}

/// 按曲库歌曲数与磁盘剩余空间计算封面原图预算（纯函数，便于单测）。
///
/// - 曲库规模：每首歌约 384 KB，低于 192 MB 时取下限、高于 1.5 GB 时取上限；
/// - 磁盘保护：知道剩余空间时不超过剩余空间的 10%，磁盘极紧时可低于下限；
/// - 空库 / 未知磁盘空间：使用默认 384 MB（或规模对应预算）。
fn cover_cache_budget_for_library(song_count: usize, available_disk_bytes: Option<u64>) -> u64 {
    let library_budget = if song_count == 0 {
        DEFAULT_COVER_CACHE_BYTES
    } else {
        (song_count as u64)
            .saturating_mul(COVER_CACHE_BYTES_PER_SONG)
            .clamp(MIN_COVER_CACHE_BYTES, MAX_COVER_CACHE_BYTES)
    };
    match available_disk_bytes {
        Some(free) => library_budget.min(free / DISK_FREE_BUDGET_DIVISOR),
        None => library_budget,
    }
}

/// 查询目录所在文件系统的可用字节数；非 Unix 平台 / 查询失败返回 None（退回仅按曲库规模）。
#[cfg(unix)]
fn available_disk_bytes(dir: &Path) -> Option<u64> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let c_path = CString::new(dir.as_os_str().as_bytes()).ok()?;
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    // SAFETY: c_path 是有效的 NUL 结尾路径；statvfs 成功时写入 stat。
    if unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) } != 0 {
        return None;
    }
    Some((stat.f_bavail as u64).saturating_mul(stat.f_frsize as u64))
}

#[cfg(not(unix))]
fn available_disk_bytes(_dir: &Path) -> Option<u64> {
    None
}

/// 按曲库歌曲数刷新进程内封面原图预算（磁盘剩余空间在 covers 目录所在分区上查询）。
/// 返回刷新后的预算字节数。
pub fn refresh_cover_cache_budget(song_count: usize) -> u64 {
    let available = get_covers_dir()
        .ok()
        .as_deref()
        .and_then(available_disk_bytes);
    let budget = cover_cache_budget_for_library(song_count, available);
    COVER_CACHE_BUDGET_BYTES.store(budget, Ordering::Relaxed);
    debug!(
        "Cover cache budget set to {} MB (songs={}, disk_free={:?})",
        budget / (1024 * 1024),
        song_count,
        available.map(|b| b / (1024 * 1024))
    );
    budget
}

/// 把 DB 当前引用的 `file:` token 列表转成文件名集合快照（仅接受安全文件名）。
fn referenced_names_from_tokens(tokens: &[String]) -> HashSet<String> {
    tokens
        .iter()
        .filter_map(|token| token.strip_prefix(COVER_TOKEN_PREFIX))
        .filter(|name| is_safe_filename(name))
        .map(str::to_string)
        .collect()
}

/// 用最新 DB token 快照替换引用保护集合。调用方必须确认 token 列表读取成功。
pub fn set_referenced_cover_tokens(tokens: &[String]) {
    let names = referenced_names_from_tokens(tokens);
    if let Ok(mut guard) = REFERENCED_COVERS.lock() {
        *guard = names;
    }
}

/// 单条登记一个刚写入 DB 的封面 token，避免迁移/命令写盘与 DB 引用快照之间短暂缺位被淘汰。
pub(crate) fn add_referenced_cover_token(token: &str) {
    let Some(name) = token
        .strip_prefix(COVER_TOKEN_PREFIX)
        .filter(|name| is_safe_filename(name))
    else {
        return;
    };
    if let Ok(mut guard) = REFERENCED_COVERS.lock() {
        guard.insert(name.to_string());
    }
}

fn path_hash(path: &str) -> String {
    format!("{:x}", md5_compute(path.as_bytes()))
}

fn data_hash(data: &[u8]) -> String {
    format!("{:x}", md5_compute(data))
}

fn is_safe_filename(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains('/') && !name.contains('\\')
}

/// 原子写入：先写临时文件再 rename，避免进程中断后留下截断的封面。
/// 封面原图同样是可重新提取的派生缓存，写入不做逐文件 fsync（macOS 上
/// `sync_all` 会走 `F_FULLFSYNC`，每张 10–30ms）；读取侧校验损坏文件并自愈。
///
/// `trust_existing_len` 仅供内容寻址文件名（`md5(路径)_md5(内容).jpg`）使用：
/// 同名文件按设计必然对应同一份内容，扫描热路径上只需 stat 比对长度即可复用，
/// 不再把整张已存在的 JPEG 读回内存逐字节比较；若文件被截断/写坏（长度不同），
/// 仍会走临时文件 + rename 覆盖重写，同长度的极端损坏由读取侧校验自愈。
fn write_atomic_impl(
    dir: &Path,
    filename: &str,
    data: &[u8],
    trust_existing_len: bool,
) -> Result<(), String> {
    if !is_safe_filename(filename) {
        return Err("Invalid cover filename".to_string());
    }
    let final_path = dir.join(filename);
    if trust_existing_len {
        if !data.is_empty() {
            if let Ok(meta) = fs::metadata(&final_path) {
                if meta.is_file() && meta.len() == data.len() as u64 {
                    return Ok(());
                }
            }
        }
    } else if final_path.exists() {
        // 只有「内容完整且与本次数据一致」才复用；0 字节截断或内容损坏/不一致都重写，
        // 避免坏封面按文件名永久复用（内容寻址下同名正常应完全一致）。
        if let Ok(existing) = fs::read(&final_path) {
            if !existing.is_empty() && existing == data {
                return Ok(());
            }
        }
    }

    let tmp_path = dir.join(format!(".{}.{}.tmp", filename, Uuid::new_v4()));
    let result = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create cover file: {}", e))?;
        file.write_all(data)
            .map_err(|e| format!("Failed to write cover: {}", e))?;
        drop(file);
        fs::rename(&tmp_path, &final_path).map_err(|e| format!("Failed to commit cover: {}", e))
    })();

    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

fn write_content_addressed_atomic(dir: &Path, filename: &str, data: &[u8]) -> Result<(), String> {
    write_atomic_impl(dir, filename, data, true)
}

#[cfg(test)]
fn write_atomic(dir: &Path, filename: &str, data: &[u8]) -> Result<(), String> {
    write_atomic_impl(dir, filename, data, false)
}

struct CoverEntry {
    path: PathBuf,
    name: String,
    size: u64,
    mtime: SystemTime,
}

/// 枚举目录下可由本缓存管理的普通封面文件：`.jpg` 普通文件，跳过点开头的临时文件与子目录。
fn collect_cover_entries(dir: &Path) -> Vec<CoverEntry> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || !name.ends_with(".jpg") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(mtime) = meta.modified() else {
            continue;
        };
        out.push(CoverEntry {
            path: entry.path(),
            name,
            size: meta.len(),
            mtime,
        });
    }
    out
}

/// 目录内封面文件统计（只按磁盘文件大小估算，不查曲库）。
fn stats_in_dir(dir: &Path) -> CoverCacheStats {
    let files = collect_cover_entries(dir);
    CoverCacheStats {
        file_count: files.len(),
        total_bytes: files.iter().map(|f| f.size).sum(),
    }
}

/// 读取封面原图磁盘缓存统计。
pub fn cover_cache_stats() -> Result<CoverCacheStats, String> {
    let dir = get_covers_dir()?;
    Ok(stats_in_dir(&dir))
}

/// 预算淘汰：超预算时按 mtime 最旧优先删除。
///
/// 保护策略：刚写入的文件（`protected`）、列表中最新的文件、以及当前仍被 DB 引用的
/// 封面（[`REFERENCED_COVERS`] 快照）都不删；临时文件 / 子目录 / 非 `.jpg` 条目不参与。
/// 如果所有剩余文件都被保护而仍超预算，保留文件（宁可超出预算也不破坏正在使用的封面）。
/// mtime 取修改时间（macOS atime 不可靠，不作为淘汰依据）。
fn enforce_budget_in_dir(dir: &Path, budget: u64, protected: Option<&str>) -> usize {
    let referenced: Option<HashSet<String>> = REFERENCED_COVERS.lock().ok().map(|g| g.clone());
    enforce_budget_in_dir_with_protection(dir, budget, protected, referenced.as_ref())
}

fn enforce_budget_in_dir_with_protection(
    dir: &Path,
    budget: u64,
    protected: Option<&str>,
    referenced: Option<&HashSet<String>>,
) -> usize {
    let mut files = collect_cover_entries(dir);
    if files.is_empty() {
        return 0;
    }
    let mut total: u64 = files.iter().map(|f| f.size).sum();
    if total <= budget {
        return 0;
    }
    files.sort_by_key(|f| f.mtime);
    let newest = files.len() - 1;
    let mut removed = 0usize;
    for (idx, entry) in files.iter().enumerate() {
        if total <= budget {
            break;
        }
        if idx == newest || protected == Some(&entry.name) {
            continue;
        }
        if referenced.is_some_and(|names| names.contains(&entry.name)) {
            continue;
        }
        if fs::remove_file(&entry.path).is_ok() {
            total = total.saturating_sub(entry.size);
            removed += 1;
        }
    }
    if total > budget {
        debug!(
            "Cover cache still above budget after eviction: {} > {} bytes (protected/referenced files kept)",
            total, budget
        );
    }
    removed
}

/// 对指定封面目录执行当前生效预算淘汰（调用方必须已刷新引用快照或刚登记新 token）。
fn enforce_budget_for_dir(dir: &Path) -> usize {
    let budget = COVER_CACHE_BUDGET_BYTES.load(Ordering::Relaxed);
    let removed = enforce_budget_in_dir(dir, budget, None);
    if removed > 0 {
        info!(
            "Cover cache exceeded budget {} MB, evicted {} unreferenced file(s)",
            budget / (1024 * 1024),
            removed
        );
    }
    removed
}

/// 单张封面落库后的轻量预算检查：每写入 64 张才执行一次目录扫描淘汰。
///
/// 逐张提取（专辑/歌手网格按需补封面）时，每次都对整个 covers 目录 read_dir +
/// 统计会拖慢首屏；预算在扫描/刷新/批量命令收尾仍会完整执行，这里只做低频兜底。
pub fn note_cover_cache_write() {
    static COVER_BUDGET_WRITE_COUNTER: AtomicU64 = AtomicU64::new(0);
    let count = COVER_BUDGET_WRITE_COUNTER.fetch_add(1, Ordering::Relaxed) + 1;
    if count.is_multiple_of(64) {
        enforce_cover_cache_budget();
    }
}

/// 对默认封面目录执行当前生效预算淘汰（扫描结束 / 入库后刷新引用快照再调用）。
pub fn enforce_cover_cache_budget() -> usize {
    let dir = match get_covers_dir() {
        Ok(dir) => dir,
        Err(e) => {
            warn!("enforce_cover_cache_budget: {}", e);
            return 0;
        }
    };
    enforce_budget_for_dir(&dir)
}

/// 合法缓存封面允许 JPEG 与 PNG：历史版本曾把内嵌/同目录 PNG 原样存成 `.jpg`，
/// 读取侧必须继续接受它们，否则会被当成坏文件删除并触发「提取→写盘→再删除」循环。
fn is_valid_png_bytes(bytes: &[u8]) -> bool {
    const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    const PNG_IEND: [u8; 12] = [
        0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];
    bytes.len() >= 20 && bytes.starts_with(&PNG_SIGNATURE) && bytes.ends_with(&PNG_IEND)
}

pub(crate) fn is_valid_cover_bytes(bytes: &[u8]) -> bool {
    crate::thumbnail::is_valid_jpeg_bytes(bytes) || is_valid_png_bytes(bytes)
}

/// 新写入的封面统一规范化为 JPEG：PNG 先解码转码成 JPEG（质量 90），
/// 其余非 PNG 字节（测试桩 / 未知格式）保持原样，交由读取侧校验处理。
pub(crate) fn normalize_cover_bytes(data: &[u8]) -> Vec<u8> {
    if crate::thumbnail::is_valid_jpeg_bytes(data) || !is_valid_png_bytes(data) {
        return data.to_vec();
    }
    let mut reader = match image::ImageReader::new(Cursor::new(data)).with_guessed_format() {
        Ok(reader) => reader,
        Err(_) => return data.to_vec(),
    };
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let Ok(img) = reader.decode() else {
        return data.to_vec();
    };
    crate::thumbnail::encode_jpeg(&img.to_rgb8(), 90).unwrap_or_else(|_| data.to_vec())
}

/// 把嵌入封面存为按「歌曲路径 + 图片内容」命名的缓存文件。
///
/// 文件名携带内容哈希（不再使用源文件 mtime）：即使音频文件 mtime 未变，
/// 只修改内嵌封面（例如重新打标签后刷新元数据）也会得到新的 token，避免
/// `write_atomic` 复用旧文件导致刷新后仍显示旧封面。旧 token 由刷新路径回收。
/// 写入前统一把 PNG 转码为 JPEG，避免 `.jpg` 缓存里混入 PNG 触发读取侧校验删除循环。
pub fn save_cover_for_song(song_path: &str, data: &[u8]) -> Result<String, String> {
    let dir = get_covers_dir()?;
    let normalized = normalize_and_validate_cover(data)?;
    let token = save_cover_for_song_normalized_in_dir(&dir, song_path, &normalized)?;
    // 同步一份到主音乐文件夹的持久化资料目录；已存在的资料库封面视为权威，不覆盖。
    // 复用同一份已规范化字节，避免 PNG→JPEG 在缓存与资料目录各转码一次。
    if let Err(e) = write_durable_cover_normalized_for_song(song_path, &normalized, false) {
        debug!("Failed to write durable cover for {}: {}", song_path, e);
    }
    Ok(token)
}

fn normalize_and_validate_cover(data: &[u8]) -> Result<Vec<u8>, String> {
    if data.is_empty() {
        return Err("Empty cover data".to_string());
    }
    Ok(normalize_cover_bytes(data))
}

fn durable_cover_path_for_song(song_path: &str) -> Option<PathBuf> {
    let root = crate::library_data::active_primary_root()?;
    crate::library_data::album_cover_path_for_song(&root, song_path)
}

/// 写入持久化封面路径；`overwrite = false` 时保留已有且有效的资料库封面，
/// 已存在的空文件/损坏文件允许覆盖自愈。
fn write_durable_cover_normalized_at_path(
    path: &Path,
    normalized: &[u8],
    overwrite: bool,
) -> Result<bool, String> {
    if path.exists() && !overwrite {
        let existing_valid = fs::read(path)
            .ok()
            .is_some_and(|existing| is_valid_cover_bytes(&existing));
        if existing_valid {
            return Ok(false);
        }
    }
    if !is_valid_cover_bytes(normalized) {
        return Err("Invalid cover image data".to_string());
    }
    crate::library_data::write_bytes_atomic(path, normalized)?;
    Ok(true)
}

fn write_durable_cover_at_path(path: &Path, data: &[u8], overwrite: bool) -> Result<bool, String> {
    let normalized = normalize_cover_bytes(data);
    write_durable_cover_normalized_at_path(path, &normalized, overwrite)
}

fn write_durable_cover_normalized_for_song(
    song_path: &str,
    normalized: &[u8],
    overwrite: bool,
) -> Result<bool, String> {
    let Some(path) = durable_cover_path_for_song(song_path) else {
        return Ok(false);
    };
    write_durable_cover_normalized_at_path(&path, normalized, overwrite)
}

/// 写入主音乐文件夹的持久化专辑封面（`JlocalData/album_covers/<相对路径>.jpg`）。
///
/// `overwrite = false` 时保留已有且有效的资料库封面（用户 / JfixMusic 放入的封面优先）；
/// 已存在的空文件 / 损坏文件不视为有效权威，允许覆盖以自愈。
pub(crate) fn write_durable_cover_for_song(
    song_path: &str,
    data: &[u8],
    overwrite: bool,
) -> Result<bool, String> {
    let Some(path) = durable_cover_path_for_song(song_path) else {
        return Ok(false);
    };
    write_durable_cover_at_path(&path, data, overwrite)
}

fn save_cover_for_song_normalized_in_dir(
    dir: &Path,
    song_path: &str,
    normalized: &[u8],
) -> Result<String, String> {
    if normalized.is_empty() {
        return Err("Empty cover data".to_string());
    }
    let filename = format!("{}_{}.jpg", path_hash(song_path), data_hash(normalized));
    write_content_addressed_atomic(dir, &filename, normalized)?;
    // 不在保存瞬间做预算淘汰：扫描/刷新/批量补封面时，DB 引用快照尚未包含本批新
    // token，立即淘汰会把同批刚写入的封面当孤儿删掉。预算淘汰统一放到 DB 入库并刷新
    // 引用快照之后（scan_and_persist / refresh / 命令 / 迁移收尾）执行。
    Ok(format!("{}{}", COVER_TOKEN_PREFIX, filename))
}

pub(crate) fn save_cover_for_song_in_dir(
    dir: &Path,
    song_path: &str,
    data: &[u8],
) -> Result<String, String> {
    let normalized = normalize_and_validate_cover(data)?;
    save_cover_for_song_normalized_in_dir(dir, song_path, &normalized)
}

/// 把同目录封面存为「按内容去重」的共享文件。
///
/// `folder.jpg` / `cover.jpg` 会被同一专辑的多首歌复用，按内容哈希命名可避免
/// 为每首歌复制一份相同图片。
fn save_shared_cover_normalized_in_dir(dir: &Path, normalized: &[u8]) -> Result<String, String> {
    if normalized.is_empty() {
        return Err("Empty cover data".to_string());
    }
    let filename = format!("shared_{}.jpg", data_hash(normalized));
    write_content_addressed_atomic(dir, &filename, normalized)?;
    // 同 save_cover_for_song_in_dir：延迟到 DB 入库后统一做预算淘汰。
    Ok(format!("{}{}", COVER_TOKEN_PREFIX, filename))
}

#[cfg(test)]
fn save_shared_cover_in_dir(dir: &Path, data: &[u8]) -> Result<String, String> {
    let normalized = normalize_and_validate_cover(data)?;
    save_shared_cover_normalized_in_dir(dir, &normalized)
}

/// 同目录封面（cover.jpg/folder.jpg）按内容哈希落盘，多个歌曲共享同一文件。
/// 同目录/同专辑共享封面：缓存仍按内容去重，同时为当前歌曲写一份持久化专辑封面。
pub fn save_shared_cover_from_base64_for_song(
    song_path: &str,
    cover_base64: &str,
) -> Result<String, String> {
    let data = STANDARD
        .decode(cover_base64)
        .map_err(|e| format!("Invalid cover base64: {}", e))?;
    let dir = get_covers_dir()?;
    let normalized = normalize_and_validate_cover(&data)?;
    let token = save_shared_cover_normalized_in_dir(&dir, &normalized)?;
    if let Err(e) = write_durable_cover_normalized_for_song(song_path, &normalized, false) {
        debug!(
            "Failed to write durable shared cover for {}: {}",
            song_path, e
        );
    }
    Ok(token)
}

/// 同目录共享封面批量写入：同一目录封面只归一化/落盘一次，供同批多首歌曲复用 token，
/// 并为每个成功歌曲路径写持久化专辑封面。用于后台批量补封面，避免 N 首歌重复解码大封面。
pub fn save_shared_cover_from_bytes_for_songs(
    song_paths: &[String],
    data: &[u8],
) -> Result<String, String> {
    let dir = get_covers_dir()?;
    let normalized = normalize_and_validate_cover(data)?;
    let token = save_shared_cover_normalized_in_dir(&dir, &normalized)?;
    for song_path in song_paths {
        if let Err(e) = write_durable_cover_normalized_for_song(song_path, &normalized, false) {
            debug!(
                "Failed to write durable shared cover for {}: {}",
                song_path, e
            );
        }
    }
    Ok(token)
}

/// 读取 DB 中的封面值（只接受 `file:` token）为原始字节。
///
/// `file:` token 读取时校验非空与 JPEG（SOI+EOI）或 PNG 结构；空/截断/损坏的缓存
/// 文件会删除并返回 None，让上层重新提取封面并写回新 token。
pub fn read_cover_bytes(value: &str) -> Option<Vec<u8>> {
    let dir = get_covers_dir().ok()?;
    read_cover_bytes_in_dir(value, &dir)
}

pub(crate) fn read_durable_cover_bytes_for_song_in_primary(
    primary: &Path,
    song_path: &str,
) -> Option<Vec<u8>> {
    let durable_path = crate::library_data::album_cover_path_for_song(primary, song_path)?;
    let bytes = fs::read(&durable_path).ok()?;
    if is_valid_cover_bytes(&bytes) {
        Some(bytes)
    } else {
        debug!(
            "Invalid durable cover file {:?} (len={})",
            durable_path,
            bytes.len()
        );
        None
    }
}

/// 读取资料目录权威封面并写入应用缓存，返回 `(file: token, 归一化字节)`。
/// 供 DB 无封面时的运行时入口优先补齐权威封面，而不是先走内嵌/目录/同专辑回退。
pub(crate) fn import_durable_cover_for_song_in_dir(
    cache_dir: &Path,
    primary: &Path,
    song_path: &str,
) -> Result<Option<(String, Vec<u8>)>, String> {
    let Some(bytes) = read_durable_cover_bytes_for_song_in_primary(primary, song_path) else {
        return Ok(None);
    };
    let normalized = normalize_cover_bytes(&bytes);
    let token = save_cover_for_song_in_dir(cache_dir, song_path, &normalized)?;
    Ok(Some((token, normalized)))
}

/// 运行时入口版本：使用当前主音乐文件夹与默认封面缓存目录。
pub(crate) fn import_durable_cover_for_song(
    song_path: &str,
) -> Result<Option<(String, Vec<u8>)>, String> {
    let Some(root) = crate::library_data::active_primary_root() else {
        return Ok(None);
    };
    let cache_dir = get_covers_dir()?;
    import_durable_cover_for_song_in_dir(&cache_dir, &root, song_path)
}

/// 按歌曲路径读取封面：优先应用缓存，缺失时回退到持久化资料目录的专辑封面。
///
/// 用于已知道歌曲路径的读取链路（缩略图 / 播放器封面 / 批量封面），
/// 让应用缓存被清理后仍能从 `JlocalData/album_covers/` 恢复显示。
pub(crate) fn read_cover_bytes_for_song(value: &str, song_path: &str) -> Option<Vec<u8>> {
    if let Some(bytes) = read_cover_bytes(value) {
        return Some(bytes);
    }
    let root = crate::library_data::active_primary_root()?;
    read_durable_cover_bytes_for_song_in_primary(&root, song_path)
}

pub(crate) fn read_cover_bytes_in_dir(value: &str, dir: &Path) -> Option<Vec<u8>> {
    let name = value.strip_prefix(COVER_TOKEN_PREFIX)?;
    if !is_safe_filename(name) {
        debug!("Rejected unsafe cover token: {}", name);
        return None;
    }
    let path = dir.join(name);
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(e) => {
            debug!("Failed to read cover file {}: {}", name, e);
            return None;
        }
    };
    if is_valid_cover_bytes(&bytes) {
        return Some(bytes);
    }
    debug!(
        "Invalid cached cover {} (len={}), removing for re-extraction",
        name,
        bytes.len()
    );
    if let Err(e) = fs::remove_file(&path) {
        if e.kind() != std::io::ErrorKind::NotFound {
            warn!("Failed to remove invalid cover file {}: {}", name, e);
        }
    }
    None
}

/// 清理不再被任何歌曲引用的封面文件。
///
/// **调用方必须只在成功读出曲库 token 列表后调用**：空列表表示曲库确实为空，
/// 此时超过保护期的封面都应按孤儿回收；取数失败时调用方（`scanner`）已单独
/// warn 跳过，不能用空列表冒充失败。只删除超过 [`ORPHAN_MIN_AGE`] 的文件，
/// 避免与「刚写入、DB 尚未更新」的并发路径竞争。
pub fn cleanup_orphan_covers(valid_tokens: &[String]) -> usize {
    // 成功读到的 token 列表同时作为引用保护快照：即使清理尚未结束，后续预算淘汰
    // 也不会删掉 DB 仍引用的封面。
    set_referenced_cover_tokens(valid_tokens);
    let dir = match get_covers_dir() {
        Ok(d) => d,
        Err(e) => {
            warn!("cleanup_orphan_covers: {}", e);
            return 0;
        }
    };
    let removed = cleanup_orphan_covers_in_dir(&dir, valid_tokens, ORPHAN_MIN_AGE);
    if removed > 0 {
        info!("Removed {} orphan cover file(s)", removed);
    }
    removed
}

fn cleanup_orphan_covers_in_dir(dir: &Path, valid_tokens: &[String], min_age: Duration) -> usize {
    let valid: HashSet<&str> = valid_tokens
        .iter()
        .filter_map(|v| v.strip_prefix(COVER_TOKEN_PREFIX))
        .filter(|name| is_safe_filename(name))
        .collect();

    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) => {
            warn!("cleanup_orphan_covers: {}", e);
            return 0;
        }
    };

    let now = SystemTime::now();
    let mut removed = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.ends_with(".jpg") || name.starts_with('.') || valid.contains(name.as_str()) {
            continue;
        }
        // 无法判断年龄时保守保留
        let old_enough = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| now.duration_since(t).ok())
            .is_some_and(|age| age >= min_age);
        if !old_enough {
            continue;
        }
        if fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }

    removed
}

/// 刷新元数据后立即回收「被替换掉的旧封面文件」。
///
/// 只删除出现在刷新前快照里、刷新后已不再被任何歌曲引用的 `file:` token；
/// 与 [`cleanup_orphan_covers`] 的 1 小时保护期不同，这里删除的是本次刷新
/// 刚刚替换下来的旧 token，不存在「刚写入但 DB 尚未更新」的竞态。
pub fn cleanup_replaced_covers(old_tokens: &[String], current_tokens: &[String]) -> usize {
    set_referenced_cover_tokens(current_tokens);
    if old_tokens.is_empty() {
        return 0;
    }
    let Ok(dir) = get_covers_dir() else {
        return 0;
    };
    cleanup_replaced_covers_in_dir(&dir, old_tokens, current_tokens)
}

fn cleanup_replaced_covers_in_dir(
    dir: &Path,
    old_tokens: &[String],
    current_tokens: &[String],
) -> usize {
    let current: HashSet<&str> = current_tokens.iter().map(String::as_str).collect();
    let mut seen: HashSet<&str> = HashSet::new();
    let mut removed = 0usize;
    for token in old_tokens {
        let token = token.as_str();
        if current.contains(token) || !seen.insert(token) {
            continue;
        }
        let Some(name) = token.strip_prefix(COVER_TOKEN_PREFIX) else {
            continue;
        };
        if !is_safe_filename(name) || !name.ends_with(".jpg") || name.starts_with('.') {
            continue;
        }
        if fs::remove_file(dir.join(name)).is_ok() {
            removed += 1;
        }
    }
    removed
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 满足 SOI+EOI 结构校验的最小封面字节（仅用于缓存读取测试，不参与真实解码）。
    fn valid_cover_bytes(tag: u8) -> Vec<u8> {
        vec![0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, tag, 0xFF, 0xD9]
    }

    #[test]
    fn import_durable_cover_reads_authoritative_file_into_cache() {
        let tmp = tempfile::TempDir::new().unwrap();
        let primary = tmp.path().join("library");
        let cache_dir = tmp.path().join("cache");
        fs::create_dir_all(&cache_dir).unwrap();
        let song = primary.join("歌手").join("专辑").join("song.flac");
        fs::create_dir_all(song.parent().unwrap()).unwrap();
        fs::write(&song, b"audio").unwrap();
        let song_str = song.to_string_lossy().to_string();

        let cover = valid_cover_bytes(7);
        let durable = crate::library_data::album_cover_path_for_song(&primary, &song_str).unwrap();
        crate::library_data::write_bytes_atomic(&durable, &cover).unwrap();

        let (token, bytes) = import_durable_cover_for_song_in_dir(&cache_dir, &primary, &song_str)
            .unwrap()
            .expect("durable cover should be imported");
        assert!(token.starts_with(COVER_TOKEN_PREFIX));
        assert_eq!(bytes, cover);
        assert_eq!(
            read_cover_bytes_in_dir(&token, &cache_dir).as_deref(),
            Some(cover.as_slice())
        );

        // 资料目录没有封面时返回 None，由调用方继续走内嵌/目录/同专辑回退
        let other_song = primary.join("歌手").join("专辑").join("other.flac");
        let other_str = other_song.to_string_lossy().to_string();
        assert_eq!(
            import_durable_cover_for_song_in_dir(&cache_dir, &primary, &other_str),
            Ok(None)
        );
    }

    #[test]
    fn durable_write_preserves_valid_but_heals_invalid_existing_file() {
        let dir = tempfile::TempDir::new().unwrap();
        let durable = dir.path().join("cover.jpg");
        let valid_a = valid_cover_bytes(1);
        let valid_b = valid_cover_bytes(2);

        // 缺失 → 写入
        assert_eq!(
            write_durable_cover_at_path(&durable, &valid_a, false),
            Ok(true)
        );
        assert_eq!(fs::read(&durable).unwrap(), valid_a);

        // 已有有效文件 + overwrite=false → 保留权威文件
        assert_eq!(
            write_durable_cover_at_path(&durable, &valid_b, false),
            Ok(false)
        );
        assert_eq!(fs::read(&durable).unwrap(), valid_a);

        // 已有空/损坏文件不视为有效权威 → 允许覆盖自愈
        for invalid in [b"".as_slice(), b"corrupt".as_slice()] {
            fs::write(&durable, invalid).unwrap();
            assert_eq!(
                write_durable_cover_at_path(&durable, &valid_b, false),
                Ok(true)
            );
            assert_eq!(fs::read(&durable).unwrap(), valid_b);
        }
    }

    #[test]
    fn rejects_path_traversal_token() {
        assert!(read_cover_bytes("file:../../etc/passwd").is_none());
        assert!(read_cover_bytes("file:a/b.jpg").is_none());
    }

    #[test]
    fn atomic_write_reuses_identical_and_rewrites_different_content() {
        let dir = tempfile::TempDir::new().unwrap();
        write_atomic(dir.path(), "cover.jpg", b"one").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"one");
        // 同名同内容复用：不产生额外临时文件
        write_atomic(dir.path(), "cover.jpg", b"one").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"one");
        // 同名但内容不一致（损坏 / 旧内容）：覆盖重写，不能永久复用坏文件
        write_atomic(dir.path(), "cover.jpg", b"two").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"two");
    }

    #[test]
    fn corrupt_existing_cover_is_rewritten() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("cover.jpg"), b"not-a-valid-jpeg").unwrap();
        write_atomic(dir.path(), "cover.jpg", b"good-cover-bytes").unwrap();
        assert_eq!(
            fs::read(dir.path().join("cover.jpg")).unwrap(),
            b"good-cover-bytes"
        );
    }

    #[test]
    fn content_addressed_write_reuses_same_len_without_reading_content() {
        let dir = tempfile::TempDir::new().unwrap();
        let target = dir.path().join("hash_named.jpg");
        fs::write(&target, b"aaaa").unwrap();

        // 内容寻址文件名下同名即同内容：同长度直接 stat 复用，不读取整文件比较；
        // 这里写入不同内容但相同长度，若实现仍做整文件比较会覆盖成 "bbbb"。
        write_content_addressed_atomic(dir.path(), "hash_named.jpg", b"bbbb").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"aaaa");

        // 长度不一致（截断/损坏）仍必须重写。
        write_content_addressed_atomic(dir.path(), "hash_named.jpg", b"cc").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"cc");

        // 0 字节历史坏文件同样重写。
        fs::write(&target, b"").unwrap();
        write_content_addressed_atomic(dir.path(), "hash_named.jpg", b"dd").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"dd");
    }

    #[test]
    fn save_for_song_roundtrip_in_temp_dir() {
        let dir = tempfile::TempDir::new().unwrap();
        let song = dir.path().join("song.mp3");
        fs::write(&song, b"audio").unwrap();
        let cover1 = valid_cover_bytes(1);
        let cover2 = valid_cover_bytes(2);

        let token =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), &cover1).unwrap();
        assert!(token.starts_with(COVER_TOKEN_PREFIX));
        assert_eq!(
            read_cover_bytes_in_dir(&token, dir.path()).as_deref(),
            Some(cover1.as_slice())
        );

        // 同一张封面重复保存复用同一个内容寻址文件
        let token_same =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), &cover1).unwrap();
        assert_eq!(token, token_same);

        // 源文件 mtime 未变但封面内容变化：必须生成新 token 并写入新内容，
        // 不能被 write_atomic 的「已存在即 Ok」挡住而继续显示旧封面。
        let token2 =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), &cover2).unwrap();
        assert_ne!(token, token2);
        assert_eq!(
            read_cover_bytes_in_dir(&token2, dir.path()).as_deref(),
            Some(cover2.as_slice())
        );

        // 刷新路径用新旧 token 快照回收被替换的旧封面
        assert!(dir
            .path()
            .join(token.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
        assert_eq!(
            cleanup_replaced_covers_in_dir(
                dir.path(),
                std::slice::from_ref(&token),
                std::slice::from_ref(&token2),
            ),
            1
        );
        assert!(!dir
            .path()
            .join(token.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
        assert!(dir
            .path()
            .join(token2.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
    }

    #[test]
    fn cleanup_replaced_covers_keeps_still_referenced_and_unsafe_tokens() {
        let dir = tempfile::TempDir::new().unwrap();
        let a = save_shared_cover_in_dir(dir.path(), b"a").unwrap();
        let b = save_shared_cover_in_dir(dir.path(), b"b").unwrap();
        let unsafe_token = "file:../escape.jpg".to_string();
        let removed = cleanup_replaced_covers_in_dir(
            dir.path(),
            &[a.clone(), b.clone(), unsafe_token],
            std::slice::from_ref(&b),
        );
        assert_eq!(removed, 1);
        assert!(!dir
            .path()
            .join(a.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
        assert!(dir
            .path()
            .join(b.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
    }

    #[test]
    fn shared_cover_dedupes_by_content() {
        let dir = tempfile::TempDir::new().unwrap();
        let data = valid_cover_bytes(3);
        let a = save_shared_cover_in_dir(dir.path(), &data).unwrap();
        let b = save_shared_cover_in_dir(dir.path(), &data).unwrap();
        assert_eq!(a, b);
        assert_eq!(
            read_cover_bytes_in_dir(&a, dir.path()).as_deref(),
            Some(data.as_slice())
        );
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn new_png_cover_is_saved_as_jpeg() {
        let dir = tempfile::TempDir::new().unwrap();
        let img = image::RgbImage::from_fn(16, 16, |x, y| {
            image::Rgb([(x * 16) as u8, (y * 16) as u8, 90])
        });
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();

        // 新写入的 PNG 封面应转码为 JPEG 落盘（文件名仍以 .jpg 结尾且校验通过）。
        let saved = save_shared_cover_in_dir(dir.path(), &png).unwrap();
        let saved_bytes = read_cover_bytes_in_dir(&saved, dir.path()).unwrap();
        assert!(crate::thumbnail::is_valid_jpeg_bytes(&saved_bytes));
        assert!(!is_valid_png_bytes(&saved_bytes));
    }

    #[test]
    fn corrupt_cached_cover_is_removed_and_reextracted() {
        let dir = tempfile::TempDir::new().unwrap();

        // 0 字节、截断、明显非 JPEG：读取都返回 None，且坏文件被删除以触发重新提取。
        for (name, bytes) in [
            ("zero.jpg", &b""[..]),
            ("truncated.jpg", &[0xFF, 0xD8, 0xFF, 0xE0][..]),
            ("bad.jpg", &b"not-a-jpeg"[..]),
        ] {
            let path = dir.path().join(name);
            fs::write(&path, bytes).unwrap();
            let token = format!("{COVER_TOKEN_PREFIX}{name}");
            assert!(
                read_cover_bytes_in_dir(&token, dir.path()).is_none(),
                "{name} 不应再返回坏数据"
            );
            assert!(!path.exists(), "{name} 损坏缓存应被删除");
            assert!(
                read_cover_bytes_in_dir(&token, dir.path()).is_none(),
                "{name} 删除后再次读取仍应为 None"
            );
        }

        // 合法 JPEG 结构缓存保留并正常返回。
        let valid = valid_cover_bytes(7);
        let valid_path = dir.path().join("valid.jpg");
        fs::write(&valid_path, &valid).unwrap();
        assert_eq!(
            read_cover_bytes_in_dir("file:valid.jpg", dir.path()).as_deref(),
            Some(valid.as_slice())
        );
        assert!(valid_path.exists());

        // 模拟封面提取/写回链路：保存后被截断的缓存删除，重新提取新封面后恢复正常。
        let song = dir.path().join("song.mp3");
        fs::write(&song, b"audio").unwrap();
        let first = valid_cover_bytes(1);
        let first_token =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), &first).unwrap();
        let first_name = first_token.strip_prefix(COVER_TOKEN_PREFIX).unwrap();
        fs::write(dir.path().join(first_name), [0xFF, 0xD8]).unwrap();
        assert!(read_cover_bytes_in_dir(&first_token, dir.path()).is_none());
        assert!(!dir.path().join(first_name).exists());

        let replacement = valid_cover_bytes(2);
        let second_token =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), &replacement).unwrap();
        assert_eq!(
            read_cover_bytes_in_dir(&second_token, dir.path()).as_deref(),
            Some(replacement.as_slice())
        );
    }

    #[test]
    fn cleanup_removes_only_unreferenced_old_files() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("keep.jpg"), b"keep").unwrap();
        fs::write(dir.path().join("drop.jpg"), b"drop").unwrap();

        let valid = vec!["file:keep.jpg".to_string()];
        let removed = cleanup_orphan_covers_in_dir(dir.path(), &valid, Duration::ZERO);

        assert_eq!(removed, 1);
        assert!(dir.path().join("keep.jpg").exists());
        assert!(!dir.path().join("drop.jpg").exists());

        // 空曲库（成功取到 0 个 token）应回收所有超过保护期的孤儿封面，
        // 不能因为 empty 直接跳过；调用方取数失败由 scanner 分支保证不调用。
        assert_eq!(
            cleanup_orphan_covers_in_dir(dir.path(), &[], Duration::ZERO),
            1
        );
        assert!(!dir.path().join("keep.jpg").exists());
    }

    #[test]
    fn cleanup_empty_library_keeps_fresh_files_within_min_age() {
        let dir = tempfile::TempDir::new().unwrap();
        let fresh = dir.path().join("fresh.jpg");
        fs::write(&fresh, b"new").unwrap();
        // 刚写入的封面还未超过保护期，空曲库清理也不得删除
        assert_eq!(
            cleanup_orphan_covers_in_dir(dir.path(), &[], Duration::from_secs(3600)),
            0
        );
        assert!(fresh.exists());
    }

    fn set_mtime_minute(path: &Path, minute: u32) {
        let _ = std::process::Command::new("touch")
            .args(["-t", &format!("1970010100{:02}", minute)])
            .arg(path)
            .status();
    }

    #[test]
    fn cover_cache_stats_serializes_camel_case_for_frontend() {
        let value = serde_json::to_value(CoverCacheStats {
            file_count: 3,
            total_bytes: 2048,
        })
        .unwrap();
        assert_eq!(value["fileCount"], 3);
        assert_eq!(value["totalBytes"], 2048);
    }

    #[test]
    fn cover_cache_stats_count_and_bytes() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("a.jpg"), vec![0u8; 10]).unwrap();
        fs::write(dir.path().join("b.jpg"), vec![0u8; 20]).unwrap();
        fs::write(dir.path().join("note.txt"), b"x").unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();

        let stats = stats_in_dir(dir.path());
        assert_eq!(stats.file_count, 2);
        assert_eq!(stats.total_bytes, 30);
    }

    #[test]
    fn budget_evicts_oldest_keeps_newest_and_protected() {
        let dir = tempfile::TempDir::new().unwrap();
        let old = dir.path().join("old.jpg");
        let mid = dir.path().join("mid.jpg");
        let new = dir.path().join("new.jpg");
        fs::write(&old, vec![0u8; 100]).unwrap();
        fs::write(&mid, vec![0u8; 100]).unwrap();
        fs::write(&new, vec![0u8; 100]).unwrap();
        set_mtime_minute(&old, 1);
        set_mtime_minute(&mid, 2);
        set_mtime_minute(&new, 3);

        let removed = enforce_budget_in_dir(dir.path(), 200, Some("new.jpg"));
        assert_eq!(removed, 1);
        assert!(!old.exists());
        assert!(mid.exists());
        assert!(new.exists());
    }

    #[test]
    fn keeps_newest_even_when_over_budget() {
        let dir = tempfile::TempDir::new().unwrap();
        let old = dir.path().join("old.jpg");
        let big = dir.path().join("big.jpg");
        fs::write(&old, vec![0u8; 10]).unwrap();
        fs::write(&big, vec![0u8; 1000]).unwrap();
        set_mtime_minute(&old, 1);
        set_mtime_minute(&big, 2);

        let _ = enforce_budget_in_dir(dir.path(), 500, Some("big.jpg"));
        assert!(big.exists());
    }

    #[test]
    fn ignores_temp_files_subdirs_and_non_jpg() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("a.jpg"), vec![0u8; 10]).unwrap();
        fs::write(dir.path().join(".abc.tmp"), b"tmp").unwrap();
        fs::write(dir.path().join("note.txt"), b"x").unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();
        fs::write(dir.path().join("sub/deep.jpg"), b"x").unwrap();

        let stats = stats_in_dir(dir.path());
        assert_eq!(stats.file_count, 1);
        assert_eq!(stats.total_bytes, 10);

        let removed = enforce_budget_in_dir(dir.path(), 0, None);
        assert_eq!(removed, 0);
        assert!(dir.path().join("a.jpg").exists());
    }

    #[test]
    fn empty_existing_cover_is_rewritten() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("cover.jpg"), b"").unwrap();
        write_atomic(dir.path(), "cover.jpg", b"fresh").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"fresh");
    }

    #[test]
    fn budget_scales_with_library_size_and_disk_free() {
        assert_eq!(
            cover_cache_budget_for_library(100, None),
            MIN_COVER_CACHE_BYTES
        );
        assert_eq!(
            cover_cache_budget_for_library(1024, None),
            384 * 1024 * 1024
        );
        assert_eq!(
            cover_cache_budget_for_library(10_000, None),
            MAX_COVER_CACHE_BYTES
        );
        assert_eq!(
            cover_cache_budget_for_library(0, None),
            DEFAULT_COVER_CACHE_BYTES
        );

        // 剩余空间 1 GB：最多使用 10%，低于曲库规模预算时以磁盘保护为准
        let one_gb = 1024 * 1024 * 1024;
        assert_eq!(
            cover_cache_budget_for_library(1024, Some(one_gb)),
            one_gb / DISK_FREE_BUDGET_DIVISOR
        );
        // 剩余空间充足时不放大上限，仍按曲库规模 / 硬上限
        assert_eq!(
            cover_cache_budget_for_library(1024, Some(100 * one_gb)),
            384 * 1024 * 1024
        );
        // 磁盘几乎占满时不强行保底到 192 MB
        assert_eq!(cover_cache_budget_for_library(1000, Some(0)), 0);
    }

    #[test]
    fn budget_eviction_preserves_referenced_covers() {
        let dir = tempfile::TempDir::new().unwrap();
        let referenced = dir.path().join("referenced.jpg");
        let unreferenced = dir.path().join("unreferenced.jpg");
        let newest = dir.path().join("newest.jpg");
        for path in [&referenced, &unreferenced, &newest] {
            fs::write(path, vec![0u8; 100]).unwrap();
        }
        set_mtime_minute(&referenced, 1);
        set_mtime_minute(&unreferenced, 2);
        set_mtime_minute(&newest, 3);

        let mut refs = HashSet::new();
        refs.insert("referenced.jpg".to_string());
        // 最旧的 referenced 受保护，应跳过它淘汰更晚的 unreferenced；
        // 淘汰后仍超预算（refs + newest 共 200 > 150）也不删被保护文件。
        let removed =
            enforce_budget_in_dir_with_protection(dir.path(), 150, Some("newest.jpg"), Some(&refs));
        assert_eq!(removed, 1);
        assert!(referenced.exists(), "DB 仍引用的封面不能被淘汰");
        assert!(!unreferenced.exists());
        assert!(newest.exists());
    }

    #[test]
    fn budget_eviction_keeps_all_when_every_cover_is_referenced() {
        let dir = tempfile::TempDir::new().unwrap();
        let a = dir.path().join("a.jpg");
        let b = dir.path().join("b.jpg");
        fs::write(&a, vec![0u8; 100]).unwrap();
        fs::write(&b, vec![0u8; 100]).unwrap();
        set_mtime_minute(&a, 1);
        set_mtime_minute(&b, 2);
        let refs: HashSet<String> = ["a.jpg", "b.jpg"].into_iter().map(str::to_string).collect();
        let removed = enforce_budget_in_dir_with_protection(dir.path(), 50, None, Some(&refs));
        assert_eq!(removed, 0);
        assert!(a.exists());
        assert!(b.exists());
    }

    #[test]
    fn scan_batch_keeps_new_covers_until_referenced_snapshot_then_evicts_old_orphans() {
        let dir = tempfile::TempDir::new().unwrap();
        let old_a = dir.path().join("old_a.jpg");
        let old_b = dir.path().join("old_b.jpg");
        fs::write(&old_a, vec![0u8; 100]).unwrap();
        fs::write(&old_b, vec![0u8; 100]).unwrap();
        set_mtime_minute(&old_a, 1);
        set_mtime_minute(&old_b, 2);

        // 模拟扫描/批量补封面：同一批写入多张新封面时，DB 引用快照还是上一轮，
        // 此时保存链路不能立即按预算淘汰，否则前面的新封面会被当孤儿删掉。
        let saved_a = save_cover_for_song_in_dir(dir.path(), "/music/a.mp3", &[1u8; 100]).unwrap();
        let saved_b = save_cover_for_song_in_dir(dir.path(), "/music/b.mp3", &[2u8; 100]).unwrap();
        let saved_shared = save_shared_cover_in_dir(dir.path(), &[3u8; 100]).unwrap();
        let new_names: Vec<String> = [saved_a.clone(), saved_b.clone(), saved_shared.clone()]
            .iter()
            .map(|token| token.strip_prefix(COVER_TOKEN_PREFIX).unwrap().to_string())
            .collect();
        for name in &new_names {
            assert!(
                dir.path().join(name).exists(),
                "同批写入的封面不应在入库前被预算淘汰: {}",
                name
            );
        }

        // 模拟 scan_and_persist 收尾：入库后读取完整 token 列表刷新引用保护，再做预算淘汰。
        let refs = referenced_names_from_tokens(&[saved_a, saved_b, saved_shared]);
        let removed = enforce_budget_in_dir_with_protection(dir.path(), 250, None, Some(&refs));
        assert_eq!(removed, 2, "应只淘汰两条旧孤儿封面");
        assert!(!old_a.exists());
        assert!(!old_b.exists());
        for name in &new_names {
            assert!(
                dir.path().join(name).exists(),
                "已被 DB 引用的本轮新封面必须保留: {}",
                name
            );
        }
    }

    #[test]
    fn cover_token_content_hash_groups_per_song_and_shared_tokens() {
        let path_hash = "a".repeat(32);
        let data_hash = "b".repeat(32);
        let per_song = format!("file:{path_hash}_{data_hash}.jpg");
        let shared = format!("file:shared_{data_hash}.jpg");
        assert_eq!(
            cover_token_content_hash(&per_song),
            Some(data_hash.as_str())
        );
        assert_eq!(cover_token_content_hash(&shared), Some(data_hash.as_str()));
        assert_eq!(cover_token_content_hash("not-a-file-token"), None);
        assert_eq!(cover_token_content_hash("file:plain.jpg"), None);
    }

    #[test]
    fn referenced_token_snapshot_only_accepts_safe_file_names() {
        let tokens = vec![
            "file:a.jpg".to_string(),
            "file:../escape.jpg".to_string(),
            "not-a-token".to_string(),
        ];
        let names = referenced_names_from_tokens(&tokens);
        assert!(names.contains("a.jpg"));
        assert!(!names.contains("../escape.jpg"));
        assert_eq!(names.len(), 1);
    }
}
