use tauri::State;

use super::common::{ApiResponse, ALLOWED_SETTING_KEYS};
use crate::database::Database;

#[tauri::command]
pub async fn set_setting(
    db: State<'_, Database>,
    key: String,
    value: String,
) -> Result<ApiResponse<()>, String> {
    if !ALLOWED_SETTING_KEYS.contains(&key.as_str()) {
        return Ok(ApiResponse::err(format!(
            "Setting key '{}' is not allowed",
            key
        )));
    }

    // 更换音乐文件夹时，旧目录下的歌曲记录会因路径不在新目录内而**全部校验失败**
    // （列表里可见，但播放/收藏/取歌词/删除都返回 Access denied）。
    // 旧文件通常仍在磁盘上，所以 cleanup_nonexistent_songs 不会清理它们 ——
    // 必须在这里显式按「是否还在曲库根下」清理，否则界面会一直留着一批点不动的歌。
    let previous = if key == "music_folder" {
        db.get_setting("music_folder").await.ok().flatten()
    } else {
        None
    };

    match db.set_setting(&key, &value).await {
        Ok(_) => {
            #[cfg(feature = "pro-formats")]
            if key == "ffmpeg_path" {
                crate::ffmpeg_decoder::set_configured_ffmpeg_path(Some(value.clone()));
            }
            if let Some(previous) = previous {
                // 只在值真正变化时清理。等价写法（尾斜杠、符号链接、`.`/`..`）
                // 必须视为「未变化」：否则会取消正在进行的扫描；虽然
                // cleanup_songs_outside_folder 内部也做了等价路径保护，
                // 但无意义地打断扫描仍是用户可感知的副作用。
                let changed = !crate::paths::folders_equivalent(&previous, &value);
                // ⚠️ 数据安全护栏：新目录必须**实际存在且是目录**才清理。
                // 若传入的是不存在的路径（拼写错误、外接盘未挂载、直接 invoke 乱传），
                // 所有歌曲都会被判定为「不在曲库根下」→ 整库记录连同喜欢/播放历史
                // 被级联删除且不可恢复。目录不可用时一律跳过，等目录可用后
                // 重新设置（或下次扫描）再清理。
                let new_folder_usable =
                    std::path::Path::new(&value).is_dir() && !value.trim().is_empty();
                if changed {
                    // 换目录时取消正在进行的旧扫描：否则旧扫描晚到会把旧目录歌曲
                    // 重新写回，形成「列表可见但所有操作 Access denied」的幽灵记录。
                    // 新扫描会在旧扫描释放全局锁后开始。
                    crate::scanner::request_cancel();
                }
                if changed && !previous.trim().is_empty() && new_folder_usable {
                    // 在扫描锁内清理：旧扫描可能还在写库，锁外清理会被它把
                    // 刚删掉的旧目录歌曲重新写回（见 scanner::with_scan_lock）
                    let db = db.inner().clone();
                    let folder = value.clone();
                    let result = crate::scanner::with_scan_lock(|| async move {
                        db.cleanup_songs_outside_folder(&folder).await
                    })
                    .await;
                    match result {
                        Ok(removed) => {
                            if removed > 0 {
                                tracing::info!(
                                    "Removed {} song(s) outside the new music folder",
                                    removed
                                );
                            }
                        }
                        Err(e) => {
                            // 清理失败不回滚设置：目录已经换好，残留记录下次扫描还能再清
                            tracing::error!("Failed to cleanup songs outside new folder: {}", e);
                        }
                    }
                } else if changed && !new_folder_usable {
                    tracing::warn!(
                        "Skipped cleanup for new music folder '{}': not an existing directory",
                        value
                    );
                }
            }
            Ok(ApiResponse::ok(()))
        }
        Err(e) => Ok(ApiResponse::err(e)),
    }
}
