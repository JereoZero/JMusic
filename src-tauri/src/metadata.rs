use lofty::ape::{ApeFile, APE_PICTURE_TYPES};
use lofty::config::ParseOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, ItemValue};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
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
        // RF64/BW64 WAV：lofty 0.26 不识别 RF64/BW64 的 RIFF 变体；按 ds64 与 fmt 头读取
        // 精确时长、LIST/INFO 与 data 之后的 `id3 ` 标签/封面（标准版与 Pro 共用）。
        if let Some(info) = crate::wav_rf64::inspect_rf64(path) {
            return Ok(extract_rf64(path, &info));
        }
        // lofty 0.26 不解析 CAF（FileType 无 CAF 变体），且 CAF 的 PCM/压缩帧时长与
        // `info` 标签都需要按 Apple Core Audio Format 容器结构直接读取；共享给标准版与 Pro。
        if is_caf_path(path) {
            return extract_caf(path);
        }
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
                // 扩展名不是 `.caf` 但内容带 `caff` 魔数时，同样按 CAF 解析。
                if has_caf_magic(path) {
                    return extract_caf(path);
                }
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
        // 扩展名不可靠：`.oga` / `.alac` / `.dsd` 等基础格式在 lofty 的 FileType 表里
        // 没有映射，且 `.ogg` 也可能装的是 Opus 而不是 Vorbis；先按文件头魔数探测，
        // 魔数识别失败时 guess_file_type 会保留扩展名推断结果。
        let tagged_file = Probe::open(path)?.guess_file_type()?.read()?;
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
        } else if extension == "aac" {
            // 裸 ADTS AAC 没有容器级时长/priming 元数据：lofty 按字节/码率估算（2s 文件报
            // 2.105s），Symphonia 只采样 4 个点的平均帧长估算 n_frames；按完整 ADTS 帧扫描
            // 得到与解码器一致的 帧数×1024/sample_rate 时长。截断帧不计入。
            if let Some(exact) = crate::adts_scan::adts_duration_seconds(path) {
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

        let TagFields {
            title,
            artist,
            album,
            album_artist,
            track_number,
        } = read_tag_fields(&tagged_file);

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

struct TagFields {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    album_artist: Option<String>,
    track_number: Option<u32>,
}

fn trim_non_empty(value: &str) -> Option<String> {
    let trimmed = value.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

/// 按「主标签优先、其余标签依次补齐」读取基础字段。
///
/// WAV 的 `LIST/INFO`、AIFF 的文本块在 lofty 中不是 `primary_tag()`（两种容器的主标签
/// 固定是 ID3v2），只有遍历 `TaggedFile::tags()` 才能拿到；同时跳过空字符串，避免主标签
/// 中的空字段遮蔽真正有值的次级标签。
fn read_tag_fields(tagged_file: &lofty::file::TaggedFile) -> TagFields {
    let mut fields = TagFields {
        title: None,
        artist: None,
        album: None,
        album_artist: None,
        track_number: None,
    };
    let mut ordered_tags: Vec<&lofty::tag::Tag> = Vec::with_capacity(tagged_file.tags().len() + 1);
    if let Some(primary) = tagged_file.primary_tag() {
        ordered_tags.push(primary);
    }
    for tag in tagged_file.tags() {
        if !ordered_tags.iter().any(|seen| std::ptr::eq(*seen, tag)) {
            ordered_tags.push(tag);
        }
    }

    for tag in ordered_tags {
        if fields.title.is_none() {
            fields.title = tag.title().as_deref().and_then(trim_non_empty);
        }
        if fields.artist.is_none() {
            fields.artist = tag.artist().as_deref().and_then(trim_non_empty);
        }
        if fields.album.is_none() {
            fields.album = tag.album().as_deref().and_then(trim_non_empty);
        }
        if fields.album_artist.is_none() {
            // 专辑歌手（ALBUMARTIST / TPE2 / aART）用于专辑聚合：合作歌曲的 ARTIST 可能是
            // 多位歌手拼接，但 ALBUMARTIST 仍是专辑主歌手，不能让合唱曲被拆成独立专辑。
            fields.album_artist = tag
                .get_string(ItemKey::AlbumArtist)
                .and_then(trim_non_empty);
        }
        if fields.track_number.is_none() {
            fields.track_number = tag.track();
        }
    }
    fields
}

fn be_u32(bytes: &[u8]) -> u32 {
    u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

fn is_caf_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("caf"))
}

fn has_caf_magic(path: &Path) -> bool {
    let mut magic = [0u8; 4];
    File::open(path)
        .and_then(|mut file| file.read_exact(&mut magic))
        .is_ok()
        && &magic == b"caff"
}

/// 把 `id3 ` 块载荷包进最小 RIFF/WAVE，复用 lofty 的 WAV 标签读取器解析 ID3v2
/// （与普通 WAV 的 `id3 ` 块同一条解析路径，不绕过其文本/图片解码）。
fn parse_wav_id3_chunk(id3: &[u8]) -> Option<lofty::file::TaggedFile> {
    if id3.is_empty() || id3.len() > u32::MAX as usize {
        return None;
    }
    let pad = id3.len() & 1;
    let riff_size = 4u32 + 8 + id3.len() as u32 + pad as u32;
    let mut wav = Vec::with_capacity(12 + 8 + id3.len() + pad);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&riff_size.to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"ID3 ");
    wav.extend_from_slice(&(id3.len() as u32).to_le_bytes());
    wav.extend_from_slice(id3);
    if pad == 1 {
        wav.push(0);
    }
    let mut cursor = std::io::Cursor::new(wav);
    lofty::iff::wav::WavFile::read_from(&mut cursor, ParseOptions::new().read_properties(false))
        .ok()
        .map(Into::into)
}

/// 从 RF64/BW64 头部信息构造元数据：时长优先取 ds64 的 sampleCount，缺失时按
/// data 字节数 / blockAlign / sampleRate 计算；标签优先读 `id3 ` 块的 ID3v2，
/// 缺失字段再用 LIST/INFO 补齐（标准版与 Pro 共用）。
fn extract_rf64(path: &Path, info: &crate::wav_rf64::Rf64Info) -> Metadata {
    let mut title = None;
    let mut artist = None;
    let mut album = None;
    let mut album_artist = None;
    let mut track_number = None;
    let mut cover = None;
    if let Some(id3) = crate::wav_rf64::read_rf64_id3_chunk(path, info)
        .and_then(|bytes| parse_wav_id3_chunk(&bytes))
    {
        let TagFields {
            title: id3_title,
            artist: id3_artist,
            album: id3_album,
            album_artist: id3_album_artist,
            track_number: id3_track_number,
        } = read_tag_fields(&id3);
        title = id3_title;
        artist = id3_artist;
        album = id3_album;
        album_artist = id3_album_artist;
        track_number = id3_track_number;
        cover = MetadataExtractor::extract_cover(&id3);
    }
    for (id, value) in &info.info_tags {
        match id {
            b"INAM" if title.is_none() => title = trim_non_empty(value),
            b"IART" if artist.is_none() => artist = trim_non_empty(value),
            b"IPRD" if album.is_none() => album = trim_non_empty(value),
            b"ITRK" | b"IPRT" if track_number.is_none() => track_number = parse_track_number(value),
            _ => {}
        }
    }
    let frames = info.sample_count.or_else(|| {
        let align = info.block_align.filter(|align| *align > 0)?;
        Some(info.data_size / u64::from(align))
    });
    let duration = match (frames, info.sample_rate) {
        (Some(frames), Some(rate)) if rate > 0 => frames as f64 / f64::from(rate),
        _ => 0.0,
    };
    Metadata {
        title,
        artist,
        album,
        album_artist,
        duration,
        track_number,
        cover,
    }
}

fn read_caf_c_string(data: &[u8], pos: &mut usize) -> Option<String> {
    let rest = data.get(*pos..)?;
    let end = rest.iter().position(|byte| *byte == 0)?;
    let value = String::from_utf8_lossy(&rest[..end]).into_owned();
    *pos += end + 1;
    Some(value)
}

fn parse_track_number(value: &str) -> Option<u32> {
    let value = value.trim();
    value
        .parse::<u32>()
        .ok()
        .or_else(|| value.split('/').next()?.trim().parse::<u32>().ok())
}

/// CAF 的 `info` chunk：u32 条目数 + 若干个 NUL 结尾的 UTF-8 key/value。
fn parse_caf_info(payload: &[u8]) -> Vec<(String, String)> {
    let mut entries = Vec::new();
    if payload.len() < 4 {
        return entries;
    }
    let count = (be_u32(&payload[..4]) as usize).min(1024);
    let mut pos = 4;
    for _ in 0..count {
        let Some(key) = read_caf_c_string(payload, &mut pos) else {
            break;
        };
        let Some(value) = read_caf_c_string(payload, &mut pos) else {
            break;
        };
        entries.push((key, value));
    }
    entries
}

fn caf_fallback_duration(path: &Path) -> Option<f64> {
    let decoder = crate::dsd_decoder::DsdDecoder::new(path.to_str()?).ok()?;
    use kira::sound::streaming::Decoder as KiraDecoder;
    let sample_rate = KiraDecoder::sample_rate(&decoder);
    let frames = KiraDecoder::num_frames(&decoder);
    (sample_rate > 0).then(|| frames as f64 / f64::from(sample_rate))
}

/// 直接解析 Apple Core Audio Format（CAF）。
///
/// lofty 0.26 没有 CAF 读取器；这里按容器规范读取：
/// - `desc`：大端 f64 采样率、formatID、bytesPerPacket、framesPerPacket；
/// - `info`：UTF-8 key/value 标签；
/// - `data`：载荷前 4 字节为 edit count，其余为音频数据；
/// - `pakt`：压缩格式的 validFrames 回退。
///
/// 未压缩 PCM 直接用 `data` 字节数与 `desc` 算出准确时长；压缩 CAF 或信息不全时
/// 回退到共享解码器查询帧数。
fn extract_caf(path: &Path) -> anyhow::Result<Metadata> {
    const CAF_MAX_INFO_BYTES: u64 = 1024 * 1024;
    let mut file = File::open(path)?;
    let file_len = file.metadata()?.len();
    let mut header = [0u8; 8];
    file.read_exact(&mut header)?;
    anyhow::ensure!(&header[..4] == b"caff", "invalid CAF header");

    struct CafDesc {
        sample_rate: f64,
        is_lpcm: bool,
        bytes_per_packet: u32,
        frames_per_packet: u32,
    }

    let mut desc: Option<CafDesc> = None;
    let mut info_entries: Vec<(String, String)> = Vec::new();
    let mut audio_bytes: Option<u64> = None;
    let mut pakt_valid_frames: Option<u64> = None;
    let mut pos = 8u64;

    while pos.saturating_add(12) <= file_len {
        file.seek(SeekFrom::Start(pos))?;
        let mut chunk_header = [0u8; 12];
        if file.read_exact(&mut chunk_header).is_err() {
            break;
        }
        let chunk_type: [u8; 4] = chunk_header[..4].try_into().expect("chunk type length");
        let raw_size = i64::from_be_bytes(
            chunk_header[4..12]
                .try_into()
                .expect("CAF chunk size length"),
        );
        let payload_start = pos + 12;
        let payload_len = if raw_size >= 0 {
            raw_size as u64
        } else {
            file_len.saturating_sub(payload_start)
        };
        let payload_end = payload_start.saturating_add(payload_len).min(file_len);
        let effective_len = payload_end.saturating_sub(payload_start);

        if chunk_type == *b"desc" && effective_len >= 32 {
            file.seek(SeekFrom::Start(payload_start))?;
            let mut buf = [0u8; 32];
            file.read_exact(&mut buf)?;
            let sample_rate = f64::from_bits(u64::from_be_bytes(
                buf[0..8].try_into().expect("CAF sample rate length"),
            ));
            desc = Some(CafDesc {
                sample_rate,
                is_lpcm: &buf[8..12] == b"lpcm",
                bytes_per_packet: be_u32(&buf[16..20]),
                frames_per_packet: be_u32(&buf[20..24]),
            });
        } else if chunk_type == *b"info" && (4..=CAF_MAX_INFO_BYTES).contains(&effective_len) {
            file.seek(SeekFrom::Start(payload_start))?;
            let mut payload = vec![0u8; effective_len as usize];
            file.read_exact(&mut payload)?;
            info_entries.extend(parse_caf_info(&payload));
        } else if chunk_type == *b"data" && effective_len >= 4 {
            // data 载荷的前 4 字节是 edit count，不是音频字节。
            audio_bytes = Some(effective_len - 4);
        } else if chunk_type == *b"pakt" && effective_len >= 16 {
            file.seek(SeekFrom::Start(payload_start))?;
            let mut buf = [0u8; 16];
            file.read_exact(&mut buf)?;
            let valid_frames =
                u64::from_be_bytes(buf[8..16].try_into().expect("CAF pakt frames length"));
            if valid_frames > 0 {
                pakt_valid_frames = Some(valid_frames);
            }
        }

        if raw_size < 0 || payload_end >= file_len {
            break;
        }
        pos = payload_end;
    }

    let mut duration = 0.0f64;
    if let Some(desc) = &desc {
        if desc.sample_rate.is_finite() && desc.sample_rate > 0.0 {
            if desc.is_lpcm && desc.bytes_per_packet > 0 && desc.frames_per_packet > 0 {
                if let Some(bytes) = audio_bytes {
                    let packets = bytes / u64::from(desc.bytes_per_packet);
                    let frames = packets.saturating_mul(u64::from(desc.frames_per_packet));
                    duration = frames as f64 / desc.sample_rate;
                }
            }
            if duration <= 0.0 {
                if let Some(frames) = pakt_valid_frames {
                    duration = frames as f64 / desc.sample_rate;
                }
            }
        }
    }
    if duration <= 0.0 {
        if let Some(fallback) = caf_fallback_duration(path) {
            duration = fallback;
        }
    }

    let mut title: Option<String> = None;
    let mut artist: Option<String> = None;
    let mut album: Option<String> = None;
    let mut album_artist: Option<String> = None;
    let mut track_number: Option<u32> = None;
    for (key, value) in info_entries {
        match key.trim().to_ascii_lowercase().as_str() {
            "title" if title.is_none() => title = trim_non_empty(&value),
            "artist" if artist.is_none() => artist = trim_non_empty(&value),
            "album" if album.is_none() => album = trim_non_empty(&value),
            "album_artist" | "albumartist" | "album artist" | "aart" if album_artist.is_none() => {
                album_artist = trim_non_empty(&value);
            }
            "track" | "tracknumber" | "track_number" | "track number" | "trck"
                if track_number.is_none() =>
            {
                track_number = parse_track_number(&value);
            }
            _ => {}
        }
    }

    Ok(Metadata {
        title,
        artist,
        album,
        album_artist,
        duration,
        track_number,
        cover: None,
    })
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
    fn rf64_wav_metadata_reads_ds64_duration_and_info_tags() {
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        let metadata = MetadataExtractor::extract_blocking(
            fixture_dir.join("tag_rf64_info.wav").to_str().unwrap(),
        )
        .expect("RF64 WAV metadata");
        assert_core_chinese_tags(&metadata, "RF64 LIST/INFO");
        assert!(
            (metadata.duration - 0.2).abs() < 1e-6,
            "RF64 duration {} != 0.2",
            metadata.duration
        );
    }

    /// RF64 的 `id3 ` 块位于 data 之后：解析 ID3v2 文本与 APIC 封面，并与普通 WAV
    /// 的 `tag_wav_id3.wav` 同源（时长仍以 ds64 为准）。
    #[test]
    fn rf64_wav_metadata_reads_id3_tags_and_cover() {
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        let metadata = MetadataExtractor::extract_blocking(
            fixture_dir.join("tag_rf64_id3.wav").to_str().unwrap(),
        )
        .expect("RF64 ID3 WAV metadata");
        assert_eq!(metadata.title.as_deref(), Some("测试标题"));
        assert_eq!(metadata.artist.as_deref(), Some("测试歌手"));
        assert_eq!(metadata.album.as_deref(), Some("测试专辑"));
        assert_eq!(metadata.album_artist.as_deref(), Some("测试专辑歌手"));
        assert_eq!(metadata.track_number, Some(7));
        assert!(
            (metadata.duration - 0.2).abs() < 1e-6,
            "RF64 ID3 duration {} != 0.2",
            metadata.duration
        );
        let cover = metadata.cover.expect("RF64 id3 APIC cover");
        let image = image::load_from_memory(&cover).expect("decode RF64 cover");
        assert_eq!((image.width(), image.height()), (32, 32));
    }

    #[test]
    fn adts_aac_metadata_duration_matches_complete_frames() {
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        let metadata =
            MetadataExtractor::extract_blocking(fixture_dir.join("adts_2s.aac").to_str().unwrap())
                .expect("ADTS AAC metadata");
        let expected = 88.0 * 1024.0 / 44_100.0;
        assert!(
            (metadata.duration - expected).abs() < 1e-6,
            "ADTS duration {} != {expected}",
            metadata.duration
        );

        // 截断的 ADTS 只统计 3 个完整帧（末尾不完整帧不计入），与解码器输出 3072 帧一致。
        let truncated = MetadataExtractor::extract_blocking(
            fixture_dir.join("trunc_adts.aac").to_str().unwrap(),
        )
        .expect("truncated ADTS AAC metadata");
        let expected_truncated = 3.0 * 1024.0 / 44_100.0;
        assert!(
            (truncated.duration - expected_truncated).abs() < 1e-6,
            "truncated ADTS duration {} != {expected_truncated}",
            truncated.duration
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

        let apple_aac = MetadataExtractor::extract_blocking(
            fixture_dir
                .join("aac_apple_gapless_48.m4a")
                .to_str()
                .unwrap(),
        )
        .expect("Apple iTunSMPB AAC M4A metadata");
        assert!(
            (apple_aac.duration - 2.0).abs() < 1e-6,
            "Apple AAC M4A duration {} != 2.0",
            apple_aac.duration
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

    fn assert_core_chinese_tags(metadata: &Metadata, label: &str) {
        assert_eq!(metadata.title.as_deref(), Some("测试标题"), "{label}");
        assert_eq!(metadata.artist.as_deref(), Some("测试歌手"), "{label}");
        assert_eq!(metadata.album.as_deref(), Some("测试专辑"), "{label}");
        assert_eq!(metadata.track_number, Some(3), "{label}");
    }

    /// P1 #16：`.oga` / `.alac` / `.ogg`(Opus) 等非标准扩展名按文件头内容探测后
    /// 能正常读取中文标签；WAV 的 LIST/INFO 与 ID3 块、AIFF 文本块不再因
    /// `primary_tag()` 只找 ID3v2 而被丢弃。
    #[test]
    fn base_format_metadata_probes_content_and_reads_all_tag_sources() {
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        let extract = |name: &str| {
            MetadataExtractor::extract_blocking(fixture_dir.join(name).to_str().unwrap())
                .unwrap_or_else(|error| panic!("metadata extraction failed for {name}: {error}"))
        };

        let wav_info = extract("tag_wav_info.wav");
        assert_core_chinese_tags(&wav_info, "WAV LIST/INFO");
        assert!(
            wav_info.album_artist.is_none(),
            "ffmpeg WAV INFO fixture has no album_artist field"
        );
        assert!(
            (wav_info.duration - 0.2).abs() < 1e-6,
            "WAV duration {} != 0.2",
            wav_info.duration
        );
        assert!(wav_info.cover.is_none());

        let wav_id3 = extract("tag_wav_id3.wav");
        assert_eq!(wav_id3.title.as_deref(), Some("测试标题"));
        assert_eq!(wav_id3.artist.as_deref(), Some("测试歌手"));
        assert_eq!(wav_id3.album.as_deref(), Some("测试专辑"));
        assert_eq!(wav_id3.album_artist.as_deref(), Some("测试专辑歌手"));
        assert_eq!(wav_id3.track_number, Some(7));
        assert!(
            (wav_id3.duration - 0.2).abs() < 1e-6,
            "WAV ID3 duration {} != 0.2",
            wav_id3.duration
        );
        let wav_cover = wav_id3.cover.expect("WAV ID3 APIC cover");
        let image = image::load_from_memory(&wav_cover).expect("decode WAV ID3 cover");
        assert_eq!((image.width(), image.height()), (32, 32));

        let aiff = extract("tag_aiff_text.aiff");
        assert_eq!(aiff.title.as_deref(), Some("测试标题"));
        assert_eq!(aiff.artist.as_deref(), Some("测试歌手"));
        assert!(
            (aiff.duration - 0.2).abs() < 1e-6,
            "AIFF duration {} != 0.2",
            aiff.duration
        );

        let caf = extract("tag_caf.caf");
        assert_core_chinese_tags(&caf, "CAF info");
        assert_eq!(caf.album_artist.as_deref(), Some("测试专辑歌手"));
        assert!(
            (caf.duration - 0.2).abs() < 1e-6,
            "CAF duration {} != 0.2",
            caf.duration
        );
        assert!(caf.cover.is_none());

        let untagged_caf = extract("pcm.caf");
        assert!(
            (untagged_caf.duration - 0.1).abs() < 1e-6,
            "untagged CAF duration {} != 0.1",
            untagged_caf.duration
        );

        let vorbis = extract("tag_vorbis.oga");
        assert_core_chinese_tags(&vorbis, "Vorbis .oga");
        assert_eq!(vorbis.album_artist.as_deref(), Some("测试专辑歌手"));
        assert!(
            vorbis.duration > 0.0,
            "Vorbis .oga duration should be valid, got {}",
            vorbis.duration
        );

        let opus = extract("tag_opus_ogg.ogg");
        assert_core_chinese_tags(&opus, "Opus in .ogg");
        assert_eq!(opus.album_artist.as_deref(), Some("测试专辑歌手"));
        assert!(
            (0.15..0.35).contains(&opus.duration),
            "Opus duration {} out of expected range",
            opus.duration
        );

        let alac = extract("tag_alac.alac");
        assert_core_chinese_tags(&alac, "ALAC in .alac");
        assert_eq!(alac.album_artist.as_deref(), Some("测试专辑歌手"));
        assert!(
            (alac.duration - 0.2).abs() < 1e-6,
            "ALAC .alac duration {} != 0.2",
            alac.duration
        );
    }

    fn write_temp_named(extension: &str, bytes: &[u8]) -> tempfile::NamedTempFile {
        use std::io::Write;
        let mut tmp = tempfile::Builder::new()
            .suffix(extension)
            .tempfile()
            .expect("create temp audio file");
        tmp.write_all(bytes).expect("write temp audio file");
        tmp.flush().expect("flush temp audio file");
        tmp
    }

    fn minimal_dsf_bytes() -> Vec<u8> {
        const BLOCK_SIZE_PER_CHANNEL: u32 = 4096;
        const CHANNELS: u32 = 2;
        const DSD_RATE: u32 = 2_822_400;
        let blocks = 1u64;
        let block_size = u64::from(BLOCK_SIZE_PER_CHANNEL * CHANNELS);
        let data_size = block_size * blocks;
        let sample_count = data_size * 8 / u64::from(CHANNELS);
        let file_size = 28 + 52 + 12 + data_size;

        let mut buf = Vec::new();
        buf.extend_from_slice(b"DSD ");
        buf.extend_from_slice(&28u64.to_le_bytes());
        buf.extend_from_slice(&file_size.to_le_bytes());
        buf.extend_from_slice(&0u64.to_le_bytes());
        buf.extend_from_slice(b"fmt ");
        buf.extend_from_slice(&52u64.to_le_bytes());
        buf.extend_from_slice(&1u32.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        buf.extend_from_slice(&CHANNELS.to_le_bytes());
        buf.extend_from_slice(&CHANNELS.to_le_bytes());
        buf.extend_from_slice(&DSD_RATE.to_le_bytes());
        buf.extend_from_slice(&1u32.to_le_bytes());
        buf.extend_from_slice(&sample_count.to_le_bytes());
        buf.extend_from_slice(&BLOCK_SIZE_PER_CHANNEL.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        buf.extend_from_slice(b"data");
        buf.extend_from_slice(&(12 + data_size).to_le_bytes());
        buf.resize(buf.len() + data_size as usize, 0xAA);
        buf
    }

    fn minimal_dff_bytes() -> Vec<u8> {
        const CHANNELS: u16 = 2;
        let bytes_per_channel = 256u64;
        let data_size = bytes_per_channel * u64::from(CHANNELS);

        let mut prop = Vec::new();
        prop.extend_from_slice(b"SND ");
        prop.extend_from_slice(b"FS  ");
        prop.extend_from_slice(&4u64.to_be_bytes());
        prop.extend_from_slice(&2_822_400u32.to_be_bytes());
        prop.extend_from_slice(b"CHNL");
        prop.extend_from_slice(&10u64.to_be_bytes());
        prop.extend_from_slice(&CHANNELS.to_be_bytes());
        prop.extend_from_slice(b"SLFT");
        prop.extend_from_slice(b"SRGT");
        prop.extend_from_slice(b"CMPR");
        prop.extend_from_slice(&4u64.to_be_bytes());
        prop.extend_from_slice(b"DSD ");

        let mut body = Vec::new();
        body.extend_from_slice(b"DSD ");
        body.extend_from_slice(b"FVER");
        body.extend_from_slice(&4u64.to_be_bytes());
        body.extend_from_slice(&[1, 5, 0, 0]);
        body.extend_from_slice(b"PROP");
        body.extend_from_slice(&(prop.len() as u64).to_be_bytes());
        body.extend_from_slice(&prop);
        body.extend_from_slice(b"DSD ");
        body.extend_from_slice(&data_size.to_be_bytes());
        body.resize(body.len() + data_size as usize, 0xAA);

        let mut buf = Vec::new();
        buf.extend_from_slice(b"FRM8");
        buf.extend_from_slice(&(body.len() as u64).to_be_bytes());
        buf.extend_from_slice(&body);
        buf
    }

    /// `.dsd` 在 lofty 的扩展名表里不存在；文件头分别是 DSF（DSD ）与 DFF（FRM8/DSD ）时，
    /// 内容探测必须能识别并交给对应读取器。
    #[test]
    fn base_format_metadata_probes_dsd_container_content() {
        let dsf = write_temp_named(".dsd", &minimal_dsf_bytes());
        let dsf_metadata = MetadataExtractor::extract_blocking(dsf.path().to_str().unwrap())
            .expect("DSF content with .dsd extension");
        assert!(
            dsf_metadata.duration > 0.0,
            "DSF duration should be positive, got {}",
            dsf_metadata.duration
        );

        let dff = write_temp_named(".dsd", &minimal_dff_bytes());
        let dff_metadata = MetadataExtractor::extract_blocking(dff.path().to_str().unwrap())
            .expect("DFF content with .dsd extension");
        assert!(
            dff_metadata.duration > 0.0,
            "DFF duration should be positive, got {}",
            dff_metadata.duration
        );
    }

    /// P1 封面回归：Ogg Vorbis / Ogg Opus 的 `METADATA_BLOCK_PICTURE`，以及
    /// DSF / DFF 的 ID3v2 文本标签与 APIC 封面，标准版与 Pro 共用元数据入口。
    #[test]
    fn base_format_embedded_cover_reads_vorbis_opus_dsf_dff() {
        let fixture_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/audio");
        for (name, track) in [
            ("tag_vorbis_cover.oga", 3u32),
            ("tag_opus_cover.ogg", 3u32),
            ("tag_dsf_id3.dsf", 9u32),
            ("tag_dff_id3.dff", 10u32),
        ] {
            let metadata =
                MetadataExtractor::extract_blocking(fixture_dir.join(name).to_str().unwrap())
                    .unwrap_or_else(|error| {
                        panic!("cover metadata extraction failed for {name}: {error}")
                    });
            assert_eq!(metadata.title.as_deref(), Some("测试标题"), "{name}");
            assert_eq!(metadata.artist.as_deref(), Some("测试歌手"), "{name}");
            assert_eq!(metadata.album.as_deref(), Some("测试专辑"), "{name}");
            assert_eq!(
                metadata.album_artist.as_deref(),
                Some("测试专辑歌手"),
                "{name}"
            );
            assert_eq!(metadata.track_number, Some(track), "{name}");
            assert!(
                metadata.duration > 0.0,
                "{name} duration should be positive, got {}",
                metadata.duration
            );
            let cover = metadata
                .cover
                .unwrap_or_else(|| panic!("{name} missing embedded cover"));
            let image = image::load_from_memory(&cover)
                .unwrap_or_else(|error| panic!("decode {name} cover: {error}"));
            assert_eq!((image.width(), image.height()), (32, 32), "{name}");
        }
    }
}
