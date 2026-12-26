//! 统一播放解码入口。
//!
//! 播放链路只依赖 `AudioDecoder`，不直接绑定具体解码实现；当前只有 Symphonia 后端，
//! 后续的外部解码后端在同一入口内按优先级接入。

use kira::sound::streaming::Decoder as KiraDecoder;
use kira::Frame;
use thiserror::Error;

use crate::dsd_decoder::{DsdDecoder, DsdDecoderError};

#[derive(Debug, Error)]
pub enum AudioDecoderError {
    #[error(transparent)]
    Symphonia(#[from] DsdDecoderError),
}

enum AudioDecoderBackend {
    Symphonia(DsdDecoder),
}

pub struct AudioDecoder {
    backend: AudioDecoderBackend,
}

impl AudioDecoder {
    pub fn open(path: &str) -> Result<Self, AudioDecoderError> {
        Ok(Self {
            backend: AudioDecoderBackend::Symphonia(DsdDecoder::new(path)?),
        })
    }

    pub fn sample_rate(&self) -> u32 {
        match &self.backend {
            AudioDecoderBackend::Symphonia(decoder) => decoder.sample_rate(),
        }
    }

    pub fn num_frames(&self) -> usize {
        match &self.backend {
            AudioDecoderBackend::Symphonia(decoder) => decoder.num_frames(),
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
        }
    }

    fn seek(&mut self, index: usize) -> Result<usize, Self::Error> {
        match &mut self.backend {
            AudioDecoderBackend::Symphonia(decoder) => {
                decoder.seek(index).map_err(AudioDecoderError::from)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_nonexistent_file_returns_symphonia_error() {
        let result = AudioDecoder::open("/nonexistent/path/to/file.flac");
        assert!(matches!(
            result,
            Err(AudioDecoderError::Symphonia(DsdDecoderError::Io(_)))
        ));
    }
}
