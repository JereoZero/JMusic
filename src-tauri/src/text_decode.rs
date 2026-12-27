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

/// 给 UTF-16 解码候选文本打分：正常文本应无非法控制字符/替换符，且 UTF-16 里的
/// 换行与 ASCII（LRC 时间戳、歌单指令等）在正确端序下会解码为真实换行/ASCII，
/// 在错误端序下则变成生僻 CJK 或其他脚本字符，因此换行/ASCII 权重更高。
fn score_utf16_candidate(text: &str) -> Option<u32> {
    if text.is_empty() {
        return None;
    }
    let mut score = 0u32;
    for ch in text.chars() {
        if ch == char::REPLACEMENT_CHARACTER {
            return None;
        }
        if ch == '\n' || ch == '\r' {
            score += 10;
        } else if ch == '\t' {
            score += 2;
        } else if ch.is_control() {
            return None;
        } else if ch.is_ascii() {
            score += 2;
        } else if ('\u{4E00}'..='\u{9FFF}').contains(&ch)
            || ('\u{3000}'..='\u{303F}').contains(&ch)
            || ('\u{3040}'..='\u{30FF}').contains(&ch)
            || ('\u{AC00}'..='\u{D7AF}').contains(&ch)
            || ('\u{FF00}'..='\u{FFEF}').contains(&ch)
        {
            score += 1;
        }
    }
    Some(score)
}

/// 嗅探**无 BOM** 的 UTF-16：纯净文本（UTF-8 / GBK / Big5 等）不会含 0x00 字节，
/// 因此先以 0x00 是否存在作为候选门槛，再分别按 LE / BE 解码并比较文本得分。
/// 这样即使中文长行占比很高（ASCII 时间戳只占少数，旧版 60% 零字节阈值会漏判），
/// 也能凭时间戳/换行正确识别端序；仅含 `一` 等低字节为 0 的 CJK 文本也不会被端序反判。
/// 返回 None 表示不像 UTF-16 或无法可靠判断端序，交给后续流程。
fn sniff_bomless_utf16(bytes: &[u8]) -> Option<String> {
    if bytes.len() < 4 || !bytes.len().is_multiple_of(2) || !bytes.contains(&0) {
        return None;
    }
    let le_text = decode_utf16(bytes, true);
    let be_text = decode_utf16(bytes, false);
    let le_score = score_utf16_candidate(&le_text);
    let be_score = score_utf16_candidate(&be_text);
    match (le_score, be_score) {
        (Some(le), Some(be)) if le > be => Some(le_text),
        (Some(le), Some(be)) if be > le => Some(be_text),
        (Some(le), None) if le > 0 => Some(le_text),
        (None, Some(be)) if be > 0 => Some(be_text),
        _ => None,
    }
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
    fn decodes_bomless_utf16_chinese_lyrics_with_low_ascii_ratio() {
        // 中文长行远多于时间戳 ASCII，旧版 60% 零字节阈值会误判；LE/BE 都应正确识别
        let text = "[00:12.34]夜空中最亮的星是否知道曾仰望的人心底的孤独和叹息";
        for little_endian in [true, false] {
            let bytes = encode_utf16(text, little_endian);
            assert_eq!(decode_text(&bytes), text);
        }
    }

    #[test]
    fn decodes_bomless_utf16_when_cjk_low_bytes_are_zero() {
        // “一”的 U+4E00 在 LE 下低字节为 0x00，不能只按零字节奇偶位置判断端序
        let text = "一一一一一\n下一行";
        for little_endian in [true, false] {
            let bytes = encode_utf16(text, little_endian);
            assert_eq!(decode_text(&bytes), text);
        }
    }

    #[test]
    fn truncated_utf16_does_not_panic() {
        // UTF-16LE BOM + "A" + 残缺的单个字节：丢弃残缺码元
        let bytes = [0xFF, 0xFE, b'A', 0x00, b'B'];
        assert_eq!(decode_text(&bytes), "A");
    }
}
