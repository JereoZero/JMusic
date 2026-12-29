//! 轻量 ADTS AAC 裸流扫描：按完整 ADTS 帧累计精确采样数。
//!
//! Symphonia 的 `AdtsReader` 只采样 4 个位置的平均帧长来估算 `n_frames`，lofty 的
//! AAC 时长也来自码率/字节估算（实测 2s 文件报 2.105s 而非 88×1024/44100=2.043356s）；
//! 两者与真实解码帧数不一致。ADTS 每帧头部已给出帧长、采样率与 raw_data_block 数量，
//! 顺序扫描即可得到与解码器输出一致的精确时长，而不读取/解码音频载荷。

use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::Path;

const ADTS_SAMPLE_RATES: [u32; 13] = [
    96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000,
    7_350,
];
const SAMPLES_PER_RAW_BLOCK: u64 = 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct AdtsScanInfo {
    pub sample_rate: u32,
    /// 完整 ADTS 帧数量；末尾不完整的帧不计入。
    pub frame_count: u64,
    /// 解码输出总采样数（每帧 1024 × raw_data_block 数，通常为 1024 / 2048）。
    pub total_samples: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct AdtsFrameHeader {
    sample_rate: u32,
    frame_len: u64,
    samples: u64,
}

fn parse_adts_header(header: &[u8; 7]) -> Option<AdtsFrameHeader> {
    // syncword 12 位全 1，layer 固定为 00。
    if header[0] != 0xff || header[1] & 0xf6 != 0xf0 {
        return None;
    }
    let sample_rate_index = usize::from((header[2] >> 2) & 0x0f);
    let sample_rate = *ADTS_SAMPLE_RATES.get(sample_rate_index)?;
    let frame_len = (u64::from(header[3] & 0x03) << 11)
        | (u64::from(header[4]) << 3)
        | u64::from(header[5] >> 5);
    // protection_absent = 0 时头部带 2 字节 CRC，共 9 字节；否则 7 字节。
    let header_len = if header[1] & 0x01 != 0 { 7 } else { 9 };
    if frame_len < header_len {
        return None;
    }
    let raw_data_blocks = u64::from(header[6] & 0x03) + 1;
    Some(AdtsFrameHeader {
        sample_rate,
        frame_len,
        samples: raw_data_blocks * SAMPLES_PER_RAW_BLOCK,
    })
}

/// 跳过 `len` 字节；数据不足返回 `false`（用于识别截断帧，不计入帧数）。
fn skip_exact<R: BufRead>(reader: &mut R, mut len: u64) -> bool {
    while len > 0 {
        let available = match reader.fill_buf() {
            Ok(available) => available,
            Err(_) => return false,
        };
        if available.is_empty() {
            return false;
        }
        let take = available
            .len()
            .min(usize::try_from(len).unwrap_or(usize::MAX));
        reader.consume(take);
        len -= take as u64;
    }
    true
}

/// 跳过文件开头可能存在的 ID3v2 标签（FFmpeg 在带封面/标签时写入）。
fn skip_leading_id3v2<R: BufRead>(reader: &mut R) -> Option<()> {
    loop {
        let skip = {
            let buf = reader.fill_buf().ok()?;
            if buf.len() < 10 || &buf[..3] != b"ID3" {
                return Some(());
            }
            if buf[6] & 0x80 != 0 || buf[7] & 0x80 != 0 || buf[8] & 0x80 != 0 || buf[9] & 0x80 != 0
            {
                return None;
            }
            let size = (u64::from(buf[6]) << 21)
                | (u64::from(buf[7]) << 14)
                | (u64::from(buf[8]) << 7)
                | u64::from(buf[9]);
            let footer_present = buf[5] & 0x10 != 0;
            10 + size + if footer_present { 10 } else { 0 }
        };
        if !skip_exact(reader, skip) {
            return None;
        }
    }
}

fn scan_adts_reader<R: BufRead>(reader: &mut R) -> Option<AdtsScanInfo> {
    skip_leading_id3v2(reader)?;
    let mut sample_rate = 0u32;
    let mut frame_count = 0u64;
    let mut total_samples = 0u64;
    loop {
        let mut header = [0u8; 7];
        match reader.read_exact(&mut header) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(_) => break,
        }
        let Some(frame) = parse_adts_header(&header) else {
            // 末尾可能是 ID3v1/APE 等标签或损坏数据；已解析的完整帧仍然有效。
            break;
        };
        if sample_rate == 0 {
            sample_rate = frame.sample_rate;
        } else if sample_rate != frame.sample_rate {
            // 裸流中途改变采样率不便于用单一采样率换算时长；停在变更处。
            break;
        }
        // 头部已读 7 字节；CRC 帧还需跳过 2 字节 CRC 与剩余载荷。
        if !skip_exact(reader, frame.frame_len - 7) {
            // 末尾帧长度不足（截断文件）：不计入，与解码器只输出完整帧保持一致。
            break;
        }
        frame_count += 1;
        total_samples = total_samples.saturating_add(frame.samples);
    }
    (frame_count > 0 && sample_rate > 0).then_some(AdtsScanInfo {
        sample_rate,
        frame_count,
        total_samples,
    })
}

/// 扫描 `path` 指向的 ADTS AAC 文件；不是 ADTS 或没有完整帧时返回 `None`。
pub(crate) fn scan_adts_path(path: &Path) -> Option<AdtsScanInfo> {
    let file = File::open(path).ok()?;
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    scan_adts_reader(&mut reader)
}

/// 用 ADTS 帧扫描结果计算精确 AAC 裸流时长（秒）。
pub(crate) fn adts_duration_seconds(path: &Path) -> Option<f64> {
    let info = scan_adts_path(path)?;
    (info.sample_rate > 0).then(|| info.total_samples as f64 / f64::from(info.sample_rate))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use std::path::PathBuf;

    fn fixture(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/audio")
            .join(name)
    }

    #[test]
    fn parses_adts_headers_with_and_without_crc() {
        // AAC-LC 44.1kHz 2ch, no CRC (protection_absent=1), frame_len=300, 1 raw block.
        let no_crc = [0xff, 0xf1, 0x50, 0x80, 0x25, 0x80, 0x00];
        let parsed = parse_adts_header(&no_crc).expect("parse no-CRC ADTS header");
        assert_eq!(parsed.sample_rate, 44_100);
        assert_eq!(parsed.samples, 1024);
        assert_eq!(parsed.frame_len, 300);

        // CRC 存在时头部为 9 字节；2 个 raw_data_block → 2048 采样。
        let with_crc = [0xff, 0xf0, 0x50, 0x80, 0x25, 0x80, 0x01];
        let parsed = parse_adts_header(&with_crc).expect("parse CRC ADTS header");
        assert_eq!(parsed.samples, 2048);
        assert_eq!(parsed.frame_len, 300);

        // layer 非 0 / 保留采样率索引 / 帧长小于头部长度 / 非同步字均拒绝。
        assert!(parse_adts_header(&[0xff, 0xf3, 0x50, 0x80, 0x25, 0x80, 0x00]).is_none());
        assert!(parse_adts_header(&[0xff, 0xf1, 0x7c, 0x80, 0x25, 0x80, 0x00]).is_none());
        assert!(parse_adts_header(&[0xff, 0xf1, 0x50, 0x80, 0x00, 0xc0, 0x00]).is_none());
        // 长度 8 的帧：无 CRC 头部（7 字节）可接受，但声明有 CRC 的 9 字节头部应拒绝。
        assert!(parse_adts_header(&[0xff, 0xf1, 0x50, 0x80, 0x01, 0x00, 0x00]).is_some());
        assert!(parse_adts_header(&[0xff, 0xf0, 0x50, 0x80, 0x01, 0x00, 0x00]).is_none());
        assert!(parse_adts_header(&[0x00, 0xf1, 0x50, 0x80, 0x25, 0x80, 0x00]).is_none());
    }

    #[test]
    fn skips_incomplete_trailing_frame_and_leading_id3v2() {
        // 两个完整帧（每帧长度 300）+ 第三个只写入头部的截断帧；前面带 10+4 字节 ID3v2。
        let mut data = Vec::new();
        data.extend_from_slice(b"ID3\x04\x00\x00\x00\x00\x00\x04");
        data.extend_from_slice(&[0u8; 4]);
        for _ in 0..2 {
            let mut frame = vec![0u8; 300];
            frame[..7].copy_from_slice(&[0xff, 0xf1, 0x50, 0x80, 0x25, 0x80, 0x00]);
            data.extend_from_slice(&frame);
        }
        // 截断帧：声明 300 字节，只提供 20 字节。
        data.extend_from_slice(&[0xff, 0xf1, 0x50, 0x80, 0x25, 0x80, 0x00]);
        data.extend_from_slice(&[0u8; 13]);

        let info = scan_adts_reader(&mut Cursor::new(data)).expect("scan synthetic ADTS");
        assert_eq!(info.sample_rate, 44_100);
        assert_eq!(info.frame_count, 2);
        assert_eq!(info.total_samples, 2048);
    }

    #[test]
    fn scans_adts_fixture_with_exact_frame_count() {
        for (file_name, expected_frames) in [("adts_2s.aac", 88u64), ("trunc_adts.aac", 3)] {
            let info = scan_adts_path(&fixture(file_name)).expect("scan ADTS fixture");
            assert_eq!(info.sample_rate, 44_100, "{file_name}");
            assert_eq!(info.frame_count, expected_frames, "{file_name}");
            assert_eq!(
                info.total_samples,
                expected_frames * 1024,
                "{file_name} total samples"
            );
            let duration = adts_duration_seconds(&fixture(file_name)).unwrap();
            let expected = expected_frames as f64 * 1024.0 / 44_100.0;
            assert!(
                (duration - expected).abs() < 1e-9,
                "{file_name} duration={duration}"
            );
        }
    }
}
