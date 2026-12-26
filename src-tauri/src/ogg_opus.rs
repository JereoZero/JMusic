//! Ogg Opus 的纯 Rust packet 解码适配。
//!
//! Symphonia fork 的 Ogg 解复用器已经能识别 `OpusHead` / `OpusTags` 并切出 Opus
//! packet，但 `symphonia-codec-opus` 没有实际解码器。这里使用 `opus-rs` 解码单个
//! Opus packet（48 kHz，单/双声道），容器解析与 seek 仍交给 Symphonia。

use kira::Frame;
use opus_rs::OpusDecoder;

/// Opus 单包最大时长 120ms，48kHz 下每声道最多 5760 个采样。
const MAX_SAMPLES_PER_CHANNEL: usize = 5_760;

pub struct OggOpusPacketDecoder {
    decoder: OpusDecoder,
    channels: usize,
    scratch: Vec<f32>,
}

impl OggOpusPacketDecoder {
    pub fn new(channels: usize) -> Result<Self, &'static str> {
        if !(1..=2).contains(&channels) {
            // Opus 多声道需要多流解码；当前播放输出只处理单/双声道，
            // 更高声道数留给 Pro 的 FFmpeg 兜底。
            return Err("only mono/stereo Opus is supported");
        }
        let decoder = OpusDecoder::new(48_000, channels)?;
        let scratch = vec![0.0f32; MAX_SAMPLES_PER_CHANNEL * channels];
        Ok(Self {
            decoder,
            channels,
            scratch,
        })
    }

    /// 解码一个 Opus packet，输出交错的 f32 PCM 对应的 kira Frame。
    pub fn decode(&mut self, packet: &[u8]) -> Result<Vec<Frame>, &'static str> {
        let samples = self
            .decoder
            .decode(packet, MAX_SAMPLES_PER_CHANNEL, &mut self.scratch)?;
        let total = samples
            .saturating_mul(self.channels)
            .min(self.scratch.len());
        let pcm = &self.scratch[..total];
        let frames = if self.channels == 1 {
            pcm.iter().map(|&sample| Frame::from_mono(sample)).collect()
        } else {
            pcm.chunks_exact(2)
                .map(|pair| Frame::new(pair[0], pair[1]))
                .collect()
        };
        Ok(frames)
    }

    /// opus-rs 0.1.42 没有公开 `OpusDecoder::reset`，seek 时直接重建一个干净的
    /// 48kHz 解码状态（`new` 只校验采样率/声道数，失败路径在构造时已排除）。
    pub fn reset(&mut self) -> Result<(), &'static str> {
        self.decoder = OpusDecoder::new(48_000, self.channels)?;
        Ok(())
    }
}
