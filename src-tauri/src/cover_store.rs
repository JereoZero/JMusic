//! 封面文件缓存。
//!
//! 历史实现把每首歌的封面以 base64 存在 `songs.cover` 列里，大曲库下会让
//! SQLite 膨胀到数 GB，批量取封面时还会把整张原图读进内存。
//!
//! 现在改为：封面写入本地 `covers/` 目录，DB 的 `cover` 列只存 `file:{文件名}`
//! 这样的短 token。读取侧兼容旧数据（不以 `file:` 开头的值仍按 base64 解码），
//! 启动后由 [`migrate_legacy_covers`] 在后台把旧记录逐批迁移到文件。

use base64::{engine::general_purpose::STANDARD, Engine as _};
use md5::compute as md5_compute;
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::database::Database;

/// DB 中「封面已落盘」的 token 前缀。旧数据是纯 base64，不带该前缀。
pub const COVER_TOKEN_PREFIX: &str = "file:";

/// 孤儿封面清理的最小存活时间：避免删除刚写入、DB 尚未更新的文件。
const ORPHAN_MIN_AGE: Duration = Duration::from_secs(60 * 60);

/// 封面原图磁盘缓存预算：超过后按最旧优先淘汰到预算内。
///
/// 384 MB 取 256–512 MB 中段：普通封面约 0.3–1 MB，可容纳约 400–1000 张；
/// 缩略图走独立缓存目录，不计入此预算。
const MAX_COVER_CACHE_BYTES: u64 = 384 * 1024 * 1024;

/// 磁盘封面缓存统计（按文件大小估算，不查曲库）。
///
/// 暂未挂 Tauri 命令：后续如需在设置页 / 诊断页展示缓存占用，再在命令层暴露。
#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CoverCacheStats {
    pub file_count: usize,
    pub total_bytes: u64,
}

/// 原图封面落盘目录（本地数据目录下的 `covers/`），解析结果由共享缓存目录模块持有。
fn get_covers_dir() -> Result<PathBuf, String> {
    crate::cover_cache_dir::resolve_data_subdir("covers")
}

fn path_hash(path: &str) -> String {
    format!("{:x}", md5_compute(path.as_bytes()))
}

fn data_hash(data: &[u8]) -> String {
    format!("{:x}", md5_compute(data))
}

fn is_safe_filename(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains('/') && !name.contains('\\')
}

/// 原子写入：先写临时文件再 rename，避免进程中断后留下截断的封面。
fn write_atomic(dir: &Path, filename: &str, data: &[u8]) -> Result<(), String> {
    if !is_safe_filename(filename) {
        return Err("Invalid cover filename".to_string());
    }
    let final_path = dir.join(filename);
    if final_path.exists() {
        // 只有「内容完整且与本次数据一致」才复用；0 字节截断或内容损坏/不一致都重写，
        // 避免坏封面按文件名永久复用（内容寻址下同名正常应完全一致）。
        if let Ok(existing) = fs::read(&final_path) {
            if !existing.is_empty() && existing == data {
                return Ok(());
            }
        }
    }

    let tmp_path = dir.join(format!(".{}.{}.tmp", filename, Uuid::new_v4()));
    let result = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create cover file: {}", e))?;
        file.write_all(data)
            .map_err(|e| format!("Failed to write cover: {}", e))?;
        file.sync_all()
            .map_err(|e| format!("Failed to sync cover: {}", e))?;
        fs::rename(&tmp_path, &final_path).map_err(|e| format!("Failed to commit cover: {}", e))
    })();

    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

struct CoverEntry {
    path: PathBuf,
    name: String,
    size: u64,
    mtime: SystemTime,
}

/// 枚举目录下可由本缓存管理的普通封面文件：`.jpg` 普通文件，跳过点开头的临时文件与子目录。
fn collect_cover_entries(dir: &Path) -> Vec<CoverEntry> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || !name.ends_with(".jpg") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(mtime) = meta.modified() else {
            continue;
        };
        out.push(CoverEntry {
            path: entry.path(),
            name,
            size: meta.len(),
            mtime,
        });
    }
    out
}

/// 目录内封面文件统计（只按磁盘文件大小估算，不查曲库）。
#[allow(dead_code)]
fn stats_in_dir(dir: &Path) -> CoverCacheStats {
    let files = collect_cover_entries(dir);
    CoverCacheStats {
        file_count: files.len(),
        total_bytes: files.iter().map(|f| f.size).sum(),
    }
}

/// 读取封面原图磁盘缓存统计。
#[allow(dead_code)]
pub fn cover_cache_stats() -> Result<CoverCacheStats, String> {
    let dir = get_covers_dir()?;
    Ok(stats_in_dir(&dir))
}

/// 预算淘汰：超预算时按 mtime 最旧优先删除。
///
/// 保护策略：刚写入的文件（`protected`）与列表中最新的文件不删；临时文件 / 子目录 /
/// 非 `.jpg` 条目不参与。mtime 取修改时间（macOS atime 不可靠，不作为淘汰依据）。
fn enforce_budget_in_dir(dir: &Path, budget: u64, protected: Option<&str>) -> usize {
    let mut files = collect_cover_entries(dir);
    if files.is_empty() {
        return 0;
    }
    let mut total: u64 = files.iter().map(|f| f.size).sum();
    if total <= budget {
        return 0;
    }
    files.sort_by_key(|f| f.mtime);
    let newest = files.len() - 1;
    let mut removed = 0usize;
    for (idx, entry) in files.iter().enumerate() {
        if total <= budget {
            break;
        }
        if idx == newest || protected == Some(&entry.name) {
            continue;
        }
        if fs::remove_file(&entry.path).is_ok() {
            total = total.saturating_sub(entry.size);
            removed += 1;
        }
    }
    removed
}

/// 把嵌入封面存为按「歌曲路径 + 图片内容」命名的缓存文件。
///
/// 文件名携带内容哈希（不再使用源文件 mtime）：即使音频文件 mtime 未变，
/// 只修改内嵌封面（例如重新打标签后刷新元数据）也会得到新的 token，避免
/// `write_atomic` 复用旧文件导致刷新后仍显示旧封面。旧 token 由刷新路径回收。
pub fn save_cover_for_song(song_path: &str, data: &[u8]) -> Result<String, String> {
    let dir = get_covers_dir()?;
    save_cover_for_song_in_dir(&dir, song_path, data)
}

fn save_cover_for_song_in_dir(dir: &Path, song_path: &str, data: &[u8]) -> Result<String, String> {
    if data.is_empty() {
        return Err("Empty cover data".to_string());
    }
    let filename = format!("{}_{}.jpg", path_hash(song_path), data_hash(data));
    write_atomic(dir, &filename, data)?;
    let _ = enforce_budget_in_dir(dir, MAX_COVER_CACHE_BYTES, Some(&filename));
    Ok(format!("{}{}", COVER_TOKEN_PREFIX, filename))
}

/// 把同目录封面存为「按内容去重」的共享文件。
///
/// `folder.jpg` / `cover.jpg` 会被同一专辑的多首歌复用，按内容哈希命名可避免
/// 为每首歌复制一份相同图片。
pub fn save_shared_cover(data: &[u8]) -> Result<String, String> {
    let dir = get_covers_dir()?;
    save_shared_cover_in_dir(&dir, data)
}

fn save_shared_cover_in_dir(dir: &Path, data: &[u8]) -> Result<String, String> {
    if data.is_empty() {
        return Err("Empty cover data".to_string());
    }
    let filename = format!("shared_{}.jpg", data_hash(data));
    write_atomic(dir, &filename, data)?;
    let _ = enforce_budget_in_dir(dir, MAX_COVER_CACHE_BYTES, Some(&filename));
    Ok(format!("{}{}", COVER_TOKEN_PREFIX, filename))
}

pub fn save_cover_from_base64(song_path: &str, cover_base64: &str) -> Result<String, String> {
    let data = STANDARD
        .decode(cover_base64)
        .map_err(|e| format!("Invalid cover base64: {}", e))?;
    save_cover_for_song(song_path, &data)
}

/// 同目录封面（cover.jpg/folder.jpg）按内容哈希落盘，多个歌曲共享同一文件。
pub fn save_shared_cover_from_base64(cover_base64: &str) -> Result<String, String> {
    let data = STANDARD
        .decode(cover_base64)
        .map_err(|e| format!("Invalid cover base64: {}", e))?;
    save_shared_cover(&data)
}

pub fn is_file_token(value: &str) -> bool {
    value.starts_with(COVER_TOKEN_PREFIX)
}

/// 读取 DB 中的封面值（`file:` token 或旧 base64）为原始字节。
pub fn read_cover_bytes(value: &str) -> Option<Vec<u8>> {
    // 旧 base64 不需要访问缓存目录；只有 file: token 才解析目录，
    // 避免数据目录不可用时连历史封面也读不出来。
    if is_file_token(value) {
        let dir = get_covers_dir().ok()?;
        read_cover_bytes_in_dir(value, &dir)
    } else {
        STANDARD.decode(value).ok()
    }
}

fn read_cover_bytes_in_dir(value: &str, dir: &Path) -> Option<Vec<u8>> {
    if let Some(name) = value.strip_prefix(COVER_TOKEN_PREFIX) {
        if !is_safe_filename(name) {
            debug!("Rejected unsafe cover token: {}", name);
            return None;
        }
        match fs::read(dir.join(name)) {
            Ok(bytes) => Some(bytes),
            Err(e) => {
                debug!("Failed to read cover file {}: {}", name, e);
                None
            }
        }
    } else {
        STANDARD.decode(value).ok()
    }
}

/// 读取封面并重新编码为 base64（兼容需要直接展示原图的调用方）。
pub fn read_cover_base64(value: &str) -> Option<String> {
    if is_file_token(value) {
        let bytes = read_cover_bytes(value)?;
        Some(STANDARD.encode(bytes))
    } else {
        Some(value.to_string())
    }
}

/// 清理不再被任何歌曲引用的封面文件。
///
/// `valid_tokens` 为空时直接跳过：调用方取数失败时不能把整个缓存清空。
/// 只删除超过 [`ORPHAN_MIN_AGE`] 的文件，避免与「刚写入、DB 尚未更新」的并发路径竞争。
pub fn cleanup_orphan_covers(valid_tokens: &[String]) -> usize {
    let dir = match get_covers_dir() {
        Ok(d) => d,
        Err(e) => {
            warn!("cleanup_orphan_covers: {}", e);
            return 0;
        }
    };
    let removed = cleanup_orphan_covers_in_dir(&dir, valid_tokens, ORPHAN_MIN_AGE);
    if removed > 0 {
        info!("Removed {} orphan cover file(s)", removed);
    }
    removed
}

fn cleanup_orphan_covers_in_dir(dir: &Path, valid_tokens: &[String], min_age: Duration) -> usize {
    if valid_tokens.is_empty() {
        return 0;
    }

    let valid: HashSet<&str> = valid_tokens
        .iter()
        .filter_map(|v| v.strip_prefix(COVER_TOKEN_PREFIX))
        .filter(|name| is_safe_filename(name))
        .collect();

    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) => {
            warn!("cleanup_orphan_covers: {}", e);
            return 0;
        }
    };

    let now = SystemTime::now();
    let mut removed = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.ends_with(".jpg") || name.starts_with('.') || valid.contains(name.as_str()) {
            continue;
        }
        // 无法判断年龄时保守保留
        let old_enough = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| now.duration_since(t).ok())
            .is_some_and(|age| age >= min_age);
        if !old_enough {
            continue;
        }
        if fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }

    removed
}

/// 刷新元数据后立即回收「被替换掉的旧封面文件」。
///
/// 只删除出现在刷新前快照里、刷新后已不再被任何歌曲引用的 `file:` token；
/// 与 [`cleanup_orphan_covers`] 的 1 小时保护期不同，这里删除的是本次刷新
/// 刚刚替换下来的旧 token，不存在「刚写入但 DB 尚未更新」的竞态。
pub fn cleanup_replaced_covers(old_tokens: &[String], current_tokens: &[String]) -> usize {
    if old_tokens.is_empty() {
        return 0;
    }
    let Ok(dir) = get_covers_dir() else {
        return 0;
    };
    cleanup_replaced_covers_in_dir(&dir, old_tokens, current_tokens)
}

fn cleanup_replaced_covers_in_dir(
    dir: &Path,
    old_tokens: &[String],
    current_tokens: &[String],
) -> usize {
    let current: HashSet<&str> = current_tokens.iter().map(String::as_str).collect();
    let mut seen: HashSet<&str> = HashSet::new();
    let mut removed = 0usize;
    for token in old_tokens {
        let token = token.as_str();
        if current.contains(token) || !seen.insert(token) {
            continue;
        }
        let Some(name) = token.strip_prefix(COVER_TOKEN_PREFIX) else {
            continue;
        };
        if !is_safe_filename(name) || !name.ends_with(".jpg") || name.starts_with('.') {
            continue;
        }
        if fs::remove_file(dir.join(name)).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// 把历史遗留的 base64 封面逐批迁移为文件 token。
///
/// 分批（每批 20 条）避免一次性把大量 base64 读进内存；迁移按内容哈希落盘，
/// 不依赖源文件是否存在（外置盘未挂载时也能保留封面）。只有 base64 本身损坏
/// 的记录会被清空封面。
pub async fn migrate_legacy_covers(db: &Database) {
    let dir = match get_covers_dir() {
        Ok(dir) => dir,
        Err(e) => {
            warn!("Skipping cover migration: {}", e);
            return;
        }
    };
    migrate_legacy_covers_in_dir(db, dir).await;
}

async fn migrate_legacy_covers_in_dir(db: &Database, dir: PathBuf) {
    let mut migrated = 0usize;
    let mut failed = 0usize;

    loop {
        let rows = match db.get_legacy_cover_rows(20).await {
            Ok(rows) => rows,
            Err(e) => {
                warn!("Failed to load legacy covers: {}", e);
                break;
            }
        };
        if rows.is_empty() {
            break;
        }

        let mut db_failed = false;
        for (path, cover) in rows {
            // 仅「base64 损坏 / 空数据」才清空该条旧封面（无法恢复的无效值）。
            // 写盘失败（磁盘满、目录不可写、任务 join 失败）属于瞬时 IO 问题，
            // 必须保留原 base64 等下次启动重试 —— 此前用 `_ =>` 一并清空，
            // 一次磁盘故障就会把所有尚未迁移的历史封面永久抹掉。
            let data = match STANDARD.decode(&cover) {
                Ok(data) if !data.is_empty() => data,
                _ => {
                    failed += 1;
                    if let Err(e) = db.clear_song_cover(&path).await {
                        warn!("Failed to clear invalid cover: {}", e);
                        db_failed = true;
                        break;
                    }
                    continue;
                }
            };

            let dir_for_save = dir.clone();
            let saved =
                tokio::task::spawn_blocking(move || save_shared_cover_in_dir(&dir_for_save, &data))
                    .await;

            match saved {
                Ok(Ok(token)) => match db.update_song_cover(&path, &token).await {
                    Ok(()) => migrated += 1,
                    Err(e) => {
                        warn!("Failed to persist migrated cover token: {}", e);
                        db_failed = true;
                        break;
                    }
                },
                Ok(Err(e)) => {
                    warn!(
                        "Failed to write migrated cover (legacy cover kept for retry): {}",
                        e
                    );
                    db_failed = true;
                    break;
                }
                Err(e) => {
                    warn!(
                        "Cover migration task failed (legacy cover kept for retry): {}",
                        e
                    );
                    db_failed = true;
                    break;
                }
            }
        }

        if db_failed {
            break;
        }
    }

    if migrated > 0 || failed > 0 {
        info!(
            "Cover storage migration finished: {} migrated, {} invalid cleared",
            migrated, failed
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_base64_roundtrip() {
        let data = b"fake-cover-bytes";
        let b64 = STANDARD.encode(data);
        assert!(!is_file_token(&b64));
        assert_eq!(read_cover_bytes(&b64).as_deref(), Some(data.as_slice()));
        assert_eq!(read_cover_base64(&b64).as_deref(), Some(b64.as_str()));
    }

    #[test]
    fn rejects_path_traversal_token() {
        assert!(read_cover_bytes("file:../../etc/passwd").is_none());
        assert!(read_cover_bytes("file:a/b.jpg").is_none());
    }

    #[test]
    fn atomic_write_reuses_identical_and_rewrites_different_content() {
        let dir = tempfile::TempDir::new().unwrap();
        write_atomic(dir.path(), "cover.jpg", b"one").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"one");
        // 同名同内容复用：不产生额外临时文件
        write_atomic(dir.path(), "cover.jpg", b"one").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"one");
        // 同名但内容不一致（损坏 / 旧内容）：覆盖重写，不能永久复用坏文件
        write_atomic(dir.path(), "cover.jpg", b"two").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"two");
    }

    #[test]
    fn corrupt_existing_cover_is_rewritten() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("cover.jpg"), b"not-a-valid-jpeg").unwrap();
        write_atomic(dir.path(), "cover.jpg", b"good-cover-bytes").unwrap();
        assert_eq!(
            fs::read(dir.path().join("cover.jpg")).unwrap(),
            b"good-cover-bytes"
        );
    }

    #[test]
    fn save_for_song_roundtrip_in_temp_dir() {
        let dir = tempfile::TempDir::new().unwrap();
        let song = dir.path().join("song.mp3");
        fs::write(&song, b"audio").unwrap();

        let token =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), b"cover").unwrap();
        assert!(is_file_token(&token));
        assert_eq!(
            read_cover_bytes_in_dir(&token, dir.path()).as_deref(),
            Some(b"cover".as_slice())
        );

        // 同一张封面重复保存复用同一个内容寻址文件
        let token_same =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), b"cover").unwrap();
        assert_eq!(token, token_same);

        // 源文件 mtime 未变但封面内容变化：必须生成新 token 并写入新内容，
        // 不能被 write_atomic 的「已存在即 Ok」挡住而继续显示旧封面。
        let token2 =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), b"cover2").unwrap();
        assert_ne!(token, token2);
        assert_eq!(
            read_cover_bytes_in_dir(&token2, dir.path()).as_deref(),
            Some(b"cover2".as_slice())
        );

        // 刷新路径用新旧 token 快照回收被替换的旧封面
        assert!(dir
            .path()
            .join(token.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
        assert_eq!(
            cleanup_replaced_covers_in_dir(dir.path(), &[token.clone()], &[token2.clone()]),
            1
        );
        assert!(!dir
            .path()
            .join(token.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
        assert!(dir
            .path()
            .join(token2.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
    }

    #[test]
    fn cleanup_replaced_covers_keeps_still_referenced_and_unsafe_tokens() {
        let dir = tempfile::TempDir::new().unwrap();
        let a = save_shared_cover_in_dir(dir.path(), b"a").unwrap();
        let b = save_shared_cover_in_dir(dir.path(), b"b").unwrap();
        let unsafe_token = "file:../escape.jpg".to_string();
        let removed = cleanup_replaced_covers_in_dir(
            dir.path(),
            &[a.clone(), b.clone(), unsafe_token],
            &[b.clone()],
        );
        assert_eq!(removed, 1);
        assert!(!dir
            .path()
            .join(a.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
        assert!(dir
            .path()
            .join(b.strip_prefix(COVER_TOKEN_PREFIX).unwrap())
            .exists());
    }

    #[test]
    fn shared_cover_dedupes_by_content() {
        let dir = tempfile::TempDir::new().unwrap();
        let a = save_shared_cover_in_dir(dir.path(), b"same-image").unwrap();
        let b = save_shared_cover_in_dir(dir.path(), b"same-image").unwrap();
        assert_eq!(a, b);
        assert_eq!(
            read_cover_bytes_in_dir(&a, dir.path()).as_deref(),
            Some(b"same-image".as_slice())
        );
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[tokio::test]
    async fn migrates_legacy_base64_to_file_token() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");

        let song_path = tmp.path().join("song.mp3");
        fs::write(&song_path, b"audio").unwrap();
        let cover = b"legacy-cover-bytes";
        let song = crate::database::Song {
            id: "song-1".to_string(),
            title: "Song".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 180.0,
            path: song_path.to_string_lossy().to_string(),
            cover: Some(STANDARD.encode(cover)),
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        let covers_dir = tmp.path().join("covers");
        fs::create_dir_all(&covers_dir).unwrap();
        migrate_legacy_covers_in_dir(&db, covers_dir.clone()).await;

        assert!(db.get_legacy_cover_rows(10).await.unwrap().is_empty());
        let tokens = db.get_all_cover_tokens().await.unwrap();
        assert_eq!(tokens.len(), 1);
        let name = tokens[0].strip_prefix(COVER_TOKEN_PREFIX).unwrap();
        assert_eq!(fs::read(covers_dir.join(name)).unwrap(), cover);
    }

    #[tokio::test]
    async fn migrates_legacy_base64_without_source_file() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");

        let cover = b"offline-cover-bytes";
        let song = crate::database::Song {
            id: "song-offline".to_string(),
            title: "Offline".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 180.0,
            // 模拟外置盘未挂载：源文件不存在
            path: tmp
                .path()
                .join("missing-song.mp3")
                .to_string_lossy()
                .to_string(),
            cover: Some(STANDARD.encode(cover)),
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        let covers_dir = tmp.path().join("covers");
        fs::create_dir_all(&covers_dir).unwrap();
        migrate_legacy_covers_in_dir(&db, covers_dir.clone()).await;

        assert!(db.get_legacy_cover_rows(10).await.unwrap().is_empty());
        let tokens = db.get_all_cover_tokens().await.unwrap();
        assert_eq!(tokens.len(), 1);
        let name = tokens[0].strip_prefix(COVER_TOKEN_PREFIX).unwrap();
        assert_eq!(fs::read(covers_dir.join(name)).unwrap(), cover);
    }

    #[tokio::test]
    async fn migration_keeps_legacy_cover_when_write_fails() {
        // 回归：写盘失败（磁盘满 / 目录不可写）曾被当成「封面无效」清空旧 base64，
        // 瞬时 IO 故障会永久丢失尚未迁移的封面。应保留原值待下次启动重试。
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .expect("failed to init test db");

        let cover = b"valid-legacy-cover";
        let song = crate::database::Song {
            id: "song-keep".to_string(),
            title: "Keep".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            album_artist: None,
            duration: 120.0,
            path: tmp.path().join("keep.mp3").to_string_lossy().to_string(),
            cover: Some(STANDARD.encode(cover)),
            created_at: chrono::Utc::now(),
            file_mtime: None,
            file_size: None,
            track_number: None,
            is_placeholder: false,
        };
        db.upsert_songs(&[song]).await.unwrap();

        // 用一个「普通文件」充当 covers 目录 → 其下无法创建文件，必然写盘失败
        let broken_dir = tmp.path().join("not-a-directory");
        fs::write(&broken_dir, b"file").unwrap();
        migrate_legacy_covers_in_dir(&db, broken_dir).await;

        let rows = db.get_legacy_cover_rows(10).await.unwrap();
        assert_eq!(rows.len(), 1, "写盘失败时不得清空旧封面记录");
        assert_eq!(rows[0].1, STANDARD.encode(cover), "原 base64 应原样保留");
    }

    #[test]
    fn cleanup_removes_only_unreferenced_old_files() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("keep.jpg"), b"keep").unwrap();
        fs::write(dir.path().join("drop.jpg"), b"drop").unwrap();

        let valid = vec!["file:keep.jpg".to_string()];
        let removed = cleanup_orphan_covers_in_dir(dir.path(), &valid, Duration::ZERO);

        assert_eq!(removed, 1);
        assert!(dir.path().join("keep.jpg").exists());
        assert!(!dir.path().join("drop.jpg").exists());

        // 空 valid 列表必须跳过，避免调用方取数失败时清空缓存
        assert_eq!(
            cleanup_orphan_covers_in_dir(dir.path(), &[], Duration::ZERO),
            0
        );
        assert!(dir.path().join("keep.jpg").exists());
    }

    fn set_mtime_minute(path: &Path, minute: u32) {
        let _ = std::process::Command::new("touch")
            .args(["-t", &format!("1970010100{:02}", minute)])
            .arg(path)
            .status();
    }

    #[test]
    fn cover_cache_stats_count_and_bytes() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("a.jpg"), vec![0u8; 10]).unwrap();
        fs::write(dir.path().join("b.jpg"), vec![0u8; 20]).unwrap();
        fs::write(dir.path().join("note.txt"), b"x").unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();

        let stats = stats_in_dir(dir.path());
        assert_eq!(stats.file_count, 2);
        assert_eq!(stats.total_bytes, 30);
    }

    #[test]
    fn budget_evicts_oldest_keeps_newest_and_protected() {
        let dir = tempfile::TempDir::new().unwrap();
        let old = dir.path().join("old.jpg");
        let mid = dir.path().join("mid.jpg");
        let new = dir.path().join("new.jpg");
        fs::write(&old, vec![0u8; 100]).unwrap();
        fs::write(&mid, vec![0u8; 100]).unwrap();
        fs::write(&new, vec![0u8; 100]).unwrap();
        set_mtime_minute(&old, 1);
        set_mtime_minute(&mid, 2);
        set_mtime_minute(&new, 3);

        let removed = enforce_budget_in_dir(dir.path(), 200, Some("new.jpg"));
        assert_eq!(removed, 1);
        assert!(!old.exists());
        assert!(mid.exists());
        assert!(new.exists());
    }

    #[test]
    fn keeps_newest_even_when_over_budget() {
        let dir = tempfile::TempDir::new().unwrap();
        let old = dir.path().join("old.jpg");
        let big = dir.path().join("big.jpg");
        fs::write(&old, vec![0u8; 10]).unwrap();
        fs::write(&big, vec![0u8; 1000]).unwrap();
        set_mtime_minute(&old, 1);
        set_mtime_minute(&big, 2);

        let _ = enforce_budget_in_dir(dir.path(), 500, Some("big.jpg"));
        assert!(big.exists());
    }

    #[test]
    fn ignores_temp_files_subdirs_and_non_jpg() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("a.jpg"), vec![0u8; 10]).unwrap();
        fs::write(dir.path().join(".abc.tmp"), b"tmp").unwrap();
        fs::write(dir.path().join("note.txt"), b"x").unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();
        fs::write(dir.path().join("sub/deep.jpg"), b"x").unwrap();

        let stats = stats_in_dir(dir.path());
        assert_eq!(stats.file_count, 1);
        assert_eq!(stats.total_bytes, 10);

        let removed = enforce_budget_in_dir(dir.path(), 0, None);
        assert_eq!(removed, 0);
        assert!(dir.path().join("a.jpg").exists());
    }

    #[test]
    fn empty_existing_cover_is_rewritten() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("cover.jpg"), b"").unwrap();
        write_atomic(dir.path(), "cover.jpg", b"fresh").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"fresh");
    }
}
