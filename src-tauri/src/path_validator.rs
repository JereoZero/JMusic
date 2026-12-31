use crate::constants::is_playable_extension;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// 白名单递归收集的最大深度，与扫描器共用 [`crate::constants::MAX_SCAN_DEPTH`]。
///
/// `pub` 是为了 [`crate::commands::misc::get_secondary_folders`] 复用同一个上限：
/// 界面列出链接的深度若大于白名单收集的深度，就会出现「链接列得出来、
/// 但其下歌曲校验不通过」的口径不一致。
pub const MAX_SECONDARY_SCAN_DEPTH: usize = crate::constants::MAX_SCAN_DEPTH;

/// 二级文件夹白名单的进程内缓存：(music_folder, targets)。
///
/// **为什么需要缓存**：`get_secondary_targets` 要递归遍历整个曲库目录树
/// （实测 6000 文件 / 441 目录的库约 **20ms**），而它在**每次带路径的命令**
/// （播放 / 收藏 / 删除 / 取封面 / 取歌词）里都会执行一次，白名单却极少变化。
///
/// 缓存键是 `music_folder` 字符串，因此更换主目录会自动失效；
/// 但增删二级文件夹、或扫描后发现新符号链接时**必须**显式调用
/// [`invalidate_secondary_targets_cache`]，否则新链接在缓存失效前不被认可。
///
/// 已知取舍：只保留最近一个目录的结果，且**不随外部文件系统变化自动过期** ——
/// 用户若在 Finder 里直接增删音乐库中的符号链接（不经应用操作），
/// 需重启应用或触发一次扫描才会生效。
static SECONDARY_TARGETS_CACHE: Mutex<Option<(String, Vec<PathBuf>)>> = Mutex::new(None);

/// 使二级文件夹白名单缓存失效。曲库结构变化后必须调用。
pub fn invalidate_secondary_targets_cache() {
    if let Ok(mut cache) = SECONDARY_TARGETS_CACHE.lock() {
        *cache = None;
    }
}

/// 获取音乐文件夹内所有符号链接的 canonicalize 目标（二级文件夹白名单）
/// 用于安全校验：只允许通过已注册的二级文件夹符号链接访问外部目录
///
/// 递归收集**任意深度**的符号链接目标，遍历实现统一在
/// [`crate::secondary_folders::collect_scan_targets`]（与受管理链接列表、扫描器过滤一致）。
/// 结果带进程内缓存；返回的是克隆（通常只有几个元素，成本可忽略），
/// 真正的开销（遍历目录树）已被省掉。
pub fn get_secondary_targets(music_folder: &str) -> Vec<PathBuf> {
    if let Some(targets) = get_secondary_targets_cached(music_folder) {
        return targets;
    }

    let targets = collect_secondary_targets(music_folder);

    if let Ok(mut cache) = SECONDARY_TARGETS_CACHE.lock() {
        *cache = Some((music_folder.to_string(), targets.clone()));
    }
    targets
}

/// 缓存命中时直接返回，供调用方在 `spawn_blocking` 之前做快速路径判断。
///
/// 缓存未命中返回 `None`（需真正遍历目录树），锁中毒同样返回 `None`
/// 由 [`get_secondary_targets`] 降级重算。
pub fn get_secondary_targets_cached(music_folder: &str) -> Option<Vec<PathBuf>> {
    let cache = SECONDARY_TARGETS_CACHE.lock().ok()?;
    let (cached_folder, targets) = cache.as_ref()?;
    if cached_folder == music_folder {
        Some(targets.clone())
    } else {
        None
    }
}

/// 无缓存地收集白名单：委托给副文件夹统一关系模型的扫描目标收集。
fn collect_secondary_targets(music_folder: &str) -> Vec<PathBuf> {
    crate::secondary_folders::collect_scan_targets(Path::new(music_folder))
}

/// 检查路径是否为系统敏感目录，禁止作为二级文件夹目标被登记/访问。
///
/// 调用方传入的 path 应为 absolute/canonicalize 后的绝对路径；判定使用路径组件级
/// 前缀比较（`/etcetera` 不会误判为 `/etc`，`C:\WindowsOld` 不会误判为 `C:\Windows`）。
/// - Unix：`/etc`、`/var`、`/tmp` 在 macOS 上是 `/private/...` 的符号链接，
///   canonicalize 后形如 `/private/etc`，因此两套前缀都要保留；大小写敏感。
/// - Windows：文件系统大小写不敏感，并覆盖 `SystemRoot`、`ProgramFiles`、
///   `ProgramFiles(x86)`、`ProgramData`、`APPDATA`、`LOCALAPPDATA` 以及用户主目录下
///   的敏感目录；兼容 canonicalize 产生的 `\\?\` 逐字前缀。
pub fn is_sensitive_path(path: &Path) -> bool {
    let roots = sensitive_path_roots();
    is_sensitive_path_with_roots(path, &roots, cfg!(windows))
}

/// 收集当前平台的敏感路径根目录（系统目录 + 用户主目录下敏感目录）。
fn sensitive_path_roots() -> Vec<PathBuf> {
    let home = dirs::home_dir();
    let mut roots: Vec<PathBuf> = Vec::new();

    #[cfg(windows)]
    {
        for (var, fallback) in [
            ("SystemRoot", Some(r"C:\Windows")),
            ("ProgramFiles", Some(r"C:\Program Files")),
            ("ProgramFiles(x86)", Some(r"C:\Program Files (x86)")),
            ("ProgramData", Some(r"C:\ProgramData")),
        ] {
            match env_path(var) {
                Some(path) => roots.push(path),
                None => {
                    if let Some(fallback) = fallback {
                        roots.push(PathBuf::from(fallback));
                    }
                }
            }
        }
        for (var, parent, child) in [
            ("APPDATA", "AppData", "Roaming"),
            ("LOCALAPPDATA", "AppData", "Local"),
        ] {
            match env_path(var) {
                Some(path) => roots.push(path),
                None => {
                    if let Some(home) = &home {
                        roots.push(home.join(parent).join(child));
                    }
                }
            }
        }
    }

    #[cfg(not(windows))]
    {
        roots.extend(
            [
                "/etc",
                "/private/etc",
                "/var",
                "/private/var",
                "/tmp",
                "/private/tmp",
                "/System",
                "/usr",
                "/bin",
                "/sbin",
                "/dev",
                "/proc",
                "/sys",
                "/boot",
                "/lib",
            ]
            .into_iter()
            .map(PathBuf::from),
        );
    }

    if let Some(home) = &home {
        for relative in [".ssh", ".gnupg", ".config", ".cache", "Library/Keychains"] {
            roots.push(home.join(relative));
        }
    }

    roots
}

#[cfg(windows)]
fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// 纯函数版本：按给定敏感根集合判断路径是否命中，供跨平台单测直接验证 Windows 路径。
fn is_sensitive_path_with_roots(path: &Path, roots: &[PathBuf], case_insensitive: bool) -> bool {
    let path = path.to_string_lossy();
    roots.iter().any(|root| {
        let root = root.to_string_lossy();
        path_has_prefix_components(&path, &root, case_insensitive)
    })
}

/// 去掉 Windows canonicalize 常见的逐字设备前缀（`\\?\` / `\\.\`）。
fn strip_verbatim_prefix(value: &str) -> &str {
    value
        .strip_prefix(r"\\?\")
        .or_else(|| value.strip_prefix(r"\\.\"))
        .unwrap_or(value)
}

fn path_components_lossy(value: &str) -> Vec<&str> {
    strip_verbatim_prefix(value)
        .split(['/', '\\'])
        .filter(|part| !part.is_empty())
        .collect()
}

/// 按路径组件比较 `path` 是否位于 `base` 之下（含 `base` 本身）。
///
/// 不依赖宿主 OS 对 `Path` 的分隔符解析，因此可在 Unix 上直接验证 Windows 风格路径；
/// 同时兼容 `/`、`\` 混用与 `\\?\` 前缀。组件比较避免字符串前缀误判。
fn path_has_prefix_components(path: &str, base: &str, case_insensitive: bool) -> bool {
    let path_components = path_components_lossy(path);
    let base_components = path_components_lossy(base);
    if base_components.is_empty() || path_components.len() < base_components.len() {
        return false;
    }
    path_components[..base_components.len()]
        .iter()
        .zip(base_components.iter())
        .all(|(path_part, base_part)| {
            if case_insensitive {
                path_part.to_lowercase() == base_part.to_lowercase()
            } else {
                path_part == base_part
            }
        })
}

/// 跨平台"路径前缀"比较：判断 path 是否位于 base 之下。
///
/// - Unix：直接使用 `Path::starts_with`（大小写敏感，符合文件系统语义）。
/// - Windows：文件系统大小写不敏感，`Path::starts_with` 却按 OsStr 精确匹配，
///   会导致 `C:\Music` 与 `C:\music` 被判为不同前缀而拒绝合法路径。
///   因此在 starts_with 失败时，回退到组件级大小写不敏感比较（同时兼容 `\\?\` 前缀）。
///
/// 安全性：按组件比较，不会出现 `C:\Music` 误匹配 `C:\MusicOther` 的字符串前缀问题。
fn path_starts_with_ci(path: &Path, base: &Path) -> bool {
    if path.starts_with(base) {
        return true;
    }
    cfg!(windows)
        && path_has_prefix_components(&path.to_string_lossy(), &base.to_string_lossy(), true)
}

/// 检查路径是否在音乐文件夹内（安全校验：canonicalize 后必须在 music_folder 或已注册的二级文件夹目标内）
/// secondary_targets: 二级文件夹符号链接的 canonicalize 目标列表，通过 get_secondary_targets 获取
pub fn is_path_in_music_folder(
    path_str: &str,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> bool {
    match Path::new(music_folder).canonicalize() {
        Ok(music_path) => is_path_under_canonical_base(path_str, &music_path, secondary_targets),
        Err(_) => false,
    }
}

/// 快速判定路径是否位于主音乐文件夹内（不收集二级文件夹符号链接白名单）。
///
/// 与 [`is_path_in_music_folder`] 的主目录判定口径一致：解析完整路径或父目录的
/// canonical 路径后与 canonical 化的 music_folder 比较；命中主目录即可直接返回 true，
/// 避免为一次单路径校验递归遍历整个曲库目录树。
pub fn is_path_in_primary_music_folder(path_str: &str, music_folder: &str) -> bool {
    let Ok(music_path) = Path::new(music_folder).canonicalize() else {
        return false;
    };
    let path = Path::new(path_str);
    if let Ok(canon) = path.canonicalize() {
        return path_starts_with_ci(&canon, &music_path);
    }
    if let Some(parent) = path.parent() {
        if let Ok(parent_canon) = parent.canonicalize() {
            return path_starts_with_ci(&parent_canon, &music_path);
        }
    }
    false
}

/// 批量校验：只 canonicalize **一次** `music_folder`，再逐个检查路径。
///
/// # 为什么需要这个变体
///
/// [`is_path_in_music_folder`] 每次调用都会 canonicalize 一遍 `music_folder`。
/// 批量场景（一次最多 100 个路径）下这会重复 100 次同一目录的 canonicalize ——
/// 实测单次 0.06ms，累计约 5.8ms 的纯浪费。
///
/// 返回通过校验的路径（保持输入顺序）。
pub fn filter_paths_in_music_folder(
    paths: &[String],
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Vec<String> {
    let Ok(base) = Path::new(music_folder).canonicalize() else {
        return Vec::new();
    };

    if paths.len() < 8 {
        return paths
            .iter()
            .filter(|p| is_path_under_canonical_base(p, &base, secondary_targets))
            .cloned()
            .collect();
    }

    // canonicalize 在 Windows 上要走文件系统句柄查询，批量封面请求一次几十条
    // 路径串行校验会形成明显延迟；每条路径仍独立做完整 canonicalize 校验，
    // 不改变安全语义，只把互相独立的系统调用并行化（保留输入顺序）。
    use rayon::prelude::*;
    paths
        .par_iter()
        .filter(|p| is_path_under_canonical_base(p, &base, secondary_targets))
        .cloned()
        .collect()
}

/// 与 [`is_path_in_music_folder`] 相同的判定，但接收**已 canonicalize** 的 music_folder。
///
/// 供批量校验复用，避免每个路径都重复解析同一目录。
fn is_path_under_canonical_base(
    path_str: &str,
    music_path: &Path,
    secondary_targets: &[PathBuf],
) -> bool {
    let path = Path::new(path_str);

    // 1. 尝试 canonicalize 完整路径（解析所有符号链接）
    if let Ok(canon) = path.canonicalize() {
        if path_starts_with_ci(&canon, music_path) {
            return true;
        }
        // 检查 canonical 路径是否在任一二级文件夹目标内
        for target in secondary_targets {
            if path_starts_with_ci(&canon, target) {
                return true;
            }
        }
        // canonical 路径既不在 music_folder 也不在二级文件夹目标内 → 拒绝
        // 不再回退到 normalize_path（安全漏洞：未解析符号链接的前缀检查可被绕过）
        return false;
    }

    // 2. 文件尚不存在 — 尝试 canonicalize 父目录
    if let Some(parent) = path.parent() {
        if let Ok(parent_canon) = parent.canonicalize() {
            if path_starts_with_ci(&parent_canon, music_path) {
                return true;
            }
            for target in secondary_targets {
                if path_starts_with_ci(&parent_canon, target) {
                    return true;
                }
            }
        }
    }

    false
}

/// 校验路径在音乐文件夹内，并返回 **canonical 后的真实路径**。
///
/// 与 [`is_path_in_music_folder`] 的区别：
/// - 仅接受**已存在**的文件（`canonicalize` 失败即返回 `None`）
/// - 返回 canonical 路径，调用方应使用它打开文件
///
/// 用途：消除「先校验、后用原始路径打开」之间的 TOCTOU 窗口——攻击者若在两次
/// 操作之间把受信目录内的符号链接指向外部文件，原始路径会绕过校验被打开。
/// 使用本函数返回的 canonical 路径打开即可保证校验与打开的是同一实体。
///
/// 注意：DB 相关操作仍应使用**原始路径**，因为二级文件夹歌曲在 DB 中记录的是
/// 符号链接路径，canonical 后无法与 DB 记录匹配。
pub fn resolve_path_in_music_folder(
    path_str: &str,
    music_folder: &str,
    secondary_targets: &[PathBuf],
) -> Option<PathBuf> {
    let canon = Path::new(path_str).canonicalize().ok()?;
    let music_path = Path::new(music_folder).canonicalize().ok()?;

    if path_starts_with_ci(&canon, &music_path) {
        return Some(canon);
    }
    for target in secondary_targets {
        if path_starts_with_ci(&canon, target) {
            return Some(canon);
        }
    }
    None
}

/// 校验 link_name 是单一路径组件（不含 / \ ..），防止路径遍历
pub fn is_safe_link_name(name: &str) -> bool {
    if name.is_empty() || name == "." || name == ".." {
        return false;
    }
    // 不允许包含路径分隔符或 ..
    !name.contains('/') && !name.contains('\\') && !name.contains("..")
}

pub fn validate_audio_extension(path: &str) -> bool {
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase());

    match ext.as_deref() {
        Some(ext) => is_playable_extension(ext),
        None => false,
    }
}

// ===== 曲库卷 / 挂载状态探测（D7 #253） =====

/// 曲库卷标识：用于区分「卷已挂载」与「挂载点仍在但卷未挂载 / 被换盘」。
///
/// `volume_id` 来自音乐根目录下 `.jlocal/volume-id` 标记文件；标记文件只在
/// 确认根目录可用（含音频或已有标记）时创建，因此空挂载点上不会凭空生成标记。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LibraryVolumeInfo {
    pub root: PathBuf,
    pub device_id: Option<u64>,
    pub file_system: String,
    pub is_network: bool,
    pub volume_id: Option<String>,
}

/// `.jlocal/volume-id` 标记文件名（位于音乐根目录内，随卷一起挂载/卸载）。
pub const LIBRARY_VOLUME_MARKER: &str = "volume-id";

pub fn library_volume_marker_path(root: &Path) -> PathBuf {
    root.join(crate::paths::LIBRARY_DIR_NAME)
        .join(LIBRARY_VOLUME_MARKER)
}

#[cfg(unix)]
fn read_device_id(metadata: &std::fs::Metadata) -> Option<u64> {
    use std::os::unix::fs::MetadataExt;
    Some(metadata.dev())
}

#[cfg(not(unix))]
fn read_device_id(_metadata: &std::fs::Metadata) -> Option<u64> {
    None
}

#[cfg(target_os = "macos")]
fn read_filesystem_type(root: &Path) -> String {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let Ok(c_path) = CString::new(root.as_os_str().as_bytes()) else {
        return "unknown".to_string();
    };
    let mut stat: libc::statfs = unsafe { std::mem::zeroed() };
    // SAFETY: c_path 是有效 NUL 结尾路径；statfs 成功时填充 stat。
    if unsafe { libc::statfs(c_path.as_ptr(), &mut stat) } != 0 {
        return "unknown".to_string();
    }
    let bytes: Vec<u8> = stat
        .f_fstypename
        .iter()
        .take_while(|c| **c != 0)
        .map(|c| *c as u8)
        .collect();
    String::from_utf8_lossy(&bytes).to_ascii_lowercase()
}

#[cfg(not(target_os = "macos"))]
fn read_filesystem_type(_root: &Path) -> String {
    "unknown".to_string()
}

fn filesystem_is_network(fs_type: &str) -> bool {
    matches!(
        fs_type,
        "smbfs" | "afpfs" | "nfs" | "webdav" | "cifs" | "ftp" | "ftpfs"
    ) || fs_type.contains("nfs")
        || fs_type.contains("smb")
        || fs_type.contains("afp")
}

/// 只读探测路径所在文件系统类型与是否网络文件系统（供文件夹监听降频策略复用）。
///
/// 非 macOS 平台目前返回 `("unknown", false)`；网络盘判定可由调用方补充路径启发式。
pub fn probe_filesystem_kind(root: &Path) -> (String, bool) {
    let fs_type = read_filesystem_type(root);
    let is_network = filesystem_is_network(&fs_type);
    (fs_type, is_network)
}

fn read_volume_marker(root: &Path) -> Option<String> {
    let marker = library_volume_marker_path(root);
    let content = std::fs::read_to_string(marker).ok()?;
    let trimmed = content.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn ensure_volume_marker(root: &Path) -> Result<String, String> {
    let marker = library_volume_marker_path(root);
    if let Some(existing) = read_volume_marker(root) {
        return Ok(existing);
    }
    let dir = root.join(crate::paths::LIBRARY_DIR_NAME);
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建曲库标记目录失败: {e}"))?;
    let id = uuid::Uuid::new_v4().to_string();
    std::fs::write(&marker, &id).map_err(|e| format!("写入卷标记失败: {e}"))?;
    Ok(id)
}

/// 只读探测音乐根目录的卷状态（不写标记、不清理任何数据）。
///
/// 关键安全判定：DB 中仍有该根目录下的歌曲记录，但根目录下既找不到任何可播放
/// 音频、也没有 `.jlocal/volume-id` 标记时，说明根目录很可能只是一个「存在但为空」
/// 的挂载点（外置盘/NAS 未挂载或共享掉线），或卷被换成了另一块盘。此时返回错误，
/// 调用方必须跳过扫描与清理，保留 DB 记录，等卷恢复后重试。
pub fn probe_library_volume(
    root: &Path,
    marker_root: &Path,
    has_db_songs_under_root: bool,
    has_existing_db_file: bool,
) -> Result<LibraryVolumeInfo, String> {
    let metadata = std::fs::metadata(root).map_err(|e| {
        format!(
            "音乐文件夹不可用（外置盘未挂载或网络盘离线？） {}: {e}",
            root.display()
        )
    })?;
    if !metadata.is_dir() {
        return Err(format!("音乐文件夹路径不是目录: {}", root.display()));
    }

    let marker = read_volume_marker(marker_root);
    let has_audio = crate::paths::folder_contains_audio(root);
    if has_db_songs_under_root && !has_audio && marker.is_none() && !has_existing_db_file {
        return Err(format!(
            "音乐文件夹为空且缺少卷标记，疑似外置盘/NAS 未挂载或卷已切换；已跳过扫描与清理以保护曲库记录: {}",
            root.display()
        ));
    }

    // 只读探测发现根目录有音频但还没有标记时，再补写标记（首次迁移/老曲库）。
    let volume_id = if has_audio || has_existing_db_file {
        match ensure_volume_marker(marker_root) {
            Ok(id) => Some(id),
            Err(e) => {
                tracing::warn!("Failed to persist library volume marker: {e}");
                marker
            }
        }
    } else {
        marker
    };

    let fs_type = read_filesystem_type(root);
    let is_network = filesystem_is_network(&fs_type);
    Ok(LibraryVolumeInfo {
        root: root.to_path_buf(),
        device_id: read_device_id(&metadata),
        file_system: fs_type,
        is_network,
        volume_id,
    })
}

/// 在 blocking 线程池执行可能阻塞的文件系统操作，并施加总超时。
///
/// 超时只返回错误、不杀后台线程（std 阻塞 IO 无法安全中断），但调用方据此
/// 跳过清理/落库；对于扫描器内部还会通过 `SCAN_CANCEL` 协作式尽快退出。
pub async fn run_blocking_with_timeout<T, F>(
    label: &str,
    timeout: std::time::Duration,
    task: F,
) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    match tokio::time::timeout(timeout, tokio::task::spawn_blocking(task)).await {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(e)) => Err(format!("{label}任务异常: {e}")),
        Err(_) => Err(format!(
            "{label}超时（{}ms），外置盘/NAS 可能响应缓慢或已离线",
            timeout.as_millis()
        )),
    }
}

/// 曲库根探测的默认超时：环境变量 `JLOCAL_LIBRARY_PROBE_TIMEOUT_MS`，默认 5 秒。
pub fn library_probe_timeout() -> std::time::Duration {
    std::env::var("JLOCAL_LIBRARY_PROBE_TIMEOUT_MS")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .filter(|ms| *ms > 0)
        .map(std::time::Duration::from_millis)
        .unwrap_or_else(|| std::time::Duration::from_secs(5))
}

pub async fn probe_library_volume_with_timeout(
    root: PathBuf,
    marker_root: PathBuf,
    has_db_songs_under_root: bool,
    has_existing_db_file: bool,
    timeout: std::time::Duration,
) -> Result<LibraryVolumeInfo, String> {
    run_blocking_with_timeout("曲库卷探测", timeout, move || {
        probe_library_volume(
            &root,
            &marker_root,
            has_db_songs_under_root,
            has_existing_db_file,
        )
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    /// 构造测试目录树：
    /// root/
    ///   music/
    ///     song.mp3
    ///     sub/
    ///       inner.mp3
    ///   external/
    ///     other.mp3
    /// 返回 (root, music_dir_canonical, external_dir_canonical)
    fn create_test_tree() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempdir().expect("failed to create tempdir");
        let music = dir.path().join("music");
        fs::create_dir(&music).unwrap();
        fs::write(music.join("song.mp3"), b"fake").unwrap();
        fs::create_dir(music.join("sub")).unwrap();
        fs::write(music.join("sub").join("inner.mp3"), b"fake").unwrap();

        let external = dir.path().join("external");
        fs::create_dir(&external).unwrap();
        fs::write(external.join("other.mp3"), b"fake").unwrap();

        let music_canon = music.canonicalize().unwrap();
        let external_canon = external.canonicalize().unwrap();
        (dir, music_canon, external_canon)
    }

    // ===== is_sensitive_path =====

    #[test]
    fn sensitive_path_matches_unix_roots_by_component() {
        let home = PathBuf::from("/home/alice");
        let roots: Vec<PathBuf> = [
            PathBuf::from("/etc"),
            PathBuf::from("/private/etc"),
            PathBuf::from("/var"),
            PathBuf::from("/tmp"),
            PathBuf::from("/System"),
            home.join(".ssh"),
            home.join(".config"),
            home.join("Library").join("Keychains"),
        ]
        .into_iter()
        .collect();

        for path in [
            "/etc",
            "/etc/passwd",
            "/private/etc/hosts",
            "/var/folders/x",
            "/tmp/song.mp3",
            "/System/Library/CoreServices",
            "/home/alice/.ssh/id_rsa",
            "/home/alice/.config/app/config.json",
            "/home/alice/Library/Keychains/login.keychain-db",
        ] {
            assert!(
                is_sensitive_path_with_roots(Path::new(path), &roots, false),
                "应命中敏感路径: {path}"
            );
        }
        for path in [
            "/etcetera/song.mp3",
            "/private/etc-old/hosts",
            "/System2/Library",
            "/home/alice/.sshh/id_rsa",
            "/home/alice/.configs/config.json",
            "/home/alice/Library/KeychainsOld/login",
            "/home/alice/Music/System/song.mp3",
            "/Private/etc/hosts",
        ] {
            assert!(
                !is_sensitive_path_with_roots(Path::new(path), &roots, false),
                "不应误判敏感路径: {path}"
            );
        }
    }

    #[test]
    fn sensitive_path_matches_windows_roots_case_insensitively() {
        let roots: Vec<PathBuf> = [
            r"C:\Windows",
            r"C:\Program Files",
            r"C:\Program Files (x86)",
            r"C:\ProgramData",
            r"C:\Users\Alice\AppData\Roaming",
            r"C:\Users\Alice\AppData\Local",
            r"C:\Users\Alice\.ssh",
            r"C:\Users\Alice\.gnupg",
            r"C:\Users\Alice\.config",
            r"C:\Users\Alice\.cache",
            r"C:\Users\Alice\Library\Keychains",
        ]
        .into_iter()
        .map(PathBuf::from)
        .collect();

        for path in [
            r"C:\Windows",
            r"C:\Windows\System32\cmd.exe",
            r"c:\windows\system32\cmd.exe",
            r"C:\Program Files\App\app.exe",
            r"C:\Program Files (x86)\App\app.exe",
            r"C:\ProgramData\App\data.db",
            r"C:\Users\Alice\AppData\Roaming\App\config.json",
            r"C:\Users\Alice\AppData\Local\Temp\x",
            r"C:\Users\Alice\.ssh\id_rsa",
            r"C:\Users\Alice\.gnupg\pubring.kbx",
            r"C:\Users\Alice\.config\app\config",
            r"C:\Users\Alice\.cache\app\cache",
            r"C:\Users\Alice\Library\Keychains\login.keychain-db",
            r"\\?\C:\Windows\System32\drivers\etc\hosts",
            r"C:/Windows/System32/cmd.exe",
        ] {
            assert!(
                is_sensitive_path_with_roots(Path::new(path), &roots, true),
                "应命中 Windows 敏感路径: {path}"
            );
        }
        for path in [
            r"C:\WindowsOld\app.exe",
            r"C:\WindowsOld",
            r"C:\Program FilesExtra\app.exe",
            r"C:\ProgramDataOld\data.db",
            r"C:\Users\Alice\AppData\Roaming2\x",
            r"C:\Users\Alice\AppData\LocalOld\x",
            r"C:\Users\Alice\.sshh\id_rsa",
            r"C:\Users\Alice\.config2\x",
            r"C:\Users\Alice\Library\KeychainsOld\login",
            r"\\?\C:\WindowsOld\app.exe",
            r"D:\Windows\System32\cmd.exe",
        ] {
            assert!(
                !is_sensitive_path_with_roots(Path::new(path), &roots, true),
                "不应误判 Windows 敏感路径: {path}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn is_sensitive_path_blocks_unix_system_and_home_secret_dirs() {
        assert!(is_sensitive_path(Path::new("/etc/passwd")));
        assert!(is_sensitive_path(Path::new("/private/etc/hosts")));
        assert!(!is_sensitive_path(Path::new("/etcetera/song.mp3")));
        if let Some(home) = dirs::home_dir() {
            assert!(is_sensitive_path(&home.join(".ssh").join("id_rsa")));
            assert!(is_sensitive_path(
                &home
                    .join("Library")
                    .join("Keychains")
                    .join("login.keychain-db")
            ));
            assert!(!is_sensitive_path(&home.join(".ssh_backup").join("id_rsa")));
            assert!(!is_sensitive_path(&home.join("Music").join("song.mp3")));
        }
    }

    // ===== is_safe_link_name =====

    #[test]
    fn safe_link_name_accepts_normal() {
        assert!(is_safe_link_name("music"));
        assert!(is_safe_link_name("my_folder"));
        assert!(is_safe_link_name("foo.bar"));
    }

    #[test]
    fn safe_link_name_rejects_unsafe_names() {
        for name in ["", ".", "..", "a/b", "a\\b", "a..b", "foo.."] {
            assert!(!is_safe_link_name(name), "{name:?} 不应被视为安全的链接名");
        }
    }

    // ===== validate_audio_extension =====

    #[test]
    fn audio_extension_accepts_supported_formats() {
        for path in [
            "song.mp3",
            "song.flac",
            "song.m4a",
            "song.opus",
            "song.ncm",
            "song.qmcflac",
            "song.MP3",
        ] {
            assert!(validate_audio_extension(path), "{path} 应被接受");
        }
    }

    #[test]
    fn audio_extension_accepts_pro_playback_formats_only_with_feature() {
        let expected = cfg!(feature = "pro-formats");
        for path in [
            "song.wma", "song.APE", "song.TAK", "song.MPC", "song.WV", "song.tta",
        ] {
            assert_eq!(
                validate_audio_extension(path),
                expected,
                "{path} 是否放行应跟随 pro-formats feature"
            );
        }
    }

    #[test]
    fn audio_extension_rejects_unsupported_or_invalid() {
        // wvc 等尚未放行格式与普通文件、无扩展名都必须拒绝
        for path in ["song.wvc", "song.txt", "song.mp4", "song", "song."] {
            assert!(!validate_audio_extension(path), "{path} 应被拒绝");
        }
    }

    // ===== resolve_path_in_music_folder（TOCTOU 防护：返回 canonical 路径）=====

    #[test]
    fn resolve_returns_canonical_path_inside_music_folder() {
        let (_dir, music, _external) = create_test_tree();
        let song = music.join("song.mp3");
        let music_str = music.to_string_lossy().to_string();

        let resolved = resolve_path_in_music_folder(&song.to_string_lossy(), &music_str, &[]);
        assert_eq!(resolved, Some(song.canonicalize().unwrap()));
    }

    #[test]
    fn resolve_returns_none_for_nonexistent_file() {
        // 仅接受已存在的文件（canonicalize 失败即拒绝），
        // 因此「文件不存在」不会再走到后续的打开逻辑
        let (_dir, music, _external) = create_test_tree();
        let ghost = music.join("ghost.mp3");
        let music_str = music.to_string_lossy().to_string();

        assert!(resolve_path_in_music_folder(&ghost.to_string_lossy(), &music_str, &[]).is_none());
    }

    #[test]
    fn resolve_returns_none_for_path_outside_music_folder() {
        let (_dir, music, external) = create_test_tree();
        let outside = external.join("other.mp3");
        let music_str = music.to_string_lossy().to_string();

        assert!(
            resolve_path_in_music_folder(&outside.to_string_lossy(), &music_str, &[]).is_none()
        );
    }

    #[test]
    fn resolve_follows_symlink_only_within_whitelisted_target() {
        // 受信目录内的符号链接若指向白名单之外，必须拒绝——
        // 这是 TOCTOU 防护的核心：canonical 后越界即判定越权
        let (_dir, music, _external) = create_test_tree();
        let link = music.join("evil.mp3");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(_external.join("other.mp3"), &link).unwrap();
            let music_str = music.to_string_lossy().to_string();
            assert!(
                resolve_path_in_music_folder(&link.to_string_lossy(), &music_str, &[]).is_none(),
                "指向白名单外的符号链接必须被拒绝"
            );
            // 若该目标被登记为二级文件夹白名单，则应放行
            let targets = vec![_external.clone()];
            assert_eq!(
                resolve_path_in_music_folder(&link.to_string_lossy(), &music_str, &targets),
                Some(_external.join("other.mp3").canonicalize().unwrap())
            );
        }
        #[cfg(not(unix))]
        let _ = &link;
    }

    // ===== is_path_in_music_folder =====

    #[test]
    fn path_inside_music_folder_accepted() {
        let (_dir, music, _external) = create_test_tree();
        let song = music.join("song.mp3");
        let music_str = music.to_string_lossy().to_string();
        assert!(is_path_in_music_folder(
            &song.to_string_lossy(),
            &music_str,
            &[]
        ));
    }

    #[test]
    fn path_in_subdir_of_music_folder_accepted() {
        let (_dir, music, _external) = create_test_tree();
        let inner = music.join("sub").join("inner.mp3");
        let music_str = music.to_string_lossy().to_string();
        assert!(is_path_in_music_folder(
            &inner.to_string_lossy(),
            &music_str,
            &[]
        ));
    }

    #[test]
    fn path_outside_music_folder_rejected() {
        let (_dir, music, external) = create_test_tree();
        let other = external.join("other.mp3");
        let music_str = music.to_string_lossy().to_string();
        assert!(!is_path_in_music_folder(
            &other.to_string_lossy(),
            &music_str,
            &[]
        ));
    }

    #[test]
    fn path_traversal_rejected() {
        // "music/../external/other.mp3" canonicalize 后落在 external，应被拒
        let (dir, music, _external) = create_test_tree();
        let traversal = dir
            .path()
            .join("music")
            .join("..")
            .join("external")
            .join("other.mp3");
        let music_str = music.to_string_lossy().to_string();
        assert!(!is_path_in_music_folder(
            &traversal.to_string_lossy(),
            &music_str,
            &[]
        ));
    }

    #[test]
    fn nonexistent_file_with_valid_parent_accepted() {
        // 文件不存在但父目录在 music_folder 内 → 允许（用于写入场景）
        let (_dir, music, _external) = create_test_tree();
        let nonexistent = music.join("not_yet_exist.mp3");
        let music_str = music.to_string_lossy().to_string();
        assert!(is_path_in_music_folder(
            &nonexistent.to_string_lossy(),
            &music_str,
            &[]
        ));
    }

    #[test]
    fn nonexistent_file_with_invalid_parent_rejected() {
        // 文件不存在且父目录也不在 music_folder 内 → 拒绝
        let (_dir, music, external) = create_test_tree();
        let nonexistent = external.join("not_yet_exist.mp3");
        let music_str = music.to_string_lossy().to_string();
        assert!(!is_path_in_music_folder(
            &nonexistent.to_string_lossy(),
            &music_str,
            &[]
        ));
    }

    #[test]
    fn nonexistent_root_completely_rejected() {
        let (_dir, music, _external) = create_test_tree();
        let music_str = music.to_string_lossy().to_string();
        assert!(!is_path_in_music_folder(
            "/path/to/nowhere/nonexistent.mp3",
            &music_str,
            &[]
        ));
    }

    #[test]
    fn nonexistent_music_folder_rejected() {
        // music_folder 本身不存在 → canonicalize 失败 → 拒绝
        assert!(!is_path_in_music_folder(
            "/tmp/whatever.mp3",
            "/nonexistent/music/folder",
            &[]
        ));
    }

    // ===== get_secondary_targets =====

    #[test]
    fn secondary_targets_empty_when_no_symlinks() {
        let (_dir, music, _external) = create_test_tree();
        let music_str = music.to_string_lossy().to_string();
        let targets = get_secondary_targets(&music_str);
        assert!(
            targets.is_empty(),
            "expected no secondary targets without symlinks"
        );
    }

    #[test]
    fn filter_paths_parallel_batch_preserves_order_and_rejects_outside() {
        let dir = tempdir().unwrap();
        let music = dir.path().join("music");
        let outside = dir.path().join("outside");
        fs::create_dir_all(&music).unwrap();
        fs::create_dir_all(&outside).unwrap();

        let mut inputs: Vec<String> = (0..12)
            .map(|i| {
                let path = music.join(format!("song-{i}.mp3"));
                fs::write(&path, b"x").unwrap();
                path.to_string_lossy().to_string()
            })
            .collect();
        let outside_path = outside.join("forbidden.mp3");
        fs::write(&outside_path, b"x").unwrap();
        inputs.insert(5, outside_path.to_string_lossy().to_string());

        let music_str = music.canonicalize().unwrap().to_string_lossy().to_string();
        let filtered = filter_paths_in_music_folder(&inputs, &music_str, &[]);

        let expected: Vec<String> = inputs
            .iter()
            .filter(|p| Path::new(p).starts_with(&music))
            .cloned()
            .collect();
        assert_eq!(
            filtered, expected,
            "批量并行校验必须保持输入顺序并排除越界路径"
        );
        assert_eq!(filtered.len(), 12);
    }

    // ===== 二级文件夹符号链接白名单（Unix only，Windows symlink 需要权限）=====
    #[cfg(unix)]
    mod unix_symlink {
        use super::*;
        use std::os::unix::fs::symlink;

        #[test]
        fn path_in_secondary_target_accepted() {
            let dir = tempdir().unwrap();
            let music = dir.path().join("music");
            fs::create_dir(&music).unwrap();
            fs::write(music.join("local.mp3"), b"fake").unwrap();

            let external = dir.path().join("external");
            fs::create_dir(&external).unwrap();
            fs::write(external.join("linked.mp3"), b"fake").unwrap();

            // 创建符号链接 music/link → external
            let link = music.join("link");
            symlink(&external, &link).unwrap();

            let music_canon = music.canonicalize().unwrap();
            let external_canon = external.canonicalize().unwrap();
            let music_str = music_canon.to_string_lossy().to_string();

            // get_secondary_targets 应返回 external 的 canonicalize 目标
            let targets = get_secondary_targets(&music_str);
            assert_eq!(targets, vec![external_canon.clone()]);

            // external/linked.mp3 通过 secondary_targets 白名单 → 允许
            let linked = external_canon.join("linked.mp3");
            assert!(is_path_in_music_folder(
                &linked.to_string_lossy(),
                &music_str,
                &targets
            ));

            // music/local.mp3 仍然允许
            let local = music_canon.join("local.mp3");
            assert!(is_path_in_music_folder(
                &local.to_string_lossy(),
                &music_str,
                &targets
            ));
        }

        #[test]
        fn path_outside_both_music_and_targets_rejected() {
            let dir = tempdir().unwrap();
            let music = dir.path().join("music");
            fs::create_dir(&music).unwrap();

            let external = dir.path().join("external");
            fs::create_dir(&external).unwrap();
            fs::write(external.join("linked.mp3"), b"fake").unwrap();

            let outside = dir.path().join("outside");
            fs::create_dir(&outside).unwrap();
            fs::write(outside.join("forbidden.mp3"), b"fake").unwrap();

            let link = music.join("link");
            symlink(&external, &link).unwrap();

            let music_canon = music.canonicalize().unwrap();
            let music_str = music_canon.to_string_lossy().to_string();
            let targets = get_secondary_targets(&music_str);

            // outside 不在 music 也不在 secondary_targets → 拒绝
            let forbidden = outside.canonicalize().unwrap().join("forbidden.mp3");
            assert!(!is_path_in_music_folder(
                &forbidden.to_string_lossy(),
                &music_str,
                &targets
            ));
        }

        #[test]
        fn nested_symlink_target_is_whitelisted() {
            // 回归「幽灵歌」：scanner 用 follow_links(true) 跟进任意深度的符号链接，
            // 歌曲以**链接路径**入库，而校验时会 canonicalize 成真实目标。
            // 若白名单只登记一级子项，深层链接下的歌曲就会在列表里可见、
            // 却所有操作都返回 Access denied。
            let dir = tempdir().unwrap();
            let music = dir.path().join("music");
            let album = music.join("Artist").join("Album");
            fs::create_dir_all(&album).unwrap();

            let external = dir.path().join("external");
            fs::create_dir(&external).unwrap();
            fs::write(external.join("deep.mp3"), b"fake").unwrap();

            // 深层链接：music/Artist/Album/deep-link → external
            let link = album.join("deep-link");
            symlink(&external, &link).unwrap();

            let music_str = music.canonicalize().unwrap().to_string_lossy().to_string();
            let targets = get_secondary_targets(&music_str);

            assert!(
                targets.contains(&external.canonicalize().unwrap()),
                "深层符号链接的目标也必须进白名单，否则歌曲会变成幽灵歌"
            );

            // 以链接路径形式入库的歌曲，校验必须通过
            let linked_song = link.join("deep.mp3");
            assert!(is_path_in_music_folder(
                &linked_song.to_string_lossy(),
                &music_str,
                &targets
            ));
        }

        #[test]
        fn symlink_inside_secondary_target_is_whitelisted() {
            // 回归：扫描器会跟进「副文件夹目标内部」的更深链接。如果白名单只
            // 登记第一层目标，这类歌曲 canonicalize 后会落在白名单外 → 幽灵歌。
            let dir = tempdir().unwrap();
            let music = dir.path().join("music");
            fs::create_dir_all(&music).unwrap();

            let ext1 = dir.path().join("ext1");
            let ext2 = dir.path().join("ext2");
            fs::create_dir_all(&ext1).unwrap();
            fs::create_dir_all(&ext2).unwrap();
            fs::write(ext2.join("deep.mp3"), b"fake").unwrap();
            symlink(&ext2, ext1.join("nested")).unwrap();

            // music/link → ext1；ext1/nested → ext2
            symlink(&ext1, music.join("link")).unwrap();

            let music_str = music.canonicalize().unwrap().to_string_lossy().to_string();
            let targets = get_secondary_targets(&music_str);

            assert!(targets.contains(&ext1.canonicalize().unwrap()));
            assert!(
                targets.contains(&ext2.canonicalize().unwrap()),
                "副文件夹目标内部的链接也必须进白名单"
            );

            let linked_song = music.join("link").join("nested").join("deep.mp3");
            assert!(is_path_in_music_folder(
                &linked_song.to_string_lossy(),
                &music_str,
                &targets
            ));
        }

        #[test]
        fn symlink_cycle_does_not_hang() {
            // 用 canonical 目录集合去重 + 深度上限，链接成环也不会无限递归
            let dir = tempdir().unwrap();
            let music = dir.path().join("music");
            let sub = music.join("sub");
            fs::create_dir_all(&sub).unwrap();
            // sub/loop → music（指回祖先）
            symlink(&music, sub.join("loop")).unwrap();

            let music_str = music.canonicalize().unwrap().to_string_lossy().to_string();
            let targets = get_secondary_targets(&music_str);

            // 能正常返回即说明没有死循环；环本身作为目标被登记
            assert_eq!(targets, vec![music.canonicalize().unwrap()]);
        }

        #[test]
        fn invalidation_makes_new_symlink_visible() {
            // 回归：白名单有进程内缓存，若新增链接后不失效，
            // 该链接下的歌曲会在缓存过期前被判越权（Access denied）。
            //
            // 注意：这里**不**断言「未失效时一定命中缓存」—— 缓存是全局 static
            // 且测试并行执行，命中与否取决于其他测试是否覆盖过条目，断言它会 flaky。
            // 真正要保证的是：失效之后必须能识别到新的链接。
            let dir = tempdir().unwrap();
            let music = dir.path().join("music");
            fs::create_dir_all(&music).unwrap();
            let external = dir.path().join("external");
            fs::create_dir_all(&external).unwrap();

            let music_str = music.canonicalize().unwrap().to_string_lossy().to_string();

            // 先调用一次（无论是否写入缓存）
            let _ = get_secondary_targets(&music_str);

            // 新增链接后失效缓存
            let link = music.join("new-link");
            symlink(&external, &link).unwrap();
            invalidate_secondary_targets_cache();

            assert_eq!(
                get_secondary_targets(&music_str),
                vec![external.canonicalize().unwrap()],
                "失效后必须能识别到新增的符号链接"
            );
        }

        #[test]
        fn cache_is_keyed_by_music_folder() {
            // 不同目录不能串用缓存（否则会拿 A 的白名单去校验 B 的路径）
            let dir = tempdir().unwrap();
            let music_a = dir.path().join("music-a");
            let music_b = dir.path().join("music-b");
            fs::create_dir_all(&music_a).unwrap();
            fs::create_dir_all(&music_b).unwrap();

            let external = dir.path().join("external");
            fs::create_dir_all(&external).unwrap();
            // 只在 b 下建链接
            symlink(&external, music_b.join("link")).unwrap();

            let a_str = music_a
                .canonicalize()
                .unwrap()
                .to_string_lossy()
                .to_string();
            let b_str = music_b
                .canonicalize()
                .unwrap()
                .to_string_lossy()
                .to_string();

            // 交替查询：a 的结果不应污染 b（反之亦然）
            assert!(get_secondary_targets(&a_str).is_empty());
            assert_eq!(
                get_secondary_targets(&b_str),
                vec![external.canonicalize().unwrap()],
                "b 目录的白名单不能受 a 的缓存影响"
            );
            assert!(
                get_secondary_targets(&a_str).is_empty(),
                "回查 a 仍应为空（结果只取决于 a 自身）"
            );
        }

        #[test]
        fn filter_paths_in_music_folder_matches_single_check() {
            // 批量变体必须与逐个校验结果一致（它只是把 music_folder 的
            // canonicalize 提到循环外，判定逻辑不变）
            let dir = tempdir().unwrap();
            let music = dir.path().join("music");
            fs::create_dir_all(&music).unwrap();
            fs::write(music.join("inside.mp3"), b"x").unwrap();

            let outside = dir.path().join("outside");
            fs::create_dir_all(&outside).unwrap();
            fs::write(outside.join("forbidden.mp3"), b"x").unwrap();

            let music_str = music.canonicalize().unwrap().to_string_lossy().to_string();
            let targets = get_secondary_targets(&music_str);

            let paths = vec![
                music.join("inside.mp3").to_string_lossy().to_string(),
                outside.join("forbidden.mp3").to_string_lossy().to_string(),
            ];

            let filtered = filter_paths_in_music_folder(&paths, &music_str, &targets);
            let expected: Vec<String> = paths
                .iter()
                .filter(|p| is_path_in_music_folder(p, &music_str, &targets))
                .cloned()
                .collect();

            assert_eq!(filtered, expected);
            assert_eq!(filtered.len(), 1, "只应放行音乐文件夹内的路径");
        }

        #[test]
        fn filter_paths_returns_empty_when_folder_unresolvable() {
            // music_folder 无法 canonicalize（不存在）时，批量校验必须全部拒绝，
            // 不能因为「基准解析失败」而意外放行
            let paths = vec!["/music/a.mp3".to_string()];
            assert!(filter_paths_in_music_folder(&paths, "/no-such-folder-xyz", &[]).is_empty());
        }
    }
    #[tokio::test]
    async fn probe_volume_rejects_empty_mountpoint_when_db_has_songs_then_recovers() {
        let dir = tempdir().unwrap();
        let root = dir.path().join("nas-mount");
        fs::create_dir_all(&root).unwrap();

        let err = probe_library_volume(&root, &root, true, false).unwrap_err();
        assert!(err.contains("未挂载") || err.contains("为空"), "err={err}");
        assert!(
            !library_volume_marker_path(&root).exists(),
            "空挂载点不能被写入卷标记"
        );

        // 卷恢复（有音频文件）后应探测成功并写入标记
        fs::write(root.join("a.mp3"), b"x").unwrap();
        let info = probe_library_volume(&root, &root, true, false).unwrap();
        assert!(info.volume_id.is_some());
        assert!(library_volume_marker_path(&root).is_file());

        // 标记存在后，即使用户真的删空音频也必须允许扫描清理（否则永远无法清空曲库）
        fs::remove_file(root.join("a.mp3")).unwrap();
        let info = probe_library_volume(&root, &root, true, false).unwrap();
        assert!(info.volume_id.is_some());
    }

    #[test]
    fn probe_volume_missing_root_reports_offline() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("unmounted");
        let err = probe_library_volume(&missing, &missing, false, false).unwrap_err();
        assert!(
            err.contains("未挂载") || err.contains("不可用"),
            "err={err}"
        );
    }

    #[tokio::test]
    async fn blocking_io_timeout_returns_error_and_does_not_block_recovery() {
        let err = run_blocking_with_timeout(
            "慢 IO 模拟",
            std::time::Duration::from_millis(20),
            || {
                std::thread::sleep(std::time::Duration::from_millis(120));
                42usize
            },
        )
        .await
        .unwrap_err();
        assert!(err.contains("超时"), "err={err}");

        // 超时是一次性的：后续本地 IO 仍能正常完成
        let ok =
            run_blocking_with_timeout("恢复探测", std::time::Duration::from_millis(500), || 7usize)
                .await
                .unwrap();
        assert_eq!(ok, 7);
    }
}
