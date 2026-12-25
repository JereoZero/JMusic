//! 歌手头像抓取与本地缓存。
//!
//! 歌手头像不再复用专辑封面：按歌手名在网易云音乐公开搜索接口里匹配同名歌手，
//! 下载头像（300×300）并转成 JPEG，缓存目录统一并入 `cover_cache_dir` 管理的
//! 本地数据目录 `artist_avatars/`（与封面原图 / 缩略图同级治理）；旧版放在主音乐
//! 文件夹 `.jlocal/artist_avatars/` 的头像会在首次读取时按需迁移过来并删除旧副本。
//! 离线、未匹配或网络失败时返回 None，由前端显示歌手首字渐变占位头像，不影响正常使用。
//!
//! 网络请求通过系统自带的 `curl` 执行（macOS / Windows 10+ / 常见 Linux 均自带），
//! 避免为一个可选的头像功能给安装包引入整套 TLS 依赖；URL 由本模块手动 percent-encode，
//! 传给 curl 的参数全部是 ASCII，不受 Windows 命令行编码影响。

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};

const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const AVATAR_SIZE: u32 = 300;
const AVATAR_QUALITY: u8 = 86;
const MAX_JSON_BYTES: usize = 2_000_000;
const MAX_IMAGE_BYTES: usize = 5_000_000;
const AVATAR_CACHE_DIR_NAME: &str = "artist_avatars";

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

/// 旧版缓存位置（`<主音乐文件夹>/.jlocal/artist_avatars/`），仅用于读取迁移。
fn legacy_avatar_cache_path(music_folder: &Path, artist: &str) -> PathBuf {
    avatar_cache_path_in(
        &music_folder
            .join(crate::paths::LIBRARY_DIR_NAME)
            .join(AVATAR_CACHE_DIR_NAME),
        artist,
    )
}

/// 先读新缓存；未命中时尝试从旧音乐目录迁移（写新缓存并删除旧副本）。
/// 任何 IO 失败都静默回落，让调用方继续走在线抓取或占位头像。
fn read_cached_or_migrate_avatar(cache_path: &Path, legacy_path: Option<&Path>) -> Option<Vec<u8>> {
    if let Ok(bytes) = fs::read(cache_path) {
        if !bytes.is_empty() {
            return Some(bytes);
        }
    }
    let legacy_path = legacy_path?;
    let bytes = fs::read(legacy_path).ok()?;
    if bytes.is_empty() {
        return None;
    }
    if let Some(parent) = cache_path.parent() {
        if let Err(error) = fs::create_dir_all(parent) {
            tracing::debug!("artist avatar legacy cache dir create failed: {}", error);
            return Some(bytes);
        }
    }
    if let Err(error) = fs::write(cache_path, &bytes) {
        tracing::debug!("artist avatar legacy cache migrate failed: {}", error);
    } else {
        let _ = fs::remove_file(legacy_path);
    }
    Some(bytes)
}

/// 获取歌手头像（JPEG base64）。命中磁盘缓存直接返回；未命中时在线抓取并缓存。
/// `music_folder` 仅用于定位旧版 `.jlocal/artist_avatars/` 做一次性迁移。
/// 任何失败都返回 None，由前端降级为歌手首字头像。
pub async fn get_artist_avatar(artist: &str, music_folder: Option<&Path>) -> Option<String> {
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

    let legacy_path = music_folder.map(|folder| legacy_avatar_cache_path(folder, trimmed));
    if let Some(bytes) = read_cached_or_migrate_avatar(&cache_path, legacy_path.as_deref()) {
        return Some(STANDARD.encode(bytes));
    }

    match fetch_remote_avatar(trimmed).await {
        Ok(Some(bytes)) => {
            if let Err(error) = fs::write(&cache_path, &bytes) {
                tracing::debug!("artist avatar cache write failed: {}", error);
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

    #[test]
    fn reads_and_migrates_legacy_music_folder_avatar() {
        let tmp = tempfile::TempDir::new().unwrap();
        let new_dir = tmp.path().join("appdata/artist_avatars");
        let music_dir = tmp.path().join("music");
        let legacy_dir = music_dir.join(".jlocal").join("artist_avatars");
        fs::create_dir_all(&legacy_dir).unwrap();
        let cache_path = avatar_cache_path_in(&new_dir, "周杰伦");
        let legacy_path = legacy_avatar_cache_path(&music_dir, "周杰伦");
        assert_eq!(legacy_path, avatar_cache_path_in(&legacy_dir, "周杰伦"));
        fs::write(&legacy_path, b"legacy-avatar").unwrap();

        let loaded = read_cached_or_migrate_avatar(&cache_path, Some(&legacy_path)).unwrap();
        assert_eq!(loaded, b"legacy-avatar");
        assert_eq!(fs::read(&cache_path).unwrap(), b"legacy-avatar");
        assert!(!legacy_path.exists(), "迁移成功后应清理旧目录副本");

        // 新缓存命中后无需旧路径，继续返回同一头像
        assert_eq!(
            read_cached_or_migrate_avatar(&cache_path, None).as_deref(),
            Some(b"legacy-avatar".as_slice())
        );

        // 空文件不迁移
        let empty_cache = tmp.path().join("empty-cache").join("a.jpg");
        let empty_legacy = tmp.path().join("empty-legacy").join("a.jpg");
        fs::create_dir_all(empty_legacy.parent().unwrap()).unwrap();
        fs::write(&empty_legacy, b"").unwrap();
        assert!(read_cached_or_migrate_avatar(&empty_cache, Some(&empty_legacy)).is_none());
        assert!(!empty_cache.exists());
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
