//! 可选文件夹监听：低频轮询主目录 + 副文件夹目标目录的「目录指纹」。
//!
//! 不引入 `notify`/inotify 依赖，也不 stat 每个音频文件：只遍历目录并哈希
//! 「目录路径 + 目录 mtime」。新增 / 删除 / 重命名文件或子目录都会改变父目录
//! mtime 或目录集合，因此能触发扫描。
//!
//! # 策略结论（#231：原地修改已有文件）
//!
//! **只按目录 mtime 指纹，不感知已有文件原地内容改写**：改写文件内容不改变父目录
//! mtime / 目录集合，因此不会触发自动重扫。这是低算力取舍——若感知它就必须在每次
//! 轮询 stat 所有音频文件，与降低网络盘/HDD 轮询开销的目标（#254）直接冲突。
//! 覆盖方式：用户手动「刷新/扫描曲库」、增删/重命名同目录文件触发 mtime 变化、
//! 或重启应用后的扫描。若未来要感知原地修改，应作为显式策略（目录 mtime + 低频
//! 文件 stat/哈希抽查）单独立项，而不是恢复每轮全量 stat。
//!
//! # 自适应降频（#254）
//!
//! **全局基线为每 30 分钟（1800s）轮询一次**（不再每 10 秒全树遍历）；启动扫描与
//! 手动「刷新/扫描曲库」始终即时可用。在此基础上按曲库涉及的存储类型自适应延长：
//! 本地 SSD/未知 30 分钟、本地 HDD 60 分钟、可移动盘 120 分钟、网络盘 240 分钟；
//! 多个根目录（主目录 + 副文件夹目标）取最慢的一档。
//! 存储类型只做一次/低频分类（macOS 用 `diskutil info -plist`，Windows 用 drive type
//! 与 seek penalty IOCTL），不参与轮询；根路径离线或指纹超时时按当前档位等待，
//! 不反复触碰不可达路径。变化后 debounce 1.5s 再调用
//! [`scanner::scan_and_persist`]，复用扫描单飞锁、`scan_complete` 事件与前端自动
//! 刷新逻辑。

use crate::database::Database;
use crate::scanner::{self, CleanupScope};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;
use tracing::{debug, info, warn};
use walkdir::WalkDir;

/// 全局基线轮询间隔：本地 SSD（保持历史常量名；默认从每 10 秒改为每 30 分钟）。
pub const POLL_INTERVAL: Duration = Duration::from_secs(1800);
/// 无法识别存储类型时回落到全局基线。
pub const UNKNOWN_POLL_INTERVAL: Duration = Duration::from_secs(1800);
/// 机械硬盘（HDD）轮询间隔：在全局基线之上翻倍。
pub const HDD_POLL_INTERVAL: Duration = Duration::from_secs(3600);
/// 可移动盘（外置盘/U 盘/移动硬盘）轮询间隔。
pub const REMOVABLE_POLL_INTERVAL: Duration = Duration::from_secs(7200);
/// 网络盘（SMB/AFP/NFS/WebDAV 等）轮询间隔。
pub const NETWORK_POLL_INTERVAL: Duration = Duration::from_secs(14400);
pub const DEBOUNCE_DELAY: Duration = Duration::from_millis(1500);
/// debounce 第二次指纹仍变化时保留旧 baseline，短暂等待后重新观察，不直接扫描/提交基线。
const DEBOUNCE_RETRY_DELAY: Duration = Duration::from_millis(500);
/// 扫描失败后的短退避：baseline 未提交，稍后对同一变化重试，而不是等完整轮询周期。
const SCAN_RETRY_DELAY: Duration = Duration::from_secs(5);
const PRIMARY_SETTING_KEY: &str = "folder_watch";
/// 已成功分类后的重新分类周期（防止换盘/挂载类型变化永久生效）。
const STORAGE_RECLASSIFY_TTL: Duration = Duration::from_secs(6 * 3600);

/// 曲库根目录的存储类型（按轮询优先级从快到慢排列，`Ord` 可直接取最慢档）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum StorageClass {
    LocalSsd,
    Unknown,
    LocalHdd,
    Removable,
    Network,
}

impl StorageClass {
    /// 该存储类型对应的轮询间隔。
    pub fn poll_interval(self) -> Duration {
        match self {
            StorageClass::LocalSsd => POLL_INTERVAL,
            StorageClass::Unknown => UNKNOWN_POLL_INTERVAL,
            StorageClass::LocalHdd => HDD_POLL_INTERVAL,
            StorageClass::Removable => REMOVABLE_POLL_INTERVAL,
            StorageClass::Network => NETWORK_POLL_INTERVAL,
        }
    }

    /// 单次目录指纹遍历的超时上限：慢盘/网络盘给更宽裕的时间，避免慢而正常的大曲库
    /// 被误判超时，同时不让离线网络路径无限阻塞轮询循环。
    pub fn fingerprint_timeout(self) -> Duration {
        match self {
            StorageClass::LocalSsd | StorageClass::Unknown => Duration::from_secs(15),
            StorageClass::LocalHdd | StorageClass::Removable => Duration::from_secs(30),
            StorageClass::Network => Duration::from_secs(60),
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            StorageClass::LocalSsd => "local-ssd",
            StorageClass::Unknown => "unknown",
            StorageClass::LocalHdd => "local-hdd",
            StorageClass::Removable => "removable",
            StorageClass::Network => "network",
        }
    }
}

/// 曲库存储分类结果。`all_reachable = false` 时调用方可保留上一次的较慢档位，
/// 避免离线网络盘在重新分类时被降级回较快轮询。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StorageProfile {
    pub class: StorageClass,
    pub all_reachable: bool,
}

/// 多档位合并：返回最慢（枚举值最大）的一档；空集合返回 `None`。
pub fn worst_storage_class<I>(classes: I) -> Option<StorageClass>
where
    I: IntoIterator<Item = StorageClass>,
{
    classes.into_iter().max()
}

fn library_storage_roots(primary: &Path, secondary_targets: &[PathBuf]) -> Vec<PathBuf> {
    let mut roots = Vec::with_capacity(1 + secondary_targets.len());
    roots.push(primary.to_path_buf());
    for target in secondary_targets {
        if !roots.contains(target) {
            roots.push(target.clone());
        }
    }
    roots
}

/// 分类主目录与副文件夹目标目录：任意一个根不可达都会标记 `all_reachable = false`
/// 并按 `Unknown` 计入（至少全局基线 30 分钟轮询，离线路径不被反复触碰）。
pub fn classify_library_storage(primary: &Path, secondary_targets: &[PathBuf]) -> StorageProfile {
    let mut all_reachable = true;
    let classes = library_storage_roots(primary, secondary_targets)
        .into_iter()
        .map(|root| {
            if root.is_dir() {
                classify_root_storage(&root)
            } else {
                all_reachable = false;
                // 不可达的根按 Unknown 参与取最慢档，但不得把已识别出的网络盘/HDD
                // 等更慢档位降级
                StorageClass::Unknown
            }
        });
    StorageProfile {
        class: worst_storage_class(classes).unwrap_or(StorageClass::Unknown),
        all_reachable,
    }
}

/// 不可达/分类失败时保留上一次较慢档位，只在当前结果完全可达时接受新分类。
pub fn preserve_previous_on_unreachable(
    previous: Option<StorageClass>,
    current: StorageProfile,
) -> StorageProfile {
    if current.all_reachable {
        return current;
    }
    match previous {
        Some(prev) => StorageProfile {
            class: current.class.max(prev),
            all_reachable: false,
        },
        None => current,
    }
}

fn classify_root_storage(root: &Path) -> StorageClass {
    if path_is_network_path(root) {
        return StorageClass::Network;
    }
    let (_fs_type, is_network) = crate::path_validator::probe_filesystem_kind(root);
    if is_network {
        return StorageClass::Network;
    }
    platform_storage_class(root).unwrap_or(StorageClass::Unknown)
}

#[cfg(windows)]
fn path_is_network_path(root: &Path) -> bool {
    use std::path::{Component, Prefix};
    matches!(
        root.components().next(),
        Some(Component::Prefix(prefix))
            if matches!(prefix.kind(), Prefix::UNC(..) | Prefix::VerbatimUNC(..))
    )
}

#[cfg(not(windows))]
fn path_is_network_path(_root: &Path) -> bool {
    false
}

#[cfg(target_os = "macos")]
fn platform_storage_class(root: &Path) -> Option<StorageClass> {
    detect_macos_storage_class(root)
}

#[cfg(windows)]
fn platform_storage_class(root: &Path) -> Option<StorageClass> {
    detect_windows_storage_class(root)
}

#[cfg(not(any(target_os = "macos", windows)))]
fn platform_storage_class(_root: &Path) -> Option<StorageClass> {
    None
}

#[cfg(target_os = "macos")]
fn macos_mount_point(root: &Path) -> Option<PathBuf> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let c_path = CString::new(root.as_os_str().as_bytes()).ok()?;
    let mut stat: libc::statfs = unsafe { std::mem::zeroed() };
    // SAFETY: c_path 是有效 NUL 结尾路径；statfs 成功时填充 stat。
    if unsafe { libc::statfs(c_path.as_ptr(), &mut stat) } != 0 {
        return None;
    }
    let bytes: Vec<u8> = stat
        .f_mntonname
        .iter()
        .take_while(|c| **c != 0)
        .map(|c| *c as u8)
        .collect();
    if bytes.is_empty() {
        return None;
    }
    Some(PathBuf::from(String::from_utf8_lossy(&bytes).to_string()))
}

#[cfg(target_os = "macos")]
fn parse_plist_bool(plist: &str, key: &str) -> Option<bool> {
    let tag = format!("<key>{key}</key>");
    let start = plist.find(&tag)? + tag.len();
    let rest = plist[start..].trim_start();
    if rest.starts_with("<true/>") {
        Some(true)
    } else if rest.starts_with("<false/>") {
        Some(false)
    } else {
        None
    }
}

/// 解析 `diskutil info -plist <mount>` 的关键字段得到存储类型。
///
/// 优先级：外置/可弹出/可移动介质 → `Removable`（外置 SSD/HDD 都按外置盘长间隔）；
/// 内置且 `SolidState=false` → `LocalHdd`；内置且 `SolidState=true` → `LocalSsd`；
/// 关键字段缺失 → `None`（降级为 Unknown，不做激进快轮询）。
#[cfg(target_os = "macos")]
fn parse_macos_diskutil_storage_class(plist: &str) -> Option<StorageClass> {
    let internal = parse_plist_bool(plist, "Internal");
    let ejectable = parse_plist_bool(plist, "Ejectable").unwrap_or(false);
    let removable_media = parse_plist_bool(plist, "RemovableMedia").unwrap_or(false);
    let removable_or_external =
        parse_plist_bool(plist, "RemovableMediaOrExternalDevice").unwrap_or(false);
    if ejectable || removable_media || removable_or_external || internal == Some(false) {
        return Some(StorageClass::Removable);
    }
    match parse_plist_bool(plist, "SolidState")? {
        true => Some(StorageClass::LocalSsd),
        false => Some(StorageClass::LocalHdd),
    }
}

#[cfg(target_os = "macos")]
fn detect_macos_storage_class(root: &Path) -> Option<StorageClass> {
    let mount_point = macos_mount_point(root)?;
    let output = std::process::Command::new("/usr/sbin/diskutil")
        .args(["info", "-plist"])
        .arg(&mount_point)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let xml = String::from_utf8_lossy(&output.stdout);
    parse_macos_diskutil_storage_class(&xml)
}

#[cfg(windows)]
fn detect_windows_storage_class(root: &Path) -> Option<StorageClass> {
    use std::path::{Component, Prefix};
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDriveTypeW(lp_root_path_name: *const u16) -> u32;
    }
    let Some(Component::Prefix(prefix)) = root.components().next() else {
        return None;
    };
    let letter = match prefix.kind() {
        Prefix::UNC(..) | Prefix::VerbatimUNC(..) => return Some(StorageClass::Network),
        Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => letter,
        _ => return None,
    };
    let root_path: Vec<u16> = format!("{}:\\", letter as char)
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    // SAFETY: root_path 为 NUL 结尾的驱动器根路径（如 "C:\\"）。
    let drive_type = unsafe { GetDriveTypeW(root_path.as_ptr()) };
    match drive_type {
        2 => Some(StorageClass::Removable),
        4 => Some(StorageClass::Network),
        3 => query_windows_fixed_drive_seek_penalty(letter),
        _ => None,
    }
}

/// 固定盘用 IOCTL_STORAGE_QUERY_PROPERTY(StorageDeviceSeekPenaltyProperty) 判断
/// SSD（无寻道惩罚）/ HDD（有寻道惩罚）；打开设备或 IOCTL 失败时返回 `None`
/// （降级 Unknown，不阻塞降频策略）。
#[cfg(windows)]
fn query_windows_fixed_drive_seek_penalty(letter: u8) -> Option<StorageClass> {
    use std::ffi::c_void;
    #[repr(C)]
    struct StoragePropertyQuery {
        property_id: u32,
        query_type: u32,
        additional_parameters: [u8; 1],
    }
    #[repr(C)]
    struct DeviceSeekPenaltyDescriptor {
        version: u32,
        size: u32,
        incurs_seek_penalty: u8,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateFileW(
            lp_file_name: *const u16,
            desired_access: u32,
            share_mode: u32,
            security_attributes: *mut c_void,
            creation_disposition: u32,
            flags_and_attributes: u32,
            template_file: *mut c_void,
        ) -> *mut c_void;
        fn DeviceIoControl(
            device: *mut c_void,
            io_control_code: u32,
            in_buffer: *mut c_void,
            in_buffer_size: u32,
            out_buffer: *mut c_void,
            out_buffer_size: u32,
            bytes_returned: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
        fn CloseHandle(object: *mut c_void) -> i32;
    }
    const INVALID_HANDLE_VALUE: *mut c_void = -1isize as *mut c_void;
    const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;
    const STORAGE_DEVICE_SEEK_PENALTY_PROPERTY: u32 = 7;

    let device_path: Vec<u16> = format!("\\\\.\\{}:", letter as char)
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    // SAFETY: device_path 为 NUL 结尾的 `\\.\X:` 设备路径；失败返回 INVALID_HANDLE_VALUE。
    let handle = unsafe {
        CreateFileW(
            device_path.as_ptr(),
            0,
            0x0000_0003, // FILE_SHARE_READ | FILE_SHARE_WRITE
            std::ptr::null_mut(),
            3, // OPEN_EXISTING
            0,
            std::ptr::null_mut(),
        )
    };
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        return None;
    }
    let query = StoragePropertyQuery {
        property_id: STORAGE_DEVICE_SEEK_PENALTY_PROPERTY,
        query_type: 0, // PropertyStandardQuery
        additional_parameters: [0],
    };
    // SAFETY: 输出缓冲区为 POD 零初始化结构。
    let mut descriptor: DeviceSeekPenaltyDescriptor = unsafe { std::mem::zeroed() };
    let mut returned: u32 = 0;
    // SAFETY: 句柄有效，输入/输出指针与长度均匹配。
    let ok = unsafe {
        DeviceIoControl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            &query as *const _ as *mut c_void,
            std::mem::size_of::<StoragePropertyQuery>() as u32,
            &mut descriptor as *mut _ as *mut c_void,
            std::mem::size_of::<DeviceSeekPenaltyDescriptor>() as u32,
            &mut returned,
            std::ptr::null_mut(),
        )
    };
    // SAFETY: handle 由 CreateFileW 返回且尚未关闭。
    unsafe {
        CloseHandle(handle);
    }
    if ok == 0 || returned < 9 {
        return None;
    }
    Some(if descriptor.incurs_seek_penalty != 0 {
        StorageClass::LocalHdd
    } else {
        StorageClass::LocalSsd
    })
}

#[derive(Clone)]
pub struct FolderWatcherState {
    enabled: Arc<AtomicBool>,
    notify: Arc<Notify>,
    /// 启动自动扫描是否已经结束（成功、失败或因目录未挂载跳过都会置位）。
    startup_scan_completed: Arc<AtomicBool>,
    /// 启动自动扫描是否成功；只有成功时 watcher 首轮可达才可直接建立 baseline。
    startup_scan_succeeded: Arc<AtomicBool>,
}

impl FolderWatcherState {
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled: Arc::new(AtomicBool::new(enabled)),
            notify: Arc::new(Notify::new()),
            startup_scan_completed: Arc::new(AtomicBool::new(false)),
            startup_scan_succeeded: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn enabled(&self) -> bool {
        self.enabled.load(Ordering::SeqCst)
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::SeqCst);
        self.notify.notify_one();
    }

    /// 由 `main.rs` 的启动自动扫描任务在全部出口调用。
    ///
    /// 先写成功标记再写完成标记（SeqCst），watcher 看到 `completed=true` 后
    /// 读取到的 `succeeded` 一定是本次启动扫描的结果。
    pub fn mark_startup_scan_completed(&self, succeeded: bool) {
        self.startup_scan_succeeded
            .store(succeeded, Ordering::SeqCst);
        self.startup_scan_completed.store(true, Ordering::SeqCst);
        self.notify.notify_one();
    }

    fn startup_scan_completed(&self) -> bool {
        self.startup_scan_completed.load(Ordering::SeqCst)
    }

    fn startup_scan_succeeded(&self) -> bool {
        self.startup_scan_succeeded.load(Ordering::SeqCst)
    }
}

/// 计算曲库的目录指纹。遍历失败（目录暂时不可达）时忽略该条目。
///
/// 只哈希目录路径与目录 mtime，不 stat 音频文件：已有文件原地改写内容/大小不会
/// 改变目录 mtime，指纹保持不变（策略结论见模块文档 #231）。
pub fn compute_folder_fingerprint(primary: &Path, secondary_targets: &[PathBuf]) -> u64 {
    let mut hasher = DefaultHasher::new();
    let mut roots: Vec<PathBuf> = Vec::with_capacity(1 + secondary_targets.len());
    roots.push(primary.to_path_buf());
    roots.extend(secondary_targets.iter().cloned());

    for root in roots {
        if !root.is_dir() {
            continue;
        }
        // 不跟随符号链接：主目录下的副文件夹链接指向 secondary_targets，
        // 后者会被单独遍历，避免同一批目录被计算两次。
        // walkdir 3 默认不限制打开目录句柄数；macOS 默认 256 fd 软限制下，
        // 极深目录可能触发 EMFILE，限制同时打开的目录层级上限。
        let walker = WalkDir::new(&root)
            .follow_links(false)
            .max_open(32)
            .into_iter()
            .filter_entry(|entry| {
                !(entry.file_type().is_dir()
                    && matches!(entry.file_name().to_str(), Some(".jlocal")))
            });
        for entry in walker.flatten() {
            if !entry.file_type().is_dir() {
                continue;
            }
            entry.path().hash(&mut hasher);
            // walkdir 在 Windows 上返回枚举目录时的缓存元数据，刚创建/写入子项后
            // 目录 mtime 可能仍是旧值；直接 stat 路径取最新状态（不跟随符号链接）。
            if let Ok(meta) = std::fs::symlink_metadata(entry.path()) {
                if let Ok(modified) = meta.modified() {
                    modified
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_nanos()
                        .hash(&mut hasher);
                }
            }
        }
    }

    hasher.finish()
}

async fn compute_fingerprint_with_timeout(
    primary: String,
    targets: Vec<PathBuf>,
    timeout: Duration,
) -> Option<u64> {
    match tokio::time::timeout(
        timeout,
        tokio::task::spawn_blocking(move || {
            compute_folder_fingerprint(Path::new(&primary), &targets)
        }),
    )
    .await
    {
        Ok(Ok(hash)) => Some(hash),
        _ => None,
    }
}

async fn path_is_dir_with_timeout(path: &Path, timeout: Duration) -> bool {
    let path = path.to_path_buf();
    matches!(
        tokio::time::timeout(timeout, tokio::task::spawn_blocking(move || path.is_dir()),).await,
        Ok(Ok(true))
    )
}

#[derive(Debug, Clone)]
struct StorageCache {
    roots: Vec<PathBuf>,
    profile: StorageProfile,
    checked_at: Instant,
}

fn storage_cache_needs_refresh(
    cache: &Option<StorageCache>,
    roots: &[PathBuf],
    now: Instant,
) -> bool {
    let Some(cache) = cache else {
        return true;
    };
    if cache.roots != roots {
        return true;
    }
    let ttl = if cache.profile.all_reachable && cache.profile.class != StorageClass::Unknown {
        STORAGE_RECLASSIFY_TTL
    } else {
        // 不可达/未识别时在下一次轮询重试分类，挂载恢复/卷变慢能升级到正确档位
        StorageClass::Unknown.poll_interval()
    };
    now.saturating_duration_since(cache.checked_at) >= ttl
}

async fn classify_storage_with_timeout(
    primary: String,
    targets: Vec<PathBuf>,
    previous: Option<StorageClass>,
) -> StorageProfile {
    let timeout = crate::path_validator::library_probe_timeout();
    let current = match tokio::time::timeout(
        timeout,
        tokio::task::spawn_blocking(move || {
            classify_library_storage(Path::new(&primary), &targets)
        }),
    )
    .await
    {
        Ok(Ok(profile)) => profile,
        _ => StorageProfile {
            class: StorageClass::Unknown,
            all_reachable: false,
        },
    };
    preserve_previous_on_unreachable(previous, current)
}

async fn wait_or_notify(notify: &Notify, delay: Duration) {
    tokio::select! {
        _ = tokio::time::sleep(delay) => {}
        _ = notify.notified() => {}
    }
}

/// 单次指纹观察后的纯决策结果，便于用单元测试锁定 baseline 状态机。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WatchDecision {
    /// 与已提交 baseline 相同，不扫描。
    Unchanged,
    /// 没有 baseline，但启动自动扫描已经成功：直接接受当前指纹为 baseline。
    EstablishBaseline(u64),
    /// 没有 baseline 且启动自动扫描未成功/未执行：首轮可达必须扫描，成功后才写 baseline。
    InitialScan(u64),
    /// 指纹偏离已提交 baseline：先 debounce 确认稳定，稳定后再扫描。
    Debounce(u64),
}

/// `folder_watch` 的 baseline 状态机。
///
/// 关键不变量：
/// - `has_baseline` 只在启动扫描已成功（无变化建立）或一次真实扫描成功后置位；
/// - `needs_initial_scan` 为真时，首轮可达必须先执行扫描，失败不得清除该标记；
/// - 指纹变化/扫描失败/ debounce 不稳定都不得提前推进 `baseline`。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct WatchBaseline {
    has_baseline: bool,
    baseline: u64,
    needs_initial_scan: bool,
}

impl WatchBaseline {
    fn new(needs_initial_scan: bool) -> Self {
        Self {
            has_baseline: false,
            baseline: 0,
            needs_initial_scan,
        }
    }

    fn decide(&self, fingerprint: u64) -> WatchDecision {
        if !self.has_baseline {
            if self.needs_initial_scan {
                WatchDecision::InitialScan(fingerprint)
            } else {
                WatchDecision::EstablishBaseline(fingerprint)
            }
        } else if fingerprint != self.baseline {
            WatchDecision::Debounce(fingerprint)
        } else {
            WatchDecision::Unchanged
        }
    }

    fn record_scan_success(&mut self, fingerprint: u64) {
        self.has_baseline = true;
        self.baseline = fingerprint;
        self.needs_initial_scan = false;
    }

    fn adopt_baseline_without_scan(&mut self, fingerprint: u64) {
        debug_assert!(
            !self.needs_initial_scan,
            "未成功完成启动扫描时不得跳过首轮扫描"
        );
        self.has_baseline = true;
        self.baseline = fingerprint;
        self.needs_initial_scan = false;
    }

    fn reset(&mut self, needs_initial_scan: bool) {
        *self = Self::new(needs_initial_scan);
    }
}

pub fn spawn(app_handle: AppHandle, db: Database, state: FolderWatcherState) {
    tauri::async_runtime::spawn(async move {
        run_loop(app_handle, db, state).await;
    });
}

async fn run_loop(app_handle: AppHandle, db: Database, state: FolderWatcherState) {
    let mut baseline_state = WatchBaseline::new(true);
    let mut startup_state_applied = false;
    let mut scan_retry_delay = SCAN_RETRY_DELAY;
    let mut storage_cache: Option<StorageCache> = None;
    let mut last_interval = StorageClass::Unknown.poll_interval();
    let mut last_class: Option<StorageClass> = None;

    loop {
        if !state.enabled() {
            baseline_state.reset(!state.startup_scan_succeeded());
            storage_cache = None;
            last_class = None;
            last_interval = StorageClass::Unknown.poll_interval();
            state.notify.notified().await;
            continue;
        }

        // 启动自动扫描与 watcher 并发启动：必须先等结果，避免 watcher 在启动扫描
        // 进行中抢先建立 baseline/重复扫描；若启动扫描被跳过或失败，首轮可达要补扫。
        if !state.startup_scan_completed() {
            debug!("Folder watcher: waiting for startup scan result before establishing baseline");
            state.notify.notified().await;
            continue;
        }
        if !startup_state_applied {
            baseline_state.reset(!state.startup_scan_succeeded());
            startup_state_applied = true;
        }

        let (primary, targets) =
            match crate::commands::common::get_music_folder_and_targets(&db).await {
                Ok(pair) => pair,
                Err(e) => {
                    debug!("Folder watcher: music folder unavailable ({e})");
                    wait_or_notify(&state.notify, last_interval).await;
                    continue;
                }
            };

        let roots = library_storage_roots(Path::new(&primary), &targets);
        let now = Instant::now();
        if storage_cache_needs_refresh(&storage_cache, &roots, now) {
            let previous = storage_cache
                .as_ref()
                .filter(|cache| cache.roots == roots)
                .map(|cache| cache.profile.class);
            let profile =
                classify_storage_with_timeout(primary.clone(), targets.clone(), previous).await;
            if last_class != Some(profile.class) {
                info!(
                    "Folder watcher storage class: {} ({}, all_reachable={}), poll every {}s",
                    profile.class.label(),
                    roots
                        .iter()
                        .map(|root| root.to_string_lossy().to_string())
                        .collect::<Vec<_>>()
                        .join(", "),
                    profile.all_reachable,
                    profile.class.poll_interval().as_secs()
                );
                last_class = Some(profile.class);
            }
            storage_cache = Some(StorageCache {
                roots,
                profile,
                checked_at: now,
            });
        }

        let class = storage_cache
            .as_ref()
            .map(|cache| cache.profile.class)
            .unwrap_or(StorageClass::Unknown);
        let interval = class.poll_interval();
        last_interval = interval;

        let probe_timeout = crate::path_validator::library_probe_timeout();
        if !path_is_dir_with_timeout(Path::new(&primary), probe_timeout).await {
            debug!("Folder watcher: music folder not reachable: {primary}");
            wait_or_notify(&state.notify, interval).await;
            continue;
        }

        let Some(fingerprint) = compute_fingerprint_with_timeout(
            primary.clone(),
            targets.clone(),
            class.fingerprint_timeout(),
        )
        .await
        else {
            debug!("Folder watcher: fingerprint timed out or aborted for {primary}");
            wait_or_notify(&state.notify, interval).await;
            continue;
        };

        let scan_fingerprint = match baseline_state.decide(fingerprint) {
            WatchDecision::Unchanged => {
                wait_or_notify(&state.notify, interval).await;
                continue;
            }
            WatchDecision::EstablishBaseline(fp) => {
                // 启动自动扫描已成功，当前指纹就是扫描后的库状态，直接接受为基线。
                baseline_state.adopt_baseline_without_scan(fp);
                debug!("Folder watcher baseline established after startup scan: {primary}");
                wait_or_notify(&state.notify, interval).await;
                continue;
            }
            WatchDecision::InitialScan(fp) => {
                info!("Folder watcher initial scan required for {primary}");
                fp
            }
            WatchDecision::Debounce(fp) => {
                // debounce：等待文件复制/移动稳定后再确认一次
                wait_or_notify(&state.notify, DEBOUNCE_DELAY).await;
                if !state.enabled() {
                    baseline_state.reset(!state.startup_scan_succeeded());
                    continue;
                }
                let after = compute_fingerprint_with_timeout(
                    primary.clone(),
                    targets.clone(),
                    class.fingerprint_timeout(),
                )
                .await;
                match after {
                    Some(after) if after == fp => fp,
                    Some(_) => {
                        // 仍在变化：保留旧 baseline，短延迟后重新观察；绝不写 baseline=after。
                        debug!(
                            "Folder watcher fingerprint still changing after debounce; preserving baseline for {primary}"
                        );
                        wait_or_notify(&state.notify, DEBOUNCE_RETRY_DELAY).await;
                        continue;
                    }
                    None => {
                        debug!("Folder watcher debounce fingerprint timed out for {primary}");
                        wait_or_notify(&state.notify, interval).await;
                        continue;
                    }
                }
            }
        };

        info!("Folder watcher scanning {primary}");
        match scanner::scan_and_persist(&db, &primary, CleanupScope::Global, &app_handle).await {
            Ok(summary) => {
                // 仅真实扫描成功后才提交新 baseline；扫描期间目录再变化会在下轮被指纹发现。
                baseline_state.record_scan_success(scan_fingerprint);
                scan_retry_delay = SCAN_RETRY_DELAY;
                info!(
                    "Folder watcher rescan complete: saved={} skipped={}",
                    summary.saved, summary.skipped
                );
                let _ = app_handle.emit(
                    "folder_watch_scan",
                    serde_json::json!({
                        "saved": summary.saved,
                        "skipped": summary.skipped,
                        "normal": summary.normal,
                        "encrypted": summary.encrypted,
                    }),
                );
                wait_or_notify(&state.notify, interval).await;
                continue;
            }
            Err(e) => {
                // 扫描失败不推进 baseline：下轮仍会判定为未初始化/指纹变化并重试。
                // 短退避指数增长（上限为当前轮询档位），避免慢盘/空挂载点持续失败时高频重试。
                warn!("Folder watcher rescan failed: {e}");
                wait_or_notify(&state.notify, scan_retry_delay).await;
                scan_retry_delay = scan_retry_delay.saturating_mul(2).min(interval);
                continue;
            }
        }
    }
}

/// 设置键名（供命令层读写 DB）
pub const FOLDER_WATCH_SETTING_KEY: &str = PRIMARY_SETTING_KEY;

/// 启动时读取已保存的监听开关（DB 读取失败按关闭处理）
pub async fn load_initial_enabled(db: &Database) -> bool {
    matches!(
        db.get_setting(FOLDER_WATCH_SETTING_KEY).await,
        Ok(Some(value)) if value == "true" || value == "1"
    )
}

/// 命令层统一入口：持久化设置、更新运行状态并唤醒监听循环。
pub async fn set_enabled(
    db: &Database,
    state: &FolderWatcherState,
    enabled: bool,
) -> Result<(), String> {
    db.set_setting(
        FOLDER_WATCH_SETTING_KEY,
        if enabled { "true" } else { "false" },
    )
    .await
    .map_err(|e| format!("保存文件夹监听设置失败: {e}"))?;
    state.set_enabled(enabled);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn fingerprint_changes_when_directory_structure_changes() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.mp3"), b"1").unwrap();
        let fp1 = compute_folder_fingerprint(root, &[]);

        std::fs::create_dir(root.join("NewAlbum")).unwrap();
        let fp2 = compute_folder_fingerprint(root, &[]);
        assert_ne!(fp1, fp2);

        std::fs::write(root.join("NewAlbum").join("b.mp3"), b"2").unwrap();
        let fp3 = compute_folder_fingerprint(root, &[]);
        assert_ne!(fp2, fp3);
        assert_eq!(fp3, compute_folder_fingerprint(root, &[]));
    }

    #[test]
    fn fingerprint_includes_secondary_targets() {
        let root = TempDir::new().unwrap();
        let secondary = TempDir::new().unwrap();
        let fp1 = compute_folder_fingerprint(root.path(), &[secondary.path().to_path_buf()]);
        std::fs::create_dir(secondary.path().join("Sub")).unwrap();
        let fp2 = compute_folder_fingerprint(root.path(), &[secondary.path().to_path_buf()]);
        assert_ne!(fp1, fp2);
    }

    /// #231 策略守护：只按目录 mtime 指纹，已有文件原地改写内容/大小不会触发重扫。
    #[test]
    fn fingerprint_ignores_in_place_file_content_edit() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        let file = root.join("song.mp3");
        std::fs::write(&file, b"original").unwrap();
        let fp1 = compute_folder_fingerprint(root, &[]);

        std::thread::sleep(Duration::from_millis(20));
        std::fs::write(&file, b"rewritten content with different length").unwrap();
        let fp2 = compute_folder_fingerprint(root, &[]);
        assert_eq!(
            fp1, fp2,
            "原地修改已有文件不应改变目录指纹（策略取舍：需手动刷新/重启扫描感知）"
        );
    }

    /// #231 守护：新增、重命名、删除文件属于目录项变化，目录 mtime/集合变化必须触发重扫。
    #[test]
    fn fingerprint_changes_on_file_rename_and_removal() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.mp3"), b"a").unwrap();
        std::fs::write(root.join("b.mp3"), b"b").unwrap();
        let fp1 = compute_folder_fingerprint(root, &[]);

        std::thread::sleep(Duration::from_millis(20));
        std::fs::rename(root.join("a.mp3"), root.join("renamed.mp3")).unwrap();
        let fp2 = compute_folder_fingerprint(root, &[]);
        assert_ne!(fp1, fp2, "重命名文件应改变父目录 mtime");

        std::thread::sleep(Duration::from_millis(20));
        std::fs::remove_file(root.join("b.mp3")).unwrap();
        let fp3 = compute_folder_fingerprint(root, &[]);
        assert_ne!(fp2, fp3, "删除文件应改变父目录 mtime");
    }

    /// #254 降频策略：存储越慢轮询间隔越长，多根取最慢档位，超时上限随档位放宽。
    #[test]
    fn storage_class_poll_intervals_are_tiered() {
        assert_eq!(StorageClass::LocalSsd.poll_interval(), POLL_INTERVAL);
        assert_eq!(StorageClass::Unknown.poll_interval(), UNKNOWN_POLL_INTERVAL);
        assert_eq!(StorageClass::LocalHdd.poll_interval(), HDD_POLL_INTERVAL);
        assert_eq!(
            StorageClass::Removable.poll_interval(),
            REMOVABLE_POLL_INTERVAL
        );
        assert_eq!(StorageClass::Network.poll_interval(), NETWORK_POLL_INTERVAL);

        assert_eq!(
            POLL_INTERVAL,
            Duration::from_secs(30 * 60),
            "全局基线必须是每 30 分钟，不再保留默认每 10 秒轮询"
        );
        assert!(UNKNOWN_POLL_INTERVAL >= POLL_INTERVAL);
        assert!(HDD_POLL_INTERVAL > POLL_INTERVAL);
        assert!(UNKNOWN_POLL_INTERVAL < HDD_POLL_INTERVAL);
        assert!(HDD_POLL_INTERVAL < REMOVABLE_POLL_INTERVAL);
        assert!(REMOVABLE_POLL_INTERVAL < NETWORK_POLL_INTERVAL);
        assert!(
            NETWORK_POLL_INTERVAL >= POLL_INTERVAL * 4,
            "网络盘在 30 分钟基线上继续降频，避免定时全树 WalkDir/stat"
        );

        assert_eq!(
            worst_storage_class([StorageClass::LocalSsd, StorageClass::Network]),
            Some(StorageClass::Network)
        );
        assert_eq!(
            worst_storage_class([
                StorageClass::LocalSsd,
                StorageClass::LocalHdd,
                StorageClass::Removable
            ]),
            Some(StorageClass::Removable),
            "主目录 SSD + 可移动副文件夹时必须按最慢的可移动盘间隔"
        );
        assert_eq!(
            worst_storage_class([StorageClass::Unknown, StorageClass::Network]),
            Some(StorageClass::Network),
            "Unknown 与已识别的网络盘/HDD 合并时取更慢档位"
        );
        assert_eq!(worst_storage_class([]), None);

        assert!(
            StorageClass::Network.fingerprint_timeout()
                > StorageClass::LocalSsd.fingerprint_timeout()
        );
        assert!(StorageClass::LocalHdd.fingerprint_timeout() > Duration::ZERO);
    }

    #[test]
    fn unreachable_classification_preserves_previous_slow_profile() {
        let unreachable_unknown = StorageProfile {
            class: StorageClass::Unknown,
            all_reachable: false,
        };
        let preserved =
            preserve_previous_on_unreachable(Some(StorageClass::Network), unreachable_unknown);
        assert_eq!(
            preserved,
            StorageProfile {
                class: StorageClass::Network,
                all_reachable: false
            },
            "离线网络盘重新分类失败时不能从 240 分钟降级回 30 分钟基线"
        );

        let reachable_ssd = StorageProfile {
            class: StorageClass::LocalSsd,
            all_reachable: true,
        };
        assert_eq!(
            preserve_previous_on_unreachable(Some(StorageClass::Network), reachable_ssd),
            reachable_ssd,
            "根全部可达时接受新分类"
        );

        assert_eq!(
            preserve_previous_on_unreachable(None, unreachable_unknown),
            unreachable_unknown,
            "首次分类不可达且无历史档位时保持 Unknown（30 分钟基线）"
        );
    }

    #[test]
    fn storage_cache_refreshes_on_root_change_ttl_or_unreachable() {
        // 用未来时间点模拟经过时长，避免 `Instant::now() - 6h` 在系统启动不足 6 小时的机器上下溢
        let checked_at = Instant::now();
        let roots = vec![PathBuf::from("/library")];
        let reachable = StorageCache {
            roots: roots.clone(),
            profile: StorageProfile {
                class: StorageClass::LocalSsd,
                all_reachable: true,
            },
            checked_at,
        };
        let before_ttl = checked_at + Duration::from_secs(6 * 3600 - 1);
        assert!(!storage_cache_needs_refresh(
            &Some(reachable.clone()),
            &roots,
            before_ttl
        ));
        assert!(storage_cache_needs_refresh(
            &Some(reachable.clone()),
            &[PathBuf::from("/other")],
            before_ttl
        ));
        let after_ttl = checked_at + Duration::from_secs(6 * 3600 + 1);
        assert!(storage_cache_needs_refresh(
            &Some(reachable.clone()),
            &roots,
            after_ttl
        ));

        let unreachable = StorageCache {
            roots: roots.clone(),
            profile: StorageProfile {
                class: StorageClass::Network,
                all_reachable: false,
            },
            checked_at,
        };
        let retry_at = checked_at + Duration::from_secs(30 * 60 + 1);
        assert!(
            storage_cache_needs_refresh(&Some(unreachable), &roots, retry_at),
            "不可达时在下一次轮询（30 分钟基线）重试分类，挂载恢复后可升级"
        );
        assert!(storage_cache_needs_refresh(&None, &roots, checked_at));
    }

    #[test]
    fn missing_root_marks_profile_unreachable_and_at_least_unknown() {
        let dir = TempDir::new().unwrap();
        let reachable = classify_library_storage(dir.path(), &[]);
        assert!(reachable.all_reachable);
        assert_ne!(
            reachable.class,
            StorageClass::Network,
            "本地临时目录不应被识别为网络盘"
        );

        let missing = dir.path().join("not-mounted");
        let profile = classify_library_storage(dir.path(), &[missing]);
        assert!(!profile.all_reachable);
        assert_eq!(profile.class, StorageClass::Unknown);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn parse_macos_diskutil_storage_class_matrix() {
        let internal_ssd = r#"
            <key>Internal</key>
            <true/>
            <key>Ejectable</key>
            <false/>
            <key>RemovableMedia</key>
            <false/>
            <key>SolidState</key>
            <true/>
        "#;
        assert_eq!(
            parse_macos_diskutil_storage_class(internal_ssd),
            Some(StorageClass::LocalSsd)
        );

        let internal_hdd = r#"
            <key>Internal</key>
            <true/>
            <key>Ejectable</key>
            <false/>
            <key>RemovableMedia</key>
            <false/>
            <key>SolidState</key>
            <false/>
        "#;
        assert_eq!(
            parse_macos_diskutil_storage_class(internal_hdd),
            Some(StorageClass::LocalHdd)
        );

        let external_ssd = r#"
            <key>Internal</key>
            <false/>
            <key>Ejectable</key>
            <true/>
            <key>RemovableMedia</key>
            <false/>
            <key>SolidState</key>
            <true/>
        "#;
        assert_eq!(
            parse_macos_diskutil_storage_class(external_ssd),
            Some(StorageClass::Removable),
            "外置盘优先按可移动盘长间隔，即使介质是 SSD"
        );

        let removable_media = r#"
            <key>Internal</key>
            <true/>
            <key>RemovableMedia</key>
            <true/>
            <key>SolidState</key>
            <true/>
        "#;
        assert_eq!(
            parse_macos_diskutil_storage_class(removable_media),
            Some(StorageClass::Removable)
        );

        let missing_solid_state = r#"
            <key>Internal</key>
            <true/>
            <key>Ejectable</key>
            <false/>
        "#;
        assert_eq!(
            parse_macos_diskutil_storage_class(missing_solid_state),
            None,
            "关键字段缺失时降级 Unknown，不误判为 SSD"
        );
        assert_eq!(parse_macos_diskutil_storage_class("not a plist"), None);
    }

    #[test]
    fn watch_baseline_initial_scan_retries_until_success() {
        // 启动根不可达/启动扫描跳过 → 首轮可达必须扫描；扫描失败保持未初始化，
        // 下一轮相同指纹继续重试，直到成功后才接受 baseline。
        let mut state = WatchBaseline::new(true);
        assert_eq!(state.decide(100), WatchDecision::InitialScan(100));
        // 模拟扫描 Err：状态不变，下一轮同一指纹仍要求 InitialScan。
        assert_eq!(state.decide(100), WatchDecision::InitialScan(100));
        state.record_scan_success(100);
        assert_eq!(state.decide(100), WatchDecision::Unchanged);
        assert!(state.has_baseline);
        assert!(!state.needs_initial_scan);
    }

    #[test]
    fn watch_baseline_startup_scan_success_can_establish_without_rescan() {
        let mut state = WatchBaseline::new(false);
        assert_eq!(state.decide(42), WatchDecision::EstablishBaseline(42));
        state.adopt_baseline_without_scan(42);
        assert_eq!(state.decide(42), WatchDecision::Unchanged);
        assert_eq!(state.decide(43), WatchDecision::Debounce(43));
    }

    #[test]
    fn watch_baseline_debounce_unstable_keeps_old_baseline() {
        let mut state = WatchBaseline::new(true);
        state.record_scan_success(1);
        assert_eq!(state.decide(2), WatchDecision::Debounce(2));
        // debounce 第二次指纹变成 3：不能把 baseline 推进到 2 或 3。
        assert_eq!(state.decide(3), WatchDecision::Debounce(3));
        assert_eq!(state.baseline, 1);
        assert_eq!(state.decide(1), WatchDecision::Unchanged);
        // 变化稳定后扫描成功才接受新 baseline。
        state.record_scan_success(3);
        assert_eq!(state.decide(3), WatchDecision::Unchanged);
    }

    #[test]
    fn watch_baseline_scan_failure_keeps_old_baseline_and_retries_same_fingerprint() {
        let mut state = WatchBaseline::new(true);
        state.record_scan_success(10);
        assert_eq!(state.decide(20), WatchDecision::Debounce(20));
        // 模拟 scan_and_persist Err：不调用 record_scan_success，状态不变。
        assert_eq!(state.decide(20), WatchDecision::Debounce(20));
        assert_eq!(state.baseline, 10);
        state.record_scan_success(20);
        assert_eq!(state.decide(20), WatchDecision::Unchanged);
    }

    #[test]
    fn folder_watcher_state_records_startup_scan_result() {
        let state = FolderWatcherState::new(true);
        assert!(!state.startup_scan_completed());
        state.mark_startup_scan_completed(false);
        assert!(state.startup_scan_completed());
        assert!(!state.startup_scan_succeeded());

        let state = FolderWatcherState::new(true);
        state.mark_startup_scan_completed(true);
        assert!(state.startup_scan_completed());
        assert!(state.startup_scan_succeeded());
    }

    #[tokio::test]
    async fn load_initial_enabled_reads_setting() {
        let dir = TempDir::new().unwrap();
        let db = Database::new_test(&dir.path().join("test.db"))
            .await
            .unwrap();
        assert!(!load_initial_enabled(&db).await);
        db.set_setting(FOLDER_WATCH_SETTING_KEY, "true")
            .await
            .unwrap();
        assert!(load_initial_enabled(&db).await);
    }
}
