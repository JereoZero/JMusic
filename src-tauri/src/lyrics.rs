use lofty::file::TaggedFileExt;
use lofty::probe::Probe;
use lofty::tag::ItemKey;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tracing::{debug, warn};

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
    /// 来源细分类：library = JlocalData/lyrics（最高优先级）、sidecar = 音频同目录 .lrc、embedded = 内嵌歌词
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    /// 外挂歌词文件路径（用于排查实际生效来源）；内嵌歌词省略
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_path: Option<String>,
    /// 歌词因超过大小上限等原因未加载时的可见提示；正常歌词省略字段
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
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

/// 解码 .lrc 文件字节流（复用共享纯文本文件解码）。
fn decode_lrc_content(bytes: &[u8]) -> String {
    crate::text_decode::decode_text(bytes)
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
            warn!(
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
    load_lrc_from_path_with_origin(lrc_path, "sidecar")
}

fn load_lrc_from_path_with_origin(lrc_path: &Path, origin: &str) -> Option<LyricSource> {
    let content = load_lrc_content_from_path(lrc_path)?;
    Some(LyricSource {
        content,
        translation: None,
        source: "external".to_string(),
        origin: Some(origin.to_string()),
        source_path: Some(lrc_path.to_string_lossy().to_string()),
        notice: None,
    })
}

/// 单个目录内的歌词文件索引：一次 `read_dir` 收集文件名，供扫描与播放链路快速排查
/// 主歌词 / 翻译侧车候选，避免对 17 个翻译后缀 × 大小写扩展名反复 `canonicalize`/stat。
/// 仍只把找到的真实路径交给 `resolve_path_in_music_folder` 做边界校验，不改变安全口径。
#[derive(Debug, Default)]
pub(crate) struct LrcDirIndex {
    exact: HashMap<String, PathBuf>,
    lower: HashMap<String, Vec<PathBuf>>,
}

impl LrcDirIndex {
    pub(crate) fn read(parent: &Path) -> Self {
        let mut index = Self::default();
        let Ok(entries) = fs::read_dir(parent) else {
            return index;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            index.insert_name(&name, entry.path());
        }
        index
    }

    pub(crate) fn insert_path(&mut self, path: &Path) {
        if let Some(name) = path.file_name() {
            self.insert_name(&name.to_string_lossy(), path.to_path_buf());
        }
    }

    fn insert_name(&mut self, name: &str, path: PathBuf) {
        self.exact.insert(name.to_string(), path.clone());
        let lower = name.to_lowercase();
        let bucket = self.lower.entry(lower).or_default();
        if !bucket.contains(&path) {
            bucket.push(path);
        }
    }

    pub(crate) fn contains_name(&self, name: &str) -> bool {
        self.exact.contains_key(name) || self.lower.contains_key(&name.to_lowercase())
    }

    /// 按候选名顺序返回实际存在的路径（大小写不一致时回退到小写索引，兼容 macOS/Windows）。
    pub(crate) fn find_paths(&self, names: &[String]) -> Vec<PathBuf> {
        let mut paths = Vec::new();
        for name in names {
            if let Some(path) = self.exact.get(name) {
                if !paths.contains(path) {
                    paths.push(path.clone());
                }
            } else if let Some(bucket) = self.lower.get(&name.to_lowercase()) {
                for path in bucket {
                    if !paths.contains(path) {
                        paths.push(path.clone());
                    }
                }
            }
        }
        paths
    }
}

/// 主歌词 / 指定翻译后缀的候选文件名（顺序与历史探测一致：`.lrc` 优先于 `.LRC`）。
pub(crate) fn lrc_candidate_names(stem: &str, suffix: Option<&str>) -> Vec<String> {
    let base = match suffix {
        Some(suffix) => format!("{stem}.{suffix}"),
        None => stem.to_string(),
    };
    vec![format!("{base}.lrc"), format!("{base}.LRC")]
}

/// 全部翻译后缀候选文件名（按 `TRANSLATION_LRC_SUFFIXES` 优先级展开）。
pub(crate) fn translation_lrc_candidate_names(stem: &str) -> Vec<String> {
    let mut names = Vec::with_capacity(TRANSLATION_LRC_SUFFIXES.len() * 2);
    for suffix in TRANSLATION_LRC_SUFFIXES {
        names.extend(lrc_candidate_names(stem, Some(suffix)));
    }
    names
}

/// 音频同目录外挂翻译文件的全部安全候选路径（按后缀优先级）。
fn sidecar_translation_lrc_paths(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Vec<PathBuf> {
    let Some(parent) = audio_path.parent() else {
        return Vec::new();
    };
    let Some(stem) = audio_path.file_stem().and_then(|s| s.to_str()) else {
        return Vec::new();
    };
    let index = LrcDirIndex::read(parent);
    let candidates = index.find_paths(&translation_lrc_candidate_names(stem));
    candidates
        .iter()
        .filter_map(|candidate| {
            crate::path_validator::resolve_path_in_music_folder(
                &candidate.to_string_lossy(),
                music_folder,
                secondary_targets,
            )
        })
        .collect()
}

/// 资料目录外挂翻译文件的全部安全候选路径（按后缀优先级）。
fn library_translation_lrc_paths(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Vec<PathBuf> {
    let primary = Path::new(music_folder);
    let Some(library_main) =
        crate::library_data::lyric_path_for_song(primary, &audio_path.to_string_lossy())
    else {
        return Vec::new();
    };
    let Some(parent) = library_main.parent() else {
        return Vec::new();
    };
    let Some(stem) = library_main.file_stem().and_then(|s| s.to_str()) else {
        return Vec::new();
    };
    let index = LrcDirIndex::read(parent);
    let candidates = index.find_paths(&translation_lrc_candidate_names(stem));
    candidates
        .iter()
        .filter_map(|candidate| {
            crate::path_validator::resolve_path_in_music_folder(
                &candidate.to_string_lossy(),
                music_folder,
                secondary_targets,
            )
        })
        .collect()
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
    sidecar_translation_lrc_paths(audio_path, music_folder, secondary_targets)
        .iter()
        .find_map(|path| load_lrc_content_from_path(path))
}

fn load_translation_lrc_source(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<LyricSource> {
    sidecar_translation_lrc_paths(audio_path, music_folder, secondary_targets)
        .iter()
        .find_map(|path| load_lrc_from_path_with_origin(path, "sidecar"))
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
        if let Some(mut lyrics) = load_lrc_from_path_with_origin(&safe_path, "library") {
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
    library_translation_lrc_paths(audio_path, music_folder, secondary_targets)
        .iter()
        .find_map(|path| load_lrc_content_from_path(path))
}

fn load_library_translation_lrc_source(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<LyricSource> {
    library_translation_lrc_paths(audio_path, music_folder, secondary_targets)
        .iter()
        .find_map(|path| load_lrc_from_path_with_origin(path, "library"))
}

/// 读取通用标签键中的内嵌歌词文本。
///
/// lofty 0.23+ 把 ID3v2 的 `USLT` 与 Vorbis 的 `UNSYNCEDLYRICS` 映射到
/// `ItemKey::UnsyncLyrics`，而 `LYRICS` / MP4 `©lyr` 仍映射到 `ItemKey::Lyrics`；
/// 两个键都要兼容，否则升级后 MP3 内嵌歌词会静默丢失。
/// 同一标签可能存在多条文本（如多语言 USLT），逐条取首个非空值。
fn embedded_lyrics_text(tag: &lofty::tag::Tag) -> Option<String> {
    [ItemKey::Lyrics, ItemKey::UnsyncLyrics]
        .into_iter()
        .find_map(|key| {
            tag.get_strings(key)
                .find(|content| !content.trim().is_empty())
                .map(str::to_string)
        })
}

/// 判断 TXXX 的描述是否约定俗成为歌词字段（如 `TXXX:LYRICS`）。
fn is_lyrics_txxx_description(description: &str) -> bool {
    let normalized: String = description
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_uppercase())
        .collect();
    matches!(
        normalized.as_str(),
        "LYRICS" | "LYRIC" | "LRC" | "UNSYNCEDLYRICS" | "UNSYNCHRONIZEDLYRICS"
    )
}

/// 将 ID3v2 `SYLT` 帧转换为前端可解析的 LRC 文本。
///
/// 仅接受毫秒时间戳的歌词帧；MPEG 帧单位依赖音频帧长，无法在脱离音频属性的
/// 情况下可靠换算，跳过以免时间轴错位。
fn sylt_frame_to_lrc(data: &[u8]) -> Option<String> {
    use lofty::config::ParsingMode;
    use lofty::id3::v2::{FrameFlags, SyncTextContentType, SynchronizedTextFrame, TimestampFormat};

    let frame =
        match SynchronizedTextFrame::parse(data, ParsingMode::Relaxed, FrameFlags::default()) {
            Ok(frame) => frame,
            Err(e) => {
                debug!("Failed to parse SYLT frame: {}", e);
                return None;
            }
        };
    if frame.content_type != SyncTextContentType::Lyrics {
        return None;
    }
    if frame.timestamp_format != TimestampFormat::MS {
        debug!("Skipping SYLT frame with non-millisecond timestamps");
        return None;
    }

    let mut lines = Vec::with_capacity(frame.content.len());
    for (time_ms, text) in frame.content {
        let text = text.replace(['\r', '\n'], " ");
        let text = text.trim();
        if text.is_empty() {
            continue;
        }
        let minutes = time_ms / 60_000;
        let seconds = (time_ms % 60_000) / 1_000;
        let millis = time_ms % 1_000;
        lines.push(format!(
            "[{:02}:{:02}.{:03}]{}",
            minutes, seconds, millis, text
        ));
    }
    (!lines.is_empty()).then(|| lines.join("\n"))
}

/// 通用 `Tag` 转换时会丢弃部分 ID3v2 专属帧（`SYLT`、`TXXX` 等），
/// lofty 默认在 Tag 的 companion tag 中保留了原始剩余帧；借助转回
/// `Id3v2Tag` 取回它们，按 TXXX:LYRICS、USLT、SYLT 的顺序兜底提取。
fn embedded_id3v2_lyrics_text(tag: &lofty::tag::Tag) -> Option<String> {
    use lofty::id3::v2::Frame;
    use lofty::tag::TagType;

    if tag.tag_type() != TagType::Id3v2 {
        return None;
    }
    let id3 = lofty::id3::v2::Id3v2Tag::from(tag.clone());
    let mut txxx_lyrics = None;
    let mut uslt_lyrics = None;
    let mut sylt_lyrics = None;

    for frame in &id3 {
        match frame {
            Frame::UserText(frame)
                if is_lyrics_txxx_description(&frame.description)
                    && !frame.content.trim().is_empty() =>
            {
                if txxx_lyrics.is_none() {
                    txxx_lyrics = Some(frame.content.to_string());
                }
            }
            Frame::UnsynchronizedText(frame) => {
                if uslt_lyrics.is_none() && !frame.content.trim().is_empty() {
                    uslt_lyrics = Some(frame.content.to_string());
                }
            }
            Frame::Binary(frame) if frame.id().as_str() == "SYLT" => {
                if sylt_lyrics.is_none() {
                    sylt_lyrics = sylt_frame_to_lrc(&frame.as_bytes());
                }
            }
            _ => {}
        }
    }

    txxx_lyrics.or(uslt_lyrics).or(sylt_lyrics)
}

/// 单个标签内的内嵌歌词：先查通用键，再查 ID3v2 专属帧。
fn embedded_lyrics_from_tag(tag: &lofty::tag::Tag) -> Option<String> {
    embedded_lyrics_text(tag).or_else(|| embedded_id3v2_lyrics_text(tag))
}

/// 优先读取主标签，主标签没有歌词时再扫描其余标签（如 MP3 同时带 ID3v2 与 APE 标签）。
fn embedded_lyrics_from_tags(
    primary: Option<&lofty::tag::Tag>,
    tags: &[lofty::tag::Tag],
) -> Option<String> {
    primary
        .into_iter()
        .chain(tags.iter())
        .find_map(embedded_lyrics_from_tag)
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

    let lyrics_content = embedded_lyrics_from_tags(tagged_file.primary_tag(), tagged_file.tags())?;
    if lyrics_content.len() as u64 > MAX_LYRICS_BYTES {
        warn!(
            "Skipping oversized embedded lyrics {:?}: {} bytes",
            audio_path,
            lyrics_content.len()
        );
        return None;
    }

    Some(LyricSource {
        content: lyrics_content,
        translation: None,
        source: "embedded".to_string(),
        origin: Some("embedded".to_string()),
        source_path: None,
        notice: None,
    })
}

/// 外挂文件存在且超过歌词大小上限时返回其字节数。
fn oversized_lyrics_file_bytes(path: &Path) -> Option<u64> {
    let meta = fs::metadata(path).ok()?;
    (meta.len() > MAX_LYRICS_BYTES).then_some(meta.len())
}

/// 内嵌歌词超过大小上限时返回其字节数。
fn oversized_embedded_lyrics_bytes(audio_path: &Path) -> Option<u64> {
    let probe = Probe::open(audio_path).ok()?;
    let tagged_file = probe.read().ok()?;
    let content = embedded_lyrics_from_tags(tagged_file.primary_tag(), tagged_file.tags())?;
    let bytes = content.len() as u64;
    (bytes > MAX_LYRICS_BYTES).then_some(bytes)
}

/// 所有歌词源都未命中时，检查是否有因超过上限被跳过的歌词，避免静默显示「无歌词」。
fn oversized_lyrics_notice(
    audio_path: &Path,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<String> {
    let primary = Path::new(music_folder);
    if let Some(library_main) =
        crate::library_data::lyric_path_for_song(primary, &audio_path.to_string_lossy())
    {
        for candidate in [library_main.clone(), library_main.with_extension("LRC")] {
            let Some(safe_path) = crate::path_validator::resolve_path_in_music_folder(
                &candidate.to_string_lossy(),
                music_folder,
                secondary_targets,
            ) else {
                continue;
            };
            if let Some(bytes) = oversized_lyrics_file_bytes(&safe_path) {
                return Some(format!(
                    "JlocalData 歌词文件超过 1 MB 上限（{} 字节），已跳过",
                    bytes
                ));
            }
        }
    }
    for ext in ["lrc", "LRC"] {
        let candidate = audio_path.with_extension(ext);
        let Some(safe_path) = crate::path_validator::resolve_path_in_music_folder(
            &candidate.to_string_lossy(),
            music_folder,
            secondary_targets,
        ) else {
            continue;
        };
        if let Some(bytes) = oversized_lyrics_file_bytes(&safe_path) {
            return Some(format!(
                "同目录外挂歌词超过 1 MB 上限（{} 字节），已跳过",
                bytes
            ));
        }
    }
    if let Some(bytes) = oversized_embedded_lyrics_bytes(audio_path) {
        return Some(format!("内嵌歌词超过 1 MB 上限（{} 字节），已跳过", bytes));
    }
    // 仅有翻译后缀文件时也会作为主歌词兜底，超限同样应给出提示
    if let Some(bytes) = library_translation_lrc_paths(audio_path, music_folder, secondary_targets)
        .iter()
        .find_map(|path| oversized_lyrics_file_bytes(path))
    {
        return Some(format!(
            "JlocalData 翻译后缀歌词超过 1 MB 上限（{} 字节），已跳过",
            bytes
        ));
    }
    if let Some(bytes) = sidecar_translation_lrc_paths(audio_path, music_folder, secondary_targets)
        .iter()
        .find_map(|path| oversized_lyrics_file_bytes(path))
    {
        return Some(format!(
            "同目录翻译后缀歌词超过 1 MB 上限（{} 字节），已跳过",
            bytes
        ));
    }
    None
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
    if let Some(mut embedded) = extract_embedded_lyrics(audio_path) {
        embedded.translation =
            load_library_translation_lrc_file(audio_path, music_folder, secondary_targets)
                .or_else(|| load_translation_lrc_file(audio_path, music_folder, secondary_targets));
        return Some(embedded);
    }

    // 4. 仍无歌词时，仅有翻译后缀 .lrc（如 song.zh.lrc）也作为主歌词兜底，避免已有歌词却显示无歌词
    if let Some(mut translation_as_main) =
        load_library_translation_lrc_source(audio_path, music_folder, secondary_targets)
            .or_else(|| load_translation_lrc_source(audio_path, music_folder, secondary_targets))
    {
        translation_as_main.translation = None;
        return Some(translation_as_main);
    }

    // 5. 所有来源均未命中时，若某个歌词源因超过大小上限被跳过，返回可见提示而非静默无歌词
    oversized_lyrics_notice(audio_path, music_folder, secondary_targets).map(|notice| LyricSource {
        content: String::new(),
        translation: None,
        source: "none".to_string(),
        origin: None,
        source_path: None,
        notice: Some(notice),
    })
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
        assert_eq!(parsed.origin.as_deref(), Some("sidecar"));
        assert!(parsed
            .source_path
            .as_deref()
            .unwrap_or_default()
            .ends_with("normal.lrc"));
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
        assert_eq!(parsed.origin.as_deref(), Some("library"));
        assert!(parsed
            .source_path
            .as_deref()
            .unwrap_or_default()
            .replace('\\', "/")
            .ends_with("JlocalData/lyrics/song.lrc"));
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
        assert_eq!(parsed.origin.as_deref(), Some("sidecar"));
        assert!(parsed
            .source_path
            .as_deref()
            .unwrap_or_default()
            .ends_with("song.lrc"));
        assert_eq!(parsed.content, "[00:01.00]音频目录歌词");
        assert_eq!(
            parsed.translation.as_deref(),
            Some("[00:01.00]音频目录翻译")
        );
    }

    #[test]
    fn test_get_lyrics_falls_back_to_library_translation_as_main() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = dir.path().join("song.mp3");
        fs::write(&audio, b"").unwrap();
        let library_translation = crate::library_data::translation_lyric_path_for_song(
            dir.path(),
            &audio.to_string_lossy(),
            "zh",
        )
        .unwrap();
        fs::create_dir_all(library_translation.parent().unwrap()).unwrap();
        fs::write(&library_translation, "[00:01.00]仅资料库翻译歌词").unwrap();
        let folder = dir.path().to_string_lossy().to_string();

        let parsed = get_lyrics(&audio, &folder, &[]).expect("仅有翻译后缀文件时应作为主歌词兜底");
        assert_eq!(parsed.source, "external");
        assert_eq!(parsed.origin.as_deref(), Some("library"));
        assert!(parsed
            .source_path
            .as_deref()
            .unwrap_or_default()
            .replace('\\', "/")
            .ends_with("JlocalData/lyrics/song.zh.lrc"));
        assert_eq!(parsed.content, "[00:01.00]仅资料库翻译歌词");
        assert!(parsed.translation.is_none());
    }

    #[test]
    fn test_get_lyrics_falls_back_to_sidecar_translation_as_main() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = dir.path().join("song.mp3");
        fs::write(&audio, b"").unwrap();
        fs::write(
            dir.path().join("song.trans.lrc"),
            "[00:01.00]仅同目录翻译歌词",
        )
        .unwrap();
        let folder = dir.path().to_string_lossy().to_string();

        let parsed =
            get_lyrics(&audio, &folder, &[]).expect("仅有同目录翻译文件时应作为主歌词兜底");
        assert_eq!(parsed.source, "external");
        assert_eq!(parsed.origin.as_deref(), Some("sidecar"));
        assert!(parsed
            .source_path
            .as_deref()
            .unwrap_or_default()
            .ends_with("song.trans.lrc"));
        assert_eq!(parsed.content, "[00:01.00]仅同目录翻译歌词");
        assert!(parsed.translation.is_none());
    }

    #[test]
    fn test_get_lyrics_prefers_library_translation_over_sidecar_translation() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = dir.path().join("song.mp3");
        fs::write(&audio, b"").unwrap();
        fs::write(dir.path().join("song.trans.lrc"), "[00:01.00]同目录兜底").unwrap();
        let library_translation = crate::library_data::translation_lyric_path_for_song(
            dir.path(),
            &audio.to_string_lossy(),
            "zh",
        )
        .unwrap();
        fs::create_dir_all(library_translation.parent().unwrap()).unwrap();
        fs::write(&library_translation, "[00:01.00]资料库兜底").unwrap();
        let folder = dir.path().to_string_lossy().to_string();

        let parsed = get_lyrics(&audio, &folder, &[]).expect("资料库翻译兜底应优先");
        assert_eq!(parsed.origin.as_deref(), Some("library"));
        assert_eq!(parsed.content, "[00:01.00]资料库兜底");
    }

    #[test]
    fn test_get_lyrics_returns_notice_for_oversized_translation_fallback() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = dir.path().join("song.mp3");
        fs::write(&audio, b"").unwrap();
        fs::write(
            dir.path().join("song.zh.lrc"),
            vec![b'a'; MAX_LYRICS_BYTES as usize + 1],
        )
        .unwrap();
        let folder = dir.path().to_string_lossy().to_string();

        let parsed = get_lyrics(&audio, &folder, &[]).expect("超大兜底翻译应返回提示对象");
        assert_eq!(parsed.source, "none");
        assert!(parsed
            .notice
            .as_deref()
            .unwrap_or_default()
            .contains("同目录翻译后缀歌词超过 1 MB 上限"));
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
        assert_eq!(
            embedded_lyrics_text(&tag).as_deref(),
            Some("[00:01.00]plain")
        );

        tag.push(TagItem::new(
            ItemKey::Lyrics,
            ItemValue::Text("[00:02.00]timed".to_string()),
        ));
        assert_eq!(
            embedded_lyrics_text(&tag).as_deref(),
            Some("[00:02.00]timed")
        );
    }

    #[test]
    fn test_get_lyrics_returns_notice_for_oversized_sidecar() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = dir.path().join("song.mp3");
        fs::write(&audio, b"").unwrap();
        fs::write(
            dir.path().join("song.lrc"),
            vec![b'a'; MAX_LYRICS_BYTES as usize + 1],
        )
        .unwrap();
        let folder = dir.path().to_string_lossy().to_string();

        let parsed = get_lyrics(&audio, &folder, &[]).expect("超大歌词应返回可见提示对象");
        assert_eq!(parsed.source, "none");
        assert!(parsed.content.is_empty());
        assert_eq!(
            parsed.notice.as_deref(),
            Some("同目录外挂歌词超过 1 MB 上限（1048577 字节），已跳过")
        );
    }

    #[test]
    fn test_get_lyrics_returns_notice_for_oversized_library_lyrics() {
        let dir = tempfile::TempDir::new().unwrap();
        let audio = dir.path().join("song.mp3");
        fs::write(&audio, b"").unwrap();
        let library_main =
            crate::library_data::lyric_path_for_song(dir.path(), &audio.to_string_lossy()).unwrap();
        fs::create_dir_all(library_main.parent().unwrap()).unwrap();
        fs::write(&library_main, vec![b'a'; MAX_LYRICS_BYTES as usize + 1]).unwrap();
        let folder = dir.path().to_string_lossy().to_string();

        let parsed = get_lyrics(&audio, &folder, &[]).expect("超大资料库歌词应返回可见提示对象");
        assert_eq!(parsed.source, "none");
        assert!(parsed
            .notice
            .as_deref()
            .unwrap_or_default()
            .contains("JlocalData 歌词文件超过 1 MB 上限"));
    }

    #[test]
    fn test_embedded_lyrics_scans_secondary_tags_when_primary_lacks_lyrics() {
        use lofty::tag::{ItemValue, Tag, TagItem, TagType};

        let mut primary = Tag::new(TagType::Id3v2);
        primary.push(TagItem::new(
            ItemKey::TrackTitle,
            ItemValue::Text("No lyrics here".to_string()),
        ));
        let mut secondary = Tag::new(TagType::VorbisComments);
        secondary.push(TagItem::new(
            ItemKey::Lyrics,
            ItemValue::Text("[00:01.00]secondary tag lyrics".to_string()),
        ));
        let tags = [primary, secondary];
        assert_eq!(
            embedded_lyrics_from_tags(Some(&tags[0]), &tags).as_deref(),
            Some("[00:01.00]secondary tag lyrics")
        );
        // 主标签自身没有可读标签时，仍应从非主标签里找到歌词
        assert_eq!(
            embedded_lyrics_from_tags(None, &tags).as_deref(),
            Some("[00:01.00]secondary tag lyrics")
        );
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
        assert_eq!(
            embedded_lyrics_text(&tag).as_deref(),
            Some("[00:01.00]hello")
        );
    }

    #[test]
    fn test_txxx_lyrics_frame_extracts_as_embedded_lyrics() {
        use lofty::id3::v2::{ExtendedTextFrame, Frame, Id3v2Tag};
        use lofty::tag::Tag;
        use lofty::TextEncoding;

        let mut id3 = Id3v2Tag::new();
        id3.insert(Frame::UserText(ExtendedTextFrame::new(
            TextEncoding::UTF8,
            "LYRICS",
            "[00:01.00]TXXX 歌词",
        )));

        // 模拟从文件读取后 lofty 生成的通用 Tag：TXXX 保留在 companion tag 中
        let tag: Tag = id3.into();
        assert!(tag.has_format_specific_items());
        assert_eq!(
            embedded_lyrics_from_tag(&tag).as_deref(),
            Some("[00:01.00]TXXX 歌词")
        );
    }

    #[test]
    fn test_sylt_lyrics_frame_extracts_as_lrc_embedded_lyrics() {
        use lofty::config::WriteOptions;
        use lofty::id3::v2::{
            BinaryFrame, Frame, FrameId, Id3v2Tag, SyncTextContentType, SynchronizedTextFrame,
            TimestampFormat,
        };
        use lofty::tag::Tag;
        use lofty::TextEncoding;
        use std::borrow::Cow;

        let sylt = SynchronizedTextFrame::new(
            TextEncoding::UTF8,
            *b"eng",
            TimestampFormat::MS,
            SyncTextContentType::Lyrics,
            None,
            vec![
                (1_500, "第一行\n折行".to_string()),
                (62_045, "第二行".to_string()),
            ],
        );
        let data = sylt.as_bytes(WriteOptions::default()).unwrap();
        let mut id3 = Id3v2Tag::new();
        id3.insert(Frame::Binary(BinaryFrame::new(
            FrameId::Valid(Cow::Borrowed("SYLT")),
            data,
        )));

        let tag: Tag = id3.into();
        assert_eq!(
            embedded_lyrics_from_tag(&tag).as_deref(),
            Some("[00:01.500]第一行 折行\n[01:02.045]第二行")
        );
    }

    fn write_minimal_wav(path: &Path) {
        let mut wav = Vec::new();
        let data_len = 2u32;
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&(36 + data_len).to_le_bytes());
        wav.extend_from_slice(b"WAVE");
        wav.extend_from_slice(b"fmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&44_100u32.to_le_bytes());
        wav.extend_from_slice(&(44_100u32 * 2).to_le_bytes());
        wav.extend_from_slice(&2u16.to_le_bytes());
        wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&data_len.to_le_bytes());
        wav.extend_from_slice(&[0u8; 2]);
        fs::write(path, wav).unwrap();
    }

    #[test]
    fn test_txxx_lyrics_roundtrip_through_audio_file() {
        use lofty::config::WriteOptions;
        use lofty::file::{AudioFile, TaggedFileExt};
        use lofty::id3::v2::{ExtendedTextFrame, Frame, Id3v2Tag};
        use lofty::tag::Tag;
        use lofty::TextEncoding;

        let dir = tempfile::TempDir::new().unwrap();
        let audio = dir.path().join("song.wav");
        write_minimal_wav(&audio);

        let mut id3 = Id3v2Tag::new();
        id3.insert(Frame::UserText(ExtendedTextFrame::new(
            TextEncoding::UTF8,
            "LYRICS",
            "[00:01.00]文件回读 TXXX 歌词",
        )));
        let tag: Tag = id3.into();
        let mut tagged = lofty::read_from_path(&audio).unwrap();
        tagged.insert_tag(tag);
        tagged
            .save_to_path(&audio, WriteOptions::default())
            .unwrap();

        let source = extract_embedded_lyrics(&audio).expect("应从文件回读到 TXXX:LYRICS");
        assert_eq!(source.content, "[00:01.00]文件回读 TXXX 歌词");
        assert_eq!(source.source, "embedded");
    }

    #[test]
    fn test_sylt_lyrics_roundtrip_through_audio_file() {
        use lofty::config::WriteOptions;
        use lofty::file::{AudioFile, TaggedFileExt};
        use lofty::id3::v2::{
            BinaryFrame, Frame, FrameId, Id3v2Tag, SyncTextContentType, SynchronizedTextFrame,
            TimestampFormat,
        };
        use lofty::tag::Tag;
        use lofty::TextEncoding;
        use std::borrow::Cow;

        let dir = tempfile::TempDir::new().unwrap();
        let audio = dir.path().join("song.wav");
        write_minimal_wav(&audio);

        let sylt = SynchronizedTextFrame::new(
            TextEncoding::UTF8,
            *b"eng",
            TimestampFormat::MS,
            SyncTextContentType::Lyrics,
            None,
            vec![(2_000, "文件回读 SYLT 歌词".to_string())],
        );
        let data = sylt.as_bytes(WriteOptions::default()).unwrap();
        let mut id3 = Id3v2Tag::new();
        id3.insert(Frame::Binary(BinaryFrame::new(
            FrameId::Valid(Cow::Borrowed("SYLT")),
            data,
        )));
        let tag: Tag = id3.into();
        let mut tagged = lofty::read_from_path(&audio).unwrap();
        tagged.insert_tag(tag);
        tagged
            .save_to_path(&audio, WriteOptions::default())
            .unwrap();

        let source = extract_embedded_lyrics(&audio).expect("应从文件回读到 SYLT 歌词");
        assert_eq!(source.content, "[00:02.000]文件回读 SYLT 歌词");
        assert_eq!(source.source, "embedded");
    }

    #[test]
    fn test_sylt_non_lyrics_or_non_ms_frame_is_skipped() {
        use lofty::config::WriteOptions;
        use lofty::id3::v2::{
            BinaryFrame, Frame, FrameId, Id3v2Tag, SyncTextContentType, SynchronizedTextFrame,
            TimestampFormat,
        };
        use lofty::tag::Tag;
        use lofty::TextEncoding;
        use std::borrow::Cow;

        for (timestamp_format, content_type) in [
            (TimestampFormat::MPEG, SyncTextContentType::Lyrics),
            (TimestampFormat::MS, SyncTextContentType::Chord),
        ] {
            let sylt = SynchronizedTextFrame::new(
                TextEncoding::UTF8,
                *b"eng",
                timestamp_format,
                content_type,
                None,
                vec![(1_000, "不应提取".to_string())],
            );
            let data = sylt.as_bytes(WriteOptions::default()).unwrap();
            let mut id3 = Id3v2Tag::new();
            id3.insert(Frame::Binary(BinaryFrame::new(
                FrameId::Valid(Cow::Borrowed("SYLT")),
                data,
            )));
            let tag: Tag = id3.into();
            assert_eq!(embedded_lyrics_from_tag(&tag), None);
        }
    }
}
