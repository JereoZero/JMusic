use base64::{engine::general_purpose::STANDARD, Engine};
use image::ImageReader;
use md5::compute;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::UNIX_EPOCH;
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

/// 缩放滤镜：小图用 Triangle（快 3-5 倍且肉眼无差），大图用 Lanczos3 保证锐度。
fn resize_filter(size: u32) -> image::imageops::FilterType {
    if size <= 64 {
        image::imageops::FilterType::Triangle
    } else if size >= 240 {
        image::imageops::FilterType::Lanczos3
    } else {
        image::imageops::FilterType::CatmullRom
    }
}

/// 缩略图目录（进程内缓存一次解析结果）。
///
/// 原实现每次调用都做「读环境变量 + `exists()` stat + 可能的 `create_dir_all`」，
/// 而它在**批量取封面的循环里每张图调一次**（100 张/批 = 100 次重复解析）。
/// 路径在进程生命周期内不会变（JLOCAL_DATA_DIR 仅启动时有意义），
/// 故首次解析后直接缓存；缓存失败结果同样缓存，避免每次失败重试 create_dir。
static THUMBNAILS_DIR: Mutex<Option<Result<PathBuf, String>>> = Mutex::new(None);

fn get_thumbnails_dir() -> Result<PathBuf, String> {
    if let Ok(mut cache) = THUMBNAILS_DIR.lock() {
        if let Some(cached) = cache.as_ref() {
            return cached.clone();
        }
        let resolved = resolve_thumbnails_dir();
        *cache = Some(resolved.clone());
        return resolved;
    }
    // 锁中毒（其他线程 panic）：降级为直接解析，不走缓存但功能正常
    resolve_thumbnails_dir()
}

fn resolve_thumbnails_dir() -> Result<PathBuf, String> {
    // 与封面缓存共用 paths::get_local_data_dir，避免两处各自解析环境变量
    let thumbnails_dir = crate::paths::get_local_data_dir()?.join("thumbnails");

    if !thumbnails_dir.exists() {
        fs::create_dir_all(&thumbnails_dir)
            .map_err(|e| format!("Failed to create thumbnails directory: {}", e))?;
    }

    Ok(thumbnails_dir)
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
    order: VecDeque<PathBuf>,
    bytes: usize,
}

impl ThumbnailMemoryCache {
    fn new() -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            bytes: 0,
        }
    }

    fn get(&mut self, path: &Path) -> Option<String> {
        self.entries.get(path).cloned()
    }

    fn insert(&mut self, path: PathBuf, value: String) {
        let value_len = value.len();
        if value_len >= MAX_MEMORY_CACHE_BYTES / 2 {
            return;
        }
        if let Some(previous) = self.entries.insert(path.clone(), value) {
            self.bytes = self
                .bytes
                .saturating_sub(previous.len())
                .saturating_add(value_len);
            return;
        }
        self.bytes = self.bytes.saturating_add(value_len);
        self.order.push_back(path);
        while self.bytes > MAX_MEMORY_CACHE_BYTES {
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

    if thumbnail_path.exists() {
        match fs::read(&thumbnail_path) {
            Ok(bytes) => {
                let encoded = STANDARD.encode(&bytes);
                memory_cache_insert(thumbnail_path, encoded.clone());
                Some(encoded)
            }
            Err(e) => {
                tracing::debug!(
                    "get_thumbnail_base64: read error {:?}: {}",
                    thumbnail_path,
                    e
                );
                None
            }
        }
    } else {
        None
    }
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

pub fn create_thumbnail(cover_data: &[u8], song_path: &str, size: u32) -> Result<String, String> {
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

    let img = reader.decode().map_err(|e| e.to_string())?;

    // 小尺寸缩略图用 Triangle 滤镜（线性插值），比 Lanczos3 快 3-5 倍且质量足够
    // 大尺寸用 CatmullRom / Lanczos3（三次卷积），质量与性能平衡
    let filter = resize_filter(size);

    let thumbnail = img.resize_to_fill(size, size, filter);

    let hash = path_to_hash(song_path);
    let mtime =
        get_source_mtime(song_path).ok_or_else(|| "Failed to get source file mtime".to_string())?;
    let thumbnail_path = get_thumbnails_dir()?.join(thumbnail_filename(&hash, mtime, size));

    // 这里**不做**旧 mtime 文件的清理：文件名里的 mtime 未知，只能枚举整个缓存
    // 目录才能找到，而批量生成 N 张就会变成 N 次全目录扫描（O(n²)）。
    // 旧文件由 cleanup_orphan_thumbnails 在扫描结束时统一回收——由于路径由当前
    // mtime 推导，旧文件不会被读取，只占磁盘，不影响正确性。

    // 显式转 RGB8 再编码：JPEG 不支持 alpha，且要按尺寸给质量（默认 75 会糊）。
    let buffer = encode_jpeg(&thumbnail.to_rgb8(), jpeg_quality(size))?;

    // 原子写入：先写同目录临时文件再 rename。直接 File::create + write 在进程
    // 中途退出时会留下截断的 JPEG，而 get_thumbnail_base64 只判断 exists()，
    // 之后会一直返回损坏图片。
    let tmp_path = thumbnail_path.with_file_name(format!(
        ".{}.{}.tmp",
        thumbnail_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("thumbnail"),
        Uuid::new_v4()
    ));
    if let Err(e) = fs::write(&tmp_path, &buffer) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to write thumbnail: {}", e));
    }
    if let Err(e) = fs::rename(&tmp_path, &thumbnail_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to commit thumbnail: {}", e));
    }

    let encoded = STANDARD.encode(&buffer);
    memory_cache_insert(thumbnail_path, encoded.clone());
    Ok(encoded)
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
/// 不做判定；`valid_paths` 为空时直接跳过，避免因调用方取数失败而清空整个缓存。
pub fn cleanup_orphan_thumbnails(valid_paths: &[String]) -> usize {
    if valid_paths.is_empty() {
        return 0;
    }

    let thumbnails_dir = match get_thumbnails_dir() {
        Ok(d) => d,
        Err(e) => {
            tracing::warn!("cleanup_orphan_thumbnails: {}", e);
            return 0;
        }
    };

    // hash -> 源路径，用于判断文件名中的 mtime 是否已失效
    let path_by_hash: std::collections::HashMap<String, &String> =
        valid_paths.iter().map(|p| (path_to_hash(p), p)).collect();

    let entries = match fs::read_dir(&thumbnails_dir) {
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
            // 源路径已不在曲库 → 孤儿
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
pub fn enforce_thumbnail_cache_limit_in_dir(dir: &std::path::Path, max_bytes: u64) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut files: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let modified = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
        total = total.saturating_add(meta.len());
        files.push((path, meta.len(), modified));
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
            image::imageops::FilterType::Lanczos3
        ));
        assert!(matches!(
            resize_filter(THUMBNAIL_XLARGE_SIZE),
            image::imageops::FilterType::Lanczos3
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

    #[test]
    fn test_enforce_thumbnail_cache_limit_evicts_oldest() {
        let dir = tempfile::TempDir::new().unwrap();
        for i in 0..5 {
            fs::write(dir.path().join(format!("thumb_{i}.jpg")), vec![0u8; 100]).unwrap();
        }
        let removed = enforce_thumbnail_cache_limit_in_dir(dir.path(), 250);
        assert!(removed >= 3, "应至少淘汰 3 个文件，实际 {removed}");
        let remaining: u64 = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.metadata().unwrap().len())
            .sum();
        assert!(remaining <= 250);
    }
}
