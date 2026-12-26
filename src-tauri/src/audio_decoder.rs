//! 统一播放解码入口。
//!
//! 播放链路只依赖 `AudioDecoder`，不直接绑定具体解码实现；默认优先走 Symphonia，
//! Pro 构建（`pro-formats` feature）在 Symphonia 打不开时回退到 FFmpeg 子进程后端。

#[cfg(feature = "pro-formats")]
use std::io::ErrorKind;

use kira::sound::streaming::Decoder as KiraDecoder;
use kira::Frame;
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

    #[cfg(feature = "pro-formats")]
    fn fixture_path(name: &str) -> String {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/audio")
            .join(name)
            .to_string_lossy()
            .into_owned()
    }

    #[test]
    fn open_nonexistent_file_returns_symphonia_error() {
        let result = AudioDecoder::open("/nonexistent/path/to/file.flac");
        assert!(matches!(
            result,
            Err(AudioDecoderError::Symphonia(DsdDecoderError::Io(_)))
        ));
    }

    #[cfg(feature = "pro-formats")]
    #[test]
    fn fallback_opens_wma_through_ffmpeg() {
        if crate::ffmpeg_decoder::resolve_ffmpeg().is_none() {
            eprintln!("skipping FFmpeg fallback test: ffmpeg not available");
            return;
        }
        let path = fixture_path("wma.wma");
        let mut decoder = AudioDecoder::open(&path).expect("wma opens via ffmpeg fallback");
        assert!(matches!(decoder.backend, AudioDecoderBackend::Ffmpeg(_)));
        assert_eq!(decoder.sample_rate(), 22_050);
        assert!(decoder.num_frames() > 0);
        let frames = decoder.decode().expect("decode first chunk");
        assert!(!frames.is_empty());
    }
}
