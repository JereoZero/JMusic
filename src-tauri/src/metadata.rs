use lofty::ape::{ApeFile, APE_PICTURE_TYPES};
use lofty::config::ParseOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, ItemValue};
use std::path::Path;

#[derive(Debug, Clone)]
pub struct Metadata {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub duration: f64,
    pub track_number: Option<u32>,
    /// 封面原始图片字节（超过上限时已缩放重编码）；由调用方决定落盘或
    /// 在 IPC 边界再 base64 编码，扫描链路不再做 base64 编码→解码往返。
    pub cover: Option<Vec<u8>>,
}

pub struct MetadataExtractor;

#[cfg(feature = "pro-formats")]
fn is_pro_format_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(crate::constants::is_pro_library_extension_enabled)
        .unwrap_or(false)
}

impl MetadataExtractor {
    pub fn new() -> Self {
        Self
    }

    pub async fn extract(&self, path: &str) -> anyhow::Result<Metadata> {
        let path = path.to_string();
        tokio::task::spawn_blocking(move || Self::extract_blocking(&path)).await?
    }

    pub fn extract_blocking(path: &str) -> anyhow::Result<Metadata> {
        let path = Path::new(path);
        // MPC 优先走 FFprobe 兜底：lofty 读到的 SV7 时长不裁剪 gapless（1.0188s 而非
        // 1.0000s），且 APEv2 图片项需要由 FFmpeg 按 attached_pic 流解码。
        // MKA 是 Matroska 容器，lofty 不解析；AC-3 / E-AC-3 / DTS / DTS-HD 裸流
        // 同样没有 lofty 可读的标签结构，直接走 FFprobe（DTSHDHDR 头部内容时长由
        // `probe_metadata` 按 AUPR-HDR 的原始样本数修正）。
        #[cfg(feature = "pro-formats")]
        if is_pro_format_path(path)
            && path
                .extension()
                .and_then(|ext| ext.to_str())
                .map(str::to_ascii_lowercase)
                .is_some_and(|ext| {
                    matches!(
                        ext.as_str(),
                        "mpc" | "mka" | "ac3" | "eac3" | "dts" | "dtshd"
                    )
                })
        {
            if let Ok(metadata) = Self::extract_with_ffprobe(path) {
                return Ok(metadata);
            }
        }
        match Self::extract_with_lofty(path) {
            Ok(metadata) => Ok(metadata),
            Err(error) => {
                // Pro 构建新增的 WMA/TAK/TTA 不在 lofty 支持范围内，用 FFprobe 兜底读取
                // 标题/歌手/专辑/时长；MPC 还会用官方头部规则覆盖 FFprobe 不准确的时长；
                // APE 可由 lofty 读取属性与 APEv2 文本标签，
                // 其封面由 `extract_ape_cover` 直接解析 ApeTag 二进制图片项。
                // 标准版行为保持不变。
                #[cfg(feature = "pro-formats")]
                if is_pro_format_path(path) {
                    if let Ok(metadata) = Self::extract_with_ffprobe(path) {
                        return Ok(metadata);
                    }
                }
                Err(error)
            }
        }
    }

    fn extract_with_lofty(path: &Path) -> anyhow::Result<Metadata> {
        let tagged_file = Probe::open(path)?.read()?;
        let properties = tagged_file.properties();

        let mut duration = properties.duration().as_secs_f64();
        let extension = path
            .extension()
            .and_then(|ext| ext.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();
        if extension == "mp3" {
            // lofty 对无 Xing 的 VBR MP3 只能给出估算时长（2.04s 的文件会报成 0.45s），
            // 对有 LAME 标签的 MP3 也未扣除编码延迟/尾部填充；改用共享的 MP3 帧扫描结果。
            if let Some(exact) = crate::mp3_scan::mp3_duration_seconds(path) {
                duration = exact;
            }
        } else if matches!(extension.as_str(), "m4a" | "alac") {
            // AAC M4A 以 edit list 的播放段（扣除 priming/尾部填充）为准；lofty 读到的是
            // mdhd 原始时长（2.000s 的 AAC 会报 2.043s）。ALAC 的 edit list 起点为 0 且
            // 播放段等于原始时长，同样不会引入偏差。
            if let Some(edit) = crate::mp4_edit::parse_mp4_audio_edit(path) {
                if edit.media_timescale > 0 && edit.playable_duration > 0 {
                    duration = edit.playable_duration as f64 / f64::from(edit.media_timescale);
                }
            }
        }

        let (title, artist, album, track_number) = if let Some(tag) = tagged_file.primary_tag() {
            (
                tag.title().map(|s| s.to_string()),
                tag.artist().map(|s| s.to_string()),
                tag.album().map(|s| s.to_string()),
                tag.track(),
            )
        } else {
            (None, None, None, None)
        };

        // 专辑歌手（ALBUMARTIST / TPE2 / aART）用于专辑聚合：合作歌曲的 ARTIST 可能是
        // 多位歌手拼接，但 ALBUMARTIST 仍是专辑主歌手，不能让合唱曲被拆成独立专辑。
        let album_artist = tagged_file
            .primary_tag()
            .and_then(|tag| tag.get_string(ItemKey::AlbumArtist))
            .or_else(|| {
                tagged_file
                    .tags()
                    .iter()
                    .find_map(|tag| tag.get_string(ItemKey::AlbumArtist))
            })
            .map(|s| s.to_string())
            .filter(|s| !s.trim().is_empty());

        let cover = Self::extract_cover(&tagged_file).or_else(|| Self::extract_ape_cover(path));

        Ok(Metadata {
            title,
            artist,
            album,
            album_artist,
            duration,
            track_number,
            cover,
        })
    }

    #[cfg(feature = "pro-formats")]
    fn extract_with_ffprobe(path: &Path) -> anyhow::Result<Metadata> {
        let probe = crate::ffmpeg_decoder::probe_metadata(path)
            .map_err(|error| anyhow::anyhow!(error.to_string()))?;
        // ffprobe 已识别封面流时再由 FFmpeg 解码出图片字节；封面提取失败只丢封面，
        // 不阻断标题/歌手/专辑/时长兜底，保持扫描能正常入库。
        let cover = probe
            .cover_stream_index
            .and_then(|stream_index| {
                match crate::ffmpeg_decoder::extract_embedded_cover(path, stream_index) {
                    Ok(bytes) => bytes,
                    Err(error) => {
                        tracing::debug!(
                            "Failed to extract embedded cover from {:?}: {}",
                            path,
                            error
                        );
                        None
                    }
                }
            })
            .and_then(|bytes| prepare_cover(&bytes));
        Ok(Metadata {
            title: probe.title,
            artist: probe.artist,
            album: probe.album,
            album_artist: probe.album_artist.filter(|value| !value.trim().is_empty()),
            duration: probe.duration,
            track_number: probe.track_number,
            cover,
        })
    }

    fn extract_cover(tagged_file: &lofty::file::TaggedFile) -> Option<Vec<u8>> {
        if let Some(tag) = tagged_file.primary_tag() {
            if let Some(picture) = tag.pictures().first() {
                return prepare_cover(picture.data());
            }
        }

        for tag in tagged_file.tags() {
            if let Some(picture) = tag.pictures().first() {
                return prepare_cover(picture.data());
            }
        }

        None
    }

    /// APEv2 的图片以二进制标签项保存在 `ApeTag`，lofty 0.26 的通用 `Tag`
    /// 不会把它们放进 `Tag::pictures()`；这里直接读取 ApeFile 的 ApeTag，
    /// 优先 Front，其次其余 APE_PICTURE_TYPES。
    fn extract_ape_cover(path: &Path) -> Option<Vec<u8>> {
        let is_ape = path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("ape"));
        if !is_ape {
            return None;
        }
        let mut file = std::fs::File::open(path).ok()?;
        // 音频属性已由上方 `Probe::read` 读取，这里只需要 APEv2 标签，跳过重复解析。
        let ape_file =
            ApeFile::read_from(&mut file, ParseOptions::new().read_properties(false)).ok()?;
        let tag = ape_file.ape()?;
        let mut keys = Vec::with_capacity(APE_PICTURE_TYPES.len());
        keys.push("Cover Art (Front)");
        keys.extend(
            APE_PICTURE_TYPES
                .iter()
                .copied()
                .filter(|key| *key != "Cover Art (Front)"),
        );
        for key in keys {
            let Some(item) = tag.get(key) else {
                continue;
            };
            let ItemValue::Binary(bytes) = item.value() else {
                continue;
            };
            let Ok(picture) = lofty::picture::Picture::from_ape_bytes(key, bytes) else {
                continue;
            };
            if let Some(cover) = prepare_cover(picture.data()) {
                return Some(cover);
            }
        }
        None
    }
}

/// 单张嵌入封面允许的最大原始字节数（20 MB）。
///
/// 封面由调用方直接落盘为缓存文件，IPC 返回时才会 base64 编码（膨胀 ~33%）。
/// 不设上限时，损坏或刻意构造的音频源可携带数百 MB 的 APIC 帧，导致内存/磁盘/IPC
/// 一起膨胀甚至拖垮应用。超过上限的封面会先尝试缩小重编码（见 `shrink_oversized_cover`），
/// 无法缩小时才丢弃（返回 None），不影响其余元数据。
const MAX_EMBEDDED_COVER_BYTES: usize = 20 * 1024 * 1024;

/// 超限封面缩放后的最大边长（像素）。
///
/// 1200px 足以覆盖详情头（160px）与歌词页（280px）在 3x 屏上的显示需求，
/// 同时把 2000×2000 的无损 PNG 压到几百 KB。
const OVERSIZED_COVER_MAX_EDGE: u32 = 1200;

/// 超限封面重编码的 JPEG 质量。
const OVERSIZED_COVER_JPEG_QUALITY: u8 = 90;

fn prepare_cover(data: &[u8]) -> Option<Vec<u8>> {
    if data.len() <= MAX_EMBEDDED_COVER_BYTES {
        return Some(data.to_vec());
    }

    // 超限不再直接丢弃：高清封面（2000px 无损 PNG 动辄 6-8 MB）在库里很常见，
    // 丢弃等于这些歌永远没有封面。改为缩小 + 转 JPEG 后再入库。
    match shrink_oversized_cover(data) {
        Some(shrunk) => Some(shrunk),
        None => {
            tracing::debug!(
                "Skipping embedded cover: {} bytes exceeds limit {} and could not be shrunk",
                data.len(),
                MAX_EMBEDDED_COVER_BYTES
            );
            None
        }
    }
}

/// 把超限封面缩到 `OVERSIZED_COVER_MAX_EDGE` 并转成 JPEG。
///
/// 解码同样要防 decompression bomb：限制解码尺寸与分配上限，与 thumbnail 保持一致。
/// 解码/编码失败返回 None，调用方退回「丢弃封面」的旧行为。
fn shrink_oversized_cover(data: &[u8]) -> Option<Vec<u8>> {
    use image::ImageReader;
    use std::io::Cursor;

    let mut reader = ImageReader::new(Cursor::new(data))
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);

    let img = reader.decode().ok()?;
    let resized = img.resize(
        OVERSIZED_COVER_MAX_EDGE,
        OVERSIZED_COVER_MAX_EDGE,
        image::imageops::FilterType::Lanczos3,
    );

    // JPEG 不支持 alpha，统一转 RGB8
    let encoded =
        crate::thumbnail::encode_jpeg(&resized.to_rgb8(), OVERSIZED_COVER_JPEG_QUALITY).ok()?;

    // 极端情况下缩放后仍超限（如纯噪声图），宁可丢弃也不要撑爆 DB/IPC
    if encoded.len() > MAX_EMBEDDED_COVER_BYTES {
        return None;
    }
    Some(encoded)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepare_cover_accepts_normal_size() {
        let data = vec![0u8; 1024];
        let prepared = prepare_cover(&data).expect("正常尺寸封面应被保留");
        assert_eq!(prepared, data, "正常尺寸封面应原样返回原始字节");
    }

    #[test]
    fn prepare_cover_rejects_oversized_undecodable() {
        // 超限且无法解码（非图片数据）时才丢弃，避免膨胀内存/磁盘/IPC
        let data = vec![0u8; MAX_EMBEDDED_COVER_BYTES + 1];
        assert!(prepare_cover(&data).is_none());
    }

    #[test]
    fn prepare_cover_shrinks_oversized_image() {
        // 真实场景：2000×2000 无损 PNG 约 8 MB，在 20 MB 上限内会原样保留；
        // 更大的高清 PNG 仍可能超过 20 MB，此时应缩小并转 JPEG，而不是整首歌丢掉封面。
        // 用伪随机噪声填充：平滑渐变会被 PNG 压缩得很小，测不到超限分支。
        // 1500×1500 噪声 PNG 约 6.7 MB，再附加一个 20 MB 的 PNG 辅助块（解码器会跳过）
        // 把文件推过上限，既保持解码尺寸小、测试快，又能走完整的 encode_cover 分支。
        let (w, h) = (1500u32, 1500u32);
        let mut raw = Vec::with_capacity((w * h * 3) as usize);
        let mut state: u32 = 0x1234_5678;
        for _ in 0..(w * h * 3) {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            raw.push((state >> 24) as u8);
        }
        let img = image::RgbImage::from_raw(w, h, raw).expect("噪声图应能构造");
        let mut png = Vec::new();
        image::ImageEncoder::write_image(
            image::codecs::png::PngEncoder::new(&mut png),
            img.as_raw(),
            img.width(),
            img.height(),
            image::ExtendedColorType::Rgb8,
        )
        .unwrap();

        // 在 IEND（文件末尾 12 字节）之前插入一个未知的辅助块（ancillary chunk），
        // 仅用于撑大文件体积；类型名 "ruSt" 符合 PNG 块命名规则（私有 + 可安全复制）。
        let pad_len = MAX_EMBEDDED_COVER_BYTES;
        let mut chunk = Vec::with_capacity(12 + pad_len);
        chunk.extend_from_slice(&(pad_len as u32).to_be_bytes());
        chunk.extend_from_slice(b"ruSt");
        chunk.resize(chunk.len() + pad_len, 0u8);
        let crc = crc32fast::hash(&chunk[4..]);
        chunk.extend_from_slice(&crc.to_be_bytes());

        let mut oversized = Vec::with_capacity(png.len() + chunk.len());
        oversized.extend_from_slice(&png[..png.len() - 12]);
        oversized.extend_from_slice(&chunk);
        oversized.extend_from_slice(&png[png.len() - 12..]);
        assert!(
            oversized.len() > MAX_EMBEDDED_COVER_BYTES,
            "测试素材应超限，实际 {} 字节",
            oversized.len()
        );

        let shrunk = prepare_cover(&oversized).expect("超限但可解码的封面应缩小后保留");
        assert!(
            shrunk.len() <= MAX_EMBEDDED_COVER_BYTES,
            "缩小后仍应低于上限，实际 {} 字节",
            shrunk.len()
        );

        let out = image::load_from_memory(&shrunk).expect("缩小后的封面应可解码");
        assert!(out.width() <= OVERSIZED_COVER_MAX_EDGE);
        assert!(out.height() <= OVERSIZED_COVER_MAX_EDGE);
    }

    #[test]
    fn prepare_cover_accepts_exact_limit() {
        // 边界：恰好等于上限应放行（判断用 > 而非 >=）
        let data = vec![0u8; MAX_EMBEDDED_COVER_BYTES];
        assert!(prepare_cover(&data).is_some());
    }

    /// APE 真实样本：Lofty 原生读取属性与 APEv2 标签/封面，产品元数据入口
    /// 不依赖 FFprobe 兜底也能拿到正确时长、标签和 32×32 封面。
    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_ape_fixtures_extract_metadata_and_cover() {
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        for name in [
            "ape_16_stereo_c1000.ape",
            "ape_16_stereo_c2000.ape",
            "ape_16_stereo_c3000.ape",
            "ape_16_stereo_c4000.ape",
            "ape_16_stereo_c5000.ape",
            "ape_16_mono_c2000.ape",
            "ape_24_stereo_c2000.ape",
            "ape_24_mono_c2000.ape",
        ] {
            let path = fixture_dir.join(name);
            let metadata = MetadataExtractor::extract_with_lofty(&path)
                .unwrap_or_else(|error| panic!("lofty extract {name}: {error}"));
            assert!(
                (metadata.duration - 1.0).abs() < 0.01,
                "{name} duration should be 1s, got {}",
                metadata.duration
            );
            assert!(metadata.title.is_none(), "{name} should have no title tag");
            assert!(metadata.cover.is_none(), "{name} should have no cover");
        }

        let tagged = fixture_dir.join("ape_16_stereo_tagged.ape");
        let metadata = MetadataExtractor::extract_blocking(tagged.to_str().unwrap())
            .expect("APE tagged fixture metadata");
        assert_eq!(metadata.title.as_deref(), Some("APE Tagged Fixture"));
        assert_eq!(metadata.artist.as_deref(), Some("JlocalMusic Test"));
        assert_eq!(metadata.album.as_deref(), Some("Format Base 1D"));
        assert_eq!(metadata.album_artist.as_deref(), Some("JlocalMusic"));
        assert_eq!(metadata.track_number, Some(7));
        assert!((metadata.duration - 1.0).abs() < 0.01);
        let cover = metadata.cover.expect("APE tagged fixture cover");
        let image = image::load_from_memory(&cover).expect("decode APE cover");
        assert_eq!((image.width(), image.height()), (32, 32));
    }

    /// TAK 真实样本：Lofty 不支持该格式，由 FFprobe 兜底读取属性与 APEv2 标签，
    /// 封面通过 attached_pic 图片流由 FFmpeg 提取。
    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_tak_fixtures_extract_metadata_and_cover() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffmpeg", "metadata TAK fixtures");
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffprobe", "metadata TAK fixtures");
            return;
        }
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        for name in [
            "tak_16_mono_p2.tak",
            "tak_16_stereo_p2.tak",
            "tak_24_mono_p2.tak",
            "tak_24_stereo_p2.tak",
        ] {
            let path = fixture_dir.join(name);
            let metadata = MetadataExtractor::extract_blocking(path.to_str().unwrap())
                .unwrap_or_else(|error| panic!("extract {name}: {error}"));
            assert!(
                (metadata.duration - 1.0).abs() < 0.01,
                "{name} duration should be 1s, got {}",
                metadata.duration
            );
            assert!(metadata.title.is_none(), "{name} should have no title tag");
            assert!(metadata.cover.is_none(), "{name} should have no cover");
        }

        let tagged = fixture_dir.join("tak_16_stereo_tagged.tak");
        let metadata = MetadataExtractor::extract_blocking(tagged.to_str().unwrap())
            .expect("TAK tagged fixture metadata");
        assert_eq!(metadata.title.as_deref(), Some("TAK Tagged Fixture"));
        assert_eq!(metadata.artist.as_deref(), Some("JlocalMusic Test"));
        assert_eq!(metadata.album.as_deref(), Some("Format Base 1D"));
        assert_eq!(metadata.album_artist.as_deref(), Some("JlocalMusic"));
        assert_eq!(metadata.track_number, Some(8));
        assert!((metadata.duration - 1.0).abs() < 0.01);
        let cover = metadata.cover.expect("TAK tagged fixture cover");
        let image = image::load_from_memory(&cover).expect("decode TAK cover");
        assert_eq!((image.width(), image.height()), (32, 32));
    }

    /// MPC 真实样本：FFprobe 提供标签/封面，SV8 无标签时也要能凭头部时长入库；
    /// 时长必须按官方 libmpcdec 的 gapless 样本数计算（1.000s，而不是 1.0188s）。
    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_mpc_fixtures_extract_metadata_and_cover() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffmpeg", "metadata MPC fixtures");
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffprobe", "metadata MPC fixtures");
            return;
        }
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        for name in ["mpc_sv7_stereo.mpc", "mpc_sv8_stereo.mpc"] {
            let path = fixture_dir.join(name);
            let metadata = MetadataExtractor::extract_blocking(path.to_str().unwrap())
                .unwrap_or_else(|error| panic!("extract {name}: {error}"));
            assert!(
                (metadata.duration - 1.0).abs() < 0.001,
                "{name} duration should be 1.0s, got {}",
                metadata.duration
            );
            assert!(metadata.title.is_none(), "{name} should have no title tag");
            assert!(metadata.cover.is_none(), "{name} should have no cover");
        }

        for name in ["mpc_sv7_tagged.mpc", "mpc_sv8_tagged.mpc"] {
            let path = fixture_dir.join(name);
            let metadata = MetadataExtractor::extract_blocking(path.to_str().unwrap())
                .unwrap_or_else(|error| panic!("extract {name}: {error}"));
            assert_eq!(metadata.title.as_deref(), Some("MPC Tagged Fixture"));
            assert_eq!(metadata.artist.as_deref(), Some("JlocalMusic Test"));
            assert_eq!(metadata.album.as_deref(), Some("Format Base 1D"));
            assert_eq!(metadata.album_artist.as_deref(), Some("JlocalMusic"));
            assert_eq!(metadata.track_number, Some(6));
            assert!((metadata.duration - 1.0).abs() < 0.001);
            let cover = metadata.cover.expect("MPC tagged fixture cover");
            let image = image::load_from_memory(&cover).expect("decode MPC cover");
            assert_eq!((image.width(), image.height()), (32, 32));
        }
    }

    /// 真实样本端到端：WMA（WM/Picture）与 TTA（APEv2 Cover Art）的标签兜底
    /// 和内嵌封面提取。依赖本机 FFmpeg/FFprobe，缺失时按既有解码器测试惯例跳过。
    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_ffprobe_fallback_reads_wma_and_tta_tags_and_cover() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffmpeg",
                "metadata pro ffprobe fallback",
            );
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffprobe",
                "metadata pro ffprobe fallback",
            );
            return;
        }
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        for (file, title, artist, album, track) in [
            (
                "wma_tagged.wma",
                "WMA Test Song",
                "WMA Test Artist",
                "WMA Test Album",
                2,
            ),
            (
                "tta_tagged.tta",
                "TTA APE Song",
                "TTA APE Artist",
                "TTA APE Album",
                4,
            ),
        ] {
            let path = fixture_dir.join(file);
            let metadata = MetadataExtractor::extract_blocking(path.to_str().unwrap())
                .unwrap_or_else(|error| panic!("extract {file}: {error}"));
            assert_eq!(metadata.title.as_deref(), Some(title), "{file}");
            assert_eq!(metadata.artist.as_deref(), Some(artist), "{file}");
            assert_eq!(metadata.album.as_deref(), Some(album), "{file}");
            assert_eq!(metadata.track_number, Some(track), "{file}");
            assert!(metadata.duration > 0.0, "{file}");
            let cover = metadata
                .cover
                .unwrap_or_else(|| panic!("{file} 应提取到内嵌封面"));
            assert!(
                crate::cover_store::is_valid_cover_bytes(&cover),
                "{file} 提取出的封面应为合法 PNG/JPEG"
            );
            let image = image::load_from_memory(&cover)
                .unwrap_or_else(|error| panic!("{file} 封面解码失败: {error}"));
            assert_eq!((image.width(), image.height()), (32, 32), "{file}");
        }
    }

    /// 裸流样本：默认开关关闭时不进入 FFprobe 路径；开启后按 FFprobe 估算时长
    /// （DTS-HD 按 AUPR-HDR 原始样本数修正为 1.0s），无标签/封面。
    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_raw_stream_fixtures_extract_durations_under_runtime_switch() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffmpeg", "metadata raw fixtures");
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffprobe", "metadata raw fixtures");
            return;
        }
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        let cases = [
            ("ac3_stereo_192k.ac3", 1.010_f64),
            ("eac3_stereo_192k.eac3", 1.012322_f64),
            ("dts_stereo_768k.dts", 1.011378_f64),
            ("dtshd_wrapped_stereo.dtshd", 1.0_f64),
        ];
        {
            let _guard = crate::format_switches::test_support::lock_default();
            for (file, _) in cases {
                let path = fixture_dir.join(file);
                assert!(
                    MetadataExtractor::extract_blocking(path.to_str().unwrap()).is_err(),
                    "{file} metadata should be gated by the runtime switch"
                );
            }
        }
        let _guard = crate::format_switches::test_support::lock_with(|switches| {
            switches.ac3 = true;
            switches.eac3 = true;
            switches.dts = true;
            switches.dtshd = true;
        });
        for (file, expected_duration) in cases {
            let path = fixture_dir.join(file);
            let metadata = MetadataExtractor::extract_blocking(path.to_str().unwrap())
                .unwrap_or_else(|error| panic!("extract {file}: {error}"));
            assert!(
                (metadata.duration - expected_duration).abs() < 0.001,
                "{file} duration {} vs {expected_duration}",
                metadata.duration
            );
            assert!(metadata.title.is_none(), "{file} has no title tag");
            assert!(metadata.artist.is_none(), "{file} has no artist tag");
            assert!(metadata.album.is_none(), "{file} has no album tag");
            assert!(metadata.track_number.is_none(), "{file} has no track tag");
            assert!(metadata.cover.is_none(), "{file} has no cover");
        }
    }

    /// MKA 真实样本：默认开关关闭时不进入 FFprobe 路径；开启后走默认音轨标签、
    /// 封面按 attached_pic 提取，有损 AAC 夹具使用容器声明时长。
    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_mka_fixtures_extract_metadata_and_cover_under_runtime_switch() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffmpeg", "metadata MKA fixtures");
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffprobe", "metadata MKA fixtures");
            return;
        }
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        {
            let _guard = crate::format_switches::test_support::lock_default();
            let cover_path = fixture_dir.join("mka_cover.mka");
            assert!(
                MetadataExtractor::extract_blocking(cover_path.to_str().unwrap()).is_err(),
                "MKA metadata should be gated by the runtime switch"
            );
        }
        let _guard = crate::format_switches::test_support::lock_with(|switches| {
            switches.mka = true;
        });

        let cover_path = fixture_dir.join("mka_cover.mka");
        let metadata = MetadataExtractor::extract_blocking(cover_path.to_str().unwrap())
            .expect("MKA cover metadata");
        assert_eq!(metadata.title.as_deref(), Some("MKA Cover Fixture"));
        assert_eq!(metadata.artist.as_deref(), Some("JlocalMusic Test"));
        assert_eq!(metadata.album.as_deref(), Some("Format Base 1D"));
        assert_eq!(metadata.track_number, Some(5));
        assert!(
            (metadata.duration - 1.0).abs() < 0.02,
            "{}",
            metadata.duration
        );
        let cover = metadata.cover.expect("MKA cover fixture cover");
        let image = image::load_from_memory(&cover).expect("decode MKA cover");
        assert_eq!((image.width(), image.height()), (32, 32));

        let multitrack_path = fixture_dir.join("mka_multitrack_default.mka");
        let multitrack = MetadataExtractor::extract_blocking(multitrack_path.to_str().unwrap())
            .expect("MKA multitrack metadata");
        assert_eq!(
            multitrack.title.as_deref(),
            Some("MKA Multitrack Default Fixture")
        );
        assert!(multitrack.cover.is_none());
        assert!((multitrack.duration - 1.0).abs() < 0.02);

        let aac_path = fixture_dir.join("mka_stereo_aac.mka");
        let aac = MetadataExtractor::extract_blocking(aac_path.to_str().unwrap())
            .expect("MKA AAC metadata");
        assert_eq!(aac.title.as_deref(), Some("MKA Lossy Fixture"));
        assert_eq!(aac.artist.as_deref(), Some("JlocalMusic Test"));
        assert_eq!(aac.album.as_deref(), Some("Format Base 1D"));
        assert_eq!(aac.track_number, Some(9));
        assert!(aac.cover.is_none());
        assert!(
            (1.0..1.05).contains(&aac.duration),
            "AAC MKA duration should follow container declaration, got {}",
            aac.duration
        );
    }

    #[test]
    fn mp3_metadata_uses_real_frames_and_gapless_lame() {
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");

        let no_xing = MetadataExtractor::extract_blocking(
            fixture_dir.join("mp3_vbr_noxing.mp3").to_str().unwrap(),
        )
        .expect("no-Xing VBR MP3 metadata");
        let expected = 78.0 * 1152.0 / 44_100.0;
        assert!(
            (no_xing.duration - expected).abs() < 1e-6,
            "no-Xing VBR duration {} != {expected}",
            no_xing.duration
        );

        let gapless = MetadataExtractor::extract_blocking(
            fixture_dir.join("mp3_gapless_vbr.mp3").to_str().unwrap(),
        )
        .expect("gapless MP3 metadata");
        assert!(
            (gapless.duration - 2.0).abs() < 1e-6,
            "gapless MP3 duration {} != 2.0",
            gapless.duration
        );
    }

    #[test]
    fn m4a_metadata_uses_edit_list_playable_duration() {
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");

        let aac = MetadataExtractor::extract_blocking(
            fixture_dir.join("m4a_aac_gapless.m4a").to_str().unwrap(),
        )
        .expect("gapless AAC M4A metadata");
        assert!(
            (aac.duration - 2.0).abs() < 1e-6,
            "AAC M4A duration {} != 2.0",
            aac.duration
        );

        let short_aac =
            MetadataExtractor::extract_blocking(fixture_dir.join("aac.m4a").to_str().unwrap())
                .expect("short AAC M4A metadata");
        assert!(
            (short_aac.duration - 0.2).abs() < 1e-6,
            "short AAC M4A duration {} != 0.2",
            short_aac.duration
        );

        let alac =
            MetadataExtractor::extract_blocking(fixture_dir.join("alac.m4a").to_str().unwrap())
                .expect("ALAC M4A metadata");
        assert!(
            alac.duration > 0.0,
            "ALAC M4A duration should stay valid, got {}",
            alac.duration
        );
    }
}
