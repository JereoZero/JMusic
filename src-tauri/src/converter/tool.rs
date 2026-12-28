//! 转换工具发现、配置解析、状态与输入文件筛选。

use std::path::{Component, Path, PathBuf};

use walkdir::WalkDir;

use crate::constants::{is_encrypted_extension, is_unsupported_audio_extension, MAX_SCAN_DEPTH};
use crate::database::Database;

use super::{ConvertKind, ConverterStatus};

/// 转换结果输出目录名（位于音乐文件夹下）。
pub const OUTPUT_DIR_NAME: &str = "Unlocked";
/// walkdir 3 默认不限制打开目录句柄数；跟随符号链接时每层最多占 2 个 fd，
/// 限制上限避免极深目录在 macOS 默认 256 fd 软限制下触发 EMFILE。
const WALK_MAX_OPEN: usize = 32;

/// 解析可执行文件：配置了路径就只认配置值（无效时返回 None，不静默回退）；
/// 未配置时从 PATH 与 macOS 常见 Homebrew 目录中查找。
pub fn resolve_tool(configured: Option<&str>, name: &str) -> Option<PathBuf> {
    if let Some(raw) = configured.map(str::trim).filter(|value| !value.is_empty()) {
        let path = PathBuf::from(raw);
        return is_executable_file(&path).then_some(path);
    }
    find_in_path(name)
}

fn find_in_path(name: &str) -> Option<PathBuf> {
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            let candidate = dir.join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
            // Windows 下 PATH 里通常只有带扩展名的 ffmpeg.exe / um.exe，dir.join("ffmpeg") 找不到
            #[cfg(windows)]
            {
                if Path::new(name).extension().is_none() {
                    for ext in ["exe", "cmd", "bat", "com"] {
                        let with_ext = dir.join(format!("{name}.{ext}"));
                        if is_executable_file(&with_ext) {
                            return Some(with_ext);
                        }
                    }
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        for dir in ["/opt/homebrew/bin", "/usr/local/bin"] {
            let candidate = Path::new(dir).join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn is_executable_file(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(path)
            .map(|meta| meta.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub fn output_folder(music_folder: &str) -> PathBuf {
    Path::new(music_folder).join(OUTPUT_DIR_NAME)
}

/// 输出子目录：保留输入相对音乐文件夹的目录结构，避免不同专辑同名文件互相覆盖。
/// 输入不在音乐文件夹下（异常/外部路径）时回退到输出根目录。
pub fn output_parent_for(music_folder: &Path, out_dir: &Path, input: &Path) -> PathBuf {
    let Some(parent) = input.parent() else {
        return out_dir.to_path_buf();
    };
    let Ok(relative) = parent.strip_prefix(music_folder) else {
        return out_dir.to_path_buf();
    };
    if relative.as_os_str().is_empty() {
        return out_dir.to_path_buf();
    }
    if relative
        .components()
        .any(|component| !matches!(component, Component::Normal(_)))
    {
        return out_dir.to_path_buf();
    }
    out_dir.join(relative)
}

/// 从数据库路径中筛出加密歌曲（保持稳定排序，便于进度展示与测试）。
pub fn filter_encrypted_paths(paths: impl IntoIterator<Item = String>) -> Vec<PathBuf> {
    let mut result: Vec<PathBuf> = paths
        .into_iter()
        .filter(|path| {
            Path::new(path)
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(is_encrypted_extension)
        })
        .map(PathBuf::from)
        .collect();
    result.sort();
    result.dedup();
    result
}

/// 递归遍历音乐文件夹中的音频候选文件，供转换状态/批量转换与 GC live 源集合共用。
///
/// 过滤规则与扫描器一致：跳过隐藏目录与 `@eaDir`，递归深度使用
/// [`crate::constants::MAX_SCAN_DEPTH`]（512），避免深层目录与扫描器口径不一致。
pub(super) fn collect_audio_files_matching(
    music_folder: &str,
    extension_matches: impl Fn(&str) -> bool,
) -> Vec<PathBuf> {
    let mut result: Vec<PathBuf> = WalkDir::new(music_folder)
        .follow_links(true)
        .max_depth(MAX_SCAN_DEPTH)
        .max_open(WALK_MAX_OPEN)
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            let name = entry.file_name();
            !name.to_string_lossy().starts_with('.') && name != "@eaDir"
        })
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| {
            entry
                .path()
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.to_lowercase())
                .is_some_and(|ext| extension_matches(&ext))
        })
        .map(|entry| entry.into_path())
        .collect();
    result.sort();
    result.dedup();
    result
}

/// 递归收集音乐文件夹中「当前构建下已知但不支持」的音频文件。
/// Pro 构建已原生支持的 WMA/APE/WavPack/TTA 不计入，避免与曲库重复。
/// 过滤规则与扫描器一致：跳过隐藏目录与 NAS 元数据目录，限制递归深度。
pub fn collect_unsupported_files(music_folder: &str) -> Vec<PathBuf> {
    collect_audio_files_matching(music_folder, is_unsupported_audio_extension)
}

/// 读取转换工具的配置并解析出可执行文件路径。
pub async fn resolve_tool_from_db(
    db: &Database,
    kind: ConvertKind,
) -> Result<Option<PathBuf>, String> {
    let (key, name) = tool_setting(kind);
    let configured = db
        .get_setting(key)
        .await
        .map_err(|e| format!("读取工具配置失败: {}", e))?;
    Ok(resolve_tool(configured.as_deref(), name))
}

pub(super) fn tool_setting(kind: ConvertKind) -> (&'static str, &'static str) {
    match kind {
        ConvertKind::Encrypted => ("um_cli_path", "um"),
        ConvertKind::Unsupported => ("ffmpeg_path", "ffmpeg"),
    }
}

pub async fn get_status(db: &Database) -> Result<ConverterStatus, String> {
    let music_folder = db
        .get_setting("music_folder")
        .await
        .map_err(|e| e.to_string())?
        .filter(|value| !value.trim().is_empty());

    let encrypted_count =
        filter_encrypted_paths(db.get_all_song_paths().await.map_err(|e| e.to_string())?).len();

    let (unsupported_count, output_folder) = match music_folder.as_deref() {
        Some(folder) if Path::new(folder).is_dir() => {
            let folder_owned = folder.to_string();
            let files =
                tokio::task::spawn_blocking(move || collect_unsupported_files(&folder_owned))
                    .await
                    .map_err(|e| e.to_string())?;
            (files.len(), output_folder(folder))
        }
        _ => (0, PathBuf::new()),
    };

    let um_path = resolve_tool_from_db(db, ConvertKind::Encrypted)
        .await?
        .map(|path| path.to_string_lossy().to_string());
    let ffmpeg_path = resolve_tool_from_db(db, ConvertKind::Unsupported)
        .await?
        .map(|path| path.to_string_lossy().to_string());

    Ok(ConverterStatus {
        encrypted_count,
        unsupported_count,
        um_path,
        ffmpeg_path,
        output_folder: output_folder.to_string_lossy().to_string(),
    })
}
