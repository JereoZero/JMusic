//! 轻量 MP3 容器扫描：按真实 MPEG 帧数计算时长，并读取 Xing/Info/VBRI 与 LAME 标签。
//!
//! Symphonia 的 MP3 解复用器对没有 Xing/Info/VBRI 的文件会用前 16 帧的平均帧长估算总时长；
//! VBR 文件的首段码率与整首码率不一致时，估算值会明显偏小（实测 2.04s 的文件报成 1.72s），
//! 导致 kira 播放提前收尾、进度条与曲库时长错误。lofty 在没有 Xing 的 VBR MP3 上同样只能给出
//! 不可靠的短时长。这里直接顺序扫描 MPEG 帧头，不分配整首音频缓冲，供解码器与元数据读取共用。

use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;

const MPEG_HEADER_LEN: usize = 4;
/// MPEG-1 Layer II 384kbps@32kHz 单帧最大约 1441 字节；Symphonia 定义上限 2881 字节。
const MAX_MPEG_FRAME_SIZE: usize = 2881;
/// 首帧之前的 ID3v2 标签跳过后，最多容忍 64 KiB 的其它前置数据。
const MAX_LEADING_SCAN_BYTES: u64 = 64 * 1024;
/// 帧间出现少量填充/垃圾时，最多尝试向前找回多少字节。
const MAX_RESYNC_BYTES: u64 = 4096;

const BIT_RATES_MPEG1_L1: [u32; 15] = [
    0, 32_000, 64_000, 96_000, 128_000, 160_000, 192_000, 224_000, 256_000, 288_000, 320_000,
    352_000, 384_000, 416_000, 448_000,
];
const BIT_RATES_MPEG1_L2: [u32; 15] = [
    0, 32_000, 48_000, 56_000, 64_000, 80_000, 96_000, 112_000, 128_000, 160_000, 192_000, 224_000,
    256_000, 320_000, 384_000,
];
const BIT_RATES_MPEG1_L3: [u32; 15] = [
    0, 32_000, 40_000, 48_000, 56_000, 64_000, 80_000, 96_000, 112_000, 128_000, 160_000, 192_000,
    224_000, 256_000, 320_000,
];
const BIT_RATES_MPEG2_L1: [u32; 15] = [
    0, 32_000, 48_000, 56_000, 64_000, 80_000, 96_000, 112_000, 128_000, 144_000, 160_000, 176_000,
    192_000, 224_000, 256_000,
];
const BIT_RATES_MPEG2_L23: [u32; 15] = [
    0, 8_000, 16_000, 24_000, 32_000, 40_000, 48_000, 56_000, 64_000, 80_000, 96_000, 112_000,
    128_000, 144_000, 160_000,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Mp3ScanInfo {
    pub sample_rate: u32,
    /// 实际 MPEG 音频帧累计的 PCM 采样数（不含 Xing/Info/VBRI 信息帧）。
    pub total_samples: u64,
    /// 扣除 LAME 编码延迟与尾部填充后的采样数；没有有效 LAME 标签时等于 total_samples。
    pub gapless_samples: u64,
    pub delay: u32,
    pub padding: u32,
    /// 首帧是否含 Xing/Info/VBRI 头（此时 Symphonia 的 n_frames/gapless 结果可信）。
    pub has_vbr_header: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mp3Version {
    Mpeg1,
    Mpeg2,
    Mpeg2p5,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mp3Layer {
    Layer1,
    Layer2,
    Layer3,
}

#[derive(Debug, Clone, Copy)]
struct Mp3FrameHeader {
    version: Mp3Version,
    layer: Mp3Layer,
    sample_rate: u32,
    mono: bool,
    has_crc: bool,
    /// 不含 4 字节帧头的帧体长度。
    frame_size: usize,
    /// 本帧解码出的 PCM 采样数（每声道）。
    samples: u64,
}

impl Mp3FrameHeader {
    fn side_info_len(&self) -> usize {
        match (self.version, self.mono) {
            (Mp3Version::Mpeg1, true) => 17,
            (Mp3Version::Mpeg1, false) => 32,
            (_, true) => 9,
            (_, false) => 17,
        }
    }

    fn stream_key(&self) -> (Mp3Version, Mp3Layer, u32, bool) {
        (self.version, self.layer, self.sample_rate, self.mono)
    }
}

fn parse_mp3_frame_header(word: u32) -> Option<Mp3FrameHeader> {
    if word & 0xffe0_0000 != 0xffe0_0000 {
        return None;
    }
    let version = match (word >> 19) & 0x3 {
        0 => Mp3Version::Mpeg2p5,
        2 => Mp3Version::Mpeg2,
        3 => Mp3Version::Mpeg1,
        _ => return None,
    };
    let layer = match (word >> 17) & 0x3 {
        1 => Mp3Layer::Layer3,
        2 => Mp3Layer::Layer2,
        3 => Mp3Layer::Layer1,
        _ => return None,
    };
    let bitrate_index = ((word >> 12) & 0xf) as usize;
    if bitrate_index == 0 || bitrate_index == 15 {
        // 自由码率（0）无法仅凭帧头确定帧长；非法码率（15）直接拒绝。
        return None;
    }
    let bitrate = match (version, layer) {
        (Mp3Version::Mpeg1, Mp3Layer::Layer1) => BIT_RATES_MPEG1_L1[bitrate_index],
        (Mp3Version::Mpeg1, Mp3Layer::Layer2) => BIT_RATES_MPEG1_L2[bitrate_index],
        (Mp3Version::Mpeg1, Mp3Layer::Layer3) => BIT_RATES_MPEG1_L3[bitrate_index],
        (_, Mp3Layer::Layer1) => BIT_RATES_MPEG2_L1[bitrate_index],
        (_, _) => BIT_RATES_MPEG2_L23[bitrate_index],
    };
    let sample_rate_index = ((word >> 10) & 0x3) as usize;
    if sample_rate_index == 3 {
        return None;
    }
    let base_rate = [44_100u32, 48_000, 32_000][sample_rate_index];
    let sample_rate = match version {
        Mp3Version::Mpeg1 => base_rate,
        Mp3Version::Mpeg2 => base_rate / 2,
        Mp3Version::Mpeg2p5 => base_rate / 4,
    };
    let mono = ((word >> 6) & 0x3) == 0x3;
    let has_padding = (word >> 9) & 0x1 != 0;
    let has_crc = word & 0x1_0000 == 0;

    let factor = match layer {
        Mp3Layer::Layer1 => 12,
        Mp3Layer::Layer2 => 144,
        Mp3Layer::Layer3 if version == Mp3Version::Mpeg1 => 144,
        Mp3Layer::Layer3 => 72,
    };
    let slot_size = match layer {
        Mp3Layer::Layer1 => 4,
        _ => 1,
    };
    let slots = (factor as u64 * u64::from(bitrate) / u64::from(sample_rate)) as usize
        + usize::from(has_padding);
    let frame_len = slots * slot_size;
    if frame_len < MPEG_HEADER_LEN || frame_len - MPEG_HEADER_LEN > MAX_MPEG_FRAME_SIZE {
        return None;
    }
    let samples = match layer {
        Mp3Layer::Layer1 => 384,
        Mp3Layer::Layer2 => 1152,
        Mp3Layer::Layer3 if version == Mp3Version::Mpeg1 => 1152,
        Mp3Layer::Layer3 => 576,
    };
    Some(Mp3FrameHeader {
        version,
        layer,
        sample_rate,
        mono,
        has_crc,
        frame_size: frame_len - MPEG_HEADER_LEN,
        samples,
    })
}

#[derive(Debug, Clone, Copy, Default)]
struct LameInfo {
    delay: u32,
    padding: u32,
}

#[derive(Debug, Clone, Copy, Default)]
struct ContainerTag {
    present: bool,
    /// Xing/Info 头中的总音频帧数（不含信息帧本身）；缺失时为 None，需要回退整文件扫描。
    frame_count: Option<u32>,
    lame: Option<LameInfo>,
}

fn read_be_u32(data: &[u8], offset: usize) -> Option<u32> {
    let bytes: [u8; 4] = data.get(offset..offset + 4)?.try_into().ok()?;
    Some(u32::from_be_bytes(bytes))
}

/// 解析首帧中的 Xing/Info/VBRI 信息头；仅 Layer III 支持 Xing/Info。
fn parse_container_tag(frame: &[u8], header: &Mp3FrameHeader) -> ContainerTag {
    if header.layer != Mp3Layer::Layer3 {
        return ContainerTag::default();
    }
    // VBRI 规范固定位于帧头后 32 字节（即帧起点偏移 36）。
    if frame.get(32 + MPEG_HEADER_LEN..36 + MPEG_HEADER_LEN) == Some(b"VBRI") {
        return ContainerTag {
            present: true,
            frame_count: None,
            lame: None,
        };
    }
    let side_info_offset = MPEG_HEADER_LEN + header.side_info_len();
    let standard_offset = side_info_offset + if header.has_crc { 2 } else { 0 };
    let xing_offset = [standard_offset, side_info_offset]
        .into_iter()
        .find(|&offset| matches!(frame.get(offset..offset + 4), Some(b"Xing") | Some(b"Info")));
    let Some(xing_offset) = xing_offset else {
        return ContainerTag::default();
    };
    let Some(flags) = read_be_u32(frame, xing_offset + 4) else {
        return ContainerTag {
            present: true,
            frame_count: None,
            lame: None,
        };
    };
    let mut cursor = xing_offset + 8;
    let frame_count = if flags & 0x1 != 0 {
        let count = read_be_u32(frame, cursor);
        cursor += 4; // 总帧数
        count
    } else {
        None
    };
    if flags & 0x2 != 0 {
        cursor += 4; // 总字节数
    }
    if flags & 0x4 != 0 {
        cursor += 100; // 跳转表
    }
    if flags & 0x8 != 0 {
        cursor += 4; // 质量指示
    }
    // LAME 扩展至少需要读到编码延迟/填充字段（前 24 字节）；CRC 校验不强制，
    // 与 Symphonia 一样先看编码器标识，避免 FFmpeg/Lavc 写出的合法标签被丢弃。
    let lame = frame.get(cursor..cursor + 24).and_then(|lame| {
        let encoder = lame.get(..9)?;
        let is_lame = encoder.starts_with(b"LAME")
            || encoder.starts_with(b"Lavf")
            || encoder.starts_with(b"Lavc");
        if !is_lame {
            return None;
        }
        let trim = (u32::from(lame[21]) << 16) | (u32::from(lame[22]) << 8) | u32::from(lame[23]);
        // LAME 的 12-bit delay/padding 各自包含 529 个解码器延迟样本。
        let delay = 528 + 1 + (trim >> 12);
        let padding = (trim & 0xFFF).saturating_sub(528 + 1);
        Some(LameInfo { delay, padding })
    });
    ContainerTag {
        present: true,
        frame_count,
        lame,
    }
}

fn skip_id3v2(reader: &mut BufReader<File>) -> std::io::Result<()> {
    loop {
        let start = reader.stream_position()?;
        let header = {
            let buf = reader.fill_buf()?;
            if buf.len() < 10 || &buf[..3] != b"ID3" {
                break;
            }
            let mut copy = [0u8; 10];
            copy.copy_from_slice(&buf[..10]);
            copy
        };
        if !(2..=4).contains(&header[3]) {
            break;
        }
        let size = ((u32::from(header[6] & 0x7f)) << 21)
            | ((u32::from(header[7] & 0x7f)) << 14)
            | ((u32::from(header[8] & 0x7f)) << 7)
            | u32::from(header[9] & 0x7f);
        let mut total = 10 + u64::from(size);
        if header[3] == 4 && header[5] & 0x10 != 0 {
            total += 10; // ID3v2.4 footer
        }
        reader.seek(SeekFrom::Start(start + total))?;
    }
    Ok(())
}

fn skip_bytes(reader: &mut impl Read, mut count: usize) -> std::io::Result<()> {
    let mut scratch = [0u8; 2048];
    while count > 0 {
        let chunk = count.min(scratch.len());
        reader.read_exact(&mut scratch[..chunk])?;
        count -= chunk;
    }
    Ok(())
}

fn remaining_starts_with_trailing_tag(
    reader: &mut BufReader<File>,
    pos: u64,
    file_len: u64,
) -> bool {
    if pos >= file_len {
        return true;
    }
    let buf = match reader.fill_buf() {
        Ok(buf) => buf,
        Err(_) => return true,
    };
    buf.starts_with(b"TAG")
        || buf.starts_with(b"APETAGEX")
        || buf.starts_with(b"ID3")
        || buf.starts_with(b"LYRICSBEGIN")
}

/// 扫描整个 MP3 文件，返回真实帧累计时长与 LAME 延迟/填充信息。
///
/// 失败（文件不可读、无有效 MPEG 帧、自由码率等）时返回 None，调用方保留原结果。
pub(crate) fn scan_mp3_path(path: &Path) -> Option<Mp3ScanInfo> {
    let file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    let mut reader = BufReader::new(file);
    skip_id3v2(&mut reader).ok()?;
    let mut pos = reader.stream_position().ok()?;
    let scan_limit = pos.saturating_add(MAX_LEADING_SCAN_BYTES).min(file_len);

    let mut first: Option<Mp3FrameHeader> = None;
    let mut tag = ContainerTag::default();
    let mut sample_rate = 0u32;
    let mut total_samples = 0u64;
    let mut audio_frames = 0u64;

    while pos + MPEG_HEADER_LEN as u64 <= file_len {
        let word = {
            let buf = reader.fill_buf().ok()?;
            if buf.len() < MPEG_HEADER_LEN {
                break;
            }
            u32::from_be_bytes([buf[0], buf[1], buf[2], buf[3]])
        };
        let header = match parse_mp3_frame_header(word) {
            Some(header) => header,
            None => {
                if first.is_none() && pos < scan_limit {
                    // ID3v2 之后可能还有少量前置垃圾，逐字节寻找第一个有效帧头。
                    reader.consume(1);
                    pos += 1;
                    continue;
                }
                if first.is_some()
                    && !remaining_starts_with_trailing_tag(&mut reader, pos, file_len)
                {
                    // 尝试从少量帧间垃圾中恢复，但限制搜索范围，避免把尾部标签里的随机字节当帧。
                    let mut resynced = false;
                    let search_end = pos
                        .saturating_add(MAX_RESYNC_BYTES)
                        .min(file_len.saturating_sub(MPEG_HEADER_LEN as u64 + 1));
                    while pos < search_end {
                        reader.consume(1);
                        pos += 1;
                        let candidate = {
                            let buf = reader.fill_buf().ok()?;
                            if buf.len() < MPEG_HEADER_LEN {
                                break;
                            }
                            u32::from_be_bytes([buf[0], buf[1], buf[2], buf[3]])
                        };
                        if let Some(candidate_header) = parse_mp3_frame_header(candidate) {
                            if candidate_header.stream_key() == first.as_ref()?.stream_key() {
                                resynced = true;
                                break;
                            }
                        }
                    }
                    if !resynced {
                        break;
                    }
                    continue;
                }
                break;
            }
        };
        if pos + MPEG_HEADER_LEN as u64 + header.frame_size as u64 > file_len {
            break;
        }
        if let Some(first_header) = first {
            if header.stream_key() != first_header.stream_key() {
                break;
            }
            reader.consume(MPEG_HEADER_LEN);
            skip_bytes(&mut reader, header.frame_size).ok()?;
            total_samples += header.samples;
            audio_frames += 1;
        } else {
            first = Some(header);
            sample_rate = header.sample_rate;
            let frame_len = MPEG_HEADER_LEN + header.frame_size;
            let mut frame = vec![0u8; frame_len];
            reader.read_exact(&mut frame).ok()?;
            tag = parse_container_tag(&frame, &header);
            if let Some(frames) = tag.frame_count.filter(|frames| *frames > 0) {
                // Xing/Info 的总帧数覆盖整首音频（不含信息帧）：总采样数与延迟/填充都已在
                // 首帧内，无需顺序读完整个文件；保持与下方逐帧扫描相同的采样口径。
                let total_samples = u64::from(frames) * header.samples;
                let (delay, padding) = tag.lame.map_or((0, 0), |lame| (lame.delay, lame.padding));
                let gapless_samples = if delay > 0 || padding > 0 {
                    total_samples.saturating_sub(u64::from(delay) + u64::from(padding))
                } else {
                    total_samples
                };
                return Some(Mp3ScanInfo {
                    sample_rate,
                    total_samples,
                    gapless_samples,
                    delay,
                    padding,
                    has_vbr_header: true,
                });
            }
            if !tag.present {
                total_samples += header.samples;
                audio_frames += 1;
            }
        }
        pos += (MPEG_HEADER_LEN + header.frame_size) as u64;
    }

    if audio_frames == 0 || sample_rate == 0 {
        return None;
    }
    let (delay, padding) = tag.lame.map_or((0, 0), |lame| (lame.delay, lame.padding));
    let gapless_samples = if delay > 0 || padding > 0 {
        total_samples.saturating_sub(u64::from(delay) + u64::from(padding))
    } else {
        total_samples
    };
    Some(Mp3ScanInfo {
        sample_rate,
        total_samples,
        gapless_samples,
        delay,
        padding,
        has_vbr_header: tag.present,
    })
}

/// 用真实帧扫描结果计算 MP3 时长（秒），优先扣除 LAME gapless 延迟/填充。
pub(crate) fn mp3_duration_seconds(path: &Path) -> Option<f64> {
    let info = scan_mp3_path(path)?;
    (info.sample_rate > 0).then(|| info.gapless_samples as f64 / f64::from(info.sample_rate))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixture(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/audio")
            .join(name)
    }

    #[test]
    fn parses_common_mpeg_frame_headers() {
        // MPEG-1 Layer III, 128kbps, 44.1kHz, joint stereo (0xFF FB 90 44)
        let header = parse_mp3_frame_header(0xfffb_9044).expect("valid MP3 header");
        assert_eq!(header.sample_rate, 44_100);
        assert_eq!(header.samples, 1152);
        assert_eq!(header.frame_size, 417 - 4);

        // MPEG-2 Layer III, 32kbps, 22.05kHz, mono -> 576 samples per frame.
        let mp2_header = parse_mp3_frame_header(0xfff3_40c4).expect("valid MPEG-2 header");
        assert_eq!(mp2_header.sample_rate, 22_050);
        assert_eq!(mp2_header.samples, 576);
        assert!(mp2_header.mono);

        assert!(parse_mp3_frame_header(0x0000_0000).is_none());
        assert!(parse_mp3_frame_header(0xfffb_f044).is_none()); // invalid bitrate index
    }

    #[test]
    fn scans_mp3_fixtures_without_xing_and_with_lame_gapless() {
        let no_xing =
            scan_mp3_path(&fixture("mp3_vbr_noxing.mp3")).expect("scan no-Xing VBR MP3 fixture");
        assert!(!no_xing.has_vbr_header);
        assert_eq!(no_xing.sample_rate, 44_100);
        assert_eq!(no_xing.total_samples, 78 * 1152);
        assert_eq!(no_xing.gapless_samples, 78 * 1152);
        assert_eq!((no_xing.delay, no_xing.padding), (0, 0));

        let gapless =
            scan_mp3_path(&fixture("mp3_gapless_vbr.mp3")).expect("scan gapless MP3 fixture");
        assert!(gapless.has_vbr_header);
        assert_eq!(gapless.sample_rate, 44_100);
        assert_eq!(gapless.total_samples, 78 * 1152);
        assert_eq!(gapless.delay, 1105);
        assert_eq!(gapless.padding, 551);
        assert_eq!(gapless.gapless_samples, 88_200);

        let duration = mp3_duration_seconds(&fixture("mp3_gapless_vbr.mp3")).unwrap();
        assert!((duration - 2.0).abs() < 1e-9, "duration={duration}");
    }

    #[test]
    fn xing_frame_count_avoids_reading_audio_payload() {
        // 只保留 ID3 + Xing 信息帧并截掉其余音频帧：只有首帧快速路径能给出完整 78 帧，
        // 说明带 Xing/Info 总帧数的 MP3 不再顺序读取整首文件。
        let data = std::fs::read(fixture("mp3_gapless_vbr.mp3")).expect("read MP3 fixture");
        let prefix = &data[..data.len().min(600)];
        let mut truncated = tempfile::NamedTempFile::new().expect("temp MP3");
        std::io::Write::write_all(&mut truncated, prefix).expect("write truncated MP3");
        let info = scan_mp3_path(truncated.path()).expect("Xing header fast path");
        assert!(info.has_vbr_header);
        assert_eq!(info.total_samples, 78 * 1152);
        assert_eq!(info.gapless_samples, 88_200);
        assert_eq!((info.delay, info.padding), (1_105, 551));
    }
}
