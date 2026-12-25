//! 封面文件缓存。
//!
//! 历史实现把每首歌的封面以 base64 存在 `songs.cover` 列里，大曲库下会让
//! SQLite 膨胀到数 GB，批量取封面时还会把整张原图读进内存。
//!
//! 现在改为：封面写入本地 `covers/` 目录，DB 的 `cover` 列只存 `file:{文件名}`
//! 这样的短 token。读取侧兼容旧数据（不以 `file:` 开头的值仍按 base64 解码），
//! 启动后由 [`migrate_legacy_covers`] 在后台把旧记录逐批迁移到文件。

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

use crate::database::Database;

/// DB 中「封面已落盘」的 token 前缀。旧数据是纯 base64，不带该前缀。
pub const COVER_TOKEN_PREFIX: &str = "file:";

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

/// 旧版封面文件命名：`{32位路径md5}_{源文件mtime毫秒}.jpg`。
///
/// 新版内容寻址命名是 `{32位路径md5}_{32位内容md5}.jpg` / `shared_{32位内容md5}.jpg`，
/// 第二段是 32 位十六进制，不会与旧版的 10–16 位纯数字 mtime 混淆。
/// 启动迁移只在文件名符合旧规则时触发，避免误改新 token。
fn is_legacy_mtime_cover_filename(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".jpg") else {
        return false;
    };
    let Some((hash, mtime)) = stem.split_once('_') else {
        return false;
    };
    hash.len() == 32
        && hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        && (10..=16).contains(&mtime.len())
        && mtime.bytes().all(|b| b.is_ascii_digit())
}

/// 原子写入：先写临时文件再 rename，避免进程中断后留下截断的封面。
/// 封面原图同样是可重新提取的派生缓存，写入不做逐文件 fsync（macOS 上
/// `sync_all` 会走 `F_FULLFSYNC`，每张 10–30ms）；读取侧校验损坏文件并自愈。
fn write_atomic(dir: &Path, filename: &str, data: &[u8]) -> Result<(), String> {
    if !is_safe_filename(filename) {
        return Err("Invalid cover filename".to_string());
    }
    let final_path = dir.join(filename);
    if final_path.exists() {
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

fn is_valid_cover_bytes(bytes: &[u8]) -> bool {
    crate::thumbnail::is_valid_jpeg_bytes(bytes) || is_valid_png_bytes(bytes)
}

/// 新写入的封面统一规范化为 JPEG：PNG 先解码转码成 JPEG（质量 90），
/// 其余非 PNG 字节（测试桩 / 未知格式）保持原样，交由读取侧校验处理。
fn normalize_cover_bytes(data: &[u8]) -> Vec<u8> {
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
    save_cover_for_song_in_dir(&dir, song_path, data)
}

fn save_cover_for_song_in_dir(dir: &Path, song_path: &str, data: &[u8]) -> Result<String, String> {
    if data.is_empty() {
        return Err("Empty cover data".to_string());
    }
    let normalized = normalize_cover_bytes(data);
    let filename = format!("{}_{}.jpg", path_hash(song_path), data_hash(&normalized));
    write_atomic(dir, &filename, &normalized)?;
    // 不在保存瞬间做预算淘汰：扫描/刷新/批量补封面时，DB 引用快照尚未包含本批新
    // token，立即淘汰会把同批刚写入的封面当孤儿删掉。预算淘汰统一放到 DB 入库并刷新
    // 引用快照之后（scan_and_persist / refresh / 命令 / 迁移收尾）执行。
    Ok(format!("{}{}", COVER_TOKEN_PREFIX, filename))
}

/// 把同目录封面存为「按内容去重」的共享文件。
///
/// `folder.jpg` / `cover.jpg` 会被同一专辑的多首歌复用，按内容哈希命名可避免
/// 为每首歌复制一份相同图片。
pub fn save_shared_cover(data: &[u8]) -> Result<String, String> {
    let dir = get_covers_dir()?;
    save_shared_cover_in_dir(&dir, data)
}

fn save_shared_cover_in_dir(dir: &Path, data: &[u8]) -> Result<String, String> {
    if data.is_empty() {
        return Err("Empty cover data".to_string());
    }
    let normalized = normalize_cover_bytes(data);
    let filename = format!("shared_{}.jpg", data_hash(&normalized));
    write_atomic(dir, &filename, &normalized)?;
    // 同 save_cover_for_song_in_dir：延迟到 DB 入库后统一做预算淘汰。
    Ok(format!("{}{}", COVER_TOKEN_PREFIX, filename))
}

pub fn save_cover_from_base64(song_path: &str, cover_base64: &str) -> Result<String, String> {
    let data = STANDARD
        .decode(cover_base64)
        .map_err(|e| format!("Invalid cover base64: {}", e))?;
    save_cover_for_song(song_path, &data)
}

/// 同目录封面（cover.jpg/folder.jpg）按内容哈希落盘，多个歌曲共享同一文件。
pub fn save_shared_cover_from_base64(cover_base64: &str) -> Result<String, String> {
    let data = STANDARD
        .decode(cover_base64)
        .map_err(|e| format!("Invalid cover base64: {}", e))?;
    save_shared_cover(&data)
}

pub fn is_file_token(value: &str) -> bool {
    value.starts_with(COVER_TOKEN_PREFIX)
}

/// 读取 DB 中的封面值（`file:` token 或旧 base64）为原始字节。
///
/// `file:` token 读取时校验非空与 JPEG（SOI+EOI）或 PNG 结构；空/截断/损坏的缓存
/// 文件会删除并返回 None，让上层重新提取封面并写回新 token，而不是一直返回坏数据。
/// 旧 base64 路径保持兼容不校验（由迁移流程处理）。
pub fn read_cover_bytes(value: &str) -> Option<Vec<u8>> {
    // 旧 base64 不需要访问缓存目录；只有 file: token 才解析目录，
    // 避免数据目录不可用时连历史封面也读不出来。
    if is_file_token(value) {
        let dir = get_covers_dir().ok()?;
        read_cover_bytes_in_dir(value, &dir)
    } else {
        STANDARD.decode(value).ok()
    }
}

fn read_cover_bytes_in_dir(value: &str, dir: &Path) -> Option<Vec<u8>> {
    if let Some(name) = value.strip_prefix(COVER_TOKEN_PREFIX) {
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
    } else {
        STANDARD.decode(value).ok()
    }
}

/// 读取封面并重新编码为 base64（兼容需要直接展示原图的调用方）。
pub fn read_cover_base64(value: &str) -> Option<String> {
    if is_file_token(value) {
        let bytes = read_cover_bytes(value)?;
        Some(STANDARD.encode(bytes))
    } else {
        Some(value.to_string())
    }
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

/// 把历史遗留的 base64 封面逐批迁移为文件 token。
///
/// 分批（每批 20 条）避免一次性把大量 base64 读进内存；迁移按内容哈希落盘，
/// 不依赖源文件是否存在（外置盘未挂载时也能保留封面）。只有 base64 本身损坏
/// 的记录会被清空封面。
pub async fn migrate_legacy_covers(db: &Database) {
    let dir = match get_covers_dir() {
        Ok(dir) => dir,
        Err(e) => {
            warn!("Skipping cover migration: {}", e);
            return;
        }
    };
    migrate_legacy_covers_in_dir(db, dir).await;
}

async fn migrate_legacy_covers_in_dir(db: &Database, dir: PathBuf) {
    let mut migrated = 0usize;
    let mut failed = 0usize;
    // 迁移期间写盘同样会触发预算淘汰：先用当前 DB 引用做保护，避免误删历史封面。
    if let Ok(tokens) = db.get_all_cover_tokens().await {
        set_referenced_cover_tokens(&tokens);
    }

    loop {
        let rows = match db.get_legacy_cover_rows(20).await {
            Ok(rows) => rows,
            Err(e) => {
                warn!("Failed to load legacy covers: {}", e);
                break;
            }
        };
        if rows.is_empty() {
            break;
        }

        let mut db_failed = false;
        for (path, cover) in rows {
            // 仅「base64 损坏 / 空数据」才清空该条旧封面（无法恢复的无效值）。
            // 写盘失败（磁盘满、目录不可写、任务 join 失败）属于瞬时 IO 问题，
            // 必须保留原 base64 等下次启动重试 —— 此前用 `_ =>` 一并清空，
            // 一次磁盘故障就会把所有尚未迁移的历史封面永久抹掉。
            let data = match STANDARD.decode(&cover) {
                Ok(data) if !data.is_empty() => data,
                _ => {
                    failed += 1;
                    if let Err(e) = db.clear_song_cover(&path).await {
                        warn!("Failed to clear invalid cover: {}", e);
                        db_failed = true;
                        break;
                    }
                    continue;
                }
            };

            let dir_for_save = dir.clone();
            let saved =
                tokio::task::spawn_blocking(move || save_shared_cover_in_dir(&dir_for_save, &data))
                    .await;

            match saved {
                Ok(Ok(token)) => match db.update_song_cover(&path, &token).await {
                    Ok(()) => {
                        add_referenced_cover_token(&token);
                        migrated += 1;
                    }
                    Err(e) => {
                        warn!("Failed to persist migrated cover token: {}", e);
                        db_failed = true;
                        break;
                    }
                },
                Ok(Err(e)) => {
                    warn!(
                        "Failed to write migrated cover (legacy cover kept for retry): {}",
                        e
                    );
                    db_failed = true;
                    break;
                }
                Err(e) => {
                    warn!(
                        "Cover migration task failed (legacy cover kept for retry): {}",
                        e
                    );
                    db_failed = true;
                    break;
                }
            }
        }

        if db_failed {
            break;
        }
    }

    let (legacy_tokens_migrated, legacy_tokens_failed) =
        migrate_legacy_cover_tokens_in_dir(db, &dir).await;
    // 迁移链路保存封面时不再即时淘汰；等 DB 引用快照已刷新（迁移函数内完成）后收尾。
    let _ = enforce_budget_for_dir(&dir);

    if migrated > 0 || failed > 0 || legacy_tokens_migrated > 0 || legacy_tokens_failed > 0 {
        info!(
            "Cover storage migration finished: {} base64 migrated, {} invalid cleared, {} legacy file tokens migrated ({} failed)",
            migrated, failed, legacy_tokens_migrated, legacy_tokens_failed
        );
    }
}

/// 把旧版按 mtime 命名的 `file:{路径md5}_{mtime}.jpg` token 迁移为内容寻址命名。
///
/// 旧文件本身可读，但命名不含内容哈希：封面内容变化后无法靠文件名区分新旧文件，
/// 且旧 token 只要仍在 DB 中就不会被孤儿清理回收。迁移会按当前歌曲路径 + 封面内容
/// 重新落盘为 `{路径md5}_{内容md5}.jpg`，更新 DB，再通过 `cleanup_replaced_covers`
/// 删除已无任何歌曲引用的旧文件；读取/写盘失败时保留原 token 等待下次重试。
async fn migrate_legacy_cover_tokens_in_dir(db: &Database, dir: &Path) -> (usize, usize) {
    let rows = match db.get_file_cover_rows().await {
        Ok(rows) => rows,
        Err(e) => {
            warn!("Failed to load file cover tokens for migration: {}", e);
            return (0, 1);
        }
    };
    set_referenced_cover_tokens(
        &rows
            .iter()
            .map(|(_, token)| token.clone())
            .collect::<Vec<_>>(),
    );
    let legacy_rows: Vec<(String, String)> = rows
        .into_iter()
        .filter(|(_, token)| {
            token
                .strip_prefix(COVER_TOKEN_PREFIX)
                .is_some_and(is_legacy_mtime_cover_filename)
        })
        .collect();
    if legacy_rows.is_empty() {
        return (0, 0);
    }

    let mut migrated = 0usize;
    let mut failed = 0usize;
    let mut old_tokens: Vec<String> = Vec::new();

    for (song_path, token) in legacy_rows {
        let Some(old_name) = token.strip_prefix(COVER_TOKEN_PREFIX) else {
            continue;
        };
        let old_path = dir.join(old_name);
        let data = match fs::read(&old_path) {
            Ok(data) if !data.is_empty() => data,
            Ok(_) => {
                debug!("Skipping empty legacy cover file: {}", old_name);
                continue;
            }
            Err(e) => {
                debug!("Skipping unreadable legacy cover file {}: {}", old_name, e);
                continue;
            }
        };

        let dir_for_save = dir.to_path_buf();
        let path_for_save = song_path.clone();
        let saved = tokio::task::spawn_blocking(move || {
            save_cover_for_song_in_dir(&dir_for_save, &path_for_save, &data)
        })
        .await;
        match saved {
            Ok(Ok(new_token)) => match db.update_song_cover(&song_path, &new_token).await {
                Ok(()) => {
                    add_referenced_cover_token(&new_token);
                    migrated += 1;
                    old_tokens.push(token);
                }
                Err(e) => {
                    warn!("Failed to persist migrated legacy cover token: {}", e);
                    failed += 1;
                }
            },
            Ok(Err(e)) => {
                warn!("Failed to rewrite legacy cover file: {}", e);
                failed += 1;
            }
            Err(e) => {
                warn!("Legacy cover token migration task failed: {}", e);
                failed += 1;
            }
        }
    }

    if !old_tokens.is_empty() {
        if let Ok(current_tokens) = db.get_all_cover_tokens().await {
            set_referenced_cover_tokens(&current_tokens);
            let old_for_cleanup = old_tokens.clone();
            let dir_for_cleanup = dir.to_path_buf();
            let _ = tokio::task::spawn_blocking(move || {
                cleanup_replaced_covers_in_dir(&dir_for_cleanup, &old_for_cleanup, &current_tokens)
            })
            .await;
        }
    }

    (migrated, failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 满足 SOI+EOI 结构校验的最小封面字节（仅用于缓存读取测试，不参与真实解码）。
    fn valid_cover_bytes(tag: u8) -> Vec<u8> {
        vec![0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, tag, 0xFF, 0xD9]
    }

    #[test]
    fn legacy_base64_roundtrip() {
        let data = b"fake-cover-bytes";
        let b64 = STANDARD.encode(data);
        assert!(!is_file_token(&b64));
        assert_eq!(read_cover_bytes(&b64).as_deref(), Some(data.as_slice()));
        assert_eq!(read_cover_base64(&b64).as_deref(), Some(b64.as_str()));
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
    fn save_for_song_roundtrip_in_temp_dir() {
        let dir = tempfile::TempDir::new().unwrap();
        let song = dir.path().join("song.mp3");
        fs::write(&song, b"audio").unwrap();
        let cover1 = valid_cover_bytes(1);
        let cover2 = valid_cover_bytes(2);

        let token =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), &cover1).unwrap();
        assert!(is_file_token(&token));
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
    fn png_cached_cover_is_accepted_and_new_png_is_saved_as_jpeg() {
        let dir = tempfile::TempDir::new().unwrap();
        let img = image::RgbImage::from_fn(16, 16, |x, y| {
            image::Rgb([(x * 16) as u8, (y * 16) as u8, 90])
        });
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();

        // 历史遗留：`.jpg` 文件中实际是合法 PNG，读取侧应保留并返回而非删除。
        let legacy_path = dir.path().join("legacy.png.jpg");
        fs::write(&legacy_path, &png).unwrap();
        assert_eq!(
            read_cover_bytes_in_dir("file:legacy.png.jpg", dir.path()).as_deref(),
            Some(png.as_slice())
        );
        assert!(legacy_path.exists());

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

    #[tokio::test]
    async fn migrates_legacy_base64_to_file_token() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");

        let song_path = tmp.path().join("song.mp3");
        fs::write(&song_path, b"audio").unwrap();
        let cover = b"legacy-cover-bytes";
        let song = crate::database::Song {
            id: "song-1".to_string(),
            title: "Song".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 180.0,
            path: song_path.to_string_lossy().to_string(),
            cover: Some(STANDARD.encode(cover)),
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        let covers_dir = tmp.path().join("covers");
        fs::create_dir_all(&covers_dir).unwrap();
        migrate_legacy_covers_in_dir(&db, covers_dir.clone()).await;

        assert!(db.get_legacy_cover_rows(10).await.unwrap().is_empty());
        let tokens = db.get_all_cover_tokens().await.unwrap();
        assert_eq!(tokens.len(), 1);
        let name = tokens[0].strip_prefix(COVER_TOKEN_PREFIX).unwrap();
        assert_eq!(fs::read(covers_dir.join(name)).unwrap(), cover);
    }

    #[tokio::test]
    async fn migrates_legacy_base64_without_source_file() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");

        let cover = b"offline-cover-bytes";
        let song = crate::database::Song {
            id: "song-offline".to_string(),
            title: "Offline".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 180.0,
            // 模拟外置盘未挂载：源文件不存在
            path: tmp
                .path()
                .join("missing-song.mp3")
                .to_string_lossy()
                .to_string(),
            cover: Some(STANDARD.encode(cover)),
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        let covers_dir = tmp.path().join("covers");
        fs::create_dir_all(&covers_dir).unwrap();
        migrate_legacy_covers_in_dir(&db, covers_dir.clone()).await;

        assert!(db.get_legacy_cover_rows(10).await.unwrap().is_empty());
        let tokens = db.get_all_cover_tokens().await.unwrap();
        assert_eq!(tokens.len(), 1);
        let name = tokens[0].strip_prefix(COVER_TOKEN_PREFIX).unwrap();
        assert_eq!(fs::read(covers_dir.join(name)).unwrap(), cover);
    }

    #[tokio::test]
    async fn migration_keeps_legacy_cover_when_write_fails() {
        // 回归：写盘失败（磁盘满 / 目录不可写）曾被当成「封面无效」清空旧 base64，
        // 瞬时 IO 故障会永久丢失尚未迁移的封面。应保留原值待下次启动重试。
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");

        let cover = b"valid-legacy-cover";
        let song = crate::database::Song {
            id: "song-keep".to_string(),
            title: "Keep".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 120.0,
            path: tmp.path().join("keep.mp3").to_string_lossy().to_string(),
            cover: Some(STANDARD.encode(cover)),
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        // 用一个「普通文件」充当 covers 目录 → 其下无法创建文件，必然写盘失败
        let broken_dir = tmp.path().join("not-a-directory");
        fs::write(&broken_dir, b"file").unwrap();
        migrate_legacy_covers_in_dir(&db, broken_dir).await;

        let rows = db.get_legacy_cover_rows(10).await.unwrap();
        assert_eq!(rows.len(), 1, "写盘失败时不得清空旧封面记录");
        assert_eq!(rows[0].1, STANDARD.encode(cover), "原 base64 应原样保留");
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
    fn identifies_only_legacy_mtime_cover_filenames() {
        let hash = "a".repeat(32);
        let old_ms = format!("{hash}_1700000000000.jpg");
        let old_secs = format!("{hash}_1700000000.jpg");
        assert!(is_legacy_mtime_cover_filename(&old_ms));
        assert!(is_legacy_mtime_cover_filename(&old_secs));
        // 新版内容寻址命名（第二段 32 位十六进制）不能被当成旧格式
        let new_song = format!("{hash}_{}.jpg", "b".repeat(32));
        let shared = format!("shared_{}.jpg", "c".repeat(32));
        assert!(!is_legacy_mtime_cover_filename(&new_song));
        assert!(!is_legacy_mtime_cover_filename(&shared));
        assert!(!is_legacy_mtime_cover_filename(&format!(
            "{hash}_12345.jpg"
        )));
        assert!(!is_legacy_mtime_cover_filename(&format!(
            "{hash}_1700000000000_extra.jpg"
        )));
        assert!(!is_legacy_mtime_cover_filename("not-a-cover.jpg"));
    }

    #[tokio::test]
    async fn migrates_legacy_mtime_token_to_content_addressed_file() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");
        let covers_dir = tmp.path().join("covers");
        fs::create_dir_all(&covers_dir).unwrap();

        let song_path = tmp.path().join("song.mp3");
        fs::write(&song_path, b"audio").unwrap();
        let song_path = song_path.to_string_lossy().to_string();
        let old_name = format!("{}_1700000000000.jpg", "d".repeat(32));
        let data = b"legacy-mtime-cover-bytes";
        fs::write(covers_dir.join(&old_name), data).unwrap();
        let old_token = format!("file:{old_name}");

        let song = crate::database::Song {
            id: "song-legacy-token".to_string(),
            title: "Song".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 180.0,
            path: song_path.clone(),
            cover: Some(old_token.clone()),
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        let (migrated, failed) = migrate_legacy_cover_tokens_in_dir(&db, &covers_dir).await;
        assert_eq!((migrated, failed), (1, 0));

        let tokens = db.get_all_cover_tokens().await.unwrap();
        assert_eq!(tokens.len(), 1);
        let new_token = &tokens[0];
        assert_ne!(new_token, &old_token);
        let new_name = new_token.strip_prefix(COVER_TOKEN_PREFIX).unwrap();
        assert_eq!(
            new_name,
            format!("{}_{}.jpg", path_hash(&song_path), data_hash(data))
        );
        assert_eq!(fs::read(covers_dir.join(new_name)).unwrap(), data);
        assert!(
            !covers_dir.join(&old_name).exists(),
            "旧 mtime 文件在 DB 更新后应被回收，不能永久残留"
        );

        // 再次执行应为幂等空操作
        let (migrated_again, failed_again) =
            migrate_legacy_cover_tokens_in_dir(&db, &covers_dir).await;
        assert_eq!((migrated_again, failed_again), (0, 0));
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
