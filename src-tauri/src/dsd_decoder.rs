use std::convert::TryInto;
use std::fs::File;

use kira::sound::streaming::Decoder as KiraDecoder;
use kira::Frame;
use symphonia::core::{
    audio::{AudioBuffer, AudioBufferRef, Signal},
    codecs::{
        CodecType, Decoder as SymphoniaDecoder, DecoderOptions, CODEC_TYPE_AAC, CODEC_TYPE_ALAC,
        CODEC_TYPE_MP3, CODEC_TYPE_NULL, CODEC_TYPE_OPUS, CODEC_TYPE_VORBIS,
    },
    conv::IntoSample,
    errors::Error as SymphoniaError,
    formats::{FormatOptions, FormatReader, SeekMode, SeekTo},
    io::{MediaSource, MediaSourceStream},
    probe::Hint,
    sample::Sample,
};
use thiserror::Error;

use crate::ogg_opus::OggOpusPacketDecoder;

#[derive(Debug, Error)]
pub enum DsdDecoderError {
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Symphonia error: {0}")]
    Symphonia(#[from] SymphoniaError),
    #[error("Opus error: {0}")]
    Opus(&'static str),
    #[error("No audio track found")]
    NoAudioTrack,
    #[error("Unknown sample rate")]
    UnknownSampleRate,
    #[error("Unknown frame count")]
    UnknownFrameCount,
    #[error("Unsupported DSD sample rate: {0} Hz")]
    UnsupportedDsdSampleRate(u32),
    #[error("Unsupported channel configuration")]
    UnsupportedChannelConfiguration,
    #[error("Frame index overflow")]
    FrameIndexOverflow,
}

/// AAC-LC 等对象的采样率索引表（ISO/IEC 14496-3 AudioSpecificConfig）。
const AAC_SAMPLE_RATES: [u32; 13] = [
    96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000,
    7_350,
];

struct BitReader<'a> {
    data: &'a [u8],
    bit_pos: usize,
}

impl<'a> BitReader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, bit_pos: 0 }
    }

    fn read_bits(&mut self, count: usize) -> Option<u32> {
        if count > 32 || self.bit_pos.checked_add(count)? > self.data.len() * 8 {
            return None;
        }
        let mut value = 0u32;
        for _ in 0..count {
            let byte = self.data[self.bit_pos / 8];
            let bit = (byte >> (7 - (self.bit_pos % 8))) & 1;
            value = (value << 1) | u32::from(bit);
            self.bit_pos += 1;
        }
        Some(value)
    }
}

fn read_aac_audio_object_type(reader: &mut BitReader<'_>) -> Option<u32> {
    let audio_object_type = reader.read_bits(5)?;
    if audio_object_type == 31 {
        Some(32 + reader.read_bits(6)?)
    } else {
        Some(audio_object_type)
    }
}

fn read_aac_sampling_frequency(reader: &mut BitReader<'_>) -> Option<u32> {
    let index = reader.read_bits(4)? as usize;
    if index == 0x0f {
        reader.read_bits(24)
    } else {
        AAC_SAMPLE_RATES.get(index).copied()
    }
}

/// 从 AAC AudioSpecificConfig 读取解码输出采样率。
///
/// HE-AAC / HE-AACv2（audioObjectType 5/29）的核心采样率通常只有输出率的一半，
/// 因此需要跳过 channelConfiguration 后读取 extensionSamplingFrequency；否则会把
/// 44.1/48k 的 HE-AAC 误降为 22.05/24k。
fn aac_audio_specific_config_sample_rate(data: &[u8]) -> Option<u32> {
    let mut reader = BitReader::new(data);
    let audio_object_type = read_aac_audio_object_type(&mut reader)?;
    // 只处理采用统一 AudioSpecificConfig 头布局的常见 AAC 对象类型；
    // USAC（42）等不同语法不猜测，避免误升级采样率。
    if !matches!(
        audio_object_type,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 17 | 19 | 20 | 23 | 29 | 39
    ) {
        return None;
    }
    let mut sample_rate = read_aac_sampling_frequency(&mut reader)?;
    reader.read_bits(4)?; // channelConfiguration
    if matches!(audio_object_type, 5 | 29) {
        let extension_rate = read_aac_sampling_frequency(&mut reader)?;
        if extension_rate > 0 {
            sample_rate = extension_rate;
        }
    }
    (sample_rate > 0).then_some(sample_rate)
}

/// 从 ALAC magic cookie（ALACSpecificConfig，24 或 48 字节）读取实际采样率。
/// 字段布局：frameLength(4) + compatibleVersion(1) + bitDepth(1) + pb(1) + mb(1)
/// + kb(1) + numChannels(1) + maxRun(2) + maxFrameBytes(4) + avgBitRate(4) + sampleRate(4)。
fn alac_magic_cookie_sample_rate(data: &[u8]) -> Option<u32> {
    let rate_bytes: [u8; 4] = data.get(20..24)?.try_into().ok()?;
    let sample_rate = u32::from_be_bytes(rate_bytes);
    (sample_rate > 0).then_some(sample_rate)
}

/// 读取编解码器私有配置中的真实采样率，用于修正 MP4 `stsd` 16.16 采样率字段
/// 在高采样率时写入降倍值（96k→48k、176.4k→44.1k）的问题。
fn codec_specific_sample_rate(codec: CodecType, extra_data: Option<&[u8]>) -> Option<u32> {
    let extra_data = extra_data?;
    if codec == CODEC_TYPE_AAC {
        aac_audio_specific_config_sample_rate(extra_data)
    } else if codec == CODEC_TYPE_ALAC {
        alac_magic_cookie_sample_rate(extra_data)
    } else {
        None
    }
}

/// 仅当 codec 私有配置声明的采样率高于容器声明时向上修正；容器声明本身不低于解析值，
/// 或 codec 类型/对象类型不在解析范围内时保留容器值，避免误降采样率。
fn resolve_sample_rate(container_rate: u32, codec: CodecType, extra_data: Option<&[u8]>) -> u32 {
    match codec_specific_sample_rate(codec, extra_data) {
        Some(codec_rate) if codec_rate > container_rate => codec_rate,
        _ => container_rate,
    }
}

/// DSD → PCM 抽取后的输出采样率。
///
/// **为什么必须显式设置**：fork 的 DsdDecoder 有 PassThrough（默认）与 PCM 两种模式。
/// PassThrough 原样输出 1-bit DSD 字节（`AudioBuffer<u8>`），只适合支持原生 DSD 的声卡；
/// 必须通过 `CodecParameters::extra_data` 的前 4 字节（小端 u32）请求 PCM 输出率，
/// 才会启用 CIC + FIR 抽取（见 symphonia-codec-dsd 的 README「PCM Conversion Mode」）。
///
/// **不设置的实际后果**：本模块会把每个**字节**当成一个 8-bit PCM 采样转成 f32 帧，
/// 而 `sample_rate()` 返回的是 DSD 比特率（DSD64 = 2.8224MHz）→ kira 按比特率消费
/// 这些字节帧，播放速度变成 **8 倍**，且没有抽取低通 → 输出是刺耳噪声。
///
/// **为什么选 88.2kHz**：fork 的 `choose_decimation_ratios` 显式实现了 32 / 64 / 128 / 256
/// 四档抽取比，对应 DSD64 / DSD128 / DSD256 / DSD512 → 88.2kHz 全部命中已实现分支
/// （README 的支持列表也覆盖这四档）。而 176.4kHz 在 DSD64 下需要 16 倍抽取，
/// 只落在通用回退分支里，不在文档列出的支持集内。
const DSD_PCM_OUTPUT_RATE: u32 = 88_200;

/// RFC 7845 建议 Opus seek 前至少预卷 80ms；取 240ms（48kHz 下 11520 帧）给低码率
/// SILK、多声道与短文件留出收敛余量，使目标帧与完整解码的输出基本一致。
const OPUS_SEEK_PREROLL_FRAMES: usize = 11_520;

/// 使用项目已有的 symphonia 0.6.0 (M0Rf30 fork dsd-support 分支) 实现 kira Decoder trait。
///
/// kira 自带的 SymphoniaDecoder 用 symphonia 0.5.4，不支持 DSD。
/// 本 DsdDecoder 用 0.6.0 fork，支持 DSD 解码，可接入 kira 流式播放。
/// DSD → PCM 输出帧索引与容器 seek 时间戳的换算参数。
///
/// format-dsd 的 `seek` 期望的 `SeekTo::TimeStamp` **不是** PCM 输出帧索引：
/// - DSF：单位为「每块全部声道的总字节数」（`ts / block_size` 得到块号）；
/// - DFF：单位为「全部声道的总比特数」（`ts / 8` 得到字节偏移）。
///
/// 直接把 88.2kHz 的 PCM 帧号传进去会被按 32/64 倍放大解释，seek 落到远早于
/// 目标的位置（DSF 甚至直接落回块 0），而返回的 `actual_ts` 也需要反向换算回 PCM 帧。
#[derive(Clone, Copy)]
struct DsdSeekScale {
    /// DSD 比特率 / 输出的 PCM 采样率（DSD64 = 32）
    decimation: u64,
    channels: u64,
    is_dsf: bool,
}

enum DecoderBackend {
    Symphonia(Box<dyn SymphoniaDecoder>),
    Opus(Box<OggOpusState>),
}

struct OggOpusState {
    decoder: OggOpusPacketDecoder,
    /// OpusHead 里的 pre-skip（48kHz 采样数），播放开始时丢弃。
    pre_skip: usize,
    skip_remaining: usize,
    frames_emitted: usize,
    total_frames: usize,
}

/// Symphonia 轨道在解码器层额外裁剪的区间（原始输出帧坐标）。
///
/// MP3 的 gapless 由 Symphonia 直接写入 packet.trim_start/trim_end；M4A/AAC 的
/// edit list 尚未被 isomp4 应用，需要在此丢弃首部 priming 并在尾帧后截断。
#[derive(Clone, Copy)]
struct SymphoniaRawTrim {
    /// 首帧可见位置的原始帧索引。
    start: usize,
    /// 尾帧后第一个不可见原始帧索引（独占）。
    end: usize,
    /// 下一段原始解码输出对应的原始帧索引。
    raw_pos: usize,
}

pub struct DsdDecoder {
    format_reader: Box<dyn FormatReader>,
    decoder: DecoderBackend,
    sample_rate: u32,
    num_frames: usize,
    track_id: u32,
    dsd_seek: Option<DsdSeekScale>,
    symphonia_trim: Option<SymphoniaRawTrim>,
    /// Symphonia 轨道的绝对输出帧上限（输出帧坐标，独占）。Vorbis 末页 granule 给出精确
    /// 可听帧数、AIFF 的 COMM numSampleFrames 给出权威帧数；Symphonia 自身的 n_frames
    /// 可能包含尾部 padding 或 SSND 头字节，这里按绝对坐标统一截断，并在到达上限后
    /// 直接返回空块，避免继续读取触发 EOF 报错。
    symphonia_end_cap: Option<usize>,
    /// 已输出到 symphonia_end_cap（本次 seek 之后是否到达由 seek 重置）。
    symphonia_completed: bool,
    /// 在 symphonia_end_cap 生效时已交出的输出帧数（从流起点计）；不依赖可能失真的
    /// packet.ts（Vorbis 单页 Ogg 的末页时间戳按总时长倒推会在开头饱和到 0）。
    symphonia_output_pos: usize,
    /// 有损格式 seek 前向回退的帧数：先解码这段 pre-roll 建立解码器历史，
    /// 再把目标位置之前的输出丢掉，保证 seek 后首个输出帧与完整解码一致。
    symphonia_seek_preroll: usize,
    /// seek 完成前的输出裁剪目标（输出帧坐标）；decode 会丢弃该坐标之前的帧。
    pending_seek_target: Option<usize>,
}

impl DsdDecoder {
    pub fn new(path: &str) -> Result<Self, DsdDecoderError> {
        let open_probe =
            |options: FormatOptions| -> Result<Box<dyn FormatReader>, DsdDecoderError> {
                // RF64/BW64 WAV 由共享虚拟源把头部规范化后交给 Symphonia 的 WAV 解码器；
                // 普通文件与真超 4GiB RF64 走原始文件（Pro 后者仍可回退 FFmpeg）。
                let source: Box<dyn MediaSource> =
                    match crate::wav_rf64::open_rf64_source(std::path::Path::new(path)) {
                        Some(rf64) => Box::new(rf64),
                        None => Box::new(File::open(path)?),
                    };
                let mss = MediaSourceStream::new(source, Default::default());
                let mut hint = Hint::new();
                if let Some(ext) = std::path::Path::new(path)
                    .extension()
                    .and_then(|e| e.to_str())
                {
                    hint.with_extension(ext);
                }
                let probed = symphonia::default::get_probe().format(
                    &hint,
                    mss,
                    &options,
                    &Default::default(),
                )?;
                Ok(probed.format)
            };
        let mut format_reader = open_probe(FormatOptions::default())?;
        let mp3_scan = format_reader
            .tracks()
            .iter()
            .any(|t| t.codec_params.codec == CODEC_TYPE_MP3)
            .then(|| crate::mp3_scan::scan_mp3_path(std::path::Path::new(path)))
            .flatten();
        // Ogg Vorbis 与 Opus 的精确时长在下方用独立的只读 gapless 探测获取，解码用的
        // format_reader 保持默认模式，避免改变 packet 时间戳与按页 seek 的既有行为。
        if mp3_scan.is_some_and(|scan| scan.has_vbr_header) {
            format_reader = open_probe(FormatOptions {
                enable_gapless: true,
                ..Default::default()
            })?;
        }

        let track = format_reader
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            .ok_or(DsdDecoderError::NoAudioTrack)?;

        let container_rate = track
            .codec_params
            .sample_rate
            .ok_or(DsdDecoderError::UnknownSampleRate)?;
        // MP4/M4A 的 AudioSampleEntry.samplerate 是 16.16 定点，超过 65535 Hz 时写入方
        // 会存降倍后的 44.1/48k（如 96k→48k、176.4k→44.1k）；Symphonia 的 isomp4
        // 只采用该字段，导致高采样率 AAC/ALAC 播放速度变成 1/2 或 1/4。用 codec 私有
        // 配置中的真实采样率向上修正；只在高于容器声明时覆盖，避免误导 HE-AAC 等
        // 核心采样率低于输出采样率的场景。
        let input_rate = resolve_sample_rate(
            container_rate,
            track.codec_params.codec,
            track.codec_params.extra_data.as_deref(),
        );
        let aiff_frames = crate::aiff_scan::scan_aiff_sample_frames(std::path::Path::new(path));
        // 裸 ADTS AAC：Symphonia 的 n_frames 是 4 点平均帧长估算，lofty 时长也按码率估算；
        // 只在内容确实是 ADTS 帧时启用（M4A/M4B 会返回 None），与 metadata.rs 共用同一扫描器。
        let adts_scan = (track.codec_params.codec == CODEC_TYPE_AAC)
            .then(|| crate::adts_scan::scan_adts_path(std::path::Path::new(path)))
            .flatten();
        let input_frames = if track.codec_params.codec == CODEC_TYPE_MP3 {
            // 没有 Xing/Info/VBRI 的 MP3 由 Symphonia 用开头 16 帧估算总帧数，VBR 文件会
            // 严重偏小；用真实 MPEG 帧扫描结果覆盖。带信息头的文件继续信任 Symphonia
            // （它能正确读取 LAME delay/padding 并在启用 gapless 后给出裁剪后的帧数）。
            match mp3_scan {
                Some(scan) if !scan.has_vbr_header => scan.total_samples,
                _ => track
                    .codec_params
                    .n_frames
                    .ok_or(DsdDecoderError::UnknownFrameCount)?,
            }
        } else if track.codec_params.codec == CODEC_TYPE_VORBIS {
            // Vorbis 的 Ogg 末页 granule 是精确可听帧数；Symphonia 普通探测会把编码器尾部
            // padding 一并计入 n_frames（2s 文件多 440 帧）。只读 gapless 重探取精确值，
            // 解码仍使用默认格式读取器，输出再由 symphonia_end_cap 按该值截断。
            probe_gapless_n_frames(path, track.id, CODEC_TYPE_VORBIS)
                .or(track.codec_params.n_frames)
                .ok_or(DsdDecoderError::UnknownFrameCount)?
        } else if let Some(frames) = aiff_frames {
            // AIFF/AIFC 以 COMM 块的 numSampleFrames 为准；Symphonia 把 SSND 块长度
            // （含 8 字节 offset/blockSize）当作纯音频长度，导致 n_frames 偏大并在真实
            // 末尾之后继续读取出错。输出同样由 symphonia_end_cap 按此处帧数截断收尾。
            frames
        } else if let Some(scan) = adts_scan {
            // ADTS 每帧固定输出 1024 × raw_data_block 个采样；按完整帧数计算的采样数
            // 与解码器输出一致（末尾不完整帧被忽略），并覆盖 Symphonia 的估算 n_frames。
            scan.total_samples
        } else {
            track
                .codec_params
                .n_frames
                .ok_or(DsdDecoderError::UnknownFrameCount)?
        };
        let track_id = track.id;
        let channel_count = track
            .codec_params
            .channels
            .map(|channels| channels.count() as u64)
            .unwrap_or(2);

        // 只有 DSD 轨道才改写 extra_data：其他格式的 extra_data 是解码器必需的私有
        // 初始化数据（如 AAC 的 AudioSpecificConfig），覆盖会破坏解码。
        let mut decoder_params = track.codec_params.clone();
        let is_dsd = track.codec_params.codec == symphonia::default::formats::CODEC_TYPE_DSD;
        let (sample_rate, num_frames, dsd_seek) = if is_dsd {
            // 抽取比必须 ≥ 2 且能整除，否则 fork 的 DecimationConfig 会直接报错。
            // 与其让它以错误终止，不如在这里给出明确原因。
            if input_rate < DSD_PCM_OUTPUT_RATE * 2
                || !input_rate.is_multiple_of(DSD_PCM_OUTPUT_RATE)
            {
                return Err(DsdDecoderError::UnsupportedDsdSampleRate(input_rate));
            }
            let total_decimation = (input_rate / DSD_PCM_OUTPUT_RATE) as u64;

            decoder_params.extra_data = Some(
                DSD_PCM_OUTPUT_RATE
                    .to_le_bytes()
                    .to_vec()
                    .into_boxed_slice(),
            );

            // n_frames 由 format-dsd 按 DSD 比特率给出（dff: bytes × 8 ÷ channels，
            // dsf: sample_count），抽取后帧数按抽取比缩小 —— 与 fork 内部对
            // output_params.n_frames 的处理保持一致。若不缩小，kira 算出的时长会短 8~256 倍。
            let is_dsf = std::path::Path::new(path)
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("dsf"));
            (
                DSD_PCM_OUTPUT_RATE,
                input_frames / total_decimation,
                Some(DsdSeekScale {
                    decimation: total_decimation,
                    channels: channel_count.max(1),
                    is_dsf,
                }),
            )
        } else {
            (input_rate, input_frames, None)
        };

        let is_opus = track.codec_params.codec == CODEC_TYPE_OPUS;
        let opus_extra_data = if is_opus {
            track.codec_params.extra_data.clone()
        } else {
            None
        };
        let mut output_frames = num_frames;
        let mut opus_pre_skip = 0usize;
        if is_opus {
            // Ogg 解复用与 seek 仍由 Symphonia 负责；Opus packet 解码交给纯 Rust
            // `opus-rs`（单/双声道普通解码，3+ 声道按 mapping family 1 多流解码并下混）。
            opus_pre_skip = opus_head_pre_skip(opus_extra_data.as_deref());
            // 普通探测下的 Ogg n_frames 是「解码器原始输出帧数」，包含 pre-skip 与尾部
            // encoder padding；单页 Ogg 没有单独的 padding 字段，尾部 padding 会折叠进
            // delay，delay == pre_skip 时会被误判为无 padding 而多算帧。Opus 轨道改用
            // Symphonia 的 gapless 探测：Ogg 解复用器按末页 granule 给出精确输出位置
            // （含 pre-skip、已扣除尾部 padding），扣掉 OpusHead pre-skip 即真实帧数。
            // 只重探 Opus，避免改变 Vorbis 等其它 Ogg 轨道既有行为。
            output_frames = match probe_gapless_n_frames(path, track_id, CODEC_TYPE_OPUS) {
                Some(frames_with_pre_skip) => {
                    frames_with_pre_skip.saturating_sub(opus_pre_skip as u64)
                }
                None => {
                    let end_padding = track.codec_params.padding.unwrap_or_else(|| {
                        track
                            .codec_params
                            .delay
                            .filter(|&delay| delay as usize != opus_pre_skip)
                            .unwrap_or(0)
                    }) as u64;
                    output_frames
                        .saturating_sub(opus_pre_skip as u64)
                        .saturating_sub(end_padding)
                }
            };
        }

        let mut symphonia_trim = None;
        // M4A/AAC 的 gapless 由 MP4 edit list 决定：Symphonia 的 isomp4 只读 edts/elst
        // 不应用，需要按 media_time 丢弃编码 priming，并按播放段长度截掉尾部填充。
        // 只对 AAC 生效；ALAC/DSD/Opus 及没有 edit list 的文件保持原行为。
        if !is_dsd && !is_opus && track.codec_params.codec == CODEC_TYPE_AAC {
            if let Some(edit) = crate::mp4_edit::parse_mp4_audio_edit(std::path::Path::new(path)) {
                let convert = |value: u64| -> u64 {
                    if edit.media_timescale == input_rate || edit.media_timescale == 0 {
                        value
                    } else {
                        let numerator = u128::from(value) * u128::from(input_rate);
                        let denominator = u128::from(edit.media_timescale);
                        u64::try_from((numerator + denominator / 2) / denominator)
                            .unwrap_or(u64::MAX)
                    }
                };
                let start = convert(edit.media_start).min(output_frames);
                let end = convert(edit.media_start)
                    .saturating_add(convert(edit.playable_duration))
                    .min(output_frames);
                if end > start {
                    let raw_trim = SymphoniaRawTrim {
                        start: start
                            .try_into()
                            .map_err(|_| DsdDecoderError::FrameIndexOverflow)?,
                        end: end
                            .try_into()
                            .map_err(|_| DsdDecoderError::FrameIndexOverflow)?,
                        raw_pos: 0,
                    };
                    output_frames = end - start;
                    symphonia_trim = Some(raw_trim);
                }
            }
        }

        let symphonia_seek_preroll = if is_dsd || is_opus {
            0
        } else {
            let quarter_second = (input_rate as usize) / 4;
            match track.codec_params.codec {
                // MP3 位池（main_data_begin）可跨越数帧，低码率/MPEG-2.5 帧更短，至少回退 12 帧。
                CODEC_TYPE_MP3 => quarter_second.max(12 * 576),
                // Vorbis 重置后首包没有 lapping 状态，至少回退一个最长块 + 过渡包。
                CODEC_TYPE_VORBIS => quarter_second.max(8192),
                // AAC 解码器依赖前一帧的 MDCT 重叠与量化器历史。
                CODEC_TYPE_AAC => quarter_second.max(4096),
                _ => 0,
            }
        };
        let num_frames: usize = output_frames
            .try_into()
            .map_err(|_| DsdDecoderError::FrameIndexOverflow)?;
        let symphonia_end_cap = if !is_dsd
            && !is_opus
            && (track.codec_params.codec == CODEC_TYPE_VORBIS
                || aiff_frames.is_some()
                || adts_scan.is_some())
        {
            Some(num_frames)
        } else {
            None
        };
        let decoder = if is_opus {
            DecoderBackend::Opus(Box::new(OggOpusState {
                decoder: OggOpusPacketDecoder::new(
                    channel_count as usize,
                    opus_extra_data.as_deref(),
                )
                .map_err(DsdDecoderError::Opus)?,
                pre_skip: opus_pre_skip,
                skip_remaining: opus_pre_skip,
                frames_emitted: 0,
                total_frames: num_frames,
            }))
        } else {
            let decoder = symphonia::default::get_codecs()
                .make(&decoder_params, &DecoderOptions::default())?;
            DecoderBackend::Symphonia(decoder)
        };

        Ok(Self {
            format_reader,
            decoder,
            sample_rate,
            num_frames,
            track_id,
            dsd_seek,
            symphonia_trim,
            symphonia_end_cap,
            symphonia_completed: false,
            symphonia_output_pos: 0,
            symphonia_seek_preroll,
            pending_seek_target: None,
        })
    }
}

fn opus_head_pre_skip(extra_data: Option<&[u8]>) -> usize {
    extra_data
        .filter(|data| data.len() >= 12 && &data[..8] == b"OpusHead")
        .map(|data| u16::from_le_bytes([data[10], data[11]]) as usize)
        .unwrap_or(0)
}

/// 用 Symphonia 的 gapless 模式重新探测 Ogg 轨道，返回末页 granule 对应的总输出位置
/// （Opus：含 pre-skip、已扣除尾部 padding；Vorbis：末页 granule 即精确可听帧数）。
///
/// 失败时返回 `None`，调用方回退到普通探测结果。
fn probe_gapless_n_frames(path: &str, track_id: u32, codec: CodecType) -> Option<u64> {
    let file = File::open(path).ok()?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = std::path::Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
    {
        hint.with_extension(ext);
    }
    let options = FormatOptions {
        enable_gapless: true,
        ..Default::default()
    };
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &options, &Default::default())
        .ok()?;
    probed
        .format
        .tracks()
        .iter()
        .find(|t| t.id == track_id && t.codec_params.codec == codec)
        .and_then(|t| t.codec_params.n_frames)
}

impl KiraDecoder for DsdDecoder {
    type Error = DsdDecoderError;

    fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    fn num_frames(&self) -> usize {
        self.num_frames
    }

    fn decode(&mut self) -> Result<Vec<Frame>, Self::Error> {
        match &mut self.decoder {
            DecoderBackend::Symphonia(decoder) => loop {
                if self.symphonia_completed {
                    return Ok(Vec::new());
                }
                if let Some(trim) = &self.symphonia_trim {
                    if trim.raw_pos >= trim.end {
                        return Ok(Vec::new());
                    }
                }
                let packet = loop {
                    let packet = self.format_reader.next_packet()?;
                    if self.track_id == packet.track_id() {
                        break packet;
                    }
                };
                let buffer = decoder.decode(&packet)?;
                let raw_frames = frames_from_buffer_ref(&buffer)
                    .ok_or(DsdDecoderError::UnsupportedChannelConfiguration)?;
                let (chunk_start_coord, mut frames) = if let Some(trim) = &mut self.symphonia_trim {
                    let start_pos = trim.raw_pos;
                    let end_pos = start_pos.saturating_add(raw_frames.len());
                    trim.raw_pos = end_pos;
                    if raw_frames.is_empty() {
                        continue;
                    }
                    let visible_start = start_pos.max(trim.start);
                    let visible_end = end_pos.min(trim.end);
                    if visible_start >= visible_end {
                        continue;
                    }
                    let out_start = visible_start - trim.start;
                    let from = visible_start - start_pos;
                    let to = visible_end - start_pos;
                    (out_start, raw_frames[from..to].to_vec())
                } else {
                    (usize::try_from(packet.ts).unwrap_or(usize::MAX), raw_frames)
                };
                if let Some(target) = self.pending_seek_target {
                    let chunk_end = chunk_start_coord.saturating_add(frames.len());
                    if chunk_end <= target {
                        continue;
                    }
                    let drop = target.saturating_sub(chunk_start_coord);
                    if drop >= frames.len() {
                        continue;
                    }
                    if drop > 0 {
                        frames.drain(..drop);
                    }
                    self.pending_seek_target = None;
                    if self.symphonia_end_cap.is_some() {
                        self.symphonia_output_pos = target;
                    }
                }
                if let Some(cap) = self.symphonia_end_cap {
                    let remaining = cap.saturating_sub(self.symphonia_output_pos);
                    if remaining == 0 {
                        self.symphonia_completed = true;
                        return Ok(Vec::new());
                    }
                    if frames.len() >= remaining {
                        frames.truncate(remaining);
                        self.symphonia_output_pos = cap;
                        self.symphonia_completed = true;
                    } else {
                        self.symphonia_output_pos += frames.len();
                    }
                }
                return Ok(frames);
            },
            DecoderBackend::Opus(state) => loop {
                // 已经输出完真实播放帧数（pre-skip / 尾部 padding 已扣）后不再读下一个
                // packet，否则 Symphonia 会抛 EOF；直接返回空块让调用方按 num_frames 收尾。
                if state.frames_emitted >= state.total_frames {
                    return Ok(Vec::new());
                }
                let packet = loop {
                    let packet = self.format_reader.next_packet()?;
                    if self.track_id == packet.track_id() {
                        break packet;
                    }
                };
                let mut frames = state
                    .decoder
                    .decode(&packet.data)
                    .map_err(DsdDecoderError::Opus)?;
                if state.skip_remaining > 0 {
                    let drop = state.skip_remaining.min(frames.len());
                    frames.drain(..drop);
                    state.skip_remaining -= drop;
                }
                let remaining = state.total_frames.saturating_sub(state.frames_emitted);
                frames.truncate(remaining);
                if frames.is_empty() {
                    if state.frames_emitted >= state.total_frames {
                        return Ok(Vec::new());
                    }
                    continue;
                }
                let chunk_start_coord = state.frames_emitted;
                state.frames_emitted += frames.len();
                if let Some(target) = self.pending_seek_target {
                    let chunk_end = chunk_start_coord.saturating_add(frames.len());
                    if chunk_end <= target {
                        continue;
                    }
                    let drop = target.saturating_sub(chunk_start_coord);
                    if drop >= frames.len() {
                        continue;
                    }
                    if drop > 0 {
                        frames.drain(..drop);
                    }
                    self.pending_seek_target = None;
                }
                return Ok(frames);
            },
        }
    }

    fn seek(&mut self, index: usize) -> Result<usize, Self::Error> {
        self.symphonia_completed = false;
        self.symphonia_output_pos = 0;
        match &mut self.decoder {
            DecoderBackend::Symphonia(decoder) => {
                // 有损格式（MP3/Vorbis/AAC）先从目标前一段 pre-roll 的位置开始解码，丢弃
                // 目标之前的输出后再交出目标帧：MP3 位池、Vorbis lapping、AAC 重叠都需要
                // 前一帧状态，直接 seek 到目标帧会让目标开头几十毫秒失真。
                if self.dsd_seek.is_none() && self.symphonia_seek_preroll > 0 {
                    let target = index.min(self.num_frames.saturating_sub(1));
                    let preroll = self.symphonia_seek_preroll;
                    let ts = if let Some(trim) = self.symphonia_trim {
                        trim.start.saturating_add(target).saturating_sub(preroll)
                    } else {
                        target.saturating_sub(preroll)
                    } as u64;
                    let seeked_to = self.format_reader.seek(
                        SeekMode::Accurate,
                        SeekTo::TimeStamp {
                            ts,
                            track_id: self.track_id,
                        },
                    )?;
                    decoder.reset();
                    if let Some(trim) = &mut self.symphonia_trim {
                        trim.raw_pos = seeked_to
                            .actual_ts
                            .try_into()
                            .map_err(|_| DsdDecoderError::FrameIndexOverflow)?;
                    }
                    self.pending_seek_target = Some(target);
                    return Ok(target);
                }
                self.pending_seek_target = None;
                // 位置参数是 88.2kHz 的 PCM 输出帧索引；DSD 容器需要换算成各自的时间戳单位
                let (ts, scale) = match self.dsd_seek {
                    Some(scale) => {
                        // 夹到最后一帧：DSF 的 seek 在 required_block >= total_blocks 时直接报
                        // OutOfRange，而「拖到进度条末端」（index == num_frames）是常见操作
                        let frames = index.min(self.num_frames.saturating_sub(1)) as u64;
                        let total_bits = frames
                            .saturating_mul(scale.decimation)
                            .saturating_mul(scale.channels);
                        // DSF：跨声道总字节数；DFF：跨声道总比特数
                        let ts = if scale.is_dsf {
                            total_bits / 8
                        } else {
                            total_bits
                        };
                        (ts, Some(scale))
                    }
                    None => {
                        let clamped = index.min(self.num_frames.saturating_sub(1));
                        let ts = self
                            .symphonia_trim
                            .map(|trim| trim.start.saturating_add(clamped))
                            .unwrap_or(index) as u64;
                        (ts, None)
                    }
                };

                let seeked_to = self.format_reader.seek(
                    SeekMode::Accurate,
                    SeekTo::TimeStamp {
                        ts,
                        track_id: self.track_id,
                    },
                )?;
                // 清空 decoder 内部缓冲，避免 seek 后残留的旧 packet 导致原音重叠
                decoder.reset();

                let actual_ts = seeked_to.actual_ts;
                let actual_frame = match scale {
                    Some(scale) => {
                        let unit = scale.decimation.saturating_mul(scale.channels).max(1);
                        if scale.is_dsf {
                            actual_ts.saturating_mul(8) / unit
                        } else {
                            actual_ts / unit
                        }
                    }
                    None => {
                        if let Some(trim) = &mut self.symphonia_trim {
                            let actual_raw: usize = actual_ts
                                .try_into()
                                .map_err(|_| DsdDecoderError::FrameIndexOverflow)?;
                            trim.raw_pos = actual_raw;
                            actual_raw.saturating_sub(trim.start).min(self.num_frames) as u64
                        } else {
                            actual_ts
                        }
                    }
                };
                if self.symphonia_end_cap.is_some() {
                    self.symphonia_output_pos = usize::try_from(actual_frame)
                        .unwrap_or(usize::MAX)
                        .min(self.num_frames);
                    self.symphonia_completed = self.symphonia_output_pos >= self.num_frames;
                }
                actual_frame
                    .try_into()
                    .map_err(|_| DsdDecoderError::FrameIndexOverflow)
            }
            DecoderBackend::Opus(state) => {
                let target = index.min(state.total_frames.saturating_sub(1));
                // RFC 7845 建议 seek 前至少多解码 80ms（48kHz 下 3840 帧）供 Opus 解码器建立
                // 历史；这里回退 240ms 解码并在输出层丢弃到目标位置，覆盖低码率与多声道收敛。
                let seek_out = target.saturating_sub(OPUS_SEEK_PREROLL_FRAMES);
                let ts = seek_out.saturating_add(state.pre_skip) as u64;
                let seeked_to = self.format_reader.seek(
                    SeekMode::Accurate,
                    SeekTo::TimeStamp {
                        ts,
                        track_id: self.track_id,
                    },
                )?;
                state.decoder.reset().map_err(DsdDecoderError::Opus)?;
                let actual_ts: usize = seeked_to
                    .actual_ts
                    .try_into()
                    .map_err(|_| DsdDecoderError::FrameIndexOverflow)?;
                let actual_out = actual_ts
                    .saturating_sub(state.pre_skip)
                    .min(state.total_frames);
                state.skip_remaining = state.pre_skip.saturating_sub(actual_ts);
                state.frames_emitted = actual_out;
                self.pending_seek_target = Some(target);
                Ok(target)
            }
        }
    }
}

/// 将 symphonia 0.6.0 的 AudioBufferRef 转换为 kira Frame 向量。
///
/// 不能复用 kira 自带的 load_frames_from_buffer_ref，因为 kira 用 symphonia 0.5.4，
/// 类型不兼容（0.6.0 的 AudioBufferRef 变体是 Cow，0.5.4 是 &）。
fn frames_from_buffer_ref(buffer: &AudioBufferRef) -> Option<Vec<Frame>> {
    match buffer {
        AudioBufferRef::U8(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::U16(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::U24(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::U32(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::S8(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::S16(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::S24(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::S32(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::F32(buf) => frames_from_buffer(&**buf),
        AudioBufferRef::F64(buf) => frames_from_buffer(&**buf),
    }
}

fn frames_from_buffer<S: Sample + IntoSample<f32>>(buffer: &AudioBuffer<S>) -> Option<Vec<Frame>> {
    match buffer.spec().channels.count() {
        // 声道数为 0 才是真正的无效数据。
        0 => None,
        1 => Some(
            buffer
                .chan(0)
                .iter()
                .map(|s| Frame::from_mono((*s).into_sample()))
                .collect(),
        ),
        // 2 声道直接作为 L/R。
        // 3+ 声道（如 5.1 FLAC）有意简化为「取前两个声道作为 L/R」的下混，不做
        // center/LFE 加权：本播放器只输出立体声，加权收益有限且会改变已正确混音
        // 内容的听感。symphonia 的 `chan(i)` 仅在 `i >= 声道数` 时 assert，此分支
        // 已保证 `count() >= 2`，故 `chan(0)`/`chan(1)` 不会 panic。
        _ => Some(
            buffer
                .chan(0)
                .iter()
                .zip(buffer.chan(1).iter())
                .map(|(l, r)| Frame::new((*l).into_sample(), (*r).into_sample()))
                .collect(),
        ),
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

    /// 真实小样本回归：能打开、采样率/帧数合理、有非静音 PCM、能 seek 后继续解码。
    fn assert_fixture_decodes_and_seeks(name: &str, expected_rate: u32) {
        let path = fixture_path(name);
        let mut decoder =
            DsdDecoder::new(&path).unwrap_or_else(|e| panic!("open fixture {name} failed: {e}"));
        assert_eq!(decoder.sample_rate(), expected_rate, "fixture {name}");
        assert!(
            decoder.num_frames() > 0,
            "fixture {name} has no frame count"
        );

        let mut decoded_frames = 0usize;
        let mut peak = 0.0f32;
        for _ in 0..32 {
            let frames = decoder
                .decode()
                .unwrap_or_else(|e| panic!("decode fixture {name} failed: {e}"));
            if frames.is_empty() {
                continue;
            }
            for frame in &frames {
                peak = peak.max(frame.left.abs()).max(frame.right.abs());
            }
            decoded_frames += frames.len();
            if decoded_frames >= 1024 {
                break;
            }
        }
        assert!(
            decoded_frames >= 1024,
            "fixture {name} decoded too few frames: {decoded_frames}"
        );
        assert!(
            peak > 0.001,
            "fixture {name} decoded silent PCM (peak {peak})"
        );

        let target = decoder.num_frames() / 2;
        let actual = decoder
            .seek(target)
            .unwrap_or_else(|e| panic!("seek fixture {name} failed: {e}"));
        assert!(
            actual <= target,
            "fixture {name} seek returned {actual} > {target}"
        );

        let mut frames_after_seek = 0usize;
        for _ in 0..32 {
            let frames = decoder
                .decode()
                .unwrap_or_else(|e| panic!("decode after seek fixture {name} failed: {e}"));
            frames_after_seek += frames.len();
            if frames_after_seek > 0 {
                break;
            }
        }
        assert!(
            frames_after_seek > 0,
            "fixture {name} produced no frames after seek"
        );
    }

    fn decode_until_expected(decoder: &mut DsdDecoder) -> Vec<Frame> {
        let mut decoded = Vec::new();
        let mut empty_streak = 0usize;
        while decoded.len() < decoder.num_frames() {
            match decoder.decode() {
                Ok(frames) => {
                    if frames.is_empty() {
                        empty_streak += 1;
                        if empty_streak > 64 {
                            break;
                        }
                    } else {
                        empty_streak = 0;
                        decoded.extend(frames);
                    }
                }
                Err(_) => break,
            }
        }
        decoded
    }

    fn assert_seek_matches_full_decode(path: &str, fractions: &[f64], tolerance: f64) {
        let mut full_decoder = DsdDecoder::new(path).expect("open full-decode fixture");
        let declared = full_decoder.num_frames();
        let full = decode_until_expected(&mut full_decoder);
        assert_eq!(
            full.len(),
            declared,
            "full decode length of {path} must match num_frames"
        );

        for &fraction in fractions {
            let target = if fraction >= 1.0 {
                declared.saturating_sub(1)
            } else {
                (declared as f64 * fraction) as usize
            };
            let mut decoder = DsdDecoder::new(path).expect("open seek fixture");
            let actual = decoder.seek(target).expect("seek fixture");
            assert_eq!(
                actual, target,
                "pre-rolled seek should land exactly on requested frame for {path}"
            );

            let compare = (declared - actual).min(4096);
            let mut seek_pcm = Vec::with_capacity(compare);
            while seek_pcm.len() < compare {
                let frames = decoder.decode().expect("decode after seek");
                if frames.is_empty() {
                    break;
                }
                seek_pcm.extend(frames);
            }
            assert!(
                seek_pcm.len() >= compare,
                "seek output too short for {path} at {actual}: {} < {compare}",
                seek_pcm.len()
            );

            let mut sumsq = 0.0f64;
            let mut peak = 0.0f64;
            for (index, frame) in seek_pcm.iter().take(compare).enumerate() {
                let diff = f64::from(frame.left - full[actual + index].left);
                sumsq += diff * diff;
                peak = peak.max(diff.abs());
            }
            let rms = (sumsq / compare.max(1) as f64).sqrt();
            assert!(
                rms <= tolerance,
                "{path} seek to {actual} (fraction {fraction}) RMS {rms} > {tolerance} (peak {peak})"
            );
        }
    }

    #[test]
    fn mp3_seek_matches_full_decode_after_bit_reservoir_preroll() {
        for fixture in ["mp3_gapless_vbr.mp3", "mp3_vbr_noxing.mp3"] {
            assert_seek_matches_full_decode(
                &fixture_path(fixture),
                &[0.0, 0.125, 0.5, 0.95, 1.0],
                1e-4,
            );
        }
    }

    #[test]
    fn vorbis_seek_matches_full_decode_after_lapping_preroll() {
        for fixture in ["vorbis_2s.ogg", "vorbis.oga"] {
            assert_seek_matches_full_decode(
                &fixture_path(fixture),
                &[0.0, 0.125, 0.5, 0.95, 1.0],
                1e-4,
            );
        }
    }

    #[test]
    fn adts_duration_matches_complete_frames_and_ends_cleanly() {
        for (fixture, expected_frames) in [
            ("adts_2s.aac", 88usize * 1024),
            ("trunc_adts.aac", 3 * 1024),
        ] {
            let path = fixture_path(fixture);
            let mut decoder = DsdDecoder::new(&path).expect("open ADTS fixture");
            assert_eq!(decoder.sample_rate(), 44_100, "{fixture} sample rate");
            assert_eq!(
                decoder.num_frames(),
                expected_frames,
                "{fixture} declared frames"
            );

            let mut decoded = 0usize;
            while decoded < expected_frames {
                let chunk = decoder.decode().expect("decode ADTS fixture");
                assert!(
                    !chunk.is_empty(),
                    "{fixture} ended before all complete frames: {decoded} < {expected_frames}"
                );
                decoded += chunk.len();
            }
            assert_eq!(decoded, expected_frames, "{fixture} decoded frames");
            assert!(
                decoder.decode().expect("decode past ADTS end").is_empty(),
                "{fixture} should end cleanly without reading EOF"
            );
        }
    }

    #[test]
    fn aac_seek_matches_full_decode_after_mdct_preroll() {
        for fixture in [
            "m4a_aac_gapless.m4a",
            "hi_rate_aac_96.m4a",
            "aac.m4a",
            "adts_2s.aac",
        ] {
            assert_seek_matches_full_decode(
                &fixture_path(fixture),
                &[0.0, 0.125, 0.5, 0.95, 1.0],
                1e-4,
            );
        }
    }

    #[test]
    fn vorbis_duration_matches_last_page_granule_and_ends_cleanly() {
        for (fixture, rate, frames) in [
            ("vorbis_2s.ogg", 44_100u32, 88_200usize),
            ("vorbis.oga", 22_050, 4_416),
        ] {
            let path = fixture_path(fixture);
            let mut decoder = DsdDecoder::new(&path).expect("open Vorbis fixture");
            assert_eq!(decoder.sample_rate(), rate, "{fixture} sample rate");
            assert_eq!(decoder.num_frames(), frames, "{fixture} declared frames");
            let mut decoded = 0usize;
            let mut empty_streak = 0usize;
            while decoded < frames {
                let chunk = decoder.decode().expect("decode Vorbis fixture");
                if chunk.is_empty() {
                    empty_streak += 1;
                    assert!(
                        empty_streak < 64,
                        "{fixture} stalled before reaching n_frames"
                    );
                    continue;
                }
                empty_streak = 0;
                decoded += chunk.len();
            }
            assert_eq!(decoded, frames, "{fixture} decoded frames");
            assert!(
                decoder.decode().expect("decode past Vorbis end").is_empty(),
                "{fixture} should end cleanly without extra packets"
            );
        }
    }

    #[test]
    fn aiff_duration_matches_comm_chunk_and_ends_cleanly() {
        for (fixture, frames) in [("pcm.aiff", 2_205usize), ("tag_aiff_text.aiff", 4_410)] {
            let path = fixture_path(fixture);
            let mut decoder = DsdDecoder::new(&path).expect("open AIFF fixture");
            assert_eq!(decoder.sample_rate(), 22_050, "{fixture} sample rate");
            assert_eq!(decoder.num_frames(), frames, "{fixture} declared frames");

            let mut decoded = 0usize;
            while decoded < frames {
                let chunk = decoder.decode().expect("decode AIFF fixture");
                assert!(!chunk.is_empty(), "{fixture} ended before COMM frame count");
                decoded += chunk.len();
            }
            assert_eq!(decoded, frames, "{fixture} decoded frames");
            assert!(
                decoder.decode().expect("decode past AIFF end").is_empty(),
                "{fixture} should end cleanly without EOF error"
            );

            let target = frames / 2;
            let actual = decoder.seek(target).expect("seek AIFF fixture");
            assert!(actual <= target);
            let mut after_seek = 0usize;
            loop {
                let chunk = decoder.decode().expect("decode AIFF after seek");
                if chunk.is_empty() {
                    break;
                }
                after_seek += chunk.len();
            }
            assert_eq!(
                actual + after_seek,
                frames,
                "{fixture} seek-to-end frame total"
            );
        }
    }

    #[test]
    fn rf64_wav_decodes_identically_to_riff_fixture() {
        let mut rf64 =
            DsdDecoder::new(&fixture_path("tag_rf64_info.wav")).expect("open RF64 fixture");
        let mut riff =
            DsdDecoder::new(&fixture_path("tag_wav_info.wav")).expect("open RIFF fixture");
        assert_eq!(rf64.sample_rate(), 22_050, "RF64 sample rate");
        assert_eq!(rf64.num_frames(), 4_410, "RF64 declared frames");
        assert_eq!(riff.sample_rate(), rf64.sample_rate());
        assert_eq!(riff.num_frames(), rf64.num_frames());

        let full_rf64 = decode_until_expected(&mut rf64);
        let full_riff = decode_until_expected(&mut riff);
        assert_eq!(full_rf64.len(), 4_410, "RF64 decoded frames");
        assert_eq!(full_rf64.len(), full_riff.len());
        for (index, (rf, wav)) in full_rf64.iter().zip(full_riff.iter()).enumerate() {
            assert!(
                (rf.left - wav.left).abs() < 1e-6 && (rf.right - wav.right).abs() < 1e-6,
                "RF64 sample {index} differs from RIFF"
            );
        }

        let target = 2_000usize;
        let actual = rf64.seek(target).expect("seek RF64 fixture");
        assert!(actual <= target, "RF64 seek returned {actual} > {target}");
        let mut after_seek = Vec::new();
        while after_seek.len() < 1_024 {
            let chunk = rf64.decode().expect("decode RF64 after seek");
            if chunk.is_empty() {
                break;
            }
            after_seek.extend(chunk);
        }
        let compare = after_seek.len().min(1_024).min(full_rf64.len() - actual);
        assert!(compare > 0, "RF64 seek produced no comparable output");
        for index in 0..compare {
            assert!(
                (after_seek[index].left - full_rf64[actual + index].left).abs() < 1e-6
                    && (after_seek[index].right - full_rf64[actual + index].right).abs() < 1e-6,
                "RF64 seek sample {index} at {actual} differs from full decode"
            );
        }
    }

    #[test]
    fn rf64_wav_with_id3_after_data_decodes_identically_to_riff() {
        let mut rf64 =
            DsdDecoder::new(&fixture_path("tag_rf64_id3.wav")).expect("open RF64 ID3 fixture");
        let mut riff =
            DsdDecoder::new(&fixture_path("tag_wav_id3.wav")).expect("open RIFF ID3 fixture");
        assert_eq!(rf64.sample_rate(), 22_050);
        assert_eq!(rf64.num_frames(), 4_410);
        assert_eq!(riff.num_frames(), rf64.num_frames());
        let full_rf64 = decode_until_expected(&mut rf64);
        let full_riff = decode_until_expected(&mut riff);
        assert_eq!(full_rf64.len(), 4_410);
        assert_eq!(full_rf64.len(), full_riff.len());
        for (index, (rf, wav)) in full_rf64.iter().zip(full_riff.iter()).enumerate() {
            assert!(
                (rf.left - wav.left).abs() < 1e-6 && (rf.right - wav.right).abs() < 1e-6,
                "RF64 ID3 sample {index} differs from RIFF"
            );
        }
    }

    #[test]
    fn opus_seek_matches_full_decode_after_rfc7845_preroll() {
        for fixture in ["tone1_5.opus", "stereo.opus", "multi_channel_51.opus"] {
            assert_seek_matches_full_decode(
                &fixture_path(fixture),
                &[0.0, 0.125, 0.5, 0.95, 1.0],
                2e-3,
            );
        }
    }

    #[test]
    fn mp3_without_xing_uses_exact_frame_count() {
        // 回归：无 Xing/Info/VBRI 的 VBR MP3 之前按前 16 帧估算为 76032 帧（1.724s），
        // 实际为 78 个 MPEG 帧 × 1152 = 89856 帧（2.03755s）。
        let path = fixture_path("mp3_vbr_noxing.mp3");
        let mut decoder = DsdDecoder::new(&path).expect("open no-Xing VBR MP3 fixture");
        assert_eq!(decoder.sample_rate(), 44_100);
        assert_eq!(decoder.num_frames(), 78 * 1152);

        let mut decoded = 0usize;
        while decoded < decoder.num_frames() {
            let frames = decoder.decode().expect("decode no-Xing VBR MP3 fixture");
            assert!(!frames.is_empty(), "unexpected empty packet before EOF");
            decoded += frames.len();
        }
        assert_eq!(decoded, 78 * 1152);
    }

    #[test]
    fn mp3_lame_gapless_trims_to_exact_playable_frames() {
        let path = fixture_path("mp3_gapless_vbr.mp3");
        let mut decoder = DsdDecoder::new(&path).expect("open gapless MP3 fixture");
        assert_eq!(decoder.sample_rate(), 44_100);
        assert_eq!(decoder.num_frames(), 88_200);

        let mut decoded = 0usize;
        let mut peak = 0.0f32;
        while decoded < decoder.num_frames() {
            let frames = decoder.decode().expect("decode gapless MP3 fixture");
            assert!(!frames.is_empty(), "unexpected empty packet before EOF");
            for frame in &frames {
                peak = peak.max(frame.left.abs()).max(frame.right.abs());
            }
            decoded += frames.len();
        }
        assert_eq!(decoded, 88_200);
        assert!(peak > 0.01, "decoded silent PCM (peak {peak})");
    }

    #[test]
    fn m4a_aac_edit_list_trims_priming_and_tail_padding() {
        let path = fixture_path("m4a_aac_gapless.m4a");
        let mut decoder = DsdDecoder::new(&path).expect("open AAC M4A gapless fixture");
        assert_eq!(decoder.sample_rate(), 44_100);
        assert_eq!(decoder.num_frames(), 88_200);

        let mut decoded = 0usize;
        let mut peak = 0.0f32;
        while decoded < decoder.num_frames() {
            let frames = decoder.decode().expect("decode AAC M4A gapless fixture");
            assert!(!frames.is_empty(), "unexpected empty packet before EOF");
            for frame in &frames {
                peak = peak.max(frame.left.abs()).max(frame.right.abs());
            }
            decoded += frames.len();
        }
        assert_eq!(decoded, 88_200);
        assert!(peak > 0.01, "decoded silent PCM (peak {peak})");
        assert!(decoder.decode().expect("post-gapless decode").is_empty());
    }

    #[test]
    fn apple_itunes_gapless_aac_trims_priming_and_tail_padding() {
        let path = fixture_path("aac_apple_gapless_48.m4a");
        let mut decoder = DsdDecoder::new(&path).expect("open Apple AAC gapless fixture");
        assert_eq!(decoder.sample_rate(), 48_000);
        assert_eq!(decoder.num_frames(), 96_000);

        let mut decoded = 0usize;
        let mut peak = 0.0f32;
        let mut first_peak = None;
        while decoded < decoder.num_frames() {
            let frames = decoder.decode().expect("decode Apple AAC gapless fixture");
            assert!(!frames.is_empty(), "unexpected empty packet before EOF");
            let chunk_peak = frames
                .iter()
                .map(|frame| frame.left.abs().max(frame.right.abs()))
                .fold(0.0f32, f32::max);
            if first_peak.is_none() {
                first_peak = Some(chunk_peak);
            }
            peak = peak.max(chunk_peak);
            decoded += frames.len();
        }
        assert_eq!(decoded, 96_000);
        assert!(
            first_peak.unwrap_or(0.0) > 0.01,
            "priming was not trimmed: first packet silent ({first_peak:?})"
        );
        assert!(peak > 0.01, "decoded silent PCM (peak {peak})");
        assert!(decoder.decode().expect("post-gapless decode").is_empty());

        let mut seek_decoder = DsdDecoder::new(&path).expect("reopen Apple AAC fixture");
        let target = seek_decoder.num_frames() / 2;
        let actual = seek_decoder.seek(target).expect("seek Apple AAC fixture");
        assert!(
            actual <= target,
            "Apple AAC seek overshot: {actual} > {target}"
        );
        let after_seek = seek_decoder
            .decode()
            .expect("decode after seeking Apple AAC fixture");
        assert!(!after_seek.is_empty());
    }

    #[test]
    fn symphonia_decodes_m4a_aac_fixture() {
        assert_fixture_decodes_and_seeks("aac.m4a", 22_050);
    }

    #[test]
    fn symphonia_decodes_m4a_alac_fixture() {
        assert_fixture_decodes_and_seeks("alac.m4a", 22_050);
    }

    #[test]
    fn resolves_high_sample_rate_from_codec_config() {
        // AAC-LC 96k 2ch: AOT=2, samplingFrequencyIndex=0, channelConfiguration=2
        assert_eq!(
            resolve_sample_rate(48_000, CODEC_TYPE_AAC, Some(&[0x10, 0x20])),
            96_000
        );
        // AAC-LC 88.2k 2ch: samplingFrequencyIndex=1
        assert_eq!(
            resolve_sample_rate(44_100, CODEC_TYPE_AAC, Some(&[0x10, 0x90])),
            88_200
        );
        // HE-AAC 48k 输出: AOT=5, core=24k, channel=2, extensionSampling=48k
        assert_eq!(
            resolve_sample_rate(48_000, CODEC_TYPE_AAC, Some(&[0x2b, 0x13])),
            48_000
        );
        let mut alac_cookie = vec![0u8; 24];
        alac_cookie[20..24].copy_from_slice(&176_400u32.to_be_bytes());
        assert_eq!(
            resolve_sample_rate(44_100, CODEC_TYPE_ALAC, Some(&alac_cookie)),
            176_400
        );
        alac_cookie[20..24].copy_from_slice(&192_000u32.to_be_bytes());
        assert_eq!(
            resolve_sample_rate(48_000, CODEC_TYPE_ALAC, Some(&alac_cookie)),
            192_000
        );
        assert_eq!(
            resolve_sample_rate(
                44_100,
                symphonia::core::codecs::CODEC_TYPE_MP3,
                Some(&alac_cookie)
            ),
            44_100
        );
    }

    #[test]
    fn symphonia_decodes_high_rate_m4a_fixtures() {
        // (文件, 预期采样率, 预期源时长秒, ALAC 精确帧数断言)
        let cases = [
            ("hi_rate_aac_96.m4a", 96_000u32, 0.25f64, false),
            ("hi_rate_alac_96.m4a", 96_000, 0.25, true),
            ("hi_rate_alac_176.m4a", 176_400, 0.25, true),
        ];
        for (name, expected_rate, expected_seconds, exact_frames) in cases {
            let path = fixture_path(name);
            let mut decoder = DsdDecoder::new(&path)
                .unwrap_or_else(|e| panic!("open high-rate fixture {name} failed: {e}"));
            assert_eq!(decoder.sample_rate(), expected_rate, "fixture {name}");
            let duration = decoder.num_frames() as f64 / decoder.sample_rate() as f64;
            assert!(
                (duration - expected_seconds).abs() <= 0.05,
                "fixture {name} duration {duration:.4}s not near {expected_seconds:.4}s"
            );
            if exact_frames {
                assert_eq!(
                    decoder.num_frames(),
                    (expected_rate as f64 * expected_seconds).round() as usize,
                    "fixture {name} frame count"
                );
            }

            let mut decoded = 0usize;
            let mut peak = 0.0f32;
            loop {
                if decoded >= decoder.num_frames() {
                    break;
                }
                match decoder.decode() {
                    Ok(frames) => {
                        if frames.is_empty() {
                            break;
                        }
                        for frame in &frames {
                            peak = peak.max(frame.left.abs()).max(frame.right.abs());
                        }
                        decoded += frames.len();
                    }
                    Err(DsdDecoderError::Symphonia(SymphoniaError::IoError(error)))
                        if error.kind() == std::io::ErrorKind::UnexpectedEof =>
                    {
                        break;
                    }
                    Err(error) => panic!("decode high-rate fixture {name} failed: {error}"),
                }
            }
            assert!(
                decoded >= decoder.num_frames(),
                "fixture {name} decoded {decoded} < num_frames {}",
                decoder.num_frames()
            );
            assert!(
                peak > 0.01,
                "fixture {name} decoded silent PCM (peak {peak})"
            );

            let mut seek_decoder = DsdDecoder::new(&path)
                .unwrap_or_else(|e| panic!("reopen high-rate fixture {name} failed: {e}"));
            let target = seek_decoder.num_frames() / 2;
            let actual = seek_decoder
                .seek(target)
                .unwrap_or_else(|e| panic!("seek high-rate fixture {name} failed: {e}"));
            assert!(
                actual <= target,
                "fixture {name} seek overshot: {actual} > {target}"
            );
            let after_seek = seek_decoder
                .decode()
                .unwrap_or_else(|e| panic!("decode after seek {name} failed: {e}"));
            assert!(
                !after_seek.is_empty(),
                "fixture {name} produced no frames after seek"
            );
        }
    }

    #[test]
    fn symphonia_decodes_aiff_fixture() {
        assert_fixture_decodes_and_seeks("pcm.aiff", 22_050);
    }

    #[test]
    fn symphonia_decodes_caf_fixture() {
        assert_fixture_decodes_and_seeks("pcm.caf", 22_050);
    }

    #[test]
    fn symphonia_decodes_oga_vorbis_fixture() {
        assert_fixture_decodes_and_seeks("vorbis.oga", 22_050);
    }

    #[test]
    fn dsd_decoder_error_display() {
        let err = DsdDecoderError::NoAudioTrack;
        assert_eq!(err.to_string(), "No audio track found");

        let err = DsdDecoderError::UnsupportedChannelConfiguration;
        assert_eq!(err.to_string(), "Unsupported channel configuration");

        let err = DsdDecoderError::FrameIndexOverflow;
        assert_eq!(err.to_string(), "Frame index overflow");
    }

    #[test]
    fn dsd_decoder_error_from_io() {
        let io_err = std::io::Error::new(std::io::ErrorKind::NotFound, "file not found");
        let dsd_err: DsdDecoderError = io_err.into();
        assert!(matches!(dsd_err, DsdDecoderError::Io(_)));
    }

    #[test]
    fn dsd_decoder_open_nonexistent_file_fails() {
        let result = DsdDecoder::new("/nonexistent/path/to/file.dsf");
        match result {
            Err(DsdDecoderError::Io(_)) => {}
            other => panic!(
                "expected DsdDecoderError::Io, got {:?}",
                other.as_ref().err()
            ),
        }
    }

    /// 生成一个最小的有效 WAV 文件（44100Hz，16-bit，0.1 秒静音），`channels` 为声道数。
    ///
    /// 声道数 > 2 时写 WAVEFORMATEXTENSIBLE（fmt 块 40 字节，含 5.1 channel mask）；
    /// 单/双声道沿用普通 PCM fmt（16 字节），保持既有测试用例语义不变。
    fn create_test_wav(channels: u16) -> tempfile::NamedTempFile {
        use std::io::Write;
        const SAMPLE_RATE: u32 = 44_100;
        const BITS_PER_SAMPLE: u16 = 16;

        let num_frames = (SAMPLE_RATE as f64 * 0.1) as u32;
        let block_align: u16 = channels * (BITS_PER_SAMPLE / 8);
        let byte_rate: u32 = SAMPLE_RATE * block_align as u32;
        let data_size: u32 = num_frames * block_align as u32;

        let extensible = channels > 2;
        let fmt_size: u32 = if extensible { 40 } else { 16 };
        // "WAVE"(4) + fmt 头(8)+fmt_size + data 头(8) + data_size，再减去 RIFF 自身 8 字节
        let file_size: u32 = 20 + fmt_size + data_size;

        let mut buf = Vec::with_capacity((file_size + 8) as usize);
        // RIFF header
        buf.extend_from_slice(b"RIFF");
        buf.extend_from_slice(&file_size.to_le_bytes());
        buf.extend_from_slice(b"WAVE");
        // fmt chunk
        buf.extend_from_slice(b"fmt ");
        buf.extend_from_slice(&fmt_size.to_le_bytes());
        buf.extend_from_slice(&if extensible { 0xFFFEu16 } else { 1u16 }.to_le_bytes()); // PCM / EXTENSIBLE
        buf.extend_from_slice(&channels.to_le_bytes());
        buf.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
        buf.extend_from_slice(&byte_rate.to_le_bytes());
        buf.extend_from_slice(&block_align.to_le_bytes());
        buf.extend_from_slice(&BITS_PER_SAMPLE.to_le_bytes()); // bits per sample
        if extensible {
            // WAVEFORMATEXTENSIBLE 扩展：extra size=22、valid bits、channel mask、sub format GUID
            buf.extend_from_slice(&22u16.to_le_bytes());
            buf.extend_from_slice(&BITS_PER_SAMPLE.to_le_bytes()); // valid bits per sample
            buf.extend_from_slice(&0x3Fu32.to_le_bytes()); // 5.1: FL|FR|FC|LFE|RL|RR
                                                           // KSDATAFORMAT_SUBTYPE_PCM
            buf.extend_from_slice(&[
                0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xAA, 0x00, 0x38,
                0x9B, 0x71,
            ]);
        }
        // data chunk
        buf.extend_from_slice(b"data");
        buf.extend_from_slice(&data_size.to_le_bytes());
        // 静音数据（全 0）
        buf.resize(buf.len() + data_size as usize, 0);

        let mut tmp = tempfile::NamedTempFile::new().expect("failed to create temp file");
        tmp.write_all(&buf).expect("failed to write wav");
        tmp.flush().expect("failed to flush");
        tmp
    }

    #[test]
    fn dsd_decoder_opens_wav_and_decodes() {
        let wav = create_test_wav(1);
        let path = wav.path().to_str().expect("non-utf8 temp path");

        let mut decoder = DsdDecoder::new(path).expect("failed to open wav");
        assert_eq!(decoder.sample_rate(), 44100);
        assert!(decoder.num_frames() > 0);

        // 解码第一个 packet，应返回非空 Vec<Frame>
        let frames = decoder.decode().expect("decode failed");
        assert!(!frames.is_empty(), "decode returned empty frame list");
    }

    #[test]
    fn dsd_decoder_downmixes_surround_wav_to_stereo() {
        // 回归：>2 声道（5.1）此前走 `_ => None` → decode 返回
        // UnsupportedChannelConfiguration → kira 置 encountered_error/mark_as_stopped →
        // 轮询误判为「正常结束」→ 前端 0 秒跳过下一首且播放次数 +1。
        // 现在应下混为立体声正常解码，且帧数与单声道一致。
        let mono = create_test_wav(1);
        let mut mono_decoder = DsdDecoder::new(mono.path().to_str().expect("non-utf8 temp path"))
            .expect("failed to open mono wav");
        let mono_frames = mono_decoder.decode().expect("mono decode failed");
        assert!(!mono_frames.is_empty());

        let wav = create_test_wav(6);
        let mut decoder = DsdDecoder::new(wav.path().to_str().expect("non-utf8 temp path"))
            .expect("failed to open 5.1 wav");
        let frames = decoder
            .decode()
            .expect("5.1 decode should downmix, not fail");

        assert!(!frames.is_empty(), "5.1 decode returned empty frame list");
        assert_eq!(frames.len(), mono_frames.len(), "下混后帧数应与单声道一致");
    }

    /// 生成一个最小的有效 DSF 文件（DSD64 立体声，2 个 block）。
    ///
    /// 用于回归「DSD 必须走 PCM 抽取模式」：PassThrough 模式下 decoder 报告的
    /// sample_rate 会是 DSD 比特率（2822400）而非抽取后的 88200。
    fn create_test_dsf() -> tempfile::NamedTempFile {
        create_test_dsf_with(2, 0xAA)
    }

    /// 生成指定 block 数、指定填充字节的 DSF 文件（每个 block 抽取后 = 1024 PCM 帧）
    fn create_test_dsf_with(blocks: u64, fill: u8) -> tempfile::NamedTempFile {
        use std::io::Write;

        const BLOCK_SIZE_PER_CHANNEL: u32 = 4096;
        const CHANNELS: u32 = 2;
        const DSD_RATE: u32 = 2_822_400; // DSD64

        let block_size = (BLOCK_SIZE_PER_CHANNEL * CHANNELS) as u64; // 每 block 总字节数
        let data_size = block_size * blocks;
        // DSF 的 sample_count 是「每声道 DSD 采样数」，即 bit 数
        let sample_count = data_size * 8 / CHANNELS as u64;
        let file_size = 28 + 52 + 12 + data_size;

        let mut buf = Vec::new();
        // DSD chunk (28 bytes)
        buf.extend_from_slice(b"DSD ");
        buf.extend_from_slice(&28u64.to_le_bytes());
        buf.extend_from_slice(&file_size.to_le_bytes());
        buf.extend_from_slice(&0u64.to_le_bytes()); // metadata pointer = 0
                                                    // fmt chunk (52 bytes)
        buf.extend_from_slice(b"fmt ");
        buf.extend_from_slice(&52u64.to_le_bytes());
        buf.extend_from_slice(&1u32.to_le_bytes()); // format version
        buf.extend_from_slice(&0u32.to_le_bytes()); // format id = DSD Raw
        buf.extend_from_slice(&CHANNELS.to_le_bytes()); // channel type
        buf.extend_from_slice(&CHANNELS.to_le_bytes()); // channel num
        buf.extend_from_slice(&DSD_RATE.to_le_bytes());
        buf.extend_from_slice(&1u32.to_le_bytes()); // bits per sample
        buf.extend_from_slice(&sample_count.to_le_bytes());
        buf.extend_from_slice(&BLOCK_SIZE_PER_CHANNEL.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes()); // reserved
                                                    // data chunk
        buf.extend_from_slice(b"data");
        buf.extend_from_slice(&(12 + data_size).to_le_bytes());
        // 0xAA = 交替位流，比全 0 更接近真实 DSD 数据
        buf.resize(buf.len() + data_size as usize, fill);

        let mut tmp = tempfile::Builder::new()
            .suffix(".dsf")
            .tempfile()
            .expect("failed to create temp file");
        tmp.write_all(&buf).expect("failed to write dsf");
        tmp.flush().expect("failed to flush");
        tmp
    }

    /// 生成一个最小可解析的 DFF（DSDIFF）文件：DSD64 立体声，每声道 `bytes_per_channel` 字节
    fn create_test_dff(bytes_per_channel: u64) -> tempfile::NamedTempFile {
        use std::io::Write;

        const CHANNELS: u16 = 2;
        let data_size = bytes_per_channel * CHANNELS as u64;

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
        body.extend_from_slice(b"DSD "); // form type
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

        let mut tmp = tempfile::Builder::new()
            .suffix(".dff")
            .tempfile()
            .expect("failed to create temp file");
        tmp.write_all(&buf).expect("failed to write dff");
        tmp.flush().expect("failed to flush");
        tmp
    }

    #[test]
    fn dsd_file_decodes_as_pcm_not_passthrough() {
        // 回归：未设置 extra_data 时 fork 走 PassThrough，sample_rate 会报 DSD 比特率
        // （2822400），本模块再把每个字节当 8-bit PCM 采样 → 8 倍速 + 刺耳噪声。
        let dsf = create_test_dsf();
        let path = dsf.path().to_str().expect("non-utf8 temp path");

        let mut decoder = DsdDecoder::new(path).expect("failed to open dsf");

        assert_eq!(
            decoder.sample_rate(),
            DSD_PCM_OUTPUT_RATE,
            "DSD 必须走 PCM 抽取模式；报 2822400 说明退回了 PassThrough（8 倍速 + 噪声）"
        );

        // num_frames 必须按抽取比缩小：每声道 DSD 采样数 ÷ (2822400 / 88200) = ÷32
        let per_channel_samples = 2 * 4096 * 2 * 8 / 2; // 65536
        assert_eq!(decoder.num_frames(), per_channel_samples / 32); // 2048

        // PCM 模式下 decode 返回 F32 buffer，单 packet = 4096 字节/声道 → 32768 bit → ÷32
        let frames = decoder.decode().expect("decode failed");
        assert_eq!(frames.len(), 1024, "每 block 抽取后应为 1024 帧");
    }

    #[test]
    fn dsd_decoder_seek_returns_valid_index() {
        let wav = create_test_wav(1);
        let path = wav.path().to_str().expect("non-utf8 temp path");

        let mut decoder = DsdDecoder::new(path).expect("failed to open wav");
        let target = 1000usize; // seek 到第 1000 个采样
        let seeked_to = decoder.seek(target).expect("seek failed");
        // seek 到的位置应该 <= 目标位置（kira Decoder trait 语义：可以 seek 到更早的样本）
        assert!(
            seeked_to <= target,
            "seeked_to ({}) should be <= target ({})",
            seeked_to,
            target
        );
    }

    #[test]
    fn dsd_decoder_seek_scales_pcm_frames_for_dsf() {
        // 4 blocks → 4 × 1024 = 4096 个 PCM 输出帧（88.2kHz 下每 block 抽取后 1024 帧）
        let dsf = create_test_dsf_with(4, 0xAA);
        let mut decoder =
            DsdDecoder::new(dsf.path().to_str().expect("utf8 path")).expect("failed to open dsf");
        assert_eq!(decoder.num_frames(), 4096);

        // 回归：旧实现把 PCM 帧号直接当 DSF 容器时间戳（单位 = 跨声道总字节）传入，
        // seek(2048) 被算成 required_block = 2048/8192 = 0，直接落回文件开头
        assert_eq!(decoder.seek(2048).expect("seek failed"), 2048);
        assert_eq!(decoder.seek(1024).expect("seek failed"), 1024);

        // 拖到进度条末端（index == num_frames）应夹到有效块而不是 OutOfRange 报错
        let end = decoder.seek(4096).expect("seek to end should not fail");
        assert!(end < 4096, "end seek should clamp, got {}", end);

        // seek 后仍能正常解码（decoder 状态已重置）
        let frames = decoder.decode().expect("decode after seek failed");
        assert_eq!(frames.len(), 1024);
    }

    #[test]
    fn dsd_decoder_seek_scales_pcm_frames_for_dff() {
        // 每声道 8192 字节 → 每声道 65536 bit → 抽取后 65536 / 32 = 2048 PCM 帧
        let dff = create_test_dff(8192);
        let mut decoder =
            DsdDecoder::new(dff.path().to_str().expect("utf8 path")).expect("failed to open dff");
        assert_eq!(decoder.num_frames(), 2048);

        let seeked = decoder.seek(1024).expect("dff seek failed");
        assert!(
            (1020..=1024).contains(&seeked),
            "seek 应落在目标 PCM 帧附近（旧实现读取位置会落回开头），got {}",
            seeked
        );

        let frames = decoder.decode().expect("dff decode after seek failed");
        assert!(!frames.is_empty());
    }

    #[test]
    fn dsd_pcm_track_switch_and_seek_reset_state_independently() {
        // S6-08：DSD ↔ 普通 PCM 切歌时两个解码器状态互不影响；DSD 解码后再
        // seek 必须清空内部缓冲，再解码仍返回有效帧（不残留旧 packet）。
        let dsf = create_test_dsf_with(4, 0xAA);
        let mut dsd = DsdDecoder::new(dsf.path().to_str().expect("utf8 path")).expect("open dsf");
        assert_eq!(dsd.sample_rate(), DSD_PCM_OUTPUT_RATE);
        assert_eq!(dsd.num_frames(), 4096);

        let first = dsd.decode().expect("first dsd decode failed");
        assert_eq!(first.len(), 1024);

        // 模拟切到普通 PCM 曲目：独立解码器，不影响 DSD 解码器状态。
        let wav = create_test_wav(1);
        let mut pcm =
            DsdDecoder::new(wav.path().to_str().expect("utf8 path")).expect("open wav after dsd");
        assert_eq!(pcm.sample_rate(), 44_100);
        assert!(!pcm.decode().expect("pcm decode failed").is_empty());

        // 切回 DSD 并 seek：帧索引按抽取比/声道/DSF 块大小换算，缓冲重置后可继续解码。
        assert_eq!(dsd.seek(1024).expect("dsd seek after decode failed"), 1024);
        assert_eq!(dsd.sample_rate(), DSD_PCM_OUTPUT_RATE);
        let after_seek = dsd.decode().expect("decode after seek failed");
        assert_eq!(after_seek.len(), 1024);
    }

    #[test]
    fn kira_streaming_sound_data_accepts_dsd_decoder() {
        use kira::sound::streaming::StreamingSoundData;

        let wav = create_test_wav(1);
        let path = wav.path().to_str().expect("non-utf8 temp path");

        let decoder = DsdDecoder::new(path).expect("failed to open wav");
        let expected_sample_rate = decoder.sample_rate();
        let sound_data: StreamingSoundData<DsdDecoderError> =
            StreamingSoundData::from_decoder(decoder);

        // 验证 kira 能读取 DsdDecoder 的元数据
        assert!(sound_data.num_frames() > 0);
        // duration = num_frames / sample_rate，应接近 0.1 秒
        let duration = sound_data.duration().as_secs_f64();
        assert!(
            duration > 0.0,
            "duration should be positive, got {}",
            duration
        );
        let expected_duration = sound_data.num_frames() as f64 / expected_sample_rate as f64;
        assert!(
            (duration - expected_duration).abs() < 0.001,
            "duration {} should match expected {}",
            duration,
            expected_duration
        );
    }
}
