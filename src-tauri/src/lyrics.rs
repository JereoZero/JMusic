use chardetng::{EncodingDetector, Iso2022JpDetection, Utf8Detection};
use lofty::file::TaggedFileExt;
use lofty::probe::Probe;
use lofty::tag::ItemKey;
use std::fs;
use std::path::{Path, PathBuf};
use tracing::debug;

/// 单个歌词源的最大字节数。歌词是纯文本，1MB 已远超正常 .lrc；
/// 不设上限时，音乐目录里一个异常大的文件会直接吃掉数百 MB 内存。
pub(crate) const MAX_LYRICS_BYTES: u64 = 1024 * 1024;

#[derive(Debug, Clone, serde::Serialize)]
pub struct LyricSource {
    pub content: String,
    /// 外挂翻译文件原文（按时间戳由前端解析合并）；无翻译文件时省略字段
    #[serde(skip_serializing_if = "Option::is_none")]
    pub translation: Option<String>,
    #[serde(rename = "type")]
    pub source: String,
}

/// 外挂翻译文件候选后缀（按优先级）：`<音频同名>.trans.lrc`、`<音频同名>.zh.lrc` 等。
/// 支持常见中/英/日/韩语标签，均在同一目录下按与主歌词相同的边界校验加载。
pub(crate) const TRANSLATION_LRC_SUFFIXES: &[&str] = &[
    "trans",
    "translation",
    "bilingual",
    "zh",
    "zh-cn",
    "zh-tw",
    "zh-hans",
    "zh-hant",
    "zh_cn",
    "zh_tw",
    "cn",
    "chs",
    "cht",
    "en",
    "ja",
    "ko",
];

/// 解码 .lrc 文件字节流。
///
/// **UTF-8 优先**：去掉 BOM 后若能按 UTF-8 严格解码就直接采用。
/// chardetng 对短文本/中英混排容易误判，而 UTF-8 是当前绝大多数 .lrc 的编码——
/// 先走严格 UTF-8 可避免「本来合法却被探测成其他编码」导致整篇乱码。
/// 非 UTF-8（GBK/BIG5/Shift-JIS 等遗留编码）才交给 chardetng 探测。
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

fn decode_lrc_content(bytes: &[u8]) -> String {
    // UTF-16 必须先处理：chardetng 官方明确不检测 UTF-16，Windows 工具生成的
    // UTF-16LE .lrc 会被误判成其他单字节编码，整篇乱码。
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

/// 加载与音频同名的 .lrc 文件。
///
/// ⚠️ 安全校验：`.lrc` 路径由音频路径派生，**必须独立做边界校验**——
/// 上层只校验了音频路径，而同目录下一个名为 `xxx.lrc` 的符号链接完全可能
/// 指向音乐文件夹之外（如 `/etc/passwd`），不校验就等于开放任意文件读取。
/// 这里复用 `resolve_path_in_music_folder`（校验通过时返回 canonical 路径，
/// 顺带消除「校验→打开」的 TOCTOU 窗口）。
pub fn load_lrc_file(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<LyricSource> {
    for ext in ["lrc", "LRC"] {
        let candidate = audio_path.with_extension(ext);
        // 用 continue 而非 ?：首个候选不存在/校验失败时仍应继续尝试下一个扩展名
        let Some(safe_path) = crate::path_validator::resolve_path_in_music_folder(
            &candidate.to_string_lossy(),
            music_folder,
            secondary_targets,
        ) else {
            continue;
        };

        if let Some(mut lyrics) = load_lrc_from_path(&safe_path) {
            lyrics.translation =
                load_translation_lrc_file(audio_path, music_folder, secondary_targets);
            return Some(lyrics);
        }
    }
    None
}

/// 读取并解码单个 .lrc 文件；超大/空文件/读失败返回 None。
pub(crate) fn load_lrc_content_from_path(lrc_path: &Path) -> Option<String> {
    if let Ok(meta) = fs::metadata(lrc_path) {
        if meta.len() > MAX_LYRICS_BYTES {
            debug!(
                "Skipping oversized lrc file {:?}: {} bytes",
                lrc_path,
                meta.len()
            );
            return None;
        }
    }
    let bytes = match fs::read(lrc_path) {
        Ok(b) => b,
        Err(e) => {
            debug!("Failed to read lrc file {:?}: {}", lrc_path, e);
            return None;
        }
    };
    let content = decode_lrc_content(&bytes);

    if content.trim().is_empty() {
        return None;
    }
    Some(content)
}

fn load_lrc_from_path(lrc_path: &Path) -> Option<LyricSource> {
    let content = load_lrc_content_from_path(lrc_path)?;
    Some(LyricSource {
        content,
        translation: None,
        source: "external".to_string(),
    })
}

/// 加载与音频同目录的外挂翻译文件（如 `song.trans.lrc` / `song.zh.lrc`）。
///
/// 与主 `.lrc` 一样对每个候选路径独立做音乐文件夹边界校验，
/// 防止同目录下指向音乐文件夹外的翻译文件符号链接被读取；空文件/超大文件跳过并尝试下一候选。
fn load_translation_lrc_file(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<String> {
    let parent = audio_path.parent()?;
    let stem = audio_path.file_stem()?.to_str()?;
    for suffix in TRANSLATION_LRC_SUFFIXES {
        for ext in ["lrc", "LRC"] {
            let candidate = parent.join(format!("{stem}.{suffix}.{ext}"));
            let Some(safe_path) = crate::path_validator::resolve_path_in_music_folder(
                &candidate.to_string_lossy(),
                music_folder,
                secondary_targets,
            ) else {
                continue;
            };
            if let Some(content) = load_lrc_content_from_path(&safe_path) {
                return Some(content);
            }
        }
    }
    None
}

/// 从主音乐文件夹的持久化资料目录加载外挂歌词（最高优先级）。
///
/// 路径规则见 [`crate::library_data`]：`JlocalData/lyrics/<相对路径>.lrc`；
/// 与音频同目录 `.lrc` 一样，每个候选都独立做音乐文件夹边界校验。
fn load_library_lrc_file(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<LyricSource> {
    let primary = Path::new(music_folder);
    let library_main =
        crate::library_data::lyric_path_for_song(primary, &audio_path.to_string_lossy())?;
    let mut candidates = vec![library_main.clone()];
    candidates.push(library_main.with_extension("LRC"));
    for candidate in candidates {
        let Some(safe_path) = crate::path_validator::resolve_path_in_music_folder(
            &candidate.to_string_lossy(),
            music_folder,
            secondary_targets,
        ) else {
            continue;
        };
        if let Some(mut lyrics) = load_lrc_from_path(&safe_path) {
            lyrics.translation =
                load_library_translation_lrc_file(audio_path, music_folder, secondary_targets)
                    .or_else(|| {
                        load_translation_lrc_file(audio_path, music_folder, secondary_targets)
                    });
            return Some(lyrics);
        }
    }
    None
}

/// 从资料目录加载翻译歌词（与主歌词同目录，`<stem>.<suffix>.lrc`）。
fn load_library_translation_lrc_file(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<String> {
    let primary = Path::new(music_folder);
    let library_main =
        crate::library_data::lyric_path_for_song(primary, &audio_path.to_string_lossy())?;
    let parent = library_main.parent()?;
    let stem = library_main.file_stem()?.to_str()?;
    for suffix in TRANSLATION_LRC_SUFFIXES {
        for ext in ["lrc", "LRC"] {
            let candidate = parent.join(format!("{}.{}.{}", stem, suffix, ext));
            let Some(safe_path) = crate::path_validator::resolve_path_in_music_folder(
                &candidate.to_string_lossy(),
                music_folder,
                secondary_targets,
            ) else {
                continue;
            };
            if let Some(content) = load_lrc_content_from_path(&safe_path) {
                return Some(content);
            }
        }
    }
    None
}

/// 读取标签中的内嵌歌词文本。
///
/// lofty 0.23+ 把 ID3v2 的 `USLT` 与 Vorbis 的 `UNSYNCEDLYRICS` 映射到
/// `ItemKey::UnsyncLyrics`，而 `LYRICS` / MP4 `©lyr` 仍映射到 `ItemKey::Lyrics`；
/// 两个键都要兼容，否则升级后 MP3 内嵌歌词会静默丢失。
fn embedded_lyrics_text(tag: &lofty::tag::Tag) -> Option<&str> {
    [ItemKey::Lyrics, ItemKey::UnsyncLyrics]
        .into_iter()
        .filter_map(|key| tag.get_string(key))
        .find(|content| !content.trim().is_empty())
}

pub fn extract_embedded_lyrics(audio_path: &Path) -> Option<LyricSource> {
    let probe = match Probe::open(audio_path) {
        Ok(p) => p,
        Err(e) => {
            debug!(
                "Failed to open audio for lyrics extraction {:?}: {}",
                audio_path, e
            );
            return None;
        }
    };
    let tagged_file = match probe.read() {
        Ok(f) => f,
        Err(e) => {
            debug!("Failed to read audio tags {:?}: {}", audio_path, e);
            return None;
        }
    };

    let tag = tagged_file.primary_tag()?;
    let lyrics_content = embedded_lyrics_text(tag)?;
    if lyrics_content.len() as u64 > MAX_LYRICS_BYTES {
        debug!(
            "Skipping oversized embedded lyrics {:?}: {} bytes",
            audio_path,
            lyrics_content.len()
        );
        return None;
    }

    Some(LyricSource {
        content: lyrics_content.to_string(),
        translation: None,
        source: "embedded".to_string(),
    })
}

pub fn get_lyrics(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<LyricSource> {
    // 1. 主音乐文件夹资料目录里的外挂歌词库优先（用户 / JfixMusic 可调整，权威源）
    if let Some(library_lyrics) = load_library_lrc_file(audio_path, music_folder, secondary_targets)
    {
        return Some(library_lyrics);
    }

    // 2. 其次音频同目录 .lrc（翻译仍优先资料目录）
    if let Some(mut lrc_lyrics) = load_lrc_file(audio_path, music_folder, secondary_targets) {
        if let Some(translation) =
            load_library_translation_lrc_file(audio_path, music_folder, secondary_targets)
        {
            lrc_lyrics.translation = Some(translation);
        }
        return Some(lrc_lyrics);
    }

    // 3. 最后回退内嵌歌词（不强制提取到资料目录，只读展示）
    let mut embedded = extract_embedded_lyrics(audio_path)?;
    embedded.translation =
        load_library_translation_lrc_file(audio_path, music_folder, secondary_targets)
            .or_else(|| load_translation_lrc_file(audio_path, music_folder, secondary_targets));
    Some(embedded)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_decode_utf8_with_bom() {
        let bytes = [0xEF, 0xBB, 0xBF, b'H', b'e', b'l', b'l', b'o'];
        let decoded = decode_lrc_content(&bytes);
        assert_eq!(decoded, "Hello");
    }

    #[test]
    fn test_decode_utf8_without_bom() {
        let bytes = b"Hello World";
        let decoded = decode_lrc_content(bytes);
        assert_eq!(decoded, "Hello World");
    }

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
    fn test_decode_utf16_le_with_bom() {
        let text = "[00:01.00]你好，世界";
        let mut bytes = vec![0xFF, 0xFE];
        bytes.extend(encode_utf16(text, true));
        assert_eq!(decode_lrc_content(&bytes), text);
    }

    #[test]
    fn test_decode_utf16_be_with_bom() {
        let text = "[00:01.00]Hello 世界";
        let mut bytes = vec![0xFE, 0xFF];
        bytes.extend(encode_utf16(text, false));
        assert_eq!(decode_lrc_content(&bytes), text);
    }

    #[test]
    fn test_decode_utf16_le_without_bom() {
        // 无 BOM：LRC 时间戳与英文是 ASCII，高位字节为 0，可被 0x00 分布嗅探出
        let text = "[00:01.00]Hello\r\n[00:02.00]World";
        let bytes = encode_utf16(text, true);
        assert_eq!(decode_lrc_content(&bytes), text);
    }

    #[test]
    fn test_decode_utf8_still_preferred_over_sniff() {
        // 纯 UTF-8 文本不含 0x00，不应被 UTF-16 嗅探误伤
        let text = "[00:01.00]你好世界";
        assert_eq!(decode_lrc_content(text.as_bytes()), text);
    }

    #[test]
    fn test_decode_gbk() {
        let (encoded, _, _) =
            encoding_rs::GBK.encode("[00:01.00]\u{4F60}\u{597D}\n[00:02.00]\u{4E16}\u{754C}");
        let decoded = decode_lrc_content(&encoded);
        assert_eq!(decoded, "[00:01.00]你好\n[00:02.00]世界");
    }

    #[test]
    fn test_decode_lrc_content() {
        let lrc = "[00:00.00]First line\n[00:05.50]Second line";
        let decoded = decode_lrc_content(lrc.as_bytes());
        assert!(decoded.contains("First line"));
        assert!(decoded.contains("Second line"));
    }

    #[test]
    fn test_load_lrc_from_path_rejects_oversized_file() {
        let dir = tempfile::TempDir::new().unwrap();
        let lrc = dir.path().join("huge.lrc");
        fs::write(&lrc, vec![b'a'; MAX_LYRICS_BYTES as usize + 1]).unwrap();

        assert!(load_lrc_from_path(&lrc).is_none(), "超大歌词文件应被拒绝");
    }

    #[test]
    fn test_load_lrc_from_path_reads_normal_file() {
        let dir = tempfile::TempDir::new().unwrap();
        let lrc = dir.path().join("normal.lrc");
        fs::write(&lrc, b"[00:01.00]hello").unwrap();

        let parsed = load_lrc_from_path(&lrc).expect("正常歌词应能读取");
        assert_eq!(parsed.source, "external");
        assert!(parsed.content.contains("hello"));
    }
    fn write_song_files(
        dir: &Path,
        audio_name: &str,
        lrc: &str,
        translation: Option<(&str, &str)>,
    ) -> PathBuf {
        let audio = dir.join(audio_name);
        fs::write(&audio, b"").unwrap();
        fs::write(
            dir.join(format!(
                "{}.lrc",
                Path::new(audio_name).file_stem().unwrap().to_string_lossy()
            )),
            lrc,
        )
        .unwrap();
        if let Some((name, content)) = translation {
            fs::write(dir.join(name), content).unwrap();
        }
        audio
    }

    #[test]
    fn test_load_lrc_file_attaches_external_translation() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = write_song_files(
            dir.path(),
            "song.mp3",
            "[00:01.00]Hello\n[00:02.00]World",
            Some(("song.trans.lrc", "[00:02.00]世界\n[00:01.00]你好")),
        );
        let folder = dir.path().to_string_lossy().to_string();
        let parsed = load_lrc_file(&audio, &folder, &[]).expect("主歌词应能读取");
        assert_eq!(parsed.source, "external");
        assert_eq!(
            parsed.translation.as_deref(),
            Some("[00:02.00]世界\n[00:01.00]你好")
        );
    }

    #[test]
    fn test_load_lrc_file_prefers_trans_then_language_translation() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = write_song_files(
            dir.path(),
            "song.mp3",
            "[00:01.00]Hello",
            Some(("song.zh.lrc", "[00:01.00]你好")),
        );
        let folder = dir.path().to_string_lossy().to_string();
        let parsed = load_lrc_file(&audio, &folder, &[]).expect("主歌词应能读取");
        assert_eq!(parsed.translation.as_deref(), Some("[00:01.00]你好"));

        fs::write(dir.path().join("song.trans.lrc"), "[00:01.00]你好（trans）").unwrap();
        let parsed = load_lrc_file(&audio, &folder, &[]).expect("主歌词应能读取");
        assert_eq!(
            parsed.translation.as_deref(),
            Some("[00:01.00]你好（trans）")
        );
    }

    #[test]
    fn test_load_lrc_file_ignores_empty_translation_and_falls_back() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = write_song_files(
            dir.path(),
            "song.mp3",
            "[00:01.00]Hello",
            Some(("song.trans.lrc", "   \n")),
        );
        fs::write(dir.path().join("song.zh.lrc"), "[00:01.00]你好").unwrap();
        let folder = dir.path().to_string_lossy().to_string();
        let parsed = load_lrc_file(&audio, &folder, &[]).expect("主歌词应能读取");
        assert_eq!(parsed.translation.as_deref(), Some("[00:01.00]你好"));
    }

    #[test]
    fn test_load_lrc_file_without_translation_keeps_none() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = write_song_files(dir.path(), "song.mp3", "[00:01.00]Hello", None);
        let folder = dir.path().to_string_lossy().to_string();
        let parsed = load_lrc_file(&audio, &folder, &[]).expect("主歌词应能读取");
        assert!(parsed.translation.is_none());
    }

    #[test]
    fn test_get_lyrics_prefers_library_over_audio_sidecar_and_translation() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = write_song_files(
            dir.path(),
            "song.mp3",
            "[00:01.00]音频目录歌词",
            Some(("song.zh.lrc", "[00:01.00]音频目录翻译")),
        );
        let folder = dir.path().to_string_lossy().to_string();
        let library_main =
            crate::library_data::lyric_path_for_song(dir.path(), &audio.to_string_lossy()).unwrap();
        let library_translation = crate::library_data::translation_lyric_path_for_song(
            dir.path(),
            &audio.to_string_lossy(),
            "zh",
        )
        .unwrap();
        std::fs::create_dir_all(library_main.parent().unwrap()).unwrap();
        std::fs::write(&library_main, "[00:05.00]资料库歌词").unwrap();
        std::fs::write(&library_translation, "[00:05.00]资料库翻译").unwrap();

        let parsed = get_lyrics(&audio, &folder, &[]).expect("应读取资料库歌词");
        assert_eq!(parsed.source, "external");
        assert_eq!(parsed.content, "[00:05.00]资料库歌词");
        assert_eq!(parsed.translation.as_deref(), Some("[00:05.00]资料库翻译"));
    }

    #[test]
    fn test_get_lyrics_falls_back_to_audio_sidecar_when_library_missing() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = write_song_files(
            dir.path(),
            "song.mp3",
            "[00:01.00]音频目录歌词",
            Some(("song.trans.lrc", "[00:01.00]音频目录翻译")),
        );
        let folder = dir.path().to_string_lossy().to_string();
        let parsed = get_lyrics(&audio, &folder, &[]).expect("应回退音频目录歌词");
        assert_eq!(parsed.content, "[00:01.00]音频目录歌词");
        assert_eq!(
            parsed.translation.as_deref(),
            Some("[00:01.00]音频目录翻译")
        );
    }

    #[cfg(unix)]
    #[test]
    fn test_translation_lrc_symlink_outside_music_folder_rejected() {
        let dir = tempfile::TempDir::new().unwrap();
        let outside = tempfile::TempDir::new().unwrap();
        let audio = write_song_files(dir.path(), "song.mp3", "[00:01.00]Hello", None);
        let secret = outside.path().join("secret.lrc");
        fs::write(&secret, "[00:01.00]SECRET").unwrap();
        std::os::unix::fs::symlink(&secret, dir.path().join("song.trans.lrc")).unwrap();
        let folder = dir.path().to_string_lossy().to_string();
        let parsed = load_lrc_file(&audio, &folder, &[]).expect("主歌词应能读取");
        assert!(
            parsed.translation.is_none(),
            "越界翻译文件符号链接不应被读取"
        );
    }

    #[test]
    fn test_embedded_lyrics_accepts_lyrics_and_unsync_lyrics_keys() {
        use lofty::tag::{ItemValue, Tag, TagItem, TagType};

        let mut tag = Tag::new(TagType::VorbisComments);
        tag.push(TagItem::new(
            ItemKey::UnsyncLyrics,
            ItemValue::Text("[00:01.00]plain".to_string()),
        ));
        assert_eq!(embedded_lyrics_text(&tag), Some("[00:01.00]plain"));

        tag.push(TagItem::new(
            ItemKey::Lyrics,
            ItemValue::Text("[00:02.00]timed".to_string()),
        ));
        assert_eq!(embedded_lyrics_text(&tag), Some("[00:02.00]timed"));
    }

    #[test]
    fn test_uslt_frame_still_extracts_as_embedded_lyrics() {
        use lofty::id3::v2::{Frame, Id3v2Tag, UnsynchronizedTextFrame};
        use lofty::tag::Tag;
        use lofty::TextEncoding;

        let mut id3 = Id3v2Tag::new();
        id3.insert(Frame::UnsynchronizedText(UnsynchronizedTextFrame::new(
            TextEncoding::UTF8,
            *b"eng",
            "",
            "[00:01.00]hello",
        )));

        // lofty 0.26 将 USLT 转成 ItemKey::UnsyncLyrics，不能再只查 Lyrics。
        let tag: Tag = id3.into();
        assert_eq!(embedded_lyrics_text(&tag), Some("[00:01.00]hello"));
    }
}
