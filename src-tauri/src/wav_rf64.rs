//! RF64/BW64 WAV 支持（标准版与 Pro 共用）。
//!
//! Symphonia 的 WAV 读取器只识别 `RIFF` 且全部块长度按 u32 处理，因此 RF64/BW64
//! （`RF64`/`BW64` + `0xFFFFFFFF` + `ds64`）会直接在 `missing riff stream marker`
//! 失败。这里提供两层共享能力：
//! - `inspect_rf64`：纯 Rust 只读解析 `ds64`/`fmt `/`LIST INFO`/`data` 头，供元数据入口
//!   读取精确时长与 INFO 标签（不读取音频载荷）；
//! - `open_rf64_source`：对数据长度与 RIFF 长度能放进 u32 的 RF64 文件，提供一个只改写
//!   少量头部字段的虚拟 `MediaSource`（`RF64`→`RIFF`、ds64 长度→u32、data 长度→u32），
//!   让标准版/Pro 既有的 Symphonia WAV 解码器直接复用；超过 u32 数据长度的真超 4GiB
//!   RF64 不伪造范围，仍返回 `None`（Pro 走 FFmpeg 兜底，标准版不承诺）。

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

use symphonia::core::io::MediaSource;

const RF64_MAX_INFO_BYTES: u64 = 1024 * 1024;
const RF64_MAX_ID3_BYTES: u64 = 32 * 1024 * 1024;
const RF64_MAX_DS64_TABLE_ENTRIES: u32 = 1024;

#[derive(Debug, Clone)]
pub(crate) struct Rf64Info {
    pub(crate) file_len: u64,
    pub(crate) riff_size: u64,
    pub(crate) data_size: u64,
    pub(crate) data_size_field_offset: u64,
    pub(crate) sample_rate: Option<u32>,
    pub(crate) block_align: Option<u16>,
    pub(crate) sample_count: Option<u64>,
    /// `LIST/INFO` 原始四字符块 ID 与文本值（如 `INAM`/`IART`/`IPRD`/`ITRK`/`IPRT`）。
    pub(crate) info_tags: Vec<([u8; 4], String)>,
    /// 首个 `id3 `/`ID3 ` 块的 `(载荷偏移, 载荷长度)`；由元数据入口按需读取。
    pub(crate) id3_chunk: Option<(u64, u64)>,
}

fn le_u32(bytes: &[u8]) -> u32 {
    u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

fn le_u64(bytes: &[u8]) -> u64 {
    u64::from_le_bytes([
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
    ])
}

fn parse_info_list(payload: &[u8]) -> Vec<([u8; 4], String)> {
    let mut tags = Vec::new();
    if payload.len() < 4 || &payload[..4] != b"INFO" {
        return tags;
    }
    let mut pos = 4usize;
    while pos.saturating_add(8) <= payload.len() {
        let id = [
            payload[pos],
            payload[pos + 1],
            payload[pos + 2],
            payload[pos + 3],
        ];
        let size = le_u32(&payload[pos + 4..pos + 8]) as usize;
        pos += 8;
        let Some(end) = pos.checked_add(size) else {
            break;
        };
        if end > payload.len() {
            break;
        }
        let raw = &payload[pos..end];
        let value = String::from_utf8_lossy(raw)
            .trim_end_matches('\0')
            .trim()
            .to_string();
        if !value.is_empty() {
            tags.push((id, value));
        }
        pos = end.saturating_add(size & 1).min(payload.len());
    }
    tags
}

/// 解析 RF64/BW64 容器头部；非 RF64/BW64 或头部不完整时返回 `None`。
pub(crate) fn inspect_rf64(path: &Path) -> Option<Rf64Info> {
    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    if file_len < 12 {
        return None;
    }
    let mut header = [0u8; 12];
    file.read_exact(&mut header).ok()?;
    if !(&header[..4] == b"RF64" || &header[..4] == b"BW64") || &header[8..12] != b"WAVE" {
        return None;
    }

    // ds64 必须是 WAVE 后的第一个块。
    file.seek(SeekFrom::Start(12)).ok()?;
    let mut ds64_header = [0u8; 8];
    file.read_exact(&mut ds64_header).ok()?;
    if &ds64_header[..4] != b"ds64" {
        return None;
    }
    let ds64_size = u64::from(le_u32(&ds64_header[4..8]));
    if ds64_size < 28 {
        return None;
    }
    let mut ds64 = [0u8; 28];
    file.read_exact(&mut ds64).ok()?;
    let riff_size = le_u64(&ds64[0..8]);
    let ds64_data_size = le_u64(&ds64[8..16]);
    let ds64_sample_count = le_u64(&ds64[16..24]);
    let table_entries = le_u32(&ds64[24..28]);
    let mut ds64_table: Vec<([u8; 4], u64)> = Vec::new();
    if table_entries > 0 && table_entries <= RF64_MAX_DS64_TABLE_ENTRIES {
        let mut table = vec![0u8; table_entries as usize * 12];
        if file.read_exact(&mut table).is_ok() {
            for entry in table.chunks_exact(12) {
                ds64_table.push((
                    [entry[0], entry[1], entry[2], entry[3]],
                    le_u64(&entry[4..12]),
                ));
            }
        }
    }

    let mut sample_rate = None;
    let mut block_align = None;
    let mut info_tags = Vec::new();
    let mut id3_chunk = None;
    let mut data_size = None;
    let mut data_size_field_offset = None;

    let mut pos = 12u64;
    let mut guard = 0usize;
    while pos.saturating_add(8) <= file_len && guard < 4096 {
        guard += 1;
        file.seek(SeekFrom::Start(pos)).ok()?;
        let mut chunk_header = [0u8; 8];
        if file.read_exact(&mut chunk_header).is_err() {
            break;
        }
        let id = [
            chunk_header[0],
            chunk_header[1],
            chunk_header[2],
            chunk_header[3],
        ];
        let raw_size = u64::from(le_u32(&chunk_header[4..8]));
        let payload_pos = pos + 8;
        let effective_size = if raw_size == u64::from(u32::MAX) {
            if id == *b"data" {
                if ds64_data_size > 0 {
                    ds64_data_size
                } else {
                    ds64_table
                        .iter()
                        .find(|(chunk_id, _)| *chunk_id == id)
                        .map(|(_, size)| *size)?
                }
            } else {
                ds64_table
                    .iter()
                    .find(|(chunk_id, _)| *chunk_id == id)
                    .map(|(_, size)| *size)?
            }
        } else {
            raw_size
        };

        match &id {
            b"fmt " => {
                if effective_size < 16 || payload_pos + 16 > file_len {
                    return None;
                }
                let mut fmt = [0u8; 16];
                file.read_exact(&mut fmt).ok()?;
                let rate = le_u32(&fmt[4..8]);
                let align = u16::from_le_bytes([fmt[12], fmt[13]]);
                if rate > 0 {
                    sample_rate = Some(rate);
                }
                if align > 0 {
                    block_align = Some(align);
                }
            }
            b"LIST" => {
                if (4..=RF64_MAX_INFO_BYTES).contains(&effective_size) {
                    let available = file_len.saturating_sub(payload_pos);
                    let read_len = effective_size.min(available) as usize;
                    let mut payload = vec![0u8; read_len];
                    if file.read_exact(&mut payload).is_ok() {
                        info_tags.extend(parse_info_list(&payload));
                    }
                }
            }
            b"ID3 " | b"id3 " => {
                if id3_chunk.is_none()
                    && effective_size > 0
                    && effective_size <= RF64_MAX_ID3_BYTES
                    && effective_size <= file_len.saturating_sub(payload_pos)
                {
                    id3_chunk = Some((payload_pos, effective_size));
                }
            }
            b"data" => {
                let available = file_len.saturating_sub(payload_pos);
                data_size = Some(effective_size.min(available));
                data_size_field_offset = Some(pos + 4);
                // `id3 ` / `LIST` 块可能位于 data 之后，继续按块长跳过载荷扫描。
            }
            _ => {}
        }

        let next = payload_pos
            .saturating_add(effective_size)
            .saturating_add(effective_size & 1);
        if next <= pos {
            break;
        }
        pos = next;
    }

    let (data_size, data_size_field_offset) = (data_size?, data_size_field_offset?);
    Some(Rf64Info {
        file_len,
        riff_size,
        data_size,
        data_size_field_offset,
        sample_rate,
        block_align,
        sample_count: (ds64_sample_count > 0).then_some(ds64_sample_count),
        info_tags,
        id3_chunk,
    })
}

/// 读取 RF64 中 `id3 `/`ID3 ` 块载荷（上限 32 MiB）；仅元数据入口调用，解码打开路径不读。
pub(crate) fn read_rf64_id3_chunk(path: &Path, info: &Rf64Info) -> Option<Vec<u8>> {
    let (offset, len) = info.id3_chunk?;
    if len == 0 || len > RF64_MAX_ID3_BYTES || len > info.file_len.saturating_sub(offset) {
        return None;
    }
    let mut file = File::open(path).ok()?;
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut bytes = vec![0u8; len as usize];
    file.read_exact(&mut bytes).ok()?;
    Some(bytes)
}

/// 提供给 Symphonia 的只读虚拟源：底层仍是原文件，只在读取命中补丁区间时替换头部字节。
pub(crate) struct Rf64PatchedSource {
    file: File,
    len: u64,
    pos: u64,
    inner_pos: Option<u64>,
    /// 按偏移升序排列的 `(起始偏移, 替换字节)`；替换不改变文件长度。
    patches: Vec<(u64, Vec<u8>)>,
}

impl Rf64PatchedSource {
    fn from_info(path: &Path, info: &Rf64Info) -> Option<Self> {
        // Symphonia 的 RIFF 读取器按 u32 记录 RIFF/data 长度；超过 u32 的真超 4GiB
        // RF64 不在此伪装，交由调用方回退。
        let riff_len = info.riff_size.min(info.file_len.saturating_sub(8));
        if riff_len > u64::from(u32::MAX) || info.data_size > u64::from(u32::MAX) {
            return None;
        }
        let file = File::open(path).ok()?;
        let mut patches = vec![
            (0u64, b"RIFF".to_vec()),
            (4u64, (riff_len as u32).to_le_bytes().to_vec()),
            (
                info.data_size_field_offset,
                (info.data_size as u32).to_le_bytes().to_vec(),
            ),
        ];
        patches.sort_by_key(|(offset, _)| *offset);
        Some(Self {
            file,
            len: info.file_len,
            pos: 0,
            inner_pos: None,
            patches,
        })
    }
}

impl Read for Rf64PatchedSource {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() || self.pos >= self.len {
            return Ok(0);
        }
        let max_end = self.pos.saturating_add(buf.len() as u64).min(self.len);
        let mut written = 0usize;
        let mut cursor = self.pos;
        while written < buf.len() && cursor < max_end {
            if let Some((patch_start, patch_bytes)) = self
                .patches
                .iter()
                .find(|(start, bytes)| cursor >= *start && cursor < *start + bytes.len() as u64)
            {
                let patch_offset = (cursor - *patch_start) as usize;
                let take = (patch_bytes.len() - patch_offset)
                    .min((max_end - cursor) as usize)
                    .min(buf.len() - written);
                buf[written..written + take]
                    .copy_from_slice(&patch_bytes[patch_offset..patch_offset + take]);
                written += take;
                cursor += take as u64;
                continue;
            }
            let next_patch = self
                .patches
                .iter()
                .filter(|(start, _)| *start > cursor)
                .map(|(start, _)| *start)
                .min()
                .unwrap_or(u64::MAX);
            let normal_end = max_end.min(next_patch);
            let take = (normal_end - cursor) as usize;
            if take == 0 {
                // 下一字节即补丁起点，下一轮循环会命中补丁；避免异常状态死循环。
                break;
            }
            if self.inner_pos != Some(cursor) {
                self.file.seek(SeekFrom::Start(cursor))?;
                self.inner_pos = Some(cursor);
            }
            let read = self.file.read(&mut buf[written..written + take])?;
            if read == 0 {
                break;
            }
            written += read;
            cursor += read as u64;
            self.inner_pos = Some(cursor);
        }
        self.pos = cursor;
        Ok(written)
    }
}

impl Seek for Rf64PatchedSource {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        let target = match from {
            SeekFrom::Start(offset) => offset as i128,
            SeekFrom::Current(delta) => self.pos as i128 + i128::from(delta),
            SeekFrom::End(delta) => self.len as i128 + i128::from(delta),
        };
        if target < 0 || target > i128::from(u64::MAX) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "invalid RF64 seek target",
            ));
        }
        let target = target as u64;
        self.pos = target;
        self.inner_pos = None;
        Ok(target)
    }
}

impl MediaSource for Rf64PatchedSource {
    fn is_seekable(&self) -> bool {
        true
    }

    fn byte_len(&self) -> Option<u64> {
        Some(self.len)
    }
}

/// 若 `path` 是可被 Symphonia 处理的 RF64/BW64（长度在 u32 范围内），返回虚拟源；
/// 普通文件或超大 RF64 返回 `None`，调用方按原方式打开。
pub(crate) fn open_rf64_source(path: &Path) -> Option<Rf64PatchedSource> {
    let info = inspect_rf64(path)?;
    Rf64PatchedSource::from_info(path, &info)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(name: &str) -> std::path::PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/audio")
            .join(name)
    }

    #[test]
    fn inspects_tagged_rf64_fixture() {
        let info = inspect_rf64(&fixture("tag_rf64_info.wav")).expect("RF64 info");
        assert_eq!(info.sample_rate, Some(22_050));
        assert_eq!(info.block_align, Some(2));
        assert_eq!(info.sample_count, Some(4_410));
        assert_eq!(info.data_size, 8_820);
        assert_eq!(info.data_size_field_offset + 4, 190);
        assert_eq!(info.data_size_field_offset, 186);
        assert_eq!(info.riff_size, 9_002);
        let value = |id: &[u8; 4]| {
            info.info_tags
                .iter()
                .find_map(|(tag, text)| (tag == id).then_some(text.as_str()))
        };
        assert_eq!(value(b"INAM"), Some("测试标题"));
        assert_eq!(value(b"IART"), Some("测试歌手"));
        assert_eq!(value(b"IPRD"), Some("测试专辑"));
        assert_eq!(value(b"IPRT"), Some("3"));
        assert!(info.id3_chunk.is_none());

        let with_id3 = inspect_rf64(&fixture("tag_rf64_id3.wav")).expect("RF64 ID3 info");
        let (offset, len) = with_id3.id3_chunk.expect("RF64 id3 chunk");
        assert_eq!(len, 2_238);
        let bytes = read_rf64_id3_chunk(&fixture("tag_rf64_id3.wav"), &with_id3)
            .expect("read RF64 id3 chunk");
        assert_eq!(bytes.len() as u64, len);
        assert_eq!(&bytes[..3], b"ID3");
        assert_eq!(with_id3.data_size, 8_820);
        assert_eq!(with_id3.data_size_field_offset, 110);
        assert_eq!(with_id3.data_size_field_offset + 4, 114);
        assert!(offset + len <= with_id3.file_len);
    }

    #[test]
    fn rejects_non_rf64_and_missing_ds64() {
        assert!(inspect_rf64(&fixture("tag_wav_info.wav")).is_none());
        assert!(open_rf64_source(&fixture("pcm.aiff")).is_none());
        assert!(inspect_rf64(&fixture("trunc_adts.aac")).is_none());
    }
}
