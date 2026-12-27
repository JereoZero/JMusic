//! Windows 开发/测试构建的启动隔离与启动失败诊断。
//!
//! 背景：正式安装版与开发/测试构建共用 `com.jlocalmusic.app` 时，会同时占用
//! Windows 上默认的 WebView2 数据目录（`%LOCALAPPDATA%\<identifier>\EBWebView`）和
//! 单实例锁。残留的开发版进程没有主窗口时，正式版启动会因 WebView2 数据目录
//! 被占用而直接 panic（`0x800700AA / 请求的资源在使用中`）。
//!
//! 策略（仅 Windows 生效）：
//! - 正式版：行为不变，继续使用 `tauri-plugin-single-instance` 与默认数据目录。
//! - 开发版（target/debug、target/release 或 debug 构建）：使用 `<identifier>-dev`
//!   作为 WebView2 数据目录与单实例锁命名空间。
//! - 测试版（`VITE_TEST_BUILD_NUMBER` / `JLOCAL_BUILD_CHANNEL=test`）：使用
//!   `<identifier>-test`。
//! - 只覆盖 Tauri 的 `local_data` 目录；`app_data`（曲库指针、Agent 控制运行文件）
//!   保持共享，保证开发/测试版本仍能直接打开用户的真实曲库。
//! - 正式版启动前会识别并结束“修复前编译的旧开发/测试进程”：这些旧二进制没有隔离逻辑，
//!   仍占着正式版的 WebView2 数据目录和单实例锁；新版开发/测试进程已使用独立锁与目录，
//!   不会被清理，可与正式版共存。
//! - `.build()` 失败时写日志并弹出可读错误对话框，避免只有静默 panic。

// 该模块仅在 Windows 启动路径调用；非 Windows 构建保留单元测试覆盖，不参与运行时。
#![cfg_attr(not(target_os = "windows"), allow(dead_code))]

use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartupChannel {
    Official,
    Dev,
    Test,
}

impl StartupChannel {
    pub fn detect() -> Self {
        Self::detect_with(
            option_env!("JLOCAL_BUILD_CHANNEL"),
            cfg!(debug_assertions),
            std::env::current_exe().ok().as_deref(),
        )
    }

    fn detect_with(
        build_channel: Option<&str>,
        debug_build: bool,
        exe_path: Option<&Path>,
    ) -> Self {
        if matches!(build_channel, Some("test")) {
            return Self::Test;
        }
        if matches!(build_channel, Some("dev")) || debug_build {
            return Self::Dev;
        }
        if exe_path.is_some_and(exe_path_is_workspace_target) {
            return Self::Dev;
        }
        Self::Official
    }

    pub fn suffix(self) -> Option<&'static str> {
        match self {
            Self::Official => None,
            Self::Dev => Some("dev"),
            Self::Test => Some("test"),
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Official => "正式版",
            Self::Dev => "开发版",
            Self::Test => "测试版",
        }
    }

    pub fn is_isolated(self) -> bool {
        self != Self::Official
    }
}

/// 判断可执行文件是否位于仓库的 `target/debug` 或 `target/release` 下。
/// 用于捕获直接用 `cargo build --release` / `cargo run --release` 启动、但没有走
/// `windows-fast-build.ps1 -TestBuild` 标记的开发产物。
fn exe_path_is_workspace_target(path: &Path) -> bool {
    // 同时按 `/` 与 `\` 切分：Windows 产物路径在非 Windows 的单元测试里也按同一规则识别。
    let mut previous_is_target = false;
    for segment in path
        .to_string_lossy()
        .split(['/', '\\'])
        .filter(|segment| !segment.is_empty())
    {
        if previous_is_target
            && (segment.eq_ignore_ascii_case("debug") || segment.eq_ignore_ascii_case("release"))
        {
            return true;
        }
        previous_is_target = segment.eq_ignore_ascii_case("target");
    }
    false
}

/// 判断可执行文件是否是“修复前编译、没有启动隔离”的开发/测试产物。
///
/// 匹配规则只针对开发/测试产物，避免误伤正式安装版
/// （`%LOCALAPPDATA%\JlocalMusic\jlocal.exe`）：
/// - 位于工作区 `target/debug` 或 `target/release` 下的构建；
/// - 按测试包命名约定生成、文件名包含「测试版」或「绿色版」的 JlocalMusic 可执行文件。
pub fn is_legacy_unisolated_dev_test_path(path: &Path) -> bool {
    if exe_path_is_workspace_target(path) {
        return true;
    }
    // 与 exe_path_is_workspace_target 一致，按 Windows / Unix 两种分隔符取文件名。
    let raw_path = path.to_string_lossy();
    let file_name = raw_path.rsplit(['/', '\\']).next().unwrap_or_default();
    let lower = file_name.to_ascii_lowercase();
    let looks_like_app = lower.starts_with("jlocalmusic") || lower == "jlocal.exe";
    if !looks_like_app {
        return false;
    }
    file_name.contains("测试版") || file_name.contains("绿色版")
}

/// 根据候选进程的顶层窗口类名，判断是否应跳过旧版清理。
///
/// - 新版开发/测试进程会创建 `<identifier>-dev-sic` / `<identifier>-test-sic` 隐藏窗口，
///   说明它已使用独立锁与数据目录，不能结束；
/// - 若进程占用的是另一个产品标识（例如标准版启动时遇到 Pro 旧构建的
///   `com.jlocalmusic.pro-sic`），它与当前正式版不冲突，也不能结束。
pub fn should_skip_legacy_cleanup(classes: &[String], identifier: &str) -> bool {
    if classes
        .iter()
        .any(|class| class.ends_with("-dev-sic") || class.ends_with("-test-sic"))
    {
        return true;
    }
    classes.iter().any(|class| {
        class
            .strip_suffix("-sic")
            .is_some_and(|class_identifier| !class_identifier.eq_ignore_ascii_case(identifier))
    })
}

/// 隔离后的 WebView2 / local_data 目录：`%LOCALAPPDATA%\<identifier>-{dev|test}`。
/// 正式版返回 `None`。
pub fn isolated_local_data_dir(channel: StartupChannel, identifier: &str) -> Option<PathBuf> {
    let suffix = channel.suffix()?;
    let base =
        dirs::data_local_dir().or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from))?;
    Some(base.join(format!("{identifier}-{suffix}")))
}

/// 为开发/测试构建设置 Tauri 的 `local_data` 覆盖（Windows 下同时是默认 WebView2
/// 数据目录），并在成功启用隔离时返回隔离目录路径。
pub fn apply_startup_context<R: tauri::Runtime>(
    context: &mut tauri::Context<R>,
    channel: StartupChannel,
) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if !channel.is_isolated() {
            return None;
        }
        let identifier = context.config().identifier.clone();
        let dir = isolated_local_data_dir(channel, &identifier)?;
        let overrides = tauri::utils::config::AppDirectoryOverrides {
            local_data: Some(dir.clone()),
            ..Default::default()
        };
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Directories(overrides),
        );
        Some(dir)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (context, channel);
        None
    }
}

/// 生成启动失败提示。纯函数，便于单元测试。
pub fn startup_failure_message(
    raw_error: &str,
    channel: StartupChannel,
    data_dir: Option<&Path>,
    log_path: Option<&Path>,
) -> String {
    let lower = raw_error.to_ascii_lowercase();
    let webview_dir_in_use = lower.contains("0x800700aa")
        || lower.contains("0x80070020")
        || raw_error.contains("请求的资源在使用中")
        || lower.contains("the requested resource is in use")
        || (lower.contains("webview") && lower.contains("resource is in use"));

    let mut lines = Vec::new();
    if webview_dir_in_use {
        lines.push("JlocalMusic 启动失败：WebView2 数据目录被其他进程占用。".to_string());
        lines.push(String::new());
        lines.push(
            "如果本机同时运行了开发版/测试版，或有残留的 JlocalMusic 进程，请先完全退出它，再重新启动。"
                .to_string(),
        );
    } else {
        lines.push("JlocalMusic 启动失败，无法创建应用窗口。".to_string());
        lines.push(String::new());
        lines.push("请查看日志了解详细原因；如问题持续出现，请将日志反馈给开发者。".to_string());
    }

    lines.push(String::new());
    if channel.is_isolated() {
        lines.push(format!("启动通道：{}（已与正式版隔离）", channel.label()));
        if let Some(dir) = data_dir {
            lines.push(format!("隔离数据目录：{}", dir.display()));
        }
    } else {
        lines.push("启动通道：正式版".to_string());
    }
    if let Some(path) = log_path {
        lines.push(format!("日志文件：{}", path.display()));
    }
    lines.push(String::new());
    lines.push(format!("原始错误：{raw_error}"));
    lines.join("\r\n")
}

pub fn report_startup_failure_and_exit(
    raw_error: &str,
    channel: StartupChannel,
    data_dir: Option<&Path>,
    log_path: Option<&Path>,
) -> ! {
    let message = startup_failure_message(raw_error, channel, data_dir, log_path);
    tracing::error!("{message}");
    #[cfg(not(target_os = "windows"))]
    eprintln!("{message}");
    #[cfg(target_os = "windows")]
    show_startup_error_dialog(&message);
    std::process::exit(1);
}

#[cfg(target_os = "windows")]
pub fn show_startup_error_dialog(message: &str) {
    use windows::core::PCWSTR;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};

    let caption = encode_wide("JlocalMusic 启动失败");
    let text = encode_wide(message);
    unsafe {
        MessageBoxW(
            None,
            PCWSTR(text.as_ptr()),
            PCWSTR(caption.as_ptr()),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(target_os = "windows")]
fn encode_wide(value: &str) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    std::ffi::OsStr::new(value)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

/// 正式版启动前清理修复前的旧开发/测试进程。
///
/// 这些旧二进制没有启动隔离逻辑，仍会占用正式版的 WebView2 数据目录
/// （`%LOCALAPPDATA%\<identifier>\EBWebView`）和单实例锁；新版开发/测试构建已改用
/// 独立命名空间，不会命中这里（会被 `-dev-sic` / `-test-sic` 窗口类跳过）。
#[cfg(target_os = "windows")]
pub fn cleanup_legacy_instances_for_official_startup(identifier: &str) {
    let candidates = find_legacy_unisolated_processes(identifier);
    if candidates.is_empty() {
        return;
    }

    for candidate in &candidates {
        tracing::warn!(
            "Detected legacy unisolated dev/test instance occupying official startup profile/lock: pid={}, path={}",
            candidate.pid,
            candidate.path.display()
        );
    }

    let snapshot = snapshot_processes();
    for candidate in &candidates {
        terminate_process_tree(candidate.pid, &snapshot);
    }
    let pids: Vec<u32> = candidates.iter().map(|candidate| candidate.pid).collect();
    wait_for_pids_exit(&pids, std::time::Duration::from_secs(3));
    // 等待旧进程及其 WebView2 子进程退出后系统释放目录/窗口句柄。
    std::thread::sleep(std::time::Duration::from_millis(150));

    tracing::info!(
        "Terminated {} legacy dev/test instance(s); official data directory and single-instance lock released",
        candidates.len()
    );
}

#[cfg(target_os = "windows")]
#[derive(Debug, Clone)]
struct LegacyProcess {
    pid: u32,
    path: PathBuf,
}

#[cfg(target_os = "windows")]
#[derive(Debug, Clone)]
struct ProcessEntry {
    pid: u32,
    parent_pid: u32,
    exe_name: String,
}

#[cfg(target_os = "windows")]
fn snapshot_processes() -> Vec<ProcessEntry> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    let mut entries = Vec::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return entries;
        };
        let mut raw = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snapshot, &mut raw).is_ok() {
            loop {
                let end = raw
                    .szExeFile
                    .iter()
                    .position(|&ch| ch == 0)
                    .unwrap_or(raw.szExeFile.len());
                let exe_name = String::from_utf16_lossy(&raw.szExeFile[..end]);
                entries.push(ProcessEntry {
                    pid: raw.th32ProcessID,
                    parent_pid: raw.th32ParentProcessID,
                    exe_name,
                });
                if Process32NextW(snapshot, &mut raw).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
    }
    entries
}

#[cfg(target_os = "windows")]
fn process_image_path(pid: u32) -> Option<PathBuf> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buffer = [0u16; 32768];
        let mut length = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut length,
        );
        let _ = CloseHandle(handle);
        result
            .ok()
            .map(|_| PathBuf::from(OsString::from_wide(&buffer[..length as usize])))
    }
}

#[cfg(target_os = "windows")]
fn top_level_window_classes_by_pid() -> std::collections::HashMap<u32, Vec<String>> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowThreadProcessId,
    };

    unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let map = unsafe { &mut *(lparam.0 as *mut std::collections::HashMap<u32, Vec<String>>) };
        let mut pid = 0u32;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
        }
        if pid != 0 {
            let mut buffer = [0u16; 256];
            let length = unsafe { GetClassNameW(hwnd, &mut buffer) };
            if length > 0 {
                let class = String::from_utf16_lossy(&buffer[..length as usize]);
                map.entry(pid).or_default().push(class);
            }
        }
        BOOL(1)
    }

    let mut map = std::collections::HashMap::new();
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut map as *mut _ as isize));
    }
    map
}

#[cfg(target_os = "windows")]
fn find_legacy_unisolated_processes(identifier: &str) -> Vec<LegacyProcess> {
    let current_pid = std::process::id();
    let window_classes = top_level_window_classes_by_pid();
    let mut result = Vec::new();

    for entry in snapshot_processes() {
        if entry.pid == 0 || entry.pid == 4 || entry.pid == current_pid {
            continue;
        }
        if !entry.exe_name.to_ascii_lowercase().contains("jlocal") {
            continue;
        }
        let Some(path) = process_image_path(entry.pid) else {
            continue;
        };
        if !is_legacy_unisolated_dev_test_path(&path) {
            continue;
        }
        let classes = window_classes
            .get(&entry.pid)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        if should_skip_legacy_cleanup(classes, identifier) {
            tracing::debug!(
                "Keeping dev/test process pid={} ({}) because it uses an isolated/other-identifier lock",
                entry.pid,
                path.display()
            );
            continue;
        }
        result.push(LegacyProcess {
            pid: entry.pid,
            path,
        });
    }
    result
}

#[cfg(target_os = "windows")]
fn terminate_process_tree(root_pid: u32, snapshot: &[ProcessEntry]) {
    use std::collections::HashMap;

    let mut children_by_parent: HashMap<u32, Vec<u32>> = HashMap::new();
    for entry in snapshot {
        children_by_parent
            .entry(entry.parent_pid)
            .or_default()
            .push(entry.pid);
    }

    let mut to_terminate = Vec::new();
    let mut stack = vec![root_pid];
    while let Some(pid) = stack.pop() {
        if to_terminate.contains(&pid) {
            continue;
        }
        to_terminate.push(pid);
        if let Some(children) = children_by_parent.get(&pid) {
            stack.extend(children.iter().copied());
        }
    }

    // 先结束主进程，避免它在清理 WebView2 子进程期间重新拉起子进程；
    // 子进程 PID 已在上面的快照中收集，随后逐个结束。
    for pid in to_terminate {
        terminate_process(pid);
    }
}

#[cfg(target_os = "windows")]
fn terminate_process(pid: u32) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

    unsafe {
        match OpenProcess(PROCESS_TERMINATE, false, pid) {
            Ok(handle) => {
                let terminated = TerminateProcess(handle, 1).is_ok();
                let _ = CloseHandle(handle);
                if !terminated {
                    tracing::warn!("Failed to terminate legacy dev/test process pid={pid}");
                }
                terminated
            }
            Err(error) => {
                tracing::warn!(
                    "Failed to open legacy dev/test process pid={pid} for termination: {error}"
                );
                false
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn wait_for_pids_exit(pids: &[u32], timeout: std::time::Duration) {
    use std::collections::HashSet;

    let deadline = std::time::Instant::now() + timeout;
    loop {
        let alive: HashSet<u32> = snapshot_processes()
            .into_iter()
            .map(|entry| entry.pid)
            .collect();
        let remaining: Vec<u32> = pids
            .iter()
            .copied()
            .filter(|pid| alive.contains(pid))
            .collect();
        if remaining.is_empty() {
            break;
        }
        if std::time::Instant::now() >= deadline {
            tracing::warn!(
                "Legacy dev/test processes still alive after {:?}: {:?}",
                timeout,
                remaining
            );
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
}

#[cfg(target_os = "windows")]
pub fn isolated_single_instance_plugin(
    channel: StartupChannel,
    callback: fn(&tauri::AppHandle, Vec<String>, String),
) -> tauri::plugin::TauriPlugin<tauri::Wry> {
    windows_single_instance::plugin(channel, callback)
}

#[cfg(target_os = "windows")]
mod windows_single_instance {
    use super::StartupChannel;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    use tauri::plugin::{self, TauriPlugin};
    use tauri::{AppHandle, Manager, Wry};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE, HWND, LPARAM, LRESULT, WPARAM,
    };
    use windows::Win32::Graphics::Gdi::HBRUSH;
    use windows::Win32::System::DataExchange::COPYDATASTRUCT;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Threading::{CreateMutexW, ReleaseMutex};
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, CreateWindowExW, DefWindowProcW, DestroyWindow, FindWindowW,
        GetWindowLongPtrW, GetWindowThreadProcessId, RegisterClassExW, SendMessageTimeoutW,
        SetWindowLongPtrW, CREATESTRUCTW, GWLP_USERDATA, GWL_STYLE, HCURSOR, HICON, SMTO_NORMAL,
        WM_COPYDATA, WM_CREATE, WM_DESTROY, WNDCLASSEXW, WNDCLASS_STYLES, WS_EX_LAYERED,
        WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_OVERLAPPED, WS_POPUP, WS_VISIBLE,
    };

    /// 与 tauri-plugin-single-instance 2.5.x 的 NUL 分隔格式保持一致。
    const WMCOPYDATA_SINGLE_INSTANCE_DATA_NUL: usize = 1543;
    const FORWARD_TIMEOUT_MS: u32 = 10_000;

    struct InstanceLock {
        mutex: isize,
        window: isize,
    }

    impl Drop for InstanceLock {
        fn drop(&mut self) {
            unsafe {
                if self.mutex != 0 {
                    let _ = ReleaseMutex(HANDLE(self.mutex as *mut _));
                    let _ = CloseHandle(HANDLE(self.mutex as *mut _));
                }
                if self.window != 0 {
                    let _ = DestroyWindow(HWND(self.window as *mut _));
                }
            }
        }
    }

    struct UserData {
        app: AppHandle,
        callback: fn(&AppHandle, Vec<String>, String),
    }

    impl UserData {
        unsafe fn from_hwnd(hwnd: HWND) -> *mut Self {
            unsafe { GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Self }
        }
    }

    unsafe extern "system" fn window_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_CREATE => {
                let create_struct = unsafe { &*(lparam.0 as *const CREATESTRUCTW) };
                let userdata = create_struct.lpCreateParams as *const UserData;
                unsafe { SetWindowLongPtrW(hwnd, GWLP_USERDATA, userdata as isize) };
                LRESULT(0)
            }
            WM_COPYDATA => {
                let cds = unsafe { &*(lparam.0 as *const COPYDATASTRUCT) };
                if cds.dwData != WMCOPYDATA_SINGLE_INSTANCE_DATA_NUL {
                    return LRESULT(1);
                }
                let bytes = if cds.lpData.is_null() {
                    &[][..]
                } else {
                    unsafe {
                        std::slice::from_raw_parts(cds.lpData as *const u8, cds.cbData as usize)
                    }
                };
                let data = String::from_utf8_lossy(bytes);
                let mut parts = data.split('\0');
                let cwd = parts.next().unwrap_or_default().to_string();
                let args: Vec<String> = parts.map(str::to_string).collect();

                let userdata = unsafe { UserData::from_hwnd(hwnd) };
                if !userdata.is_null() {
                    let userdata = unsafe { &*userdata };
                    (userdata.callback)(&userdata.app, args, cwd);
                }
                LRESULT(1)
            }
            WM_DESTROY => {
                let userdata = unsafe { UserData::from_hwnd(hwnd) };
                if !userdata.is_null() {
                    unsafe { drop(Box::from_raw(userdata)) };
                }
                LRESULT(0)
            }
            _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        }
    }

    fn encode_wide(value: impl AsRef<OsStr>) -> Vec<u16> {
        value
            .as_ref()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn create_event_target_window(
        class_name: &[u16],
        window_name: &[u16],
        userdata: *const UserData,
    ) -> windows::core::Result<HWND> {
        unsafe {
            let hinstance = GetModuleHandleW(None)
                .map(|module| module.into())
                .unwrap_or_default();
            let class = WNDCLASSEXW {
                cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                style: WNDCLASS_STYLES(0),
                lpfnWndProc: Some(window_proc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: hinstance,
                hIcon: HICON::default(),
                hCursor: HCURSOR::default(),
                hbrBackground: HBRUSH::default(),
                lpszMenuName: PCWSTR(ptr::null()),
                lpszClassName: PCWSTR(class_name.as_ptr()),
                hIconSm: HICON::default(),
            };
            if RegisterClassExW(&class) == 0 {
                tracing::warn!(
                    "Isolated single-instance: RegisterClassExW failed (error {})",
                    GetLastError().0
                );
            }

            let hwnd = CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW,
                PCWSTR(class_name.as_ptr()),
                PCWSTR(window_name.as_ptr()),
                WS_OVERLAPPED,
                0,
                0,
                0,
                0,
                None,
                None,
                Some(hinstance),
                Some(userdata as *const _),
            )?;
            SetWindowLongPtrW(hwnd, GWL_STYLE, (WS_VISIBLE | WS_POPUP).0 as isize);
            Ok(hwnd)
        }
    }

    pub fn plugin(
        channel: StartupChannel,
        callback: fn(&AppHandle, Vec<String>, String),
    ) -> TauriPlugin<Wry> {
        plugin::Builder::<Wry>::new("startup-isolated-single-instance")
            .setup(move |app, _api| {
                let identifier = app.config().identifier.clone();
                let suffix = channel.suffix().unwrap_or("isolated");
                let lock_id = format!("{identifier}-{suffix}");
                let class_name = encode_wide(format!("{lock_id}-sic"));
                let window_name = encode_wide(format!("{lock_id}-siw"));
                let mutex_name = encode_wide(format!("{lock_id}-sim"));

                let hmutex = unsafe {
                    CreateMutexW(None, true, PCWSTR(mutex_name.as_ptr()))
                }?;

                if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
                    unsafe {
                        // 并发双击时第一个实例可能还没创建隐藏消息窗口，做有界重试。
                        let mut hwnd = None;
                        for _ in 0..40 {
                            if let Ok(found) = FindWindowW(
                                PCWSTR(class_name.as_ptr()),
                                PCWSTR(window_name.as_ptr()),
                            ) {
                                if !found.0.is_null() {
                                    hwnd = Some(found);
                                    break;
                                }
                            }
                            std::thread::sleep(std::time::Duration::from_millis(25));
                        }

                        if let Some(hwnd) = hwnd {
                            let mut pid = 0u32;
                            GetWindowThreadProcessId(hwnd, Some(&mut pid));
                            if pid != 0 {
                                let _ = AllowSetForegroundWindow(pid);
                            }

                            let mut data = std::env::current_dir()
                                .unwrap_or_default()
                                .to_string_lossy()
                                .into_owned();
                            for arg in std::env::args_os() {
                                data.push('\0');
                                data.push_str(&arg.to_string_lossy());
                            }
                            let bytes = data.as_bytes();
                            let cds = COPYDATASTRUCT {
                                dwData: WMCOPYDATA_SINGLE_INSTANCE_DATA_NUL,
                                cbData: bytes.len() as u32,
                                lpData: bytes.as_ptr() as *mut _,
                            };
                            let sent = SendMessageTimeoutW(
                                hwnd,
                                WM_COPYDATA,
                                WPARAM(0),
                                LPARAM(&cds as *const _ as isize),
                                SMTO_NORMAL,
                                FORWARD_TIMEOUT_MS,
                                None,
                            );
                            if sent.0 == 0 {
                                tracing::warn!(
                                    "Isolated single-instance failed to forward arguments within {FORWARD_TIMEOUT_MS}ms (error {})",
                                    GetLastError().0
                                );
                            }
                        } else {
                            tracing::warn!(
                                "Isolated single-instance detected existing mutex {} but target window was not found within 1000ms",
                                lock_id
                            );
                        }

                        app.cleanup_before_exit();
                        std::process::exit(0);
                    }
                }

                let userdata = Box::into_raw(Box::new(UserData {
                    app: app.clone(),
                    callback,
                }));
                let hwnd = match create_event_target_window(&class_name, &window_name, userdata) {
                    Ok(hwnd) => hwnd,
                    Err(error) => {
                        // 回收尚未挂到窗口上的 UserData，并关闭互斥量。
                        unsafe {
                            drop(Box::from_raw(userdata));
                            let _ = ReleaseMutex(hmutex);
                            let _ = CloseHandle(hmutex);
                        }
                        return Err(Box::new(error));
                    }
                };

                app.manage(InstanceLock {
                    mutex: hmutex.0 as isize,
                    window: hwnd.0 as isize,
                });
                Ok(())
            })
            .build()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_detects_workspace_target_binaries_as_dev() {
        assert!(exe_path_is_workspace_target(Path::new(
            r"E:\AI-dev-app\JLocal\jlocal-build\example\src-tauri\target\release\jlocal.exe"
        )));
        assert!(exe_path_is_workspace_target(Path::new(
            r"E:\AI-dev-app\JLocal\jlocal-build\example\src-tauri\target\debug\jlocal.exe"
        )));
        assert!(!exe_path_is_workspace_target(Path::new(
            r"C:\Users\Jerry Zero\AppData\Local\JlocalMusic\jlocal.exe"
        )));
        assert!(!exe_path_is_workspace_target(Path::new(
            r"E:\AI-dev-app\JLocal\jlocal-build\example\src-tauri\release\jlocal.exe"
        )));
    }

    #[test]
    fn test_channel_detection_precedence() {
        let workspace_exe = Path::new(r"D:\repo\src-tauri\target\release\jlocal.exe");
        let installed_exe = Path::new(r"C:\Users\me\AppData\Local\JlocalMusic\jlocal.exe");

        assert_eq!(
            StartupChannel::detect_with(Some("test"), false, Some(installed_exe)),
            StartupChannel::Test
        );
        assert_eq!(
            StartupChannel::detect_with(Some("dev"), false, Some(installed_exe)),
            StartupChannel::Dev
        );
        assert_eq!(
            StartupChannel::detect_with(Some("official"), false, Some(workspace_exe)),
            StartupChannel::Dev
        );
        assert_eq!(
            StartupChannel::detect_with(Some("official"), false, Some(installed_exe)),
            StartupChannel::Official
        );
        assert_eq!(
            StartupChannel::detect_with(None, true, Some(installed_exe)),
            StartupChannel::Dev
        );
    }

    #[test]
    fn test_isolated_dir_uses_identifier_and_channel_suffix() {
        assert_eq!(StartupChannel::Official.suffix(), None);
        let dev = isolated_local_data_dir(StartupChannel::Dev, "com.jlocalmusic.app");
        assert!(dev
            .as_ref()
            .is_some_and(|p| p.ends_with("com.jlocalmusic.app-dev")));
        let test = isolated_local_data_dir(StartupChannel::Test, "com.jlocalmusic.pro");
        assert!(test
            .as_ref()
            .is_some_and(|p| p.ends_with("com.jlocalmusic.pro-test")));
        assert_eq!(
            isolated_local_data_dir(StartupChannel::Official, "com.jlocalmusic.app"),
            None
        );
    }

    #[test]
    fn test_startup_failure_message_specializes_webview_sharing_violation() {
        let message = startup_failure_message(
            "Failed to setup app: WebView2 error HRESULT(0x800700AA) 请求的资源在使用中",
            StartupChannel::Official,
            None,
            Some(Path::new(r"C:\logs\jlocal.log")),
        );
        assert!(message.contains("WebView2 数据目录被其他进程占用"));
        assert!(message.contains("正式版"));
        assert!(message.contains("原始错误"));

        let generic = startup_failure_message(
            "failed to create window",
            StartupChannel::Dev,
            Some(Path::new(r"C:\Local\com.jlocalmusic.app-dev")),
            None,
        );
        assert!(generic.contains("无法创建应用窗口"));
        assert!(generic.contains("开发版（已与正式版隔离）"));
        assert!(generic.contains("com.jlocalmusic.app-dev"));
    }

    #[test]
    fn test_legacy_dev_test_path_detection() {
        assert!(is_legacy_unisolated_dev_test_path(Path::new(
            r"E:\AI-dev-app\JLocal\jlocal-build\example\src-tauri\target\release\jlocal.exe"
        )));
        assert!(is_legacy_unisolated_dev_test_path(Path::new(
            r"E:\AI-dev-app\JLocal\jlocal-build\example\src-tauri\target\debug\jlocal.exe"
        )));
        assert!(is_legacy_unisolated_dev_test_path(Path::new(
            r"E:\AI-dev-app\JLocal\old\JlocalMusic_1.11.3_cover-play-glass_测试版25_绿色版.exe"
        )));
        assert!(is_legacy_unisolated_dev_test_path(Path::new(
            r"E:\AI-dev-app\JLocal\JlocalMusic_1.12.1_startup-isolation_测试版27_绿色版.exe"
        )));

        assert!(!is_legacy_unisolated_dev_test_path(Path::new(
            r"C:\Users\Jerry Zero\AppData\Local\JlocalMusic\jlocal.exe"
        )));
        assert!(!is_legacy_unisolated_dev_test_path(Path::new(
            r"C:\Users\Jerry Zero\AppData\Local\JlocalMusic\jlocal-cli.exe"
        )));
        assert!(!is_legacy_unisolated_dev_test_path(Path::new(
            r"E:\AI-dev-app\JLocal\JlocalMusic_1.12.1_x64-setup.exe"
        )));
    }

    #[test]
    fn test_skip_legacy_cleanup_for_isolated_or_other_identifier_locks() {
        let identifier = "com.jlocalmusic.app";
        let dev_isolated = vec!["com.jlocalmusic.app-dev-sic".to_string()];
        let test_isolated = vec!["com.jlocalmusic.app-test-sic".to_string()];
        let same_app_official = vec!["com.jlocalmusic.app-sic".to_string()];
        let pro_official = vec!["com.jlocalmusic.pro-sic".to_string()];

        assert!(should_skip_legacy_cleanup(&dev_isolated, identifier));
        assert!(should_skip_legacy_cleanup(&test_isolated, identifier));
        assert!(should_skip_legacy_cleanup(&pro_official, identifier));
        assert!(!should_skip_legacy_cleanup(&same_app_official, identifier));
        assert!(!should_skip_legacy_cleanup(&[], identifier));
        // 常规主窗口类不应误判为单实例锁窗口或另一个产品标识。
        let main_window = vec!["Tauri Window".to_string()];
        assert!(!should_skip_legacy_cleanup(&main_window, identifier));
    }
}
