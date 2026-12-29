//! 轻量 AIFF/AIFC 头部扫描：从 COMM 块读取权威采样帧数。
//!
//! Symphonia 的 AIFF 读取器把 `SSND` 块长度（包含开头 8 字节的 offset/blockSize）
//! 直接当作音频数据长度，导致 `n_frames` 按 `SSND 长度 ÷ 每帧字节数` 计算时多出约
//! 8 字节对应的帧数（44.1kHz 立体声 24-bit 2s 文件为 88201 而不是 88200），
//! 解码到真实末尾后还会继续读取不存在的尾部数据并抛出 EOF 错误。AIFF 规范中
//! `COMM` 块的 `numSampleFrames` 才是权威帧数；这里顺序扫描块头，不读取整首音频。

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

/// 扫描 AIFF/AIFC 文件，返回 `COMM` 块声明的采样帧数。
///
/// 非 AIFF/AIFC、结构损坏、缺少 `COMM` 或 `numSampleFrames == 0` 时返回 `None`，
/// 调用方回退到 Symphonia 的默认探测结果。
pub(crate) fn scan_aiff_sample_frames(path: &Path) -> Option<u64> {
    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();

    let mut header = [0u8; 12];
    file.read_exact(&mut header).ok()?;
    if &header[0..4] != b"FORM" {
        return None;
    }
    let form_size = u64::from(u32::from_be_bytes(header[4..8].try_into().ok()?));
    let form_type = &header[8..12];
    if form_type != b"AIFF" && form_type != b"AIFC" {
        return None;
    }

    // FORM 的长度字段包含 4 字节 form type 与所有子块；文件实际截断时以实际 EOF 为止。
    let form_end = 8u64.saturating_add(form_size).min(file_len);
    let mut pos = 12u64;
    while pos.saturating_add(8) <= form_end {
        file.seek(SeekFrom::Start(pos)).ok()?;
        let mut chunk_header = [0u8; 8];
        if file.read_exact(&mut chunk_header).is_err() {
            return None;
        }
        let chunk_size = u64::from(u32::from_be_bytes(chunk_header[4..8].try_into().ok()?));
        let payload_start = pos.saturating_add(8);
        let payload_end = payload_start.saturating_add(chunk_size);

        match &chunk_header[0..4] {
            b"COMM" => {
                if chunk_size < 18 || payload_end > form_end {
                    return None;
                }
                let mut common = [0u8; 18];
                file.read_exact(&mut common).ok()?;
                let channels = u16::from_be_bytes([common[0], common[1]]);
                let sample_frames = u64::from(u32::from_be_bytes([
                    common[2], common[3], common[4], common[5],
                ]));
                if channels == 0 {
                    return None;
                }
                return (sample_frames > 0).then_some(sample_frames);
            }
            // SSND 正常位于 COMM 之后；没有 COMM 说明文件不符合规范，交给 Symphonia。
            b"SSND" => return None,
            _ => {}
        }

        // RIFF/FORM 子块按偶数字节对齐；进程位置只依赖文件头中的长度字段，不读载荷。
        let next_pos = payload_end.saturating_add(chunk_size & 1);
        if next_pos <= pos || next_pos > form_end {
            return None;
        }
        pos = next_pos;
    }
    None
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
    fn reads_comm_sample_frames_from_aiff_fixtures() {
        assert_eq!(scan_aiff_sample_frames(&fixture("pcm.aiff")), Some(2_205));
        assert_eq!(
            scan_aiff_sample_frames(&fixture("tag_aiff_text.aiff")),
            Some(4_410)
        );
    }

    #[test]
    fn rejects_non_aiff_and_truncated_headers() {
        assert_eq!(scan_aiff_sample_frames(&fixture("tag_wav_info.wav")), None);
        assert_eq!(scan_aiff_sample_frames(&fixture("pcm.caf")), None);
    }
}
