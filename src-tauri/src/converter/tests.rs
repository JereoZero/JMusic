use super::batch::*;
use super::cache::*;
use super::gc::*;
use super::tool::*;
use super::ConvertKind;
use super::OUTPUT_DIR_NAME;
use crate::database::Database;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// 递归收集目录下的可播放音频文件（输出按身份 hash 子目录存放，不能直接按裸文件名找）。
#[cfg(unix)]
fn collect_output_files(dir: PathBuf) -> Vec<PathBuf> {
    let mut result = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return result;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            result.extend(collect_output_files(path));
        } else if is_normal_audio_file(&entry.file_name().to_string_lossy()) {
            result.push(path);
        }
    }
    result.sort();
    result
}

/// 递归统计目录下残留的 `.part` 半成品临时文件。
#[cfg(unix)]
fn count_part_files(dir: &Path) -> usize {
    let mut count = 0;
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            count += count_part_files(&path);
        } else if path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext == "part")
        {
            count += 1;
        }
    }
    count
}

fn write_fake_tool(path: &Path, body: impl AsRef<[u8]>) -> PathBuf {
    fs::write(path, body).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    }
    path.to_path_buf()
}

fn batch_profile(kind: ConvertKind, tool: &Path) -> String {
    batch_cache_profile_key(kind, tool).unwrap()
}

#[test]
fn output_parent_keeps_relative_subdirectory() {
    let music = Path::new("/music");
    let out = Path::new("/music/Unlocked");
    let input = Path::new("/music/Artist/Album/song.ncm");
    assert_eq!(
        output_parent_for(music, out, input),
        PathBuf::from("/music/Unlocked/Artist/Album")
    );
}

#[test]
fn output_parent_falls_back_outside_music_folder() {
    let music = Path::new("/music");
    let out = Path::new("/music/Unlocked");
    assert_eq!(
        output_parent_for(music, out, Path::new("/elsewhere/song.ncm")),
        PathBuf::from("/music/Unlocked")
    );
    assert_eq!(
        output_parent_for(music, out, Path::new("/music")),
        PathBuf::from("/music/Unlocked")
    );
}

#[test]
fn filters_encrypted_paths() {
    let paths = vec![
        "/music/a.ncm".to_string(),
        "/music/b.flac".to_string(),
        "/music/c.mflac".to_string(),
        "/music/d.NCM".to_string(),
    ];
    assert_eq!(
        filter_encrypted_paths(paths),
        vec![
            PathBuf::from("/music/a.ncm"),
            PathBuf::from("/music/c.mflac"),
            PathBuf::from("/music/d.NCM"),
        ]
    );
}

#[test]
fn collects_only_unsupported_files() {
    let tmp = tempfile::TempDir::new().unwrap();
    fs::write(tmp.path().join("song.wvc"), b"x").unwrap();
    fs::write(tmp.path().join("song.flac"), b"x").unwrap();
    fs::create_dir(tmp.path().join(".hidden")).unwrap();
    fs::write(tmp.path().join(".hidden").join("ghost.wvc"), b"x").unwrap();

    let files = collect_unsupported_files(tmp.path().to_str().unwrap());
    assert_eq!(files.len(), 1);
    assert!(files[0].ends_with("song.wvc"));
}

#[cfg(feature = "pro-formats")]
#[test]
fn pro_excludes_library_formats_from_conversion_sources() {
    let tmp = tempfile::TempDir::new().unwrap();
    for name in [
        "a.wma", "b.wv", "c.tta", "d.ape", "g.tak", "h.mpc", "e.wvc", "f.ncm",
    ] {
        fs::write(tmp.path().join(name), b"x").unwrap();
    }

    let unsupported: Vec<String> = collect_unsupported_files(tmp.path().to_str().unwrap())
        .into_iter()
        .map(|path| path.file_name().unwrap().to_string_lossy().to_string())
        .collect();
    assert_eq!(unsupported, vec!["e.wvc"]);

    let sources: Vec<String> = collect_conversion_source_files(tmp.path().to_str().unwrap())
        .into_iter()
        .map(|path| path.file_name().unwrap().to_string_lossy().to_string())
        .collect();
    assert_eq!(sources, vec!["e.wvc", "f.ncm"]);
}

fn make_deep_dir(root: &Path, depth: usize) -> PathBuf {
    let mut dir = root.to_path_buf();
    for _ in 0..depth {
        dir.push("d");
    }
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn collects_deep_unsupported_and_conversion_sources_to_scan_depth() {
    // S7-15：旧实现 max_depth(50) 会漏掉 51+ 层目录；扫描器/白名单上限为 512。
    let tmp = tempfile::TempDir::new().unwrap();
    let deep51 = make_deep_dir(tmp.path(), 51);
    let deep64 = make_deep_dir(tmp.path(), 64);
    fs::write(deep51.join("deep51.wvc"), b"x").unwrap();
    fs::write(deep51.join("deep51.ncm"), b"x").unwrap();
    fs::write(deep64.join("deep64.wvc"), b"x").unwrap();
    fs::write(deep64.join("deep64.ncm"), b"x").unwrap();

    let root = tmp.path().to_str().unwrap();
    let mut unsupported: Vec<String> = collect_unsupported_files(root)
        .into_iter()
        .map(|path| path.file_name().unwrap().to_string_lossy().to_string())
        .collect();
    unsupported.sort();
    assert_eq!(unsupported, vec!["deep51.wvc", "deep64.wvc"]);

    let mut sources: Vec<String> = collect_conversion_source_files(root)
        .into_iter()
        .map(|path| path.file_name().unwrap().to_string_lossy().to_string())
        .collect();
    sources.sort();
    assert_eq!(
        sources,
        vec!["deep51.ncm", "deep51.wvc", "deep64.ncm", "deep64.wvc"]
    );
}

#[cfg(unix)]
#[test]
fn resolves_configured_executable() {
    use std::os::unix::fs::PermissionsExt;
    let tmp = tempfile::TempDir::new().unwrap();
    let binary = tmp.path().join("fake-um");
    fs::write(&binary, b"#!/bin/sh\n").unwrap();
    fs::set_permissions(&binary, fs::Permissions::from_mode(0o755)).unwrap();

    assert_eq!(
        resolve_tool(Some(binary.to_str().unwrap()), "um"),
        Some(binary.clone())
    );
    assert_eq!(resolve_tool(Some("/no/such/tool"), "um"), None);
}

#[tokio::test]
async fn finds_existing_output_case_insensitively() {
    let tmp = tempfile::TempDir::new().unwrap();
    fs::write(tmp.path().join("Song.FLAC"), b"fLaC").unwrap();
    let found = find_existing_output(tmp.path(), "song", None, None).await;
    assert!(found.is_some());
    assert!(find_existing_output(tmp.path(), "other", None, None)
        .await
        .is_none());
}

#[tokio::test]
async fn find_existing_output_skips_empty_and_partial_files() {
    // 回归 #4：空文件是写入中断的残留；`.part` 是原子写入的临时名。
    // 两者都不能当作有效缓存 —— 命中会让播放一直失败且不会自愈。
    let tmp = tempfile::TempDir::new().unwrap();
    fs::write(tmp.path().join("song.flac"), b"").unwrap();
    fs::write(tmp.path().join("other.mp3.part"), b"half").unwrap();

    assert!(
        find_existing_output(tmp.path(), "song", None, None)
            .await
            .is_none(),
        "空文件不得当作有效缓存"
    );
    assert!(
        find_existing_output(tmp.path(), "other", None, None)
            .await
            .is_none(),
        "半成品 .part 文件不得当作有效缓存"
    );
}

#[test]
fn audio_header_validation_accepts_known_magic_and_rejects_garbage() {
    assert!(has_valid_audio_header("flac", b"fLaC"));
    assert!(has_valid_audio_header("FLAC", b"fLaC\0\0\0\0"));
    assert!(has_valid_audio_header("wav", b"RIFF\0\0\0\0WAVE"));
    assert!(has_valid_audio_header("wav", b"RF64\0\0\0\0WAVE"));
    assert!(has_valid_audio_header("ogg", b"OggS\0\0"));
    assert!(has_valid_audio_header("opus", b"OggS\0\0"));
    assert!(has_valid_audio_header("mp3", b"ID3\x04\0\0"));
    assert!(has_valid_audio_header("mp3", &[0xFF, 0xFB, 0x90, 0x00]));
    assert!(has_valid_audio_header("m4a", b"\0\0\0\x18ftypM4A "));
    assert!(has_valid_audio_header("alac", b"\0\0\0\x18ftypM4A "));
    assert!(has_valid_audio_header("aac", &[0xFF, 0xF1, 0x50, 0x80]));
    assert!(has_valid_audio_header("aiff", b"FORM\0\0\0\0AIFF"));
    assert!(has_valid_audio_header("caf", b"caff\0\x01\0\0"));
    assert!(has_valid_audio_header("dsf", b"DSD \x1c\0\0\0"));
    assert!(has_valid_audio_header("dff", b"FRM8\0\0\0\0"));
    assert!(has_valid_audio_header("dsd", b"DSD \x1c\0\0\0"));
    assert!(!has_valid_audio_header("flac", b"garbage"));
    assert!(!has_valid_audio_header("flac", b"fLa"));
    assert!(!has_valid_audio_header("mp3", &[0xFF, 0xFF]));
    assert!(!has_valid_audio_header("mp3", &[0xFF, 0xFF, 0xFF, 0xFF]));
    assert!(!has_valid_audio_header("wav", b"RIFF\0\0\0\0XXXX"));
    assert!(!has_valid_audio_header("unknown", b"fLaC"));
    assert!(!has_valid_audio_header("flac", b""));
}

#[tokio::test]
async fn find_existing_output_rejects_corrupt_nonempty_cache_and_removes_it() {
    let tmp = tempfile::TempDir::new().unwrap();
    let corrupt = tmp.path().join("song.flac");
    // 非空的旧损坏缓存（文件头不是 fLaC）
    fs::write(&corrupt, b"corrupted-cache").unwrap();
    assert!(
        find_existing_output(tmp.path(), "song", None, None)
            .await
            .is_none(),
        "非空但文件头损坏的缓存不得命中"
    );
    assert!(!corrupt.exists(), "损坏缓存应被删除以便重新生成");

    let valid = tmp.path().join("good.mp3");
    fs::write(&valid, b"ID3\x04\0\0\0\0\0\0").unwrap();
    assert_eq!(
        find_existing_output(tmp.path(), "good", None, None).await,
        Some(valid)
    );
}

#[tokio::test]
async fn find_existing_output_matches_expected_extension_only() {
    let tmp = tempfile::TempDir::new().unwrap();
    let stale = tmp.path().join("song.mp3");
    fs::write(&stale, b"ID3tag").unwrap();

    assert!(
        find_existing_output(tmp.path(), "song", Some("flac"), None)
            .await
            .is_none(),
        "期望 FLAC 时旧 MP3 不得命中"
    );
    assert!(stale.is_file(), "非期望格式文件不应被当作损坏缓存删除");

    let flac = tmp.path().join("song.flac");
    fs::write(&flac, b"fLaC").unwrap();
    assert_eq!(
        find_existing_output(tmp.path(), "song", Some("flac"), None).await,
        Some(flac)
    );
}

#[test]
fn batch_profile_key_changes_when_tool_binary_changes() {
    let tmp = tempfile::TempDir::new().unwrap();
    let tool = write_fake_tool(&tmp.path().join("fake-ffmpeg"), "#!/bin/sh\n");
    let first = batch_profile(ConvertKind::Unsupported, &tool);
    write_fake_tool(
        &tool,
        "#!/bin/sh\n# changed binary content changes size/fingerprint\n",
    );
    let second = batch_profile(ConvertKind::Unsupported, &tool);
    assert_ne!(first, second, "同路径工具二进制变化也应生成新 profile");
}

#[cfg(unix)]
#[tokio::test]
async fn corrupt_existing_output_is_removed_and_reconverted() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    fs::create_dir_all(&music).unwrap();
    let tool = tmp.path().join("fake-um");
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .expect("failed to init test db");
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();
    db.set_setting("um_cli_path", tool.to_str().unwrap())
        .await
        .unwrap();

    let input = music.join("song.ncm");
    fs::write(&input, b"encrypted").unwrap();
    let song = crate::database::Song {
        id: "encrypted-corrupt".to_string(),
        title: "Song".to_string(),
        artist: "Artist".to_string(),
        album: "Album".to_string(),
        album_artist: None,
        duration: 1.0,
        path: input.to_string_lossy().to_string(),
        cover: None,
        created_at: chrono::Utc::now(),
        file_mtime: None,
        file_size: None,
        track_number: None,
        is_placeholder: false,
    };
    db.upsert_songs(&[song]).await.unwrap();

    let out_dir = music.join(OUTPUT_DIR_NAME);
    let meta = fs::metadata(&input).unwrap();
    let profile = batch_profile(ConvertKind::Encrypted, &tool);
    let source_dir = output_parent_for(&music, &out_dir, &input)
        .join(source_cache_dir_name(&input, &meta, &profile));
    fs::create_dir_all(&source_dir).unwrap();
    let corrupt = source_dir.join("song.flac");
    fs::write(&corrupt, b"non-empty-corrupted-cache").unwrap();

    let summary = convert_targets(&db, ConvertKind::Encrypted, |_| {})
        .await
        .unwrap();
    assert_eq!(summary.converted, 1, "命中损坏缓存时应重新转换");
    assert_eq!(summary.skipped, 0);
    assert_eq!(fs::read(&corrupt).unwrap(), b"fLaC");
}

fn test_song(id: &str, path: &Path) -> crate::database::Song {
    crate::database::Song {
        id: id.to_string(),
        title: id.to_string(),
        artist: "Artist".to_string(),
        album: "Album".to_string(),
        album_artist: None,
        duration: 1.0,
        path: path.to_string_lossy().to_string(),
        cover: None,
        created_at: chrono::Utc::now(),
        file_mtime: None,
        file_size: None,
        track_number: None,
        is_placeholder: false,
    }
}

#[tokio::test]
async fn conversion_gc_removes_orphans_and_keeps_live_db_and_unknown_files() {
    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    let out_dir = music.join(OUTPUT_DIR_NAME);
    fs::create_dir_all(&out_dir).unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    let um_tool = write_fake_tool(&tmp.path().join("fake-um"), "#!/bin/sh\n");
    let ffmpeg_tool = write_fake_tool(&tmp.path().join("fake-ffmpeg"), "#!/bin/sh\n");
    db.set_setting("um_cli_path", um_tool.to_str().unwrap())
        .await
        .unwrap();
    db.set_setting("ffmpeg_path", ffmpeg_tool.to_str().unwrap())
        .await
        .unwrap();
    let um_profile = batch_profile(ConvertKind::Encrypted, &um_tool);
    let ffmpeg_profile = batch_profile(ConvertKind::Unsupported, &ffmpeg_tool);

    // 现存加密源（DB 中有记录）→ 当前身份目录必须保留
    let album = music.join("album");
    fs::create_dir_all(&album).unwrap();
    let encrypted = album.join("live.ncm");
    fs::write(&encrypted, b"encrypted").unwrap();
    db.upsert_songs(&[test_song("enc-live", &encrypted)])
        .await
        .unwrap();
    let enc_meta = fs::metadata(&encrypted).unwrap();
    let enc_dir = output_parent_for(&music, &out_dir, &encrypted).join(source_cache_dir_name(
        &encrypted,
        &enc_meta,
        &um_profile,
    ));
    fs::create_dir_all(&enc_dir).unwrap();
    fs::write(enc_dir.join("live.flac"), b"fLaC").unwrap();

    // 磁盘上仍存在但尚未入库的加密源 → 其当前身份目录同样必须保留
    let unlisted = music.join("unlisted.ncm");
    fs::write(&unlisted, b"encrypted-untracked").unwrap();
    let unlisted_meta = fs::metadata(&unlisted).unwrap();
    let unlisted_dir = output_parent_for(&music, &out_dir, &unlisted).join(source_cache_dir_name(
        &unlisted,
        &unlisted_meta,
        &um_profile,
    ));
    fs::create_dir_all(&unlisted_dir).unwrap();
    fs::write(unlisted_dir.join("unlisted.flac"), b"fLaC").unwrap();

    // 现存不支持格式源（磁盘上有文件）→ 当前身份目录必须保留
    let unsupported = album.join("raw.wvc");
    fs::write(&unsupported, b"wvc-source").unwrap();
    let unsup_meta = fs::metadata(&unsupported).unwrap();
    let unsup_dir = output_parent_for(&music, &out_dir, &unsupported).join(source_cache_dir_name(
        &unsupported,
        &unsup_meta,
        &ffmpeg_profile,
    ));
    fs::create_dir_all(&unsup_dir).unwrap();
    fs::write(unsup_dir.join("raw.flac"), b"fLaC").unwrap();

    // 无对应源、也不在 DB 的孤儿身份目录（含空父目录）→ 应清理
    let orphan_dir = out_dir.join("gone").join("0000000000000001");
    fs::create_dir_all(&orphan_dir).unwrap();
    fs::write(orphan_dir.join("orphan.flac"), b"fLaC").unwrap();
    let empty_dir = out_dir.join("0000000000000002");
    fs::create_dir(&empty_dir).unwrap();

    // 无对应源但输出仍在 DB 中 → 文件与目录必须保留
    let kept_dir = out_dir.join("kept").join("0000000000000003");
    fs::create_dir_all(&kept_dir).unwrap();
    let kept_file = kept_dir.join("kept.flac");
    fs::write(&kept_file, b"fLaC").unwrap();
    db.upsert_songs(&[test_song("db-kept", &kept_file)])
        .await
        .unwrap();

    // 身份目录内出现未知文件 → 整个目录保守跳过
    let unknown_dir = out_dir.join("0000000000000004");
    fs::create_dir(&unknown_dir).unwrap();
    fs::write(unknown_dir.join("cover.jpg"), b"jpg").unwrap();
    fs::write(unknown_dir.join("song.flac"), b"fLaC").unwrap();

    // Unlocked 根下的旧格式直接文件不碰
    let legacy = out_dir.join("legacy.flac");
    fs::write(&legacy, b"fLaC").unwrap();

    let report = cleanup_orphan_converted_outputs(&db, music.to_str().unwrap())
        .await
        .unwrap();
    assert_eq!(report.removed_files, 1);
    assert_eq!(
        report.removed_dirs, 3,
        "孤儿身份目录 + 空父目录 gone + 空身份目录"
    );
    assert_eq!(report.kept_db_files, 1);

    assert!(enc_dir.join("live.flac").is_file());
    assert!(unlisted_dir.join("unlisted.flac").is_file());
    assert!(unsup_dir.join("raw.flac").is_file());
    assert!(kept_file.is_file(), "DB 引用的已转歌曲不得删除");
    assert!(unknown_dir.join("song.flac").is_file());
    assert!(unknown_dir.join("cover.jpg").is_file());
    assert!(legacy.is_file());
    assert!(!orphan_dir.exists());
    assert!(!out_dir.join("gone").exists());
    assert!(!empty_dir.exists());
}

#[tokio::test]
async fn conversion_gc_skips_when_required_tool_profile_unavailable() {
    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    let out_dir = music.join(OUTPUT_DIR_NAME);
    fs::create_dir_all(&out_dir).unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();
    db.set_setting(
        "ffmpeg_path",
        tmp.path().join("no-such-ffmpeg").to_str().unwrap(),
    )
    .await
    .unwrap();
    fs::write(music.join("song.wvc"), b"wvc-source").unwrap();

    let orphan_dir = out_dir.join("00000000000000aa");
    fs::create_dir_all(&orphan_dir).unwrap();
    fs::write(orphan_dir.join("song.flac"), b"fLaC").unwrap();

    let report = cleanup_orphan_converted_outputs(&db, music.to_str().unwrap())
        .await
        .unwrap();
    assert_eq!(report.removed_files, 0);
    assert_eq!(report.removed_dirs, 0);
    assert!(
        orphan_dir.join("song.flac").is_file(),
        "工具 profile 无法计算时不得冒险清理身份目录"
    );
}

#[tokio::test]
async fn conversion_gc_removes_stale_identity_dir_after_source_changes() {
    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    let out_dir = music.join(OUTPUT_DIR_NAME);
    fs::create_dir_all(&out_dir).unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    let ffmpeg_tool = write_fake_tool(&tmp.path().join("fake-ffmpeg"), "#!/bin/sh\n");
    db.set_setting("ffmpeg_path", ffmpeg_tool.to_str().unwrap())
        .await
        .unwrap();
    let profile = batch_profile(ConvertKind::Unsupported, &ffmpeg_tool);
    let source = music.join("song.wvc");
    fs::write(&source, b"v1").unwrap();
    let old_meta = fs::metadata(&source).unwrap();
    let old_dir = output_parent_for(&music, &out_dir, &source)
        .join(source_cache_dir_name(&source, &old_meta, &profile));
    fs::create_dir_all(&old_dir).unwrap();
    fs::write(old_dir.join("song.flac"), b"fLaC").unwrap();

    // 源内容/大小变化 → 产生新身份目录；旧目录无对应现存源且不在 DB
    fs::write(&source, b"version-two-changed").unwrap();
    let new_meta = fs::metadata(&source).unwrap();
    let new_dir = output_parent_for(&music, &out_dir, &source)
        .join(source_cache_dir_name(&source, &new_meta, &profile));
    assert_ne!(old_dir, new_dir);
    fs::create_dir_all(&new_dir).unwrap();
    fs::write(new_dir.join("song.flac"), b"fLaC").unwrap();

    let report = cleanup_orphan_converted_outputs(&db, music.to_str().unwrap())
        .await
        .unwrap();
    assert_eq!(report.removed_files, 1);
    assert_eq!(report.removed_dirs, 1);
    assert!(!old_dir.exists(), "源身份变化后的旧哈希目录应清理");
    assert!(
        new_dir.join("song.flac").is_file(),
        "当前身份的产物必须保留"
    );
}

#[cfg(unix)]
#[tokio::test]
async fn convert_targets_runs_gc_and_keeps_new_output() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    fs::create_dir_all(&music).unwrap();
    let tool = tmp.path().join("fake-um");
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();
    db.set_setting("um_cli_path", tool.to_str().unwrap())
        .await
        .unwrap();
    let input = music.join("song.ncm");
    fs::write(&input, b"encrypted").unwrap();
    db.upsert_songs(&[test_song("gc-e2e", &input)])
        .await
        .unwrap();

    let out_dir = music.join(OUTPUT_DIR_NAME);
    let orphan_dir = out_dir.join("stale").join("eeeeeeeeeeeeeeee");
    fs::create_dir_all(&orphan_dir).unwrap();
    fs::write(orphan_dir.join("stale.flac"), b"fLaC").unwrap();

    let summary = convert_targets(&db, ConvertKind::Encrypted, |_| {})
        .await
        .unwrap();
    assert_eq!(summary.converted, 1);
    assert_eq!(collect_output_files(out_dir.clone()).len(), 1);
    assert!(!orphan_dir.exists(), "转换批次结束应清理孤儿身份目录");
    assert!(!out_dir.join("stale").exists(), "空父目录应一并清理");
}

#[tokio::test]
async fn status_counts_encrypted_and_unsupported() {
    let tmp = tempfile::TempDir::new().unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .expect("failed to init test db");
    db.set_setting("music_folder", tmp.path().to_str().unwrap())
        .await
        .unwrap();
    fs::write(tmp.path().join("song.wvc"), b"x").unwrap();

    let song = crate::database::Song {
        id: "encrypted-1".to_string(),
        title: "Song".to_string(),
        artist: "Artist".to_string(),
        album: "Album".to_string(),
        album_artist: None,
        duration: 1.0,
        path: tmp.path().join("song.ncm").to_string_lossy().to_string(),
        cover: None,
        created_at: chrono::Utc::now(),
        file_mtime: None,
        file_size: None,
        track_number: None,
        is_placeholder: false,
    };
    db.upsert_songs(&[song]).await.unwrap();

    let status = get_status(&db).await.unwrap();
    assert_eq!(status.encrypted_count, 1);
    assert_eq!(status.unsupported_count, 1);
    assert_eq!(
        status.output_folder,
        tmp.path().join("Unlocked").to_string_lossy()
    );
}

#[cfg(unix)]
#[tokio::test]
async fn converts_encrypted_song_and_skips_on_second_run() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    fs::create_dir_all(&music).unwrap();
    let tool = tmp.path().join("fake-um");
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .expect("failed to init test db");
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();
    db.set_setting("um_cli_path", tool.to_str().unwrap())
        .await
        .unwrap();

    let input = music.join("song.ncm");
    fs::write(&input, b"encrypted").unwrap();
    let song = crate::database::Song {
        id: "encrypted-1".to_string(),
        title: "Song".to_string(),
        artist: "Artist".to_string(),
        album: "Album".to_string(),
        album_artist: None,
        duration: 1.0,
        path: input.to_string_lossy().to_string(),
        cover: None,
        created_at: chrono::Utc::now(),
        file_mtime: None,
        file_size: None,
        track_number: None,
        is_placeholder: false,
    };
    db.upsert_songs(&[song]).await.unwrap();

    let summary = convert_targets(&db, ConvertKind::Encrypted, |_| {})
        .await
        .unwrap();
    assert_eq!(summary.total, 1);
    assert_eq!(summary.converted, 1);
    let outputs = collect_output_files(music.join("Unlocked"));
    assert_eq!(outputs.len(), 1);
    assert_eq!(fs::read(&outputs[0]).unwrap(), b"fLaC");
    assert!(input.is_file(), "原加密文件不得删除");

    let again = convert_targets(&db, ConvertKind::Encrypted, |_| {})
        .await
        .unwrap();
    assert_eq!(again.converted, 0);
    assert_eq!(again.skipped, 1);
}

#[cfg(unix)]
#[tokio::test]
async fn unsupported_same_stem_different_sources_isolated_and_second_run_skips() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    fs::create_dir_all(&music).unwrap();
    let tool = tmp.path().join("fake-ffmpeg");
    // 参数约定：-i <输入> ... <输出>；产物内容带上输入basename，便于区分两个源
    fs::write(
        &tool,
        b"#!/bin/sh\ninput=\"\"; out=\"\"; prev=\"\"\nfor a in \"$@\"; do\n  if [ \"$prev\" = \"-i\" ]; then input=\"$a\"; fi\n  prev=\"$a\"; out=\"$a\"\ndone\nprintf 'fLaC-%s' \"$(basename \"$input\")\" > \"$out\"\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .expect("failed to init test db");
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();
    db.set_setting("ffmpeg_path", tool.to_str().unwrap())
        .await
        .unwrap();

    // 本用例需要两个同 stem 的不支持格式源文件；用格式开关锁保证 Pro 测试下 mka 保持默认关闭。
    let _format_guard = crate::format_switches::test_support::lock_with(|switches| {
        *switches = Default::default();
    });

    // 同 stem、不同源扩展名，位于同一源目录。
    // macOS 默认 APFS 不区分大小写，same.wvc / same.WVC 会指向同一文件；
    // 此时改用默认关闭的 mka 作为第二源，仍覆盖同 stem 不同源的身份隔离。
    fs::write(music.join("same.wvc"), b"wvc-source").unwrap();
    fs::write(music.join(".case-probe"), b"x").unwrap();
    let case_sensitive = !music.join(".CASE-PROBE").exists();
    fs::remove_file(music.join(".case-probe")).unwrap();
    let second_source = if case_sensitive {
        "same.WVC"
    } else {
        "same.MKA"
    };
    fs::write(music.join(second_source), b"second-source").unwrap();

    let summary = convert_targets(&db, ConvertKind::Unsupported, |_| {})
        .await
        .unwrap();
    assert_eq!(summary.total, 2);
    assert_eq!(summary.converted, 2);
    assert_eq!(summary.failed, 0);

    let outputs = collect_output_files(music.join("Unlocked"));
    assert_eq!(outputs.len(), 2, "两个源都应产出独立输出");
    let contents: Vec<String> = outputs
        .iter()
        .map(|p| fs::read_to_string(p).unwrap())
        .collect();
    assert!(contents.contains(&"fLaC-same.wvc".to_string()));
    assert!(contents.contains(&format!("fLaC-{second_source}")));
    // 两个输出必须落在不同身份子目录，互不串用
    assert_ne!(
        outputs[0].parent(),
        outputs[1].parent(),
        "同 stem 不同源不得落在同一缓存目录"
    );
    assert_eq!(count_part_files(&music.join("Unlocked")), 0);

    // 同源第二次运行直接命中缓存，不再启动转换工具
    let again = convert_targets(&db, ConvertKind::Unsupported, |_| {})
        .await
        .unwrap();
    assert_eq!(again.converted, 0);
    assert_eq!(again.skipped, 2);
    assert_eq!(collect_output_files(music.join("Unlocked")).len(), 2);
}

#[cfg(unix)]
#[tokio::test]
async fn switching_um_tool_profile_reconverts_and_gc_removes_old_format_cache() {
    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    fs::create_dir_all(&music).unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();

    // 工具 v1 输出旧 MP3 格式
    let tool_v1 = write_fake_tool(
        &tmp.path().join("fake-um-v1"),
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'ID3tag' > \"$out/$stem.mp3\"\n",
    );
    // 工具 v2 输出 FLAC，路径和指纹均不同
    let tool_v2 = write_fake_tool(
        &tmp.path().join("fake-um-v2"),
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC-v2' > \"$out/$stem.flac\"\n",
    );

    let input = music.join("song.ncm");
    fs::write(&input, b"encrypted").unwrap();
    db.upsert_songs(&[test_song("profile-switch", &input)])
        .await
        .unwrap();

    db.set_setting("um_cli_path", tool_v1.to_str().unwrap())
        .await
        .unwrap();
    let first = convert_targets(&db, ConvertKind::Encrypted, |_| {})
        .await
        .unwrap();
    assert_eq!(first.total, 1);
    assert_eq!(first.converted, 1);
    assert_eq!(first.skipped, 0);
    let outputs_v1 = collect_output_files(music.join(OUTPUT_DIR_NAME));
    assert_eq!(outputs_v1.len(), 1);
    assert!(outputs_v1[0].ends_with("song.mp3"));
    assert_eq!(fs::read(&outputs_v1[0]).unwrap(), b"ID3tag");
    let old_profile_dir = outputs_v1[0].parent().unwrap().to_path_buf();

    // 切换工具后，同源不得命中旧 MP3 缓存；应重新转换为 FLAC
    db.set_setting("um_cli_path", tool_v2.to_str().unwrap())
        .await
        .unwrap();
    let second = convert_targets(&db, ConvertKind::Encrypted, |_| {})
        .await
        .unwrap();
    assert_eq!(second.total, 1);
    assert_eq!(second.converted, 1, "换工具/输出格式后必须重新转换");
    assert_eq!(second.skipped, 0);
    let outputs_v2 = collect_output_files(music.join(OUTPUT_DIR_NAME));
    assert_eq!(
        outputs_v2.len(),
        1,
        "旧 profile/旧格式缓存应由 GC 清理，仅保留当前产物"
    );
    assert!(outputs_v2[0].ends_with("song.flac"));
    assert_eq!(fs::read(&outputs_v2[0]).unwrap(), b"fLaC-v2");
    assert_ne!(outputs_v2[0].parent().unwrap(), old_profile_dir.as_path());
    assert!(
        !old_profile_dir.exists(),
        "旧工具 profile 目录应成为孤儿并被 GC 清理"
    );
}

#[cfg(unix)]
#[tokio::test]
async fn unsupported_ignores_stale_mp3_in_current_profile_and_converts_flac() {
    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    fs::create_dir_all(&music).unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();

    let tool = write_fake_tool(
        &tmp.path().join("fake-ffmpeg"),
        b"#!/bin/sh\nout=\"\"; for a in \"$@\"; do out=\"$a\"; done\nprintf 'fLaC' > \"$out\"\n",
    );
    db.set_setting("ffmpeg_path", tool.to_str().unwrap())
        .await
        .unwrap();

    let input = music.join("song.wvc");
    fs::write(&input, b"wvc-source").unwrap();
    let out_dir = music.join(OUTPUT_DIR_NAME);
    let meta = fs::metadata(&input).unwrap();
    let profile = batch_profile(ConvertKind::Unsupported, &tool);
    let source_dir = output_parent_for(&music, &out_dir, &input)
        .join(source_cache_dir_name(&input, &meta, &profile));
    fs::create_dir_all(&source_dir).unwrap();
    fs::write(source_dir.join("song.mp3"), b"ID3old").unwrap();

    let summary = convert_targets(&db, ConvertKind::Unsupported, |_| {})
        .await
        .unwrap();
    assert_eq!(summary.converted, 1, "旧 MP3 不应让 FLAC 转换被跳过");
    assert_eq!(summary.skipped, 0);
    assert_eq!(fs::read(source_dir.join("song.flac")).unwrap(), b"fLaC");
    assert!(
        source_dir.join("song.mp3").is_file(),
        "非期望格式文件不应被误删"
    );
}

#[cfg(unix)]
#[tokio::test]
async fn ffmpeg_failure_leaves_no_valid_cache_and_cleans_temp() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let tool = tmp.path().join("fake-ffmpeg");
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"\"; for a in \"$@\"; do out=\"$a\"; done\nprintf 'partial' > \"$out\"\nexit 1\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let input = tmp.path().join("song.wma");
    fs::write(&input, b"x").unwrap();
    let out_dir = tmp.path().join("Unlocked");
    fs::create_dir_all(&out_dir).unwrap();
    let output = out_dir.join("song.flac");

    let err = run_ffmpeg(&tool, &input, &output).await.unwrap_err();
    assert!(!err.is_empty());
    assert!(!output.exists(), "失败后不得留下最终产物");
    assert!(!part_path(&output).exists(), "半成品临时文件必须被清理");
    assert_eq!(collect_output_files(out_dir.clone()).len(), 0);
    assert_eq!(count_part_files(&out_dir), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn ffmpeg_non_flac_output_rejected_and_temp_cleaned() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let tool = tmp.path().join("fake-ffmpeg");
    // 退出码 0 但产物不是 FLAC 容器头，校验必须拒绝且不落最终文件
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"\"; for a in \"$@\"; do out=\"$a\"; done\nprintf 'notflac' > \"$out\"\nexit 0\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let input = tmp.path().join("song.wma");
    fs::write(&input, b"x").unwrap();
    let output = tmp.path().join("song.flac");

    let err = run_ffmpeg(&tool, &input, &output).await.unwrap_err();
    assert!(err.contains("格式校验失败"));
    assert!(!output.exists(), "校验失败不得留下最终产物");
    assert!(!part_path(&output).exists(), "半成品临时文件必须被清理");
}

#[cfg(unix)]
#[tokio::test]
async fn ffmpeg_timeout_kills_child_and_cleans_temp() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let tool = tmp.path().join("slow-ffmpeg");
    // 写出半成品后挂起；pid 记录到临时文件旁，用于校验子进程已被终止回收
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"\"; for a in \"$@\"; do out=\"$a\"; done\nprintf 'partial' > \"$out\"\necho $$ > \"$out.pid\"\nexec sleep 30\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let input = tmp.path().join("song.wma");
    fs::write(&input, b"x").unwrap();
    let output = tmp.path().join("song.flac");

    let err = run_ffmpeg_with_timeout(&tool, &input, &output, Duration::from_millis(150))
        .await
        .unwrap_err();
    assert!(err.contains("超时"));
    assert!(!output.exists(), "超时后不得留下最终产物");
    assert!(!part_path(&output).exists(), "半成品临时文件必须被清理");

    let pid_file = tmp.path().join("song.flac.part.pid");
    if let Ok(pid_text) = fs::read_to_string(&pid_file) {
        let pid = pid_text.trim().parse::<i32>().unwrap();
        let alive = std::process::Command::new("kill")
            .args(["-0", &pid.to_string()])
            .status()
            .map(|status| status.success())
            .unwrap_or(false);
        assert!(!alive, "超时后子进程必须被终止并回收");
    }
}

#[cfg(unix)]
#[tokio::test]
async fn prepares_playback_cache_for_encrypted_song() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let tool = tmp.path().join("fake-um");
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .expect("failed to init test db");
    db.set_setting("um_cli_path", tool.to_str().unwrap())
        .await
        .unwrap();

    let input = tmp.path().join("song.qmcflac");
    fs::write(&input, b"encrypted").unwrap();
    let cache = tmp.path().join("playback_cache");

    let first = prepare_playback_path_in(&db, &input, &cache).await.unwrap();
    assert!(first.starts_with(&cache));
    assert!(first.is_file());
    assert_eq!(fs::read(&first).unwrap(), b"fLaC");

    // 第二次直接命中缓存，不再启动工具
    let second = prepare_playback_path_in(&db, &input, &cache).await.unwrap();
    assert_eq!(second, first);
    assert!(input.is_file(), "原加密文件不得删除");
}

#[cfg(unix)]
#[tokio::test]
async fn switching_um_tool_does_not_reuse_old_playback_cache() {
    let tmp = tempfile::TempDir::new().unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    let tool_v1 = write_fake_tool(
        &tmp.path().join("fake-um-v1"),
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
    );
    let tool_v2 = write_fake_tool(
        &tmp.path().join("fake-um-v2"),
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'ID3tag' > \"$out/$stem.mp3\"\n",
    );

    db.set_setting("um_cli_path", tool_v1.to_str().unwrap())
        .await
        .unwrap();
    let input = tmp.path().join("song.qmcflac");
    fs::write(&input, b"encrypted").unwrap();
    let cache = tmp.path().join("playback_cache");

    let first = prepare_playback_path_in(&db, &input, &cache).await.unwrap();
    assert_eq!(fs::read(&first).unwrap(), b"fLaC");
    let old_dir = first.parent().unwrap().to_path_buf();

    // 换工具后必须重新解密到新 profile 目录，不得直接复用旧 FLAC 缓存
    db.set_setting("um_cli_path", tool_v2.to_str().unwrap())
        .await
        .unwrap();
    let second = prepare_playback_path_in(&db, &input, &cache).await.unwrap();
    assert_ne!(second, first);
    assert!(second.ends_with("song.mp3"));
    assert_eq!(fs::read(&second).unwrap(), b"ID3tag");
    assert_ne!(second.parent().unwrap(), old_dir.as_path());
    assert!(
        !old_dir.exists(),
        "新 profile 缓存成功后应回收同一源旧 playback profile 目录"
    );
}

#[tokio::test]
async fn non_encrypted_playback_path_is_unchanged() {
    let tmp = tempfile::TempDir::new().unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .expect("failed to init test db");
    let input = tmp.path().join("song.flac");
    fs::write(&input, b"fLaC").unwrap();

    let result = prepare_playback_path_in(&db, &input, &tmp.path().join("cache"))
        .await
        .unwrap();
    assert_eq!(result, input);
}

/// 用真实 NCM 文件做一次端到端解密验证（通过环境变量提供 fixture，CI 无文件时跳过）。
#[tokio::test]
async fn decrypts_real_ncm_file_when_fixture_provided() {
    let Some(fixture) = std::env::var_os("JLOCAL_NCM_TEST_FILE") else {
        return;
    };
    let tmp = tempfile::TempDir::new().unwrap();
    let output = run_ncm_decrypt(Path::new(&fixture), tmp.path())
        .await
        .expect("NCM decrypt failed");
    assert!(output.is_file());
    let data = fs::read(&output).unwrap();
    assert!(data.len() > 1024, "decrypted audio too small");
    assert!(
        data.starts_with(b"fLaC") || data.starts_with(b"ID3") || data[0] == 0xFF,
        "unexpected decrypted audio magic"
    );
    // 播放器实际使用的解码器必须能探测该文件（模拟 player.play 的核心步骤）
    crate::dsd_decoder::DsdDecoder::new(output.to_str().unwrap())
        .expect("decoded NCM audio is not playable by DsdDecoder");
}

/// 用真实 NCM 文件跑一次 kira 播放链路（通过环境变量启用，CI 默认跳过）。
#[tokio::test]
async fn plays_decrypted_ncm_with_kira_when_requested() {
    let Some(fixture) = std::env::var_os("JLOCAL_NCM_AUDIO_TEST") else {
        return;
    };
    let tmp = tempfile::TempDir::new().unwrap();
    let output = run_ncm_decrypt(Path::new(&fixture), tmp.path())
        .await
        .expect("NCM decrypt failed");

    let decoder = crate::dsd_decoder::DsdDecoder::new(output.to_str().unwrap())
        .expect("decoder probe failed");
    let sound = kira::sound::streaming::StreamingSoundData::from_decoder(decoder);
    let mut manager =
        kira::AudioManager::<kira::DefaultBackend>::new(kira::AudioManagerSettings::default())
            .expect("audio manager init failed");
    let mut handle = manager.play(sound).expect("kira play failed");
    tokio::time::sleep(Duration::from_millis(500)).await;
    handle.stop(kira::Tween::default());
}

#[cfg(unix)]
#[tokio::test]
async fn um_command_arguments_and_output_detection() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let tool = tmp.path().join("fake-um");
    // 参数约定：um -o <输出目录> <输入文件>
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    let input = tmp.path().join("song.ncm");
    fs::write(&input, b"encrypted").unwrap();
    let out_dir = tmp.path().join("Unlocked");
    fs::create_dir_all(&out_dir).unwrap();

    run_um(&tool, &input, &out_dir, "song").await.unwrap();
    assert_eq!(fs::read(out_dir.join("song.flac")).unwrap(), b"fLaC");
}

#[cfg(unix)]
#[tokio::test]
async fn um_failure_does_not_leave_partial_output_and_retry_succeeds() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let tool = tmp.path().join("fake-um");
    let input = tmp.path().join("song.ncm");
    fs::write(&input, b"encrypted").unwrap();
    let out_dir = tmp.path().join("Unlocked");
    fs::create_dir_all(&out_dir).unwrap();

    // 外部工具写出非空半截文件后失败
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"$2\"; printf 'fLaCpartial' > \"$out/song.flac\"; exit 1\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(run_um(&tool, &input, &out_dir, "song").await.is_err());
    assert!(
        !out_dir.join("song.flac").exists(),
        "失败产物不得出现在真实输出目录"
    );
    assert_eq!(collect_output_files(out_dir.clone()).len(), 0);
    assert!(
        !fs::read_dir(&out_dir).unwrap().any(|e| e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with(".um-staging-")),
        "staging 临时目录应被清理"
    );

    // 工具修复/重试成功：同一输出可正常落盘
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"$2\"; printf 'fLaCgood' > \"$out/song.flac\"\n",
    )
    .unwrap();
    run_um(&tool, &input, &out_dir, "song").await.unwrap();
    assert_eq!(fs::read(out_dir.join("song.flac")).unwrap(), b"fLaCgood");
}

#[cfg(unix)]
#[tokio::test]
async fn um_output_replaces_existing_same_name_after_staging() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::TempDir::new().unwrap();
    let tool = tmp.path().join("fake-um");
    let input = tmp.path().join("song.ncm");
    fs::write(&input, b"encrypted").unwrap();
    let out_dir = tmp.path().join("Unlocked");
    fs::create_dir_all(&out_dir).unwrap();
    fs::write(out_dir.join("song.flac"), b"stale").unwrap();
    fs::write(
        &tool,
        b"#!/bin/sh\nout=\"$2\"; printf 'fLaCnew' > \"$out/song.flac\"\n",
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();

    run_um(&tool, &input, &out_dir, "song").await.unwrap();
    assert_eq!(fs::read(out_dir.join("song.flac")).unwrap(), b"fLaCnew");
}

#[tokio::test]
async fn ffmpeg_converts_wma_to_flac() {
    let Some(ffmpeg) = resolve_tool(None, "ffmpeg") else {
        crate::test_support::skip_or_fail_missing_tool(
            "ffmpeg",
            "converter ffmpeg_converts_wma_to_flac",
        );
        return;
    };
    let tmp = tempfile::TempDir::new().unwrap();
    let input = tmp.path().join("tone.wma");
    let generated = std::process::Command::new(&ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=0.5",
            "-c:a",
            "wmav2",
        ])
        .arg(&input)
        .output()
        .unwrap();
    assert!(
        generated.status.success(),
        "ffmpeg failed to generate WMA test input: {}",
        String::from_utf8_lossy(&generated.stderr)
    );

    let output = tmp.path().join("tone.flac");
    run_ffmpeg(&ffmpeg, &input, &output).await.unwrap();
    let data = fs::read(&output).unwrap();
    assert_eq!(&data[..4], b"fLaC");
}

#[tokio::test]
async fn manifest_restricts_hit_to_recorded_output_names() {
    let tmp = tempfile::TempDir::new().unwrap();
    fs::write(tmp.path().join("song.mp3"), b"ID3stale").unwrap();
    let manifest = CacheManifest {
        schema_version: CACHE_SCHEMA_VERSION.to_string(),
        kind: MANIFEST_KIND_BATCH_UM.to_string(),
        source_path: "/music/song.ncm".to_string(),
        source_identity: "source".to_string(),
        profile_key: "profile".to_string(),
        outputs: vec!["song.flac".to_string()],
    };
    assert!(
        find_existing_output(tmp.path(), "song", None, Some(&manifest))
            .await
            .is_none(),
        "manifest 记录不存在且未列入的旧 MP3 不应命中"
    );
    fs::write(tmp.path().join("song.flac"), b"fLaC").unwrap();
    let found = find_existing_output(tmp.path(), "song", None, Some(&manifest))
        .await
        .unwrap();
    assert!(found.ends_with("song.flac"));
}

#[test]
fn cleanup_old_cache_removes_expired_files_and_empty_dirs() {
    let tmp = tempfile::TempDir::new().unwrap();
    let root = tmp.path().join("playback_cache");
    let old_dir = root.join("olddir");
    fs::create_dir_all(&old_dir).unwrap();
    let expired = old_dir.join("song.flac");
    fs::write(&expired, b"fLaC").unwrap();
    let file = fs::File::options().write(true).open(&expired).unwrap();
    file.set_times(
        fs::FileTimes::new().set_modified(std::time::SystemTime::now() - Duration::from_secs(3600)),
    )
    .unwrap();
    let fresh_empty_dir = root.join("freshemptydir");
    fs::create_dir_all(&fresh_empty_dir).unwrap();
    let fresh_dir = root.join("freshdir");
    fs::create_dir_all(&fresh_dir).unwrap();
    fs::write(fresh_dir.join("fresh.flac"), b"fLaC").unwrap();

    let removed = cleanup_old_cache(&root, Duration::from_secs(60));
    assert_eq!(removed, 1);
    assert!(!expired.exists());
    assert!(!old_dir.exists(), "过期文件删完后空目录应被回收");
    assert!(
        fresh_empty_dir.exists(),
        "刚创建的空缓存目录不得在并发解密窗口被误删"
    );
    assert!(fresh_dir.join("fresh.flac").is_file());
}

#[cfg(unix)]
#[derive(Clone)]
struct NoopScanEmitter;

#[cfg(unix)]
impl crate::scanner::ScanEmitter for NoopScanEmitter {
    fn emit_progress(&self, _payload: serde_json::Value) {}
    fn emit_scan_complete(&self, _summary: crate::scanner::ScanSummary) {}
    fn emit_scan_error(&self, _message: String) {}
}

#[cfg(unix)]
#[tokio::test]
async fn switching_tool_cleans_db_referenced_old_output_and_leaves_one_library_item() {
    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    fs::create_dir_all(&music).unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();

    let tool_v1 = write_fake_tool(
        &tmp.path().join("fake-um-v1"),
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'ID3tag' > \"$out/$stem.mp3\"\n",
    );
    let tool_v2 = write_fake_tool(
        &tmp.path().join("fake-um-v2"),
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC-v2' > \"$out/$stem.flac\"\n",
    );
    let input = music.join("song.ncm");
    fs::write(&input, b"encrypted").unwrap();
    db.upsert_songs(&[test_song("source-song", &input)])
        .await
        .unwrap();

    db.set_setting("um_cli_path", tool_v1.to_str().unwrap())
        .await
        .unwrap();
    let first = convert_targets(&db, ConvertKind::Encrypted, |_| {})
        .await
        .unwrap();
    assert_eq!(first.converted, 1);
    let old_outputs = collect_output_files(music.join(OUTPUT_DIR_NAME));
    assert_eq!(old_outputs.len(), 1);
    assert!(old_outputs[0].ends_with("song.mp3"));
    let old_output = old_outputs[0].clone();
    let old_dir = old_output.parent().unwrap().to_path_buf();
    let out_dir_str = music.join(OUTPUT_DIR_NAME).to_string_lossy().to_string();
    let manifest = read_cache_manifest(&old_dir).expect("转换成功后应写入 manifest");
    assert_eq!(manifest.outputs, vec!["song.mp3".to_string()]);

    // 模拟 run_conversion 转换后自动扫描入库：旧 MP3 产物进入曲库
    crate::scanner::scan_and_persist(
        &db,
        &out_dir_str,
        crate::scanner::CleanupScope::Folder,
        &NoopScanEmitter,
    )
    .await
    .unwrap();
    let db_paths = db.get_all_song_paths().await.unwrap();
    assert!(
        db_paths.contains(&old_output.to_string_lossy().to_string()),
        "首次转换产物应模拟入库"
    );

    // 换工具：新 profile 产出 FLAC，旧 MP3 已入库也应被替换清理
    db.set_setting("um_cli_path", tool_v2.to_str().unwrap())
        .await
        .unwrap();
    let second = convert_targets(&db, ConvertKind::Encrypted, |_| {})
        .await
        .unwrap();
    assert_eq!(second.converted, 1);
    assert!(!old_output.exists(), "已入库的旧 profile 产物应被清理");
    assert!(!old_dir.exists(), "旧身份目录应被删除");
    let db_paths_after_gc = db.get_all_song_paths().await.unwrap();
    assert!(
        !db_paths_after_gc.contains(&old_output.to_string_lossy().to_string()),
        "旧产物的 DB 记录应随 GC 清理"
    );

    // 模拟 run_conversion 二次扫描：曲库只剩新 FLAC 与源文件，不留双份
    crate::scanner::scan_and_persist(
        &db,
        &out_dir_str,
        crate::scanner::CleanupScope::Folder,
        &NoopScanEmitter,
    )
    .await
    .unwrap();
    let final_outputs = collect_output_files(music.join(OUTPUT_DIR_NAME));
    assert_eq!(final_outputs.len(), 1);
    assert!(final_outputs[0].ends_with("song.flac"));
    let final_paths = db.get_all_song_paths().await.unwrap();
    assert!(final_paths.contains(&input.to_string_lossy().to_string()));
    assert!(final_paths.contains(&final_outputs[0].to_string_lossy().to_string()));
    assert!(!final_paths.contains(&old_output.to_string_lossy().to_string()));
}

#[cfg(unix)]
#[tokio::test]
async fn playback_falls_back_to_cached_output_when_um_becomes_unavailable() {
    let tmp = tempfile::TempDir::new().unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    let tool = write_fake_tool(
        &tmp.path().join("fake-um"),
        b"#!/bin/sh\nout=\"$2\"; input=\"$3\"; base=$(basename \"$input\"); stem=\"${base%.*}\"; printf 'fLaC' > \"$out/$stem.flac\"\n",
    );
    db.set_setting("um_cli_path", tool.to_str().unwrap())
        .await
        .unwrap();
    let input = tmp.path().join("song.qmcflac");
    fs::write(&input, b"encrypted").unwrap();
    let cache = tmp.path().join("playback_cache");

    let first = prepare_playback_path_in(&db, &input, &cache).await.unwrap();
    assert!(first.is_file());

    fs::remove_file(&tool).unwrap();
    let second = prepare_playback_path_in(&db, &input, &cache).await.unwrap();
    assert_eq!(second, first, "um 暂时不可用时旧缓存仍可播放");
}

#[tokio::test]
async fn conversion_gc_cleans_manifest_orphan_even_when_other_tool_missing() {
    let tmp = tempfile::TempDir::new().unwrap();
    let music = tmp.path().join("music");
    let out_dir = music.join(OUTPUT_DIR_NAME);
    fs::create_dir_all(&out_dir).unwrap();
    let db = Database::new_test(&tmp.path().join("test.db"))
        .await
        .unwrap();
    db.set_setting("music_folder", music.to_str().unwrap())
        .await
        .unwrap();
    db.set_setting(
        "um_cli_path",
        tmp.path().join("no-such-um").to_str().unwrap(),
    )
    .await
    .unwrap();
    let ffmpeg_tool = write_fake_tool(&tmp.path().join("fake-ffmpeg"), "#!/bin/sh\n");
    db.set_setting("ffmpeg_path", ffmpeg_tool.to_str().unwrap())
        .await
        .unwrap();
    // 存在加密源但 um 不可用（required profile 缺失）
    fs::write(music.join("song.ncm"), b"encrypted").unwrap();

    let orphan_dir = out_dir.join("00000000000000bb");
    fs::create_dir_all(&orphan_dir).unwrap();
    fs::write(orphan_dir.join("old.flac"), b"fLaC").unwrap();
    let manifest = CacheManifest {
        schema_version: CACHE_SCHEMA_VERSION.to_string(),
        kind: MANIFEST_KIND_BATCH_FFMPEG.to_string(),
        source_path: tmp.path().join("missing.wma").to_string_lossy().to_string(),
        source_identity: "missing".to_string(),
        profile_key: "old-ffmpeg-profile".to_string(),
        outputs: vec!["old.flac".to_string()],
    };
    fs::write(
        orphan_dir.join(CACHE_MANIFEST_FILE),
        serde_json::to_vec(&manifest).unwrap(),
    )
    .unwrap();

    let legacy_dir = out_dir.join("00000000000000cc");
    fs::create_dir_all(&legacy_dir).unwrap();
    fs::write(legacy_dir.join("legacy.flac"), b"fLaC").unwrap();

    let report = cleanup_orphan_converted_outputs(&db, music.to_str().unwrap())
        .await
        .unwrap();
    assert_eq!(report.removed_files, 1);
    assert_eq!(report.removed_dirs, 1);
    assert!(
        !orphan_dir.exists(),
        "可归类的 ffmpeg manifest 目录应照常清理"
    );
    assert!(
        legacy_dir.join("legacy.flac").is_file(),
        "无法归类的旧目录在 um 缺失时仍保守保留"
    );
}

#[test]
fn collect_audio_files_keeps_deep_tree_beyond_max_open_limit() {
    let tmp = tempfile::TempDir::new().unwrap();
    let mut deep = tmp.path().to_path_buf();
    // 40 层、follow_links(true) 需要约 80 个目录句柄，超过 max_open(32) 的快速路径上限；
    // walkdir 3 应缓冲目录项后继续遍历，不能因句柄上限漏掉最深处的文件。
    for i in 0..40 {
        deep.push(format!("d{i}"));
        fs::create_dir(&deep).unwrap();
    }
    let deep_audio = deep.join("deep.mp3");
    fs::write(&deep_audio, b"").unwrap();

    let files = collect_audio_files_matching(tmp.path().to_str().unwrap(), |ext| ext == "mp3");
    assert_eq!(files, vec![deep_audio]);
}
