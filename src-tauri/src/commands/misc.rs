use super::common::ApiResponse;
use std::collections::HashMap;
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

/// 选择多个音乐文件夹（设置页「添加副文件夹」多选，Aura 不提供副文件夹管理）。
///
/// 返回空数组表示用户取消或未选中；调用方直接交给 `import_dropped_paths`
/// 批量建副文件夹并只扫描新增范围。
#[cfg(not(feature = "aura-beta"))]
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
#[cfg(not(feature = "aura-beta"))]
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

/// 将当前歌曲的歌词时间轴偏移写入主音乐文件夹资料目录的 `.offset.json` 侧车。
///
/// 正值 = 歌词延后显示（与界面 ↑/↓ 一致），按整数毫秒保存、范围 ±5s；0 表示删除侧车。
#[tauri::command]
pub async fn set_lyric_offset(
    db: tauri::State<'_, crate::database::Database>,
    path: String,
    offset_ms: i64,
) -> Result<ApiResponse<()>, String> {
    let music_folder =
        match crate::commands::common::validate_path_in_music_folder(&db, &path).await {
            Ok(folder) => folder,
            Err(e) => return Ok(ApiResponse::err(e)),
        };
    let primary = std::path::PathBuf::from(music_folder);
    match tokio::task::spawn_blocking(move || {
        crate::library_data::write_lyric_offset(&primary, &path, offset_ms)
    })
    .await
    {
        Ok(Ok(())) => Ok(ApiResponse::ok(())),
        Ok(Err(e)) => Ok(ApiResponse::err(e)),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

/// 同步当前曲库的歌词时间轴偏移（资料目录侧车为权威源）。
///
/// `allow_import = true` 时，仅在侧车缺失的情况下把旧版本地缓存里的偏移迁移写入侧车；
/// 之后侧车被外部工具删除时不会被旧本地缓存复活。
#[tauri::command]
pub async fn sync_lyric_offsets(
    db: tauri::State<'_, crate::database::Database>,
    local_offsets: HashMap<String, i64>,
    allow_import: bool,
) -> Result<ApiResponse<HashMap<String, i64>>, String> {
    let (music_folder, _secondary_targets) =
        crate::commands::common::get_music_folder_and_targets(&db).await?;
    let song_paths = db.get_all_song_paths().await.map_err(|e| e.to_string())?;
    let primary = std::path::PathBuf::from(music_folder);
    match tokio::task::spawn_blocking(move || {
        crate::library_data::sync_lyric_offsets_for_paths(
            &primary,
            &song_paths,
            &local_offsets,
            allow_import,
        )
    })
    .await
    {
        Ok(map) => Ok(ApiResponse::ok(map)),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[tauri::command]
pub async fn get_primary_music_folder(app: AppHandle) -> Result<ApiResponse<String>, String> {
    let db = app.state::<crate::database::Database>();

    let music_folder = crate::paths::resolve_music_folder(&app, &db).await?;

    Ok(ApiResponse::ok(music_folder.to_string_lossy().to_string()))
}

#[cfg(not(feature = "aura-beta"))]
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
/// 语义统一在 [`crate::secondary_folders`]：
/// - 目标等于/位于主目录内或为主目录上级 → 拒绝；
/// - 已有链接指向同一目标 → 复用，返回已有链接路径；
/// - 目标位于已有链接目标内部 → 不新建，返回已有父链接下的相对路径（`link/rel`）；
/// - 目标包含已有链接目标 → 拒绝（保留用户已有入口，避免父子重叠与路径迁移风险）；
/// - 无关系 → 在主目录根创建；同级名称被占用（普通文件/目录/链接，含悬空链接）
///   时依次尝试 `name_1`、`name_2`…。
///
/// 返回该目标在主目录内可用的词法路径（新建/复用时为链接路径，被父链接覆盖时为
/// 父链接内的子路径）。调用方负责在成功后调用
/// [`crate::path_validator::invalidate_secondary_targets_cache`]。
pub(crate) fn create_secondary_folder_link(
    primary_folder: &std::path::Path,
    target: &std::path::Path,
) -> Result<String, String> {
    use crate::secondary_folders::{
        classify_target_coverage, collect_managed_links, validate_target_outside_primary,
        TargetCoverage,
    };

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
    let canonical_primary = primary_folder
        .canonicalize()
        .map_err(|e| format!("无法解析主目录: {}", e))?;
    validate_target_outside_primary(&canonical_primary, &absolute_target)?;

    let links = collect_managed_links(primary_folder);
    match classify_target_coverage(&absolute_target, &links) {
        TargetCoverage::Exact { link_path } => {
            return Ok(link_path.to_string_lossy().to_string());
        }
        TargetCoverage::Inside {
            link_path,
            relative,
        } => {
            return Ok(link_path.join(relative).to_string_lossy().to_string());
        }
        TargetCoverage::ContainsExisting { links } => {
            return Err(format!(
                "目标文件夹包含已有副文件夹链接（{}），请先移除后再添加",
                links.join("、")
            ));
        }
        TargetCoverage::None => {}
    }

    let target_name = absolute_target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "无法获取目标文件夹名称".to_string())?;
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

#[cfg(not(feature = "aura-beta"))]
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
        // 隐藏目录 / @eaDir 下的链接不属于受管理链接（列表不展示），也不允许移除
        if !crate::secondary_folders::is_managed_entry_name(component) {
            return Err("指定的路径不是受管理的副文件夹链接".to_string());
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
    if !crate::secondary_folders::is_managed_entry_name(last) {
        return Err("指定的路径不是受管理的副文件夹链接".to_string());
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

/// 收集主目录真实目录树内的受管理副文件夹（相对主目录的组件路径, 目标），按相对路径排序。
///
/// 统一模型见 [`crate::secondary_folders::collect_managed_links`]：
/// - 只列主目录真实目录树内的符号链接 / Windows junction，不跟进链接目标；
///   链接目标内部的嵌套链接不属于受管理链接（不可经界面单独移除）；
/// - 隐藏条目（`.` 开头）与 `@eaDir` 与扫描器一致忽略；
/// - 悬空链接仍列出（`canonical_target = None`），可正常移除；
/// - 深度上限与扫描器 / 白名单共用 [`crate::path_validator::MAX_SECONDARY_SCAN_DEPTH`]。
///
/// 注意：Windows 上 junction 的 `FileType::is_symlink()` 为 true、`is_dir()` 为 false，
/// 统一模型用 `is_symlink()` 判断，普通目录不会被误判为副文件夹。
pub(crate) fn collect_secondary_folders(primary_folder: &std::path::Path) -> Vec<(String, String)> {
    crate::secondary_folders::collect_managed_links(primary_folder)
        .into_iter()
        .map(|link| (link.rel, link.target))
        .collect()
}

#[cfg(not(feature = "aura-beta"))]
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

    fn safe_tempdir() -> tempfile::TempDir {
        let base = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-tmp");
        std::fs::create_dir_all(&base).unwrap();
        tempfile::Builder::new()
            .prefix("misc-secondary-")
            .tempdir_in(base)
            .unwrap()
    }

    #[test]
    fn create_link_reuses_duplicate_and_returns_relative_path_for_covered_nested_target() {
        let tmp = safe_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        let ext_parent = root.join("ext-parent");
        let ext_child = ext_parent.join("Child");
        let ext_other = root.join("other");
        std::fs::create_dir_all(&primary).unwrap();
        std::fs::create_dir_all(&ext_child).unwrap();
        std::fs::create_dir_all(&ext_other).unwrap();

        // 首次新建挂在主目录根，名称取目标 basename
        let parent_link = create_secondary_folder_link(&primary, &ext_parent).unwrap();
        assert_eq!(
            std::path::PathBuf::from(&parent_link),
            primary.join("ext-parent")
        );
        // 同一目标重复添加 → 复用已有链接，不产生 _1
        assert_eq!(
            create_secondary_folder_link(&primary, &ext_parent).unwrap(),
            parent_link
        );
        // 父目录目标内的子目录 → 不新建链接，返回父链接下的子路径
        let child_link = create_secondary_folder_link(&primary, &ext_child).unwrap();
        assert_eq!(
            std::path::PathBuf::from(&child_link),
            primary.join("ext-parent").join("Child")
        );
        assert_eq!(collect_secondary_folders(&primary).len(), 1);

        // 另一外部目标新建；列表按相对路径稳定排序
        let other_link = create_secondary_folder_link(&primary, &ext_other).unwrap();
        assert_eq!(std::path::PathBuf::from(other_link), primary.join("other"));
        let rels: Vec<String> = collect_secondary_folders(&primary)
            .into_iter()
            .map(|(rel, _)| rel)
            .collect();
        assert_eq!(rels, vec!["ext-parent", "other"]);

        // 移除父链接：只删链接本身；被覆盖的子目录重新成为独立目标
        remove_secondary_link(&primary, "ext-parent").unwrap();
        assert!(ext_child.is_dir(), "移除链接不得删除目标内容");
        let child_link_after = create_secondary_folder_link(&primary, &ext_child).unwrap();
        assert_eq!(
            std::path::PathBuf::from(child_link_after),
            primary.join("Child")
        );
        let rels: Vec<String> = collect_secondary_folders(&primary)
            .into_iter()
            .map(|(rel, _)| rel)
            .collect();
        assert_eq!(rels, vec!["Child", "other"]);
    }

    #[test]
    fn create_link_rejects_parent_of_existing_link_until_child_removed() {
        let tmp = safe_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        let ext_parent = root.join("ext-parent");
        let ext_child = ext_parent.join("Child");
        std::fs::create_dir_all(&primary).unwrap();
        std::fs::create_dir_all(&ext_child).unwrap();

        let child_link = create_secondary_folder_link(&primary, &ext_child).unwrap();
        assert_eq!(std::path::PathBuf::from(child_link), primary.join("Child"));

        let err = create_secondary_folder_link(&primary, &ext_parent).unwrap_err();
        assert!(
            err.contains("包含已有副文件夹链接") && err.contains("Child") && err.contains("先移除"),
            "父目录重叠错误应明确指出已有链接: {err}"
        );
        assert!(
            std::fs::symlink_metadata(primary.join("ext-parent")).is_err(),
            "拒绝时不得留下半成品链接"
        );
        assert_eq!(collect_secondary_folders(&primary).len(), 1);

        // 移除子链接后可正常添加父目录
        remove_secondary_link(&primary, "Child").unwrap();
        let parent_link = create_secondary_folder_link(&primary, &ext_parent).unwrap();
        assert_eq!(
            std::path::PathBuf::from(parent_link),
            primary.join("ext-parent")
        );
    }

    #[test]
    fn create_link_rejects_target_inside_primary_or_ancestor_of_primary() {
        let tmp = safe_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        let inside = primary.join("sub");
        std::fs::create_dir_all(&inside).unwrap();

        for (target, expected) in [
            (inside.as_path(), "主目录内"),
            (primary.as_path(), "主目录内"),
            (root.as_path(), "上级文件夹"),
        ] {
            let err = create_secondary_folder_link(&primary, target).unwrap_err();
            assert!(
                err.contains(expected),
                "目标 {} 应报含「{}」的错误，实际: {err}",
                target.display(),
                expected
            );
        }
        assert!(collect_secondary_folders(&primary).is_empty());
        assert!(
            std::fs::symlink_metadata(primary.join("sub_1")).is_err(),
            "被拒绝的目标不得生成链接"
        );
    }

    #[test]
    fn create_link_suffixes_same_basename_and_reuses_freed_names() {
        let tmp = safe_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        std::fs::create_dir_all(&primary).unwrap();
        let disk_a = root.join("a").join("Music");
        let disk_b = root.join("b").join("Music");
        let disk_c = root.join("c").join("Music");
        for dir in [&disk_a, &disk_b, &disk_c] {
            std::fs::create_dir_all(dir).unwrap();
        }

        let link_a = create_secondary_folder_link(&primary, &disk_a).unwrap();
        assert_eq!(std::path::PathBuf::from(&link_a), primary.join("Music"));
        let link_b = create_secondary_folder_link(&primary, &disk_b).unwrap();
        assert_eq!(
            std::path::PathBuf::from(&link_b),
            primary.join("Music_1"),
            "不同目标同名时应追加 _1"
        );
        // 重复添加已有目标仍复用各自链接（不因产生 _1 而重复建副本）
        assert_eq!(
            create_secondary_folder_link(&primary, &disk_a).unwrap(),
            link_a
        );
        assert_eq!(
            create_secondary_folder_link(&primary, &disk_b).unwrap(),
            link_b
        );

        // 移除顶层 Music 后，新目标可复用释放出来的根名称
        remove_secondary_link(&primary, "Music").unwrap();
        let link_c = create_secondary_folder_link(&primary, &disk_c).unwrap();
        assert_eq!(std::path::PathBuf::from(&link_c), primary.join("Music"));
        assert_eq!(
            std::path::PathBuf::from(&link_b),
            primary.join("Music_1"),
            "已有 _1 链接不受影响"
        );

        // 同级普通文件占位也要避开
        let notes_target = root.join("d").join("Notes");
        std::fs::create_dir_all(&notes_target).unwrap();
        std::fs::write(primary.join("Notes"), b"keep").unwrap();
        let link_notes = create_secondary_folder_link(&primary, &notes_target).unwrap();
        assert_eq!(
            std::path::PathBuf::from(link_notes),
            primary.join("Notes_1")
        );
        assert_eq!(std::fs::read(primary.join("Notes")).unwrap(), b"keep");
    }

    #[cfg(unix)]
    #[test]
    fn hidden_and_metadata_links_are_not_managed_or_removable() {
        let tmp = safe_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        let external = root.join("external");
        std::fs::create_dir_all(primary.join(".hidden")).unwrap();
        std::fs::create_dir_all(primary.join("@eaDir")).unwrap();
        std::fs::create_dir_all(&external).unwrap();

        let hidden_links = [
            primary.join(".secret"),
            primary.join(".hidden").join("inner"),
            primary.join("@eaDir").join("nas-link"),
        ];
        for link in &hidden_links {
            std::os::unix::fs::symlink(&external, link).unwrap();
        }

        assert!(
            collect_secondary_folders(&primary).is_empty(),
            "隐藏条目 / @eaDir 内的链接不属于受管理链接"
        );
        for rel in [".secret", ".hidden/inner", "@eaDir/nas-link"] {
            assert!(
                remove_secondary_link(&primary, rel).is_err(),
                "{rel} 不在受管理列表中，移除入口也必须拒绝"
            );
        }
        for link in &hidden_links {
            assert!(
                std::fs::symlink_metadata(link).is_ok(),
                "被拒绝的隐藏链接不得被删除"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn nested_link_inside_secondary_target_is_whitelisted_but_not_managed() {
        let tmp = safe_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        let ext_a = root.join("ext-a");
        let ext_b = root.join("ext-b");
        std::fs::create_dir_all(&primary).unwrap();
        std::fs::create_dir_all(&ext_a).unwrap();
        std::fs::create_dir_all(&ext_b).unwrap();
        std::os::unix::fs::symlink(&ext_b, ext_a.join("nested")).unwrap();

        let link_a = create_secondary_folder_link(&primary, &ext_a).unwrap();
        assert_eq!(std::path::PathBuf::from(link_a), primary.join("ext-a"));
        // 目标内部的嵌套链接不在界面列表、不能经父链接单独移除
        assert_eq!(
            collect_secondary_folders(&primary)
                .into_iter()
                .map(|(rel, _)| rel)
                .collect::<Vec<_>>(),
            vec!["ext-a".to_string()]
        );
        assert!(
            remove_secondary_link(&primary, "ext-a/nested").is_err(),
            "中间组件是符号链接时必须拒绝（不能操作目标内部内容）"
        );
        assert!(
            ext_b.is_dir() && std::fs::symlink_metadata(ext_a.join("nested")).is_ok(),
            "嵌套链接不得受影响"
        );

        // 但扫描器会跟进它，白名单必须包含 ext-b，否则其下歌曲会 Access denied
        let folder = primary.to_string_lossy().to_string();
        crate::path_validator::invalidate_secondary_targets_cache();
        let targets = crate::path_validator::get_secondary_targets(&folder);
        assert!(targets.contains(&ext_a.canonicalize().unwrap()));
        assert!(
            targets.contains(&ext_b.canonicalize().unwrap()),
            "扫描目标集合应递归覆盖链接目标内部的嵌套链接"
        );
        crate::path_validator::invalidate_secondary_targets_cache();
    }
}
