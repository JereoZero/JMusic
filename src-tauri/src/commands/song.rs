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
#[tauri::command]
pub fn get_cover_cache_stats() -> Result<ApiResponse<crate::cover_store::CoverCacheStats>, String> {
    match crate::cover_store::cover_cache_stats() {
        Ok(stats) => Ok(ApiResponse::ok(stats)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 获取歌手头像（网易云音乐公开搜索结果，300×300 JPEG base64，带本地缓存）。
/// 缓存统一落在 `cover_cache_dir` 管理的本地数据目录 `artist_avatars/`；
/// 主音乐文件夹仅用于定位旧版 `.jlocal/artist_avatars/` 做首次读取迁移，
/// 未配置主音乐文件夹时仍可正常使用统一缓存目录。
/// 失败 / 未匹配时返回 None，由前端显示歌手首字占位头像。
#[tauri::command]
pub async fn get_artist_avatar(
    db: State<'_, Database>,
    artist: String,
) -> Result<ApiResponse<Option<String>>, String> {
    let music_folder = match get_music_folder_and_targets(&db).await {
        Ok((folder, _)) => Some(std::path::PathBuf::from(folder)),
        Err(e) => {
            tracing::debug!(
                "artist avatar legacy migration skipped (music folder unavailable): {e}"
            );
            None
        }
    };
    Ok(ApiResponse::ok(
        crate::artist_avatar::get_artist_avatar(&artist, music_folder.as_deref()).await,
    ))
}

/// 获取全部自定义歌手头像封面映射（artist_key → 歌曲路径）。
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
                // 封面落盘后再写 DB，避免重新引入 base64 大字段。
                // 落盘失败时退回旧格式，至少保证封面能展示。
                let path_for_save = path.to_string();
                let cover_for_save = cover.clone();
                let saved = tokio::task::spawn_blocking(move || {
                    crate::cover_store::save_cover_from_base64(&path_for_save, &cover_for_save)
                })
                .await;
                let value = match saved {
                    Ok(Ok(token)) => token,
                    _ => cover.clone(),
                };
                if let Err(e) = db.update_song_cover(path, &value).await {
                    tracing::warn!("Failed to update song cover: {}", e);
                } else if value.starts_with(crate::cover_store::COVER_TOKEN_PREFIX) {
                    crate::cover_store::add_referenced_cover_token(&value);
                    crate::cover_store::enforce_cover_cache_budget();
                }
                return Some(cover);
            }
        }
        Err(e) => tracing::error!("Failed to extract cover: {}", e),
    }

    // 2. 查找同目录封面文件 (cover.jpg/folder.jpg/artist.jpg 等)
    if let Some(cover) = find_fallback_cover(path, music_folder, secondary_targets).await {
        // 按内容哈希共享落盘：同一专辑多首歌引用同一个封面文件；
        // 写回 DB 后，小封面（列表）也能复用，不必每次重新扫目录。
        let cover_for_save = cover.clone();
        let saved = tokio::task::spawn_blocking(move || {
            crate::cover_store::save_shared_cover_from_base64(&cover_for_save)
        })
        .await;
        if let Ok(Ok(token)) = saved {
            if let Err(e) = db.update_song_cover(path, &token).await {
                tracing::warn!("Failed to persist fallback cover: {}", e);
            } else if token.starts_with(crate::cover_store::COVER_TOKEN_PREFIX) {
                crate::cover_store::add_referenced_cover_token(&token);
                crate::cover_store::enforce_cover_cache_budget();
            }
        }
        return Some(cover);
    }

    // 3. 同专辑回退：部分曲目没有内嵌封面，复用同专辑其他曲目已提取的封面
    if let Ok(Some(token)) = db.get_album_cover_fallback(path).await {
        if let Some(bytes) = crate::cover_store::read_cover_bytes(&token) {
            use base64::{engine::general_purpose::STANDARD, Engine};
            if let Err(e) = db.update_song_cover(path, &token).await {
                tracing::warn!("Failed to persist album fallback cover: {}", e);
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
                    return Some(base64::engine::general_purpose::STANDARD.encode(&bytes));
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
            return Some((cover, false));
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

    let db_covers = if uncached.is_empty() {
        HashMap::new()
    } else {
        db_ref
            .get_song_covers_batch(&uncached)
            .await
            .map_err(|e| e.to_string())?
    };

    // Step 3: 对 DB 有封面的路径，rayon 并行创建缩略图（CPU 密集：解码+Lanczos3+编码+写盘）
    let covers_for_thumbnail: Vec<(String, String)> = db_covers
        .iter()
        .filter_map(|(p, c)| c.as_ref().map(|c| (p.clone(), c.clone())))
        .collect();

    let mut created: HashMap<String, String> = if covers_for_thumbnail.is_empty() {
        HashMap::new()
    } else {
        tokio::task::spawn_blocking(move || {
            use rayon::prelude::*;
            covers_for_thumbnail
                .into_par_iter()
                .filter_map(|(path, cover)| {
                    // cover 现在是 `file:{文件名}` 或旧的 base64，统一经 cover_store 解析。
                    // 缩略图生成失败时**不回退整图**：这是列表用的小位图，塞进几 MB
                    // 原图会让一次批量请求放大成几十 MB 的 IPC 负载与内存占用。
                    let thumbnail =
                        crate::cover_store::read_cover_bytes(&cover).and_then(|bytes| {
                            crate::thumbnail::create_thumbnail(&bytes, &path, THUMBNAIL_SMALL_SIZE)
                                .ok()
                        })?;
                    Some((path, thumbnail))
                })
                .collect()
        })
        .await
        .map_err(|e| e.to_string())?
    };

    // Step 3.5: 仍无封面的路径尝试同目录 cover.jpg/folder.jpg。
    // 列表展示主要走批量接口，如果这里不回退，「封面图在文件夹里、列表却空白」
    // 的问题在小封面上依然存在。
    let missing: Vec<String> = uncached
        .iter()
        .filter(|p| !created.contains_key(*p))
        .cloned()
        .collect();
    let missing = {
        // Step 3.6: 同专辑封面回退（在目录封面查找之前，优先复用已有专辑封面）
        let mut still_missing = Vec::new();
        let mut album_thumbs: HashMap<String, String> = HashMap::new();
        let mut album_tokens: Vec<(String, String)> = Vec::new();
        for path in &missing {
            let fallback_token = db_ref.get_album_cover_fallback(path).await;
            let Ok(Some(token)) = fallback_token else {
                still_missing.push(path.clone());
                continue;
            };
            let token_for_thumb = token.clone();
            let path_for_thumb = path.clone();
            let thumb = tokio::task::spawn_blocking(move || {
                crate::cover_store::read_cover_bytes(&token_for_thumb).and_then(|bytes| {
                    crate::thumbnail::create_thumbnail(
                        &bytes,
                        &path_for_thumb,
                        THUMBNAIL_SMALL_SIZE,
                    )
                    .ok()
                })
            })
            .await
            .ok()
            .flatten();
            if let Some(thumb) = thumb {
                album_thumbs.insert(path.clone(), thumb);
                album_tokens.push((path.clone(), token));
            } else {
                still_missing.push(path.clone());
            }
        }
        if !album_thumbs.is_empty() {
            created.extend(album_thumbs);
            if let Err(e) = db_ref.update_song_covers_batch(&album_tokens).await {
                tracing::warn!("Failed to persist album fallback covers: {}", e);
            }
        }
        still_missing
    };
    if !missing.is_empty() {
        let folder = music_folder.clone();
        let targets = secondary_targets.clone();
        let (fallback_created, covers_to_persist) = tokio::task::spawn_blocking(move || {
            use base64::{engine::general_purpose::STANDARD, Engine};
            let mut dir_cache: HashMap<std::path::PathBuf, Option<String>> = HashMap::new();
            let mut thumbs: HashMap<String, String> = HashMap::new();
            let mut tokens: Vec<(String, String)> = Vec::new();

            for path in missing {
                let Some((cover, shared)) =
                    extract_cover_blocking(&path, &folder, &targets, &mut dir_cache)
                else {
                    continue;
                };
                let token = if shared {
                    crate::cover_store::save_shared_cover_from_base64(&cover)
                } else {
                    crate::cover_store::save_cover_from_base64(&path, &cover)
                };
                if let Ok(token) = token {
                    tokens.push((path.clone(), token));
                }
                let Some(thumbnail) = STANDARD.decode(&cover).ok().and_then(|bytes| {
                    crate::thumbnail::create_thumbnail(&bytes, &path, THUMBNAIL_SMALL_SIZE).ok()
                }) else {
                    // 缩略图失败不回退整图（理由同 Step 3）
                    continue;
                };
                thumbs.insert(path, thumbnail);
            }

            (thumbs, tokens)
        })
        .await
        .map_err(|e| e.to_string())?;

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
}
