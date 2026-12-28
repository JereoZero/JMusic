//! FFmpeg 子进程解码后端（仅 Pro 构建启用）。
//!
//! 不把 libavcodec 链进应用：打开文件时用 ffprobe 探测采样率与时长，
//! 播放时用 ffmpeg 把音频流式解码为 `f32le` 双声道 PCM，经管道喂给 kira。
//! 原文件不落盘转码，也不联网。

use std::collections::HashMap;
use std::io::{ErrorKind, Read};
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

#[derive(Debug, Deserialize)]
struct ProbeStream {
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

fn parse_ffprobe_metadata_json(bytes: &[u8]) -> Option<FfprobeMetadata> {
    let root: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let format = root.get("format");
    let mut tags = HashMap::new();
    // 标准容器通常把标签放在 format.tags；少数文件放在流 tags，先收集流再让
    // format 覆盖，保证同名标签以容器/文件级信息为准。
    if let Some(streams) = root.get("streams").and_then(serde_json::Value::as_array) {
        for stream in streams {
            collect_probe_tags(stream.get("tags"), &mut tags);
        }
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
    let duration = format
        .and_then(|value| value.get("duration"))
        .and_then(serde_json::Value::as_str)
        .and_then(|raw| parse_positive_f64(Some(raw)))
        .or_else(|| {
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

    parse_ffprobe_metadata_json(&output.stdout)
        .ok_or_else(|| FfmpegDecoderError::ProbeParse("FFprobe 未返回可用元数据".to_string()))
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
        .arg("-select_streams")
        .arg("a:0")
        .arg("-show_entries")
        .arg("stream=sample_rate,duration,duration_ts,time_base:format=duration")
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
    let stream = parsed
        .streams
        .first()
        .ok_or(FfmpegDecoderError::InvalidMediaInfo)?;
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
    })
}

pub struct FfmpegDecoder {
    path: PathBuf,
    ffmpeg_path: PathBuf,
    sample_rate: u32,
    num_frames: usize,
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
            .arg("-nostdin");
        if start_frame > 0 {
            let start_secs = start_frame as f64 / f64::from(self.sample_rate);
            command.arg("-ss").arg(format!("{start_secs:.6}"));
        }
        command
            .arg("-i")
            .arg(&self.path)
            .arg("-map")
            .arg("0:a:0")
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

    fn decode_chunk(&mut self) -> Result<Vec<Frame>, FfmpegDecoderError> {
        let mut buffer = [0u8; CHUNK_BYTES];
        let mut filled = 0usize;
        let mut read_error = None;

        {
            let Some(stdout) = self.stdout.as_mut() else {
                return self.pad_silence_to_declared_end();
            };
            while filled < CHUNK_BYTES {
                match stdout.read(&mut buffer[filled..]) {
                    Ok(0) => break,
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
        if complete_frames == 0 {
            self.stop_process();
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

    const NEW_FORMAT_LOSSLESS_FIXTURES: &[&str] = &[
        "ape_16_mono_c2000.ape",
        "ape_16_stereo_c1000.ape",
        "ape_16_stereo_c2000.ape",
        "ape_16_stereo_c3000.ape",
        "ape_16_stereo_c4000.ape",
        "ape_16_stereo_c5000.ape",
        "ape_16_stereo_tagged.ape",
        "ape_24_mono_c2000.ape",
        "ape_24_stereo_c2000.ape",
        "mka_cover.mka",
        "mka_multitrack_default.mka",
        "mka_stereo_flac.mka",
        "tak_16_mono_p2.tak",
        "tak_16_stereo_p2.tak",
        "tak_16_stereo_tagged.tak",
        "tak_24_mono_p2.tak",
        "tak_24_stereo_p2.tak",
    ];

    const NEW_FORMAT_MPC_FIXTURES: &[&str] = &[
        "mpc_sv7_stereo.mpc",
        "mpc_sv7_tagged.mpc",
        "mpc_sv8_stereo.mpc",
        "mpc_sv8_tagged.mpc",
    ];

    const NEW_FORMAT_NEGATIVE_FIXTURES: &[&str] = &[
        "negative_truncated.ape",
        "negative_truncated.mka",
        "negative_truncated.mpc",
        "negative_truncated.tak",
    ];

    #[test]
    fn new_format_fixture_files_are_present() {
        for name in NEW_FORMAT_LOSSLESS_FIXTURES
            .iter()
            .chain(NEW_FORMAT_MPC_FIXTURES)
            .chain(NEW_FORMAT_NEGATIVE_FIXTURES)
        {
            let path = fixture_path(name);
            let metadata = std::fs::metadata(&path)
                .unwrap_or_else(|error| panic!("missing fixture {name}: {error}"));
            assert!(metadata.len() > 0, "fixture {name} should not be empty");
        }
    }

    fn decode_fixture_with_ffmpeg(ffmpeg: &Path, name: &str) -> Vec<u8> {
        let path = fixture_path(name);
        let output = Command::new(ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-i"])
            .arg(&path)
            .args([
                "-map",
                "0:a:0",
                "-vn",
                "-sn",
                "-dn",
                "-f",
                "f32le",
                "-acodec",
                "pcm_f32le",
                "-ac",
                "2",
                "pipe:1",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output()
            .unwrap_or_else(|error| panic!("spawn ffmpeg for {name}: {error}"));
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(
            output.status.success(),
            "ffmpeg decode {name} failed: {stderr}"
        );
        assert!(
            output.stderr.is_empty(),
            "ffmpeg decode {name} wrote stderr: {stderr}"
        );
        output.stdout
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
        for name in NEW_FORMAT_LOSSLESS_FIXTURES {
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
    }

    #[test]
    fn decoder_handles_new_lossless_fixtures() {
        let Some((ffmpeg, _ffprobe)) = require_ffmpeg_tools("new format lossless fixture decoder")
        else {
            return;
        };
        for name in NEW_FORMAT_LOSSLESS_FIXTURES {
            let path = fixture_path(name);
            let mut decoder = FfmpegDecoder::open_with_ffmpeg(&path, &ffmpeg)
                .unwrap_or_else(|error| panic!("open {name}: {error}"));
            assert_eq!(decoder.sample_rate(), 44_100, "fixture {name}");
            assert_eq!(decoder.num_frames(), 44_100, "fixture {name}");
            let frames = decoder
                .decode()
                .unwrap_or_else(|error| panic!("decode {name}: {error}"));
            assert!(!frames.is_empty(), "fixture {name}");
            let peak = frames
                .iter()
                .map(|frame| frame.left.abs().max(frame.right.abs()))
                .fold(0.0f32, f32::max);
            assert!(
                peak > 0.05,
                "fixture {name} decoded silent PCM (peak {peak})"
            );
        }
    }
}
