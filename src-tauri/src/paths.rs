use crate::constants::is_playable_extension;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// 判断「目录存在且看起来是个音乐库」——**删除曲库记录前的护栏**。
///
/// # 为什么需要它
///
/// 更换音乐文件夹会把「不在新目录下」的歌曲记录连同喜欢/播放历史**永久删除**
/// （经 FK `ON DELETE CASCADE`）。此前的护栏只判断「新路径是目录」，而系统选择器
/// 选中的目录**必然**是目录 —— 所以用户**选错一个空目录**时护栏完全无效：
/// 所有歌曲都不在新目录下 → 整库记录被删光，而喜欢与播放历史是纯数据库数据、
/// 不可恢复（音频文件本身还在磁盘上）。
///
/// 判定升级为：目录下**至少存在一个可播放音频文件**。命中即返回，不做全量遍历。
///
/// # 失败方向是安全的
///
/// 判定不通过时**跳过清理**，后果只是「旧目录的记录暂时留在列表里」（成为
/// 操作被拒的僵尸条目），等目录真正有内容后再扫一次即可自动清掉；
/// 而不加护栏的失败方向是**不可恢复的数据丢失**。
///
/// 遍历有界：深度上限 [`AUDIO_SEARCH_MAX_DEPTH`]，跳过隐藏目录与 `@eaDir`，
/// 不跟随符号链接（避免成环），命中首个音频文件即停止。
pub const AUDIO_SEARCH_MAX_DEPTH: usize = 6;

pub fn folder_contains_audio(folder: &std::path::Path) -> bool {
    if !folder.is_dir() {
        return false;
    }

    use walkdir::WalkDir;
    for entry in WalkDir::new(folder)
        .max_depth(AUDIO_SEARCH_MAX_DEPTH)
        .follow_links(false)
        .max_open(32)
        .into_iter()
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            let name = e.file_name().to_string_lossy();
            !name.starts_with('.') && name != "@eaDir"
        })
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let is_audio = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .map(is_playable_extension)
            .unwrap_or(false);
        if is_audio {
            return true;
        }
    }
    false
}

/// 把「目录路径」展开成可用于前缀比较的**等价形式**列表。
///
/// # 为什么需要
///
/// 换音乐文件夹时，用户可能选中与当前曲库**指向同一目录**、但写法不同的路径：
/// 符号链接（`/Volumes/ext/Music` → `/Users/x/Music`）、含 `.`/`..` 的路径、
/// 尾部分隔符等。若只用原始字符串做前缀比较，这些等价路径会被判成「完全不同」，
/// 随后按「不在新目录下」清理记录，会把整库歌曲连同喜欢/播放历史
/// （经 FK `ON DELETE CASCADE`）**永久删除**。
///
/// # 返回值
///
/// 原始形式（总是包含）+ canonicalize 结果（可解析时）。调用方对「原始形式
/// 不匹配」的路径再用 canonicalize 形式比对一次即可；这样正常场景零额外 IO，
/// 只有可疑路径才走慢路径。
pub fn folder_aliases(folder: &str) -> Vec<PathBuf> {
    let mut aliases = vec![PathBuf::from(folder)];
    if let Ok(canon) = Path::new(folder).canonicalize() {
        if !aliases.contains(&canon) {
            aliases.push(canon);
        }
    }
    aliases
}

/// 判断两个目录字符串是否指向**同一个目录**（含符号链接、`.`/`..`、尾部斜杠差异）。
///
/// 用于「换音乐文件夹」时判断设置值是否**真的**变了：等价写法既不该触发
/// 记录清理，也不该取消正在进行的扫描。
pub fn folders_equivalent(a: &str, b: &str) -> bool {
    let trim = |s: &str| s.trim_end_matches(['/', '\\']).to_string();
    let (a, b) = (trim(a), trim(b));
    if a == b {
        return true;
    }
    // 任一侧无法 canonicalize（目录不存在）时只能按字符串判定 —— 视为不同。
    let a_aliases = folder_aliases(&a);
    let b_aliases = folder_aliases(&b);
    a_aliases.iter().any(|x| b_aliases.contains(x))
}

/// 本地数据目录（封面/缩略图等缓存），不依赖 AppHandle。
///
/// 与 [`get_app_data_dir`] 的取值保持一致：优先 `JLOCAL_DATA_DIR`（dev 环境），
/// 否则回退到系统本地数据目录下的 `com.jlocal.app`。
/// 该函数被缩略图与封面缓存共用，避免两处各自解析环境变量导致目录分叉。
pub fn get_local_data_dir() -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("JLOCAL_DATA_DIR") {
        return Ok(PathBuf::from(dir));
    }
    Ok(dirs::data_local_dir()
        .ok_or_else(|| "Failed to get local data directory".to_string())?
        .join("com.jlocal.app"))
}

/// 获取应用数据目录
///
/// 默认使用 Tauri 的 `app_data_dir()`（macOS: ~/Library/Application Support/<identifier>/）。
///
/// Dev 环境下可通过 `JLOCAL_DATA_DIR` 环境变量覆盖（如 Trae sandbox 限制 ~/Library 访问时）：
/// ```sh
/// JLOCAL_DATA_DIR=./jlocal-dev-data npm run tauri dev
/// ```
pub fn get_app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("JLOCAL_DATA_DIR") {
        let path = PathBuf::from(&dir);
        if !path.exists() {
            std::fs::create_dir_all(&path)
                .map_err(|e| format!("无法创建数据目录 {}: {}", path.display(), e))?;
        }
        return Ok(path);
    }
    app.path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {}", e))
}

/// 旧版数据库路径（`app_data/data/music.db`）。
///
/// 现在数据库跟着主音乐文件夹走（见 [`library_db_path`]），但这个位置仍然保留：
/// 1. 首次升级时从这里把数据复制到音乐文件夹；
/// 2. 音乐文件夹暂时不可达（外接盘未挂载等）时作为兜底；
/// 3. 迁移只复制不删除，所以它天然是用户的一份备份。
pub fn get_legacy_database_path(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = get_app_data_dir(app)?;
    Ok(data_dir.join("data").join("music.db"))
}

/// 数据库在音乐文件夹内的存放目录名。
///
/// 以 `.` 开头：扫描器与二级文件夹白名单都会跳过隐藏目录，
/// 所以这个目录里的 `music.db` / `-wal` / `-shm` 永远不会被当成音频扫进来。
pub const LIBRARY_DIR_NAME: &str = ".jlocal";

/// 指针文件名：记录「当前数据库寄存在哪个音乐文件夹里」。
///
/// 必需的原因：`music_folder` 这个设置本身就存在数据库里，
/// 不先知道数据库在哪就读不到它 —— 鸡生蛋问题靠这个一行的指针文件打破。
pub const LIBRARY_ROOT_POINTER: &str = "library-root";

/// 数据库在某个音乐文件夹内的完整路径。
pub fn library_db_path(root: &Path) -> PathBuf {
    root.join(LIBRARY_DIR_NAME).join("music.db")
}

/// 曲库指针所在目录。
///
/// 标准版使用自身应用数据目录；Pro 与 Aura Beta 沿用标准版应用数据目录，让各版始终指向同一主音乐文件夹，
/// 共享 `<主音乐文件夹>/.jlocal/music.db` 与 `JlocalData`。`JLOCAL_DATA_DIR` 优先，避免
/// 开发/测试写入正式数据目录。
fn library_root_pointer_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("JLOCAL_DATA_DIR") {
        return Ok(PathBuf::from(dir));
    }
    let app_dir = get_app_data_dir(app)?;
    #[cfg(any(feature = "pro-formats", feature = "aura-beta"))]
    {
        if let Some(base) = app_dir.parent() {
            return Ok(base.join(crate::branding::STANDARD_APP_IDENTIFIER));
        }
    }
    Ok(app_dir)
}

/// 读取指针文件，返回当前数据库寄存的音乐文件夹。
///
/// 读不到 / 内容为空 / 路径不存在时返回 `None`，调用方回退到旧版位置。
pub fn read_library_root(app: &AppHandle) -> Option<PathBuf> {
    let data_dir = library_root_pointer_dir(app).ok()?;
    let content = std::fs::read_to_string(data_dir.join(LIBRARY_ROOT_POINTER)).ok()?;
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(PathBuf::from(trimmed))
}

/// 写指针文件。失败只返回 Err，由调用方决定是否继续（写不进去不该阻断启动）。
pub fn write_library_root(app: &AppHandle, root: &Path) -> Result<(), String> {
    let data_dir = library_root_pointer_dir(app)?;
    if !data_dir.exists() {
        std::fs::create_dir_all(&data_dir)
            .map_err(|e| format!("无法创建数据目录 {}: {}", data_dir.display(), e))?;
    }
    std::fs::write(
        data_dir.join(LIBRARY_ROOT_POINTER),
        root.to_string_lossy().as_bytes(),
    )
    .map_err(|e| format!("无法写入库指针: {}", e))
}

/// 确保数据库所在目录存在，返回数据库完整路径。
pub fn ensure_db_dir_exists(db_path: &Path) -> Result<PathBuf, String> {
    if let Some(parent) = db_path.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("无法创建数据库目录 {}: {}", parent.display(), e))?;
        }
    }
    Ok(db_path.to_path_buf())
}

/// 默认音乐文件夹路径（`app_data/jmusic-file`）
///
/// 仅作为 [`resolve_music_folder`] 的兜底默认值；运行时唯一真源是 DB 设置 `music_folder`。
pub fn get_default_music_folder_path(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = get_app_data_dir(app)?;
    Ok(data_dir.join("jmusic-file"))
}

/// 解析音乐文件夹（唯一真源：DB 设置 `music_folder`）
///
/// - DB 中有非空路径 → **原样返回**（不判断路径是否存在，见下方说明）
/// - 否则（缺失/为空）→ 回退到默认目录 [`get_default_music_folder_path`]（自动创建）并写回 DB
///
/// # 为什么「路径不存在」不回退
///
/// 外接盘/网络盘未挂载、或目录被临时改名时，`Path::exists()` 同样返回 `false`。
/// 若此时回退到默认目录并写回 DB，会把用户配置的音乐文件夹**永久覆盖**成
/// `app_data/jmusic-file` 这个空目录 —— 曲库看起来「凭空消失」，原配置不可恢复。
/// 因此这里只把「设置为空/缺失」当作未配置；路径暂时不可达时原样返回，
/// 由调用方自行 `exists()` 判断并决定是否跳过（如启动扫描）。
///
/// 注意：校验路径的 [`crate::commands::common::get_music_folder_and_targets`]
/// 必须与本函数对「已配置」的取值保持一致（都返回 DB 原值），否则会出现
/// 「界面显示的目录」与「校验用的目录」不一致。
pub async fn resolve_music_folder(
    app: &AppHandle,
    db: &crate::database::Database,
) -> Result<PathBuf, String> {
    match db.get_setting("music_folder").await {
        Ok(Some(folder)) if !folder.trim().is_empty() => {
            let path = PathBuf::from(&folder);
            crate::library_data::set_active_primary_root(&path);
            return Ok(path);
        }
        Ok(_) => {}
        Err(e) => return Err(format!("读取 music_folder 设置失败: {}", e)),
    }

    let default_folder = get_default_music_folder_path(app)?;
    if !default_folder.exists() {
        std::fs::create_dir_all(&default_folder)
            .map_err(|e| format!("无法创建音乐文件夹: {}", e))?;
    }

    let folder_str = default_folder.to_string_lossy().to_string();
    crate::library_data::set_active_primary_root(&default_folder);
    if let Err(e) = db.set_setting("music_folder", &folder_str).await {
        tracing::warn!("Failed to persist music_folder setting: {}", e);
    }

    Ok(default_folder)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn test_folders_equivalent_identical_and_trailing_slash() {
        assert!(folders_equivalent("/Music", "/Music"));
        assert!(folders_equivalent("/Music", "/Music/"));
        // 字符串前缀相似但不是同一目录 → 不得判为等价
        assert!(!folders_equivalent("/Music", "/Music2"));
    }

    #[test]
    fn test_folders_equivalent_resolves_dotdot_and_symlink() {
        let tmp = TempDir::new().unwrap();
        let music = tmp.path().join("Music");
        std::fs::create_dir_all(&music).unwrap();
        let music_str = music.to_str().unwrap();

        // 含 `..` 的等价路径：字符串不同，canonicalize 后相同
        let dotdot = music.join("..").join("Music");
        assert!(
            folders_equivalent(music_str, dotdot.to_str().unwrap()),
            "含 `..` 的等价路径应判定为同一目录"
        );

        #[cfg(unix)]
        {
            let link = tmp.path().join("Link");
            std::os::unix::fs::symlink(&music, &link).unwrap();
            assert!(
                folders_equivalent(music_str, link.to_str().unwrap()),
                "符号链接应判定为同一目录"
            );
        }

        // 不存在的目录无法 canonicalize → 只能按字符串判定，视为不同
        assert!(!folders_equivalent(
            music_str,
            "/definitely-not-a-real-folder-xyz"
        ));
    }
}
