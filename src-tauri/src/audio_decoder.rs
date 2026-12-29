//! 统一播放解码入口。
//!
//! 播放链路只依赖 `AudioDecoder`，不直接绑定具体解码实现；默认优先走 Symphonia，
//! Pro 构建（`pro-formats`）中 WMA/APE/TAK/MPC/WavPack/TTA 直接走 FFmpeg 子进程后端，
//! 其余格式在 Symphonia 打不开时回退到 FFmpeg。

#[cfg(any(feature = "pro-formats", test))]
use std::io::ErrorKind;

use kira::sound::streaming::Decoder as KiraDecoder;
use kira::Frame;
#[cfg(any(feature = "pro-formats", test))]
use symphonia::core::errors::Error as SymphoniaError;
use thiserror::Error;

use crate::dsd_decoder::{DsdDecoder, DsdDecoderError};

#[cfg(feature = "pro-formats")]
use crate::ffmpeg_decoder::{FfmpegDecoder, FfmpegDecoderError};

#[derive(Debug, Error)]
pub enum AudioDecoderError {
    #[error(transparent)]
    Symphonia(#[from] DsdDecoderError),
    #[cfg(feature = "pro-formats")]
    #[error(transparent)]
    Ffmpeg(#[from] FfmpegDecoderError),
    #[cfg(feature = "pro-formats")]
    #[error("Symphonia 解码失败（{symphonia}）；FFmpeg 兜底失败（{ffmpeg}）")]
    BothFailed { symphonia: String, ffmpeg: String },
    #[error("当前版本或设置未开启该音频格式支持")]
    FormatDisabled,
}

enum AudioDecoderBackend {
    Symphonia(DsdDecoder),
    #[cfg(feature = "pro-formats")]
    Ffmpeg(FfmpegDecoder),
}

#[cfg(feature = "pro-formats")]
fn is_ffmpeg_first_extension(path: &str) -> bool {
    std::path::Path::new(path)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(crate::constants::is_pro_library_extension_enabled)
}

pub struct AudioDecoder {
    backend: AudioDecoderBackend,
}

/// 判断解码错误是否只是正常的“读到文件末尾”。
/// Symphonia 的 `next_packet()` 在流结束时会返回 `UnexpectedEof`，调用方按正常结束处理即可，
/// 不应把它当成解码失败（曲尾局部 AutoMix 分析会一直读到文件末尾）。
#[cfg(any(feature = "pro-formats", test))]
pub fn is_end_of_stream_error(error: &AudioDecoderError) -> bool {
    match error {
        AudioDecoderError::Symphonia(DsdDecoderError::Symphonia(SymphoniaError::IoError(io))) => {
            io.kind() == ErrorKind::UnexpectedEof
        }
        AudioDecoderError::Symphonia(DsdDecoderError::Io(io)) => {
            io.kind() == ErrorKind::UnexpectedEof
        }
        _ => false,
    }
}

impl AudioDecoder {
    pub fn open(path: &str) -> Result<Self, AudioDecoderError> {
        // 所有受 Pro 运行时开关控制的格式在标准版或开关关闭时必须显式拒绝：
        // 不能依赖“Symphonia 恰好打不开”的偶然行为绕过白名单（例如 MKA 是
        // Matroska、AC-3/DTS 裸流也可能被其他内建能力识别）。标准版固定返回 FormatDisabled。
        let ext = std::path::Path::new(path)
            .extension()
            .and_then(|ext| ext.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();
        if crate::constants::is_pro_gated_audio_extension(&ext)
            && !crate::constants::is_pro_library_extension_enabled(&ext)
        {
            return Err(AudioDecoderError::FormatDisabled);
        }

        #[cfg(not(feature = "pro-formats"))]
        {
            Ok(Self {
                backend: AudioDecoderBackend::Symphonia(DsdDecoder::new(path)?),
            })
        }

        #[cfg(feature = "pro-formats")]
        {
            // Pro 专属格式必须直接走 FFmpeg：Symphonia 的 probe 会在前 1 MiB 内按
            // 字节标记搜索容器，APE 文件内含 Monkey's Audio 的 RIFF/WAVE 头，
            // 会被误判成 WAV/PCM（采样率/时长/ PCM 内容全错）。WMA/WavPack/TTA
            // 也统一走 FFmpeg，避免依赖“Symphonia 恰好打不开”的偶然行为。
            if is_ffmpeg_first_extension(path) {
                let decoder = FfmpegDecoder::open(path)?;
                return Ok(Self {
                    backend: AudioDecoderBackend::Ffmpeg(decoder),
                });
            }

            match DsdDecoder::new(path) {
                Ok(decoder) => Ok(Self {
                    backend: AudioDecoderBackend::Symphonia(decoder),
                }),
                Err(symphonia_error) => {
                    // 文件不存在/无权限时不必再拉起 ffprobe；其余错误交给 FFmpeg 兜底。
                    if matches!(
                        &symphonia_error,
                        DsdDecoderError::Io(error)
                            if matches!(
                                error.kind(),
                                ErrorKind::NotFound | ErrorKind::PermissionDenied
                            )
                    ) {
                        return Err(AudioDecoderError::Symphonia(symphonia_error));
                    }
                    match FfmpegDecoder::open(path) {
                        Ok(decoder) => Ok(Self {
                            backend: AudioDecoderBackend::Ffmpeg(decoder),
                        }),
                        Err(ffmpeg_error) => Err(AudioDecoderError::BothFailed {
                            symphonia: symphonia_error.to_string(),
                            ffmpeg: ffmpeg_error.to_string(),
                        }),
                    }
                }
            }
        }
    }

    pub fn sample_rate(&self) -> u32 {
        match &self.backend {
            AudioDecoderBackend::Symphonia(decoder) => decoder.sample_rate(),
            #[cfg(feature = "pro-formats")]
            AudioDecoderBackend::Ffmpeg(decoder) => decoder.sample_rate(),
        }
    }

    pub fn num_frames(&self) -> usize {
        match &self.backend {
            AudioDecoderBackend::Symphonia(decoder) => decoder.num_frames(),
            #[cfg(feature = "pro-formats")]
            AudioDecoderBackend::Ffmpeg(decoder) => decoder.num_frames(),
        }
    }
}

impl KiraDecoder for AudioDecoder {
    type Error = AudioDecoderError;

    fn sample_rate(&self) -> u32 {
        AudioDecoder::sample_rate(self)
    }

    fn num_frames(&self) -> usize {
        AudioDecoder::num_frames(self)
    }

    fn decode(&mut self) -> Result<Vec<Frame>, Self::Error> {
        match &mut self.backend {
            AudioDecoderBackend::Symphonia(decoder) => {
                decoder.decode().map_err(AudioDecoderError::from)
            }
            #[cfg(feature = "pro-formats")]
            AudioDecoderBackend::Ffmpeg(decoder) => {
                decoder.decode().map_err(AudioDecoderError::from)
            }
        }
    }

    fn seek(&mut self, index: usize) -> Result<usize, Self::Error> {
        match &mut self.backend {
            AudioDecoderBackend::Symphonia(decoder) => {
                decoder.seek(index).map_err(AudioDecoderError::from)
            }
            #[cfg(feature = "pro-formats")]
            AudioDecoderBackend::Ffmpeg(decoder) => {
                decoder.seek(index).map_err(AudioDecoderError::from)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture_path(name: &str) -> String {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/audio")
            .join(name)
            .to_string_lossy()
            .into_owned()
    }

    fn assert_opus_fixture_decodes_and_seeks(name: &str, expected_frames: usize) {
        let path = fixture_path(name);
        let mut decoder = AudioDecoder::open(&path).expect("opus opens");
        assert_eq!(decoder.sample_rate(), 48_000, "fixture {name}");
        assert_eq!(decoder.num_frames(), expected_frames, "fixture {name}");

        let mut decoded = 0usize;
        let mut peak_left = 0.0f32;
        let mut peak_right = 0.0f32;
        loop {
            let frames = decoder
                .decode()
                .unwrap_or_else(|error| panic!("decode {name} failed: {error}"));
            if frames.is_empty() {
                break;
            }
            for frame in &frames {
                peak_left = peak_left.max(frame.left.abs());
                peak_right = peak_right.max(frame.right.abs());
            }
            decoded += frames.len();
        }
        assert_eq!(decoded, expected_frames, "fixture {name} decoded frames");
        assert!(
            peak_left > 0.05 && peak_right > 0.05,
            "fixture {name} PCM looks silent: left={peak_left} right={peak_right}"
        );

        // kira 起播前会 seek(0)；拖动进度条到末尾也会传 num_frames。
        let mut seek_test = AudioDecoder::open(&path).expect("opus reopen");
        assert_eq!(seek_test.seek(0).expect("opus seek 0"), 0);
        let target = expected_frames / 2;
        let actual = seek_test.seek(target).expect("opus seek midpoint");
        assert!(actual <= target, "fixture {name} seek overshot: {actual}");
        assert!(
            target - actual <= 5_760,
            "fixture {name} seek landed too early: {actual} vs {target}"
        );
        let after_seek = seek_test
            .decode()
            .unwrap_or_else(|error| panic!("decode after seek {name}: {error}"));
        assert!(!after_seek.is_empty(), "fixture {name} empty after seek");
        seek_test
            .seek(expected_frames)
            .unwrap_or_else(|error| panic!("seek to end {name}: {error}"));
    }

    #[test]
    fn opus_fixture_decodes() {
        assert_opus_fixture_decodes_and_seeks("pcm.opus", 9_600);
    }

    #[test]
    fn opus_long_fixture_decodes_and_seeks() {
        assert_opus_fixture_decodes_and_seeks("tone1_5.opus", 72_000);
    }

    #[test]
    fn opus_stereo_fixture_decodes_and_seeks() {
        assert_opus_fixture_decodes_and_seeks("stereo.opus", 19_200);
    }

    #[test]
    fn opus_single_page_5ms_fixture_decodes_exact_frames() {
        // 单页 Ogg Opus：普通探测会把尾部 padding 折叠进 delay，且 delay == pre_skip(120)，
        // 旧公式误算成 1560 帧；实际可播放输出为 1440 帧（53ms 原始 1680 - pre_skip - padding）。
        assert_opus_fixture_decodes_and_seeks("single_page_5ms.opus", 1_440);
    }

    #[test]
    fn opus_multichannel_51_fixture_decodes_and_seeks() {
        // 5.1 Opus（channel mapping family 1，3+ 声道）在标准版也应能解码为立体声，
        // 不再停在 UnsupportedChannelConfiguration。
        assert_opus_fixture_decodes_and_seeks("multi_channel_51.opus", 9_600);
    }

    #[test]
    fn high_rate_m4a_reports_actual_sample_rate_through_audio_decoder() {
        for (name, expected_rate) in [
            ("hi_rate_aac_96.m4a", 96_000u32),
            ("hi_rate_alac_96.m4a", 96_000),
            ("hi_rate_alac_176.m4a", 176_400),
        ] {
            let decoder = AudioDecoder::open(&fixture_path(name))
                .unwrap_or_else(|error| panic!("open high-rate M4A {name} failed: {error}"));
            assert_eq!(decoder.sample_rate(), expected_rate, "fixture {name}");
        }
    }

    #[test]
    fn open_nonexistent_file_returns_symphonia_error() {
        let result = AudioDecoder::open("/nonexistent/path/to/file.flac");
        assert!(matches!(
            result,
            Err(AudioDecoderError::Symphonia(DsdDecoderError::Io(_)))
        ));
    }

    #[test]
    fn end_of_stream_error_is_recognized() {
        let eof =
            AudioDecoderError::Symphonia(DsdDecoderError::Symphonia(SymphoniaError::IoError(
                std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "end of stream"),
            )));
        assert!(is_end_of_stream_error(&eof));
        let other =
            AudioDecoderError::Symphonia(DsdDecoderError::Symphonia(SymphoniaError::IoError(
                std::io::Error::new(std::io::ErrorKind::InvalidData, "bad data"),
            )));
        assert!(!is_end_of_stream_error(&other));
    }

    #[cfg(feature = "pro-formats")]
    fn assert_fallback_opens_via_ffmpeg(name: &str) {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffmpeg",
                "audio_decoder ffmpeg fallback",
            );
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffprobe",
                "audio_decoder ffmpeg fallback",
            );
            return;
        }
        let path = fixture_path(name);
        let mut decoder =
            AudioDecoder::open(&path).unwrap_or_else(|e| panic!("{name} opens via ffmpeg: {e}"));
        assert!(matches!(decoder.backend, AudioDecoderBackend::Ffmpeg(_)));
        assert_eq!(decoder.sample_rate(), 22_050, "fixture {name}");
        assert!(decoder.num_frames() > 0, "fixture {name}");
        let frames = decoder
            .decode()
            .unwrap_or_else(|e| panic!("decode {name}: {e}"));
        assert!(!frames.is_empty(), "fixture {name}");
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn fallback_opens_wma_through_ffmpeg() {
        assert_fallback_opens_via_ffmpeg("wma.wma");
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn fallback_opens_wavpack_through_ffmpeg() {
        assert_fallback_opens_via_ffmpeg("pcm.wv");
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn fallback_opens_tta_through_ffmpeg() {
        assert_fallback_opens_via_ffmpeg("pcm.tta");
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_ape_fixtures_decode_and_seek_through_audio_decoder() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffmpeg",
                "audio_decoder ape full decode",
            );
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffprobe",
                "audio_decoder ape full decode",
            );
            return;
        }
        for name in [
            "ape_16_stereo_c1000.ape",
            "ape_16_stereo_c2000.ape",
            "ape_16_stereo_c3000.ape",
            "ape_16_stereo_c4000.ape",
            "ape_16_stereo_c5000.ape",
            "ape_16_mono_c2000.ape",
            "ape_24_stereo_c2000.ape",
            "ape_24_mono_c2000.ape",
            "ape_16_stereo_tagged.ape",
        ] {
            let path = fixture_path(name);
            let mut decoder =
                AudioDecoder::open(&path).unwrap_or_else(|error| panic!("open {name}: {error}"));
            assert!(
                matches!(decoder.backend, AudioDecoderBackend::Ffmpeg(_)),
                "{name} should use the FFmpeg backend directly"
            );
            assert_eq!(decoder.sample_rate(), 44_100, "{name}");
            assert_eq!(decoder.num_frames(), 44_100, "{name}");

            let mut decoded = 0usize;
            let mut peak = 0.0f32;
            loop {
                match decoder.decode() {
                    Ok(frames) => {
                        if frames.is_empty() {
                            break;
                        }
                        decoded += frames.len();
                        for frame in &frames {
                            peak = peak.max(frame.left.abs().max(frame.right.abs()));
                        }
                    }
                    Err(AudioDecoderError::Ffmpeg(
                        crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                    )) => break,
                    Err(error) => panic!("decode {name}: {error}"),
                }
            }
            assert_eq!(decoded, 44_100, "{name} decoded frames");
            assert!(peak > 0.01, "{name} PCM looks silent: peak={peak}");

            let mut seek_test =
                AudioDecoder::open(&path).unwrap_or_else(|error| panic!("reopen {name}: {error}"));
            assert_eq!(seek_test.seek(22_050).expect("seek midpoint"), 22_050);
            let mut after_seek = 0usize;
            loop {
                match seek_test.decode() {
                    Ok(frames) => {
                        if frames.is_empty() {
                            break;
                        }
                        after_seek += frames.len();
                    }
                    Err(AudioDecoderError::Ffmpeg(
                        crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                    )) => break,
                    Err(error) => panic!("decode after seek {name}: {error}"),
                }
            }
            assert_eq!(after_seek, 22_050, "{name} frames after seek");
        }
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_tak_fixtures_decode_and_seek_through_audio_decoder() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffmpeg",
                "audio_decoder tak full decode",
            );
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffprobe",
                "audio_decoder tak full decode",
            );
            return;
        }
        for name in [
            "tak_16_mono_p2.tak",
            "tak_16_stereo_p2.tak",
            "tak_16_stereo_tagged.tak",
            "tak_24_mono_p2.tak",
            "tak_24_stereo_p2.tak",
        ] {
            let path = fixture_path(name);
            let mut decoder =
                AudioDecoder::open(&path).unwrap_or_else(|error| panic!("open {name}: {error}"));
            assert!(
                matches!(decoder.backend, AudioDecoderBackend::Ffmpeg(_)),
                "{name} should use the FFmpeg backend directly"
            );
            assert_eq!(decoder.sample_rate(), 44_100, "{name}");
            assert_eq!(decoder.num_frames(), 44_100, "{name}");

            let mut decoded = 0usize;
            let mut peak = 0.0f32;
            loop {
                match decoder.decode() {
                    Ok(frames) => {
                        if frames.is_empty() {
                            break;
                        }
                        decoded += frames.len();
                        for frame in &frames {
                            peak = peak.max(frame.left.abs().max(frame.right.abs()));
                        }
                    }
                    Err(AudioDecoderError::Ffmpeg(
                        crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                    )) => break,
                    Err(error) => panic!("decode {name}: {error}"),
                }
            }
            assert_eq!(decoded, 44_100, "{name} decoded frames");
            assert!(peak > 0.01, "{name} PCM looks silent: peak={peak}");

            let mut seek_test =
                AudioDecoder::open(&path).unwrap_or_else(|error| panic!("reopen {name}: {error}"));
            assert_eq!(seek_test.seek(22_050).expect("seek midpoint"), 22_050);
            let mut after_seek = 0usize;
            loop {
                match seek_test.decode() {
                    Ok(frames) => {
                        if frames.is_empty() {
                            break;
                        }
                        after_seek += frames.len();
                    }
                    Err(AudioDecoderError::Ffmpeg(
                        crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                    )) => break,
                    Err(error) => panic!("decode after seek {name}: {error}"),
                }
            }
            assert_eq!(after_seek, 22_050, "{name} frames after seek");
        }
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn pro_mpc_fixtures_decode_and_seek_through_audio_decoder() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffmpeg",
                "audio_decoder mpc full decode",
            );
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffprobe",
                "audio_decoder mpc full decode",
            );
            return;
        }
        for name in [
            "mpc_sv7_stereo.mpc",
            "mpc_sv7_tagged.mpc",
            "mpc_sv8_stereo.mpc",
            "mpc_sv8_tagged.mpc",
        ] {
            let path = fixture_path(name);
            let mut decoder =
                AudioDecoder::open(&path).unwrap_or_else(|error| panic!("open {name}: {error}"));
            assert!(
                matches!(decoder.backend, AudioDecoderBackend::Ffmpeg(_)),
                "{name} should use the FFmpeg backend directly"
            );
            assert_eq!(decoder.sample_rate(), 44_100, "{name}");
            assert_eq!(decoder.num_frames(), 44_100, "{name}");

            let mut full = Vec::with_capacity(44_100);
            loop {
                match decoder.decode() {
                    Ok(frames) => {
                        if frames.is_empty() {
                            break;
                        }
                        full.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                    }
                    Err(AudioDecoderError::Ffmpeg(
                        crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                    )) => break,
                    Err(error) => panic!("decode {name}: {error}"),
                }
            }
            assert_eq!(full.len(), 44_100, "{name} decoded frames");
            let peak = full
                .iter()
                .map(|(left, right)| left.abs().max(right.abs()))
                .fold(0.0f32, f32::max);
            assert!(peak > 0.01, "{name} PCM looks silent: peak={peak}");

            let mut seek_test =
                AudioDecoder::open(&path).unwrap_or_else(|error| panic!("reopen {name}: {error}"));
            assert_eq!(seek_test.seek(22_050).expect("seek midpoint"), 22_050);
            let mut tail = Vec::with_capacity(22_050);
            loop {
                match seek_test.decode() {
                    Ok(frames) => {
                        if frames.is_empty() {
                            break;
                        }
                        tail.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                    }
                    Err(AudioDecoderError::Ffmpeg(
                        crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                    )) => break,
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

    #[cfg(feature = "pro-formats")]
    #[test]
    fn truncated_mpc_fails_through_audio_decoder_instead_of_padding() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffmpeg", "audio_decoder truncated mpc");
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffprobe",
                "audio_decoder truncated mpc",
            );
            return;
        }
        let path = fixture_path("negative_truncated.mpc");
        let mut decoder = AudioDecoder::open(&path).expect("truncated MPC header should open");
        let mut decoded = 0usize;
        let error = loop {
            match decoder.decode() {
                Ok(frames) => {
                    assert!(!frames.is_empty(), "truncated MPC returned empty success");
                    decoded += frames.len();
                    assert!(
                        decoded < 44_100,
                        "truncated MPC must fail before padding to declared length, decoded={decoded}"
                    );
                }
                Err(error) => break error,
            }
        };
        assert!(
            matches!(
                &error,
                AudioDecoderError::Ffmpeg(crate::ffmpeg_decoder::FfmpegDecoderError::DecodeFailed(
                    _
                ))
            ),
            "expected FFmpeg DecodeFailed, got {error:?}"
        );
        assert!(decoded < 44_100);
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn truncated_tak_fails_through_audio_decoder_instead_of_padding() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffmpeg", "audio_decoder truncated tak");
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffprobe",
                "audio_decoder truncated tak",
            );
            return;
        }
        let path = fixture_path("negative_truncated.tak");
        let mut decoder = AudioDecoder::open(&path).expect("truncated TAK header should open");
        let mut decoded = 0usize;
        let error = loop {
            match decoder.decode() {
                Ok(frames) => {
                    assert!(!frames.is_empty(), "truncated TAK returned empty success");
                    decoded += frames.len();
                    assert!(
                        decoded < 44_100,
                        "truncated TAK must fail before padding to declared length, decoded={decoded}"
                    );
                }
                Err(error) => break error,
            }
        };
        assert!(
            matches!(
                &error,
                AudioDecoderError::Ffmpeg(crate::ffmpeg_decoder::FfmpegDecoderError::DecodeFailed(
                    _
                ))
            ),
            "expected FFmpeg DecodeFailed, got {error:?}"
        );
        assert!(decoded < 44_100);
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn truncated_ape_fails_through_audio_decoder_instead_of_padding() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            crate::test_support::skip_or_fail_missing_tool("ffmpeg", "audio_decoder truncated ape");
            return;
        }
        if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
            crate::test_support::skip_or_fail_missing_tool(
                "ffprobe",
                "audio_decoder truncated ape",
            );
            return;
        }
        let path = fixture_path("negative_truncated.ape");
        let mut decoder = AudioDecoder::open(&path).expect("truncated APE header should open");
        let mut decoded = 0usize;
        let error = loop {
            match decoder.decode() {
                Ok(frames) => {
                    assert!(!frames.is_empty(), "truncated APE returned empty success");
                    decoded += frames.len();
                    assert!(
                        decoded < 20_000,
                        "truncated APE must fail before padding to declared length, decoded={decoded}"
                    );
                }
                Err(error) => break error,
            }
        };
        assert!(
            matches!(
                &error,
                AudioDecoderError::Ffmpeg(crate::ffmpeg_decoder::FfmpegDecoderError::DecodeFailed(
                    _
                ))
            ),
            "expected FFmpeg DecodeFailed, got {error:?}"
        );
        assert!(decoded < 44_100);
    }

    #[test]
    fn mka_decoder_requires_pro_runtime_switch() {
        let path = fixture_path("mka_stereo_flac.mka");
        {
            let _guard = crate::format_switches::test_support::lock_default();
            let result = AudioDecoder::open(&path);
            assert!(
                matches!(result, Err(AudioDecoderError::FormatDisabled)),
                "MKA must be rejected while the runtime switch is off, got {:?}",
                result.as_ref().err()
            );
        }

        #[cfg(feature = "pro-formats")]
        {
            let _guard = crate::format_switches::test_support::lock_with(|switches| {
                switches.mka = true;
            });
            if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
                crate::test_support::skip_or_fail_missing_tool(
                    "ffmpeg",
                    "audio_decoder mka full decode",
                );
                return;
            }
            if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
                crate::test_support::skip_or_fail_missing_tool(
                    "ffprobe",
                    "audio_decoder mka full decode",
                );
                return;
            }
            let mut decoder =
                AudioDecoder::open(&path).unwrap_or_else(|error| panic!("open MKA: {error}"));
            assert!(matches!(decoder.backend, AudioDecoderBackend::Ffmpeg(_)));
            assert_eq!(decoder.sample_rate(), 44_100);
            assert_eq!(decoder.num_frames(), 44_100);
            let mut decoded = Vec::with_capacity(44_100);
            loop {
                match decoder.decode() {
                    Ok(frames) => {
                        if frames.is_empty() {
                            break;
                        }
                        decoded.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                    }
                    Err(AudioDecoderError::Ffmpeg(
                        crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                    )) => break,
                    Err(error) => panic!("decode MKA: {error}"),
                }
            }
            assert_eq!(decoded.len(), 44_100);
            let peak = decoded
                .iter()
                .map(|(left, right)| left.abs().max(right.abs()))
                .fold(0.0f32, f32::max);
            assert!(peak > 0.05, "MKA decoded silent PCM: peak={peak}");

            let multitrack = fixture_path("mka_multitrack_default.mka");
            let mut multitrack_decoder = AudioDecoder::open(&multitrack)
                .unwrap_or_else(|error| panic!("open multitrack MKA: {error}"));
            assert_eq!(multitrack_decoder.num_frames(), 44_100);
            assert_eq!(
                multitrack_decoder.seek(22_050).expect("seek multitrack"),
                22_050
            );
            let after_seek = match multitrack_decoder.decode() {
                Ok(frames) => frames,
                Err(error) => panic!("decode multitrack after seek: {error}"),
            };
            assert!(!after_seek.is_empty());

            let truncated = fixture_path("negative_truncated.mka");
            let truncated_result = AudioDecoder::open(&truncated);
            assert!(
                matches!(
                    truncated_result,
                    Err(AudioDecoderError::Ffmpeg(
                        crate::ffmpeg_decoder::FfmpegDecoderError::ProbeFailed(_)
                    ))
                ),
                "truncated MKA should fail probe instead of padding, got {:?}",
                truncated_result.as_ref().err()
            );
        }
    }

    #[test]
    fn raw_stream_decoder_requires_pro_runtime_switch() {
        let fixtures = [
            "ac3_stereo_192k.ac3",
            "eac3_stereo_192k.eac3",
            "dts_stereo_768k.dts",
            "dtshd_wrapped_stereo.dtshd",
        ];
        {
            let _guard = crate::format_switches::test_support::lock_default();
            for name in fixtures {
                let path = fixture_path(name);
                let result = AudioDecoder::open(&path);
                assert!(
                    matches!(result, Err(AudioDecoderError::FormatDisabled)),
                    "{name} must be rejected while the runtime switch is off, got {:?}",
                    result.as_ref().err()
                );
            }
        }

        #[cfg(feature = "pro-formats")]
        {
            let _guard = crate::format_switches::test_support::lock_with(|switches| {
                switches.ac3 = true;
                switches.eac3 = true;
                switches.dts = true;
                switches.dtshd = true;
            });
            if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
                crate::test_support::skip_or_fail_missing_tool(
                    "ffmpeg",
                    "audio_decoder raw stream decode",
                );
                return;
            }
            if crate::ffmpeg_decoder::resolve_ffprobe_path().is_none() {
                crate::test_support::skip_or_fail_missing_tool(
                    "ffprobe",
                    "audio_decoder raw stream decode",
                );
                return;
            }
            for name in fixtures {
                let path = fixture_path(name);
                let mut decoder = AudioDecoder::open(&path)
                    .unwrap_or_else(|error| panic!("open {name}: {error}"));
                assert!(
                    matches!(decoder.backend, AudioDecoderBackend::Ffmpeg(_)),
                    "{name} should use FFmpeg backend"
                );
                assert_eq!(decoder.sample_rate(), 44_100, "{name}");
                let declared_frames = decoder.num_frames();
                let mut decoded = Vec::with_capacity(declared_frames);
                loop {
                    match decoder.decode() {
                        Ok(frames) => {
                            assert!(!frames.is_empty(), "{name} empty success chunk");
                            decoded.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                        }
                        Err(AudioDecoderError::Ffmpeg(
                            crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                        )) => break,
                        Err(error) => panic!("decode {name} at {}: {error}", decoded.len()),
                    }
                }
                assert_eq!(decoded.len(), declared_frames, "{name}");
                let peak = decoded
                    .iter()
                    .map(|(left, right)| left.abs().max(right.abs()))
                    .fold(0.0f32, f32::max);
                assert!(peak > 0.05, "{name} decoded silent PCM: peak={peak}");

                assert_eq!(
                    decoder.seek(22_050).expect("seek midpoint"),
                    22_050,
                    "{name}"
                );
                let mut tail = Vec::with_capacity(declared_frames - 22_050);
                loop {
                    match decoder.decode() {
                        Ok(frames) => {
                            assert!(!frames.is_empty(), "{name} empty success after seek");
                            tail.extend(frames.iter().map(|frame| (frame.left, frame.right)));
                        }
                        Err(AudioDecoderError::Ffmpeg(
                            crate::ffmpeg_decoder::FfmpegDecoderError::EndOfStream,
                        )) => break,
                        Err(error) => panic!("decode {name} after seek: {error}"),
                    }
                }
                assert_eq!(tail.len(), declared_frames - 22_050, "{name}");
                assert_eq!(tail, decoded[22_050..], "{name} exact seek tail");
            }
        }
    }
}
