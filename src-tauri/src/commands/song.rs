use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use std::collections::HashMap;
use tauri::State;

use super::common::{
    get_music_folder_and_targets, get_or_create_thumbnail, validate_path_in_music_folder,
    ApiResponse, MAX_BATCH_SIZE,
};
use crate::database::Database;
use crate::database::Song;

#[tauri::command]
pub async fn get_songs(db: State<'_, Database>) -> Result<ApiResponse<Vec<Song>>, String> {
    match db.get_songs().await {
        Ok(songs) => Ok(ApiResponse::ok(songs)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 获取最后播放的歌曲（restoreLastSong 后端兜底）
#[tauri::command]
pub async fn get_last_played_song(
    db: State<'_, Database>,
) -> Result<ApiResponse<Option<Song>>, String> {
    match db.get_last_played_song().await {
        Ok(song) => Ok(ApiResponse::ok(song)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 已知封面尺寸档白名单。
///
/// 通用命令 [`get_song_cover_at_size`] 只接受这里列出的档位，避免前端传入任意
/// `size` 生成一条没有缓存复用的新缩略图；旧的四档命令仍是各自档位的薄包装。
fn known_thumbnail_size(size: u32) -> Option<u32> {
    use crate::thumbnail::{
        THUMBNAIL_LARGE_SIZE, THUMBNAIL_RAIL_SIZE, THUMBNAIL_SMALL_SIZE, THUMBNAIL_XLARGE_SIZE,
    };
    match size {
        THUMBNAIL_SMALL_SIZE
        | THUMBNAIL_LARGE_SIZE
        | THUMBNAIL_RAIL_SIZE
        | THUMBNAIL_XLARGE_SIZE => Some(size),
        _ => None,
    }
}

/// 按指定尺寸取封面，四个尺寸档（112 / 200 / 256 / 512）共用同一条链路：
/// 缩略图缓存 → DB 封面 → 音频内嵌封面或同目录 cover.jpg fallback。
async fn get_cover_at_size(
    db: &Database,
    path: &str,
    size: u32,
) -> Result<ApiResponse<Option<String>>, String> {
    if let Err(e) = validate_path_in_music_folder(db, path).await {
        return Ok(ApiResponse::err(e));
    }

    // 先尝试缩略图缓存 + DB 封面
    match get_or_create_thumbnail(db, path, size).await {
        Ok(Some(thumbnail)) => return Ok(ApiResponse::ok(Some(thumbnail))),
        Ok(None) => {} // DB 无封面，进入 fallback
        Err(e) => return Ok(ApiResponse::err(e)),
    }

    // 不支持格式占位（「无法播放 / 不支持的格式」）没有可播音频与封面，
    // 不得再按同目录 cover.jpg / 同专辑回退生成缩略图；可播放但元数据提取失败
    // （Unknown Artist / Unknown Album）的歌曲不在此列，仍保留封面回退。
    if is_unsupported_placeholder_path(db, path).await {
        return Ok(ApiResponse::ok(None));
    }

    // fallback：从音频文件提取或查找同目录封面，再生成缩略图
    let (music_folder, secondary_targets) = match get_music_folder_and_targets(db).await {
        Ok(v) => v,
        Err(e) => return Ok(ApiResponse::err(e)),
    };
    if let Some(cover_base64) =
        extract_cover_with_fallback(db, path, &music_folder, &secondary_targets).await
    {
        let path_owned = path.to_string();
        let thumbnail = tokio::task::spawn_blocking(move || {
            use base64::{engine::general_purpose::STANDARD, Engine};
            match STANDARD.decode(&cover_base64) {
                Ok(decoded) => {
                    match crate::thumbnail::create_thumbnail(&decoded, &path_owned, size) {
                        Ok(thumb) => Some(thumb),
                        Err(_) => Some(cover_base64), // 缩略图生成失败则返回原始封面
                    }
                }
                Err(_) => Some(cover_base64),
            }
        })
        .await
        .map_err(|e| e.to_string())?;
        return Ok(ApiResponse::ok(thumbnail));
    }

    Ok(ApiResponse::ok(None))
}

/// 通用按尺寸取封面入口：`size` 必须是已知档位之一（见 [`known_thumbnail_size`]），
/// 其余链路与旧的单档命令完全一致。旧命令名保留为薄包装，前端契约不变。
#[tauri::command]
pub async fn get_song_cover_at_size(
    db: State<'_, Database>,
    path: String,
    size: u32,
) -> Result<ApiResponse<Option<String>>, String> {
    match known_thumbnail_size(size) {
        Some(size) => get_cover_at_size(&db, &path, size).await,
        None => Ok(ApiResponse::err(format!("Unknown cover size: {}", size))),
    }
}

/// 列表行内封面缩略图（112px：行内 40 CSS px，Retina 2x 屏需要 80 物理像素）。
#[tauri::command]
pub async fn get_song_cover(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<Option<String>>, String> {
    use crate::thumbnail::THUMBNAIL_SMALL_SIZE;
    get_cover_at_size(&db, &path, THUMBNAIL_SMALL_SIZE).await
}

/// 200px 封面（播放器背景 / 歌词页大图）。
#[tauri::command]
pub async fn get_song_cover_large(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<Option<String>>, String> {
    use crate::thumbnail::THUMBNAIL_LARGE_SIZE;
    get_cover_at_size(&db, &path, THUMBNAIL_LARGE_SIZE).await
}

/// 256px 二级菜单封面（专辑 / 歌手 / 歌单左侧 EntityRail）。
///
/// 52-110 CSS px 悬停放大区间的 Retina 最大物理尺寸是 220px：256px 在所有状态下轻微超采样，
/// 避免 512px 被极端缩小后出现中间档位采样质量跳变，同时解码像素只有 512px 的 1/4。
#[tauri::command]
pub async fn get_song_cover_rail(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<Option<String>>, String> {
    use crate::thumbnail::THUMBNAIL_RAIL_SIZE;
    get_cover_at_size(&db, &path, THUMBNAIL_RAIL_SIZE).await
}

/// 512px 高清封面（专辑 / 歌单网格卡片与详情头）。
///
/// 卡片在宽窗口下会涨到 200px 以上，200px 档会被放大显示而发糊，因此单独提供一档。
#[tauri::command]
pub async fn get_song_cover_xlarge(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<Option<String>>, String> {
    use crate::thumbnail::THUMBNAIL_XLARGE_SIZE;
    get_cover_at_size(&db, &path, THUMBNAIL_XLARGE_SIZE).await
}

/// 获取封面原图磁盘缓存占用（文件数 / 总字节），供设置页调试面板展示。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn get_cover_cache_stats() -> Result<ApiResponse<crate::cover_store::CoverCacheStats>, String> {
    match crate::cover_store::cover_cache_stats() {
        Ok(stats) => Ok(ApiResponse::ok(stats)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 获取歌手头像（网易云音乐公开搜索结果，300×300 JPEG base64，带本地缓存）。
/// 缓存统一落在 `cover_cache_dir` 管理的本地数据目录 `artist_avatars/`。
/// 失败 / 未匹配时返回 None，由前端显示歌手首字占位头像。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn get_artist_avatar(artist: String) -> Result<ApiResponse<Option<String>>, String> {
    Ok(ApiResponse::ok(
        crate::artist_avatar::get_artist_avatar(&artist).await,
    ))
}

/// 获取全部自定义歌手头像封面映射（artist_key → 歌曲路径）。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn get_artist_covers(
    db: State<'_, Database>,
) -> Result<ApiResponse<HashMap<String, String>>, String> {
    match db.get_artist_covers().await {
        Ok(covers) => Ok(ApiResponse::ok(covers)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 设置 / 重置歌手头像封面：选一首该歌手的专辑歌曲，用其专辑封面替换歌手头像；
/// `song_path` 为空时恢复默认头像（在线歌手图 / 首张专辑封面回退）。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn set_artist_cover(
    db: State<'_, Database>,
    artist_key: String,
    song_path: Option<String>,
) -> Result<ApiResponse<()>, String> {
    match db.set_artist_cover(&artist_key, song_path.as_deref()).await {
        Ok(()) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// Fallback 封面获取：从音频文件提取或查找同目录封面文件。
/// 调用前提：DB 中已确认无封面（由 get_or_create_thumbnail 或 get_song_cover 确认）。
async fn extract_cover_with_fallback(
    db: &Database,
    path: &str,
    music_folder: &str,
    secondary_targets: &[std::path::PathBuf],
) -> Option<String> {
    // 1. 从音频文件提取嵌入封面
    let extractor = crate::metadata::MetadataExtractor::new();
    match extractor.extract(path).await {
        Ok(metadata) => {
            if let Some(cover) = metadata.cover {
                // 元数据层返回原始图片字节：扫描/落盘链路直接使用，只有 IPC 返回值
                // 才在边界做一次 base64 编码。
                let cover_for_return = STANDARD.encode(&cover);
                // 封面只以 `file:` token 写回 DB；写盘失败仍返回本次原图供展示，但不落旧格式。
                let path_for_save = path.to_string();
                let saved = tokio::task::spawn_blocking(move || {
                    crate::cover_store::save_cover_for_song(&path_for_save, &cover)
                })
                .await;
                match saved {
                    Ok(Ok(token)) => {
                        if let Err(e) = db.update_song_cover(path, &token).await {
                            tracing::warn!("Failed to update song cover: {}", e);
                        } else {
                            crate::cover_store::add_referenced_cover_token(&token);
                            crate::cover_store::note_cover_cache_write();
                        }
                    }
                    Ok(Err(e)) => {
                        tracing::warn!("Failed to save extracted cover, skip DB persist: {}", e)
                    }
                    Err(e) => {
                        tracing::warn!("Cover save task failed, skip DB persist: {}", e)
                    }
                }
                return Some(cover_for_return);
            }
        }
        Err(e) => tracing::error!("Failed to extract cover: {}", e),
    }

    // 2. 查找同目录封面文件 (cover.jpg/folder.jpg/artist.jpg 等)
    if let Some(cover) = find_fallback_cover(path, music_folder, secondary_targets).await {
        // 按内容哈希共享落盘：同一专辑多首歌引用同一个封面文件；
        // 写回 DB 后，小封面（列表）也能复用，不必每次重新扫目录。
        let cover_for_save = cover.clone();
        let path_for_save = path.to_string();
        let saved = tokio::task::spawn_blocking(move || {
            crate::cover_store::save_shared_cover_from_base64_for_song(
                &path_for_save,
                &cover_for_save,
            )
        })
        .await;
        if let Ok(Ok(token)) = saved {
            if let Err(e) = db.update_song_cover(path, &token).await {
                tracing::warn!("Failed to persist fallback cover: {}", e);
            } else if token.starts_with(crate::cover_store::COVER_TOKEN_PREFIX) {
                crate::cover_store::add_referenced_cover_token(&token);
                crate::cover_store::note_cover_cache_write();
            }
        }
        return Some(cover);
    }

    // 3. 同专辑回退：部分曲目没有内嵌封面，复用同专辑其他曲目已提取的封面
    if let Ok(Some(token)) = db.get_album_cover_fallback(path).await {
        if let Some(bytes) = crate::cover_store::read_cover_bytes_for_song(&token, path) {
            if let Err(e) = db.update_song_cover(path, &token).await {
                tracing::warn!("Failed to persist album fallback cover: {}", e);
            } else if token.starts_with(crate::cover_store::COVER_TOKEN_PREFIX) {
                crate::cover_store::add_referenced_cover_token(&token);
            }
            return Some(STANDARD.encode(bytes));
        }
    }
    None
}

async fn find_fallback_cover(
    song_path: &str,
    music_folder: &str,
    secondary_targets: &[std::path::PathBuf],
) -> Option<String> {
    // 整体放入 spawn_blocking：原实现混用同步 exists() + async fs::read().await，
    // exists() 在 async 线程上阻塞；统一改为同步 fs 并移入 blocking 线程池
    let song_path = song_path.to_string();
    let music_folder = music_folder.to_string();
    let secondary_targets = secondary_targets.to_vec();

    tokio::task::spawn_blocking(move || {
        find_fallback_cover_blocking(&song_path, &music_folder, &secondary_targets)
    })
    .await
    .ok()
    .flatten()
}

/// 在 blocking 线程中执行 fallback 封面查找
fn find_fallback_cover_blocking(
    song_path: &str,
    music_folder: &str,
    secondary_targets: &[std::path::PathBuf],
) -> Option<String> {
    use std::path::Path;

    const ALBUM_COVER_NAMES: &[&str] = &[
        "cover", "Cover", "COVER", "album", "Album", "ALBUM", "folder", "Folder", "FOLDER",
        "front", "Front", "FRONT", "artwork", "Artwork", "ARTWORK",
    ];
    const ARTIST_COVER_NAMES: &[&str] = &[
        "artist", "Artist", "ARTIST", "band", "Band", "BAND", "singer", "Singer", "SINGER",
    ];
    const EXTENSIONS: &[&str] = &["jpg", "jpeg", "png", "webp", "bmp"];

    fn find_cover_in_dir(
        dir: &Path,
        names: &[&str],
        music_folder: &str,
        secondary_targets: &[std::path::PathBuf],
    ) -> Option<String> {
        // 与嵌入封面同上限（metadata.rs 的 MAX_EMBEDDED_COVER_BYTES）：
        // 同目录下的 cover.jpg 可能是任意大文件，直接 base64 会让整幅图进 DB/IPC
        const MAX_COVER_BYTES: usize = 20 * 1024 * 1024;

        for name in names {
            for ext in EXTENSIONS {
                let cover_path = dir.join(format!("{}.{}", name, ext));
                // 先用 lstat 快速跳过不存在的候选：绝大多数专辑目录没有 cover.jpg，
                // 若对每个候选都做一次 canonicalize music_folder（44 个候选 × 每首歌），
                // 全是纯浪费的系统调用。
                if std::fs::symlink_metadata(&cover_path).is_err() {
                    continue;
                }
                // 同目录下的 cover.jpg 可能是符号链接，指向曲库外的任意文件：
                // 只校验「目录在曲库内」拦不住它，会把越权内容当封面读出来返回前端。
                // 这里用校验后的 canonical 路径读取，同时消除「校验 → 读取」的 TOCTOU 窗口。
                let Some(real) = crate::path_validator::resolve_path_in_music_folder(
                    &cover_path.to_string_lossy(),
                    music_folder,
                    secondary_targets,
                ) else {
                    continue;
                };
                // 用 metadata 先探大小，超限跳过而不是读进内存再判断
                if let Ok(meta) = std::fs::metadata(&real) {
                    if meta.len() as usize > MAX_COVER_BYTES {
                        tracing::debug!(
                            "Skipping fallback cover {:?}: {} bytes exceeds limit",
                            real,
                            meta.len()
                        );
                        continue;
                    }
                }
                if let Ok(bytes) = std::fs::read(&real) {
                    return Some(STANDARD.encode(&bytes));
                }
            }
        }
        None
    }

    let song = Path::new(song_path);
    let song_dir = song.parent()?;

    if !crate::path_validator::is_path_in_music_folder(
        song_dir.to_str()?,
        music_folder,
        secondary_targets,
    ) {
        return None;
    }

    if let Some(cover) =
        find_cover_in_dir(song_dir, ALBUM_COVER_NAMES, music_folder, secondary_targets)
    {
        return Some(cover);
    }

    if let Some(artist_dir) = song_dir.parent() {
        // 安全检查：artist_dir 必须仍在 music_folder 内，防止越权读取父目录
        if !crate::path_validator::is_path_in_music_folder(
            artist_dir.to_str()?,
            music_folder,
            secondary_targets,
        ) {
            return None;
        }
        if let Some(cover) = find_cover_in_dir(
            artist_dir,
            ALBUM_COVER_NAMES,
            music_folder,
            secondary_targets,
        ) {
            return Some(cover);
        }
        if let Some(cover) = find_cover_in_dir(
            artist_dir,
            ARTIST_COVER_NAMES,
            music_folder,
            secondary_targets,
        ) {
            return Some(cover);
        }
    }

    None
}

/// 在 blocking 线程中为单首歌寻找封面：优先嵌入封面，其次同目录 cover.jpg。
/// 返回 `(base64, 是否来自同目录文件)`；`dir_cache` 让同专辑多首歌只扫一次目录。
fn extract_cover_blocking(
    path: &str,
    music_folder: &str,
    secondary_targets: &[std::path::PathBuf],
    dir_cache: &mut HashMap<std::path::PathBuf, Option<String>>,
) -> Option<(String, bool)> {
    if let Ok(metadata) = crate::metadata::MetadataExtractor::extract_blocking(path) {
        if let Some(cover) = metadata.cover {
            return Some((STANDARD.encode(&cover), false));
        }
    }

    let dir = std::path::Path::new(path).parent()?.to_path_buf();
    if let Some(cached) = dir_cache.get(&dir) {
        return cached.clone().map(|cover| (cover, true));
    }

    let cover = find_fallback_cover_blocking(path, music_folder, secondary_targets);
    // 目录缓存有界：避免极端情况下把大量 base64 同时留在内存里
    if dir_cache.len() < 64 {
        dir_cache.insert(dir, cover.clone());
    }
    cover.map(|cover| (cover, true))
}

/// 把运行时从资料目录导入的封面 token 写回 DB 并合并进当前批次结果。
/// DB 持久化失败仍保留本次展示结果，避免一次写库失败导致本次封面空白。
async fn apply_imported_durable_covers(
    db: &Database,
    db_covers: &mut HashMap<String, Option<String>>,
    imported: Vec<(String, String)>,
) {
    if imported.is_empty() {
        return;
    }
    for (path, token) in &imported {
        db_covers.insert(path.clone(), Some(token.clone()));
    }
    if let Err(e) = db.update_song_covers_batch(&imported).await {
        tracing::warn!("Failed to persist runtime-imported durable covers: {}", e);
    } else {
        for (_, token) in &imported {
            crate::cover_store::add_referenced_cover_token(token);
        }
        crate::cover_store::note_cover_cache_write();
    }
}

/// DB 无封面的运行时优先读取：先导入 `JlocalData/album_covers/` 权威封面，
/// 再让后续链路决定是否走内嵌 / 同目录 / 同专辑回退。
async fn hydrate_missing_covers_from_durable(
    db: &Database,
    db_covers: &mut HashMap<String, Option<String>>,
    paths: &[String],
) {
    let missing: Vec<String> = paths
        .iter()
        .filter(|path| matches!(db_covers.get(*path), Some(None)))
        .cloned()
        .collect();
    if missing.is_empty() {
        return;
    }
    let imported = match tokio::task::spawn_blocking(move || {
        let mut imported = Vec::new();
        for path in missing {
            match crate::cover_store::import_durable_cover_for_song(&path) {
                Ok(Some((token, _bytes))) => imported.push((path, token)),
                Ok(None) => {}
                Err(e) => {
                    tracing::warn!("Failed to import durable cover for {}: {}", path, e);
                }
            }
        }
        imported
    })
    .await
    {
        Ok(imported) => imported,
        Err(e) => {
            tracing::warn!(
                "Runtime durable cover import task failed for {} path(s): {}",
                paths.len(),
                e
            );
            return;
        }
    };
    apply_imported_durable_covers(db, db_covers, imported).await;
}

/// 批量查询同专辑封面回退（S8-14）：一次 SQL 返回整批 missing 路径的同专辑候选。
///
/// 语义与逐首 [`Database::get_album_cover_fallback`] 一致：仅同一专辑归属
/// （归一化专辑名 + `album_artist` / 主歌手）可回退；完整 artist 相同时优先排序，
/// 空专辑、仅有自身封面、同归属无封面都不返回。结果只保留每个路径排序后的第一条有效候选。
async fn get_album_cover_fallbacks_batch(
    db: &Database,
    paths: &[String],
) -> Result<HashMap<String, String>, String> {
    if paths.is_empty() {
        return Ok(HashMap::new());
    }
    // MAX_BATCH_SIZE=100，远低于 SQLite 999 参数上限；仍按路径数量构造 IN。
    let placeholders = vec!["?"; paths.len()].join(",");
    let current_sql = format!(
        "SELECT path, album, artist, album_artist, cover FROM songs WHERE path IN ({placeholders})"
    );
    let mut current_query = sqlx::query_as::<
        _,
        (String, String, String, Option<String>, Option<String>),
    >(sqlx::AssertSqlSafe(current_sql));
    for path in paths {
        current_query = current_query.bind(path);
    }
    let current_rows = current_query
        .fetch_all(&db.pool)
        .await
        .map_err(|e| e.to_string())?;
    let current_by_path: HashMap<String, (String, String, Option<String>, Option<String>)> =
        current_rows
            .into_iter()
            .map(|(path, album, artist, album_artist, cover)| {
                (path, (album, artist, album_artist, cover))
            })
            .collect();

    // 不按原始 album 字符串预筛：先给全库有封面的歌曲按专辑身份键建索引，
    // 让归一化等价（全角/大小写/空格/版本后缀）的同归属专辑也能命中。
    let candidates: Vec<crate::album_identity::AlbumCoverCandidateRow> =
        sqlx::query_as::<_, crate::album_identity::AlbumCoverCandidateRow>(
            "SELECT path, cover, album, artist, album_artist
         FROM songs
         WHERE album != ''
           AND cover IS NOT NULL
           AND cover != ''
         ORDER BY rowid ASC",
        )
        .fetch_all(&db.pool)
        .await
        .map_err(|e| e.to_string())?;
    let mut candidates_by_key: HashMap<String, Vec<crate::album_identity::AlbumCoverCandidateRow>> =
        HashMap::new();
    for row in candidates {
        if let Some(key) = crate::album_identity::album_identity_key(
            Some(row.2.as_str()),
            Some(row.3.as_str()),
            row.4.as_deref(),
        ) {
            candidates_by_key.entry(key).or_default().push(row);
        }
    }

    let mut result: HashMap<String, String> = HashMap::with_capacity(paths.len());
    for path in paths {
        if result.contains_key(path) {
            continue;
        }
        let Some((cur_album, cur_artist, cur_album_artist, cur_cover)) = current_by_path.get(path)
        else {
            continue;
        };
        if cur_cover
            .as_deref()
            .is_some_and(|cover| !cover.trim().is_empty())
        {
            continue;
        }
        let Some(cur_key) = crate::album_identity::album_identity_key(
            Some(cur_album.as_str()),
            Some(cur_artist.as_str()),
            cur_album_artist.as_deref(),
        ) else {
            continue;
        };
        let Some(key_candidates) = candidates_by_key.get(&cur_key) else {
            continue;
        };
        if let Some(cover) = crate::album_identity::pick_album_cover_candidate(
            path,
            cur_artist.as_str(),
            key_candidates,
        ) {
            result.insert(path.clone(), cover);
        }
    }
    Ok(result)
}

/// 处理文件夹/内嵌封面回退候选（S8-15）：先解码并成功创建缩略图，之后才保存封面
/// 并产出可写库 token。损坏封面不会落盘/写库，避免下一轮继续命中坏 token 重试。
#[cfg(test)]
fn process_folder_fallback_candidates(
    missing: Vec<String>,
    mut extract: impl FnMut(&str) -> Option<(String, bool)>,
    create_thumbnail: impl Fn(&[u8], &str) -> Result<String, String>,
    save_cover: impl Fn(&str, &str, bool) -> Result<String, String>,
) -> (HashMap<String, String>, Vec<(String, String)>) {
    let mut thumbs: HashMap<String, String> = HashMap::new();
    let mut tokens: Vec<(String, String)> = Vec::new();

    for path in missing {
        let Some((cover, shared)) = extract(&path) else {
            continue;
        };
        let Some(bytes) = STANDARD.decode(&cover).ok() else {
            continue;
        };
        let Ok(thumbnail) = create_thumbnail(&bytes, &path) else {
            // 缩略图失败不回退整图（理由同 Step 3），也不保存 token / 写库。
            continue;
        };
        if let Ok(token) = save_cover(&path, &cover, shared) {
            tokens.push((path.clone(), token));
        }
        thumbs.insert(path, thumbnail);
    }

    (thumbs, tokens)
}

/// 同一批中共享同一封面 token 的歌曲只读取/解码/缩放/编码一次，
/// 再把缩略图缓存按路径写入（首路径落盘，其余路径尽量硬链接共享）。
fn create_thumbnails_for_cover_tokens(
    covers: Vec<(String, String)>,
    size: u32,
) -> HashMap<String, String> {
    use rayon::prelude::*;

    let mut groups: HashMap<String, Vec<String>> = HashMap::new();
    for (path, token) in covers {
        groups.entry(token).or_default().push(path);
    }

    groups
        .into_par_iter()
        .flat_map_iter(|(token, paths)| {
            let Some(representative) = paths.first() else {
                return Vec::new();
            };
            let Some(bytes) = crate::cover_store::read_cover_bytes_for_song(&token, representative)
            else {
                return Vec::new();
            };
            crate::thumbnail::create_thumbnails_for_paths(&bytes, &paths, size)
                .into_iter()
                .collect::<Vec<_>>()
        })
        .collect()
}

/// 不同封面的文件夹回退共用一个小型线程池：构建一次、跨请求复用，避免每个预热批次都新建线程；
/// 线程数限制在 4 路：比纯串行显著缩短全库就绪窗口，同时为 16 核机器上的 UI/渲染留出余量。
fn cover_fallback_pool() -> Option<&'static rayon::ThreadPool> {
    const FALLBACK_MAX_THREADS: usize = 4;
    static POOL: std::sync::LazyLock<Option<rayon::ThreadPool>> = std::sync::LazyLock::new(|| {
        let worker_threads = std::thread::available_parallelism()
            .map(|n| n.get().min(FALLBACK_MAX_THREADS))
            .unwrap_or(2);
        match rayon::ThreadPoolBuilder::new()
            .num_threads(worker_threads)
            .build()
        {
            Ok(pool) => Some(pool),
            Err(err) => {
                tracing::warn!(
                    "Failed to build bounded cover fallback pool ({}), falling back to sequential",
                    err
                );
                None
            }
        }
    });
    POOL.as_ref()
}

/// 从给定路径中查询不支持格式占位集合；查询失败时按空集合处理（不阻断既有封面回退）。
async fn unsupported_placeholder_path_set(
    db: &Database,
    paths: &[String],
) -> std::collections::HashSet<String> {
    if paths.is_empty() {
        return std::collections::HashSet::new();
    }
    match db.get_unsupported_placeholder_paths_in(paths).await {
        Ok(set) => set,
        Err(e) => {
            tracing::warn!(
                "Failed to filter unsupported placeholder cover fallback paths: {}",
                e
            );
            std::collections::HashSet::new()
        }
    }
}

async fn is_unsupported_placeholder_path(db: &Database, path: &str) -> bool {
    let paths = [path.to_string()];
    unsupported_placeholder_path_set(db, &paths)
        .await
        .contains(path)
}

async fn filter_cover_fallback_paths(db: &Database, paths: Vec<String>) -> Vec<String> {
    let skipped = unsupported_placeholder_path_set(db, &paths).await;
    if skipped.is_empty() {
        return paths;
    }
    paths
        .into_iter()
        .filter(|path| !skipped.contains(path))
        .collect()
}

/// 为批量接口中仍无封面的路径补文件夹/内嵌与同专辑封面回退，并按指定尺寸生成缩略图。
/// 返回新建缩略图 map；持久化写入沿用批量接口的预算与引用登记逻辑。
async fn fill_missing_covers_with_fallback(
    db_ref: &Database,
    missing: Vec<String>,
    music_folder: String,
    secondary_targets: Vec<std::path::PathBuf>,
    size: u32,
    background: bool,
) -> Result<HashMap<String, String>, String> {
    let missing = filter_cover_fallback_paths(db_ref, missing).await;
    if missing.is_empty() {
        return Ok(HashMap::new());
    }
    let mut created: HashMap<String, String> = HashMap::new();
    let folder = music_folder;
    let targets = secondary_targets;
    let folder_missing = missing.clone();
    let (fallback_created, covers_to_persist) = tokio::task::spawn_blocking(move || {
        let mut dir_cache: HashMap<std::path::PathBuf, Option<String>> = HashMap::new();
        let mut all_thumbs: HashMap<String, String> = HashMap::new();
        let mut all_tokens: Vec<(String, String)> = Vec::new();
        // 按封面内容分组：同目录 cover.jpg（或重复内嵌封面）只解码/缩放/编码一次，
        // 多个路径通过 create_thumbnails_for_paths 共享结果，避免后台预热 80 张封面串行十几秒。
        // 提取/处理按小批切分，避免一次性暂存 100 张内嵌封面 base64 造成后台内存尖峰；
        // 不同封面（如每张专辑各自文件夹一张 cover.jpg）用独立的有界线程池并行解码/缩放/编码，
        // 线程数限制在 4 路：比纯串行显著缩短全库就绪窗口，又把 CPU 竞争控制在多核机器可承受范围。
        const FALLBACK_GROUP_CHUNK_SIZE: usize = 24;
        use rayon::prelude::*;
        let fallback_pool = cover_fallback_pool();
        let process_group = |(shared, cover): (bool, String),
                             paths: Vec<String>|
         -> (HashMap<String, String>, Vec<(String, String)>) {
            let mut path_tokens: Vec<(String, String)> = Vec::new();
            // S8-15：先缩略图成功，再保存封面并产出 token；坏封面不写盘/不写库。
            let Ok(bytes) = STANDARD.decode(&cover) else {
                return (HashMap::new(), path_tokens);
            };
            let path_thumbs = crate::thumbnail::create_thumbnails_for_paths(&bytes, &paths, size);
            if path_thumbs.is_empty() {
                return (HashMap::new(), path_tokens);
            }
            let successful_paths: Vec<String> = paths
                .into_iter()
                .filter(|path| path_thumbs.contains_key(path))
                .collect();
            if shared {
                if let Ok(token) = crate::cover_store::save_shared_cover_from_bytes_for_songs(
                    &successful_paths,
                    &bytes,
                ) {
                    for path in &successful_paths {
                        path_tokens.push((path.clone(), token.clone()));
                    }
                }
            } else {
                for path in &successful_paths {
                    if let Ok(token) = crate::cover_store::save_cover_for_song(path, &bytes) {
                        path_tokens.push((path.clone(), token));
                    }
                }
            }
            (path_thumbs, path_tokens)
        };
        for chunk in folder_missing.chunks(FALLBACK_GROUP_CHUNK_SIZE) {
            let mut grouped: HashMap<(bool, String), Vec<String>> = HashMap::new();
            for path in chunk {
                if let Some((cover, shared)) =
                    extract_cover_blocking(path, &folder, &targets, &mut dir_cache)
                {
                    grouped
                        .entry((shared, cover))
                        .or_default()
                        .push(path.clone());
                }
            }
            let groups: Vec<_> = grouped.into_iter().collect();
            let results: Vec<_> = if background {
                match fallback_pool {
                    Some(pool) => pool.install(|| {
                        groups
                            .into_par_iter()
                            .map(|((shared, cover), paths)| process_group((shared, cover), paths))
                            .collect()
                    }),
                    None => groups
                        .into_iter()
                        .map(|((shared, cover), paths)| process_group((shared, cover), paths))
                        .collect(),
                }
            } else {
                // 前景/可见窗口回退走全局 rayon，不被后台私有线程池中的整库预热排队挡住。
                groups
                    .into_par_iter()
                    .map(|((shared, cover), paths)| process_group((shared, cover), paths))
                    .collect()
            };
            for (path_thumbs, path_tokens) in results {
                all_thumbs.extend(path_thumbs);
                all_tokens.extend(path_tokens);
            }
        }
        (all_thumbs, all_tokens)
    })
    .await
    .map_err(|e| e.to_string())?;

    let still_missing: Vec<String> = missing
        .into_iter()
        .filter(|path| !fallback_created.contains_key(path))
        .collect();
    created.extend(fallback_created);
    if !covers_to_persist.is_empty() {
        match db_ref.update_song_covers_batch(&covers_to_persist).await {
            Ok(()) => {
                // 批量补封面在入库前不淘汰；先登记本批新 token，再统一做预算淘汰。
                for (_, token) in &covers_to_persist {
                    if token.starts_with(crate::cover_store::COVER_TOKEN_PREFIX) {
                        crate::cover_store::add_referenced_cover_token(token);
                    }
                }
                crate::cover_store::enforce_cover_cache_budget();
            }
            Err(e) => tracing::warn!("Failed to persist fallback covers: {}", e),
        }
    }

    if still_missing.is_empty() {
        return Ok(created);
    }

    let album_fallbacks = match get_album_cover_fallbacks_batch(db_ref, &still_missing).await {
        Ok(fallbacks) => fallbacks,
        Err(e) => {
            tracing::warn!("Failed to batch-load album cover fallbacks: {}", e);
            HashMap::new()
        }
    };
    let album_candidates: Vec<(String, String)> = still_missing
        .iter()
        .filter_map(|path| {
            album_fallbacks
                .get(path)
                .map(|token| (path.clone(), token.clone()))
        })
        .collect();
    let album_successes: HashMap<String, (String, String)> = if album_candidates.is_empty() {
        HashMap::new()
    } else {
        let token_by_path: HashMap<String, String> = album_candidates.into_iter().collect();
        let covers: Vec<(String, String)> = token_by_path
            .iter()
            .map(|(path, token)| (path.clone(), token.clone()))
            .collect();
        match tokio::task::spawn_blocking(move || create_thumbnails_for_cover_tokens(covers, size))
            .await
        {
            Ok(thumbs) => thumbs
                .into_iter()
                .filter_map(|(path, thumb)| {
                    token_by_path
                        .get(&path)
                        .map(|token| (path, (token.clone(), thumb)))
                })
                .collect(),
            Err(e) => {
                tracing::warn!("Album fallback thumbnail task failed: {}", e);
                HashMap::new()
            }
        }
    };
    let mut album_thumbs: HashMap<String, String> = HashMap::new();
    let mut album_tokens: Vec<(String, String)> = Vec::new();
    for path in &still_missing {
        if let Some((token, thumb)) = album_successes.get(path) {
            album_thumbs.insert(path.clone(), thumb.clone());
            album_tokens.push((path.clone(), token.clone()));
        }
    }
    if !album_tokens.is_empty() {
        created.extend(album_thumbs);
        let durable_inputs = album_tokens.clone();
        if let Err(e) = tokio::task::spawn_blocking(move || {
            for (path, token) in durable_inputs {
                let Some(bytes) = crate::cover_store::read_cover_bytes_for_song(&token, &path)
                else {
                    continue;
                };
                if let Err(e) =
                    crate::cover_store::write_durable_cover_for_song(&path, &bytes, false)
                {
                    tracing::warn!("Failed to write durable batch album fallback cover: {}", e);
                }
            }
        })
        .await
        {
            tracing::warn!("Durable batch album fallback task failed: {}", e);
        }
        match db_ref.update_song_covers_batch(&album_tokens).await {
            Ok(()) => {
                for (_, token) in &album_tokens {
                    if token.starts_with(crate::cover_store::COVER_TOKEN_PREFIX) {
                        crate::cover_store::add_referenced_cover_token(token);
                    }
                }
            }
            Err(e) => tracing::warn!("Failed to persist album fallback covers: {}", e),
        }
    }
    Ok(created)
}

#[tauri::command]
pub async fn get_song_covers_batch(
    db: State<'_, Database>,
    paths: Vec<String>,
) -> Result<ApiResponse<HashMap<String, Option<String>>>, String> {
    use crate::thumbnail::THUMBNAIL_SMALL_SIZE;

    if paths.len() > MAX_BATCH_SIZE {
        return Ok(ApiResponse::err(format!(
            "Too many paths (max {})",
            MAX_BATCH_SIZE
        )));
    }

    let db_ref = db.inner().clone();
    let (music_folder, secondary_targets) =
        super::common::get_music_folder_and_targets(&db).await?;

    // Step 1: 批量校验路径 + 检查缩略图缓存（单次 spawn_blocking）
    let music_folder_clone = music_folder.clone();
    let secondary_targets_clone = secondary_targets.clone();
    let paths_for_check = paths.clone();
    let (valid_paths, cached) = tokio::task::spawn_blocking(move || {
        let mut cached: HashMap<String, String> = HashMap::new();
        // 批量校验：music_folder 只 canonicalize 一次，而不是每个路径各一次
        let valid = crate::path_validator::filter_paths_in_music_folder(
            &paths_for_check,
            &music_folder_clone,
            &secondary_targets_clone,
        );
        for path in &valid {
            // 缓存命中即读；未命中返回 None，无需先 exists 再读（那会重复解析路径）
            if let Some(b64) = crate::thumbnail::get_thumbnail_base64(path, THUMBNAIL_SMALL_SIZE) {
                cached.insert(path.clone(), b64);
            }
        }
        (valid, cached)
    })
    .await
    .map_err(|e| e.to_string())?;

    // Step 2: 未命中缓存的路径，单次 IN 查询替代 N 次 get_song_cover（消除 N+1）
    let uncached: Vec<String> = valid_paths
        .iter()
        .filter(|p| !cached.contains_key(*p))
        .cloned()
        .collect();

    let mut db_covers = if uncached.is_empty() {
        HashMap::new()
    } else {
        db_ref
            .get_song_covers_batch(&uncached)
            .await
            .map_err(|e| e.to_string())?
    };
    hydrate_missing_covers_from_durable(&db_ref, &mut db_covers, &uncached).await;

    // Step 3: 对 DB 有封面的路径，rayon 并行创建缩略图（CPU 密集：解码+Lanczos3+编码+写盘）
    let covers_for_thumbnail: Vec<(String, String)> = db_covers
        .iter()
        .filter_map(|(p, c)| c.as_ref().map(|c| (p.clone(), c.clone())))
        .collect();

    let mut created: HashMap<String, String> = if covers_for_thumbnail.is_empty() {
        HashMap::new()
    } else {
        tokio::task::spawn_blocking(move || {
            // cover 现在是 `file:{文件名}` 或旧的 base64，统一经 cover_store 解析。
            // 同专辑多首歌共享同一 token 时只生成一次缩略图，避免重复解码/缩放/编码；
            // 缩略图生成失败时**不回退整图**，防止批量 IPC 被原图放大。
            create_thumbnails_for_cover_tokens(covers_for_thumbnail, THUMBNAIL_SMALL_SIZE)
        })
        .await
        .map_err(|e| e.to_string())?
    };

    // Step 3.5: 仍无封面的路径优先尝试音频内嵌 / 同目录 cover.jpg/folder.jpg。
    // 与单曲链路保持同一优先级：音频有封面必须先用，不能被同专辑兄弟曲目的封面抢占；
    // 列表展示主要走批量接口，如果这里不回退，「封面图在文件夹里、列表却空白」
    // 的问题在小封面上依然存在。
    let missing: Vec<String> = uncached
        .iter()
        .filter(|p| !created.contains_key(*p))
        .cloned()
        .collect();
    if !missing.is_empty() {
        let fallback_created = fill_missing_covers_with_fallback(
            &db_ref,
            missing,
            music_folder.clone(),
            secondary_targets.clone(),
            THUMBNAIL_SMALL_SIZE,
            false,
        )
        .await?;
        created.extend(fallback_created);
    }

    // Step 4: 合并结果：缓存命中 > 新建缩略图 > None
    let mut result: HashMap<String, Option<String>> = HashMap::with_capacity(paths.len());
    for path in &paths {
        if let Some(b64) = cached.get(path) {
            result.insert(path.clone(), Some(b64.clone()));
        } else if let Some(thumbnail) = created.get(path) {
            result.insert(path.clone(), Some(thumbnail.clone()));
        } else {
            result.insert(path.clone(), None);
        }
    }

    Ok(ApiResponse::ok(result))
}

/// 批量按指定尺寸获取封面（目前用于专辑/歌手网格的 512px 封面预取）。
///
/// `include_fallback=true` 时对缺失项补文件夹/同专辑 fallback；
/// `background=true` 表示整库后台预热：fallback 分组在 4 路私有线程池内执行，
/// 前景/可见窗口的 fallback 分组直接走全局 rayon，避免被后台磁盘回退任务排队挡住；
/// 缩略图解码统一走全局 rayon，保证大曲库后台预热能及时完成、拖拽滚动条时尽可能命中清晰封面。
#[tauri::command]
pub async fn get_song_covers_batch_at_size(
    db: State<'_, Database>,
    paths: Vec<String>,
    size: u32,
    include_fallback: Option<bool>,
    background: Option<bool>,
) -> Result<ApiResponse<HashMap<String, Option<String>>>, String> {
    let Some(size) = known_thumbnail_size(size) else {
        return Ok(ApiResponse::err(format!("Unknown cover size: {}", size)));
    };
    let is_background = background.unwrap_or(false);
    if paths.len() > MAX_BATCH_SIZE {
        return Ok(ApiResponse::err(format!(
            "Too many paths (max {})",
            MAX_BATCH_SIZE
        )));
    }
    if paths.is_empty() {
        return Ok(ApiResponse::ok(HashMap::new()));
    }

    let db_ref = db.inner().clone();
    let (music_folder, secondary_targets) =
        super::common::get_music_folder_and_targets(&db).await?;

    let music_folder_clone = music_folder.clone();
    let secondary_targets_clone = secondary_targets.clone();
    let paths_for_check = paths.clone();
    let (valid_paths, cached) = tokio::task::spawn_blocking(move || {
        let valid = crate::path_validator::filter_paths_in_music_folder(
            &paths_for_check,
            &music_folder_clone,
            &secondary_targets_clone,
        );
        // 各路径的源文件 mtime 查询与缩略图读盘互相独立：批量封面请求一次几十条，
        // 串行逐条 open（Windows 杀软过滤下每次约 9–10ms）会把首屏预载拖到秒级，
        // 这里与批量路径校验一样用 rayon 并行化（保持内存缓存锁内条目简单克隆，不改变结果）。
        use rayon::prelude::*;
        let cached: HashMap<String, String> = valid
            .par_iter()
            .filter_map(|path| {
                crate::thumbnail::get_thumbnail_base64(path, size).map(|b64| (path.clone(), b64))
            })
            .collect();
        (valid, cached)
    })
    .await
    .map_err(|e| e.to_string())?;

    let uncached: Vec<String> = valid_paths
        .iter()
        .filter(|p| !cached.contains_key(*p))
        .cloned()
        .collect();
    let mut db_covers = if uncached.is_empty() {
        HashMap::new()
    } else {
        db_ref
            .get_song_covers_batch(&uncached)
            .await
            .map_err(|e| e.to_string())?
    };
    hydrate_missing_covers_from_durable(&db_ref, &mut db_covers, &uncached).await;

    let covers_for_thumbnail: Vec<(String, String)> = db_covers
        .iter()
        .filter_map(|(p, c)| c.as_ref().map(|c| (p.clone(), c.clone())))
        .collect();
    let mut created: HashMap<String, String> = if covers_for_thumbnail.is_empty() {
        HashMap::new()
    } else {
        tokio::task::spawn_blocking(move || {
            create_thumbnails_for_cover_tokens(covers_for_thumbnail, size)
        })
        .await
        .map_err(|e| e.to_string())?
    };

    if include_fallback.unwrap_or(false) {
        let missing: Vec<String> = uncached
            .iter()
            .filter(|p| !cached.contains_key(*p) && !created.contains_key(*p))
            .cloned()
            .collect();
        if !missing.is_empty() {
            let fallback_created = fill_missing_covers_with_fallback(
                &db_ref,
                missing,
                music_folder,
                secondary_targets,
                size,
                is_background,
            )
            .await?;
            created.extend(fallback_created);
        }
    }

    let mut result: HashMap<String, Option<String>> = HashMap::with_capacity(paths.len());
    for path in &paths {
        if let Some(b64) = cached.get(path) {
            result.insert(path.clone(), Some(b64.clone()));
        } else if let Some(thumbnail) = created.get(path) {
            result.insert(path.clone(), Some(thumbnail.clone()));
        } else {
            result.insert(path.clone(), None);
        }
    }
    Ok(ApiResponse::ok(result))
}

#[tauri::command]
pub async fn get_liked_paths(db: State<'_, Database>) -> Result<ApiResponse<Vec<String>>, String> {
    match db.get_liked_paths().await {
        Ok(paths) => Ok(ApiResponse::ok(paths)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[tauri::command]
pub async fn get_liked_songs(db: State<'_, Database>) -> Result<ApiResponse<Vec<Song>>, String> {
    match db.get_liked_songs().await {
        Ok(songs) => Ok(ApiResponse::ok(songs)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[tauri::command]
pub async fn toggle_like(
    db: State<'_, Database>,
    path: String,
    liked: bool,
) -> Result<ApiResponse<()>, String> {
    if let Err(e) = validate_path_in_music_folder(&db, &path).await {
        return Ok(ApiResponse::err(e));
    }

    match db.toggle_like(&path, liked).await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn clear_liked_songs(db: State<'_, Database>) -> Result<ApiResponse<usize>, String> {
    match db.clear_liked_songs().await {
        Ok(count) => Ok(ApiResponse::ok(count)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 按路径子集强制刷新歌曲元数据 / 封面 / 歌词统计（各界面内「刷新」使用）。
///
/// 只刷新给定路径、不扫描整个文件夹，也不新增/删除曲库记录。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn refresh_songs_metadata(
    db: State<'_, Database>,
    paths: Vec<String>,
) -> Result<ApiResponse<crate::scanner::RefreshSummary>, String> {
    match crate::scanner::refresh_song_metadata(&db, &paths).await {
        Ok(summary) => Ok(ApiResponse::ok(summary)),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

/// 取消当前正在进行的扫描（协作式，扫描器会在下一个检查点尽快退出）。
#[tauri::command]
pub fn cancel_scan() -> ApiResponse<()> {
    crate::scanner::request_cancel();
    ApiResponse::ok(())
}

#[tauri::command]
pub async fn scan_folder(
    db: State<'_, Database>,
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<ApiResponse<crate::scanner::ScanSummary>, String> {
    // 安全检查：扫描路径必须在音乐文件夹内（validate 返回 music_folder，复用避免重复查询）
    let music_folder = match validate_path_in_music_folder(&db, &path).await {
        Ok(folder) => folder,
        Err(e) => return Ok(ApiResponse::err(e)),
    };

    // 清理范围：扫描主文件夹时全局清理，扫描子文件夹时仅清理该文件夹范围，
    // 避免扫描子文件夹时误删其他文件夹（如未挂载的外部盘）的歌曲。
    // 用 canonicalize 比较，避免尾斜杠 / symlink 形式差异导致误判。
    let is_primary_folder = tokio::task::spawn_blocking({
        let music_folder = music_folder.clone();
        let path = path.clone();
        move || {
            let canon_music = std::path::Path::new(&music_folder).canonicalize().ok();
            let canon_path = std::path::Path::new(&path).canonicalize().ok();
            canon_music.is_some() && canon_path.is_some() && canon_music == canon_path
        }
    })
    .await
    .unwrap_or(false);

    // 与启动扫描共用同一份「清理 → 扫描 → 落库 → 回收缩略图 → 广播」实现
    let scope = if is_primary_folder {
        crate::scanner::CleanupScope::Global
    } else {
        crate::scanner::CleanupScope::Folder
    };
    match crate::scanner::scan_and_persist(&db, &path, scope, &app_handle).await {
        Ok(result) => Ok(ApiResponse::ok(result)),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::thumbnail::{
        THUMBNAIL_LARGE_SIZE, THUMBNAIL_RAIL_SIZE, THUMBNAIL_SMALL_SIZE, THUMBNAIL_XLARGE_SIZE,
    };

    #[test]
    fn known_thumbnail_size_accepts_only_registered_tiers() {
        assert_eq!(
            known_thumbnail_size(THUMBNAIL_SMALL_SIZE),
            Some(THUMBNAIL_SMALL_SIZE)
        );
        assert_eq!(
            known_thumbnail_size(THUMBNAIL_LARGE_SIZE),
            Some(THUMBNAIL_LARGE_SIZE)
        );
        assert_eq!(
            known_thumbnail_size(THUMBNAIL_RAIL_SIZE),
            Some(THUMBNAIL_RAIL_SIZE)
        );
        assert_eq!(
            known_thumbnail_size(THUMBNAIL_XLARGE_SIZE),
            Some(THUMBNAIL_XLARGE_SIZE)
        );
        assert_eq!(known_thumbnail_size(0), None);
        assert_eq!(known_thumbnail_size(999), None);
    }

    #[test]
    fn cover_fallback_pool_is_bounded_and_reused() {
        let Some(first) = cover_fallback_pool() else {
            panic!("fallback pool should build on this platform");
        };
        let second = cover_fallback_pool().expect("fallback pool should stay available");
        assert!(
            std::ptr::eq(first, second),
            "fallback pool should be reused"
        );
        assert!(
            (1..=4).contains(&first.current_num_threads()),
            "fallback pool should stay within 1-4 worker threads"
        );
    }

    fn make_cover_test_song(path: &str, artist: &str, album: &str, cover: Option<&str>) -> Song {
        Song {
            id: path.to_string(),
            title: path.to_string(),
            artist: artist.to_string(),
            album: album.to_string(),
            album_artist: None,
            duration: 180.0,
            path: path.to_string(),
            cover: cover.map(str::to_string),
            created_at: chrono::Utc::now(),
            file_mtime: None,
            track_number: None,
            file_size: None,
            is_placeholder: false,
        }
    }

    #[tokio::test]
    async fn album_cover_batch_fallback_matches_single_query_semantics_and_records_perf() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        let mut album_artist_missing =
            make_cover_test_song("/music/f1.mp3", "TrackF1", "AlbumF", None);
        album_artist_missing.album_artist = Some("AlbumOwnerF".to_string());
        let mut album_artist_cover =
            make_cover_test_song("/music/f2.mp3", "TrackF2", "AlbumF", Some("file:f2.jpg"));
        album_artist_cover.album_artist = Some("AlbumOwnerF".to_string());
        let mut songs = vec![
            make_cover_test_song("/music/a1.mp3", "ArtistA", "AlbumA", None),
            make_cover_test_song("/music/a2.mp3", "ArtistA", "AlbumA", Some("file:a2.jpg")),
            make_cover_test_song("/music/a3.mp3", "Other", "AlbumA", Some("file:a3.jpg")),
            make_cover_test_song("/music/b1.mp3", "ArtistB", "AlbumB", None),
            make_cover_test_song("/music/b2.mp3", "Guest", "AlbumB", Some("file:b2.jpg")),
            make_cover_test_song("/music/b3.mp3", "ArtistB", "AlbumB", Some("file:b3.jpg")),
            make_cover_test_song("/music/b4.mp3", "Guest2", "AlbumB", None),
            make_cover_test_song("/music/c0.mp3", "ArtistC", "AlbumC", Some("file:c0.jpg")),
            make_cover_test_song("/music/c1.mp3", "ArtistC", "AlbumC", None),
            make_cover_test_song("/music/e1.mp3", "ArtistE", "", None),
            make_cover_test_song("/music/e2.mp3", "ArtistE", "", Some("file:e2.jpg")),
            make_cover_test_song("/music/d1.mp3", "ArtistD feat. Guest", "AlbumD", None),
            make_cover_test_song("/music/d2.mp3", "ArtistD", "AlbumD", Some("file:d2.jpg")),
            make_cover_test_song("/music/g1.mp3", "ArtistG", "AlbumG", None),
            make_cover_test_song(
                "/music/g2.mp3",
                "ArtistG",
                "AlbumG [首版]",
                Some("file:g2.jpg"),
            ),
            album_artist_missing,
            album_artist_cover,
        ];
        // 20 张专辑 × 每张 1 首有封面 + 4 首缺封面，用于批量语义与耗时记录。
        for album_idx in 0..20 {
            let album = format!("PerfAlbum{album_idx}");
            let artist = format!("PerfArtist{album_idx}");
            songs.push(make_cover_test_song(
                &format!("/music/perf-{album_idx}-cover.mp3"),
                &artist,
                &album,
                Some(&format!("file:perf-{album_idx}.jpg")),
            ));
            for song_idx in 0..4 {
                let other_artist = if song_idx % 2 == 0 {
                    artist.as_str()
                } else {
                    "Guest"
                };
                songs.push(make_cover_test_song(
                    &format!("/music/perf-{album_idx}-{song_idx}.mp3"),
                    other_artist,
                    &album,
                    None,
                ));
            }
        }
        db.upsert_songs(&songs).await.unwrap();

        let missing: Vec<String> = songs
            .iter()
            .filter(|s| s.cover.is_none())
            .map(|s| s.path.clone())
            .collect();
        let batch_start = std::time::Instant::now();
        let batch = get_album_cover_fallbacks_batch(&db, &missing)
            .await
            .unwrap();
        let batch_elapsed = batch_start.elapsed();

        let seq_start = std::time::Instant::now();
        let mut sequential = HashMap::new();
        for path in &missing {
            if let Ok(Some(cover)) = db.get_album_cover_fallback(path).await {
                sequential.insert(path.clone(), cover);
            }
        }
        let seq_elapsed = seq_start.elapsed();
        eprintln!(
            "[S8-14 perf] {} missing paths: batch={:?}, sequential={:?}",
            missing.len(),
            batch_elapsed,
            seq_elapsed
        );

        // 同归属复用、同歌手优先、跨歌手同名专辑不匹配、feat/album_artist 同归属可匹配、空专辑不匹配。
        assert_eq!(
            batch.get("/music/a1.mp3").map(String::as_str),
            Some("file:a2.jpg")
        );
        assert_eq!(
            batch.get("/music/b1.mp3").map(String::as_str),
            Some("file:b3.jpg"),
            "应跳过 Guest 的同名专辑封面，使用同归属歌手 ArtistB 的封面"
        );
        assert!(
            !batch.contains_key("/music/b4.mp3"),
            "Guest2 与 AlbumB 的归属歌手不同，不得回退到 ArtistB/Guest 的封面"
        );
        assert_eq!(
            batch.get("/music/c1.mp3").map(String::as_str),
            Some("file:c0.jpg")
        );
        assert_eq!(
            batch.get("/music/d1.mp3").map(String::as_str),
            Some("file:d2.jpg"),
            "无 album_artist 时 feat 曲与同专辑独唱曲主歌手相同，应复用封面"
        );
        assert_eq!(
            batch.get("/music/f1.mp3").map(String::as_str),
            Some("file:f2.jpg"),
            "显式 album_artist 相同的不同曲目歌手应复用同专辑封面"
        );
        assert_eq!(
            batch.get("/music/g1.mp3").map(String::as_str),
            Some("file:g2.jpg"),
            "归一化等价专辑名（版本后缀）应命中同归属回退"
        );
        assert!(!batch.contains_key("/music/e1.mp3"));

        // 与逐首旧实现逐路径完全一致（含仅有自身封面的 c0 返回 None）。
        let mut query_paths = missing.clone();
        query_paths.push("/music/c0.mp3".to_string());
        query_paths.push("/music/not-in-db.mp3".to_string());
        let batch_checked = get_album_cover_fallbacks_batch(&db, &query_paths)
            .await
            .unwrap();
        let mut sequential_checked = HashMap::new();
        for path in &query_paths {
            if let Ok(Some(cover)) = db.get_album_cover_fallback(path).await {
                sequential_checked.insert(path.clone(), cover);
            }
        }
        assert_eq!(batch_checked, sequential_checked);
        assert!(!batch_checked.contains_key("/music/c0.mp3"));
        assert!(!batch_checked.contains_key("/music/not-in-db.mp3"));
    }

    #[tokio::test]
    async fn runtime_imported_durable_cover_updates_batch_result_and_db() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();
        let path = "/music/durable-cover.mp3";
        db.upsert_songs(&[make_cover_test_song(path, "Artist", "Album", None)])
            .await
            .unwrap();

        let mut db_covers = HashMap::from([(path.to_string(), None)]);
        apply_imported_durable_covers(
            &db,
            &mut db_covers,
            vec![(path.to_string(), "file:imported.jpg".to_string())],
        )
        .await;

        assert_eq!(
            db_covers.get(path).and_then(|c| c.as_deref()),
            Some("file:imported.jpg")
        );
        assert_eq!(
            db.get_song_cover(path).await.unwrap().as_deref(),
            Some("file:imported.jpg")
        );
    }

    #[tokio::test]
    async fn cover_fallback_filter_skips_unsupported_placeholders_but_keeps_metadata_failures() {
        let tmp = tempfile::TempDir::new().unwrap();
        let db = Database::new_test(&tmp.path().join("test.db"))
            .await
            .unwrap();

        let mut unsupported = make_cover_test_song(
            "/music/broken.mflac",
            crate::constants::UNSUPPORTED_PLACEHOLDER_ARTIST,
            crate::constants::UNSUPPORTED_PLACEHOLDER_ALBUM,
            None,
        );
        unsupported.is_placeholder = true;

        let mut metadata_failure = make_cover_test_song(
            "/music/tagless.mp3",
            "Unknown Artist",
            "Unknown Album",
            None,
        );
        metadata_failure.is_placeholder = true;

        let normal = make_cover_test_song("/music/normal.mp3", "Artist", "Album", None);
        db.upsert_songs(&[unsupported, metadata_failure, normal])
            .await
            .unwrap();

        assert!(is_unsupported_placeholder_path(&db, "/music/broken.mflac").await);
        assert!(!is_unsupported_placeholder_path(&db, "/music/tagless.mp3").await);
        assert!(!is_unsupported_placeholder_path(&db, "/music/not-in-db.mp3").await);

        let kept = filter_cover_fallback_paths(
            &db,
            vec![
                "/music/broken.mflac".to_string(),
                "/music/tagless.mp3".to_string(),
                "/music/normal.mp3".to_string(),
            ],
        )
        .await;
        assert_eq!(
            kept,
            vec![
                "/music/tagless.mp3".to_string(),
                "/music/normal.mp3".to_string()
            ]
        );

        // 全是不支持格式占位时，批量回退在进入目录/内嵌封面提取前直接返回。
        let music_root = tmp.path().join("music");
        std::fs::create_dir_all(&music_root).unwrap();
        let result = fill_missing_covers_with_fallback(
            &db,
            vec!["/music/broken.mflac".to_string()],
            music_root.to_string_lossy().to_string(),
            Vec::new(),
            THUMBNAIL_SMALL_SIZE,
            true,
        )
        .await
        .unwrap();
        assert!(result.is_empty());
    }

    #[test]
    fn folder_fallback_corrupt_cover_is_not_saved_before_thumbnail_success() {
        use std::cell::Cell;

        let save_calls = Cell::new(0);
        let (thumbs, tokens) = process_folder_fallback_candidates(
            vec!["/music/bad.mp3".to_string()],
            |_| Some(("bm90IGEganBlZw==".to_string(), true)),
            |_bytes, _path| Err("decode failed".to_string()),
            |_path, _cover, _shared| {
                save_calls.set(save_calls.get() + 1);
                Ok("file:never.jpg".to_string())
            },
        );
        assert!(thumbs.is_empty());
        assert!(tokens.is_empty());
        assert_eq!(save_calls.get(), 0, "坏封面不得先保存 token");

        let (thumbs, tokens) = process_folder_fallback_candidates(
            vec!["/music/bad-base64.mp3".to_string()],
            |_| Some(("!!!not-base64".to_string(), false)),
            |_bytes, _path| panic!("非法 base64 不应进入缩略图创建"),
            |_path, _cover, _shared| panic!("非法 base64 不应进入封面保存"),
        );
        assert!(thumbs.is_empty());
        assert!(tokens.is_empty());

        let (thumbs, tokens) = process_folder_fallback_candidates(
            vec!["/music/ok.mp3".to_string()],
            |_| Some(("b2s=".to_string(), true)),
            |bytes, _path| {
                assert_eq!(bytes, b"ok");
                Ok("thumb-ok".to_string())
            },
            |path, _cover, shared| {
                assert_eq!(path, "/music/ok.mp3");
                assert!(shared);
                Ok("file:ok.jpg".to_string())
            },
        );
        assert_eq!(
            thumbs.get("/music/ok.mp3").map(String::as_str),
            Some("thumb-ok")
        );
        assert_eq!(
            tokens,
            vec![("/music/ok.mp3".to_string(), "file:ok.jpg".to_string())]
        );

        // 保存失败时仍保留已生成的缩略图（与旧行为一致），但不产生待写库 token。
        let (thumbs, tokens) = process_folder_fallback_candidates(
            vec!["/music/save-fail.mp3".to_string()],
            |_| Some(("b2s=".to_string(), false)),
            |_bytes, _path| Ok("thumb-ok".to_string()),
            |_path, _cover, _shared| Err("disk full".to_string()),
        );
        assert_eq!(
            thumbs.get("/music/save-fail.mp3").map(String::as_str),
            Some("thumb-ok")
        );
        assert!(tokens.is_empty());
    }
}
