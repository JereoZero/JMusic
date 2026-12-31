use base64::{engine::general_purpose::STANDARD, Engine};
use image::ImageReader;
use md5::compute;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

/// 列表行内封面档位。
///
/// 行内封面是 40 CSS px：Retina（2x）屏上就是 80 物理像素，3x 屏是 120。
/// 原来的 56px 会被**放大**显示而发糊，112px 可覆盖到 2.8x 设备像素比。
pub const THUMBNAIL_SMALL_SIZE: u32 = 112;
pub const THUMBNAIL_LARGE_SIZE: u32 = 200;
/// 专辑 / 歌手 / 歌单左侧二级菜单（EntityRail）使用的 256px 档。
///
/// 二级菜单封面在 52-110 CSS px 之间随 Dock 式悬停逐帧放大：Retina 2x 下最大
/// 220 物理像素，256px 档在所有状态下都是轻微超采样（1.16x-2.46x），
/// 不会像 512px 档那样被极端缩小（>4x）后在中间尺寸出现重采样软硬跳变，
/// 同时单张解码像素数只有 512px 档的 1/4，滚动更省内存 / GPU。
pub const THUMBNAIL_RAIL_SIZE: u32 = 256;
/// 专辑 / 歌单网格卡片与详情头使用的 512px 高清档。
///
/// 200px 档只适合播放器背景与 40-48px 的行内封面：专辑网格卡片在宽窗口下会涨到
/// 220-300px，详情头是 160px，用 200px 的图会被**放大**显示，观感发糊。
pub const THUMBNAIL_XLARGE_SIZE: u32 = 512;

/// JPEG 质量：尺寸越大越不能省压缩率，否则缩放到位了也会糊。
///
/// `write_to(ImageFormat::Jpeg)` 用的是编码器默认质量（约 75），对 200px 以上的
/// 封面会留下明显的块状压缩痕迹 —— 这正是「专辑图发糊」的一部分来源。
fn jpeg_quality(size: u32) -> u8 {
    if size <= 64 {
        80
    } else if size <= 200 {
        86
    } else if size <= 320 {
        88
    } else {
        92
    }
}

/// 缩放滤镜：小图用 Triangle（快 3-5 倍且肉眼无差），中大图用 CatmullRom。
/// 512 档也用 CatmullRom：三次卷积锐度足够，且比 Lanczos3 快约一倍，
/// 冷缓存大量生成时明显降低滚动/切页卡顿。
fn resize_filter(size: u32) -> image::imageops::FilterType {
    if size <= 64 {
        image::imageops::FilterType::Triangle
    } else {
        image::imageops::FilterType::CatmullRom
    }
}

/// 缩略图目录（进程内缓存解析结果，由共享缓存目录模块持有）。
///
/// 原实现每次调用都做「读环境变量 + `exists()` stat + 可能的 `create_dir_all`」，
/// 而它在**批量取封面的循环里每张图调一次**（100 张/批 = 100 次重复解析）。
/// 路径在进程生命周期内不会变（JLOCAL_DATA_DIR 仅启动时有意义），
/// 故首次解析后直接缓存；缓存失败结果同样缓存，避免每次失败重试 create_dir。
fn get_thumbnails_dir() -> Result<PathBuf, String> {
    crate::cover_cache_dir::resolve_data_subdir("thumbnails")
}

fn path_to_hash(path: &str) -> String {
    let digest = compute(path.as_bytes());
    format!("{:x}", digest)
}

/// 获取源音频文件的 mtime（UNIX 毫秒，与 scanner.rs 一致）
/// 用于缩略图缓存失效：文件被替换后 mtime 变化，强制重新生成缩略图
fn get_source_mtime(song_path: &str) -> Option<u64> {
    fs::metadata(song_path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
}

/// 缩略图文件名格式：{hash}_{mtime}_{size}.jpg
/// mtime 为源文件修改时间，文件替换后 mtime 变化 → 文件名变化 → 缓存自动失效
fn thumbnail_filename(hash: &str, mtime: u64, size: u32) -> String {
    format!("{}_{}_{}.jpg", hash, mtime, size)
}

/// 解析缩略图文件名，返回 (源路径 hash, 源文件 mtime, 尺寸)。
/// 文件名不合规范（非本程序生成）时返回 None。
fn parse_thumbnail_filename(name: &str) -> Option<(&str, u64, u32)> {
    let stem = name.strip_suffix(".jpg")?;
    let mut parts = stem.split('_');
    let hash = parts.next()?;
    // hash 是 md5 的小写十六进制串，不含下划线，因此可以按 '_' 切分
    if hash.len() != 32
        || !hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return None;
    }
    let mtime = parts.next()?.parse::<u64>().ok()?;
    let size = parts.next()?.parse::<u32>().ok()?;
    // 必须恰好三段：多出的段说明不是本程序生成的文件（清理时不能误删）
    if parts.next().is_some() {
        return None;
    }
    Some((hash, mtime, size))
}

fn thumbnail_path_in_dir(dir: &Path, song_path: &str, size: u32) -> Option<PathBuf> {
    let mtime = get_source_mtime(song_path)?;
    let hash = path_to_hash(song_path);
    Some(dir.join(thumbnail_filename(&hash, mtime, size)))
}

/// 获取缩略图路径（基于源文件 mtime）
/// 返回 None 表示源文件不存在（无法获取 mtime），此时不应缓存
pub fn get_thumbnail_path(song_path: &str, size: u32) -> Result<Option<PathBuf>, String> {
    let mtime = match get_source_mtime(song_path) {
        Some(m) => m,
        None => return Ok(None),
    };
    let hash = path_to_hash(song_path);
    let filename = thumbnail_filename(&hash, mtime, size);
    Ok(Some(get_thumbnails_dir()?.join(filename)))
}

/// 进程内缩略图 base64 缓存上限：24 MB。前端已有一层 LRU（按条目数），
/// 这里主要避免快速来回滚动 / 切换详情页时每次都重新读盘并 base64 编码。
const MAX_MEMORY_CACHE_BYTES: usize = 24 * 1024 * 1024;

struct ThumbnailMemoryCache {
    entries: HashMap<PathBuf, String>,
    /// 从旧到新的访问顺序：队尾是最近访问的条目，淘汰时从队首移除（真正 LRU）。
    order: VecDeque<PathBuf>,
    bytes: usize,
    max_bytes: usize,
}

impl ThumbnailMemoryCache {
    fn new() -> Self {
        Self::with_limit(MAX_MEMORY_CACHE_BYTES)
    }

    fn with_limit(max_bytes: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            bytes: 0,
            max_bytes,
        }
    }

    /// 把条目移到访问顺序队尾（不存在于 order 时补入）。
    fn touch(&mut self, path: &Path) {
        if let Some(pos) = self.order.iter().position(|p| p == path) {
            self.order.remove(pos);
        }
        self.order.push_back(path.to_path_buf());
    }

    fn get(&mut self, path: &Path) -> Option<String> {
        let value = self.entries.get(path).cloned()?;
        // 命中即刷新访问顺序，否则缓存退化为 FIFO，反复访问的旧缩略图仍会被优先淘汰。
        self.touch(path);
        Some(value)
    }

    fn insert(&mut self, path: PathBuf, value: String) {
        let value_len = value.len();
        // 单条过大直接拒绝，避免刚插入就把整个缓存清空。
        if value_len >= self.max_bytes / 2 {
            return;
        }
        if let Some(previous) = self.entries.insert(path.clone(), value) {
            self.bytes = self
                .bytes
                .saturating_sub(previous.len())
                .saturating_add(value_len);
            // 覆盖已有 key 也视为一次最新访问，必须刷新顺序。
            self.touch(&path);
        } else {
            self.bytes = self.bytes.saturating_add(value_len);
            self.order.push_back(path);
        }
        while self.bytes > self.max_bytes {
            let Some(oldest) = self.order.pop_front() else {
                break;
            };
            if let Some(removed) = self.entries.remove(&oldest) {
                self.bytes = self.bytes.saturating_sub(removed.len());
            }
        }
    }

    fn clear(&mut self) {
        self.entries.clear();
        self.order.clear();
        self.bytes = 0;
    }
}

static THUMBNAIL_MEMORY_CACHE: LazyLock<Mutex<ThumbnailMemoryCache>> =
    LazyLock::new(|| Mutex::new(ThumbnailMemoryCache::new()));

fn memory_cache_get(path: &Path) -> Option<String> {
    THUMBNAIL_MEMORY_CACHE
        .lock()
        .ok()
        .and_then(|mut cache| cache.get(path))
}

fn memory_cache_insert(path: PathBuf, value: String) {
    if let Ok(mut cache) = THUMBNAIL_MEMORY_CACHE.lock() {
        cache.insert(path, value);
    }
}

/// 扫描清理 / 容量淘汰后清空进程内缓存，避免已删除文件继续占内存
pub fn clear_thumbnail_memory_cache() {
    if let Ok(mut cache) = THUMBNAIL_MEMORY_CACHE.lock() {
        cache.clear();
    }
}

/// 精确失效指定歌曲路径的缩略图（资料目录封面变化后调用）。
///
/// 缩略图文件名由「歌曲路径 hash + 音频 mtime + 尺寸」组成，外部工具替换资料库封面
/// 并不会改变音频 mtime；这里按路径 hash 主动删除所有档位缩略图，并清空内存缓存。
pub fn invalidate_thumbnails_for_paths(song_paths: &[String]) -> usize {
    if song_paths.is_empty() {
        return 0;
    }
    let Ok(dir) = get_thumbnails_dir() else {
        // 目录解析失败时磁盘缩略图无法精确删除，但进程内仍可能残留旧封面，必须清掉
        clear_thumbnail_memory_cache();
        return 0;
    };
    invalidate_thumbnails_in_dir(&dir, song_paths)
}

fn invalidate_thumbnails_in_dir(dir: &Path, song_paths: &[String]) -> usize {
    if song_paths.is_empty() {
        return 0;
    }
    // 进程内缓存可能包含外部已清理 / 已替换的缩略图；只要收到失效路径就清空，
    // 不能依赖磁盘实际删掉了文件（removed > 0）才清，否则会继续返回旧图。
    clear_thumbnail_memory_cache();
    let hashes: std::collections::HashSet<String> =
        song_paths.iter().map(|p| path_to_hash(p)).collect();
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut removed = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || !name.ends_with(".jpg") {
            continue;
        }
        let Some(stem) = name.strip_suffix(".jpg") else {
            continue;
        };
        let Some(hash) = stem.split('_').next() else {
            continue;
        };
        if hash.len() != 32 || !hashes.contains(hash) {
            continue;
        }
        if fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }
    if removed > 0 {
        tracing::info!("Invalidated {} thumbnail(s) for changed covers", removed);
    }
    removed
}

/// 轻量 JPEG 完整性校验：非空、以 SOI (`FF D8`) 开头、以 EOI (`FF D9`) 结尾。
///
/// 缓存读取路径只需拦截空文件 / 截断 / 明显损坏的文件，让它回退到重新生成；
/// 完整解码既昂贵，也把「解不出像素」和「文件系统损坏」混成一类，因此这里只做
/// 结构边界检查。真正生成时始终由 [`encode_jpeg`] 产出标准 JPEG。
pub(crate) fn is_valid_jpeg_bytes(bytes: &[u8]) -> bool {
    bytes.len() >= 4 && bytes.starts_with(&[0xFF, 0xD8]) && bytes.ends_with(&[0xFF, 0xD9])
}

/// 读取缩略图文件；空文件 / 截断 / 损坏时删除并返回 None，让上层重新生成。
fn read_valid_thumbnail_file(path: &Path) -> Option<Vec<u8>> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) => {
            if e.kind() != std::io::ErrorKind::NotFound {
                tracing::debug!("get_thumbnail_base64: read error {:?}: {}", path, e);
            }
            return None;
        }
    };
    if is_valid_jpeg_bytes(&bytes) {
        return Some(bytes);
    }
    tracing::debug!("get_thumbnail_base64: invalid cached thumbnail {:?}", path);
    let _ = fs::remove_file(path);
    None
}

pub fn get_thumbnail_base64(song_path: &str, size: u32) -> Option<String> {
    let thumbnail_path = match get_thumbnail_path(song_path, size) {
        Ok(Some(p)) => p,
        _ => {
            tracing::debug!(
                "get_thumbnail_base64: cannot resolve path for {}",
                song_path
            );
            return None;
        }
    };

    if let Some(cached) = memory_cache_get(&thumbnail_path) {
        return Some(cached);
    }

    let bytes = read_valid_thumbnail_file(&thumbnail_path)?;
    let encoded = STANDARD.encode(&bytes);
    memory_cache_insert(thumbnail_path, encoded.clone());
    Some(encoded)
}

/// 把 RGB8 像素编码成 JPEG 字节（纯内存操作，不碰磁盘，便于单测）。
pub(crate) fn encode_jpeg(rgb: &image::RgbImage, quality: u8) -> Result<Vec<u8>, String> {
    let mut buffer = Vec::new();
    let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buffer, quality);
    image::ImageEncoder::write_image(
        encoder,
        rgb.as_raw(),
        rgb.width(),
        rgb.height(),
        image::ExtendedColorType::Rgb8,
    )
    .map_err(|e| e.to_string())?;
    Ok(buffer)
}

/// 原子写入缩略图：临时文件 `write_all` 后 rename，失败清理临时文件。
///
/// 缩略图是**可再生的派生缓存**：不再对每个文件调用 `sync_all`（macOS 上会走
/// `F_FULLFSYNC`，每张缩略图额外 10–30ms，冷缓存批量生成时把滚动/切页拖卡）。
/// 临时文件 + rename 保证不会读到半写文件；即使断电后留下异常文件，读取侧的
/// JPEG 完整性校验也会删除并在下次请求时重新生成。
fn write_thumbnail_atomic(thumbnail_path: &Path, buffer: &[u8]) -> Result<(), String> {
    let tmp_name = format!(
        ".{}.{}.tmp",
        thumbnail_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("thumbnail"),
        Uuid::new_v4()
    );
    let tmp_path = thumbnail_path.with_file_name(tmp_name);
    let result = (|| -> Result<(), String> {
        let mut file =
            fs::File::create(&tmp_path).map_err(|e| format!("Failed to write thumbnail: {}", e))?;
        file.write_all(buffer)
            .map_err(|e| format!("Failed to write thumbnail: {}", e))?;
        drop(file);
        fs::rename(&tmp_path, thumbnail_path)
            .map_err(|e| format!("Failed to commit thumbnail: {}", e))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

/// 解码封面原图：单次解码后可复用于多个缩略图档位，避免同一封面重复解码。
fn decode_cover_for_thumbnail(cover_data: &[u8]) -> Result<image::DynamicImage, String> {
    // 封面来自用户本地文件，属于不可信输入：限制解码尺寸/内存，避免
    // 「几 KB 的压缩图解出几十 GB 像素」的 decompression bomb 拖垮进程。
    let mut reader = ImageReader::new(Cursor::new(cover_data))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    reader.decode().map_err(|e| e.to_string())
}

/// 把已解码的封面按目标尺寸缩放并编码为 JPEG。
fn encode_thumbnail_for_size(img: &image::DynamicImage, size: u32) -> Result<Vec<u8>, String> {
    // 小尺寸缩略图用 Triangle 滤镜（线性插值），比 Lanczos3 快 3-5 倍且质量足够
    // 中大图用 CatmullRom（三次卷积），质量与性能平衡
    let filter = resize_filter(size);
    let thumbnail = img.resize_to_fill(size, size, filter);
    // 显式转 RGB8 再编码：JPEG 不支持 alpha，且要按尺寸给质量（默认 75 会糊）。
    encode_jpeg(&thumbnail.to_rgb8(), jpeg_quality(size))
}

/// 只执行解码、缩放与 JPEG 编码，不写缓存文件：供单张与批量同封面复用。
fn create_thumbnail_bytes(cover_data: &[u8], size: u32) -> Result<Vec<u8>, String> {
    let img = decode_cover_for_thumbnail(cover_data)?;
    encode_thumbnail_for_size(&img, size)
}

pub fn create_thumbnail(cover_data: &[u8], song_path: &str, size: u32) -> Result<String, String> {
    let dir = get_thumbnails_dir()?;
    create_thumbnail_in_dir(&dir, cover_data, song_path, size)
}

fn create_thumbnail_in_dir(
    dir: &Path,
    cover_data: &[u8],
    song_path: &str,
    size: u32,
) -> Result<String, String> {
    let buffer = create_thumbnail_bytes(cover_data, size)?;
    let thumbnail_path = thumbnail_path_in_dir(dir, song_path, size)
        .ok_or_else(|| "Failed to get source file mtime".to_string())?;

    // 这里**不做**旧 mtime 文件的清理：文件名里的 mtime 未知，只能枚举整个缓存
    // 目录才能找到，而批量生成 N 张就会变成 N 次全目录扫描（O(n²)）。
    // 旧文件由 cleanup_orphan_thumbnails 在扫描结束时统一回收——由于路径由当前
    // mtime 推导，旧文件不会被读取，只占磁盘，不影响正确性。

    write_thumbnail_atomic(&thumbnail_path, &buffer)?;

    let encoded = STANDARD.encode(&buffer);
    memory_cache_insert(thumbnail_path, encoded.clone());
    Ok(encoded)
}

/// 同一张封面内容批量写入多个歌曲路径的缩略图缓存：
/// 只解码/缩放/编码一次，首路径写正式缓存，其余路径优先硬链接共享同一份数据
/// （跨盘或文件系统不支持硬链接时回退为写独立副本），返回值每个路径都带同一 base64。
/// 调用方负责按封面 token 分组，保证传入的歌曲路径共享同一封面内容。
pub fn create_thumbnails_for_paths(
    cover_data: &[u8],
    song_paths: &[String],
    size: u32,
) -> HashMap<String, String> {
    let Ok(dir) = get_thumbnails_dir() else {
        return HashMap::new();
    };
    create_thumbnails_for_paths_in_dir(&dir, cover_data, song_paths, size)
}

fn create_thumbnails_for_paths_in_dir(
    dir: &Path,
    cover_data: &[u8],
    song_paths: &[String],
    size: u32,
) -> HashMap<String, String> {
    if song_paths.is_empty() {
        return HashMap::new();
    }
    let Ok(buffer) = create_thumbnail_bytes(cover_data, size) else {
        return HashMap::new();
    };
    let encoded = STANDARD.encode(&buffer);
    let mut result = HashMap::with_capacity(song_paths.len());
    let mut first_cache_path: Option<PathBuf> = None;

    for song_path in song_paths {
        let Some(cache_path) = thumbnail_path_in_dir(dir, song_path, size) else {
            continue;
        };
        let written = match &first_cache_path {
            Some(source) => {
                // 同一目录内优先硬链接：每个路径都能走独立缓存命中/过期清理，
                // 但底层只占一份磁盘块；不支持硬链接时回退为写副本。
                fs::hard_link(source, &cache_path).is_ok()
                    || write_thumbnail_atomic(&cache_path, &buffer).is_ok()
            }
            None => write_thumbnail_atomic(&cache_path, &buffer).is_ok(),
        };
        if !written {
            continue;
        }
        if first_cache_path.is_none() {
            first_cache_path = Some(cache_path.clone());
            // 只把首路径放进进程内 LRU：其余路径与它内容一致，避免重复 base64 字符串放大内存。
            memory_cache_insert(cache_path, encoded.clone());
        }
        result.insert(song_path.clone(), encoded.clone());
    }
    result
}

/// 扫描阶段预热缩略图的档位：行内列表的 112px 与专辑/歌单网格的 512px，
/// 覆盖冷启动后首屏可见的两类主要列表；其余档位仍按需生成。
pub const SCAN_PREWARM_THUMBNAIL_SIZES: [u32; 2] = [THUMBNAIL_SMALL_SIZE, THUMBNAIL_XLARGE_SIZE];

/// 为同一封面内容的一组歌曲路径一次解码、生成多个档位缩略图并落盘。
/// 首路径正常写入，同组其余路径优先硬链接共享同一文件；返回成功写入的文件数。
fn prewarm_thumbnails_for_paths_in_dir(
    dir: &Path,
    cover_data: &[u8],
    song_paths: &[String],
    sizes: &[u32],
) -> usize {
    if song_paths.is_empty() || sizes.is_empty() {
        return 0;
    }
    let Ok(img) = decode_cover_for_thumbnail(cover_data) else {
        return 0;
    };
    let mut written = 0usize;
    for &size in sizes {
        let Ok(buffer) = encode_thumbnail_for_size(&img, size) else {
            continue;
        };
        let encoded = STANDARD.encode(&buffer);
        let mut first_cache_path: Option<PathBuf> = None;
        for song_path in song_paths {
            let Some(cache_path) = thumbnail_path_in_dir(dir, song_path, size) else {
                continue;
            };
            let ok = match &first_cache_path {
                Some(source) => {
                    fs::hard_link(source, &cache_path).is_ok()
                        || write_thumbnail_atomic(&cache_path, &buffer).is_ok()
                }
                None => write_thumbnail_atomic(&cache_path, &buffer).is_ok(),
            };
            if ok {
                // 扫描阶段刚生成的缩略图通常就是冷启动首屏要读的封面：
                // 同步写入进程内缓存，避免刚写完就回磁盘读取并重新 base64 编码。
                memory_cache_insert(cache_path.clone(), encoded.clone());
                written += 1;
                if first_cache_path.is_none() {
                    first_cache_path = Some(cache_path);
                }
            }
        }
    }
    written
}

fn prewarm_token_group(group: &(String, Vec<String>)) -> usize {
    let (token, paths) = group;
    let Some(first) = paths.first() else {
        return 0;
    };
    let Some(bytes) = crate::cover_store::read_cover_bytes_for_song(token, first) else {
        return 0;
    };
    let Ok(dir) = get_thumbnails_dir() else {
        return 0;
    };
    prewarm_thumbnails_for_paths_in_dir(&dir, &bytes, paths, &SCAN_PREWARM_THUMBNAIL_SIZES)
}

/// 扫描落库后，为本次新增/更新了封面的歌曲预生成首屏缩略图并持久化。
///
/// 目标：冷启动首次进入界面时，首趟拖动滚动条不再等运行时逐张解码。
/// 相同封面内容（不同歌曲的 `file:` token 内容哈希一致）会合并成一组，
/// 只解码一次并生成全部目标档位；并发限制在最多 4 线程，避免扫描阶段抢满 CPU。
/// 返回成功写入的缩略图文件数。
pub fn prewarm_thumbnails_for_scan_covers(covers: Vec<(String, String)>) -> usize {
    use rayon::prelude::*;

    if covers.is_empty() {
        return 0;
    }
    let mut grouped: HashMap<String, (String, Vec<String>)> = HashMap::new();
    for (path, token) in covers {
        let key = crate::cover_store::cover_token_content_hash(&token)
            .map(|hash| format!("hash:{hash}"))
            .unwrap_or_else(|| format!("token:{token}"));
        grouped
            .entry(key)
            .or_insert_with(|| (token.clone(), Vec::new()))
            .1
            .push(path);
    }
    let groups: Vec<(String, Vec<String>)> = grouped.into_values().collect();
    let worker_threads = std::thread::available_parallelism()
        .map(|n| n.get().min(4))
        .unwrap_or(2);
    match rayon::ThreadPoolBuilder::new()
        .num_threads(worker_threads)
        .build()
    {
        Ok(pool) => pool.install(|| groups.par_iter().map(prewarm_token_group).sum()),
        Err(err) => {
            tracing::warn!(
                "Failed to build scan thumbnail prewarm pool ({}), falling back to global rayon",
                err
            );
            groups.par_iter().map(prewarm_token_group).sum()
        }
    }
}

/// 清理缩略图缓存，返回删除的文件数。
///
/// 回收两类文件（其余保留）：
/// 1. **孤儿**：文件名前缀（源路径 md5）不在 `valid_paths` 中——歌曲已被移出曲库
///    （删除记录 / 更换音乐文件夹）。
/// 2. **失效**：源路径仍在曲库，但文件名中的 mtime 与源文件当前 mtime 不符——
///    源文件被替换过。新缩略图会以新 mtime 命名，旧文件不会被读取，只占磁盘。
///
/// 安全性：源文件取不到 mtime 时（未挂载 / 已删除 / 权限不足）保留该文件，
/// 不做判定。**调用方必须只在成功读出曲库路径列表后调用**：空列表表示曲库确实
/// 为空，此时所有可解析的缩略图都是孤儿，应全部回收；取数失败时调用方在
/// `scanner` 中已单独跳过，不要用空列表冒充失败。
pub fn cleanup_orphan_thumbnails(valid_paths: &[String]) -> usize {
    let thumbnails_dir = match get_thumbnails_dir() {
        Ok(d) => d,
        Err(e) => {
            tracing::warn!("cleanup_orphan_thumbnails: {}", e);
            return 0;
        }
    };
    cleanup_orphan_thumbnails_in_dir(&thumbnails_dir, valid_paths)
}

fn cleanup_orphan_thumbnails_in_dir(thumbnails_dir: &Path, valid_paths: &[String]) -> usize {
    // hash -> 源路径，用于判断文件名中的 mtime 是否已失效
    let path_by_hash: std::collections::HashMap<String, &String> =
        valid_paths.iter().map(|p| (path_to_hash(p), p)).collect();

    let entries = match fs::read_dir(thumbnails_dir) {
        Ok(e) => e,
        Err(e) => {
            tracing::warn!("cleanup_orphan_thumbnails: {}", e);
            return 0;
        }
    };

    // 源文件当前 mtime 的缓存：同一首歌有 small + large 两个缩略图，
    // 不做缓存就要对同一源文件 stat 两次（实测 12000 个缩略图 = 183ms，
    // 缓存后省掉约一半）。None 表示取不到 mtime（未挂载 / 权限不足）。
    let mut mtime_cache: std::collections::HashMap<&String, Option<u64>> =
        std::collections::HashMap::new();

    let mut removed = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some((hash, thumb_mtime, _size)) = parse_thumbnail_filename(&name) else {
            continue;
        };

        let should_remove = match path_by_hash.get(hash) {
            // 源路径已不在曲库 → 孤儿（空曲库时所有可解析缩略图都走这里）
            None => true,
            Some(source_path) => {
                let current_mtime = *mtime_cache
                    .entry(source_path)
                    .or_insert_with(|| get_source_mtime(source_path));
                match current_mtime {
                    // 源文件当前 mtime 与缩略图文件名不一致 → 该缩略图已失效
                    Some(current_mtime) => thumb_mtime != current_mtime,
                    // 源文件不可读（未挂载 / 权限不足）→ 无法判定，保守保留
                    None => false,
                }
            }
        };

        if !should_remove {
            continue;
        }

        if let Err(e) = fs::remove_file(entry.path()) {
            tracing::debug!(
                "Failed to remove orphan thumbnail {:?}: {}",
                entry.path(),
                e
            );
        } else {
            removed += 1;
        }
    }

    if removed > 0 {
        clear_thumbnail_memory_cache();
        tracing::info!("Removed {} orphan/stale thumbnail(s)", removed);
    }
    removed
}

/// 缩略图缓存默认上限：256 MB。超出时在扫描结束后按修改时间从旧到新淘汰，
/// 避免万首级曲库长期使用后缓存无限增长；不触碰 DB，纯文件级清理。
pub const MAX_THUMBNAIL_CACHE_BYTES: u64 = 256 * 1024 * 1024;

/// 把指定缓存目录控制在 `max_bytes` 以内，返回被淘汰的文件数（仅删除缩略图文件）。
pub fn enforce_thumbnail_cache_limit_in_dir(dir: &Path, max_bytes: u64) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        // 只统计 / 淘汰本程序生成的缩略图：非本程序文件、`.tmp` 临时文件、目录
        // 一律跳过，避免把用户手动放进缓存目录的文件删掉，或误删正在写入的临时文件。
        if parse_thumbnail_filename(&name).is_none() {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        total = total.saturating_add(meta.len());
        files.push((entry.path(), meta.len(), modified));
    }
    if total <= max_bytes {
        return 0;
    }
    files.sort_by_key(|(_, _, modified)| *modified);
    let mut removed = 0usize;
    for (path, size, _) in files {
        if total <= max_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(size);
            removed += 1;
        }
    }
    removed
}

/// 对默认缩略图目录执行容量上限淘汰（扫描结束时调用）。
pub fn enforce_thumbnail_cache_limit() -> usize {
    match get_thumbnails_dir() {
        Ok(dir) => {
            let removed = enforce_thumbnail_cache_limit_in_dir(&dir, MAX_THUMBNAIL_CACHE_BYTES);
            if removed > 0 {
                clear_thumbnail_memory_cache();
                tracing::info!(
                    "Thumbnail cache exceeded {} MB, evicted {} oldest file(s)",
                    MAX_THUMBNAIL_CACHE_BYTES / (1024 * 1024),
                    removed
                );
            }
            removed
        }
        Err(e) => {
            tracing::warn!("enforce_thumbnail_cache_limit: {}", e);
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_path_to_hash() {
        let hash1 = path_to_hash("/music/song1.mp3");
        let hash2 = path_to_hash("/music/song2.mp3");

        assert_ne!(hash1, hash2);
        assert_eq!(hash1.len(), 32);
    }

    #[test]
    fn test_thumbnail_filename_format() {
        let hash = path_to_hash("/music/test.mp3");
        let name = thumbnail_filename(&hash, 1700000000, THUMBNAIL_SMALL_SIZE);
        assert!(name.starts_with(&format!("{}_", hash)));
        assert!(name.ends_with(&format!("_{}.jpg", THUMBNAIL_SMALL_SIZE)));
        assert!(name.contains("1700000000"));
    }

    #[test]
    fn test_parse_thumbnail_filename_roundtrip() {
        // 解析必须与生成严格互逆，cleanup 才能据此判断 mtime 是否失效
        let hash = path_to_hash("/music/test.mp3");
        let name = thumbnail_filename(&hash, 1700000000, THUMBNAIL_LARGE_SIZE);

        let (parsed_hash, mtime, size) = parse_thumbnail_filename(&name).expect("应能解析");
        assert_eq!(parsed_hash, hash);
        assert_eq!(mtime, 1700000000);
        assert_eq!(size, THUMBNAIL_LARGE_SIZE);
    }

    #[test]
    fn test_parse_thumbnail_filename_rejects_foreign_files() {
        // 缓存目录里可能有非本程序生成的文件，一律不解析、不删除
        assert!(parse_thumbnail_filename("not-a-thumbnail.jpg").is_none());
        assert!(
            parse_thumbnail_filename("abc_1_56.jpg").is_none(),
            "hash 长度不足"
        );
        assert!(parse_thumbnail_filename("readme.txt").is_none(), "非 jpg");
        assert!(
            parse_thumbnail_filename(&format!("{}_abc_56.jpg", "0".repeat(32))).is_none(),
            "mtime 非数字"
        );
        assert!(
            parse_thumbnail_filename(&format!("{}_123_abc.jpg", "0".repeat(32))).is_none(),
            "尺寸非数字"
        );
        assert!(
            parse_thumbnail_filename(&format!("{}_123_56_extra.jpg", "0".repeat(32))).is_none(),
            "多余段（非本程序命名）"
        );
        assert!(
            parse_thumbnail_filename(&format!("{}_123_56.jpg", "g".repeat(32))).is_none(),
            "hash 含非十六进制字符"
        );
    }

    #[test]
    fn test_quality_and_filter_scale_with_size() {
        // 尺寸越大质量越高：专辑卡片（512）必须比行内小图压缩得更轻
        assert_eq!(jpeg_quality(64), 80);
        assert_eq!(jpeg_quality(THUMBNAIL_SMALL_SIZE), 86);
        assert_eq!(jpeg_quality(THUMBNAIL_LARGE_SIZE), 86);
        assert_eq!(jpeg_quality(THUMBNAIL_RAIL_SIZE), 88);
        assert_eq!(jpeg_quality(THUMBNAIL_XLARGE_SIZE), 92);
        assert!(jpeg_quality(THUMBNAIL_XLARGE_SIZE) > jpeg_quality(THUMBNAIL_SMALL_SIZE));

        assert!(matches!(
            resize_filter(64),
            image::imageops::FilterType::Triangle
        ));
        assert!(matches!(
            resize_filter(THUMBNAIL_SMALL_SIZE),
            image::imageops::FilterType::CatmullRom
        ));
        assert!(matches!(
            resize_filter(THUMBNAIL_RAIL_SIZE),
            image::imageops::FilterType::CatmullRom
        ));
        assert!(matches!(
            resize_filter(THUMBNAIL_XLARGE_SIZE),
            image::imageops::FilterType::CatmullRom
        ));
    }

    #[test]
    fn test_small_size_covers_retina_row_cover() {
        // 行内封面 40 CSS px，2x 屏 = 80 物理像素：缩略图不得小于它，否则会被放大发糊。
        // 编译期断言：改小 THUMBNAIL_SMALL_SIZE 时直接构建失败。
        const ROW_COVER_CSS_PX: u32 = 40;
        const _: () = assert!(THUMBNAIL_SMALL_SIZE >= ROW_COVER_CSS_PX * 2);
    }

    #[test]
    fn test_encode_jpeg_keeps_dimensions() {
        // 编码路径改成显式 RGB8 + 指定质量后，尺寸必须原样保留
        let mut img = image::RgbImage::new(64, 48);
        for (x, y, pixel) in img.enumerate_pixels_mut() {
            *pixel = image::Rgb([(x % 256) as u8, (y % 256) as u8, 128]);
        }
        let bytes = encode_jpeg(&img, jpeg_quality(THUMBNAIL_XLARGE_SIZE)).unwrap();
        let decoded = image::load_from_memory(&bytes).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (64, 48));
    }

    #[test]
    fn test_parse_thumbnail_filename_accepts_xlarge() {
        let hash = path_to_hash("/music/test.mp3");
        let name = thumbnail_filename(&hash, 1700000000, THUMBNAIL_XLARGE_SIZE);
        let (_, _, size) = parse_thumbnail_filename(&name).expect("512 档文件名应可解析");
        assert_eq!(size, THUMBNAIL_XLARGE_SIZE);
    }

    #[test]
    fn test_get_thumbnail_path_nonexistent_file() {
        // 源文件不存在时，get_thumbnail_path 返回 None
        let result =
            get_thumbnail_path("/nonexistent/path/test.mp3", THUMBNAIL_SMALL_SIZE).unwrap();
        assert!(result.is_none());
    }

    #[test]
    fn test_create_thumbnail_rejects_oversized_dimensions() {
        // 解码限制：宽度超过 8192 的图片应在 decode 阶段被拒绝，
        // 避免小体积文件解出超大像素占用（decompression bomb）。
        let img = image::DynamicImage::ImageRgb8(image::RgbImage::new(9000, 1));
        let mut png = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();

        let dir = tempfile::TempDir::new().unwrap();
        let song = dir.path().join("song.mp3");
        fs::write(&song, b"x").unwrap();

        let result = create_thumbnail(&png, song.to_str().unwrap(), THUMBNAIL_SMALL_SIZE);
        assert!(result.is_err(), "超大尺寸封面必须被拒绝");
    }

    #[test]
    fn test_get_thumbnail_path_existing_file() {
        // 使用临时文件测试
        let temp_dir = std::env::temp_dir();
        let temp_file = temp_dir.join("jlocal_thumbnail_test.mp3");
        fs::write(&temp_file, b"test").unwrap();

        let path_small =
            get_thumbnail_path(temp_file.to_str().unwrap(), THUMBNAIL_SMALL_SIZE).unwrap();
        let path_large =
            get_thumbnail_path(temp_file.to_str().unwrap(), THUMBNAIL_LARGE_SIZE).unwrap();

        assert!(path_small.is_some());
        assert!(path_large.is_some());

        let path_small = path_small.unwrap();
        let path_large = path_large.unwrap();
        assert!(path_small
            .to_str()
            .unwrap()
            .ends_with(&format!("_{}.jpg", THUMBNAIL_SMALL_SIZE)));
        assert!(path_large
            .to_str()
            .unwrap()
            .ends_with(&format!("_{}.jpg", THUMBNAIL_LARGE_SIZE)));

        // 清理
        let _ = fs::remove_file(&temp_file);
    }

    fn set_mtime_secs(path: &Path, secs: u64) {
        let file = fs::OpenOptions::new().write(true).open(path).unwrap();
        file.set_modified(UNIX_EPOCH + std::time::Duration::from_secs(secs))
            .unwrap();
    }

    fn thumb_name(index: u32) -> String {
        thumbnail_filename(
            &format!("{:032x}", index),
            1_700_000_000 + index as u64,
            THUMBNAIL_SMALL_SIZE,
        )
    }

    #[test]
    fn test_enforce_thumbnail_cache_limit_evicts_oldest() {
        let dir = tempfile::TempDir::new().unwrap();
        for i in 0..5 {
            let path = dir.path().join(thumb_name(i));
            fs::write(&path, vec![0u8; 100]).unwrap();
            set_mtime_secs(&path, 100 + i as u64);
        }
        let removed = enforce_thumbnail_cache_limit_in_dir(dir.path(), 250);
        assert_eq!(removed, 3, "应淘汰最旧的 3 个缩略图");
        // 只剩最新的两个（索引 3、4），总占用 200 字节
        assert!(!dir.path().join(thumb_name(0)).exists());
        assert!(!dir.path().join(thumb_name(2)).exists());
        assert!(dir.path().join(thumb_name(3)).exists());
        assert!(dir.path().join(thumb_name(4)).exists());
        let remaining: u64 = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.metadata().unwrap().len())
            .sum();
        assert!(remaining <= 250);
    }

    #[test]
    fn enforce_limit_only_touches_parseable_thumbnails() {
        let dir = tempfile::TempDir::new().unwrap();
        let old = dir.path().join(thumb_name(1));
        let new = dir.path().join(thumb_name(2));
        fs::write(&old, vec![0u8; 100]).unwrap();
        fs::write(&new, vec![0u8; 100]).unwrap();
        set_mtime_secs(&old, 10);
        set_mtime_secs(&new, 20);
        // 非本程序文件与临时文件即使更旧、更大也不能被统计或删除
        let foreign = dir.path().join("manual-cover.jpg");
        let tmp = dir.path().join(".writing.tmp");
        fs::write(&foreign, vec![0u8; 500]).unwrap();
        fs::write(&tmp, vec![0u8; 500]).unwrap();
        set_mtime_secs(&foreign, 1);
        set_mtime_secs(&tmp, 1);
        fs::create_dir(dir.path().join("sub")).unwrap();

        let removed = enforce_thumbnail_cache_limit_in_dir(dir.path(), 150);
        assert_eq!(removed, 1);
        assert!(!old.exists(), "最旧的合法缩略图被淘汰");
        assert!(new.exists());
        assert!(foreign.exists(), "外部文件不得被删除");
        assert!(tmp.exists(), "临时文件不得被删除");

        // 目录里只有非缩略图文件时，预算为 0 也不删任何文件
        let foreign_only = tempfile::TempDir::new().unwrap();
        fs::write(foreign_only.path().join("note.jpg"), vec![0u8; 100]).unwrap();
        fs::write(foreign_only.path().join(".x.tmp"), b"tmp").unwrap();
        assert_eq!(
            enforce_thumbnail_cache_limit_in_dir(foreign_only.path(), 0),
            0
        );
        assert!(foreign_only.path().join("note.jpg").exists());
    }

    #[test]
    fn invalidate_thumbnails_clears_memory_cache_even_when_disk_files_missing() {
        let dir = tempfile::TempDir::new().unwrap();
        let song = "/music/external-cleaned.mp3";
        let memory_key = dir.path().join("memory-only-entry.jpg");
        memory_cache_insert(memory_key.clone(), "stale-base64".to_string());
        assert!(memory_cache_get(&memory_key).is_some());

        // 磁盘缩略图已被外部清理：removed = 0，但进程内旧图也必须失效
        let removed = invalidate_thumbnails_in_dir(dir.path(), &[song.to_string()]);
        assert_eq!(removed, 0);
        assert_eq!(memory_cache_get(&memory_key), None);

        // 仍能按路径 hash 删除磁盘上存在的所有档位缩略图
        let hash = path_to_hash(song);
        let small = dir
            .path()
            .join(thumbnail_filename(&hash, 1700000000, THUMBNAIL_SMALL_SIZE));
        let large = dir
            .path()
            .join(thumbnail_filename(&hash, 1700000000, THUMBNAIL_LARGE_SIZE));
        let other_hash = path_to_hash("/music/other.mp3");
        let other = dir.path().join(thumbnail_filename(
            &other_hash,
            1700000000,
            THUMBNAIL_SMALL_SIZE,
        ));
        fs::write(&small, [0xFF, 0xD8, 0xFF, 0xD9]).unwrap();
        fs::write(&large, [0xFF, 0xD8, 0xFF, 0xD9]).unwrap();
        fs::write(&other, [0xFF, 0xD8, 0xFF, 0xD9]).unwrap();
        memory_cache_insert(small.clone(), "stale-small".to_string());

        let removed = invalidate_thumbnails_in_dir(dir.path(), &[song.to_string()]);
        assert_eq!(removed, 2);
        assert!(!small.exists());
        assert!(!large.exists());
        assert!(other.exists());
        assert_eq!(memory_cache_get(&small), None);
    }

    #[test]
    fn memory_cache_uses_lru_not_fifo() {
        let mut cache = ThumbnailMemoryCache::with_limit(10);
        cache.insert(PathBuf::from("a"), "aaa".to_string());
        cache.insert(PathBuf::from("b"), "bbb".to_string());
        // a 被访问后成为最近使用；随后插入 c 达到 9 字节，再插入 d 超预算
        assert_eq!(cache.get(Path::new("a")).as_deref(), Some("aaa"));
        cache.insert(PathBuf::from("c"), "ccc".to_string());
        cache.insert(PathBuf::from("d"), "ddd".to_string());
        assert_eq!(cache.get(Path::new("b")), None, "最久未访问的 b 应被淘汰");
        assert!(cache.get(Path::new("a")).is_some());
        assert!(cache.get(Path::new("c")).is_some());
        assert!(cache.get(Path::new("d")).is_some());
        assert!(cache.bytes <= 10);
    }

    #[test]
    fn memory_cache_update_refreshes_recency_and_rejects_oversized() {
        let mut cache = ThumbnailMemoryCache::with_limit(10);
        cache.insert(PathBuf::from("a"), "aaa".to_string());
        cache.insert(PathBuf::from("b"), "bbb".to_string());
        // 覆盖已有 key 也必须刷新 recency
        cache.insert(PathBuf::from("a"), "aa2".to_string());
        cache.insert(PathBuf::from("c"), "ccc".to_string());
        cache.insert(PathBuf::from("d"), "ddd".to_string());
        assert_eq!(cache.get(Path::new("b")), None);
        assert_eq!(cache.get(Path::new("a")).as_deref(), Some("aa2"));
        assert_eq!(
            cache.order.len(),
            cache.entries.len(),
            "顺序队列不能有重复项"
        );

        // 单条 >= limit/2 直接拒绝
        let mut small = ThumbnailMemoryCache::with_limit(10);
        small.insert(PathBuf::from("big"), "12345".to_string());
        assert!(small.entries.is_empty());
        assert_eq!(small.bytes, 0);
    }

    #[test]
    fn read_valid_thumbnail_file_rejects_and_removes_broken_cache() {
        let dir = tempfile::TempDir::new().unwrap();
        let valid = dir.path().join("valid.jpg");
        fs::write(&valid, [0xFF, 0xD8, 0x00, 0x01, 0xFF, 0xD9]).unwrap();
        assert_eq!(read_valid_thumbnail_file(&valid).unwrap().len(), 6);
        assert!(valid.exists());

        let cases: Vec<(&str, Vec<u8>)> = vec![
            ("empty.jpg", Vec::new()),
            ("truncated.jpg", vec![0xFF, 0xD8, 0x01, 0x02]),
            ("garbage.jpg", b"not-a-jpeg".to_vec()),
            ("no-eoi.jpg", vec![0xFF, 0xD8, 0x00, 0x01, 0x02]),
        ];
        for (name, bytes) in cases {
            let path = dir.path().join(name);
            fs::write(&path, &bytes).unwrap();
            assert_eq!(read_valid_thumbnail_file(&path), None, "{name} 应判为损坏");
            assert!(!path.exists(), "{name} 应被删除以便重新生成");
        }
        assert_eq!(
            read_valid_thumbnail_file(&dir.path().join("missing.jpg")),
            None
        );
    }

    #[test]
    fn create_thumbnail_writes_valid_jpeg_without_tmp_leftovers() {
        let dir = tempfile::TempDir::new().unwrap();
        let cache_dir = dir.path().join("thumbs");
        fs::create_dir_all(&cache_dir).unwrap();
        let song = dir.path().join("song.mp3");
        fs::write(&song, b"audio").unwrap();

        let img = image::RgbImage::from_fn(32, 32, |x, y| {
            image::Rgb([(x * 8) as u8, (y * 8) as u8, 128])
        });
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();

        let encoded = create_thumbnail_in_dir(
            &cache_dir,
            &png,
            song.to_str().unwrap(),
            THUMBNAIL_SMALL_SIZE,
        )
        .unwrap();
        let bytes = STANDARD.decode(&encoded).unwrap();
        assert!(is_valid_jpeg_bytes(&bytes));
        let names: Vec<String> = fs::read_dir(&cache_dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names.len(), 1, "不应残留 .tmp 文件: {names:?}");
        let written = fs::read(cache_dir.join(&names[0])).unwrap();
        assert_eq!(written, bytes);
        assert_eq!(
            read_valid_thumbnail_file(&cache_dir.join(&names[0])).as_deref(),
            Some(bytes.as_slice())
        );
    }

    #[test]
    fn create_thumbnails_for_paths_shares_one_generation_without_tmp_files() {
        let dir = tempfile::TempDir::new().unwrap();
        let cache_dir = dir.path().join("thumbs");
        fs::create_dir_all(&cache_dir).unwrap();
        let paths: Vec<String> = (0..3)
            .map(|i| {
                let song = dir.path().join(format!("song-{i}.mp3"));
                fs::write(&song, b"audio").unwrap();
                song.to_string_lossy().to_string()
            })
            .collect();

        let img = image::RgbImage::from_fn(32, 32, |x, y| {
            image::Rgb([(x * 7) as u8, (y * 5) as u8, 100])
        });
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();

        let result =
            create_thumbnails_for_paths_in_dir(&cache_dir, &png, &paths, THUMBNAIL_SMALL_SIZE);

        assert_eq!(result.len(), paths.len());
        let encoded = result.get(&paths[0]).expect("首个路径应返回缩略图").clone();
        let bytes = STANDARD.decode(&encoded).unwrap();
        assert!(is_valid_jpeg_bytes(&bytes));
        for path in &paths {
            assert_eq!(
                result.get(path),
                Some(&encoded),
                "同封面路径应返回同一份结果"
            );
        }
        let names: Vec<String> = fs::read_dir(&cache_dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names.len(), paths.len(), "每个路径应各有一份缓存且无 .tmp");
        assert!(!names.iter().any(|name| name.ends_with(".tmp")));
        for path in &paths {
            let cache_path = thumbnail_path_in_dir(&cache_dir, path, THUMBNAIL_SMALL_SIZE).unwrap();
            assert_eq!(read_valid_thumbnail_file(&cache_path), Some(bytes.clone()));
        }
    }

    #[test]
    fn prewarm_generates_all_target_sizes_for_each_path() {
        let dir = tempfile::TempDir::new().unwrap();
        let cache_dir = dir.path().join("thumbs");
        fs::create_dir_all(&cache_dir).unwrap();
        let paths: Vec<String> = (0..2)
            .map(|i| {
                let song = dir.path().join(format!("prewarm-{i}.mp3"));
                fs::write(&song, b"audio").unwrap();
                song.to_string_lossy().to_string()
            })
            .collect();

        let img = image::RgbImage::from_fn(96, 96, |x, y| {
            image::Rgb([(x * 5) as u8, (y * 4) as u8, 80])
        });
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();

        let written = prewarm_thumbnails_for_paths_in_dir(
            &cache_dir,
            &png,
            &paths,
            &SCAN_PREWARM_THUMBNAIL_SIZES,
        );
        assert_eq!(
            written,
            paths.len() * SCAN_PREWARM_THUMBNAIL_SIZES.len(),
            "每个路径的每个目标档位都应写入成功"
        );
        for path in &paths {
            for &size in &SCAN_PREWARM_THUMBNAIL_SIZES {
                let cache_path = thumbnail_path_in_dir(&cache_dir, path, size).unwrap();
                let bytes = read_valid_thumbnail_file(&cache_path)
                    .unwrap_or_else(|| panic!("缺少预热缩略图: {:?}", cache_path));
                let decoded = image::load_from_memory(&bytes).unwrap();
                assert_eq!(decoded.width(), size);
                assert_eq!(decoded.height(), size);
                let expected_cache = STANDARD.encode(&bytes);
                assert_eq!(
                    memory_cache_get(&cache_path),
                    Some(expected_cache),
                    "预热生成的缩略图应同步进入进程内缓存，避免冷启动首屏回读磁盘"
                );
            }
        }
    }

    #[test]
    fn prewarm_returns_zero_for_invalid_cover_or_empty_sizes() {
        let dir = tempfile::TempDir::new().unwrap();
        let cache_dir = dir.path().join("thumbs");
        fs::create_dir_all(&cache_dir).unwrap();
        let song = dir.path().join("bad.mp3");
        fs::write(&song, b"audio").unwrap();
        let paths = vec![song.to_string_lossy().to_string()];
        assert_eq!(
            prewarm_thumbnails_for_paths_in_dir(&cache_dir, b"not an image", &paths, &[112]),
            0
        );
        assert_eq!(
            prewarm_thumbnails_for_paths_in_dir(&cache_dir, &[0xFF, 0xD8], &paths, &[]),
            0
        );
    }

    #[test]
    fn create_thumbnails_for_paths_returns_empty_for_invalid_cover() {
        let dir = tempfile::TempDir::new().unwrap();
        let song = dir.path().join("song.mp3");
        fs::write(&song, b"audio").unwrap();
        let cache_dir = dir.path().join("thumbs");
        fs::create_dir_all(&cache_dir).unwrap();

        let result = create_thumbnails_for_paths_in_dir(
            &cache_dir,
            b"not an image",
            &[song.to_string_lossy().to_string()],
            THUMBNAIL_SMALL_SIZE,
        );

        assert!(result.is_empty());
        assert_eq!(fs::read_dir(&cache_dir).unwrap().count(), 0);
    }

    #[test]
    fn cleanup_empty_library_removes_parseable_thumbnails_only() {
        let dir = tempfile::TempDir::new().unwrap();
        let thumb_a = dir.path().join(thumb_name(1));
        let thumb_b = dir.path().join(thumb_name(2));
        fs::write(&thumb_a, b"a").unwrap();
        fs::write(&thumb_b, b"b").unwrap();
        let foreign = dir.path().join("manual.jpg");
        let tmp = dir.path().join(".tmp.tmp");
        fs::write(&foreign, b"keep").unwrap();
        fs::write(&tmp, b"tmp").unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();

        // 空曲库（成功读到 0 首歌）应清理所有可解析缩略图，不能直接跳过；
        // 非本程序文件 / 临时文件 / 子目录仍然保留。
        let removed = cleanup_orphan_thumbnails_in_dir(dir.path(), &[]);
        assert_eq!(removed, 2);
        assert!(!thumb_a.exists());
        assert!(!thumb_b.exists());
        assert!(foreign.exists());
        assert!(tmp.exists());
        assert!(dir.path().join("sub").exists());
    }

    #[test]
    fn cleanup_keeps_valid_thumbnail_when_source_mtime_matches() {
        let dir = tempfile::TempDir::new().unwrap();
        let song = dir.path().join("song.mp3");
        fs::write(&song, b"audio").unwrap();
        let mtime = get_source_mtime(song.to_str().unwrap()).unwrap();
        let name = thumbnail_filename(
            &path_to_hash(song.to_str().unwrap()),
            mtime,
            THUMBNAIL_SMALL_SIZE,
        );
        let thumb = dir.path().join(&name);
        fs::write(&thumb, b"x").unwrap();

        let removed =
            cleanup_orphan_thumbnails_in_dir(dir.path(), &[song.to_string_lossy().to_string()]);
        assert_eq!(removed, 0);
        assert!(thumb.exists());

        // 源文件 mtime 变化后旧缩略图应判失效并删除
        let stale_name = thumbnail_filename(
            &path_to_hash(song.to_str().unwrap()),
            mtime.wrapping_add(1),
            THUMBNAIL_SMALL_SIZE,
        );
        let stale = dir.path().join(stale_name);
        fs::write(&stale, b"x").unwrap();
        let removed =
            cleanup_orphan_thumbnails_in_dir(dir.path(), &[song.to_string_lossy().to_string()]);
        assert_eq!(removed, 1);
        assert!(!stale.exists());
        assert!(thumb.exists());
    }
}
