//! 解析 MP4/M4A 音频轨的 edit list（`edts/elst`）与媒体时间刻度。
//!
//! FFmpeg 等编码器写出的 AAC M4A 会在 `elst` 中声明 `media_time=1024` 的编码 priming
//! 以及播放段长度；Apple CoreAudio/afconvert 写出的 AAC M4A 则可能没有 `edts/elst`，
//! 而是在 `udta/meta/ilst` 的 `iTunSMPB` 标签中记录 priming 与 padding。Symphonia 的
//! isomp4 解复用器会解析 `elst` 但未把它应用到轨道时长/裁剪，导致首部 priming 与尾部
//! 填充一起被播放；lofty 也只看到 `mdhd` 原始时长。这里只读取 `moov` 里的盒子信息，
//! 不加载 `mdat`。

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

/// 允许读入内存的 `moov` 盒子上限，防止损坏文件导致异常内存占用。
const MAX_MOOV_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Mp4AudioEdit {
    /// 首帧裁剪位置（`elst.media_time`，单位为 `media_timescale`）。
    pub media_start: u64,
    /// 可播放长度（由 `elst.segment_duration` 从电影时间刻度换算到媒体时间刻度）。
    pub playable_duration: u64,
    /// `mdhd` 声明的原始媒体时长（含 priming/padding）。
    pub media_duration: u64,
    pub media_timescale: u32,
    pub movie_timescale: u32,
}

fn be_u16(data: &[u8], offset: usize) -> Option<u16> {
    let bytes: [u8; 2] = data.get(offset..offset + 2)?.try_into().ok()?;
    Some(u16::from_be_bytes(bytes))
}

fn be_u32(data: &[u8], offset: usize) -> Option<u32> {
    let bytes: [u8; 4] = data.get(offset..offset + 4)?.try_into().ok()?;
    Some(u32::from_be_bytes(bytes))
}

fn be_i32(data: &[u8], offset: usize) -> Option<i32> {
    let bytes: [u8; 4] = data.get(offset..offset + 4)?.try_into().ok()?;
    Some(i32::from_be_bytes(bytes))
}

fn be_u64(data: &[u8], offset: usize) -> Option<u64> {
    let bytes: [u8; 8] = data.get(offset..offset + 8)?.try_into().ok()?;
    Some(u64::from_be_bytes(bytes))
}

fn be_i64(data: &[u8], offset: usize) -> Option<i64> {
    let bytes: [u8; 8] = data.get(offset..offset + 8)?.try_into().ok()?;
    Some(i64::from_be_bytes(bytes))
}

/// 遍历一个 MPEG-4 盒子容器中的直接子盒子，回调参数为 `(type, payload)`。
fn for_each_box<'a>(
    mut data: &'a [u8],
    mut visit: impl FnMut(&[u8; 4], &'a [u8]) -> Option<()>,
) -> Option<()> {
    while data.len() >= 8 {
        let size32 = be_u32(data, 0)?;
        let box_type: [u8; 4] = data.get(4..8)?.try_into().ok()?;
        let (header_len, size) = match size32 {
            0 => (8usize, data.len() as u64),
            1 => {
                let size64 = be_u64(data, 8)?;
                (16usize, size64)
            }
            other => (8usize, u64::from(other)),
        };
        let size = usize::try_from(size).ok()?;
        if size < header_len || size > data.len() {
            return None;
        }
        let payload = &data[header_len..size];
        visit(&box_type, payload)?;
        data = &data[size..];
    }
    Some(())
}

fn find_box<'a>(data: &'a [u8], target: &[u8; 4]) -> Option<&'a [u8]> {
    let mut found = None;
    for_each_box(data, |box_type, payload| {
        if box_type == target && found.is_none() {
            found = Some(payload);
        }
        Some(())
    })?;
    found
}

fn parse_mvhd_timescale(moov: &[u8]) -> Option<u32> {
    let mvhd = find_box(moov, b"mvhd")?;
    let version = *mvhd.first()?;
    // FullBox: version/flags(4) + creation/modification；v0 各 4 字节，v1 各 8 字节。
    let timescale_offset = if version == 1 { 4 + 8 + 8 } else { 4 + 4 + 4 };
    let timescale = be_u32(mvhd, timescale_offset)?;
    (timescale > 0).then_some(timescale)
}

#[derive(Debug, Clone, Copy)]
struct MdhdInfo {
    timescale: u32,
    duration: u64,
}

fn parse_mdhd(mdia: &[u8]) -> Option<MdhdInfo> {
    let mdhd = find_box(mdia, b"mdhd")?;
    let version = *mdhd.first()?;
    let (timescale, duration) = if version == 1 {
        (be_u32(mdhd, 4 + 8 + 8)?, be_u64(mdhd, 4 + 8 + 8 + 4)?)
    } else {
        (
            be_u32(mdhd, 4 + 4 + 4)?,
            u64::from(be_u32(mdhd, 4 + 4 + 4 + 4)?),
        )
    };
    (timescale > 0).then_some(MdhdInfo {
        timescale,
        duration,
    })
}

fn is_audio_handler(mdia: &[u8]) -> bool {
    let Some(hdlr) = find_box(mdia, b"hdlr") else {
        return false;
    };
    // FullBox(4) + pre_defined(4) + handler_type(4)
    hdlr.get(8..12) == Some(b"soun")
}

#[derive(Debug, Clone, Copy)]
struct ElstEntry {
    segment_duration: u64,
    media_time: i64,
    /// 16.16 定点播放速率是否恰好为 1.0。
    is_normal_rate: bool,
}

fn parse_elst_entries(payload: &[u8]) -> Option<Vec<ElstEntry>> {
    let version = *payload.first()?;
    let count = be_u32(payload, 4)? as usize;
    let entry_size = if version == 1 { 20 } else { 12 };
    let mut entries = Vec::with_capacity(count);
    let mut offset = 8usize;
    for _ in 0..count {
        let (segment_duration, media_time) = if version == 1 {
            (be_u64(payload, offset)?, be_i64(payload, offset + 8)?)
        } else {
            (
                u64::from(be_u32(payload, offset)?),
                i64::from(be_i32(payload, offset + 4)?),
            )
        };
        let rate_offset = offset + if version == 1 { 16 } else { 8 };
        let rate_integer = be_u16(payload, rate_offset)?;
        let rate_fraction = be_u16(payload, rate_offset + 2)?;
        let entry = ElstEntry {
            segment_duration,
            media_time,
            is_normal_rate: rate_integer == 1 && rate_fraction == 0,
        };
        entries.push(entry);
        offset += entry_size;
        if offset > payload.len() {
            return None;
        }
    }
    Some(entries)
}

/// `iTunSMPB` 的前四个字段：`(priming, padding, original_length)`。
fn parse_itunsmpb_fields(value: &str) -> Option<(u64, u64, Option<u64>)> {
    let mut fields = value.split_whitespace();
    let _reserved = u64::from_str_radix(fields.next()?, 16).ok()?;
    let priming = u64::from_str_radix(fields.next()?, 16).ok()?;
    let padding = u64::from_str_radix(fields.next()?, 16).ok()?;
    let original_length = fields
        .next()
        .and_then(|field| u64::from_str_radix(field, 16).ok());
    Some((priming, padding, original_length))
}

fn parse_itunsmpb_data(data: &[u8]) -> Option<(u64, u64, Option<u64>)> {
    // `data` 盒子：type/flags(4) + locale(4) + UTF-8 文本（前 4 个空白分隔字段为
    // reserved / priming / padding / original_length）。
    let text = std::str::from_utf8(data.get(8..)?).ok()?;
    parse_itunsmpb_fields(text)
}

fn parse_ilst_smpb(ilst: &[u8]) -> Option<(u64, u64, Option<u64>)> {
    let mut result = None;
    let _ = for_each_box(ilst, |_, item| {
        if result.is_none() {
            let is_smpb = find_box(item, b"name")
                .and_then(|payload| payload.get(4..))
                .is_some_and(|name| name == b"iTunSMPB");
            if is_smpb {
                result = find_box(item, b"data").and_then(parse_itunsmpb_data);
            }
        }
        Some(())
    });
    result
}

fn find_udta_smpb(parent: &[u8]) -> Option<(u64, u64, Option<u64>)> {
    let udta = find_box(parent, b"udta")?;
    let meta = find_box(udta, b"meta")?;
    // `meta` 是 FullBox，跳过 version/flags 后再找 ilst。
    let ilst = find_box(meta.get(4..)?, b"ilst")?;
    parse_ilst_smpb(ilst)
}

fn parse_trak_audio_edit(
    trak: &[u8],
    movie_timescale: u32,
    moov_smpb: Option<(u64, u64, Option<u64>)>,
) -> Option<Mp4AudioEdit> {
    let mdia = find_box(trak, b"mdia")?;
    if !is_audio_handler(mdia) {
        return None;
    }
    let mdhd = parse_mdhd(mdia)?;

    if let Some(edts) = find_box(trak, b"edts") {
        if let Some(elst) = find_box(edts, b"elst") {
            if let Some(entries) = parse_elst_entries(elst) {
                // 取首个非空、非负起点、正常速率的编辑段；空编辑（media_time=-1）不改变媒体内裁剪。
                if let Some(entry) = entries.iter().find(|entry| {
                    entry.media_time >= 0 && entry.segment_duration > 0 && entry.is_normal_rate
                }) {
                    let media_start = entry.media_time as u64;
                    if movie_timescale > 0 {
                        let numerator =
                            u128::from(entry.segment_duration) * u128::from(mdhd.timescale);
                        let denominator = u128::from(movie_timescale);
                        let rounded = (numerator + denominator / 2) / denominator;
                        if let Ok(playable_duration) = u64::try_from(rounded) {
                            return Some(Mp4AudioEdit {
                                media_start,
                                playable_duration,
                                media_duration: mdhd.duration,
                                media_timescale: mdhd.timescale,
                                movie_timescale,
                            });
                        }
                    }
                }
            }
        }
    }

    let (priming, padding, original_length) = find_udta_smpb(trak).or(moov_smpb)?;
    let playable_duration =
        itunsmpb_playable_duration(mdhd.duration, priming, padding, original_length)?;
    if priming == 0 && padding == 0 {
        return None;
    }
    Some(Mp4AudioEdit {
        media_start: priming,
        playable_duration,
        media_duration: mdhd.duration,
        media_timescale: mdhd.timescale,
        movie_timescale,
    })
}

/// 解析 `iTunSMPB` 的可播放长度：优先采用 `original_length`，前提是 `priming +
/// original_length` 不超过 `mdhd` 声明的媒体时长（否则可能读到流尾之外，或被截断文件
/// 误导）；字段缺失、为 0 或越界时退回 `mdhd.duration - priming - padding`。
fn itunsmpb_playable_duration(
    mdhd_duration: u64,
    priming: u64,
    padding: u64,
    original_length: Option<u64>,
) -> Option<u64> {
    if let Some(original) = original_length {
        if original > 0
            && priming
                .checked_add(original)
                .is_some_and(|end| end <= mdhd_duration)
        {
            return Some(original);
        }
    }
    let playable = mdhd_duration.checked_sub(priming)?.checked_sub(padding)?;
    (playable > 0).then_some(playable)
}

fn parse_moov(moov: &[u8]) -> Option<Mp4AudioEdit> {
    let movie_timescale = parse_mvhd_timescale(moov).unwrap_or(0);
    let moov_smpb = find_udta_smpb(moov);
    let mut result = None;
    for_each_box(moov, |box_type, payload| {
        if box_type == b"trak" && result.is_none() {
            result = parse_trak_audio_edit(payload, movie_timescale, moov_smpb);
        }
        Some(())
    })?;
    result
}

/// 读取文件顶层盒子并解析第一个音频轨的 edit list。找不到 `moov`/音频轨/`elst` 时返回 None。
pub(crate) fn parse_mp4_audio_edit(path: &Path) -> Option<Mp4AudioEdit> {
    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    let mut pos = 0u64;
    while pos.saturating_add(8) <= file_len {
        file.seek(SeekFrom::Start(pos)).ok()?;
        let mut header = [0u8; 16];
        file.read_exact(&mut header[..8]).ok()?;
        let size32 = u32::from_be_bytes(header[0..4].try_into().ok()?);
        let box_type: [u8; 4] = header[4..8].try_into().ok()?;
        let (header_len, size) = match size32 {
            0 => (8u64, file_len - pos),
            1 => {
                file.read_exact(&mut header[8..16]).ok()?;
                (16u64, u64::from_be_bytes(header[8..16].try_into().ok()?))
            }
            other => (8u64, u64::from(other)),
        };
        if size < header_len || pos.checked_add(size)? > file_len {
            return None;
        }
        if &box_type == b"moov" {
            let payload_len = size - header_len;
            if payload_len > MAX_MOOV_BYTES {
                return None;
            }
            let mut payload = vec![0u8; usize::try_from(payload_len).ok()?];
            file.read_exact(&mut payload).ok()?;
            return parse_moov(&payload);
        }
        pos += size;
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
    fn parses_existing_aac_fixture_edit_list() {
        let edit = parse_mp4_audio_edit(&fixture("aac.m4a")).expect("aac.m4a edit list");
        assert_eq!(edit.media_start, 1024);
        assert_eq!(edit.playable_duration, 4410);
        assert_eq!(edit.media_duration, 5434);
        assert_eq!(edit.media_timescale, 22_050);
        assert_eq!(edit.movie_timescale, 1000);
    }

    #[test]
    fn parses_itunsmpb_and_apple_aac_fixture() {
        assert_eq!(
            parse_itunsmpb_fields(" 00000000 00000840 000000C0 0000000000017700 00000000 00000000"),
            Some((2112, 192, Some(96_000)))
        );
        assert_eq!(
            parse_itunsmpb_fields("00000000 00000840 000000C0"),
            Some((2112, 192, None))
        );
        assert_eq!(parse_itunsmpb_fields("00000000 00000840"), None);

        let edit = parse_mp4_audio_edit(&fixture("aac_apple_gapless_48.m4a"))
            .expect("Apple AAC iTunSMPB gapless info");
        assert_eq!(edit.media_start, 2112);
        assert_eq!(edit.playable_duration, 96_000);
        assert_eq!(edit.media_duration, 98_304);
        assert_eq!(edit.media_timescale, 48_000);
    }

    #[test]
    fn itunsmpb_original_length_wins_only_within_mdhd_bounds() {
        // mdhd 比 original_length + priming + padding 更长：以 original_length 为准。
        assert_eq!(
            itunsmpb_playable_duration(120_000, 2112, 192, Some(96_000)),
            Some(96_000)
        );
        // mdhd 与原始长度不一致且容不下 priming + original_length：不信任 original_length，
        // 退回减法兜底。
        assert_eq!(
            itunsmpb_playable_duration(98_000, 2112, 192, Some(96_000)),
            Some(95_696)
        );
        // 字段缺失或为 0 时退回减法。
        assert_eq!(
            itunsmpb_playable_duration(98_304, 2112, 192, None),
            Some(96_000)
        );
        assert_eq!(
            itunsmpb_playable_duration(98_304, 2112, 192, Some(0)),
            Some(96_000)
        );
        // 越界后减法仍下溢或结果为 0：整体视为无有效 gapless 信息。
        assert_eq!(
            itunsmpb_playable_duration(2_000, 2112, 192, Some(96_000)),
            None
        );
        assert_eq!(
            itunsmpb_playable_duration(2_304, 2112, 192, Some(96_000)),
            None
        );
    }

    #[test]
    fn parses_gapless_aac_fixture_edit_list() {
        let edit = parse_mp4_audio_edit(&fixture("m4a_aac_gapless.m4a"))
            .expect("m4a_aac_gapless.m4a edit list");
        assert_eq!(edit.media_start, 1024);
        assert_eq!(edit.playable_duration, 88_200);
        assert_eq!(edit.media_duration, 90_112);
        assert_eq!(edit.media_timescale, 44_100);
        assert_eq!(edit.movie_timescale, 44_100);
    }
}
