//! 共享纯文本文件解码（歌词 `.lrc`、M3U/M3U8 歌单等）。
//!
//! 规则：
//! - UTF-16（LE/BE，含 BOM 与无 BOM 嗅探）优先处理，因为 chardetng 明确不检测 UTF-16；
//! - UTF-8 BOM 去除后按严格 UTF-8 解码；
//! - 其余遗留编码（GBK/BIG5/Shift-JIS 等）交给 chardetng 探测。
//!
//! 对中文路径/歌词，UTF-8 优先可避免合法 UTF-8 被短文本探测成其他编码。

use chardetng::{EncodingDetector, Iso2022JpDetection, Utf8Detection};

/// 按 UTF-16（LE/BE）解码字节流；末尾残缺的半个码元丢弃，非法代理对替换为 U+FFFD。
fn decode_utf16(bytes: &[u8], little_endian: bool) -> String {
    let units = bytes.chunks_exact(2).map(|pair| {
        if little_endian {
            u16::from_le_bytes([pair[0], pair[1]])
        } else {
            u16::from_be_bytes([pair[0], pair[1]])
        }
    });
    char::decode_utf16(units)
        .map(|unit| unit.unwrap_or(char::REPLACEMENT_CHARACTER))
        .collect()
}

/// 嗅探**无 BOM** 的 UTF-16：ASCII 字符（时间戳、标点、英文）的高位字节为 0，
/// 因此大量 0x00 会集中在偶数位（LE）或奇数位（BE）。
/// 返回 None 表示不像 UTF-16，交给后续流程。
fn sniff_bomless_utf16(bytes: &[u8]) -> Option<String> {
    if bytes.len() < 4 || !bytes.len().is_multiple_of(2) {
        return None;
    }
    let units = bytes.len() / 2;
    let (mut even_zeros, mut odd_zeros) = (0usize, 0usize);
    for pair in bytes.chunks_exact(2) {
        if pair[0] == 0 {
            even_zeros += 1;
        }
        if pair[1] == 0 {
            odd_zeros += 1;
        }
    }
    // 纯中日韩文本几乎没有 0x00，不满足阈值，不会误判
    if odd_zeros * 10 >= units * 6 && even_zeros * 10 <= units {
        return Some(decode_utf16(bytes, true));
    }
    if even_zeros * 10 >= units * 6 && odd_zeros * 10 <= units {
        return Some(decode_utf16(bytes, false));
    }
    None
}

/// 解码纯文本文件字节流（歌词 / M3U 等）。
pub(crate) fn decode_text(bytes: &[u8]) -> String {
    // UTF-16 必须先处理：chardetng 官方明确不检测 UTF-16，Windows 工具生成的
    // UTF-16LE 文本会被误判成其他单字节编码，整篇乱码。
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return decode_utf16(rest, true);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return decode_utf16(rest, false);
    }
    if let Some(text) = sniff_bomless_utf16(bytes) {
        return text;
    }

    let body = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);

    if let Ok(text) = std::str::from_utf8(body) {
        return text.to_string();
    }

    // chardetng 1.0 起把 ISO-2022-JP 与 UTF-8 是否允许改为显式参数；旧版默认允许两者。
    let mut detector = EncodingDetector::new(Iso2022JpDetection::Allow);
    detector.feed(body, true);
    let encoding = detector.guess(None, Utf8Detection::Allow);
    let (decoded, _, _) = encoding.decode(body);
    decoded.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn encode_utf16(text: &str, little_endian: bool) -> Vec<u8> {
        let mut out = Vec::new();
        for unit in text.encode_utf16() {
            let bytes = if little_endian {
                unit.to_le_bytes()
            } else {
                unit.to_be_bytes()
            };
            out.extend_from_slice(&bytes);
        }
        out
    }

    #[test]
    fn decodes_utf8_with_and_without_bom() {
        assert_eq!(decode_text(b"\xEF\xBB\xBFHello"), "Hello");
        assert_eq!(decode_text("你好，世界".as_bytes()), "你好，世界");
    }

    #[test]
    fn decodes_utf16_with_bom() {
        let text = "C:\\音乐\\歌曲.flac";
        let mut le = vec![0xFF, 0xFE];
        le.extend(encode_utf16(text, true));
        assert_eq!(decode_text(&le), text);

        let mut be = vec![0xFE, 0xFF];
        be.extend(encode_utf16(text, false));
        assert_eq!(decode_text(&be), text);
    }

    #[test]
    fn decodes_gbk_paths() {
        let text = "C:\\音乐文件夹\\歌单\\第一首歌.flac";
        let (encoded, _, _) = encoding_rs::GBK.encode(text);
        assert_eq!(decode_text(&encoded), text);
    }

    #[test]
    fn truncated_utf16_does_not_panic() {
        // UTF-16LE BOM + "A" + 残缺的单个字节：丢弃残缺码元
        let bytes = [0xFF, 0xFE, b'A', 0x00, b'B'];
        assert_eq!(decode_text(&bytes), "A");
    }
}
