#[cfg(not(feature = "aura-beta"))]
use std::collections::{HashMap, HashSet};
#[cfg(not(feature = "aura-beta"))]
use std::path::Path;
#[cfg(not(feature = "aura-beta"))]
use std::path::PathBuf;

use serde::Serialize;
#[cfg(not(feature = "aura-beta"))]
use tauri::AppHandle;
use tauri::State;
#[cfg(not(feature = "aura-beta"))]
use tauri_plugin_dialog::DialogExt;
use ts_rs::TS;

use super::common::{get_music_folder_and_targets, ApiResponse};
use crate::database::{Database, PlaylistSummary, Song};

/// M3U 导入结果（前端用于提示并打开新歌单）。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct M3uImportResult {
    pub playlist: PlaylistSummary,
    pub imported: usize,
    pub total_entries: usize,
    pub unmatched: usize,
}

/// 单次添加到歌单的路径上限（多选批量加入时的兜底，接口层面拒绝异常大请求）
const MAX_PLAYLIST_BATCH: usize = 500;

#[tauri::command]
pub async fn get_playlists(
    db: State<'_, Database>,
) -> Result<ApiResponse<Vec<PlaylistSummary>>, String> {
    match db.get_playlists().await {
        Ok(playlists) => Ok(ApiResponse::ok(playlists)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[tauri::command]
pub async fn get_playlist_songs(
    db: State<'_, Database>,
    playlist_id: String,
) -> Result<ApiResponse<Vec<Song>>, String> {
    match db.get_playlist_songs(&playlist_id).await {
        Ok(songs) => Ok(ApiResponse::ok(songs)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 获取歌单歌曲路径（刷新歌单界面时用；不传 playlist_id 返回全部歌单的去重路径）。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn get_playlist_song_paths(
    db: State<'_, Database>,
    playlist_id: Option<String>,
) -> Result<ApiResponse<Vec<String>>, String> {
    match db.get_playlist_song_paths(playlist_id.as_deref()).await {
        Ok(paths) => Ok(ApiResponse::ok(paths)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 返回包含指定歌曲的歌单 ID 列表（用于「正在播放」快捷定位所在歌单）。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn get_playlists_for_song(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<Vec<String>>, String> {
    match db.get_playlists_containing_song(&path).await {
        Ok(ids) => Ok(ApiResponse::ok(ids)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[tauri::command]
pub async fn create_playlist(
    db: State<'_, Database>,
    name: String,
) -> Result<ApiResponse<PlaylistSummary>, String> {
    match db.create_playlist(&name).await {
        Ok(playlist) => Ok(ApiResponse::ok(playlist)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn rename_playlist(
    db: State<'_, Database>,
    id: String,
    name: String,
) -> Result<ApiResponse<()>, String> {
    match db.rename_playlist(&id, &name).await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 切换歌单封面（选歌单内的一首歌作为封面；path 为空恢复默认首曲封面）。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn set_playlist_cover(
    db: State<'_, Database>,
    id: String,
    path: Option<String>,
) -> Result<ApiResponse<()>, String> {
    match db.set_playlist_cover(&id, path.as_deref()).await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn delete_playlist(
    db: State<'_, Database>,
    id: String,
) -> Result<ApiResponse<()>, String> {
    match db.delete_playlist(&id).await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 批量添加歌曲到歌单：先按统一入口校验路径在音乐文件夹内（与喜欢/隐藏命令同口径），
/// 再交给数据库层去重、跳过未入库与已存在歌曲。返回实际新增数。
#[tauri::command]
pub async fn add_songs_to_playlist(
    db: State<'_, Database>,
    playlist_id: String,
    paths: Vec<String>,
) -> Result<ApiResponse<usize>, String> {
    if paths.len() > MAX_PLAYLIST_BATCH {
        return Ok(ApiResponse::err(format!(
            "Too many paths (max {})",
            MAX_PLAYLIST_BATCH
        )));
    }
    if paths.is_empty() {
        return Ok(ApiResponse::ok(0));
    }

    // 统一入口：读取 music_folder 与副文件夹白名单（空串配置返回「未配置」语义）
    let (music_folder, secondary_targets) = get_music_folder_and_targets(&db).await?;

    // filter_paths_in_music_folder 内部会 canonicalize（同步 IO），移到 blocking 线程池；
    // 批量变体只 canonicalize 一次 music_folder
    let valid_paths: Vec<String> = tokio::task::spawn_blocking(move || {
        crate::path_validator::filter_paths_in_music_folder(
            &paths,
            &music_folder,
            &secondary_targets,
        )
    })
    .await
    .map_err(|e| e.to_string())?;

    match db.add_songs_to_playlist(&playlist_id, &valid_paths).await {
        Ok(added) => Ok(ApiResponse::ok(added)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn remove_song_from_playlist(
    db: State<'_, Database>,
    playlist_id: String,
    path: String,
) -> Result<ApiResponse<()>, String> {
    match db.remove_song_from_playlist(&playlist_id, &path).await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn remove_songs_from_playlist(
    db: State<'_, Database>,
    playlist_id: String,
    paths: Vec<String>,
) -> Result<ApiResponse<usize>, String> {
    if paths.len() > MAX_PLAYLIST_BATCH {
        return Ok(ApiResponse::err(format!(
            "Too many paths (max {})",
            MAX_PLAYLIST_BATCH
        )));
    }
    match db.remove_songs_from_playlist(&playlist_id, &paths).await {
        Ok(removed) => Ok(ApiResponse::ok(removed)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn reorder_playlist_songs(
    db: State<'_, Database>,
    playlist_id: String,
    ordered_paths: Vec<String>,
) -> Result<ApiResponse<()>, String> {
    if ordered_paths.len() > 5000 {
        return Ok(ApiResponse::err("歌单曲目过多，无法一次重排"));
    }
    match db
        .reorder_playlist_songs(&playlist_id, &ordered_paths)
        .await
    {
        Ok(()) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn reorder_playlists(
    db: State<'_, Database>,
    ordered_ids: Vec<String>,
) -> Result<ApiResponse<()>, String> {
    if ordered_ids.len() > 5000 {
        return Ok(ApiResponse::err("歌单数量过多，无法一次重排"));
    }
    match db.reorder_playlists(&ordered_ids).await {
        Ok(()) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn duplicate_playlist(
    db: State<'_, Database>,
    id: String,
) -> Result<ApiResponse<PlaylistSummary>, String> {
    match db.duplicate_playlist(&id).await {
        Ok(playlist) => Ok(ApiResponse::ok(playlist)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
fn sanitize_m3u_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|ch| match ch {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            '\n' | '\r' | '\t' => ' ',
            _ => ch,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    if trimmed.is_empty() {
        "playlist".to_string()
    } else {
        trimmed.to_string()
    }
}

/// 把歌单导出为 UTF-8 M3U8 播放列表（每行一个绝对路径）。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn export_playlist_m3u(
    app: AppHandle,
    db: State<'_, Database>,
    playlist_id: String,
) -> Result<ApiResponse<Option<String>>, String> {
    let playlists = db.get_playlists().await.map_err(|e| e.to_string())?;
    let Some(playlist) = playlists.into_iter().find(|p| p.id == playlist_id) else {
        return Ok(ApiResponse::err("歌单不存在或已被删除"));
    };
    let songs = db
        .get_playlist_songs(&playlist_id)
        .await
        .map_err(|e| e.to_string())?;

    let default_name = format!("{}.m3u8", sanitize_m3u_filename(&playlist.name));
    let dialog_app = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .set_title("导出歌单为 M3U")
            .add_filter("M3U 播放列表", &["m3u8", "m3u"])
            .set_file_name(&default_name)
            .blocking_save_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(file_path) = picked else {
        return Ok(ApiResponse::ok(None));
    };
    let target = super::misc::dialog_file_path_to_string(file_path);

    let mut content = String::from("#EXTM3U\n");
    for song in &songs {
        let duration = song.duration.max(0.0).round() as i64;
        let artist = song.artist.trim();
        let title = if song.title.trim().is_empty() {
            Path::new(&song.path)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "Unknown".to_string())
        } else {
            song.title.clone()
        };
        let display = if artist.is_empty() {
            title
        } else {
            format!("{artist} - {title}")
        };
        content.push_str(&format!("#EXTINF:{duration},{display}\n{}\n", song.path));
    }

    let write_target = target.clone();
    match tokio::task::spawn_blocking(move || std::fs::write(&write_target, content)).await {
        Ok(Ok(())) => Ok(ApiResponse::ok(Some(target))),
        Ok(Err(e)) => Ok(ApiResponse::err(format!("写入 M3U 文件失败: {e}"))),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[cfg(not(feature = "aura-beta"))]
fn parse_m3u_entries(content: &str) -> Vec<String> {
    content
        .lines()
        .map(|line| line.trim().trim_start_matches('\u{feff}'))
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| {
            let trimmed = line.trim();
            if trimmed.len() >= 2
                && ((trimmed.starts_with('"') && trimmed.ends_with('"'))
                    || (trimmed.starts_with('\'') && trimmed.ends_with('\'')))
            {
                trimmed[1..trimmed.len() - 1].to_string()
            } else {
                trimmed.to_string()
            }
        })
        .collect()
}

#[cfg(not(feature = "aura-beta"))]
fn resolve_m3u_entries(
    entries: &[String],
    m3u_dir: &Path,
    known_paths: &[String],
) -> (Vec<String>, usize) {
    let mut exact: HashMap<String, String> = HashMap::new();
    let mut canonical: HashMap<PathBuf, String> = HashMap::new();
    let mut by_filename: HashMap<String, Vec<String>> = HashMap::new();

    for path in known_paths {
        exact.insert(path.clone(), path.clone());
        if let Ok(canon) = Path::new(path).canonicalize() {
            canonical.insert(canon, path.clone());
        }
        if let Some(name) = Path::new(path)
            .file_name()
            .map(|s| s.to_string_lossy().to_lowercase())
        {
            by_filename.entry(name).or_default().push(path.clone());
        }
    }

    let mut matched: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut unmatched = 0usize;

    for entry in entries {
        let normalized = entry.replace('\\', "/");
        let mut found: Option<String> = None;

        if let Some(hit) = exact.get(entry).or_else(|| exact.get(&normalized)) {
            found = Some(hit.clone());
        }

        if found.is_none() {
            let raw_path = PathBuf::from(entry);
            let candidate = if raw_path.is_absolute() {
                raw_path
            } else {
                m3u_dir.join(&normalized)
            };
            if let Ok(canon) = candidate.canonicalize() {
                if let Some(hit) = canonical.get(&canon) {
                    found = Some(hit.clone());
                }
            }
        }

        // 跨机器歌单（路径不同、文件名相同）兜底：仅当文件名唯一对应曲库里一首歌时才采用
        if found.is_none() {
            let filename = entry
                .rsplit(['/', '\\'])
                .next()
                .unwrap_or(entry)
                .to_lowercase();
            if let Some(candidates) = by_filename.get(&filename) {
                if candidates.len() == 1 {
                    found = candidates.first().cloned();
                }
            }
        }

        match found {
            Some(path) if seen.insert(path.clone()) => matched.push(path),
            Some(_) => {}
            None => unmatched += 1,
        }
    }

    (matched, unmatched)
}

/// 选择并导入 M3U / M3U8 文件为新歌单。
///
/// 路径优先按原路径/相对 M3U 所在目录匹配曲库；跨机器路径失效时再用文件名唯一匹配兜底。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn import_playlist_m3u(
    app: AppHandle,
    db: State<'_, Database>,
) -> Result<ApiResponse<Option<M3uImportResult>>, String> {
    let dialog_app = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .set_title("导入 M3U 播放列表")
            .add_filter("M3U 播放列表", &["m3u8", "m3u"])
            .blocking_pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(file_path) = picked else {
        return Ok(ApiResponse::ok(None));
    };
    let source_path = super::misc::dialog_file_path_to_string(file_path);
    let source = PathBuf::from(&source_path);

    let bytes = match std::fs::read(&source) {
        Ok(bytes) => bytes,
        Err(e) => return Ok(ApiResponse::err(format!("读取 M3U 文件失败: {e}"))),
    };
    let content = crate::text_decode::decode_text(&bytes);
    let entries = parse_m3u_entries(&content);
    if entries.is_empty() {
        return Ok(ApiResponse::err("M3U 文件中没有歌曲条目"));
    }

    let known_paths = db.get_all_song_paths().await.map_err(|e| e.to_string())?;
    let base_dir = source
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let (matched, unmatched) = resolve_m3u_entries(&entries, &base_dir, &known_paths);
    if matched.is_empty() {
        return Ok(ApiResponse::err(
            "M3U 中的歌曲都没有在曲库中找到，请确认歌曲已扫描入库",
        ));
    }

    let raw_name = source
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "导入的歌单".to_string());
    let name: String = raw_name.chars().take(60).collect();
    let playlist = match db.create_playlist(&name).await {
        Ok(playlist) => playlist,
        Err(e) => return Ok(ApiResponse::err(e)),
    };
    let imported = match db.add_songs_to_playlist(&playlist.id, &matched).await {
        Ok(count) => count,
        Err(e) => return Ok(ApiResponse::err(e)),
    };

    let summary = db
        .get_playlists()
        .await
        .ok()
        .and_then(|list| list.into_iter().find(|p| p.id == playlist.id))
        .unwrap_or(PlaylistSummary {
            id: playlist.id.clone(),
            name: playlist.name.clone(),
            song_count: imported as i64,
            cover_path: playlist.cover_path.clone(),
        });

    Ok(ApiResponse::ok(Some(M3uImportResult {
        playlist: summary,
        imported,
        total_entries: entries.len(),
        unmatched,
    })))
}

#[cfg(all(test, not(feature = "aura-beta")))]
mod tests {
    use super::*;

    fn parse_decoded(bytes: &[u8]) -> Vec<String> {
        parse_m3u_entries(&crate::text_decode::decode_text(bytes))
    }

    fn encode_utf16le_with_bom(text: &str) -> Vec<u8> {
        let mut bytes = vec![0xFF, 0xFE];
        for unit in text.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        bytes
    }

    #[test]
    fn parse_m3u_entries_keeps_chinese_paths_from_utf8_bom() {
        let raw = b"\xEF\xBB\xBF#EXTM3U\n#EXTINF:12,\xE6\xAD\x8C\xE6\x89\x8B - \xE6\xAD\x8C\xE6\x9B\xB2\nC:\\\xE9\x9F\xB3\xE4\xB9\x90\\\xE7\xAC\xAC\xE4\xB8\x80\xE9\xA6\x96\xE6\xAD\x8C.flac\n";
        assert_eq!(
            parse_decoded(raw),
            vec!["C:\\音乐\\第一首歌.flac".to_string()]
        );
    }

    #[test]
    fn parse_m3u_entries_keeps_chinese_paths_from_gbk() {
        let text = "#EXTM3U\r\n#EXTINF:12,歌手 - 歌曲\r\nC:\\音乐文件夹\\歌单\\第一首歌.flac\r\n";
        let (encoded, _, _) = encoding_rs::GBK.encode(text);
        assert_eq!(
            parse_decoded(&encoded),
            vec!["C:\\音乐文件夹\\歌单\\第一首歌.flac".to_string()]
        );
    }

    #[test]
    fn parse_m3u_entries_keeps_chinese_paths_from_utf16le() {
        let text = "#EXTM3U\r\nC:\\音乐\\第二首歌.flac\r\n";
        let encoded = encode_utf16le_with_bom(text);
        assert_eq!(
            parse_decoded(&encoded),
            vec!["C:\\音乐\\第二首歌.flac".to_string()]
        );
    }

    #[test]
    fn parse_m3u_entries_handles_truncated_utf16_tail() {
        // 末尾残缺字节被丢弃而不是触发 panic/乱码
        let bytes = [0xFF, 0xFE, b'#', 0x00, b'\n', 0x00, b'A', 0x00, b'B'];
        assert_eq!(parse_decoded(&bytes), vec!["A".to_string()]);
    }
}
