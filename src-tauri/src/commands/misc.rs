use super::common::ApiResponse;
use tauri::AppHandle;
use tauri::Manager;

#[tauri::command]
pub async fn select_folder(app: AppHandle) -> Result<ApiResponse<Option<String>>, String> {
    use tauri_plugin_dialog::DialogExt;

    let folder_path: Option<tauri_plugin_dialog::FilePath> =
        tokio::task::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_title("选择音乐文件夹")
                .blocking_pick_folder()
        })
        .await
        .map_err(|e| e.to_string())?;

    Ok(ApiResponse::ok(folder_path.map(dialog_file_path_to_string)))
}

/// 选择多个音乐文件夹（设置页「添加副文件夹」多选）。
///
/// 返回空数组表示用户取消或未选中；调用方直接交给 `import_dropped_paths`
/// 批量建副文件夹并只扫描新增范围。
#[tauri::command]
pub async fn select_folders(app: AppHandle) -> Result<ApiResponse<Vec<String>>, String> {
    use tauri_plugin_dialog::DialogExt;

    let folder_paths: Vec<tauri_plugin_dialog::FilePath> = tokio::task::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("选择音乐文件夹（可多选）")
            .blocking_pick_folders()
            .unwrap_or_default()
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(ApiResponse::ok(
        folder_paths
            .into_iter()
            .map(dialog_file_path_to_string)
            .collect(),
    ))
}

/// 选择外部工具的可执行文件（um / ffmpeg）。
#[tauri::command]
pub async fn select_executable(app: AppHandle) -> Result<ApiResponse<Option<String>>, String> {
    use tauri_plugin_dialog::DialogExt;

    let file_path: Option<tauri_plugin_dialog::FilePath> = tokio::task::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("选择可执行文件")
            .blocking_pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(ApiResponse::ok(file_path.map(dialog_file_path_to_string)))
}

pub(crate) fn dialog_file_path_to_string(path: tauri_plugin_dialog::FilePath) -> String {
    match path {
        tauri_plugin_dialog::FilePath::Path(path_buf) => path_buf.to_string_lossy().to_string(),
        tauri_plugin_dialog::FilePath::Url(url) => url
            .to_file_path()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| url.to_string()),
    }
}

#[tauri::command]
pub async fn get_lyrics(
    app: AppHandle,
    path: String,
) -> Result<ApiResponse<Option<crate::lyrics::LyricSource>>, String> {
    if !crate::path_validator::validate_audio_extension(&path) {
        return Ok(ApiResponse::err("Invalid audio file format"));
    }

    // 走统一入口：get_lyrics 此前自己直接读 DB 且只判 `Ok(None)`，
    // 漏掉了「空串/纯空白」的处理（D2 修复要求所有读取点对「已配置」取值一致）。
    // 用空串配置时它会返回 "Access denied" 而非 "Music folder not configured"，
    // 误导用户以为是路径越权。现在与播放/封面等命令取同一语义。
    let (music_folder, secondary_targets) = crate::commands::common::get_music_folder_and_targets(
        &app.state::<crate::database::Database>(),
    )
    .await?;

    // 用校验后的 canonical 路径打开音频：与播放命令保持一致，
    // 消除「校验 → 打开」之间符号链接被替换的 TOCTOU 窗口
    // （原实现用 is_path_in_music_folder 校验后仍以原始 path 打开，两者可能指向不同实体）。
    let path_for_check = path.clone();
    let folder_for_check = music_folder.clone();
    let targets_for_check = secondary_targets.clone();
    let resolved = tokio::task::spawn_blocking(move || {
        crate::path_validator::resolve_path_in_music_folder(
            &path_for_check,
            &folder_for_check,
            &targets_for_check,
        )
    })
    .await
    .map_err(|e| e.to_string())?;

    // 与原有错误语义保持一致：文件不存在与越权都返回 Access denied
    let Some(audio_path) = resolved else {
        return Ok(ApiResponse::err("Access denied: path outside music folder"));
    };

    // 传入 music_folder + secondary_targets：派生的 .lrc 路径需独立做边界校验，
    // 防止同目录下指向音乐文件夹外的 .lrc 符号链接被读取
    let lyrics = tokio::task::spawn_blocking(move || {
        crate::lyrics::get_lyrics(&audio_path, &music_folder, &secondary_targets)
    })
    .await
    .map_err(|e| e.to_string())?;

    match lyrics {
        Some(lyrics) => Ok(ApiResponse::ok(Some(lyrics))),
        None => Ok(ApiResponse::ok(None)),
    }
}

#[tauri::command]
pub async fn get_primary_music_folder(app: AppHandle) -> Result<ApiResponse<String>, String> {
    let db = app.state::<crate::database::Database>();

    let music_folder = crate::paths::resolve_music_folder(&app, &db).await?;

    Ok(ApiResponse::ok(music_folder.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn add_secondary_folder(
    app: AppHandle,
    target_path: String,
) -> Result<ApiResponse<String>, String> {
    let db = app.state::<crate::database::Database>();
    let primary_folder = crate::paths::resolve_music_folder(&app, &db).await?;

    let target_path_buf = std::path::PathBuf::from(&target_path);

    let primary = primary_folder.clone();
    // 在 spawn_blocking 中执行文件存在性检查、canonicalize 和符号链接创建
    let link_path = tokio::task::spawn_blocking(move || {
        create_secondary_folder_link(&primary, &target_path_buf)
    })
    .await
    .map_err(|e| e.to_string())??;

    // 新增了二级文件夹符号链接 → 让路径校验的白名单缓存失效，
    // 否则在缓存过期前，该链接下的歌曲会被判为越权（Access denied）
    crate::path_validator::invalidate_secondary_targets_cache();

    Ok(ApiResponse::ok(link_path))
}

/// 在主目录下创建指向 `target` 的副文件夹链接（Unix 符号链接 / Windows junction）。
///
/// 返回实际创建的链接路径。调用方负责在成功后调用
/// [`crate::path_validator::invalidate_secondary_targets_cache`]。
pub(crate) fn create_secondary_folder_link(
    primary_folder: &std::path::Path,
    target: &std::path::Path,
) -> Result<String, String> {
    if !target.exists() {
        return Err("目标路径不存在".to_string());
    }
    if !target.is_dir() {
        return Err("目标路径不是文件夹".to_string());
    }

    let absolute_target = target
        .canonicalize()
        .map_err(|e| format!("无法解析目标路径: {}", e))?;
    if crate::path_validator::is_sensitive_path(&absolute_target) {
        return Err("禁止链接到系统敏感目录".to_string());
    }
    let target_name = absolute_target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "无法获取目标文件夹名称".to_string())?;

    // 如果主目录下已有指向同一目标的链接，直接复用（重定位 / 重复添加副文件夹时避免产生 _1 副本）
    for (_, target_str) in collect_secondary_folders(primary_folder) {
        if let Ok(existing) = std::path::Path::new(&target_str).canonicalize() {
            if existing == absolute_target {
                // 找出现有链接的路径
                for (rel, t) in collect_secondary_folders(primary_folder) {
                    if t == target_str {
                        return Ok(primary_folder.join(rel).to_string_lossy().to_string());
                    }
                }
            }
        }
    }

    let mut link_name = target_name.to_string();
    let mut counter = 1;
    loop {
        let link_path = primary_folder.join(&link_name);
        if std::fs::symlink_metadata(&link_path).is_err() {
            break;
        }
        link_name = format!("{}_{}", target_name, counter);
        counter += 1;
    }
    let link_path = primary_folder.join(&link_name);

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&absolute_target, &link_path)
            .map_err(|e| format!("创建符号链接失败: {e}"))?;
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let output = std::process::Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &link_path.to_string_lossy(),
                &absolute_target.to_string_lossy(),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("创建 junction 失败: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("创建 junction 失败: {}", stderr.trim()));
        }
        // 双重确认链接已实际创建
        if std::fs::symlink_metadata(&link_path).is_err() {
            return Err("创建 junction 失败：链接未生成".to_string());
        }
    }

    Ok(link_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn remove_secondary_folder(
    app: AppHandle,
    link_name: String,
) -> Result<ApiResponse<()>, String> {
    let db = app.state::<crate::database::Database>();
    let primary_folder = crate::paths::resolve_music_folder(&app, &db).await?;

    // 同步 fs 操作（symlink_metadata + 删除）放到 blocking 线程池
    match tokio::task::spawn_blocking(move || remove_secondary_link(&primary_folder, &link_name))
        .await
    {
        Ok(Ok(())) => {
            // 删除了二级文件夹符号链接 → 让路径校验的白名单缓存失效
            crate::path_validator::invalidate_secondary_targets_cache();
            Ok(ApiResponse::ok(()))
        }
        Ok(Err(e)) => Ok(ApiResponse::err(e)),
        Err(e) => Err(e.to_string()),
    }
}

/// 校验并删除 `primary_folder` 下的二级文件夹符号链接。
///
/// `link_name` 可以是单个组件（"link"），也可以是相对主目录的多组件路径
/// （"Artist/link"）—— 后者用于删除**深层**符号链接，其标识来自
/// [`get_secondary_folders`] 返回的第一列。
///
/// 与命令层分离以便直接单测（命令层需要 AppHandle + DB，单测里构造不出来）。
fn remove_secondary_link(primary_folder: &std::path::Path, link_name: &str) -> Result<(), String> {
    // 路径安全：整体不含 `\` 且不含 `..`（前缀匹配保证 "..." / "a..b" 不误伤），
    // 每个组件再逐一校验非空、非 `.`、非 `..`。
    if link_name.contains('\\') || link_name.starts_with("..") {
        return Err("无效的链接名称".to_string());
    }

    let components: Vec<&str> = link_name.split('/').collect();
    let Some((last, intermediates)) = components.split_last() else {
        return Err("无效的链接名称".to_string());
    };
    if intermediates.is_empty() && !crate::path_validator::is_safe_link_name(last) {
        return Err("无效的链接名称".to_string());
    }

    // 逐级解析，**每一级（除最后一级）都必须是真实目录**：
    //
    // `symlink_metadata` 只对**最后一段**不跟随，中间段仍会被内核跟随解析。
    // 若中间某段是符号链接（指向 primary 之外），继续拼接就会让 link_path
    // 落到 primary 边界外，随后的删除可能删掉别处的文件。
    // 攻击面：前端被注入或直接 invoke 该命令，传入 "evil-link/target-link"。
    let mut link_path = primary_folder.to_path_buf();
    for component in intermediates {
        if !crate::path_validator::is_safe_link_name(component) {
            return Err("无效的链接名称".to_string());
        }
        link_path.push(component);
        let Ok(meta) = std::fs::symlink_metadata(&link_path) else {
            return Err("指定的路径不存在".to_string());
        };
        // 对 symlink_metadata 而言，is_dir() 只对真实目录成立（符号链接的
        // file_type 是 symlink，不是 dir），因此这一条同时排除了中间是链接的情况
        if !meta.file_type().is_dir() {
            return Err("路径中存在非目录组件".to_string());
        }
    }

    if !crate::path_validator::is_safe_link_name(last) {
        return Err("无效的链接名称".to_string());
    }
    link_path.push(last);

    // 路径安全性：每一级组件都已校验，且中间必须是真实目录，因此 link_path
    // 必然落在 primary_folder 内，不需要再做前缀校验。
    //
    // ⚠️ 这里**绝不能**用 `link_path.canonicalize()` + `starts_with(primary)` 校验：
    // 副文件夹本身就是指向**外部**目录的符号链接，canonicalize 会解析到那个外部真实
    // 目标，而外部目标必然不在 primary_folder 内 → 删除操作 100% 返回
    // "指定的路径不在音乐文件夹内"。而且目标盘未挂载时 canonicalize 会直接失败，
    // 悬空链接永远删不掉。
    //
    // 存在性检查必须用 symlink_metadata（不跟随链接），否则悬空链接会被判为不存在。
    let metadata =
        std::fs::symlink_metadata(&link_path).map_err(|_| "指定的路径不存在".to_string())?;
    let file_type = metadata.file_type();

    #[cfg(unix)]
    {
        if !file_type.is_symlink() {
            return Err("指定的路径不是符号链接".to_string());
        }
        std::fs::remove_file(&link_path).map_err(|e| format!("删除符号链接失败: {}", e))?;
    }

    #[cfg(windows)]
    {
        use std::os::windows::fs::FileTypeExt;
        // Windows 上 Rust 的 `is_symlink()` 对 junction 和符号链接都返回 true，
        // 但 `is_dir()` 对二者都返回 false；删除时必须按目录链接 / 文件链接区分：
        // - junction 与目录符号链接必须用 remove_dir（RemoveDirectoryW）；
        // - 对它们调用 remove_file 会直接报「拒绝访问」；
        // - 普通目录不是链接（is_symlink_dir() == false），必须拒绝，避免误删真实目录。
        if file_type.is_symlink_dir() {
            std::fs::remove_dir(&link_path).map_err(|e| format!("删除目录链接失败: {}", e))?;
        } else if file_type.is_symlink_file() {
            std::fs::remove_file(&link_path).map_err(|e| format!("删除符号链接失败: {}", e))?;
        } else {
            return Err("指定的路径不是符号链接或 junction".to_string());
        }
    }

    Ok(())
}

/// 递归收集主目录下真正的符号链接 / Windows junction（相对主目录的组件路径, 目标）。
///
/// 注意：Windows 上 junction 的 `FileType::is_symlink()` 为 true、`is_dir()` 为 false，
/// 因此统一用 `is_symlink()` 判断即可；**不能**把 `is_dir()` 当作链接条件，否则所有普通
/// 目录（如 `.jlocal`、`转换ncm`）都会被误判成副文件夹并以 `unknown` 显示。
pub(crate) fn collect_secondary_folders(primary_folder: &std::path::Path) -> Vec<(String, String)> {
    let mut folders = Vec::new();
    if !primary_folder.exists() {
        return folders;
    }

    // (目录, 相对主目录的组件路径, 深度)。深度上限必须与白名单
    // (path_validator::MAX_SECONDARY_SCAN_DEPTH) 一致 —— 界面列得出、
    // 白名单却没登记的链接，其下歌曲会校验失败（幽灵歌）。
    let mut stack = vec![(primary_folder.to_path_buf(), String::new(), 0usize)];

    // 递归收集任意深度的符号链接，与路径校验白名单（get_secondary_targets）
    // 的范围保持一致：白名单认得到的链接，界面就必须列得出来、删得掉，
    // 否则会出现「深层链接下的歌曲能播放，但没有界面入口移除这个链接」。
    // `relative` 是相对主目录的组件路径（如 "Artist/link"），作为删除时的标识 ——
    // 只有它才能让 `remove_secondary_link` 精确定位到某个深层链接。
    while let Some((dir, rel, depth)) = stack.pop() {
        if depth >= crate::path_validator::MAX_SECONDARY_SCAN_DEPTH {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(metadata) = std::fs::symlink_metadata(&path) else {
                continue;
            };
            let file_type = metadata.file_type();

            if file_type.is_symlink() {
                let name = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("unknown")
                    .to_string();
                let relative = if rel.is_empty() {
                    name.clone()
                } else {
                    format!("{}/{}", rel, name)
                };
                let target = std::fs::read_link(&path)
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|_| "unknown".to_string());

                folders.push((relative, target));
                continue;
            }

            if !file_type.is_dir() {
                continue;
            }
            // 与扫描/白名单收集保持一致的过滤：隐藏目录与 NAS 元数据目录不跟进
            let name = entry.file_name();
            let name_lossy = name.to_string_lossy();
            if name_lossy.starts_with('.') || name_lossy == "@eaDir" {
                continue;
            }

            let relative = if rel.is_empty() {
                name_lossy.to_string()
            } else {
                format!("{}/{}", rel, name_lossy)
            };
            stack.push((path, relative, depth + 1));
        }
    }

    folders
}

#[tauri::command]
pub async fn get_secondary_folders(
    app: AppHandle,
) -> Result<ApiResponse<Vec<(String, String)>>, String> {
    let db = app.state::<crate::database::Database>();
    let primary_folder = crate::paths::resolve_music_folder(&app, &db).await?;

    let folders = tokio::task::spawn_blocking(move || collect_secondary_folders(&primary_folder))
        .await
        .map_err(|e| e.to_string())?;

    Ok(ApiResponse::ok(folders))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remove_secondary_link_rejects_unsafe_names() {
        let tmp = tempfile::TempDir::new().unwrap();
        // 单组件非法名
        for name in ["", ".", "..", "a\\b", "..%2f", "../outside"] {
            assert!(
                remove_secondary_link(tmp.path(), name).is_err(),
                "非法链接名 {:?} 应被拒绝",
                name
            );
        }
        // 多组件路径穿越：中间的 `..` 组件必须被逐级校验拦下
        for name in ["a/../b", "../../etc", "x/../../y", "a//b"] {
            assert!(
                remove_secondary_link(tmp.path(), name).is_err(),
                "路径穿越 {:?} 应被拒绝",
                name
            );
        }
    }

    #[test]
    fn remove_secondary_link_reports_missing() {
        let tmp = tempfile::TempDir::new().unwrap();
        assert_eq!(
            remove_secondary_link(tmp.path(), "no-such-link").unwrap_err(),
            "指定的路径不存在"
        );
    }

    #[cfg(unix)]
    #[test]
    fn remove_secondary_link_removes_nested_link() {
        // 回归：深层符号链接（如 Artist/link）此前无法在界面列出并删除，
        // 因为 remove_secondary_link 只接受单组件名。
        let tmp = tempfile::TempDir::new().unwrap();
        let primary = tmp.path().join("primary");
        let album = primary.join("Artist").join("Album");
        std::fs::create_dir_all(&album).unwrap();
        let external = tmp.path().join("external");
        std::fs::create_dir_all(&external).unwrap();

        let link = album.join("deep-link");
        std::os::unix::fs::symlink(&external, &link).unwrap();

        remove_secondary_link(&primary, "Artist/Album/deep-link").expect("深层链接应能删除");
        assert!(std::fs::symlink_metadata(&link).is_err(), "链接应已删除");
        assert!(external.exists(), "删除的是链接，链接目标不得被删");

        // 中间目录必须是普通目录（不是链接），否则拒绝：
        // 每一级组件都过校验，但中间是链接会导致 link_path 解析到 primary 之外
        let primary2 = tmp.path().join("primary2");
        std::fs::create_dir_all(&primary2).unwrap();
        let outside2 = tmp.path().join("outside2");
        std::fs::create_dir_all(&outside2).unwrap();
        std::os::unix::fs::symlink(&outside2, primary2.join("sneaky")).unwrap();

        assert!(
            remove_secondary_link(&primary2, "sneaky/target-link").is_err(),
            "中间组件是符号链接时应拒绝（否则会越过 primary 边界）"
        );
        assert!(outside2.exists(), "外部目标不得被删除");
    }

    #[cfg(unix)]
    #[test]
    fn remove_secondary_link_removes_link_pointing_outside_primary() {
        // 回归：旧实现用 canonicalize + starts_with(primary) 校验，而副文件夹本身
        // 就指向外部目录 → 该判断必然失败，删除功能 100% 不可用。
        let tmp = tempfile::TempDir::new().unwrap();
        let primary = tmp.path().join("primary");
        let external = tmp.path().join("external");
        std::fs::create_dir_all(&primary).unwrap();
        std::fs::create_dir_all(&external).unwrap();
        std::fs::write(external.join("song.mp3"), b"x").unwrap();

        let link = primary.join("my-link");
        std::os::unix::fs::symlink(&external, &link).unwrap();

        // 旧校验就是在这里失败的：链接解析后的目标不在 primary 内
        assert!(!link
            .canonicalize()
            .unwrap()
            .starts_with(primary.canonicalize().unwrap()));

        remove_secondary_link(&primary, "my-link").expect("指向外部的副文件夹链接应能删除");
        assert!(std::fs::symlink_metadata(&link).is_err(), "链接应已被删除");
        assert!(
            external.join("song.mp3").exists(),
            "只能删链接本身，链接目标的内容不得被删除"
        );
    }

    #[cfg(unix)]
    #[test]
    fn remove_secondary_link_removes_dangling_link() {
        // 目标盘未挂载 / 目标已被删 → 链接悬空。旧实现 canonicalize 失败即报
        // "指定的路径不存在"，悬空链接永远删不掉。
        let tmp = tempfile::TempDir::new().unwrap();
        let primary = tmp.path().join("primary");
        std::fs::create_dir_all(&primary).unwrap();

        let link = primary.join("dangling");
        std::os::unix::fs::symlink(tmp.path().join("not-mounted"), &link).unwrap();

        remove_secondary_link(&primary, "dangling").expect("悬空链接应能删除");
        assert!(std::fs::symlink_metadata(&link).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn remove_secondary_link_rejects_regular_file() {
        let tmp = tempfile::TempDir::new().unwrap();
        std::fs::write(tmp.path().join("plain.txt"), b"x").unwrap();

        assert!(remove_secondary_link(tmp.path(), "plain.txt").is_err());
        assert!(tmp.path().join("plain.txt").exists(), "普通文件不得被删除");
    }

    /// 测试辅助：创建指向目录的链接（Unix 用 symlink，Windows 用 junction，与应用创建副文件夹一致）
    #[cfg(unix)]
    fn create_dir_link(target: &std::path::Path, link: &std::path::Path) {
        std::os::unix::fs::symlink(target, link).unwrap();
    }

    #[cfg(windows)]
    fn create_dir_link(target: &std::path::Path, link: &std::path::Path) {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .unwrap();
        assert!(status.success(), "mklink /J 创建 junction 失败");
    }

    #[test]
    fn remove_secondary_link_rejects_regular_directory() {
        // 回归（Windows）：旧实现把 `is_dir()` 当链接条件，点击移除普通目录会真的
        // 调用 remove_dir 删掉空目录（非空则报错删不掉）。普通目录任何情况下都必须拒绝。
        let tmp = tempfile::TempDir::new().unwrap();
        let primary = tmp.path().join("primary");
        let empty_dir = primary.join("empty-real-dir");
        let non_empty_dir = primary.join("real-dir");
        std::fs::create_dir_all(&empty_dir).unwrap();
        std::fs::create_dir_all(&non_empty_dir).unwrap();
        std::fs::write(non_empty_dir.join("keep.txt"), b"x").unwrap();

        for name in ["empty-real-dir", "real-dir"] {
            assert!(
                remove_secondary_link(&primary, name).is_err(),
                "普通目录 {} 必须拒绝删除",
                name
            );
        }
        assert!(empty_dir.exists(), "空的普通目录不得被删除");
        assert!(
            non_empty_dir.join("keep.txt").exists(),
            "普通目录内容不得被删除"
        );
    }

    #[test]
    fn secondary_folders_lists_only_links_and_removes_them() {
        // 回归（Windows）：旧实现把 `is_dir()` 当链接条件，导致 `.jlocal`、`转换ncm`
        // 等普通目录被误判为副文件夹，read_link 失败后显示成无法删除的 `unknown`。
        // 同时覆盖 Windows junction 的两个关键行为：
        // 1) 列举时能识别为链接并读出真实目标；
        // 2) 删除时必须走目录链接分支（remove_dir），且不得删除目标目录内容。
        let tmp = tempfile::TempDir::new().unwrap();
        let primary = tmp.path().join("primary");
        let nested = primary.join("普通目录").join("子目录");
        let external = tmp.path().join("external");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::create_dir_all(primary.join(".jlocal")).unwrap();
        std::fs::create_dir_all(primary.join("转换ncm")).unwrap();
        std::fs::create_dir_all(&external).unwrap();
        std::fs::write(external.join("song.mp3"), b"x").unwrap();
        std::fs::write(primary.join("song.mp3"), b"x").unwrap();

        create_dir_link(&external, &primary.join("sub-link"));
        create_dir_link(&external, &primary.join("普通目录").join("nested-link"));

        let folders = collect_secondary_folders(&primary);
        let mut names: Vec<String> = folders.iter().map(|(name, _)| name.clone()).collect();
        names.sort();
        assert_eq!(
            names,
            vec!["sub-link".to_string(), "普通目录/nested-link".to_string()],
            "只应列出真正的链接，普通目录 / 隐藏目录不得出现"
        );
        let external_canon = external.canonicalize().unwrap();
        for (name, target) in &folders {
            assert_ne!(target, "unknown", "链接 {} 必须能读出真实目标", name);
            assert_eq!(
                std::path::PathBuf::from(target).canonicalize().unwrap(),
                external_canon,
                "链接 {} 的目标不正确",
                name
            );
        }

        remove_secondary_link(&primary, "普通目录/nested-link").expect("深层链接应能删除");
        assert!(
            std::fs::symlink_metadata(primary.join("普通目录").join("nested-link")).is_err(),
            "深层链接应已删除"
        );
        assert!(
            primary.join("普通目录").join("子目录").exists(),
            "链接所在的真实目录不得受影响"
        );
        assert!(
            external.join("song.mp3").exists(),
            "删除链接不得删除目标目录内的文件"
        );

        remove_secondary_link(&primary, "sub-link").expect("顶层链接应能删除");
        assert!(
            std::fs::symlink_metadata(primary.join("sub-link")).is_err(),
            "顶层链接应已删除"
        );
        assert!(
            external.join("song.mp3").exists(),
            "删除顶层链接不得删除目标目录内的文件"
        );
        assert!(
            collect_secondary_folders(&primary).is_empty(),
            "链接全部删除后列表应为空"
        );
        for dir in [".jlocal", "转换ncm", "普通目录"] {
            assert!(primary.join(dir).is_dir(), "普通目录 {} 不得被删除", dir);
        }
    }
}
