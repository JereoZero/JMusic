use tauri::State;

use super::common::{get_music_folder_and_targets, ApiResponse};
use crate::database::{Database, PlaylistSummary, Song};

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

/// 返回包含指定歌曲的歌单 ID 列表（用于「正在播放」快捷定位所在歌单）。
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
