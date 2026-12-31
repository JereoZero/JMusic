//! Ogg Opus 的纯 Rust packet 解码适配。
//!
//! Symphonia fork 的 Ogg 解复用器已经能识别 `OpusHead` / `OpusTags` 并切出 Opus
//! packet，但 `symphonia-codec-opus` 没有实际解码器。这里使用 `opus-rs` 解码单个
//! Opus packet（48 kHz），容器解析与 seek 仍交给 Symphonia。
//!
//! 单/双声道走普通 `OpusDecoder`；3 声道及以上走 RFC 7845 channel mapping
//! family 1 的 `MultistreamDecoder`，再按 Vorbis 声道顺序下混为立体声，避免标准版
//! 把多声道 `.opus` 判为可播放却在起播时失败。

use kira::Frame;
use opus_rs::multistream::{ChannelMappingTable, MultistreamDecoder};
use opus_rs::OpusDecoder;

/// Opus 单包最大时长 120ms，48kHz 下每声道最多 5760 个采样。
const MAX_SAMPLES_PER_CHANNEL: usize = 5_760;
/// channel mapping 中的静音声道哨兵值。
const SILENT_CHANNEL: u8 = 255;

// 每首曲目仅实例化一次且两条分支互斥，枚举体积差来自 opus-rs 内嵌的普通解码器状态，
// Box 化会引入不必要的堆分配。
#[allow(clippy::large_enum_variant)]
enum OpusDecoderMode {
    Standard {
        decoder: OpusDecoder,
        channels: usize,
    },
    Multistream {
        decoder: MultistreamDecoder,
        table: ChannelMappingTable,
    },
}

pub struct OggOpusPacketDecoder {
    mode: OpusDecoderMode,
    scratch: Vec<f32>,
}

impl OggOpusPacketDecoder {
    pub fn new(channels: usize, extra_data: Option<&[u8]>) -> Result<Self, &'static str> {
        let mapping_family = extra_data
            .filter(|data| data.len() >= 19 && &data[..8] == b"OpusHead")
            .map(|data| data[18])
            .unwrap_or(0);

        let (mode, scratch_len) = match mapping_family {
            0 => {
                if !(1..=2).contains(&channels) {
                    return Err("multi-channel Opus requires channel mapping family 1");
                }
                let decoder = OpusDecoder::new(48_000, channels)?;
                (
                    OpusDecoderMode::Standard { decoder, channels },
                    MAX_SAMPLES_PER_CHANNEL * channels,
                )
            }
            1 => {
                if !(1..=8).contains(&channels) {
                    return Err("unsupported Opus channel count");
                }
                let tail = extra_data
                    .and_then(|data| data.get(19..))
                    .ok_or("missing Opus channel mapping table")?;
                let table = ChannelMappingTable::parse(1, channels as u8, tail)
                    .ok_or("invalid Opus channel mapping table")?;
                validate_mapping(&table)?;
                let decoder = MultistreamDecoder::new(48_000, table.clone())?;
                (
                    OpusDecoderMode::Multistream { decoder, table },
                    MAX_SAMPLES_PER_CHANNEL * channels,
                )
            }
            _ => return Err("unsupported Opus channel mapping family"),
        };

        Ok(Self {
            mode,
            scratch: vec![0.0f32; scratch_len],
        })
    }

    /// 解码一个 Opus packet，输出交错的 f32 PCM 对应的 kira Frame。
    pub fn decode(&mut self, packet: &[u8]) -> Result<Vec<Frame>, &'static str> {
        match &mut self.mode {
            OpusDecoderMode::Standard { decoder, channels } => {
                let channels = *channels;
                let samples = decoder.decode(packet, MAX_SAMPLES_PER_CHANNEL, &mut self.scratch)?;
                let total = samples.saturating_mul(channels).min(self.scratch.len());
                Ok(standard_frames(&self.scratch[..total], channels))
            }
            OpusDecoderMode::Multistream { decoder, table } => {
                let channels = table.channels as usize;
                let samples = decoder.decode(packet, MAX_SAMPLES_PER_CHANNEL, &mut self.scratch)?;
                let total = samples.saturating_mul(channels).min(self.scratch.len());
                Ok(downmix_to_stereo(&self.scratch[..total], channels))
            }
        }
    }

    /// opus-rs 0.1.42 没有公开 decoder reset，seek 时直接重建一个干净的 48kHz
    /// 解码状态（构造参数已在 `new` 中校验，重置失败路径按错误返回）。
    pub fn reset(&mut self) -> Result<(), &'static str> {
        match &mut self.mode {
            OpusDecoderMode::Standard { decoder, channels } => {
                *decoder = OpusDecoder::new(48_000, *channels)?;
            }
            OpusDecoderMode::Multistream { decoder, table } => {
                *decoder = MultistreamDecoder::new(48_000, table.clone())?;
            }
        }
        Ok(())
    }
}

fn validate_mapping(table: &ChannelMappingTable) -> Result<(), &'static str> {
    if table.stream_count == 0
        || table.stream_count > table.channels
        || table.coupled_count > table.stream_count
        || table.mapping.len() != table.channels as usize
    {
        return Err("invalid Opus channel mapping table");
    }
    let decoded_channels =
        table.coupled_count as usize * 2 + (table.stream_count - table.coupled_count) as usize;
    if table
        .mapping
        .iter()
        .any(|&src| src != SILENT_CHANNEL && src as usize >= decoded_channels)
    {
        return Err("Opus channel mapping references missing stream");
    }
    Ok(())
}

fn standard_frames(pcm: &[f32], channels: usize) -> Vec<Frame> {
    if channels == 1 {
        pcm.iter().map(|&sample| Frame::from_mono(sample)).collect()
    } else {
        pcm.as_chunks::<2>()
            .0
            .iter()
            .map(|pair| Frame::new(pair[0], pair[1]))
            .collect()
    }
}

/// 将 Opus mapping family 1 的多声道 PCM（Vorbis 声道顺序）下混为立体声。
///
/// 声道顺序（RFC 7845 / Vorbis）：
/// - 3: FL, FC, FR
/// - 4: FL, FR, RL, RR
/// - 5: FL, FC, FR, RL, RR
/// - 6: FL, FC, FR, RL, RR, LFE
/// - 7: FL, FC, FR, SL, SR, BC, LFE
/// - 8: FL, FC, FR, SL, SR, BL, BR, LFE
///
/// 下混系数取常见矩阵：C/SR/SL/BC 与左右相加乘 0.707，LFE 乘 0.5，最后夹到
/// `[-1, 1]` 防止多声道同相叠加削波。单/双声道不做额外处理。
fn downmix_to_stereo(pcm: &[f32], channels: usize) -> Vec<Frame> {
    if channels <= 2 {
        return standard_frames(pcm, channels);
    }
    const M: f32 = 0.707_106_77;
    const LFE: f32 = 0.5;
    pcm.chunks_exact(channels)
        .map(|frame| {
            let (left, right) = match channels {
                3 => (frame[0] + M * frame[1], frame[2] + M * frame[1]),
                4 => (frame[0] + M * frame[2], frame[1] + M * frame[3]),
                5 => (
                    frame[0] + M * frame[1] + M * frame[3],
                    frame[2] + M * frame[1] + M * frame[4],
                ),
                6 => (
                    frame[0] + M * frame[1] + M * frame[3] + LFE * frame[5],
                    frame[2] + M * frame[1] + M * frame[4] + LFE * frame[5],
                ),
                7 => (
                    frame[0] + M * frame[1] + M * frame[3] + M * frame[5] + LFE * frame[6],
                    frame[2] + M * frame[1] + M * frame[4] + M * frame[5] + LFE * frame[6],
                ),
                8 => (
                    frame[0] + M * frame[1] + M * frame[3] + M * frame[5] + LFE * frame[7],
                    frame[2] + M * frame[1] + M * frame[4] + M * frame[6] + LFE * frame[7],
                ),
                _ => (frame[0], frame[1]),
            };
            Frame::new(left.clamp(-1.0, 1.0), right.clamp(-1.0, 1.0))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multichannel_downmix_uses_vorbis_channel_order() {
        // 仅中置声道有信号：3/5/6 声道下混应平均进入左右声道。
        let pcm_5 = [0.0, 0.8, 0.0, 0.0, 0.0];
        let frames = downmix_to_stereo(&pcm_5, 5);
        assert_eq!(frames.len(), 1);
        let expected = 0.8 * 0.707_106_77;
        assert!((frames[0].left - expected).abs() < 1e-5);
        assert!((frames[0].right - expected).abs() < 1e-5);

        // 6 声道：FL/FR 直接进入左右，LFE 按 0.5 叠加。
        let pcm_6 = [0.1, 0.0, 0.2, 0.0, 0.0, 0.4];
        let frames = downmix_to_stereo(&pcm_6, 6);
        assert!((frames[0].left - 0.3).abs() < 1e-5);
        assert!((frames[0].right - 0.4).abs() < 1e-5);
    }

    #[test]
    fn mapping_validation_rejects_out_of_range_source_channel() {
        let table = ChannelMappingTable {
            channels: 6,
            stream_count: 2,
            coupled_count: 1,
            mapping: vec![0, 1, 2, 3, 4, 5],
        };
        // stream_count=2、coupled=1 → 只有 3 个解码声道，索引 3 越界。
        assert!(validate_mapping(&table).is_err());
    }
}
