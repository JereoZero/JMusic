//! FFmpeg 子进程解码后端（仅 Pro 构建启用）。
//!
//! 不把 libavcodec 链进应用：打开文件时用 ffprobe 探测采样率与时长，
//! 播放时用 ffmpeg 把音频流式解码为 `f32le` 双声道 PCM，经管道喂给 kira。
//! 原文件不落盘转码，也不联网。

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

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }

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

    fn decode_chunk(&mut self) -> Result<Vec<Frame>, FfmpegDecoderError> {
        let mut buffer = [0u8; CHUNK_BYTES];
        let mut filled = 0usize;
        let mut read_error = None;

        {
            let Some(stdout) = self.stdout.as_mut() else {
                return Err(FfmpegDecoderError::EndOfStream);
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
            return Err(FfmpegDecoderError::EndOfStream);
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

    fn require_ffmpeg() -> Option<PathBuf> {
        match resolve_ffmpeg() {
            Some(path) => Some(path),
            None => {
                eprintln!("skipping FFmpeg test: ffmpeg not available");
                None
            }
        }
    }

    #[test]
    fn probe_fixture_reports_sample_rate_and_duration() {
        let Some(ffmpeg) = require_ffmpeg() else {
            return;
        };
        let ffprobe = resolve_ffprobe(&ffmpeg).expect("ffprobe resolves");
        let info = probe_file(&ffprobe, Path::new(&fixture_path("wma.wma"))).expect("probe wma");
        assert_eq!(info.sample_rate, 22_050);
        assert!(
            (4000..=4800).contains(&info.num_frames),
            "unexpected frame count: {}",
            info.num_frames
        );
    }

    fn assert_fixture_decodes_and_seeks(name: &str, expected_rate: u32) {
        let Some(ffmpeg) = require_ffmpeg() else {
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
    fn decoder_handles_wavpack_fixture() {
        assert_fixture_decodes_and_seeks("pcm.wv", 22_050);
    }

    #[test]
    fn decoder_handles_tta_fixture() {
        assert_fixture_decodes_and_seeks("pcm.tta", 22_050);
    }
}
