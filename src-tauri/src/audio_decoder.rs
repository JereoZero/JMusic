//! 统一播放解码入口。
//!
//! 播放链路只依赖 `AudioDecoder`，不直接绑定具体解码实现；默认优先走 Symphonia，
//! Pro 构建（`pro-formats` feature）在 Symphonia 打不开时回退到 FFmpeg 子进程后端。

use std::io::ErrorKind;

use kira::sound::streaming::Decoder as KiraDecoder;
use kira::Frame;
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
}

enum AudioDecoderBackend {
    Symphonia(DsdDecoder),
    #[cfg(feature = "pro-formats")]
    Ffmpeg(FfmpegDecoder),
}

pub struct AudioDecoder {
    backend: AudioDecoderBackend,
}

/// 判断解码错误是否只是正常的“读到文件末尾”。
/// Symphonia 的 `next_packet()` 在流结束时会返回 `UnexpectedEof`，调用方按正常结束处理即可，
/// 不应把它当成解码失败（曲尾局部 AutoMix 分析会一直读到文件末尾）。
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
        #[cfg(not(feature = "pro-formats"))]
        {
            Ok(Self {
                backend: AudioDecoderBackend::Symphonia(DsdDecoder::new(path)?),
            })
        }

        #[cfg(feature = "pro-formats")]
        {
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
            eprintln!("skipping FFmpeg fallback test: ffmpeg not available");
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
}
