//! FFmpeg 子进程解码后端（仅 Pro 构建启用）。
//!
//! 不把 libavcodec 链进应用：打开文件时用 ffprobe 探测采样率与时长，
//! 播放时用 ffmpeg 把音频流式解码为 `f32le` 双声道 PCM，经管道喂给 kira。
//! 原文件不落盘转码，也不联网。

use std::collections::HashMap;
use std::fs::File;
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::{OnceLock, RwLock};

use kira::sound::streaming::Decoder as KiraDecoder;
use kira::Frame;
use serde::{Deserialize, Deserializer};
use thiserror::Error;

const FRAMES_PER_CHUNK: usize = 1024;
const BYTES_PER_FRAME: usize = 8; // f32le 双声道：L/R 各 4 字节
const CHUNK_BYTES: usize = FRAMES_PER_CHUNK * BYTES_PER_FRAME;

static CONFIGURED_FFMPEG_PATH: OnceLock<RwLock<Option<String>>> = OnceLock::new();

fn configured_path_slot() -> &'static RwLock<Option<String>> {
    CONFIGURED_FFMPEG_PATH.get_or_init(|| RwLock::new(None))
}

/// 更新设置页保存的 `ffmpeg_path`（空白字符串视为未配置）。
pub fn set_configured_ffmpeg_path(path: Option<String>) {
    let normalized = path
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    if let Ok(mut guard) = configured_path_slot().write() {
        *guard = normalized;
    }
}

fn configured_ffmpeg_path() -> Option<String> {
    configured_path_slot()
        .read()
        .ok()
        .and_then(|guard| guard.clone())
}

/// 优先使用设置里的 ffmpeg_path，未配置时从 PATH / macOS 常见目录查找。
pub fn resolve_ffmpeg() -> Option<PathBuf> {
    let configured = configured_ffmpeg_path();
    crate::converter::resolve_tool(configured.as_deref(), "ffmpeg")
}

fn resolve_ffprobe(ffmpeg: &Path) -> Option<PathBuf> {
    let probe_name = if cfg!(windows) {
        "ffprobe.exe"
    } else {
        "ffprobe"
    };
    if let Some(parent) = ffmpeg.parent() {
        let sibling = parent.join(probe_name);
        if let Some(raw) = sibling.to_str() {
            if crate::converter::resolve_tool(Some(raw), "ffprobe").is_some() {
                return Some(sibling);
            }
        }
    }
    crate::converter::resolve_tool(None, "ffprobe")
}

#[derive(Debug, Error)]
pub enum FfmpegDecoderError {
    #[error("未找到 FFmpeg（Pro 格式解码需要安装 FFmpeg 或配置 ffmpeg_path）")]
    FfmpegUnavailable,
    #[error("未找到 FFprobe（需要与 FFmpeg 一起安装）")]
    FfprobeUnavailable,
    #[error("FFprobe 探测失败: {0}")]
    ProbeFailed(String),
    #[error("FFprobe 输出解析失败: {0}")]
    ProbeParse(String),
    #[error("媒体缺少有效的音频流、采样率或时长信息")]
    InvalidMediaInfo,
    #[error("FFmpeg 进程 I/O 失败: {0}")]
    Io(#[from] std::io::Error),
    #[error("FFmpeg 进程没有输出管道")]
    NoStdout,
    #[error("FFmpeg 解码失败: {0}")]
    DecodeFailed(String),
    #[error("FFmpeg 解码流结束")]
    EndOfStream,
}

fn deserialize_opt_string<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(value.and_then(|value| match value {
        serde_json::Value::String(text) => Some(text),
        serde_json::Value::Number(number) => Some(number.to_string()),
        _ => None,
    }))
}

#[derive(Debug, Deserialize)]
struct ProbeOutput {
    #[serde(default)]
    streams: Vec<ProbeStream>,
    format: Option<ProbeFormat>,
}

#[derive(Debug, Default, Deserialize)]
struct ProbeDisposition {
    #[serde(default)]
    default: i64,
}

#[derive(Debug, Deserialize)]
struct ProbeStream {
    #[serde(default)]
    codec_type: Option<String>,
    #[serde(default)]
    disposition: Option<ProbeDisposition>,
    #[serde(default, deserialize_with = "deserialize_opt_string")]
    sample_rate: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_string")]
    duration: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_string")]
    duration_ts: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_string")]
    time_base: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ProbeFormat {
    #[serde(default, deserialize_with = "deserialize_opt_string")]
    duration: Option<String>,
}

struct ProbeInfo {
    sample_rate: u32,
    num_frames: usize,
    /// Musepack 的 gapless 前导裁剪帧数；`Some` 表示按 MPC 精确样本规则处理。
    mpc_leading_skip: Option<usize>,
    /// MKA seek 时从头解码并丢弃目标帧；尾部允许按容器声明时长静音补齐。
    seek_from_start: bool,
    /// 传给 FFmpeg `-map 0:a:<ordinal>` 的音频流序号（默认轨不一定为 0）。
    audio_stream_ordinal: usize,
}

/// 从 Musepack 文件头解析真实可播放样本数与采样率。
///
/// FFmpeg 9.1 的 MPC 封装/解码存在两个偏差：SV7 不裁尾帧、SV7/SV8 都保留 481 帧
/// 合成延迟，且 SV8 的容器时长为 0/N/A。这里按官方 libmpcdec r475 的规则直接
/// 读取头部：SV7 使用 gapless 尾帧长度，SV8 使用样本总数与开头静音数。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct MpcStreamInfo {
    pub sample_rate: u32,
    pub num_frames: usize,
    pub start_skip: usize,
}

const MPC_SAMPLE_RATES: [u32; 4] = [44_100, 48_000, 37_800, 32_000];
const MPC_FRAME_LENGTH: usize = 1152;
const MPC_SYNTH_DELAY: usize = 481;

fn read_mpc_varlen(bytes: &[u8], position: &mut usize) -> Option<u64> {
    let mut value: u64 = 0;
    for _ in 0..9 {
        let byte = *bytes.get(*position)?;
        *position += 1;
        value = value
            .checked_mul(128)?
            .checked_add(u64::from(byte & 0x7F))?;
        if byte & 0x80 == 0 {
            return Some(value);
        }
    }
    None
}

fn parse_mpc_sv7_header(header: &[u8]) -> Option<MpcStreamInfo> {
    if header.len() < 32 || &header[..3] != b"MP+" || !matches!(header[3], 0x07 | 0x17) {
        return None;
    }
    let frames = u32::from_le_bytes(header[4..8].try_into().ok()?) as usize;
    if frames == 0 {
        return None;
    }
    let flags = u32::from_le_bytes(header[8..12].try_into().ok()?);
    let rate_index = ((flags >> 16) & 3) as usize;
    let sample_rate = *MPC_SAMPLE_RATES.get(rate_index)?;

    let mut extradata = [0u8; 16];
    extradata.copy_from_slice(&header[8..24]);
    for word in extradata.chunks_exact_mut(4) {
        word.reverse();
    }
    let is_true_gapless = (extradata[12] & 0x80) != 0;
    let raw_last_frame =
        ((u16::from(extradata[12]) << 4) | (u16::from(extradata[13]) >> 4)) & 0x07FF;
    let last_frame_samples = usize::from(raw_last_frame);
    let last_frame_samples = if last_frame_samples == 0 {
        MPC_FRAME_LENGTH
    } else if last_frame_samples <= MPC_FRAME_LENGTH {
        last_frame_samples
    } else {
        return None;
    };

    let total = frames.checked_mul(MPC_FRAME_LENGTH)?;
    let num_frames = if is_true_gapless {
        total.checked_sub(MPC_FRAME_LENGTH - last_frame_samples)?
    } else {
        total.checked_sub(MPC_SYNTH_DELAY)?
    };
    if num_frames == 0 {
        return None;
    }
    Some(MpcStreamInfo {
        sample_rate,
        num_frames,
        start_skip: MPC_SYNTH_DELAY,
    })
}

fn parse_mpc_sv8_header(header: &[u8]) -> Option<MpcStreamInfo> {
    if header.len() < 8 || &header[..4] != b"MPCK" || &header[4..6] != b"SH" {
        return None;
    }
    let mut position = 6usize;
    let packet_size = read_mpc_varlen(header, &mut position)?;
    if packet_size < 3 {
        return None;
    }
    let version = *header.get(position + 4)?;
    if version != 8 {
        return None;
    }
    position += 5; // CRC(4) + stream version(1)
    let samples = read_mpc_varlen(header, &mut position)?;
    let beginning_silence = read_mpc_varlen(header, &mut position)?;
    if samples == 0 || beginning_silence >= samples {
        return None;
    }
    let fields = header.get(position..position + 2)?;
    let combined = u16::from_be_bytes([fields[0], fields[1]]);
    let rate_index = ((combined >> 13) & 0x07) as usize;
    let sample_rate = *MPC_SAMPLE_RATES.get(rate_index)?;
    let channels = usize::from(((combined >> 4) & 0x0F) as u8) + 1;
    if channels == 0 || channels > 16 {
        return None;
    }
    let num_frames = usize::try_from(samples.checked_sub(beginning_silence)?).ok()?;
    if num_frames == 0 {
        return None;
    }
    let start_skip = MPC_SYNTH_DELAY.checked_add(usize::try_from(beginning_silence).ok()?)?;
    Some(MpcStreamInfo {
        sample_rate,
        num_frames,
        start_skip,
    })
}

/// 解析 Musepack SV7/SV8 头；仅支持 `.mpc`，不支持旧 `.mp+`/`.mpp`。
pub(crate) fn parse_mpc_stream_info(path: &Path) -> Option<MpcStreamInfo> {
    if !path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mpc"))
    {
        return None;
    }
    let mut file = std::fs::File::open(path).ok()?;
    let mut header = [0u8; 64];
    let read = file.read(&mut header).ok()?;
    let header = &header[..read];
    if header.starts_with(b"MPCK") {
        parse_mpc_sv8_header(header)
    } else {
        parse_mpc_sv7_header(header)
    }
}

/// 通过 FFprobe 读取的通用元数据（供 Pro 构建补齐 lofty 不支持的格式）。
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct FfprobeMetadata {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub duration: f64,
    pub track_number: Option<u32>,
    /// 内嵌封面流在容器内的全局 stream index（仅 `extract_embedded_cover` 使用）。
    pub cover_stream_index: Option<usize>,
}

/// 解析 FFprobe 的 ffmpeg_path 配置与 PATH，得到可用的 ffprobe 路径。
pub(crate) fn resolve_ffprobe_path() -> Option<PathBuf> {
    if let Some(ffmpeg) = resolve_ffmpeg() {
        if let Some(probe) = resolve_ffprobe(&ffmpeg) {
            return Some(probe);
        }
    }
    crate::converter::resolve_tool(None, "ffprobe")
}

fn collect_probe_tags(value: Option<&serde_json::Value>, out: &mut HashMap<String, String>) {
    let Some(tags) = value.and_then(serde_json::Value::as_object) else {
        return;
    };
    for (key, value) in tags {
        let Some(text) = value.as_str() else {
            continue;
        };
        out.insert(key.to_ascii_lowercase(), text.to_string());
    }
}

fn parse_track_number(raw: Option<&String>) -> Option<u32> {
    raw?.split('/').next()?.trim().parse::<u32>().ok()
}

/// 从 ffprobe streams 中定位封面流：优先 `disposition.attached_pic=1`，
/// 其次兼容个别容器把封面标成普通 video 流（codec_name 为图片编码）的情况。
fn find_cover_stream_index(streams: &[serde_json::Value]) -> Option<usize> {
    let stream_index = |position: usize, stream: &serde_json::Value| -> usize {
        stream
            .get("index")
            .and_then(serde_json::Value::as_u64)
            .map(|value| value as usize)
            .unwrap_or(position)
    };
    let is_video = |stream: &serde_json::Value| {
        stream.get("codec_type").and_then(serde_json::Value::as_str) == Some("video")
    };
    let is_attached_pic = |stream: &serde_json::Value| {
        stream
            .pointer("/disposition/attached_pic")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0)
            != 0
    };

    if let Some((position, stream)) = streams
        .iter()
        .enumerate()
        .find(|(_, stream)| is_video(stream) && is_attached_pic(stream))
    {
        return Some(stream_index(position, stream));
    }

    const IMAGE_CODECS: &[&str] = &["mjpeg", "png", "bmp", "gif", "webp", "tiff", "jpegls"];
    streams
        .iter()
        .enumerate()
        .find(|(_, stream)| {
            is_video(stream)
                && stream
                    .get("codec_name")
                    .and_then(serde_json::Value::as_str)
                    .is_some_and(|name| IMAGE_CODECS.contains(&name))
        })
        .map(|(position, stream)| stream_index(position, stream))
}

fn select_default_audio_probe_stream(streams: &[ProbeStream]) -> Option<(usize, &ProbeStream)> {
    let mut audio_ordinal = 0usize;
    let mut first_audio = None;
    for stream in streams {
        if stream.codec_type.as_deref() != Some("audio") {
            continue;
        }
        if first_audio.is_none() {
            first_audio = Some((audio_ordinal, stream));
        }
        if stream
            .disposition
            .as_ref()
            .is_some_and(|disposition| disposition.default != 0)
        {
            return Some((audio_ordinal, stream));
        }
        audio_ordinal += 1;
    }
    first_audio
}

/// 在 FFprobe JSON 的 streams 数组中定位默认音轨（供元数据与解析测试共用）。
/// RFC 9559：优先第一条 `disposition.default=1` 的音频流，否则第一条音频流。
fn select_default_audio_json_stream(streams: &[serde_json::Value]) -> Option<&serde_json::Value> {
    let mut first_audio = None;
    for stream in streams {
        if stream.get("codec_type").and_then(serde_json::Value::as_str) != Some("audio") {
            continue;
        }
        if first_audio.is_none() {
            first_audio = Some(stream);
        }
        let is_default = stream
            .pointer("/disposition/default")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0)
            != 0;
        if is_default {
            return Some(stream);
        }
    }
    first_audio
}

fn parse_ffprobe_metadata_json(bytes: &[u8]) -> Option<FfprobeMetadata> {
    parse_ffprobe_metadata_json_with_duration_preference(bytes, false)
}

fn parse_ffprobe_metadata_json_with_duration_preference(
    bytes: &[u8],
    prefer_stream_duration: bool,
) -> Option<FfprobeMetadata> {
    let root: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let format = root.get("format");
    let streams = root.get("streams").and_then(serde_json::Value::as_array);
    let selected_stream = streams.and_then(|items| select_default_audio_json_stream(items));
    let mut tags = HashMap::new();
    // 只收集默认音轨（无音频流时无流级标签）再让 format 覆盖：多音轨 MKA 的其他音轨
    // 标题不能串进当前歌曲，容器/文件级标签仍具有最高优先级。
    if let Some(stream) = selected_stream {
        collect_probe_tags(stream.get("tags"), &mut tags);
    }
    if let Some(format_value) = format {
        collect_probe_tags(format_value.get("tags"), &mut tags);
    }

    let tag = |keys: &[&str]| -> Option<String> {
        keys.iter()
            .find_map(|key| tags.get(*key))
            .map(|text| text.trim().to_string())
            .filter(|text| !text.is_empty())
    };
    let format_duration = format
        .and_then(|value| value.get("duration"))
        .and_then(serde_json::Value::as_str)
        .and_then(|raw| parse_positive_f64(Some(raw)));
    let stream_duration = selected_stream.and_then(|stream| {
        stream
            .get("duration")
            .and_then(serde_json::Value::as_str)
            .and_then(|raw| parse_positive_f64(Some(raw)))
    });
    let duration = if prefer_stream_duration {
        stream_duration.or(format_duration)
    } else {
        format_duration.or(stream_duration).or_else(|| {
            root.get("streams")
                .and_then(serde_json::Value::as_array)
                .and_then(|streams| {
                    streams.iter().find_map(|stream| {
                        parse_positive_f64(
                            stream.get("duration").and_then(serde_json::Value::as_str),
                        )
                    })
                })
        })
    }
    .unwrap_or(0.0);

    let title = tag(&["title"]);
    let artist = tag(&["artist"]);
    let album = tag(&["album"]);
    let album_artist = tag(&["album_artist", "albumartist", "album artist"]);
    let track_number = parse_track_number(tags.get("track").or_else(|| tags.get("tracknumber")));
    let cover_stream_index = root
        .get("streams")
        .and_then(serde_json::Value::as_array)
        .and_then(|streams| find_cover_stream_index(streams));

    if title.is_none()
        && artist.is_none()
        && album.is_none()
        && album_artist.is_none()
        && track_number.is_none()
        && cover_stream_index.is_none()
        && duration <= 0.0
    {
        return None;
    }

    Some(FfprobeMetadata {
        title,
        artist,
        album,
        album_artist,
        duration,
        track_number,
        cover_stream_index,
    })
}

/// 裸流音频扩展名（FFmpeg 直接解复用，无容器头/无内嵌标签）。
fn is_raw_stream_extension(ext: &str) -> bool {
    matches!(ext, "ac3" | "eac3" | "dts" | "dtshd")
}

/// DTSHDHDR 裸流的头部样本数。
///
/// FFmpeg `dtshddec.c` 会把 `st->duration` 设为 `num_frames * samples_per_frame`
/// （含编码尾部 padding），但解码器按 AUPR-HDR 的 `orig_nb_samples` 裁剪实际输出；
/// 播放器若沿用 FFmpeg 的声明时长，会在曲尾凭空补出编码 padding 长度的静音。
/// 这里按同一份 chunk 结构读取 `orig_nb_samples`（缺失为 0 时退回声明帧数）。
struct DtshdHeaderInfo {
    sample_rate: u32,
    num_frames: usize,
}

fn parse_dtshd_header_info(path: &Path) -> Option<DtshdHeaderInfo> {
    let mut file = File::open(path).ok()?;
    let mut chunk_type = [0u8; 8];
    file.read_exact(&mut chunk_type).ok()?;
    if &chunk_type != b"DTSHDHDR" {
        return None;
    }
    for _ in 0..64 {
        let mut size_bytes = [0u8; 8];
        file.read_exact(&mut size_bytes).ok()?;
        let chunk_size = u64::from_be_bytes(size_bytes);
        if &chunk_type == b"AUPR-HDR" {
            if chunk_size < 21 {
                return None;
            }
            let mut payload = [0u8; 21];
            file.read_exact(&mut payload).ok()?;
            let sample_rate = u32::from_be_bytes([0, payload[3], payload[4], payload[5]]);
            let declared_frames =
                u32::from_be_bytes([payload[6], payload[7], payload[8], payload[9]]) as u64;
            let samples_per_frame = u16::from_be_bytes([payload[10], payload[11]]) as u64;
            let orig_nb_samples = (u64::from(u32::from_be_bytes([
                payload[12],
                payload[13],
                payload[14],
                payload[15],
            ])) << 8)
                | u64::from(payload[16]);
            let content_frames = if orig_nb_samples > 0 {
                orig_nb_samples
            } else {
                declared_frames.checked_mul(samples_per_frame)?
            };
            if sample_rate == 0 || content_frames == 0 {
                return None;
            }
            return Some(DtshdHeaderInfo {
                sample_rate,
                num_frames: usize::try_from(content_frames).ok()?,
            });
        }
        if chunk_size > i64::MAX as u64 {
            return None;
        }
        file.seek(SeekFrom::Current(chunk_size as i64)).ok()?;
        file.read_exact(&mut chunk_type).ok()?;
    }
    None
}

/// 用 FFprobe 读取音频文件的通用元数据（标题/歌手/专辑/时长）。
pub(crate) fn probe_metadata(path: &Path) -> Result<FfprobeMetadata, FfmpegDecoderError> {
    let ffprobe = resolve_ffprobe_path().ok_or(FfmpegDecoderError::FfprobeUnavailable)?;
    let output = Command::new(&ffprobe)
        .args([
            "-v",
            "error",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
        ])
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message: String = stderr.trim().chars().take(300).collect();
        return Err(FfmpegDecoderError::ProbeFailed(message));
    }

    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let is_mka = extension == "mka";
    let mut metadata = if is_mka {
        parse_ffprobe_metadata_json_with_duration_preference(&output.stdout, true)
    } else {
        parse_ffprobe_metadata_json(&output.stdout)
    };
    if extension == "mpc" {
        let info = parse_mpc_stream_info(path).ok_or(FfmpegDecoderError::InvalidMediaInfo)?;
        let duration = info.num_frames as f64 / f64::from(info.sample_rate);
        match metadata.as_mut() {
            Some(metadata) => metadata.duration = duration,
            None => {
                metadata = Some(FfprobeMetadata {
                    title: None,
                    artist: None,
                    album: None,
                    album_artist: None,
                    duration,
                    track_number: None,
                    cover_stream_index: None,
                });
            }
        }
    }
    if extension == "dtshd" {
        if let Some(info) = parse_dtshd_header_info(path) {
            let duration = info.num_frames as f64 / f64::from(info.sample_rate);
            match metadata.as_mut() {
                Some(metadata) => metadata.duration = duration,
                None => {
                    metadata = Some(FfprobeMetadata {
                        title: None,
                        artist: None,
                        album: None,
                        album_artist: None,
                        duration,
                        track_number: None,
                        cover_stream_index: None,
                    });
                }
            }
        }
    }
    metadata.ok_or_else(|| FfmpegDecoderError::ProbeParse("FFprobe 未返回可用元数据".to_string()))
}

/// 提取内嵌封面的字节上限：避免损坏/恶意文件让 FFmpeg 解码出的 PNG 无限膨胀。
/// 超过 `metadata::MAX_EMBEDDED_COVER_BYTES` 但未超过该上限的封面仍可交给
/// `prepare_cover` 缩放重编码；超过该上限直接放弃，不影响其余元数据入库。
const MAX_EXTRACTED_COVER_BYTES: usize = 64 * 1024 * 1024;

/// 用 FFmpeg 将 ffprobe 定位到的封面流解码为 PNG 字节（不落盘、不联网）。
pub(crate) fn extract_embedded_cover(
    path: &Path,
    stream_index: usize,
) -> Result<Option<Vec<u8>>, FfmpegDecoderError> {
    let ffmpeg = resolve_ffmpeg().ok_or(FfmpegDecoderError::FfmpegUnavailable)?;
    let mut command = Command::new(&ffmpeg);
    command
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-nostdin")
        .arg("-i")
        .arg(path)
        .arg("-map")
        .arg(format!("0:{stream_index}"))
        .arg("-frames:v")
        .arg("1")
        .arg("-f")
        .arg("image2pipe")
        .arg("-vcodec")
        .arg("png")
        .arg("pipe:1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    configure_child_process(&mut command);

    let mut child = command.spawn()?;
    let Some(stdout) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(FfmpegDecoderError::NoStdout);
    };
    let mut bytes = Vec::new();
    let mut limited = stdout.take((MAX_EXTRACTED_COVER_BYTES + 1) as u64);
    let read_result = limited.read_to_end(&mut bytes);
    drop(limited);
    if let Err(error) = read_result {
        let _ = child.kill();
        let _ = child.wait();
        return Err(FfmpegDecoderError::Io(error));
    }
    if bytes.len() > MAX_EXTRACTED_COVER_BYTES {
        let _ = child.kill();
        let _ = child.wait();
        tracing::debug!(
            "Skipping embedded cover for {:?}: decoded PNG exceeds {} bytes",
            path,
            MAX_EXTRACTED_COVER_BYTES
        );
        return Ok(None);
    }
    let status = child.wait()?;
    if !status.success() || bytes.is_empty() {
        tracing::debug!(
            "FFmpeg could not extract cover stream {} from {:?} (status: {})",
            stream_index,
            path,
            status
        );
        return Ok(None);
    }
    Ok(Some(bytes))
}

fn configure_child_process(command: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    let _ = command;
}

fn parse_positive_f64(value: Option<&str>) -> Option<f64> {
    value
        .and_then(|raw| raw.trim().parse::<f64>().ok())
        .filter(|value| value.is_finite() && *value > 0.0)
}

fn duration_from_timebase(stream: &ProbeStream) -> Option<f64> {
    let duration_ts = parse_positive_f64(stream.duration_ts.as_deref())?;
    let (num, den) = stream.time_base.as_deref()?.split_once('/')?;
    let num = num.trim().parse::<f64>().ok()?;
    let den = den.trim().parse::<f64>().ok()?;
    if !num.is_finite() || !den.is_finite() || num <= 0.0 || den <= 0.0 {
        return None;
    }
    let duration = duration_ts * num / den;
    (duration.is_finite() && duration > 0.0).then_some(duration)
}

fn probe_file(ffprobe: &Path, path: &Path) -> Result<ProbeInfo, FfmpegDecoderError> {
    let output = Command::new(ffprobe)
        .arg("-v")
        .arg("error")
        .arg("-show_entries")
        .arg("stream=index,codec_type,sample_rate,duration,duration_ts,time_base:stream_disposition=default:format=duration")
        .arg("-of")
        .arg("json")
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message: String = stderr.trim().chars().take(300).collect();
        return Err(FfmpegDecoderError::ProbeFailed(message));
    }

    let parsed: ProbeOutput = serde_json::from_slice(&output.stdout)
        .map_err(|error| FfmpegDecoderError::ProbeParse(error.to_string()))?;
    let (audio_ordinal, stream) = select_default_audio_probe_stream(&parsed.streams)
        .ok_or(FfmpegDecoderError::InvalidMediaInfo)?;
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if extension == "mpc" {
        let info = parse_mpc_stream_info(path).ok_or(FfmpegDecoderError::InvalidMediaInfo)?;
        return Ok(ProbeInfo {
            sample_rate: info.sample_rate,
            num_frames: info.num_frames,
            mpc_leading_skip: Some(info.start_skip),
            seek_from_start: false,
            audio_stream_ordinal: 0,
        });
    }
    if extension == "dtshd" {
        if let Some(info) = parse_dtshd_header_info(path) {
            return Ok(ProbeInfo {
                sample_rate: info.sample_rate,
                num_frames: info.num_frames,
                mpc_leading_skip: None,
                seek_from_start: true,
                audio_stream_ordinal: audio_ordinal,
            });
        }
    }
    let sample_rate = stream
        .sample_rate
        .as_deref()
        .and_then(|raw| raw.trim().parse::<u32>().ok())
        .filter(|rate| *rate > 0)
        .ok_or(FfmpegDecoderError::InvalidMediaInfo)?;
    let duration = parse_positive_f64(stream.duration.as_deref())
        .or_else(|| duration_from_timebase(stream))
        .or_else(|| parse_positive_f64(parsed.format.as_ref().and_then(|f| f.duration.as_deref())))
        .ok_or(FfmpegDecoderError::InvalidMediaInfo)?;
    let num_frames = ((duration * f64::from(sample_rate)).round() as usize).max(1);

    Ok(ProbeInfo {
        sample_rate,
        num_frames,
        mpc_leading_skip: None,
        // FFmpeg 9.1 的 MKA 输入 seek 在多音轨/有损编码下帧数存在漂移；
        // AC-3 / E-AC-3 / DTS 裸流的 1/90000 时间戳逐帧取整误差会随目标位置线性累积
        //（10s 样本实测：AC-3 在 0.5s 偏差 5 帧、9.9s 偏差 97 帧；DTS 9.9s 偏差 375 帧），
        // 因此统一从文件头解码并丢弃目标帧，保证样本级 seek 对齐。
        seek_from_start: extension == "mka" || is_raw_stream_extension(&extension),
        audio_stream_ordinal: audio_ordinal,
    })
}

pub struct FfmpegDecoder {
    path: PathBuf,
    ffmpeg_path: PathBuf,
    sample_rate: u32,
    num_frames: usize,
    mpc_leading_skip: Option<usize>,
    seek_from_start: bool,
    audio_stream_ordinal: usize,
    frames_to_discard: usize,
    current_frame: usize,
    child: Option<Child>,
    stdout: Option<ChildStdout>,
}

impl FfmpegDecoder {
    pub fn open(path: &str) -> Result<Self, FfmpegDecoderError> {
        let ffmpeg_path = resolve_ffmpeg().ok_or(FfmpegDecoderError::FfmpegUnavailable)?;
        Self::open_with_ffmpeg(path, &ffmpeg_path)
    }

    fn open_with_ffmpeg(path: &str, ffmpeg_path: &Path) -> Result<Self, FfmpegDecoderError> {
        let ffprobe = resolve_ffprobe(ffmpeg_path).ok_or(FfmpegDecoderError::FfprobeUnavailable)?;
        let path_buf = PathBuf::from(path);
        let info = probe_file(&ffprobe, &path_buf)?;
        let mut decoder = Self {
            path: path_buf,
            ffmpeg_path: ffmpeg_path.to_path_buf(),
            sample_rate: info.sample_rate,
            num_frames: info.num_frames,
            mpc_leading_skip: info.mpc_leading_skip,
            seek_from_start: info.seek_from_start,
            audio_stream_ordinal: info.audio_stream_ordinal,
            frames_to_discard: 0,
            current_frame: 0,
            child: None,
            stdout: None,
        };
        decoder.spawn_at(0)?;
        Ok(decoder)
    }

    fn spawn_at(&mut self, start_frame: usize) -> Result<(), FfmpegDecoderError> {
        self.stop_process();
        let start_frame = start_frame.min(self.num_frames);
        let mut command = Command::new(&self.ffmpeg_path);
        command
            .arg("-hide_banner")
            .arg("-loglevel")
            .arg("error")
            .arg("-nostdin")
            .arg("-xerror");
        // FFmpeg 9.1 的 MPC 解复用器不支持可靠 seek（SV8 的 -ss 仍从开头输出，
        // SV7 的 -ss 落点也不等于目标样本）；MPC 统一从文件头解码，再按官方
        // gapless 规则丢弃前导与 seek 偏移，保证样本级对齐。
        // MKA 与 AC-3 / E-AC-3 / DTS / DTS-HD 裸流的输入 -ss 同样存在帧数漂移，
        // 统一从头解码并丢弃目标帧。
        if let Some(mpc_skip) = self.mpc_leading_skip {
            self.frames_to_discard = mpc_skip.saturating_add(start_frame);
        } else if self.seek_from_start {
            self.frames_to_discard = start_frame;
        } else {
            self.frames_to_discard = 0;
            if start_frame > 0 {
                let start_secs = start_frame as f64 / f64::from(self.sample_rate);
                command.arg("-ss").arg(format!("{start_secs:.6}"));
            }
        }
        let audio_map = format!("0:a:{}", self.audio_stream_ordinal);
        command
            .arg("-i")
            .arg(&self.path)
            .arg("-map")
            .arg(audio_map)
            .arg("-vn")
            .arg("-sn")
            .arg("-dn")
            .arg("-f")
            .arg("f32le")
            .arg("-acodec")
            .arg("pcm_f32le")
            .arg("-ac")
            .arg("2")
            .arg("pipe:1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        configure_child_process(&mut command);

        let mut child = command.spawn()?;
        let stdout = child.stdout.take().ok_or(FfmpegDecoderError::NoStdout)?;
        self.child = Some(child);
        self.stdout = Some(stdout);
        self.current_frame = start_frame;
        Ok(())
    }

    fn stop_process(&mut self) {
        self.stdout = None;
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    /// 正常读到 stdout EOF 后回收子进程并检查退出状态。
    ///
    /// `-xerror` 会让解码器错误（如截断 APE 的帧解码失败）以非零状态退出；
    /// 若不检查状态，FFmpeg 9.1 默认可能 exit 0 并只输出少量帧，随后被误当成
    /// 正常的尾部静音补齐。
    fn finish_stream(&mut self) -> Result<(), FfmpegDecoderError> {
        self.stdout = None;
        let Some(mut child) = self.child.take() else {
            return Ok(());
        };
        match child.wait() {
            Ok(status) if status.success() => Ok(()),
            Ok(status) => Err(FfmpegDecoderError::DecodeFailed(status.to_string())),
            Err(error) => Err(FfmpegDecoderError::Io(error)),
        }
    }

    /// 容器时长换算出的 num_frames 可能略大于 FFmpeg 实际输出帧数（如 WMA 夹具
    /// 声明 4388 帧、实际 4096 帧）。Kira 会在 index < num_frames 时继续取帧，
    /// 因此尾部用静音补齐到声明帧数；若一帧都没解出（文件损坏 / 起始即失败），
    /// 仍返回 EndOfStream，避免把整首静音当成成功播放。
    fn pad_silence_to_declared_end(&mut self) -> Result<Vec<Frame>, FfmpegDecoderError> {
        if self.current_frame == 0 || self.current_frame >= self.num_frames {
            return Err(FfmpegDecoderError::EndOfStream);
        }
        let remaining = self.num_frames - self.current_frame;
        let count = remaining.min(FRAMES_PER_CHUNK);
        self.current_frame += count;
        Ok(vec![Frame::new(0.0, 0.0); count])
    }

    /// 丢弃 MPC 前导合成延迟与 seek 偏移对应的解码帧。
    fn discard_frames(&mut self) -> Result<(), FfmpegDecoderError> {
        let mut buffer = [0u8; CHUNK_BYTES];
        while self.frames_to_discard > 0 {
            let frames_to_read = self.frames_to_discard.min(FRAMES_PER_CHUNK);
            let want_bytes = frames_to_read * BYTES_PER_FRAME;
            if self.stdout.is_none() {
                return Err(FfmpegDecoderError::DecodeFailed(
                    "FFmpeg 未输出完整的音频流".to_string(),
                ));
            }
            let mut filled = 0usize;
            let mut read_error = None;
            let mut reached_eof = false;
            {
                let Some(stdout) = self.stdout.as_mut() else {
                    return Err(FfmpegDecoderError::DecodeFailed(
                        "FFmpeg 未输出完整的音频流".to_string(),
                    ));
                };
                while filled < want_bytes {
                    match stdout.read(&mut buffer[filled..want_bytes]) {
                        Ok(0) => {
                            reached_eof = true;
                            break;
                        }
                        Ok(read) => filled += read,
                        Err(error) if error.kind() == ErrorKind::Interrupted => continue,
                        Err(error) => {
                            read_error = Some(error);
                            break;
                        }
                    }
                }
            }
            if let Some(error) = read_error {
                self.stop_process();
                return Err(FfmpegDecoderError::Io(error));
            }
            let complete_frames = filled / BYTES_PER_FRAME;
            if complete_frames < frames_to_read {
                if reached_eof {
                    self.finish_stream()?;
                }
                // MKA/裸流声明的尾部可能比实际解码帧更长（有损编码 padding）。
                // seek 落入声明尾部时丢弃阶段提前遇到 EOF 不应报错，交给后续
                // `pad_silence_to_declared_end` 输出剩余静音；MPC 仍需严格报错。
                if self.seek_from_start && self.mpc_leading_skip.is_none() {
                    self.stop_process();
                    self.frames_to_discard = 0;
                    return Ok(());
                }
                self.stop_process();
                return Err(FfmpegDecoderError::DecodeFailed(
                    "FFmpeg 未输出完整的音频流".to_string(),
                ));
            }
            self.frames_to_discard -= complete_frames;
        }
        Ok(())
    }

    fn decode_chunk(&mut self) -> Result<Vec<Frame>, FfmpegDecoderError> {
        if self.current_frame >= self.num_frames {
            self.stop_process();
            return Err(FfmpegDecoderError::EndOfStream);
        }
        if self.frames_to_discard > 0 {
            self.discard_frames()?;
        }
        if self.stdout.is_none() {
            if self.mpc_leading_skip.is_some() && self.current_frame < self.num_frames {
                return Err(FfmpegDecoderError::DecodeFailed(
                    "FFmpeg 未输出足够的音频帧".to_string(),
                ));
            }
            return self.pad_silence_to_declared_end();
        }
        let remaining = self.num_frames - self.current_frame;
        let want_frames = remaining.min(FRAMES_PER_CHUNK);
        let want_bytes = want_frames * BYTES_PER_FRAME;
        let mut buffer = [0u8; CHUNK_BYTES];
        let mut filled = 0usize;
        let mut read_error = None;
        let mut reached_eof = false;

        {
            let Some(stdout) = self.stdout.as_mut() else {
                return Err(FfmpegDecoderError::DecodeFailed(
                    "FFmpeg 未输出足够的音频帧".to_string(),
                ));
            };
            while filled < want_bytes {
                match stdout.read(&mut buffer[filled..want_bytes]) {
                    Ok(0) => {
                        reached_eof = true;
                        break;
                    }
                    Ok(read) => filled += read,
                    Err(error) if error.kind() == ErrorKind::Interrupted => continue,
                    Err(error) => {
                        read_error = Some(error);
                        break;
                    }
                }
            }
        }

        if let Some(error) = read_error {
            self.stop_process();
            return Err(FfmpegDecoderError::Io(error));
        }

        if reached_eof {
            self.finish_stream()?;
        }

        let complete_frames = filled / BYTES_PER_FRAME;
        if complete_frames == 0 {
            if self.mpc_leading_skip.is_some() {
                return Err(FfmpegDecoderError::DecodeFailed(
                    "FFmpeg 未输出足够的音频帧".to_string(),
                ));
            }
            return self.pad_silence_to_declared_end();
        }

        let mut frames = Vec::with_capacity(complete_frames);
        for sample in buffer[..complete_frames * BYTES_PER_FRAME].chunks_exact(BYTES_PER_FRAME) {
            let left = f32::from_le_bytes([sample[0], sample[1], sample[2], sample[3]]);
            let right = f32::from_le_bytes([sample[4], sample[5], sample[6], sample[7]]);
            frames.push(Frame::new(left, right));
        }
        self.current_frame += complete_frames;
        Ok(frames)
    }
}

impl KiraDecoder for FfmpegDecoder {
    type Error = FfmpegDecoderError;

    fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    fn num_frames(&self) -> usize {
        self.num_frames
    }

    fn decode(&mut self) -> Result<Vec<Frame>, Self::Error> {
        self.decode_chunk()
    }

    fn seek(&mut self, index: usize) -> Result<usize, Self::Error> {
        let index = index.min(self.num_frames);
        if self.stdout.is_some() && index == self.current_frame {
            return Ok(index);
        }
        if (self.mpc_leading_skip.is_some() || self.seek_from_start) && index == self.num_frames {
            self.stop_process();
            self.frames_to_discard = 0;
            self.current_frame = index;
            return Ok(index);
        }
        self.spawn_at(index)?;
        Ok(index)
    }
}

impl Drop for FfmpegDecoder {
    fn drop(&mut self) {
        self.stop_process();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture_path(name: &str) -> String {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/audio")
            .join(name)
            .to_string_lossy()
            .into_owned()
    }

    fn require_ffmpeg_tools(context: &str) -> Option<(PathBuf, PathBuf)> {
        let Some(ffmpeg) = resolve_ffmpeg() else {
            crate::test_support::skip_or_fail_missing_tool("ffmpeg", context);
            return None;
        };
        let Some(ffprobe) = resolve_ffprobe(&ffmpeg) else {
            crate::test_support::skip_or_fail_missing_tool("ffprobe", context);
            return None;
        };
        Some((ffmpeg, ffprobe))
    }

    #[test]
    fn ffprobe_metadata_parser_reads_common_tags() {
        let json = br#"{
            "streams": [
                {"codec_type": "audio", "duration": "12.5", "tags": {"artist": "Stream Artist"}},
                {"codec_type": "video", "tags": {"title": "Stream Title"}}
            ],
            "format": {
                "duration": "13.25",
                "tags": {
                    "title": "Song Title",
                    "artist": "Artist",
                    "album": "Album",
                    "album_artist": "Album Artist",
                    "track": "3/12"
                }
            }
        }"#;
        let metadata = parse_ffprobe_metadata_json(json).expect("valid ffprobe metadata");
        assert_eq!(metadata.title.as_deref(), Some("Song Title"));
        assert_eq!(metadata.artist.as_deref(), Some("Artist"));
        assert_eq!(metadata.album.as_deref(), Some("Album"));
        assert_eq!(metadata.album_artist.as_deref(), Some("Album Artist"));
        assert_eq!(metadata.track_number, Some(3));
        assert_eq!(metadata.duration, 13.25);
    }

    #[test]
    fn ffprobe_metadata_parser_handles_stream_fallback_and_empty() {
        let json = br#"{
            "streams": [{"codec_type": "audio", "duration": "4.5", "tags": {"artist": "Only Stream"}}],
            "format": {"tags": {}}
        }"#;
        let metadata = parse_ffprobe_metadata_json(json).expect("stream duration fallback");
        assert_eq!(metadata.artist.as_deref(), Some("Only Stream"));
        assert_eq!(metadata.duration, 4.5);
        assert_eq!(
            parse_ffprobe_metadata_json(br#"{"format":{},"streams":[]}"#),
            None
        );
    }

    #[test]
    fn ffprobe_metadata_parser_locates_attached_pic_and_image_stream() {
        let json = br#"{
            "streams": [
                {"index": 0, "codec_type": "audio", "codec_name": "wmav2", "duration": "4.0"},
                {"index": 1, "codec_type": "video", "codec_name": "mjpeg",
                 "disposition": {"attached_pic": 1}, "tags": {"comment": "Cover (front)"}}
            ],
            "format": {"duration": "4.0"}
        }"#;
        let metadata = parse_ffprobe_metadata_json(json).expect("cover stream metadata");
        assert_eq!(metadata.cover_stream_index, Some(1));

        // 个别容器不写 attached_pic，仅以图片编码的 video 流暴露封面。
        let fallback = br#"{
            "streams": [
                {"index": 0, "codec_type": "audio"},
                {"index": 3, "codec_type": "video", "codec_name": "png"}
            ],
            "format": {"duration": "4.0"}
        }"#;
        let metadata = parse_ffprobe_metadata_json(fallback).expect("image stream metadata");
        assert_eq!(metadata.cover_stream_index, Some(3));

        let no_cover = br#"{
            "streams": [
                {"index": 0, "codec_type": "audio"},
                {"index": 1, "codec_type": "video", "codec_name": "h264"}
            ],
            "format": {"duration": "4.0"}
        }"#;
        let metadata = parse_ffprobe_metadata_json(no_cover).expect("audio only metadata");
        assert_eq!(metadata.cover_stream_index, None);
    }

    #[test]
    fn probe_fixture_reports_sample_rate_and_duration() {
        let Some((_ffmpeg, ffprobe)) = require_ffmpeg_tools("ffmpeg_decoder probe wma fixture")
        else {
            return;
        };
        let info = probe_file(&ffprobe, Path::new(&fixture_path("wma.wma"))).expect("probe wma");
        assert_eq!(info.sample_rate, 22_050);
        assert!(
            (4000..=4800).contains(&info.num_frames),
            "unexpected frame count: {}",
            info.num_frames
        );
    }

    fn assert_fixture_decodes_and_seeks(name: &str, expected_rate: u32) {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("ffmpeg_decoder fixture decode/seek")
        else {
            return;
        };
        let path = fixture_path(name);
        let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
            .unwrap_or_else(|e| panic!("open {name}: {e}"));
        assert_eq!(decoder.sample_rate(), expected_rate, "fixture {name}");
        assert!(decoder.num_frames() > 0, "fixture {name}");

        let frames = decoder
            .decode()
            .unwrap_or_else(|e| panic!("decode {name}: {e}"));
        assert!(!frames.is_empty(), "fixture {name}");
        let peak = frames
            .iter()
            .map(|frame| frame.left.abs().max(frame.right.abs()))
            .fold(0.0f32, f32::max);
        assert!(
            peak > 0.001,
            "fixture {name} decoded silent PCM (peak {peak})"
        );

        let target = decoder.num_frames() / 2;
        let actual = decoder
            .seek(target)
            .unwrap_or_else(|e| panic!("seek {name}: {e}"));
        assert_eq!(actual, target, "fixture {name}");
        let frames_after_seek = decoder
            .decode()
            .unwrap_or_else(|e| panic!("decode after seek {name}: {e}"));
        assert!(!frames_after_seek.is_empty(), "fixture {name}");
    }

    #[test]
    fn decoder_spawns_reads_pcm_and_seeks() {
        assert_fixture_decodes_and_seeks("wma.wma", 22_050);
    }

    #[test]
    fn mpc_stream_info_parser_reads_authoritative_sv7_sv8_gapless_lengths() {
        for name in NEW_FORMAT_MPC_FIXTURES {
            let path = PathBuf::from(fixture_path(name));
            let info =
                parse_mpc_stream_info(&path).unwrap_or_else(|| panic!("parse MPC header {name}"));
            assert_eq!(info.sample_rate, 44_100, "{name}");
            assert_eq!(info.num_frames, 44_100, "{name}");
            assert_eq!(info.start_skip, 481, "{name}");
        }
        let sv7 = parse_mpc_stream_info(&PathBuf::from(fixture_path("mpc_sv7_stereo.mpc")))
            .expect("SV7 header");
        let sv8 = parse_mpc_stream_info(&PathBuf::from(fixture_path("mpc_sv8_stereo.mpc")))
            .expect("SV8 header");
        assert_eq!(sv7, sv8);

        let tmp = tempfile::TempDir::new().unwrap();
        let legacy = tmp.path().join("legacy.mp+");
        std::fs::copy(fixture_path("mpc_sv7_stereo.mpc"), &legacy).unwrap();
        assert!(parse_mpc_stream_info(&legacy).is_none());
    }

    #[test]
    fn mpc_decoder_trims_gapless_and_seeks_exactly() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("MPC gapless decode and seek") else {
            return;
        };
        for name in NEW_FORMAT_MPC_FIXTURES {
            let path = fixture_path(name);
            let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
                .unwrap_or_else(|e| panic!("open {name}: {e}"));
            assert_eq!(decoder.sample_rate(), 44_100, "{name}");
            assert_eq!(decoder.num_frames(), 44_100, "{name}");

            let mut full = Vec::with_capacity(44_100);
            loop {
                match decoder.decode() {
                    Ok(frames) => {
                        assert!(!frames.is_empty(), "{name} empty chunk before end");
                        full.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                    }
                    Err(FfmpegDecoderError::EndOfStream) => break,
                    Err(error) => panic!("decode {name}: {error}"),
                }
            }
            assert_eq!(full.len(), 44_100, "{name} playable frames");

            assert_eq!(decoder.seek(22_050).expect("seek midpoint"), 22_050);
            let mut tail = Vec::with_capacity(22_050);
            loop {
                match decoder.decode() {
                    Ok(frames) => {
                        assert!(!frames.is_empty(), "{name} empty chunk after seek");
                        tail.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                    }
                    Err(FfmpegDecoderError::EndOfStream) => break,
                    Err(error) => panic!("decode after seek {name}: {error}"),
                }
            }
            assert_eq!(tail.len(), 22_050, "{name} frames after seek");
            for (index, (actual, expected)) in tail.iter().zip(&full[22_050..]).enumerate() {
                assert!(
                    (actual.0 - expected.0).abs() < 1e-6 && (actual.1 - expected.1).abs() < 1e-6,
                    "{name} seek sample mismatch at {index}: {actual:?} vs {expected:?}"
                );
            }
        }
    }

    #[test]
    fn truncated_mpc_reports_decode_failure_instead_of_padding_silence() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("truncated MPC failure semantics")
        else {
            return;
        };
        let path = fixture_path("negative_truncated.mpc");
        let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
            .expect("truncated MPC header should still open");
        assert_eq!(decoder.num_frames(), 44_100);
        let mut decoded = 0usize;
        let error = loop {
            match decoder.decode() {
                Ok(frames) => {
                    assert!(!frames.is_empty(), "truncated MPC returned empty success");
                    decoded += frames.len();
                    assert!(
                        decoded < 44_100,
                        "truncated MPC decoded too much: {decoded}"
                    );
                }
                Err(error) => break error,
            }
        };
        assert!(
            matches!(&error, FfmpegDecoderError::DecodeFailed(_)),
            "expected DecodeFailed, got {error:?}"
        );
        assert!(decoded < 44_100);
    }

    #[test]
    fn truncated_ape_reports_decode_failure_instead_of_padding_silence() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("truncated APE failure semantics")
        else {
            return;
        };
        let path = fixture_path("negative_truncated.ape");
        let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
            .expect("truncated APE header should still open");
        assert_eq!(decoder.num_frames(), 44_100);
        let mut decoded = 0usize;
        let error = loop {
            match decoder.decode() {
                Ok(frames) => {
                    assert!(!frames.is_empty(), "truncated APE returned empty success");
                    decoded += frames.len();
                    assert!(
                        decoded < 20_000,
                        "truncated APE should fail before padding, decoded={decoded}"
                    );
                }
                Err(error) => break error,
            }
        };
        assert!(
            matches!(&error, FfmpegDecoderError::DecodeFailed(_)),
            "expected DecodeFailed, got {error:?}"
        );
        assert!(decoded < 44_100);
    }

    #[test]
    fn decoder_pads_wma_eof_to_declared_frame_count_without_error() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("ffmpeg_decoder wma padding") else {
            return;
        };
        let path = fixture_path("wma.wma");
        let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg).expect("open wma");
        let declared = decoder.num_frames();
        let mut decoded = 0usize;
        let mut last_chunk = Vec::new();
        while decoded < declared {
            let chunk = decoder
                .decode()
                .unwrap_or_else(|error| panic!("decode before declared end: {error}"));
            assert!(!chunk.is_empty(), "decoder returned an empty chunk early");
            decoded += chunk.len();
            last_chunk = chunk;
        }
        assert_eq!(
            decoded, declared,
            "decoded frames should reach declared total"
        );
        // 该夹具封装声明 0.199s（4388 帧），FFmpeg 实际只输出 4096 帧；尾部应以静音补齐，
        // 不能像旧实现那样在 4096 帧后返回 EOF 错误，让 Kira 把播放判为错误收尾。
        assert!(
            last_chunk
                .iter()
                .all(|frame| frame.left == 0.0 && frame.right == 0.0),
            "tail padding should be silence"
        );
        assert!(matches!(
            decoder.decode(),
            Err(FfmpegDecoderError::EndOfStream)
        ));
    }

    #[test]
    fn decoder_handles_wavpack_fixture() {
        assert_fixture_decodes_and_seeks("pcm.wv", 22_050);
    }

    #[test]
    fn decoder_handles_tta_fixture() {
        assert_fixture_decodes_and_seeks("pcm.tta", 22_050);
    }

    #[test]
    fn decoder_full_decode_wma_never_errors_before_declared_end() {
        // 回归：wma.wma 的 ffprobe duration 换算为 4388 帧，而 FFmpeg 实际只输出
        // 4096 帧。旧实现第 5 次 decode_chunk 返回 EndOfStream，Kira 在 index <
        // num_frames 时按错误提前收尾。修复后应无错误补足到声明帧数（尾部为静音）。
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("ffmpeg_decoder wma full decode")
        else {
            return;
        };
        let path = fixture_path("wma.wma");
        let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
            .unwrap_or_else(|e| panic!("open wma.wma: {e}"));
        let declared = decoder.num_frames();
        assert!(
            declared > 4096,
            "expected declared container frames to exceed actual 4096, got {declared}"
        );

        let mut decoded = 0usize;
        while decoded < declared {
            let frames = decoder
                .decode()
                .unwrap_or_else(|e| panic!("decode at {decoded}/{declared}: {e}"));
            assert!(
                !frames.is_empty(),
                "decoder returned empty before declared end at {decoded}/{declared}"
            );
            decoded += frames.len();
        }
        assert_eq!(decoded, declared);

        // 声明末尾之后正常返回 EndOfStream（Kira 正常不会再请求到这里）。
        assert!(matches!(
            decoder.decode(),
            Err(FfmpegDecoderError::EndOfStream)
        ));
    }

    struct NewFormatLosslessFixture {
        name: &'static str,
        reference: &'static str,
        bits: u8,
        channels: u8,
    }

    const NEW_FORMAT_LOSSLESS_FIXTURES: &[NewFormatLosslessFixture] = &[
        NewFormatLosslessFixture {
            name: "ape_16_mono_c2000.ape",
            reference: "ref_1s_mono_16.wav",
            bits: 16,
            channels: 1,
        },
        NewFormatLosslessFixture {
            name: "ape_16_stereo_c1000.ape",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "ape_16_stereo_c2000.ape",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "ape_16_stereo_c3000.ape",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "ape_16_stereo_c4000.ape",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "ape_16_stereo_c5000.ape",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "ape_16_stereo_tagged.ape",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "ape_24_mono_c2000.ape",
            reference: "ref_1s_mono_24.wav",
            bits: 24,
            channels: 1,
        },
        NewFormatLosslessFixture {
            name: "ape_24_stereo_c2000.ape",
            reference: "ref_1s_stereo_24.wav",
            bits: 24,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "mka_cover.mka",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "mka_multitrack_default.mka",
            // 第二轨（a:1）标记 default=1，默认轨切换后播放内容应匹配备用参考信号。
            reference: "ref_1s_stereo_alt_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "mka_stereo_flac.mka",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "tak_16_mono_p2.tak",
            reference: "ref_1s_mono_16.wav",
            bits: 16,
            channels: 1,
        },
        NewFormatLosslessFixture {
            name: "tak_16_stereo_p2.tak",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "tak_16_stereo_tagged.tak",
            reference: "ref_1s_stereo_16.wav",
            bits: 16,
            channels: 2,
        },
        NewFormatLosslessFixture {
            name: "tak_24_mono_p2.tak",
            reference: "ref_1s_mono_24.wav",
            bits: 24,
            channels: 1,
        },
        NewFormatLosslessFixture {
            name: "tak_24_stereo_p2.tak",
            reference: "ref_1s_stereo_24.wav",
            bits: 24,
            channels: 2,
        },
    ];

    const NEW_FORMAT_MPC_FIXTURES: &[&str] = &[
        "mpc_sv7_stereo.mpc",
        "mpc_sv7_tagged.mpc",
        "mpc_sv8_stereo.mpc",
        "mpc_sv8_tagged.mpc",
    ];

    /// 1 秒 AAC-LC 有损 MKA（FFmpeg 9.1 生成）：实际解码 44100 帧，容器声明约 45114 帧。
    const MKA_LOSSY_FIXTURE: (&str, u64) = ("mka_stereo_aac.mka", 18_007);

    struct RawStreamFixture {
        name: &'static str,
        bytes: u64,
        /// FFmpeg 9.1 完整解码的实际帧数。
        decoded_frames: usize,
        /// 产品按 FFprobe 时长或 DTSHDHDR AUPR-HDR 原始样本数对齐后的声明帧数。
        num_frames: usize,
        /// 有损编码器前导延迟（FFmpeg 9.1 裸流解码输出未裁剪）：AC-3/E-AC-3 256 帧，DTS 512 帧。
        codec_delay_frames: usize,
    }

    /// 第 5 步新增的裸流夹具（全部来自 ref_1s_stereo_16.wav，44100 Hz / 2ch）。
    const RAW_STREAM_FIXTURES: &[RawStreamFixture] = &[
        RawStreamFixture {
            name: "ac3_stereo_192k.ac3",
            bytes: 24_240,
            decoded_frames: 44_544,
            num_frames: 44_541,
            codec_delay_frames: 256,
        },
        RawStreamFixture {
            name: "eac3_stereo_192k.eac3",
            bytes: 24_240,
            decoded_frames: 44_544,
            num_frames: 44_643,
            codec_delay_frames: 256,
        },
        RawStreamFixture {
            name: "dts_stereo_768k.dts",
            bytes: 97_092,
            decoded_frames: 44_544,
            num_frames: 44_602,
            codec_delay_frames: 512,
        },
        RawStreamFixture {
            name: "dtshd_wrapped_stereo.dtshd",
            bytes: 97_169,
            decoded_frames: 44_100,
            // DTSHDHDR AUPR-HDR 的 orig_nb_samples=44100，覆盖 FFmpeg 的
            // num_frames * samples_per_frame = 45056 声明（含编码尾 padding）。
            num_frames: 44_100,
            codec_delay_frames: 512,
        },
    ];

    const NEW_FORMAT_NEGATIVE_FIXTURES: &[(&str, u64)] = &[
        ("negative_truncated.ape", 4096),
        ("negative_truncated.mka", 2048),
        ("negative_truncated.mpc", 2048),
        ("negative_truncated.tak", 4096),
    ];

    const NEW_FORMAT_REFERENCE_FILES: &[(&str, u64)] = &[
        ("ref_1s_stereo_16.wav", 176_444),
        ("ref_1s_stereo_24.wav", 264_668),
        ("ref_1s_mono_16.wav", 88_244),
        ("ref_1s_mono_24.wav", 132_368),
        ("ref_1s_stereo_alt_16.wav", 176_444),
        ("cover_32.png", 2_087),
    ];

    #[test]
    fn new_format_fixture_files_are_present() {
        for fixture in NEW_FORMAT_LOSSLESS_FIXTURES {
            let path = fixture_path(fixture.name);
            let metadata = std::fs::metadata(&path)
                .unwrap_or_else(|error| panic!("missing fixture {}: {error}", fixture.name));
            assert!(
                metadata.len() > 0,
                "fixture {} should not be empty",
                fixture.name
            );
        }
        for name in NEW_FORMAT_MPC_FIXTURES {
            let path = fixture_path(name);
            let metadata = std::fs::metadata(&path)
                .unwrap_or_else(|error| panic!("missing fixture {name}: {error}"));
            assert!(metadata.len() > 0, "fixture {name} should not be empty");
        }
        let (lossy_name, lossy_len) = MKA_LOSSY_FIXTURE;
        let lossy_metadata = std::fs::metadata(fixture_path(lossy_name))
            .unwrap_or_else(|error| panic!("missing fixture {lossy_name}: {error}"));
        assert_eq!(
            lossy_metadata.len(),
            lossy_len,
            "lossy MKA fixture {lossy_name} size should match MANIFEST.md"
        );
        for fixture in RAW_STREAM_FIXTURES {
            let metadata = std::fs::metadata(fixture_path(fixture.name))
                .unwrap_or_else(|error| panic!("missing fixture {}: {error}", fixture.name));
            assert_eq!(
                metadata.len(),
                fixture.bytes,
                "raw fixture {} size should match MANIFEST.md",
                fixture.name
            );
        }
        for (name, expected_len) in NEW_FORMAT_NEGATIVE_FIXTURES {
            let path = fixture_path(name);
            let metadata = std::fs::metadata(&path)
                .unwrap_or_else(|error| panic!("missing fixture {name}: {error}"));
            assert_eq!(
                metadata.len(),
                *expected_len,
                "truncated fixture {name} should keep its documented size"
            );
        }
        for (name, expected_len) in NEW_FORMAT_REFERENCE_FILES {
            let path = fixture_path(name);
            let metadata = std::fs::metadata(&path)
                .unwrap_or_else(|error| panic!("missing reference file {name}: {error}"));
            assert_eq!(
                metadata.len(),
                *expected_len,
                "reference file {name} size should match MANIFEST.md"
            );
        }
        let manifest = fixture_path("MANIFEST.md");
        let metadata = std::fs::metadata(&manifest)
            .unwrap_or_else(|error| panic!("missing fixture MANIFEST.md: {error}"));
        assert!(
            metadata.len() > 0,
            "fixture MANIFEST.md should not be empty"
        );
    }

    fn decode_to_raw(
        ffmpeg: &Path,
        path: &Path,
        stream_map: &str,
        fmt: &str,
        codec: &str,
        channels: u8,
        label: &str,
    ) -> Vec<u8> {
        let output = Command::new(ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-i"])
            .arg(path)
            .args(["-map", stream_map, "-vn", "-sn", "-dn", "-f", fmt])
            .args(["-acodec", codec, "-ac"])
            .arg(channels.to_string())
            .args(["-ar", "44100", "pipe:1"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output()
            .unwrap_or_else(|error| panic!("spawn ffmpeg for {label}: {error}"));
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(
            output.status.success(),
            "ffmpeg decode {label} failed: {stderr}"
        );
        assert!(
            output.stderr.is_empty(),
            "ffmpeg decode {label} wrote stderr: {stderr}"
        );
        output.stdout
    }

    fn decode_fixture_with_ffmpeg(ffmpeg: &Path, name: &str) -> Vec<u8> {
        decode_to_raw(
            ffmpeg,
            &PathBuf::from(fixture_path(name)),
            "0:a:0",
            "f32le",
            "pcm_f32le",
            2,
            name,
        )
    }

    fn pcm_rms(data: &[u8]) -> f32 {
        assert_eq!(
            data.len() % 8,
            0,
            "f32le stereo PCM should be 8-byte aligned"
        );
        let mut sum_squares = 0.0f64;
        let mut sample_count = 0usize;
        for frame in data.chunks_exact(8) {
            for channel in [&frame[..4], &frame[4..]] {
                let sample = f32::from_le_bytes([channel[0], channel[1], channel[2], channel[3]]);
                assert!(sample.is_finite(), "decoded PCM contains non-finite sample");
                sum_squares += f64::from(sample) * f64::from(sample);
                sample_count += 1;
            }
        }
        assert!(sample_count > 0, "decoded PCM should not be empty");
        (sum_squares / sample_count as f64).sqrt() as f32
    }

    #[test]
    fn new_format_fixture_self_test_decodes_all_positive_samples() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("new format fixture decode self-test")
        else {
            return;
        };
        for fixture in NEW_FORMAT_LOSSLESS_FIXTURES {
            let name = fixture.name;
            let pcm = decode_fixture_with_ffmpeg(&ffmpeg, name);
            assert_eq!(
                pcm.len(),
                44_100 * 8,
                "lossless fixture {name} should decode to 44100 stereo f32le frames"
            );
            let rms = pcm_rms(&pcm);
            assert!(
                rms > 0.05,
                "lossless fixture {name} decoded near-silent PCM (RMS {rms})"
            );
        }
        for name in NEW_FORMAT_MPC_FIXTURES {
            let pcm = decode_fixture_with_ffmpeg(&ffmpeg, name);
            let encoded_frames = pcm.len() / 8;
            // FFmpeg 9.1 输出 44100 内容帧 + 481 前导 + 347 尾部 = 44928 帧
            //（1D 已用官方 mpcdec 输出对照确证）；不同 FFmpeg 版本可能裁掉延迟，
            // 因此这里只要求解码出约 1 秒内容，不锁死延迟帧数。
            assert!(
                (44_100..=45_000).contains(&encoded_frames),
                "MPC fixture {name} unexpected frame count: {encoded_frames}"
            );
            let rms = pcm_rms(&pcm);
            assert!(
                rms > 0.05,
                "MPC fixture {name} decoded near-silent PCM (RMS {rms})"
            );
        }
        for fixture in RAW_STREAM_FIXTURES {
            let pcm = decode_fixture_with_ffmpeg(&ffmpeg, fixture.name);
            assert_eq!(
                pcm.len() / 8,
                fixture.decoded_frames,
                "raw fixture {} decode frames",
                fixture.name
            );
            let rms = pcm_rms(&pcm);
            assert!(
                rms > 0.05,
                "raw fixture {} decoded near-silent PCM (RMS {rms})",
                fixture.name
            );
        }
    }

    #[test]
    fn new_format_lossless_fixtures_match_reference_pcm_bit_exact() {
        let Some((ffmpeg, _ffprobe)) =
            require_ffmpeg_tools("new format lossless bit-exact self-test")
        else {
            return;
        };
        for fixture in NEW_FORMAT_LOSSLESS_FIXTURES {
            let (sample_format, codec) = if fixture.bits == 24 {
                ("s24le", "pcm_s24le")
            } else {
                ("s16le", "pcm_s16le")
            };
            let expected_len =
                44_100 * usize::from(fixture.channels) * usize::from(fixture.bits / 8);
            let reference_path = PathBuf::from(fixture_path(fixture.reference));
            let reference = decode_to_raw(
                &ffmpeg,
                &reference_path,
                "0:a:0",
                sample_format,
                codec,
                fixture.channels,
                fixture.reference,
            );
            assert_eq!(
                reference.len(),
                expected_len,
                "reference {} should decode to 1s of {}-bit {}ch PCM",
                fixture.reference,
                fixture.bits,
                fixture.channels
            );
            let decoded_path = PathBuf::from(fixture_path(fixture.name));
            let stream_map = if fixture.name == "mka_multitrack_default.mka" {
                "0:a:1"
            } else {
                "0:a:0"
            };
            let decoded = decode_to_raw(
                &ffmpeg,
                &decoded_path,
                stream_map,
                sample_format,
                codec,
                fixture.channels,
                fixture.name,
            );
            assert_eq!(
                decoded, reference,
                "lossless fixture {} should decode bit-exact to {}",
                fixture.name, fixture.reference
            );
        }

        // MKA 多轨夹具第二轨使用备用信号，单独核对第二轨内容未串轨。
        let alt_reference = decode_to_raw(
            &ffmpeg,
            &PathBuf::from(fixture_path("ref_1s_stereo_alt_16.wav")),
            "0:a:0",
            "s16le",
            "pcm_s16le",
            2,
            "ref_1s_stereo_alt_16.wav",
        );
        let alt_track = decode_to_raw(
            &ffmpeg,
            &PathBuf::from(fixture_path("mka_multitrack_default.mka")),
            "0:a:1",
            "s16le",
            "pcm_s16le",
            2,
            "mka_multitrack_default.mka a:1",
        );
        assert_eq!(
            alt_track, alt_reference,
            "mka_multitrack_default.mka track 1 should match ref_1s_stereo_alt_16.wav"
        );
    }

    fn compare_f32_pcm_aligned(
        reference: &[u8],
        decoded: &[u8],
        delay_frames: usize,
    ) -> (usize, f64, f64) {
        assert_eq!(reference.len() % 8, 0, "reference f32le stereo alignment");
        assert_eq!(decoded.len() % 8, 0, "decoded f32le stereo alignment");
        let decoded_frames = decoded.len() / 8;
        let start_frame = delay_frames.min(decoded_frames);
        let aligned = &decoded[start_frame * 8..];
        let compared_frames = (reference.len() / 8).min(aligned.len() / 8);
        let mut signal_energy = 0.0f64;
        let mut error_energy = 0.0f64;
        let mut cross = 0.0f64;
        let mut decoded_energy = 0.0f64;
        for (ref_frame, dec_frame) in reference
            .chunks_exact(8)
            .zip(aligned.chunks_exact(8))
            .take(compared_frames)
        {
            for offset in [0usize, 4usize] {
                let a = f32::from_le_bytes(
                    ref_frame[offset..offset + 4]
                        .try_into()
                        .expect("4-byte reference f32 sample"),
                ) as f64;
                let b = f32::from_le_bytes(
                    dec_frame[offset..offset + 4]
                        .try_into()
                        .expect("4-byte decoded f32 sample"),
                ) as f64;
                signal_energy += a * a;
                decoded_energy += b * b;
                cross += a * b;
                let diff = a - b;
                error_energy += diff * diff;
            }
        }
        let snr_db = if error_energy > 0.0 {
            10.0 * (signal_energy / error_energy).log10()
        } else {
            f64::INFINITY
        };
        let denominator = (signal_energy * decoded_energy).sqrt();
        let correlation = if denominator > 0.0 {
            cross / denominator
        } else {
            0.0
        };
        (compared_frames, snr_db, correlation)
    }

    #[test]
    fn new_format_mpc_fixtures_decode_close_to_reference() {
        let Some((ffmpeg, _ffprobe)) =
            require_ffmpeg_tools("new format MPC aligned decode self-test")
        else {
            return;
        };
        let reference = decode_to_raw(
            &ffmpeg,
            &PathBuf::from(fixture_path("ref_1s_stereo_16.wav")),
            "0:a:0",
            "f32le",
            "pcm_f32le",
            2,
            "ref_1s_stereo_16.wav f32le",
        );
        assert_eq!(
            reference.len() / 8,
            44_100,
            "reference should be 44100 frames"
        );
        for name in NEW_FORMAT_MPC_FIXTURES {
            let decoded = decode_fixture_with_ffmpeg(&ffmpeg, name);
            let decoded_frames = decoded.len() / 8;
            assert!(
                (44_100..=45_000).contains(&decoded_frames),
                "MPC fixture {name} unexpected frame count: {decoded_frames}"
            );
            // FFmpeg 9.1 的 MPC 解码器保留 481 帧前导合成延迟；若后续 FFmpeg
            // 版本自行裁剪（输出 44100 帧），则改为直接对齐比较。
            let delay_frames = if decoded_frames >= 44_100 + 481 {
                481
            } else {
                0
            };
            let (compared_frames, snr_db, correlation) =
                compare_f32_pcm_aligned(&reference, &decoded, delay_frames);
            assert!(
                compared_frames >= 44_100,
                "MPC fixture {name} aligned frames {compared_frames} < 44100"
            );
            assert!(
                snr_db >= 60.0,
                "MPC fixture {name} aligned SNR {snr_db:.2} dB < 60 dB"
            );
            assert!(
                correlation >= 0.999,
                "MPC fixture {name} aligned correlation {correlation:.6} < 0.999"
            );
        }
    }

    struct NewFormatTaggedFixture {
        name: &'static str,
        title: &'static str,
        artist: &'static str,
        album: &'static str,
        album_artist: Option<&'static str>,
        track_number: u32,
    }

    const NEW_FORMAT_TAGGED_FIXTURES: &[NewFormatTaggedFixture] = &[
        NewFormatTaggedFixture {
            name: "ape_16_stereo_tagged.ape",
            title: "APE Tagged Fixture",
            artist: "JlocalMusic Test",
            album: "Format Base 1D",
            album_artist: Some("JlocalMusic"),
            track_number: 7,
        },
        NewFormatTaggedFixture {
            name: "tak_16_stereo_tagged.tak",
            title: "TAK Tagged Fixture",
            artist: "JlocalMusic Test",
            album: "Format Base 1D",
            album_artist: Some("JlocalMusic"),
            track_number: 8,
        },
        NewFormatTaggedFixture {
            name: "mpc_sv7_tagged.mpc",
            title: "MPC Tagged Fixture",
            artist: "JlocalMusic Test",
            album: "Format Base 1D",
            album_artist: Some("JlocalMusic"),
            track_number: 6,
        },
        NewFormatTaggedFixture {
            name: "mpc_sv8_tagged.mpc",
            title: "MPC Tagged Fixture",
            artist: "JlocalMusic Test",
            album: "Format Base 1D",
            album_artist: Some("JlocalMusic"),
            track_number: 6,
        },
        NewFormatTaggedFixture {
            name: "mka_cover.mka",
            title: "MKA Cover Fixture",
            artist: "JlocalMusic Test",
            album: "Format Base 1D",
            album_artist: None,
            track_number: 5,
        },
    ];

    #[test]
    fn new_format_tagged_fixtures_expose_expected_tags_and_cover() {
        let Some((_ffmpeg, _ffprobe)) =
            require_ffmpeg_tools("new format tagged fixtures metadata/cover self-test")
        else {
            return;
        };
        for fixture in NEW_FORMAT_TAGGED_FIXTURES {
            let name = fixture.name;
            let path = PathBuf::from(fixture_path(name));
            let probe = probe_metadata(&path)
                .unwrap_or_else(|error| panic!("probe metadata for {name}: {error}"));
            assert_eq!(probe.title.as_deref(), Some(fixture.title), "{name} title");
            assert_eq!(
                probe.artist.as_deref(),
                Some(fixture.artist),
                "{name} artist"
            );
            assert_eq!(probe.album.as_deref(), Some(fixture.album), "{name} album");
            assert_eq!(
                probe.album_artist.as_deref(),
                fixture.album_artist,
                "{name} album_artist"
            );
            assert_eq!(
                probe.track_number,
                Some(fixture.track_number),
                "{name} track_number"
            );
            let cover_index = probe
                .cover_stream_index
                .unwrap_or_else(|| panic!("{name} should expose an embedded cover stream"));
            let cover = extract_embedded_cover(&path, cover_index)
                .unwrap_or_else(|error| panic!("extract cover for {name}: {error}"))
                .unwrap_or_else(|| panic!("{name} cover extraction returned no bytes"));
            assert!(
                cover.starts_with(b"\x89PNG\r\n\x1a\n"),
                "{name} extracted cover should be PNG"
            );
            let image = image::load_from_memory(&cover)
                .unwrap_or_else(|error| panic!("decode extracted PNG cover for {name}: {error}"));
            assert_eq!(
                (image.width(), image.height()),
                (32, 32),
                "{name} cover dimensions"
            );
        }
    }

    #[test]
    fn new_format_mka_multitrack_fixture_marks_second_track_default() {
        let Some((_ffmpeg, ffprobe)) =
            require_ffmpeg_tools("new format MKA multitrack default self-test")
        else {
            return;
        };
        let output = Command::new(&ffprobe)
            .args([
                "-v",
                "error",
                "-select_streams",
                "a",
                "-show_entries",
                "stream=index:stream_disposition=default",
                "-of",
                "json",
            ])
            .arg(fixture_path("mka_multitrack_default.mka"))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output()
            .expect("spawn ffprobe for MKA multitrack default check");
        assert!(
            output.status.success(),
            "ffprobe MKA multitrack failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        let parsed: serde_json::Value =
            serde_json::from_slice(&output.stdout).expect("parse ffprobe stream json");
        let streams = parsed["streams"].as_array().expect("streams array");
        assert_eq!(streams.len(), 2, "fixture should contain two audio streams");
        let default_of = |index: u64| -> i64 {
            streams
                .iter()
                .find(|stream| stream["index"].as_u64() == Some(index))
                .and_then(|stream| stream["disposition"]["default"].as_i64())
                .unwrap_or_else(|| panic!("missing default disposition for stream {index}"))
        };
        assert_eq!(default_of(0), 0, "track 0 should be marked non-default");
        assert_eq!(default_of(1), 1, "track 1 should be marked default");
    }

    #[test]
    fn ffprobe_metadata_prefers_default_audio_track_tags() {
        let json = br#"{
            "streams": [
                {"codec_type": "audio", "disposition": {"default": 0},
                 "tags": {"artist": "Track A Artist", "album": "Track A Album"}},
                {"codec_type": "audio", "disposition": {"default": 1},
                 "tags": {"artist": "Track B Artist", "album": "Track B Album"}},
                {"codec_type": "video", "disposition": {"default": 1},
                 "tags": {"artist": "Cover Artist", "title": "Cover Title"}}
            ],
            "format": {"duration": "1.0", "tags": {"album": "Container Album"}}
        }"#;
        let metadata = parse_ffprobe_metadata_json(json).expect("default track metadata");
        assert_eq!(metadata.artist.as_deref(), Some("Track B Artist"));
        assert_eq!(metadata.album.as_deref(), Some("Container Album"));
        assert_eq!(metadata.title, None, "video stream tags must not leak in");

        let fallback = br#"{
            "streams": [
                {"codec_type": "audio", "disposition": {"default": 0},
                 "tags": {"artist": "First Artist"}},
                {"codec_type": "audio", "disposition": {"default": 0},
                 "tags": {"artist": "Second Artist"}}
            ],
            "format": {}
        }"#;
        let metadata = parse_ffprobe_metadata_json(fallback).expect("fallback track metadata");
        assert_eq!(metadata.artist.as_deref(), Some("First Artist"));
    }

    #[test]
    fn mka_lossy_fixture_pads_declared_tail_and_seeks_from_start() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("MKA lossy AAC decode/seek") else {
            return;
        };
        let path = fixture_path(MKA_LOSSY_FIXTURE.0);
        let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
            .unwrap_or_else(|error| panic!("open lossy MKA: {error}"));
        assert_eq!(decoder.sample_rate(), 44_100);
        let declared_frames = decoder.num_frames();
        assert_eq!(
            decoder.audio_stream_ordinal, 0,
            "single-track AAC MKA should select a:0"
        );
        assert!(decoder.seek_from_start);
        assert!(
            declared_frames > 44_100 && declared_frames < 46_000,
            "AAC MKA container duration should exceed decoded samples without far drift: {declared_frames}"
        );

        let mut full = Vec::with_capacity(declared_frames);
        loop {
            match decoder.decode() {
                Ok(frames) => {
                    assert!(!frames.is_empty(), "decoder returned empty success chunk");
                    full.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                }
                Err(FfmpegDecoderError::EndOfStream) => break,
                Err(error) => panic!("decode lossy MKA at {}: {error}", full.len()),
            }
        }
        assert_eq!(full.len(), declared_frames, "pads to container duration");
        let content_peak = full[..44_100]
            .iter()
            .map(|(left, right)| left.abs().max(right.abs()))
            .fold(0.0f32, f32::max);
        assert!(
            content_peak > 0.05,
            "AAC content peak too low: {content_peak}"
        );
        assert!(
            full[44_100..]
                .iter()
                .all(|(left, right)| *left == 0.0 && *right == 0.0),
            "declared tail beyond decoded AAC samples should be silence"
        );

        let target = 22_050;
        assert_eq!(decoder.seek(target).expect("seek midpoint"), target);
        let mut tail = Vec::with_capacity(declared_frames - target);
        loop {
            match decoder.decode() {
                Ok(frames) => {
                    assert!(!frames.is_empty(), "seek returned empty success chunk");
                    tail.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                }
                Err(FfmpegDecoderError::EndOfStream) => break,
                Err(error) => panic!("decode lossy MKA after seek at {}: {error}", tail.len()),
            }
        }
        assert_eq!(tail.len(), declared_frames - target);
        for (index, (actual, expected)) in tail[..44_100 - target]
            .iter()
            .zip(&full[target..44_100])
            .enumerate()
        {
            assert!(
                (actual.0 - expected.0).abs() < 1e-5 && (actual.1 - expected.1).abs() < 1e-5,
                "from-start seek mismatch at {index}: {actual:?} vs {expected:?}"
            );
        }
        assert!(
            tail[44_100 - target..]
                .iter()
                .all(|(left, right)| *left == 0.0 && *right == 0.0),
            "seek tail beyond decoded AAC samples should be silence"
        );
    }

    #[test]
    fn mka_multitrack_default_track_is_decoded_and_seek_matches_alt_reference() {
        let Some((ffmpeg, ffprobe)) = require_ffmpeg_tools("MKA multitrack default track") else {
            return;
        };
        let path = fixture_path("mka_multitrack_default.mka");
        let info = probe_file(&ffprobe, Path::new(&path)).expect("probe multitrack MKA");
        assert_eq!(info.audio_stream_ordinal, 1, "default track is a:1");
        assert!(info.seek_from_start);
        assert_eq!(info.sample_rate, 44_100);
        assert_eq!(info.num_frames, 44_100);

        let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg).expect("open multitrack");
        let mut decoded = Vec::new();
        loop {
            match decoder.decode() {
                Ok(frames) => {
                    for frame in frames {
                        decoded.extend_from_slice(&frame.left.to_le_bytes());
                        decoded.extend_from_slice(&frame.right.to_le_bytes());
                    }
                }
                Err(FfmpegDecoderError::EndOfStream) => break,
                Err(error) => panic!("decode multitrack default track: {error}"),
            }
        }
        let reference = decode_to_raw(
            &ffmpeg,
            &PathBuf::from(fixture_path("ref_1s_stereo_alt_16.wav")),
            "0:a:0",
            "f32le",
            "pcm_f32le",
            2,
            "ref_1s_stereo_alt_16.wav f32le",
        );
        assert_eq!(
            decoded, reference,
            "default track audio should match alt reference"
        );

        assert_eq!(decoder.seek(22_050).expect("seek multitrack"), 22_050);
        let mut after_seek = Vec::new();
        loop {
            match decoder.decode() {
                Ok(frames) => {
                    for frame in frames {
                        after_seek.extend_from_slice(&frame.left.to_le_bytes());
                        after_seek.extend_from_slice(&frame.right.to_le_bytes());
                    }
                }
                Err(FfmpegDecoderError::EndOfStream) => break,
                Err(error) => panic!("decode multitrack after seek: {error}"),
            }
        }
        assert_eq!(after_seek, reference[22_050 * 8..]);
    }

    #[test]
    fn mka_truncated_fixture_fails_probe_instead_of_padding() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("MKA truncated probe failure") else {
            return;
        };
        let path = fixture_path("negative_truncated.mka");
        let error = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
            .err()
            .expect("truncated MKA must fail to open");
        assert!(
            matches!(error, FfmpegDecoderError::ProbeFailed(_)),
            "truncated MKA should fail in FFprobe, got {error:?}"
        );
        let metadata_error =
            probe_metadata(Path::new(&path)).expect_err("truncated MKA metadata must fail");
        assert!(
            matches!(metadata_error, FfmpegDecoderError::ProbeFailed(_)),
            "truncated MKA metadata should fail in FFprobe, got {metadata_error:?}"
        );
    }

    fn decode_all_stereo_frames(decoder: &mut FfmpegDecoder) -> Vec<(f32, f32)> {
        let mut frames_out = Vec::new();
        loop {
            match decoder.decode() {
                Ok(frames) => {
                    assert!(!frames.is_empty(), "decoder returned empty success chunk");
                    frames_out.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                }
                Err(FfmpegDecoderError::EndOfStream) => break,
                Err(error) => panic!("decode at frame {}: {error}", frames_out.len()),
            }
        }
        frames_out
    }

    #[test]
    fn raw_stream_fixtures_decode_and_seek_samples_exactly() {
        let Some((ffmpeg, ffprobe)) = require_ffmpeg_tools("raw stream decode/seek") else {
            return;
        };
        let reference = decode_to_raw(
            &ffmpeg,
            &PathBuf::from(fixture_path("ref_1s_stereo_16.wav")),
            "0:a:0",
            "f32le",
            "pcm_f32le",
            2,
            "ref_1s_stereo_16.wav f32le",
        );
        assert_eq!(reference.len() / 8, 44_100);
        for fixture in RAW_STREAM_FIXTURES {
            let path = fixture_path(fixture.name);
            let info = probe_file(&ffprobe, Path::new(&path))
                .unwrap_or_else(|error| panic!("probe {}: {error}", fixture.name));
            assert_eq!(info.sample_rate, 44_100, "{}", fixture.name);
            assert_eq!(
                info.num_frames, fixture.num_frames,
                "{} declared frames",
                fixture.name
            );
            assert!(
                info.seek_from_start,
                "{} must seek from start",
                fixture.name
            );
            assert_eq!(info.audio_stream_ordinal, 0, "{}", fixture.name);

            let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
                .unwrap_or_else(|error| panic!("open {}: {error}", fixture.name));
            assert!(decoder.seek_from_start);
            let full = decode_all_stereo_frames(&mut decoder);
            assert_eq!(full.len(), fixture.num_frames, "{}", fixture.name);

            let delay = fixture.codec_delay_frames;
            let mut content = Vec::with_capacity(44_100 * 8);
            for (left, right) in &full[..44_100] {
                content.extend_from_slice(&left.to_le_bytes());
                content.extend_from_slice(&right.to_le_bytes());
            }
            let (compared_frames, snr_db, correlation) =
                compare_f32_pcm_aligned(&reference, &content, delay);
            assert_eq!(compared_frames, 44_100 - delay, "{}", fixture.name);
            assert!(
                snr_db >= 20.0,
                "{} aligned SNR {snr_db:.2} dB < 20 dB",
                fixture.name
            );
            assert!(
                correlation >= 0.98,
                "{} aligned correlation {correlation:.6} < 0.98",
                fixture.name
            );

            let target = 22_050;
            assert_eq!(
                decoder.seek(target).expect("seek midpoint"),
                target,
                "{}",
                fixture.name
            );
            let tail = decode_all_stereo_frames(&mut decoder);
            assert_eq!(
                tail.len(),
                fixture.num_frames - target,
                "{} after seek",
                fixture.name
            );
            for (index, (actual, expected)) in tail.iter().zip(&full[target..]).enumerate() {
                assert!(
                    (actual.0 - expected.0).abs() < 1e-5 && (actual.1 - expected.1).abs() < 1e-5,
                    "{} from-start seek mismatch at {index}: {actual:?} vs {expected:?}",
                    fixture.name
                );
            }

            // 有损裸流声明尾部大于实际解码帧时，seek 落入声明尾部也必须正常返回静音。
            if fixture.num_frames > fixture.decoded_frames {
                let tail_target = fixture.decoded_frames + 10;
                assert!(tail_target < fixture.num_frames);
                assert_eq!(
                    decoder
                        .seek(tail_target)
                        .expect("seek into declared padding"),
                    tail_target,
                    "{}",
                    fixture.name
                );
                let silence = decode_all_stereo_frames(&mut decoder);
                assert_eq!(
                    silence.len(),
                    fixture.num_frames - tail_target,
                    "{} padding tail length",
                    fixture.name
                );
                assert!(
                    silence
                        .iter()
                        .all(|(left, right)| *left == 0.0 && *right == 0.0),
                    "{} padding tail should be silence",
                    fixture.name
                );
            }
        }
    }

    #[test]
    fn decoder_handles_new_lossless_fixtures() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("new format lossless fixture decoder")
        else {
            return;
        };
        for fixture in NEW_FORMAT_LOSSLESS_FIXTURES {
            let name = fixture.name;
            let path = fixture_path(name);
            let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
                .unwrap_or_else(|error| panic!("open {name}: {error}"));
            assert_eq!(decoder.sample_rate(), 44_100, "fixture {name}");
            assert_eq!(decoder.num_frames(), 44_100, "fixture {name}");

            let mut decoded_frames = 0usize;
            let mut peak = 0.0f32;
            loop {
                match decoder.decode() {
                    Ok(frames) => {
                        decoded_frames += frames.len();
                        for frame in &frames {
                            peak = peak.max(frame.left.abs().max(frame.right.abs()));
                        }
                    }
                    Err(FfmpegDecoderError::EndOfStream) => break,
                    Err(error) => {
                        panic!("decode {name} at frame {decoded_frames}: {error}");
                    }
                }
            }
            assert_eq!(
                decoded_frames, 44_100,
                "fixture {name} full decode frame count"
            );
            assert!(
                peak > 0.05,
                "fixture {name} decoded silent PCM (peak {peak})"
            );

            let target = 22_050;
            let actual = decoder
                .seek(target)
                .unwrap_or_else(|error| panic!("seek {name}: {error}"));
            assert_eq!(actual, target, "fixture {name} seek index");
            let after_seek = decoder
                .decode()
                .unwrap_or_else(|error| panic!("decode after seek {name}: {error}"));
            assert!(
                !after_seek.is_empty(),
                "fixture {name} returned no frames after seek"
            );
        }
    }
}
