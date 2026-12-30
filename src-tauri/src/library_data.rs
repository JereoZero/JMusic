//! 主音乐文件夹内的持久化资料目录（`JlocalData/`）。
//!
//! 与隐藏的 `.jlocal/`（数据库 / 备份）不同，本目录是**用户可见**的资料库：
//!
//! ```text
//! <主音乐文件夹>/JlocalData/
//!   lyrics/          # 外挂歌词库（相对音频路径镜像，UTF-8 .lrc）
//!   album_covers/    # 专辑封面（相对音频路径镜像，.jpg）
//!   artist_avatars/  # 歌手头像（md5(归一化歌手名).jpg）
//! ```
//!
//! 设计约束：
//! - 歌曲所在目录、旧 `.jlocal/` 目录与应用缓存目录都不主动移动 / 删除；
//! - 歌词以内置资料目录为最高优先级，其次才是音频同目录 `.lrc` 与内嵌歌词；
//! - 专辑封面 / 歌手头像以资料目录为权威源，应用数据目录只做加速缓存；
//! - 扫描与手动刷新都会同步资料目录（补齐缺失文件并检测外部修改）。

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::{LazyLock, RwLock};
use tracing::{debug, info, warn};
use uuid::Uuid;

/// 主音乐文件夹下可见资料目录名（不隐藏，供用户与 JfixMusic/FixBox 共用）。
pub const LIBRARY_DATA_DIR_NAME: &str = "JlocalData";
pub const LYRICS_DIR_NAME: &str = "lyrics";
pub const ALBUM_COVERS_DIR_NAME: &str = "album_covers";
pub const ARTIST_AVATARS_DIR_NAME: &str = "artist_avatars";

/// 歌词时间偏移侧车格式：`<音频相对路径去扩展名>.offset.json`。
pub const LYRIC_OFFSET_SCHEMA_VERSION: u32 = 1;
/// 与前端 `useLyricOffset.ts` 保持一致：按整数毫秒保存（最细 1ms 精度），范围 ±5 秒。
pub const MIN_LYRIC_OFFSET_MS: i64 = -5000;
pub const MAX_LYRIC_OFFSET_MS: i64 = 5000;

static ACTIVE_PRIMARY_ROOT: LazyLock<RwLock<Option<PathBuf>>> = LazyLock::new(|| RwLock::new(None));

/// 专辑封面同步状态（位于资料目录内部的隐藏文件，不属于外部工具读写的公开格式）。
const COVER_SYNC_STATE_FILE: &str = ".cover-sync-state.json";

pub fn set_active_primary_root(root: impl AsRef<Path>) {
    let root = root.as_ref();
    if root.as_os_str().is_empty() {
        return;
    }
    if let Ok(mut guard) = ACTIVE_PRIMARY_ROOT.write() {
        *guard = Some(root.to_path_buf());
    }
}

pub fn active_primary_root() -> Option<PathBuf> {
    ACTIVE_PRIMARY_ROOT.read().ok().and_then(|g| g.clone())
}

pub fn library_data_root(primary: &Path) -> PathBuf {
    primary.join(LIBRARY_DATA_DIR_NAME)
}

pub fn lyrics_dir(primary: &Path) -> PathBuf {
    library_data_root(primary).join(LYRICS_DIR_NAME)
}

pub fn album_covers_dir(primary: &Path) -> PathBuf {
    library_data_root(primary).join(ALBUM_COVERS_DIR_NAME)
}

pub fn artist_avatars_dir(primary: &Path) -> PathBuf {
    library_data_root(primary).join(ARTIST_AVATARS_DIR_NAME)
}

/// 创建资料目录骨架（幂等）。
pub fn ensure_layout(primary: &Path) -> Result<(), String> {
    for dir in [
        lyrics_dir(primary),
        album_covers_dir(primary),
        artist_avatars_dir(primary),
    ] {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Failed to create library data dir {:?}: {}", dir, e))?;
    }
    Ok(())
}

fn sanitize_relative(rel: &Path) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

/// 宽松前缀剥离：Windows 路径大小写不敏感时也能定位相对路径。
fn strip_prefix_relaxed(path: &Path, base: &Path) -> Option<PathBuf> {
    let p: Vec<_> = path.components().collect();
    let b: Vec<_> = base.components().collect();
    if b.is_empty() || p.len() <= b.len() {
        return None;
    }
    for (pc, bc) in p.iter().zip(b.iter()) {
        if pc == bc {
            continue;
        }
        #[cfg(windows)]
        {
            let p_str = pc.as_os_str().to_string_lossy().to_lowercase();
            let b_str = bc.as_os_str().to_string_lossy().to_lowercase();
            if p_str != b_str {
                return None;
            }
        }
        #[cfg(not(windows))]
        {
            return None;
        }
    }
    let rest: PathBuf = p[b.len()..].iter().map(|c| c.as_os_str()).collect();
    sanitize_relative(&rest)
}

fn relative_via_secondary_links(primary: &Path, canonical_song: &Path) -> Option<PathBuf> {
    for link in crate::secondary_folders::collect_managed_links(primary) {
        let Some(target) = link.canonical_target.as_deref() else {
            continue;
        };
        let Ok(rest) = canonical_song.strip_prefix(target) else {
            continue;
        };
        let Some(rest) = sanitize_relative(rest) else {
            continue;
        };
        let Some(mut rel_link) = sanitize_relative(Path::new(&link.rel)) else {
            continue;
        };
        rel_link.push(rest);
        return Some(rel_link);
    }
    None
}

/// 把音频绝对路径换算为主音乐文件夹下的相对路径（`/` 语义由 PathBuf 按平台处理）。
///
/// 优先词法前缀（与扫描器 / DB 路径一致），其次 canonicalize 前缀；副文件夹链接下的
/// canonical 路径（指向主文件夹外）再按受管理链接映射回 `链接名/相对路径`。
pub fn song_relative_path(primary: &Path, song_path: &str) -> Option<PathBuf> {
    let song = Path::new(song_path);
    if let Some(rel) = strip_prefix_relaxed(song, primary) {
        return Some(rel);
    }
    let canonical_primary = fs::canonicalize(primary).ok();
    let canonical_song = fs::canonicalize(song).ok();
    if let (Some(root), Some(canon)) = (canonical_primary.as_deref(), canonical_song.as_deref()) {
        if let Some(rel) = strip_prefix_relaxed(canon, root) {
            return Some(rel);
        }
        if let Some(rel) = relative_via_secondary_links(primary, canon) {
            return Some(rel);
        }
    }
    None
}

fn relative_target(primary: &Path, song_path: &str, subdir: &str, ext: &str) -> Option<PathBuf> {
    let rel = song_relative_path(primary, song_path)?;
    let stem = rel.file_stem()?;
    let parent = rel.parent().unwrap_or_else(|| Path::new(""));
    let mut name = stem.to_os_string();
    name.push(".");
    name.push(ext);
    let mut target = library_data_root(primary).join(subdir);
    if !parent.as_os_str().is_empty() {
        target.push(parent);
    }
    target.push(name);
    Some(target)
}

/// 外挂歌词库主歌词路径：`JlocalData/lyrics/<相对目录>/<音频名>.lrc`。
pub fn lyric_path_for_song(primary: &Path, song_path: &str) -> Option<PathBuf> {
    relative_target(primary, song_path, LYRICS_DIR_NAME, "lrc")
}

/// 外挂歌词库翻译歌词路径：`<音频名>.<suffix>.lrc`。
pub fn translation_lyric_path_for_song(
    primary: &Path,
    song_path: &str,
    suffix: &str,
) -> Option<PathBuf> {
    let main = lyric_path_for_song(primary, song_path)?;
    let stem = main.file_stem()?.to_os_string();
    let mut name = stem;
    name.push(".");
    name.push(suffix);
    name.push(".lrc");
    Some(main.with_file_name(name))
}

/// 歌词时间轴侧车路径：`<音频名>.offset.json`。
pub fn offset_path_for_song(primary: &Path, song_path: &str) -> Option<PathBuf> {
    relative_target(primary, song_path, LYRICS_DIR_NAME, "offset.json")
}

/// 专辑封面持久化路径：`JlocalData/album_covers/<相对目录>/<音频名>.jpg`。
pub fn album_cover_path_for_song(primary: &Path, song_path: &str) -> Option<PathBuf> {
    relative_target(primary, song_path, ALBUM_COVERS_DIR_NAME, "jpg")
}

/// 歌手头像持久化路径（文件名由 `artist_avatar::avatar_file_name` 统一生成）。
pub fn artist_avatar_path(primary: &Path, filename: &str) -> PathBuf {
    artist_avatars_dir(primary).join(filename)
}

/// 原子写文件：同目录临时文件写完再 rename。
pub fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Target path has no parent directory".to_string())?;
    fs::create_dir_all(parent).map_err(|e| format!("Failed to create dir {:?}: {}", parent, e))?;
    let base = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid target filename".to_string())?;
    let tmp_path = path.with_file_name(format!(".{}.{}.tmp", base, Uuid::new_v4()));
    let result = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file: {}", e))?;
        file.write_all(bytes)
            .map_err(|e| format!("Failed to write temp file: {}", e))?;
        drop(file);
        fs::rename(&tmp_path, path).map_err(|e| format!("Failed to commit file: {}", e))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

#[derive(Debug, Serialize, Deserialize)]
struct LyricOffsetSidecar {
    schema_version: u32,
    offset_ms: i64,
}

/// 归一化偏移：保留整数毫秒精度并限制在 ±5 秒（与前端一致）。
pub fn clamp_lyric_offset(ms: i64) -> i64 {
    ms.clamp(MIN_LYRIC_OFFSET_MS, MAX_LYRIC_OFFSET_MS)
}

/// 读取某首歌的歌词时间轴偏移（毫秒）；文件缺失 / 非法返回 None。
pub fn read_lyric_offset(primary: &Path, song_path: &str) -> Option<i64> {
    let path = offset_path_for_song(primary, song_path)?;
    let text = fs::read_to_string(&path).ok()?;
    let parsed: LyricOffsetSidecar = match serde_json::from_str(&text) {
        Ok(v) => v,
        Err(e) => {
            warn!("Invalid lyric offset sidecar {:?}: {}", path, e);
            return None;
        }
    };
    if parsed.schema_version != LYRIC_OFFSET_SCHEMA_VERSION {
        debug!(
            "Unsupported lyric offset schema_version {} in {:?}",
            parsed.schema_version, path
        );
        return None;
    }
    Some(parsed.offset_ms)
}

/// 写入某首歌的歌词时间轴偏移；0 表示删除侧车（恢复默认）。
pub fn write_lyric_offset(primary: &Path, song_path: &str, offset_ms: i64) -> Result<(), String> {
    let Some(path) = offset_path_for_song(primary, song_path) else {
        return Err("Cannot resolve song path inside music folder".to_string());
    };
    let clamped = clamp_lyric_offset(offset_ms);
    if clamped == 0 {
        return match fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("Failed to remove lyric offset sidecar: {}", e)),
        };
    }
    let payload = LyricOffsetSidecar {
        schema_version: LYRIC_OFFSET_SCHEMA_VERSION,
        offset_ms: clamped,
    };
    let bytes = serde_json::to_vec_pretty(&payload)
        .map_err(|e| format!("Failed to serialize lyric offset: {}", e))?;
    write_bytes_atomic(&path, &bytes)
}

/// 同步歌词偏移侧车（供启动 / 刷新调用）。
///
/// `allow_import` 仅在首次迁移时开启：把旧版 localStorage 里已有偏移写入缺失的侧车；
/// 之后以资料目录侧车为唯一真源（侧车被外部工具删除时，也不会被旧 localStorage 复活）。
pub fn sync_lyric_offsets_for_paths(
    primary: &Path,
    song_paths: &[String],
    local_offsets: &HashMap<String, i64>,
    allow_import: bool,
) -> HashMap<String, i64> {
    let mut out = HashMap::new();
    for song_path in song_paths {
        let Some(sidecar_path) = offset_path_for_song(primary, song_path) else {
            continue;
        };
        if sidecar_path.exists() {
            if let Some(ms) = read_lyric_offset(primary, song_path) {
                let clamped = clamp_lyric_offset(ms);
                if clamped != 0 {
                    out.insert(song_path.clone(), clamped);
                }
            }
            // 侧车已存在（即使为 0 或损坏）即视为权威，不再用旧本地缓存覆盖
            continue;
        }
        if allow_import {
            if let Some(&ms) = local_offsets.get(song_path) {
                let clamped = clamp_lyric_offset(ms);
                if clamped != 0 && write_lyric_offset(primary, song_path, clamped).is_ok() {
                    out.insert(song_path.clone(), clamped);
                }
            }
        }
    }
    out
}

use crate::database::Database;

#[derive(Debug, Default, Clone)]
pub struct LibraryDataSyncSummary {
    pub lyrics_copied: usize,
    pub covers_exported: usize,
    pub covers_imported: usize,
    pub covers_cleared: usize,
    pub avatars_synced: usize,
    /// 资料目录同步是否实际改写/删除了应用缓存中的歌手头像内容。
    /// 供前端决定是否失效内存头像缓存：正常情况下扫描不会改动它，避免全量清空后重新请求。
    pub artist_avatars_changed: bool,
    /// 本轮实际发生封面内容变化（导入/清除）的歌曲路径；供局部刷新判断前端需失效的范围
    pub changed_cover_paths: Vec<String>,
}

/// 读取音频同目录下指定候选（主歌词或翻译歌词），成功时返回解码后的文本。
/// 复用目录索引：一个音频目录只 read_dir 一次，避免对每个候选文件反复 canonicalize。
fn read_audio_sidecar_text(
    audio_path: &Path,
    primary: &Path,
    secondary_targets: &[PathBuf],
    suffix: Option<&str>,
    audio_indexes: &mut HashMap<PathBuf, crate::lyrics::LrcDirIndex>,
) -> Option<String> {
    let music_folder = primary.to_string_lossy();
    let stem = audio_path.file_stem()?.to_str()?;
    let parent = audio_path.parent()?;
    let index = audio_indexes
        .entry(parent.to_path_buf())
        .or_insert_with(|| crate::lyrics::LrcDirIndex::read(parent));
    let candidates = index.find_paths(&crate::lyrics::lrc_candidate_names(stem, suffix));
    for candidate in candidates {
        let Some(safe_path) = crate::path_validator::resolve_path_in_music_folder(
            &candidate.to_string_lossy(),
            &music_folder,
            secondary_targets,
        ) else {
            continue;
        };
        if let Some(content) = crate::lyrics::load_lrc_content_from_path(&safe_path) {
            return Some(content);
        }
    }
    None
}

/// 将音频同目录的 `.lrc` 与翻译 `.lrc` 复制进外挂歌词库（仅补齐缺失文件，不覆盖已有资料库歌词）。
/// 以目录索引代替逐歌曲、逐后缀的路径探测，避免启动扫描在大曲库上产生 O(歌曲数 × 34) 次 syscall。
fn sync_lyrics_files(
    primary: &Path,
    song_paths: &[String],
    secondary_targets: &[PathBuf],
) -> usize {
    let mut copied = 0usize;
    let mut audio_indexes: HashMap<PathBuf, crate::lyrics::LrcDirIndex> = HashMap::new();
    let mut library_indexes: HashMap<PathBuf, crate::lyrics::LrcDirIndex> = HashMap::new();

    let library_has =
        |indexes: &mut HashMap<PathBuf, crate::lyrics::LrcDirIndex>, path: &Path| -> bool {
            let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
                return false;
            };
            let index = indexes
                .entry(parent.to_path_buf())
                .or_insert_with(|| crate::lyrics::LrcDirIndex::read(parent));
            index.contains_name(&name.to_string_lossy())
        };
    let library_mark = |indexes: &mut HashMap<PathBuf, crate::lyrics::LrcDirIndex>, path: &Path| {
        if let Some(parent) = path.parent() {
            if let Some(index) = indexes.get_mut(parent) {
                index.insert_path(path);
            }
        }
    };

    for song_path in song_paths {
        let Some(library_main) = lyric_path_for_song(primary, song_path) else {
            continue;
        };
        let audio_path = Path::new(song_path);
        if !library_has(&mut library_indexes, &library_main) {
            if let Some(content) = read_audio_sidecar_text(
                audio_path,
                primary,
                secondary_targets,
                None,
                &mut audio_indexes,
            ) {
                if let Err(e) = write_bytes_atomic(&library_main, content.as_bytes()) {
                    debug!("Failed to copy lyric to library {:?}: {}", library_main, e);
                } else {
                    copied += 1;
                    library_mark(&mut library_indexes, &library_main);
                }
            }
        }
        for suffix in crate::lyrics::TRANSLATION_LRC_SUFFIXES {
            let Some(target) = translation_lyric_path_for_song(primary, song_path, suffix) else {
                continue;
            };
            if library_has(&mut library_indexes, &target) {
                continue;
            }
            if let Some(content) = read_audio_sidecar_text(
                audio_path,
                primary,
                secondary_targets,
                Some(suffix),
                &mut audio_indexes,
            ) {
                if let Err(e) = write_bytes_atomic(&target, content.as_bytes()) {
                    debug!("Failed to copy translation lyric {:?}: {}", target, e);
                } else {
                    copied += 1;
                    library_mark(&mut library_indexes, &target);
                }
            }
        }
    }
    copied
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct CoverSyncEntry {
    token: Option<String>,
    durable_mtime_ns: i64,
    durable_size: u64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct CoverSyncState {
    #[serde(default)]
    entries: HashMap<String, CoverSyncEntry>,
    /// 歌手头像旧缓存是否已完成向资料目录的首次迁移（独立于目录是否存在）
    #[serde(default)]
    avatars_migrated: bool,
    /// 上一次同步时资料目录中实际存在的有效头像文件名；用于识别外部删除并清掉对应缓存
    #[serde(default)]
    avatars_synced: HashSet<String>,
}

fn cover_sync_state_path(primary: &Path) -> PathBuf {
    library_data_root(primary).join(COVER_SYNC_STATE_FILE)
}

fn load_cover_sync_state(path: &Path) -> CoverSyncState {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn save_cover_sync_state(path: &Path, state: &CoverSyncState) {
    let Ok(bytes) = serde_json::to_vec(state) else {
        return;
    };
    if let Err(e) = write_bytes_atomic(path, &bytes) {
        debug!("Failed to persist cover sync state: {}", e);
    }
}

fn file_mtime_ns(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_nanos().min(i64::MAX as u128) as i64)
        .unwrap_or(0)
}

#[derive(Default)]
struct CoverSyncOutcome {
    updated_tokens: Vec<(String, String)>,
    changed_paths: Vec<String>,
    /// 资料目录封面被外部删除、需要清空 DB token 的歌曲路径（运行时再重新提取）
    cleared_paths: Vec<String>,
    exported: usize,
    imported: usize,
    cleared: usize,
}

fn cache_file_exists_for_token(cache_dir: &Path, token: &str) -> bool {
    let Some(name) = token.strip_prefix(crate::cover_store::COVER_TOKEN_PREFIX) else {
        return false;
    };
    if name.is_empty() || name.contains('/') || name.contains('\\') {
        return false;
    }
    cache_dir.join(name).is_file()
}

/// DB 成功清空歌曲封面后，立即移除这些歌曲的封面同步状态。
///
/// 否则 state 仍记得这些歌曲“同步过”，若界面在下次扫描前触发了同专辑封面回退
/// （只写 DB/durable、下一轮本应重新导入），下一轮同步会把它误判成“已同步歌曲的
/// durable 又被删除”，再次清空 DB，形成反复清库循环。
fn remove_cover_sync_entries(primary: &Path, paths: &[String]) {
    if paths.is_empty() {
        return;
    }
    let state_path = cover_sync_state_path(primary);
    let mut state = load_cover_sync_state(&state_path);
    let before = state.entries.len();
    for path in paths {
        state.entries.remove(path);
    }
    if state.entries.len() != before {
        save_cover_sync_state(&state_path, &state);
    }
}

/// 同步资料目录专辑封面：资料目录有则导入缓存/DB（权威），缺失则从旧缓存补一份。
fn sync_album_covers(
    primary: &Path,
    pairs: &[(String, Option<String>)],
    cache_dir: &Path,
) -> CoverSyncOutcome {
    let mut outcome = CoverSyncOutcome::default();
    let state_path = cover_sync_state_path(primary);
    let mut state = load_cover_sync_state(&state_path);
    let mut state_dirty = false;
    let mut seen_paths = HashSet::new();

    for (song_path, cover) in pairs {
        seen_paths.insert(song_path.clone());
        let Some(durable_path) = album_cover_path_for_song(primary, song_path) else {
            continue;
        };
        let durable_meta = fs::metadata(&durable_path).ok().filter(|m| m.is_file());
        let durable_sig = durable_meta.as_ref().map(|m| (file_mtime_ns(m), m.len()));

        // 快速路径：上次已同步且 token / 资料目录 mtime+size 未变、缓存文件仍在 → 跳过读盘
        if let (Some((mtime_ns, size)), Some(token)) = (durable_sig, cover.as_deref()) {
            if cache_file_exists_for_token(cache_dir, token) {
                if let Some(entry) = state.entries.get(song_path) {
                    if entry.token.as_deref() == Some(token)
                        && entry.durable_mtime_ns == mtime_ns
                        && entry.durable_size == size
                    {
                        continue;
                    }
                }
            }
        }

        let valid_durable = match durable_meta {
            Some(meta) => match fs::read(&durable_path) {
                Ok(bytes) => {
                    if crate::cover_store::is_valid_cover_bytes(&bytes) {
                        Some((meta, bytes))
                    } else {
                        // 空文件 / 损坏文件不视为有效权威，按“缺失”进入补导出或清库重提取，
                        // 让运行时后续可覆盖自愈，而不是永远忽略坏文件。
                        debug!(
                            "Treating invalid durable cover as missing: {:?}",
                            durable_path
                        );
                        None
                    }
                }
                Err(e) => {
                    debug!("Failed to read durable cover {:?}: {}", durable_path, e);
                    continue;
                }
            },
            None => None,
        };
        if let Some((meta, bytes)) = valid_durable {
            let normalized_durable = crate::cover_store::normalize_cover_bytes(&bytes);
            // 现有缓存内容已与资料目录相同（包括旧 shared_ 去重 token）时保留原 token
            if let Some(current_token) = cover.as_deref() {
                if let Some(current_bytes) =
                    crate::cover_store::read_cover_bytes_in_dir(current_token, cache_dir)
                {
                    if crate::cover_store::normalize_cover_bytes(&current_bytes)
                        == normalized_durable
                    {
                        let (mtime_ns, size) =
                            durable_sig.unwrap_or((file_mtime_ns(&meta), meta.len()));
                        state.entries.insert(
                            song_path.clone(),
                            CoverSyncEntry {
                                token: Some(current_token.to_string()),
                                durable_mtime_ns: mtime_ns,
                                durable_size: size,
                            },
                        );
                        state_dirty = true;
                        continue;
                    }
                }
            }
            match crate::cover_store::save_cover_for_song_in_dir(cache_dir, song_path, &bytes) {
                Ok(token) => {
                    if cover.as_deref() != Some(token.as_str()) {
                        outcome
                            .updated_tokens
                            .push((song_path.clone(), token.clone()));
                        outcome.changed_paths.push(song_path.clone());
                        outcome.imported += 1;
                    }
                    let (mtime_ns, size) =
                        durable_sig.unwrap_or((file_mtime_ns(&meta), meta.len()));
                    state.entries.insert(
                        song_path.clone(),
                        CoverSyncEntry {
                            token: Some(token),
                            durable_mtime_ns: mtime_ns,
                            durable_size: size,
                        },
                    );
                    state_dirty = true;
                }
                Err(e) => {
                    warn!("Failed to import durable cover for {}: {}", song_path, e);
                }
            }
        } else {
            // 资料目录缺失：首次同步 / 新歌曲时从旧缓存补一份；
            // 已同步过的歌曲资料目录封面被外部删除时，清掉旧 DB token / 缩略图 /
            // 同步状态，交给运行时重新从音频内嵌或同目录封面提取并写回（若源文件有封面）。
            if state.entries.contains_key(song_path) {
                if cover
                    .as_deref()
                    .is_some_and(|token| !token.trim().is_empty())
                {
                    // 保留 state 直到 DB 真的清空成功：若本轮写库失败，下次同步仍会重试；
                    // 等 DB token 变为 NULL 后，下一次同步进入 else 分支再移除 state。
                    outcome.cleared_paths.push(song_path.clone());
                    outcome.changed_paths.push(song_path.clone());
                    outcome.cleared += 1;
                } else {
                    state.entries.remove(song_path);
                    state_dirty = true;
                }
                continue;
            }
            let exported = cover
                .as_deref()
                .and_then(|token| crate::cover_store::read_cover_bytes_in_dir(token, cache_dir))
                .and_then(|bytes| {
                    if !crate::cover_store::is_valid_cover_bytes(&bytes) {
                        return None;
                    }
                    let normalized = crate::cover_store::normalize_cover_bytes(&bytes);
                    write_bytes_atomic(&durable_path, &normalized)
                        .ok()
                        .map(|_| normalized)
                });
            if let Some(normalized) = exported {
                outcome.exported += 1;
                let new_meta = fs::metadata(&durable_path).ok();
                if let Some(meta) = new_meta {
                    state.entries.insert(
                        song_path.clone(),
                        CoverSyncEntry {
                            token: cover.clone(),
                            durable_mtime_ns: file_mtime_ns(&meta),
                            durable_size: meta.len(),
                        },
                    );
                    state_dirty = true;
                }
                let _ = normalized;
            }
        }
    }

    // 清理已不存在的歌曲状态条目
    let before = state.entries.len();
    state.entries.retain(|path, _| seen_paths.contains(path));
    if state.entries.len() != before {
        state_dirty = true;
    }
    if state_dirty {
        save_cover_sync_state(&state_path, &state);
    }
    outcome
}

/// 扫描 / 刷新时同步整个持久化资料目录。
///
/// 顺序：创建目录骨架 → 歌词（仅补齐缺失）→ 专辑封面（双向）→ 歌手头像（双向）。
/// 单步失败只记日志，不阻断扫描 / 刷新。
pub async fn sync_library_data(db: &Database, primary: &str) -> LibraryDataSyncSummary {
    let root = PathBuf::from(primary.trim());
    if !root.is_dir() {
        return LibraryDataSyncSummary::default();
    }
    set_active_primary_root(&root);

    if let Err(e) = tokio::task::spawn_blocking({
        let root = root.clone();
        move || ensure_layout(&root)
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r)
    {
        warn!("Failed to ensure library data layout: {}", e);
    }

    let lyric_paths = db.get_all_song_paths().await.unwrap_or_else(|e| {
        warn!("Failed to load song paths for lyric sync: {}", e);
        Vec::new()
    });
    let cover_pairs = match db.get_all_song_cover_pairs().await {
        Ok(pairs) => Some(pairs),
        // 查询失败必须与「曲库为空」区分：跳过本轮封面同步与状态清理，避免误删 state
        // 导致下一轮把已外部删除的资料目录封面从旧缓存重新导出。
        Err(e) => {
            warn!(
                "Skipping album cover sync because loading song covers failed: {}",
                e
            );
            None
        }
    };

    let root_for_sync = root.clone();
    let work = tokio::task::spawn_blocking(move || {
        let secondary =
            crate::path_validator::get_secondary_targets(&root_for_sync.to_string_lossy());
        let lyrics_copied = sync_lyrics_files(&root_for_sync, &lyric_paths, &secondary);
        let state_path = cover_sync_state_path(&root_for_sync);
        let cover_outcome = match cover_pairs {
            Some(cover_pairs) => match crate::cover_store::cache_dir() {
                Ok(cache_dir) => sync_album_covers(&root_for_sync, &cover_pairs, &cache_dir),
                Err(e) => {
                    warn!("Skipping album cover sync: {}", e);
                    CoverSyncOutcome::default()
                }
            },
            None => CoverSyncOutcome::default(),
        };
        // 头像迁移只看持久化标记，不再用「资料目录是否已存在」判断：
        // 预先创建的空目录也能迁移旧缓存；迁移完成后外部删除头像不会被缓存复活。
        let mut state = load_cover_sync_state(&state_path);
        let migrate_avatars = !state.avatars_migrated;
        let avatar_outcome =
            crate::artist_avatar::sync_avatars_with_library(&root_for_sync, migrate_avatars);
        let mut avatar_cache_changed = avatar_outcome.cache_changed;
        let mut state_dirty = false;
        if migrate_avatars && avatar_outcome.migration_completed {
            state.avatars_migrated = true;
            state_dirty = true;
        }
        if state.avatars_migrated {
            if let Some(current_names) = avatar_outcome.durable_names.as_ref() {
                if let Ok(cache_dir) = crate::artist_avatar::artist_avatar_cache_dir() {
                    let removed = crate::artist_avatar::remove_cached_avatars_missing_from_durable(
                        &state.avatars_synced,
                        current_names,
                        &cache_dir,
                    );
                    if removed > 0 {
                        avatar_cache_changed = true;
                        info!(
                            "Removed {} cached artist avatar(s) deleted from library data dir",
                            removed
                        );
                    }
                }
                if &state.avatars_synced != current_names {
                    state.avatars_synced = current_names.clone();
                    state_dirty = true;
                }
            }
        }
        if state_dirty {
            save_cover_sync_state(&state_path, &state);
        }
        (
            lyrics_copied,
            cover_outcome,
            avatar_outcome.synced,
            avatar_cache_changed,
        )
    })
    .await;

    let (lyrics_copied, cover_outcome, avatars_synced, artist_avatars_changed) = match work {
        Ok(v) => v,
        Err(e) => {
            warn!("Library data sync task failed: {}", e);
            return LibraryDataSyncSummary {
                // 任务异常中断时无法确认缓存是否已部分改写，保守让前端清一次头像缓存
                artist_avatars_changed: true,
                ..Default::default()
            };
        }
    };

    if !cover_outcome.updated_tokens.is_empty() {
        match db
            .update_song_covers_batch(&cover_outcome.updated_tokens)
            .await
        {
            Ok(()) => {
                for (_, token) in &cover_outcome.updated_tokens {
                    crate::cover_store::add_referenced_cover_token(token);
                }
            }
            Err(e) => warn!("Failed to persist imported durable cover tokens: {}", e),
        }
    }
    if !cover_outcome.cleared_paths.is_empty() {
        match db
            .clear_song_covers_batch(&cover_outcome.cleared_paths)
            .await
        {
            Ok(()) => {
                let root_for_state = root.clone();
                let cleared_paths = cover_outcome.cleared_paths.clone();
                if let Err(e) = tokio::task::spawn_blocking(move || {
                    remove_cover_sync_entries(&root_for_state, &cleared_paths);
                })
                .await
                {
                    warn!("Clear cover sync state task failed: {}", e);
                }
            }
            Err(e) => warn!(
                "Failed to clear cover tokens for externally deleted durable covers: {}",
                e
            ),
        }
    }
    if !cover_outcome.changed_paths.is_empty() {
        let changed_paths = cover_outcome.changed_paths.clone();
        if let Err(e) = tokio::task::spawn_blocking(move || {
            crate::thumbnail::invalidate_thumbnails_for_paths(&changed_paths);
        })
        .await
        {
            warn!("Thumbnail invalidation task failed: {}", e);
        }
    }

    let summary = LibraryDataSyncSummary {
        lyrics_copied,
        covers_exported: cover_outcome.exported,
        covers_imported: cover_outcome.imported,
        covers_cleared: cover_outcome.cleared,
        avatars_synced,
        artist_avatars_changed,
        changed_cover_paths: cover_outcome.changed_paths,
    };
    if summary.lyrics_copied > 0
        || summary.covers_exported > 0
        || summary.covers_imported > 0
        || summary.covers_cleared > 0
        || summary.avatars_synced > 0
    {
        info!(
            "Library data synced: lyrics copied={}, covers exported={}, covers imported={}, covers cleared={}, avatars synced={}",
            summary.lyrics_copied,
            summary.covers_exported,
            summary.covers_imported,
            summary.covers_cleared,
            summary.avatars_synced
        );
    }
    summary
}

fn move_asset_if_dest_missing(src: &Path, dst: &Path) -> bool {
    if !src.is_file() || dst.exists() {
        return false;
    }
    if let Some(parent) = dst.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            debug!("Failed to create relocate target dir {:?}: {}", parent, e);
            return false;
        }
    }
    match fs::rename(src, dst) {
        Ok(()) => true,
        Err(_) => {
            // 跨卷等 rename 失败时回退复制 + 删除源（仅限本应用资料目录内部）
            if let Ok(bytes) = fs::read(src) {
                if write_bytes_atomic(dst, &bytes).is_ok() {
                    let _ = fs::remove_file(src);
                    return true;
                }
            }
            false
        }
    }
}

#[cfg(not(feature = "aura-beta"))]
/// 缺失歌曲重定位后，把旧路径对应的资料库歌词 / 封面 / 偏移侧车迁移到新相对路径。
pub fn migrate_song_assets(
    primary: &Path,
    relocations: &[crate::library_backup::RelocatedSong],
) -> usize {
    let mut moved = 0usize;
    for item in relocations {
        if item.old_path == item.new_path {
            continue;
        }
        if let (Some(old_lyric), Some(new_lyric)) = (
            lyric_path_for_song(primary, &item.old_path),
            lyric_path_for_song(primary, &item.new_path),
        ) {
            if move_asset_if_dest_missing(&old_lyric, &new_lyric) {
                moved += 1;
            }
            for suffix in crate::lyrics::TRANSLATION_LRC_SUFFIXES {
                if let (Some(old_t), Some(new_t)) = (
                    translation_lyric_path_for_song(primary, &item.old_path, suffix),
                    translation_lyric_path_for_song(primary, &item.new_path, suffix),
                ) {
                    if move_asset_if_dest_missing(&old_t, &new_t) {
                        moved += 1;
                    }
                }
            }
        }
        if let (Some(old_offset), Some(new_offset)) = (
            offset_path_for_song(primary, &item.old_path),
            offset_path_for_song(primary, &item.new_path),
        ) {
            if move_asset_if_dest_missing(&old_offset, &new_offset) {
                moved += 1;
            }
        }
        if let (Some(old_cover), Some(new_cover)) = (
            album_cover_path_for_song(primary, &item.old_path),
            album_cover_path_for_song(primary, &item.new_path),
        ) {
            if move_asset_if_dest_missing(&old_cover, &new_cover) {
                moved += 1;
            }
        }
    }
    moved
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relative_paths_keep_library_layout() {
        let root = Path::new("/music");
        assert_eq!(
            lyric_path_for_song(root, "/music/周杰伦/专辑/发如雪.flac"),
            Some(PathBuf::from(
                "/music/JlocalData/lyrics/周杰伦/专辑/发如雪.lrc"
            ))
        );
        assert_eq!(
            translation_lyric_path_for_song(root, "/music/a/song.mp3", "zh"),
            Some(PathBuf::from("/music/JlocalData/lyrics/a/song.zh.lrc"))
        );
        assert_eq!(
            offset_path_for_song(root, "/music/a/song.mp3"),
            Some(PathBuf::from("/music/JlocalData/lyrics/a/song.offset.json"))
        );
        assert_eq!(
            album_cover_path_for_song(root, "/music/a/song.mp3"),
            Some(PathBuf::from("/music/JlocalData/album_covers/a/song.jpg"))
        );
        // 主文件夹外的路径不应被映射到资料目录内
        assert_eq!(lyric_path_for_song(root, "/other/song.mp3"), None);
    }

    #[test]
    fn clamp_offset_keeps_millisecond_precision_and_bounds() {
        assert_eq!(clamp_lyric_offset(300), 300);
        assert_eq!(clamp_lyric_offset(-700), -700);
        assert_eq!(clamp_lyric_offset(50), 50);
        assert_eq!(clamp_lyric_offset(-50), -50);
        assert_eq!(clamp_lyric_offset(524), 524);
        assert_eq!(clamp_lyric_offset(1), 1);
        assert_eq!(clamp_lyric_offset(-1), -1);
        assert_eq!(clamp_lyric_offset(999_999), 5000);
        assert_eq!(clamp_lyric_offset(-999_999), -5000);
    }

    #[test]
    fn offset_sidecar_roundtrip_and_remove_zero() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        let song = root.join("a.mp3").to_string_lossy().to_string();
        fs::write(root.join("a.mp3"), b"x").unwrap();
        write_lyric_offset(root, &song, 1500).unwrap();
        assert_eq!(read_lyric_offset(root, &song), Some(1500));
        let sidecar = offset_path_for_song(root, &song).unwrap();
        assert!(sidecar.exists());
        assert!(sidecar.starts_with(root.join("JlocalData")));
        assert!(!sidecar
            .strip_prefix(root)
            .unwrap()
            .components()
            .any(|c| c.as_os_str().to_string_lossy().starts_with('.')));
        write_lyric_offset(root, &song, 0).unwrap();
        assert_eq!(read_lyric_offset(root, &song), None);
        assert!(!sidecar.exists());
    }

    #[test]
    fn sync_offsets_imports_legacy_then_respects_deleted_sidecar() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        let song = root.join("a.mp3").to_string_lossy().to_string();
        fs::write(root.join("a.mp3"), b"x").unwrap();
        ensure_layout(root).unwrap();
        let mut local = HashMap::new();
        local.insert(song.clone(), 1000);

        let first = sync_lyric_offsets_for_paths(root, std::slice::from_ref(&song), &local, true);
        assert_eq!(first.get(&song), Some(&1000));
        assert!(offset_path_for_song(root, &song).unwrap().exists());

        // 外部工具删除侧车后，再次同步（allow_import=false）不得用旧 local 复活
        fs::remove_file(offset_path_for_song(root, &song).unwrap()).unwrap();
        let second = sync_lyric_offsets_for_paths(root, std::slice::from_ref(&song), &local, false);
        assert!(second.is_empty());
        assert!(!offset_path_for_song(root, &song).unwrap().exists());
    }

    #[test]
    fn sync_lyrics_copies_sidecars_into_library_without_overwriting_library() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        let audio_dir = root.join("周杰伦").join("专辑");
        fs::create_dir_all(&audio_dir).unwrap();
        let audio = audio_dir.join("发如雪.flac");
        fs::write(&audio, b"").unwrap();
        fs::write(audio_dir.join("发如雪.lrc"), "[00:01.00]原目录歌词").unwrap();
        fs::write(audio_dir.join("发如雪.zh.lrc"), "[00:01.00]原目录翻译").unwrap();

        let songs = vec![audio.to_string_lossy().to_string()];
        let secondary: Vec<PathBuf> = Vec::new();
        let copied = sync_lyrics_files(root, &songs, &secondary);
        assert_eq!(copied, 2);

        let library_main = lyric_path_for_song(root, &songs[0]).unwrap();
        let library_trans = translation_lyric_path_for_song(root, &songs[0], "zh").unwrap();
        assert_eq!(
            fs::read_to_string(&library_main).unwrap(),
            "[00:01.00]原目录歌词"
        );
        assert_eq!(
            fs::read_to_string(&library_trans).unwrap(),
            "[00:01.00]原目录翻译"
        );
        // 原音频目录文件保持原样
        assert!(audio_dir.join("发如雪.lrc").exists());
        assert!(audio_dir.join("发如雪.zh.lrc").exists());

        // 资料目录已有歌词视为权威，再次同步不得被音频目录覆盖
        fs::write(&library_main, "[00:02.00]资料库调整后的歌词").unwrap();
        fs::write(audio_dir.join("发如雪.lrc"), "[00:03.00]音频目录新歌词").unwrap();
        let copied_again = sync_lyrics_files(root, &songs, &secondary);
        assert_eq!(copied_again, 0);
        assert_eq!(
            fs::read_to_string(&library_main).unwrap(),
            "[00:02.00]资料库调整后的歌词"
        );
    }

    #[test]
    fn sync_lyrics_handles_uppercase_lrc_sidecars_via_directory_index() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root).unwrap();
        let audio = root.join("song.flac");
        fs::write(&audio, b"").unwrap();
        fs::write(root.join("song.LRC"), "[00:01.00]大写扩展名歌词").unwrap();
        fs::write(root.join("song.ZH.LRC"), "[00:01.00]大写扩展名翻译").unwrap();

        let songs = vec![audio.to_string_lossy().to_string()];
        let copied = sync_lyrics_files(root, &songs, &[]);
        assert_eq!(copied, 2);
        let library_main = lyric_path_for_song(root, &songs[0]).unwrap();
        let library_trans = translation_lyric_path_for_song(root, &songs[0], "zh").unwrap();
        assert_eq!(
            fs::read_to_string(&library_main).unwrap(),
            "[00:01.00]大写扩展名歌词"
        );
        assert_eq!(
            fs::read_to_string(&library_trans).unwrap(),
            "[00:01.00]大写扩展名翻译"
        );
    }

    #[test]
    fn cover_sync_exports_existing_cache_and_imports_durable_authoritatively() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        let cache_dir = tmp.path().join("cache-covers");
        fs::create_dir_all(&cache_dir).unwrap();
        let song = root.join("歌手").join("歌曲.mp3");
        fs::create_dir_all(song.parent().unwrap()).unwrap();
        fs::write(&song, b"").unwrap();
        let song_str = song.to_string_lossy().to_string();

        let cover_a: Vec<u8> = vec![0xFF, 0xD8, 0x01, 0x02, 0xFF, 0xD9];
        let token = crate::cover_store::save_cover_for_song_in_dir(&cache_dir, &song_str, &cover_a)
            .unwrap();

        // 1. 资料目录缺失 → 从旧缓存导出
        let first = sync_album_covers(root, &[(song_str.clone(), Some(token.clone()))], &cache_dir);
        assert_eq!(first.exported, 1);
        assert!(first.updated_tokens.is_empty());
        let durable = album_cover_path_for_song(root, &song_str).unwrap();
        assert_eq!(fs::read(&durable).unwrap(), cover_a);

        // 2. 外部工具替换资料目录封面 → 导入缓存并给出新 token（资料目录权威）
        let cover_b: Vec<u8> = vec![0xFF, 0xD8, 0x03, 0x04, 0xFF, 0xD9];
        fs::write(&durable, &cover_b).unwrap();
        let second =
            sync_album_covers(root, &[(song_str.clone(), Some(token.clone()))], &cache_dir);
        assert_eq!(second.imported, 1);
        assert_eq!(second.changed_paths, vec![song_str.clone()]);
        let (_, new_token) = second.updated_tokens.first().unwrap();
        assert_ne!(new_token, &token);
        assert_eq!(
            crate::cover_store::read_cover_bytes_in_dir(new_token, &cache_dir).unwrap(),
            cover_b
        );
        assert_eq!(fs::read(&durable).unwrap(), cover_b);

        // 3. 外部删除资料目录封面 → 清理旧 DB token / 缩略图标记（由调用方清库），
        //    不自动从旧缓存复活，交给运行时重新从音频/目录提取
        fs::remove_file(&durable).unwrap();
        let third = sync_album_covers(
            root,
            &[(song_str.clone(), Some(new_token.clone()))],
            &cache_dir,
        );
        assert_eq!(third.exported, 0);
        assert_eq!(third.cleared, 1);
        assert_eq!(third.cleared_paths, vec![song_str.clone()]);
        assert_eq!(third.changed_paths, vec![song_str.clone()]);
        assert!(third.updated_tokens.is_empty());
        assert!(!durable.exists());

        // 模拟 DB token 已清空后的下一轮同步：状态条目被移除，仍不会从旧缓存导出
        let fourth = sync_album_covers(root, &[(song_str.clone(), None)], &cache_dir);
        assert_eq!(fourth.exported, 0);
        assert_eq!(fourth.cleared, 0);
        assert!(fourth.cleared_paths.is_empty());
        assert!(!durable.exists());
        let state = load_cover_sync_state(&cover_sync_state_path(root));
        assert!(!state.entries.contains_key(&song_str));
    }

    #[test]
    fn cover_sync_treats_invalid_durable_as_missing_and_heals_it() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        let cache_dir = tmp.path().join("cache-covers");
        fs::create_dir_all(&cache_dir).unwrap();
        let song = root.join("歌手").join("歌曲.mp3");
        fs::create_dir_all(song.parent().unwrap()).unwrap();
        fs::write(&song, b"").unwrap();
        let song_str = song.to_string_lossy().to_string();
        let cover: Vec<u8> = vec![0xFF, 0xD8, 0x01, 0x02, 0xFF, 0xD9];
        let token =
            crate::cover_store::save_cover_for_song_in_dir(&cache_dir, &song_str, &cover).unwrap();

        let first = sync_album_covers(root, &[(song_str.clone(), Some(token.clone()))], &cache_dir);
        assert_eq!(first.exported, 1);
        let durable = album_cover_path_for_song(root, &song_str).unwrap();
        assert_eq!(fs::read(&durable).unwrap(), cover);

        // 已同步歌曲的 durable 被外部写成损坏文件：按缺失处理并清空 DB token
        fs::write(&durable, b"corrupt").unwrap();
        let second =
            sync_album_covers(root, &[(song_str.clone(), Some(token.clone()))], &cache_dir);
        assert_eq!(second.cleared, 1);
        assert_eq!(second.cleared_paths, vec![song_str.clone()]);
        assert_eq!(second.exported, 0);

        // 清库成功移除 state 后，下一轮从有效缓存补导出并覆盖损坏文件完成自愈
        remove_cover_sync_entries(root, std::slice::from_ref(&song_str));
        let third = sync_album_covers(root, &[(song_str.clone(), Some(token.clone()))], &cache_dir);
        assert_eq!(third.exported, 1);
        assert_eq!(fs::read(&durable).unwrap(), cover);
    }

    #[test]
    fn remove_cover_sync_entries_clears_state_after_db_clear() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        ensure_layout(root).unwrap();
        let state_path = cover_sync_state_path(root);
        let mut state = CoverSyncState::default();
        state.entries.insert(
            "song.mp3".to_string(),
            CoverSyncEntry {
                token: Some("file:old.jpg".to_string()),
                durable_mtime_ns: 1,
                durable_size: 10,
            },
        );
        state.entries.insert(
            "other.mp3".to_string(),
            CoverSyncEntry {
                token: Some("file:other.jpg".to_string()),
                durable_mtime_ns: 2,
                durable_size: 20,
            },
        );
        save_cover_sync_state(&state_path, &state);

        remove_cover_sync_entries(root, &["song.mp3".to_string()]);

        let reloaded = load_cover_sync_state(&state_path);
        assert!(
            !reloaded.entries.contains_key("song.mp3"),
            "DB 已清空的歌曲必须立即从同步状态移除，下一轮才能重新导入/导出"
        );
        assert!(reloaded.entries.contains_key("other.mp3"));
    }

    #[test]
    fn cover_sync_state_avatar_migration_flag_defaults_and_roundtrips() {
        let tmp = tempfile::TempDir::new().unwrap();
        let state_path = tmp.path().join(COVER_SYNC_STATE_FILE);

        // 旧版本状态文件没有 avatars_migrated / avatars_synced 字段：按未迁移处理
        fs::write(&state_path, r#"{"entries":{}}"#).unwrap();
        let legacy = load_cover_sync_state(&state_path);
        assert!(!legacy.avatars_migrated);
        assert!(legacy.avatars_synced.is_empty());

        let mut state = load_cover_sync_state(&state_path);
        state.avatars_migrated = true;
        state.avatars_synced.insert("avatar.jpg".to_string());
        save_cover_sync_state(&state_path, &state);
        let reloaded = load_cover_sync_state(&state_path);
        assert!(reloaded.avatars_migrated);
        assert!(reloaded.avatars_synced.contains("avatar.jpg"));
    }

    #[cfg(not(feature = "aura-beta"))]
    #[test]
    fn migrate_song_assets_moves_lyrics_offset_and_cover_to_new_relative_path() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        let old_song = root.join("old").join("song.mp3");
        let new_song = root.join("new").join("song.mp3");
        fs::create_dir_all(old_song.parent().unwrap()).unwrap();
        fs::create_dir_all(new_song.parent().unwrap()).unwrap();
        fs::write(&old_song, b"").unwrap();
        fs::write(&new_song, b"").unwrap();
        let old_str = old_song.to_string_lossy().to_string();
        let new_str = new_song.to_string_lossy().to_string();
        ensure_layout(root).unwrap();

        let old_lyric = lyric_path_for_song(root, &old_str).unwrap();
        fs::create_dir_all(old_lyric.parent().unwrap()).unwrap();
        fs::write(&old_lyric, "[00:01.00]歌词").unwrap();
        write_lyric_offset(root, &old_str, 1000).unwrap();
        let old_cover = album_cover_path_for_song(root, &old_str).unwrap();
        fs::create_dir_all(old_cover.parent().unwrap()).unwrap();
        fs::write(&old_cover, [0xFF, 0xD8, 0, 0xFF, 0xD9]).unwrap();

        let relocations = vec![crate::library_backup::RelocatedSong {
            old_path: old_str.clone(),
            new_path: new_str.clone(),
        }];
        let moved = migrate_song_assets(root, &relocations);
        assert_eq!(moved, 3);
        assert!(lyric_path_for_song(root, &new_str).unwrap().exists());
        assert_eq!(read_lyric_offset(root, &new_str), Some(1000));
        assert!(album_cover_path_for_song(root, &new_str).unwrap().exists());
        assert!(!old_lyric.exists());
        assert!(!offset_path_for_song(root, &old_str).unwrap().exists());
        assert!(!old_cover.exists());
    }
}
