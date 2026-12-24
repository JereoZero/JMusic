use super::{Database, Song};
use chrono::Utc;
use tempfile::TempDir;

/// 构造测试 Song
pub(crate) fn make_song(path: &str, title: &str) -> Song {
    Song {
        id: format!("id-{}", path),
        title: title.to_string(),
        artist: "TestArtist".to_string(),
        album: "TestAlbum".to_string(),
        album_artist: None,
        duration: 180.0,
        path: path.to_string(),
        cover: None,
        created_at: Utc::now(),
        file_mtime: None,
        file_size: None,
        track_number: None,
        is_placeholder: false,
    }
}

/// 创建临时数据库并应用迁移
pub(crate) async fn setup_db() -> (Database, TempDir) {
    let tmp = TempDir::new().expect("Failed to create temp dir");
    let db_path = tmp.path().join("test.db");
    let db = Database::new_test(&db_path)
        .await
        .expect("Failed to init test db");
    (db, tmp)
}

// ===== search_songs（FTS5）=====

/// 插入一首可自定义 artist/album 的歌曲
pub(crate) async fn insert_song(db: &Database, path: &str, title: &str, artist: &str, album: &str) {
    let mut song = make_song(path, title);
    song.artist = artist.to_string();
    song.album = album.to_string();
    db.upsert_songs(&[song]).await.expect("upsert failed");
}
