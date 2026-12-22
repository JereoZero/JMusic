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
use std::sync::Mutex;
use std::time::{Duration, SystemTime};
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::database::Database;

/// DB 中「封面已落盘」的 token 前缀。旧数据是纯 base64，不带该前缀。
pub const COVER_TOKEN_PREFIX: &str = "file:";

/// 孤儿封面清理的最小存活时间：避免删除刚写入、DB 尚未更新的文件。
const ORPHAN_MIN_AGE: Duration = Duration::from_secs(60 * 60);

static COVERS_DIR: Mutex<Option<Result<PathBuf, String>>> = Mutex::new(None);

fn get_covers_dir() -> Result<PathBuf, String> {
    if let Ok(mut cache) = COVERS_DIR.lock() {
        if let Some(cached) = cache.as_ref() {
            return cached.clone();
        }
        let resolved = resolve_covers_dir();
        *cache = Some(resolved.clone());
        return resolved;
    }
    resolve_covers_dir()
}

fn resolve_covers_dir() -> Result<PathBuf, String> {
    let dir = crate::paths::get_local_data_dir()?.join("covers");
    if !dir.exists() {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Failed to create covers directory: {}", e))?;
    }
    Ok(dir)
}

fn path_hash(path: &str) -> String {
    format!("{:x}", md5_compute(path.as_bytes()))
}

fn data_hash(data: &[u8]) -> String {
    format!("{:x}", md5_compute(data))
}

fn source_mtime(song_path: &str) -> Option<u64> {
    fs::metadata(song_path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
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
        return Ok(());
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

/// 把嵌入封面存为「随歌曲文件版本变化」的缓存文件。
///
/// 文件名携带源文件 mtime：源文件被替换后 token 自然失效，与缩略图策略一致。
pub fn save_cover_for_song(song_path: &str, data: &[u8]) -> Result<String, String> {
    let dir = get_covers_dir()?;
    save_cover_for_song_in_dir(&dir, song_path, data)
}

fn save_cover_for_song_in_dir(dir: &Path, song_path: &str, data: &[u8]) -> Result<String, String> {
    if data.is_empty() {
        return Err("Empty cover data".to_string());
    }
    let mtime = source_mtime(song_path).ok_or_else(|| "Failed to get source mtime".to_string())?;
    let filename = format!("{}_{}.jpg", path_hash(song_path), mtime);
    write_atomic(dir, &filename, data)?;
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
    fn atomic_write_creates_and_reuses_file() {
        let dir = tempfile::TempDir::new().unwrap();
        write_atomic(dir.path(), "cover.jpg", b"one").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"one");
        // 已存在时保持原内容（按内容/版本命名的文件不会变化）
        write_atomic(dir.path(), "cover.jpg", b"two").unwrap();
        assert_eq!(fs::read(dir.path().join("cover.jpg")).unwrap(), b"one");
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

        // 同一歌曲重复保存（mtime 未变）应复用同一个文件
        let token2 =
            save_cover_for_song_in_dir(dir.path(), song.to_str().unwrap(), b"cover2").unwrap();
        assert_eq!(token, token2);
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
}
