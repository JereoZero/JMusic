//! 歌手头像抓取与本地缓存。
//!
//! 歌手头像不再复用专辑封面：按歌手名在网易云音乐公开搜索接口里匹配同名歌手，
//! 下载头像（300×300）并转成 JPEG，缓存目录统一并入 `cover_cache_dir` 管理的
//! 本地数据目录 `artist_avatars/`（与封面原图 / 缩略图同级治理）。
//! 离线、未匹配或网络失败时返回 None，由前端显示歌手首字渐变占位头像，不影响正常使用。
//!
//! 网络请求通过系统自带的 `curl` 执行（macOS / Windows 10+ / 常见 Linux 均自带），
//! 避免为一个可选的头像功能给安装包引入整套 TLS 依赖；URL 由本模块手动 percent-encode，
//! 传给 curl 的参数全部是 ASCII，不受 Windows 命令行编码影响。

#![cfg_attr(feature = "aura-beta", allow(dead_code))]

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const AVATAR_SIZE: u32 = 300;
const AVATAR_QUALITY: u8 = 86;
const MAX_JSON_BYTES: usize = 2_000_000;
const MAX_IMAGE_BYTES: usize = 5_000_000;
const AVATAR_CACHE_DIR_NAME: &str = "artist_avatars";
/// 歌手头像磁盘缓存上限：300×300 JPEG 通常几十 KB，64 MB 可容纳大量歌手；
/// 超限后按 mtime 从旧到新淘汰，避免长期浏览大曲库后缓存无限增长。
const MAX_ARTIST_AVATAR_CACHE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Deserialize)]
struct SearchResponse {
    result: Option<SearchResult>,
}

#[derive(Debug, Deserialize)]
struct SearchResult {
    artists: Option<Vec<NetEaseArtist>>,
}

#[derive(Debug, Deserialize)]
struct NetEaseArtist {
    #[serde(default)]
    name: String,
    #[serde(rename = "picUrl")]
    pic_url: Option<String>,
    #[serde(default)]
    alias: Vec<String>,
    #[serde(default)]
    alia: Vec<String>,
}

/// RFC 3986 percent-encode（仅保留 unreserved 字符），用于拼接搜索参数。
fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for byte in input.as_bytes() {
        match *byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char)
            }
            other => out.push_str(&format!("%{:02X}", other)),
        }
    }
    out
}

/// 歌手名归一化：忽略大小写、空白与标点（`G.E.M. 邓紫棋` → `gem邓紫棋`）。
fn normalize_artist_name(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn name_match_score(normalized_query: &str, raw_candidate: &str) -> i32 {
    let candidate = normalize_artist_name(raw_candidate);
    if candidate.is_empty() || normalized_query.is_empty() {
        return 0;
    }
    if candidate == normalized_query {
        return 100;
    }
    let q_len = normalized_query.chars().count();
    let c_len = candidate.chars().count();
    if q_len >= 2 && candidate.contains(normalized_query) {
        return 85 - (c_len - q_len).min(20) as i32;
    }
    if c_len >= 2 && normalized_query.contains(&candidate) {
        return 75 - (q_len - c_len).min(20) as i32;
    }
    0
}

fn artist_match_score(query: &str, candidate: &NetEaseArtist) -> i32 {
    let normalized_query = normalize_artist_name(query);
    if normalized_query.is_empty() {
        return 0;
    }
    let mut best = 0;
    for raw in std::iter::once(&candidate.name)
        .chain(candidate.alias.iter())
        .chain(candidate.alia.iter())
    {
        best = best.max(name_match_score(&normalized_query, raw));
    }
    best
}

/// 从搜索结果中选出最匹配的歌手头像 URL；匹配不到返回 None（避免用错人的照片）。
fn select_artist_pic(query: &str, artists: &[NetEaseArtist]) -> Option<String> {
    let mut best: Option<(i32, usize, &str)> = None;
    for (index, artist) in artists.iter().enumerate() {
        let Some(pic_url) = artist
            .pic_url
            .as_deref()
            .map(str::trim)
            .filter(|url| url.starts_with("https://") || url.starts_with("http://"))
        else {
            continue;
        };
        let score = artist_match_score(query, artist);
        if score <= 0 {
            continue;
        }
        let is_better = match best {
            None => true,
            Some((best_score, best_index, _)) => {
                score > best_score || (score == best_score && index < best_index)
            }
        };
        if is_better {
            best = Some((score, index, pic_url));
        }
    }
    best.map(|(_, _, url)| url.to_string())
}

/// 给网易云图片 URL 追加缩放参数，只下载 300×300 的头像，减少流量与解码耗时。
fn with_resize_param(url: &str) -> String {
    if url.contains("param=") {
        return url.to_string();
    }
    let separator = if url.contains('?') { '&' } else { '?' };
    format!("{url}{separator}param={AVATAR_SIZE}y{AVATAR_SIZE}")
}

async fn curl_fetch(url: &str, timeout_secs: u64, max_bytes: usize) -> Result<Vec<u8>, String> {
    let timeout = timeout_secs.to_string();
    let max_size = max_bytes.to_string();
    let mut command = tokio::process::Command::new("curl");
    command.args([
        "-sS",
        "-L",
        "--fail",
        "--max-time",
        &timeout,
        "--max-filesize",
        &max_size,
        "-A",
        USER_AGENT,
        "-H",
        "Referer: https://music.163.com/",
        "--",
        url,
    ]);
    // Windows：curl 是控制台程序，不加 CREATE_NO_WINDOW 时每请求一次头像就会弹出一个黑框终端；
    // 歌手页 / 列表批量取头像时会连续闪出多个终端窗口。这里统一隐藏子进程窗口。
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let output = command
        .output()
        .await
        .map_err(|e| format!("启动 curl 失败: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "curl 请求失败 ({}): {}",
            output.status,
            stderr.trim()
        ));
    }
    if output.stdout.len() > max_bytes {
        return Err("响应超过大小上限".to_string());
    }
    Ok(output.stdout)
}

fn process_avatar_image(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let image = image::load_from_memory(bytes).map_err(|e| format!("头像解码失败: {e}"))?;
    // 居中裁成正方形并缩放到 300×300；无论上游返回 PNG 还是 JPEG 都统一编码为 JPEG
    let square = image
        .resize_to_fill(
            AVATAR_SIZE,
            AVATAR_SIZE,
            image::imageops::FilterType::Lanczos3,
        )
        .to_rgb8();
    crate::thumbnail::encode_jpeg(&square, AVATAR_QUALITY)
}

async fn fetch_remote_avatar(artist: &str) -> Result<Option<Vec<u8>>, String> {
    let search_url = format!(
        "https://music.163.com/api/search/get/web?s={}&type=100&limit=8&offset=0",
        percent_encode(artist)
    );
    let body = curl_fetch(&search_url, 8, MAX_JSON_BYTES).await?;
    let parsed: SearchResponse =
        serde_json::from_slice(&body).map_err(|e| format!("解析歌手搜索结果失败: {e}"))?;
    let artists = parsed
        .result
        .and_then(|result| result.artists)
        .unwrap_or_default();
    let Some(pic_url) = select_artist_pic(artist, &artists) else {
        return Ok(None);
    };

    let image_url = with_resize_param(&pic_url);
    let raw = curl_fetch(&image_url, 10, MAX_IMAGE_BYTES).await?;
    let processed = tokio::task::spawn_blocking(move || process_avatar_image(&raw))
        .await
        .map_err(|e| format!("头像处理任务失败: {e}"))??;
    Ok(Some(processed))
}

/// 歌手头像缓存目录：本地数据目录下的 `artist_avatars/`，由 `cover_cache_dir`
/// 统一解析并进程内缓存（与 `covers/`、`thumbnails/` 同一治理层）。
pub fn artist_avatar_cache_dir() -> Result<PathBuf, String> {
    crate::cover_cache_dir::resolve_data_subdir(AVATAR_CACHE_DIR_NAME)
}

fn avatar_file_name(artist: &str) -> String {
    let hash = md5::compute(normalize_artist_name(artist).as_bytes());
    format!("{hash:x}.jpg")
}

fn avatar_cache_path_in(dir: &Path, artist: &str) -> PathBuf {
    dir.join(avatar_file_name(artist))
}

fn avatar_cache_path(artist: &str) -> Result<PathBuf, String> {
    let dir = artist_avatar_cache_dir()?;
    Ok(avatar_cache_path_in(&dir, artist))
}

/// 主音乐文件夹持久化资料目录里的歌手头像路径（`JlocalData/artist_avatars/<hash>.jpg`）。
fn durable_avatar_path(artist: &str) -> Option<PathBuf> {
    let root = crate::library_data::active_primary_root()?;
    Some(crate::library_data::artist_avatar_path(
        &root,
        &avatar_file_name(artist),
    ))
}

fn is_avatar_cache_filename(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".jpg") else {
        return false;
    };
    stem.len() == 32 && stem.bytes().all(|b| b.is_ascii_hexdigit())
}

/// 读取缓存头像并做 JPEG 结构校验；空文件/截断/损坏会清理，让上层重新抓取。
fn read_valid_avatar_file(path: &Path) -> Option<Vec<u8>> {
    let bytes = fs::read(path).ok()?;
    if crate::thumbnail::is_valid_jpeg_bytes(&bytes) {
        return Some(bytes);
    }
    tracing::debug!("artist avatar cache invalid, removing: {:?}", path);
    let _ = fs::remove_file(path);
    None
}

/// 只读校验（用于资料目录里的权威头像：非法时跳过但不删除用户文件）。
fn read_valid_avatar_bytes_readonly(path: &Path) -> Option<Vec<u8>> {
    let bytes = fs::read(path).ok()?;
    if crate::thumbnail::is_valid_jpeg_bytes(&bytes) {
        Some(bytes)
    } else {
        tracing::debug!("artist avatar durable file invalid, ignored: {:?}", path);
        None
    }
}

/// 原子写头像缓存：临时文件 `write_all` 后 rename，失败清理临时文件。
/// 头像属于可重新抓取的派生缓存，不做逐文件 fsync；读取侧仍校验 JPEG 完整性。
fn write_avatar_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create avatar dir: {}", e))?;
    }
    let base = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("avatar.jpg");
    let tmp_path = path.with_file_name(format!(".{}.{}.tmp", base, Uuid::new_v4()));
    let result = (|| -> Result<(), String> {
        let mut file =
            fs::File::create(&tmp_path).map_err(|e| format!("Failed to write avatar: {}", e))?;
        file.write_all(bytes)
            .map_err(|e| format!("Failed to write avatar: {}", e))?;
        drop(file);
        fs::rename(&tmp_path, path).map_err(|e| format!("Failed to commit avatar: {}", e))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

/// 按 mtime 最旧优先把歌手头像缓存目录压到预算内；仅处理本程序 32 位 hex 命名的
/// `.jpg`，跳过临时文件 / 外来文件 / 目录；当前写入文件与最新文件始终保留。
fn enforce_avatar_cache_budget_in_dir(
    dir: &Path,
    max_bytes: u64,
    protected: Option<&str>,
) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !is_avatar_cache_filename(&name) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        total = total.saturating_add(meta.len());
        files.push((entry.path(), meta.len(), modified));
    }
    if total <= max_bytes || files.is_empty() {
        return 0;
    }
    files.sort_by_key(|(_, _, modified)| *modified);
    let newest = files.len() - 1;
    let mut removed = 0usize;
    for (idx, (path, size, _)) in files.iter().enumerate() {
        if total <= max_bytes {
            break;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if idx == newest || protected == Some(name) {
            continue;
        }
        if fs::remove_file(path).is_ok() {
            total = total.saturating_sub(*size);
            removed += 1;
        }
    }
    removed
}

/// 同步应用缓存与主音乐文件夹资料目录中的歌手头像。
///
/// - 应用缓存已有但资料目录缺失 → 复制到资料目录（保留用户此前已缓存的头像）；
/// - 资料目录已有但缓存缺失/内容不同 → 以资料目录为准刷新缓存；
/// - 非法 JPEG / 非本程序命名文件不处理、不删除。
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct AvatarSyncOutcome {
    pub(crate) synced: usize,
    /// 资料目录变化是否实际改写/删除了应用缓存中的头像内容（供前端判断是否需失效内存头像缓存）。
    /// 仅「缓存→资料目录」的首次迁移不算，因为应用缓存内容没有变化。
    pub(crate) cache_changed: bool,
    /// 首次迁移是否已完成（无旧缓存 / 已有资料目录有效头像也算完成，可落标记避免重复判断）
    pub(crate) migration_completed: bool,
    /// 本轮资料目录里实际存在的有效头像文件名；资料目录读取失败时为 None（不清理缓存）
    pub(crate) durable_names: Option<HashSet<String>>,
}

/// 清理“上次同步过、现在资料目录已不存在”的头像缓存文件。
///
/// 只删除存在于 `previous` 但不在 `current` 里的安全命名文件，不改动其他缓存/外来文件。
/// 返回实际删除的数量。
pub(crate) fn remove_cached_avatars_missing_from_durable(
    previous: &HashSet<String>,
    current: &HashSet<String>,
    cache_dir: &Path,
) -> usize {
    let mut removed = 0usize;
    for name in previous.difference(current) {
        if !is_avatar_cache_filename(name) {
            continue;
        }
        let cache_path = cache_dir.join(name);
        if cache_path.is_file() && fs::remove_file(&cache_path).is_ok() {
            removed += 1;
        }
    }
    removed
}

pub(crate) fn sync_avatars_with_library(
    primary: &Path,
    migrate_cache_to_durable: bool,
) -> AvatarSyncOutcome {
    let durable_dir = crate::library_data::artist_avatars_dir(primary);
    let Ok(cache_dir) = artist_avatar_cache_dir() else {
        return AvatarSyncOutcome::default();
    };
    sync_avatars_in_dirs(&durable_dir, &cache_dir, migrate_cache_to_durable)
}

fn dir_has_valid_avatar(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !is_avatar_cache_filename(&name) {
            continue;
        }
        if read_valid_avatar_bytes_readonly(&entry.path()).is_some() {
            return true;
        }
    }
    false
}

fn sync_avatars_in_dirs(
    durable_dir: &Path,
    cache_dir: &Path,
    migrate_cache_to_durable: bool,
) -> AvatarSyncOutcome {
    let mut outcome = AvatarSyncOutcome {
        synced: 0,
        cache_changed: false,
        migration_completed: false,
        durable_names: None,
    };
    if let Err(e) = fs::create_dir_all(durable_dir) {
        tracing::warn!(
            "Failed to create durable artist avatar dir {:?}: {}",
            durable_dir,
            e
        );
        return outcome;
    }
    let mut synced = 0usize;
    let mut cache_changed = false;
    let mut migration_completed = true;

    // 缓存 → 资料目录：仅在尚未完成迁移、且资料目录没有有效头像时补一份。
    // 这样 JfixMusic / 用户预先创建的空目录也能迁移旧缓存；但一旦资料目录里已经有头像
    // （或迁移标记已落盘），之后外部删除头像不会被缓存复活。
    if migrate_cache_to_durable && !dir_has_valid_avatar(durable_dir) {
        match fs::read_dir(cache_dir) {
            Ok(entries) => {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if !is_avatar_cache_filename(&name) {
                        continue;
                    }
                    let dest = durable_dir.join(&name);
                    if dest.exists() {
                        continue;
                    }
                    if let Some(bytes) = read_valid_avatar_bytes_readonly(&entry.path()) {
                        if write_avatar_atomic(&dest, &bytes).is_ok() {
                            synced += 1;
                        }
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                tracing::warn!(
                    "Failed to read artist avatar cache dir {:?} for migration: {}",
                    cache_dir,
                    e
                );
                migration_completed = false;
            }
        }
    }

    // 资料目录 → 缓存（资料目录权威，变化时刷新缓存），同时收集有效 durable 名单供
    // 外层清理“已经被外部删除的 durable 头像”对应的应用缓存。
    let durable_names = match fs::read_dir(durable_dir) {
        Ok(entries) => {
            let mut names = HashSet::new();
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !is_avatar_cache_filename(&name) {
                    continue;
                }
                let Some(bytes) = read_valid_avatar_bytes_readonly(&entry.path()) else {
                    continue;
                };
                names.insert(name.clone());
                let cache_path = cache_dir.join(&name);
                if fs::read(&cache_path).ok().as_deref() == Some(bytes.as_slice()) {
                    continue;
                }
                if write_avatar_atomic(&cache_path, &bytes).is_ok() {
                    synced += 1;
                    cache_changed = true;
                }
            }
            Some(names)
        }
        Err(e) => {
            tracing::warn!(
                "Failed to read durable artist avatar dir {:?}: {}",
                durable_dir,
                e
            );
            None
        }
    };

    if synced > 0 {
        let _ = enforce_avatar_cache_budget_in_dir(cache_dir, MAX_ARTIST_AVATAR_CACHE_BYTES, None);
        tracing::info!(
            "Synced {} artist avatar file(s) with library data dir",
            synced
        );
    }
    outcome.synced = synced;
    outcome.cache_changed = cache_changed;
    outcome.migration_completed = migration_completed;
    outcome.durable_names = durable_names;
    outcome
}

/// 把资料目录命中的权威头像镜像到应用缓存；内容一致时跳过重写，避免每次读取都刷盘。
fn mirror_avatar_bytes_to_cache(cache_path: &Path, bytes: &[u8]) -> Result<bool, String> {
    if fs::read(cache_path).ok().as_deref() == Some(bytes) {
        return Ok(false);
    }
    write_avatar_atomic(cache_path, bytes)?;
    Ok(true)
}

/// 获取歌手头像（JPEG base64）。命中磁盘缓存直接返回；未命中时在线抓取并缓存。
/// 任何失败都返回 None，由前端降级为歌手首字头像。
pub async fn get_artist_avatar(artist: &str) -> Option<String> {
    let trimmed = artist.trim();
    if trimmed.is_empty() {
        return None;
    }
    let cache_path = match avatar_cache_path(trimmed) {
        Ok(path) => path,
        Err(error) => {
            tracing::warn!("artist avatar cache path error: {}", error);
            return None;
        }
    };

    // 1. 主音乐文件夹资料目录为权威源（外部工具放入的头像优先，应用缓存被清理后仍可恢复）
    let durable_path = durable_avatar_path(trimmed);
    if let Some(path) = durable_path.as_deref() {
        if let Some(bytes) = read_valid_avatar_bytes_readonly(path) {
            if let Err(error) = mirror_avatar_bytes_to_cache(&cache_path, &bytes) {
                tracing::debug!("artist avatar cache mirror failed: {}", error);
            }
            return Some(STANDARD.encode(bytes));
        }
    }

    // 2. 应用数据目录缓存
    if let Some(bytes) = read_valid_avatar_file(&cache_path) {
        return Some(STANDARD.encode(bytes));
    }

    match fetch_remote_avatar(trimmed).await {
        Ok(Some(bytes)) => {
            if let Some(path) = durable_path.as_deref() {
                // 缺失或损坏（空/截断）时都写回有效头像；已存在有效文件时不覆盖。
                if read_valid_avatar_bytes_readonly(path).is_none() {
                    if let Err(error) = write_avatar_atomic(path, &bytes) {
                        tracing::debug!("artist avatar durable write failed: {}", error);
                    }
                }
            }
            match write_avatar_atomic(&cache_path, &bytes) {
                Ok(()) => {
                    if let Some(dir) = cache_path.parent() {
                        let _ = enforce_avatar_cache_budget_in_dir(
                            dir,
                            MAX_ARTIST_AVATAR_CACHE_BYTES,
                            cache_path.file_name().and_then(|n| n.to_str()),
                        );
                    }
                }
                Err(error) => {
                    tracing::debug!("artist avatar cache write failed: {}", error);
                }
            }
            Some(STANDARD.encode(bytes))
        }
        Ok(None) => {
            tracing::debug!("artist avatar not matched: {}", trimmed);
            None
        }
        Err(error) => {
            tracing::debug!("artist avatar fetch failed for {}: {}", trimmed, error);
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn artist(name: &str, pic: Option<&str>, alias: &[&str]) -> NetEaseArtist {
        NetEaseArtist {
            name: name.to_string(),
            pic_url: pic.map(str::to_string),
            alias: alias.iter().map(|s| s.to_string()).collect(),
            alia: vec![],
        }
    }

    #[test]
    fn percent_encode_handles_chinese_and_spaces() {
        assert_eq!(percent_encode("周杰伦"), "%E5%91%A8%E6%9D%B0%E4%BC%A6");
        assert_eq!(percent_encode("Taylor Swift"), "Taylor%20Swift");
    }

    #[test]
    fn normalize_ignores_case_spaces_and_punctuation() {
        assert_eq!(normalize_artist_name("G.E.M. 邓紫棋"), "gem邓紫棋");
        assert_eq!(normalize_artist_name(" Round_2 "), "round2");
    }

    #[test]
    fn select_picks_exact_match_and_rejects_unrelated() {
        let list = vec![
            artist("周杰伦.粉", Some("https://p1.music.126.net/wrong.jpg"), &[]),
            artist(
                "周杰伦",
                Some("https://p1.music.126.net/right.jpg"),
                &["Jay Chou"],
            ),
        ];
        assert_eq!(
            select_artist_pic("周杰伦", &list).as_deref(),
            Some("https://p1.music.126.net/right.jpg")
        );
        assert_eq!(select_artist_pic("薛之谦", &list), None);
    }

    #[test]
    fn select_matches_alias_and_normalized_name() {
        let list = vec![
            artist(
                "Taylor Swift",
                Some("https://p1.music.126.net/taylor.jpg"),
                &[],
            ),
            artist(
                "G.E.M. 邓紫棋",
                Some("https://p1.music.126.net/gem.jpg"),
                &[],
            ),
        ];
        assert_eq!(
            select_artist_pic("G.E.M.邓紫棋", &list).as_deref(),
            Some("https://p1.music.126.net/gem.jpg")
        );
        assert_eq!(
            select_artist_pic("taylor swift", &list).as_deref(),
            Some("https://p1.music.126.net/taylor.jpg")
        );
    }

    #[test]
    fn resize_param_appended_once() {
        assert_eq!(
            with_resize_param("https://p1.music.126.net/a.jpg"),
            "https://p1.music.126.net/a.jpg?param=300y300"
        );
        assert_eq!(
            with_resize_param("https://p1.music.126.net/a.jpg?x=1"),
            "https://p1.music.126.net/a.jpg?x=1&param=300y300"
        );
        let already = "https://p1.music.126.net/a.jpg?param=100y100";
        assert_eq!(with_resize_param(already), already);
    }

    #[test]
    fn cache_dir_uses_shared_cover_cache_root() {
        let dir = artist_avatar_cache_dir().unwrap();
        let expected = crate::cover_cache_dir::resolve_data_subdir(AVATAR_CACHE_DIR_NAME).unwrap();
        assert_eq!(dir, expected);
        assert!(dir.ends_with(AVATAR_CACHE_DIR_NAME));
        // 统一缓存目录位于本地数据目录，不再放在音乐文件夹 `.jlocal` 下
        let local_data = crate::paths::get_local_data_dir().unwrap();
        assert_eq!(dir, local_data.join(AVATAR_CACHE_DIR_NAME));

        let tmp = tempfile::TempDir::new().unwrap();
        let path = avatar_cache_path_in(tmp.path(), "G.E.M. 邓紫棋");
        let hash = md5::compute(normalize_artist_name("G.E.M. 邓紫棋").as_bytes());
        assert_eq!(
            path.file_name().unwrap().to_string_lossy(),
            format!("{hash:x}.jpg")
        );
        // 同一歌手的别名写法（大小写 / 空格 / 标点不同）必须命中同一缓存文件
        assert_eq!(avatar_cache_path_in(tmp.path(), "gem邓紫棋"), path);
    }

    fn valid_jpeg_fixture() -> Vec<u8> {
        vec![
            0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F', 0x00, 0x01, 0x01, 0x00,
            0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xD9,
        ]
    }

    fn set_mtime_minute(path: &Path, minute: u32) {
        let _ = std::process::Command::new("touch")
            .args(["-t", &format!("1970010100{:02}", minute)])
            .arg(path)
            .status();
    }

    #[test]
    fn corrupt_cached_avatar_is_removed_and_not_reused() {
        let tmp = tempfile::TempDir::new().unwrap();
        let cache_path = tmp.path().join("corrupt.jpg");
        for bad in [b"not-a-jpeg".as_slice(), &[0xFF, 0xD8, 0xFF], &[]] {
            fs::write(&cache_path, bad).unwrap();
            assert!(read_valid_avatar_file(&cache_path).is_none());
            assert!(!cache_path.exists(), "损坏/截断头像缓存应被删除: {bad:?}");
        }

        let valid = valid_jpeg_fixture();
        fs::write(&cache_path, &valid).unwrap();
        assert_eq!(
            read_valid_avatar_file(&cache_path).as_deref(),
            Some(valid.as_slice())
        );
    }

    #[test]
    fn avatar_cache_budget_evicts_oldest_and_keeps_protected_and_foreign_files() {
        let dir = tempfile::TempDir::new().unwrap();
        let names: Vec<String> = (0..3).map(|i| format!("{:032x}.jpg", i + 1)).collect();
        for name in &names {
            fs::write(dir.path().join(name), vec![0u8; 100]).unwrap();
        }
        set_mtime_minute(&dir.path().join(&names[0]), 1);
        set_mtime_minute(&dir.path().join(&names[1]), 2);
        set_mtime_minute(&dir.path().join(&names[2]), 3);
        let foreign = dir.path().join("note.txt");
        fs::write(&foreign, b"keep me").unwrap();
        let hidden_tmp = dir.path().join(".tmp-file.jpg");
        fs::write(&hidden_tmp, b"tmp").unwrap();

        let removed = enforce_avatar_cache_budget_in_dir(dir.path(), 200, Some(names[2].as_str()));
        assert_eq!(removed, 1, "只应淘汰最旧的一张头像");
        assert!(!dir.path().join(&names[0]).exists());
        assert!(dir.path().join(&names[1]).exists());
        assert!(dir.path().join(&names[2]).exists());
        assert!(foreign.exists(), "外来文件不能被头像淘汰误删");
        assert!(hidden_tmp.exists(), "非本程序命名文件不能被头像淘汰误删");

        // 只有被保护文件会超预算时保留（宁可略超也不删当前刚写入的头像）
        let removed = enforce_avatar_cache_budget_in_dir(dir.path(), 50, None);
        assert_eq!(removed, 1);
        assert!(dir.path().join(&names[2]).exists(), "最新文件必须保留");
    }

    #[test]
    fn avatar_sync_migrates_cache_into_precreated_empty_durable_dir() {
        let tmp = tempfile::TempDir::new().unwrap();
        let durable_dir = tmp.path().join("durable");
        let cache_dir = tmp.path().join("cache");
        // 模拟 JfixMusic / 用户事先建好空目录的场景
        fs::create_dir_all(&durable_dir).unwrap();
        fs::create_dir_all(&cache_dir).unwrap();

        let name = avatar_file_name("周杰伦");
        let bytes = valid_jpeg_fixture();
        fs::write(cache_dir.join(&name), &bytes).unwrap();

        let outcome = sync_avatars_in_dirs(&durable_dir, &cache_dir, true);
        assert_eq!(
            outcome,
            AvatarSyncOutcome {
                synced: 1,
                cache_changed: false,
                migration_completed: true,
                durable_names: Some(HashSet::from([name.clone()])),
            }
        );
        assert_eq!(fs::read(durable_dir.join(&name)).unwrap(), bytes);
    }

    #[test]
    fn avatar_sync_does_not_resurrect_when_durable_dir_already_has_avatar() {
        let tmp = tempfile::TempDir::new().unwrap();
        let durable_dir = tmp.path().join("durable");
        let cache_dir = tmp.path().join("cache");
        fs::create_dir_all(&durable_dir).unwrap();
        fs::create_dir_all(&cache_dir).unwrap();

        let keep_name = avatar_file_name("保留歌手");
        let extra_name = avatar_file_name("旧缓存歌手");
        let keep_bytes = valid_jpeg_fixture();
        let extra_bytes = vec![0xFF, 0xD8, 0x01, 0x02, 0xFF, 0xD9];
        fs::write(durable_dir.join(&keep_name), &keep_bytes).unwrap();
        fs::write(cache_dir.join(&keep_name), &keep_bytes).unwrap();
        fs::write(cache_dir.join(&extra_name), &extra_bytes).unwrap();

        let outcome = sync_avatars_in_dirs(&durable_dir, &cache_dir, true);
        assert!(outcome.migration_completed);
        assert!(durable_dir.join(&keep_name).exists());
        assert!(
            !durable_dir.join(&extra_name).exists(),
            "资料目录已有有效头像时，不应把旧缓存里的其他头像重新迁移进来"
        );
        assert!(cache_dir.join(&extra_name).exists());
    }

    #[test]
    fn avatar_sync_after_migration_does_not_resurrect_deleted_durable_avatar() {
        let tmp = tempfile::TempDir::new().unwrap();
        let durable_dir = tmp.path().join("durable");
        let cache_dir = tmp.path().join("cache");
        fs::create_dir_all(&durable_dir).unwrap();
        fs::create_dir_all(&cache_dir).unwrap();

        let name = avatar_file_name("已删除头像");
        fs::write(cache_dir.join(&name), valid_jpeg_fixture()).unwrap();

        let outcome = sync_avatars_in_dirs(&durable_dir, &cache_dir, false);
        assert_eq!(
            outcome,
            AvatarSyncOutcome {
                synced: 0,
                cache_changed: false,
                migration_completed: true,
                durable_names: Some(HashSet::new()),
            }
        );
        assert!(!durable_dir.join(&name).exists());
    }

    #[test]
    fn reconcile_removes_cache_for_deleted_durable_avatars_only() {
        let tmp = tempfile::TempDir::new().unwrap();
        let cache_dir = tmp.path();
        let deleted = avatar_file_name("已删除歌手");
        let kept = avatar_file_name("保留歌手");
        let bytes = valid_jpeg_fixture();
        fs::write(cache_dir.join(&deleted), &bytes).unwrap();
        fs::write(cache_dir.join(&kept), &bytes).unwrap();
        fs::write(cache_dir.join("note.txt"), b"keep me").unwrap();

        let previous = HashSet::from([deleted.clone(), kept.clone()]);
        let current = HashSet::from([kept.clone()]);
        let removed = remove_cached_avatars_missing_from_durable(&previous, &current, cache_dir);

        assert_eq!(removed, 1);
        assert!(!cache_dir.join(&deleted).exists());
        assert!(cache_dir.join(&kept).exists());
        assert!(cache_dir.join("note.txt").exists());
    }

    #[test]
    fn durable_avatar_mirror_skips_identical_cache_write() {
        let tmp = tempfile::TempDir::new().unwrap();
        let cache_path = tmp.path().join("avatar.jpg");
        let bytes = valid_jpeg_fixture();
        let other_bytes = vec![0xFF, 0xD8, 0x01, 0x02, 0xFF, 0xD9];

        assert_eq!(mirror_avatar_bytes_to_cache(&cache_path, &bytes), Ok(true));
        assert_eq!(
            mirror_avatar_bytes_to_cache(&cache_path, &bytes),
            Ok(false),
            "缓存内容一致时不应重复原子重写"
        );
        assert_eq!(
            mirror_avatar_bytes_to_cache(&cache_path, &other_bytes),
            Ok(true)
        );
        assert_eq!(fs::read(&cache_path).unwrap(), other_bytes);
    }

    #[test]
    fn avatar_sync_reports_cache_changed_only_when_cache_content_is_rewritten() {
        let tmp = tempfile::TempDir::new().unwrap();
        let durable_dir = tmp.path().join("durable");
        let cache_dir = tmp.path().join("cache");
        fs::create_dir_all(&durable_dir).unwrap();
        fs::create_dir_all(&cache_dir).unwrap();

        let name = avatar_file_name("周杰伦");
        let durable_bytes = valid_jpeg_fixture();
        fs::write(durable_dir.join(&name), &durable_bytes).unwrap();

        let first = sync_avatars_in_dirs(&durable_dir, &cache_dir, false);
        assert_eq!(first.synced, 1);
        assert!(
            first.cache_changed,
            "资料目录头像首次镜像到缓存应标记缓存已变化"
        );
        assert_eq!(fs::read(cache_dir.join(&name)).unwrap(), durable_bytes);

        let second = sync_avatars_in_dirs(&durable_dir, &cache_dir, false);
        assert_eq!(second.synced, 0);
        assert!(
            !second.cache_changed,
            "资料目录与缓存内容一致时不应标记缓存变化"
        );

        let other_bytes = vec![0xFF, 0xD8, 0x01, 0x02, 0xFF, 0xD9];
        fs::write(durable_dir.join(&name), &other_bytes).unwrap();
        let third = sync_avatars_in_dirs(&durable_dir, &cache_dir, false);
        assert_eq!(third.synced, 1);
        assert!(
            third.cache_changed,
            "资料目录头像内容变化并重写缓存时应标记缓存已变化"
        );
        assert_eq!(fs::read(cache_dir.join(&name)).unwrap(), other_bytes);
    }

    /// 手动验收用：真实联网请求网易云搜索接口与头像 CDN（music.163.com），依赖网络可达性、
    /// 接口可用性、地域与限流，在离线环境 / CI 上天然不稳定（flaky），故默认 `#[ignore]`，
    /// 不参与常规 `cargo test`。离线可覆盖的归一化 / 匹配 / 缩放 / 缓存逻辑已由上方单元测试覆盖。
    /// 手动运行：`cargo test artist_avatar::tests::live_fetch -- --ignored`
    #[tokio::test]
    #[ignore]
    async fn live_fetch_returns_jpeg_avatar() {
        let bytes = fetch_remote_avatar("周杰伦")
            .await
            .expect("network fetch should not error")
            .expect("artist should match");
        assert!(bytes.len() > 1000);
        assert_eq!(&bytes[..2], &[0xFF, 0xD8], "should be JPEG");
    }
}
