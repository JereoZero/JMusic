//! 随应用分发的 `jlocal-cli` 的定位与 PATH 注册。
//!
//! 目标：
//! - 提供随应用可执行文件同目录的 `jlocal-cli` 完整绝对路径，供 Agent Skill 直接使用；
//! - 应用启动时把 CLI 注册到用户级 PATH（Unix 符号链接 / Windows 用户 PATH），
//!   后续终端可直接运行 `jlocal-cli`；
//! - 不读取源码、不搜索项目目录、不调用外部 shell / 系统命令。

use serde::Serialize;
use std::path::{Path, PathBuf};
use tracing::{debug, info, warn};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct AgentCliInfo {
    /// 随应用分发的 jlocal-cli 完整绝对路径。
    pub path: String,
    /// 是否已可通过 PATH 调用（或已注册到用户 PATH）。
    pub in_path: bool,
    /// Unix 为创建的符号链接路径；Windows 为写入用户 PATH 的目录。
    pub path_entry: Option<String>,
}

pub fn cli_file_name() -> &'static str {
    if cfg!(windows) {
        "jlocal-cli.exe"
    } else {
        "jlocal-cli"
    }
}

/// 根据当前应用可执行文件路径推导同目录 CLI 路径。
pub fn resolve_cli_from_exe(exe: &Path) -> Result<PathBuf, String> {
    let parent = exe
        .parent()
        .filter(|dir| !dir.as_os_str().is_empty())
        .ok_or_else(|| "无法解析应用所在目录".to_string())?;
    Ok(parent.join(cli_file_name()))
}

pub fn resolve_current_cli_path() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("无法定位应用可执行文件: {e}"))?;
    // macOS / Linux 解析掉主程序本身的软链接；Windows 保持原始路径，避免 `\\?\` 前缀进入 Skill。
    #[cfg(unix)]
    let exe = exe.canonicalize().unwrap_or(exe);
    resolve_cli_from_exe(&exe)
}

/// 启动时调用：定位 CLI 并确保其用户名命令可从 PATH 调用。
pub fn ensure_agent_cli_on_path() -> AgentCliInfo {
    match resolve_current_cli_path() {
        Ok(path) => ensure_cli_on_path_for(&path),
        Err(error) => {
            debug!("Agent CLI path resolve failed: {error}");
            AgentCliInfo {
                path: String::new(),
                in_path: false,
                path_entry: None,
            }
        }
    }
}

fn ensure_cli_on_path_for(cli_path: &Path) -> AgentCliInfo {
    let display = cli_path.to_string_lossy().into_owned();
    if !cli_path.is_file() {
        debug!(
            "Bundled jlocal-cli not found at {}; PATH registration skipped",
            cli_path.display()
        );
        return AgentCliInfo {
            path: display,
            in_path: false,
            path_entry: None,
        };
    }

    #[cfg(unix)]
    {
        ensure_cli_on_path_unix(cli_path, display)
    }

    #[cfg(windows)]
    {
        ensure_cli_on_path_windows(cli_path, display)
    }
}

fn find_cli_in_path(cli_path: &Path, path_env: &std::ffi::OsStr) -> Option<PathBuf> {
    let target = std::fs::canonicalize(cli_path).unwrap_or_else(|_| cli_path.to_path_buf());
    for dir in std::env::split_paths(path_env) {
        if dir.as_os_str().is_empty() {
            continue;
        }
        let candidate = dir.join(cli_file_name());
        if !candidate.is_file() {
            continue;
        }
        let resolved = std::fs::canonicalize(&candidate).unwrap_or_else(|_| candidate.clone());
        if resolved == target {
            return Some(candidate);
        }
    }
    None
}

// ==================== Unix（macOS / Linux） ====================

#[cfg(unix)]
const SHELL_PATH_MARKER_START: &str = "# >>> jlocal-cli PATH >>>";
#[cfg(unix)]
const SHELL_PATH_MARKER_END: &str = "# <<< jlocal-cli PATH <<<";

#[cfg(unix)]
fn ensure_cli_on_path_unix(cli_path: &Path, display: String) -> AgentCliInfo {
    let path_env = std::env::var_os("PATH").unwrap_or_default();
    if let Some(found) = find_cli_in_path(cli_path, &path_env) {
        return AgentCliInfo {
            path: display,
            in_path: true,
            path_entry: Some(found.to_string_lossy().into_owned()),
        };
    }

    let home = dirs::home_dir();
    let local_bin = home.as_ref().map(|dir| dir.join(".local/bin"));
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(local_bin) = &local_bin {
        candidates.push(local_bin.clone());
    }
    if cfg!(target_os = "macos") {
        candidates.push(PathBuf::from("/opt/homebrew/bin"));
        candidates.push(PathBuf::from("/usr/local/bin"));
    } else {
        candidates.push(PathBuf::from("/usr/local/bin"));
        candidates.push(PathBuf::from("/usr/bin"));
    }

    if let Some(local_bin) = &local_bin {
        if !local_bin.exists() {
            if let Err(error) = std::fs::create_dir_all(local_bin) {
                warn!(
                    "Failed to create {} for jlocal-cli symlink: {error}",
                    local_bin.display()
                );
            }
        }
    }

    let existing_dirs: Vec<PathBuf> = candidates.into_iter().filter(|dir| dir.is_dir()).collect();
    match link_cli_in_candidates(cli_path, &existing_dirs) {
        Ok(dest) => {
            let uses_local_bin = match (&home, &local_bin) {
                (Some(_), Some(local_bin)) => dest.parent() == Some(local_bin.as_path()),
                _ => false,
            };
            if let (Some(home), Some(local_bin)) = (&home, &local_bin) {
                if uses_local_bin && !shell_profiles_mention(home, ".local/bin") {
                    let shell = std::env::var("SHELL").ok();
                    if let Err(error) = ensure_shell_path(home, local_bin, shell.as_deref()) {
                        warn!("Failed to add ~/.local/bin to shell profile: {error}");
                    }
                }
            }
            let in_path = !uses_local_bin
                || find_cli_in_path(cli_path, &path_env).is_some()
                || home
                    .as_ref()
                    .map(|home| shell_profiles_mention(home, ".local/bin"))
                    .unwrap_or(false);
            info!("Agent CLI linked at {}", dest.display());
            AgentCliInfo {
                path: display,
                in_path,
                path_entry: Some(dest.to_string_lossy().into_owned()),
            }
        }
        Err(error) => {
            warn!("Failed to register jlocal-cli in PATH: {error}");
            AgentCliInfo {
                path: display,
                in_path: false,
                path_entry: None,
            }
        }
    }
}

#[cfg(unix)]
fn link_cli_in_candidates(cli_path: &Path, dirs: &[PathBuf]) -> Result<PathBuf, String> {
    if dirs.is_empty() {
        return Err("没有可用的 PATH 目录".to_string());
    }
    let mut errors = Vec::new();
    for dir in dirs {
        let dest = dir.join(cli_file_name());
        match install_symlink(cli_path, &dest) {
            Ok(()) => return Ok(dest),
            Err(error) => errors.push(format!("{}: {error}", dest.display())),
        }
    }
    Err(errors.join("; "))
}

#[cfg(unix)]
fn install_symlink(cli_path: &Path, dest: &Path) -> Result<(), String> {
    if let Ok(metadata) = std::fs::symlink_metadata(dest) {
        if !metadata.file_type().is_symlink() {
            return Err("目标路径已存在且不是符号链接，未覆盖".to_string());
        }
        if let Ok(existing) = std::fs::read_link(dest) {
            let resolved_existing = if existing.is_absolute() {
                existing.clone()
            } else {
                dest.parent()
                    .map(|parent| parent.join(&existing))
                    .unwrap_or_else(|| existing.clone())
            };
            let same_target = resolved_existing == cli_path
                || std::fs::canonicalize(&resolved_existing).ok()
                    == std::fs::canonicalize(cli_path).ok();
            if same_target {
                return Ok(());
            }
        }
    }

    let tmp = dest.with_file_name(format!(".{}.tmp-{}", cli_file_name(), std::process::id()));
    let _ = std::fs::remove_file(&tmp);
    std::os::unix::fs::symlink(cli_path, &tmp).map_err(|e| format!("创建临时软链接失败: {e}"))?;
    if let Err(error) = std::fs::rename(&tmp, dest) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("替换软链接失败: {error}"));
    }
    Ok(())
}

#[cfg(unix)]
fn shell_profiles_mention(home: &Path, needle: &str) -> bool {
    const FILES: [&str; 7] = [
        ".zshenv",
        ".zprofile",
        ".zshrc",
        ".profile",
        ".bashrc",
        ".bash_profile",
        ".config/fish/config.fish",
    ];
    FILES.iter().any(|name| {
        let path = home.join(name);
        std::fs::read_to_string(path)
            .map(|content| content.contains(needle))
            .unwrap_or(false)
    })
}

#[cfg(unix)]
fn ensure_shell_path(home: &Path, bin_dir: &Path, shell: Option<&str>) -> Result<(), String> {
    let shell_name = shell.unwrap_or("");
    let mut targets = Vec::new();
    if shell_name.contains("zsh") || shell_name.is_empty() {
        // .zshenv 会被所有 zsh（含非交互 / 登录 shell）读取。
        targets.push(home.join(".zshenv"));
    } else if shell_name.contains("bash") {
        targets.push(home.join(".bashrc"));
        let login_file = if home.join(".bash_profile").exists() {
            home.join(".bash_profile")
        } else {
            home.join(".profile")
        };
        targets.push(login_file);
    } else {
        targets.push(home.join(".profile"));
    }

    let local_bin = home.join(".local/bin");
    let expr = if bin_dir == local_bin {
        "$HOME/.local/bin".to_string()
    } else {
        bin_dir.to_string_lossy().into_owned()
    };
    let block = format!(
        "\n{SHELL_PATH_MARKER_START}\ncase \":$PATH:\" in\n  *\":{expr}:\"*) ;;\n  *) export PATH=\"{expr}:$PATH\" ;;\nesac\n{SHELL_PATH_MARKER_END}\n"
    );

    for target in targets {
        let existing = std::fs::read_to_string(&target).unwrap_or_default();
        if existing.contains(SHELL_PATH_MARKER_START) || existing.contains(&expr) {
            continue;
        }
        if let Some(parent) = target.parent() {
            if !parent.as_os_str().is_empty() && !parent.exists() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("创建 {} 失败: {e}", parent.display()))?;
            }
        }
        let mut updated = existing;
        if !updated.is_empty() && !updated.ends_with('\n') {
            updated.push('\n');
        }
        updated.push_str(&block);
        std::fs::write(&target, updated)
            .map_err(|e| format!("写入 {} 失败: {e}", target.display()))?;
    }
    Ok(())
}

// ==================== Windows ====================

#[cfg(any(windows, test))]
fn normalize_windows_path_entry(value: &str) -> String {
    value
        .trim()
        .trim_matches('"')
        .trim_end_matches(['\\', '/'])
        .replace('/', "\\")
        .to_ascii_lowercase()
}

#[cfg(any(windows, test))]
fn windows_path_has_dir(existing: &str, dir: &str) -> bool {
    let target = normalize_windows_path_entry(dir);
    if target.is_empty() {
        return true;
    }
    existing
        .split(';')
        .map(normalize_windows_path_entry)
        .any(|entry| entry == target)
}

#[cfg(any(windows, test))]
fn append_windows_path(existing: &str, dir: &str) -> String {
    if windows_path_has_dir(existing, dir) {
        return existing.to_string();
    }
    let trimmed = existing.trim_end_matches(';');
    if trimmed.is_empty() {
        dir.to_string()
    } else {
        format!("{trimmed};{dir}")
    }
}

#[cfg(windows)]
fn ensure_cli_on_path_windows(cli_path: &Path, display: String) -> AgentCliInfo {
    let path_env = std::env::var_os("PATH").unwrap_or_default();
    let already_runnable = find_cli_in_path(cli_path, &path_env).is_some();
    let Some(dir) = cli_path.parent() else {
        return AgentCliInfo {
            path: display,
            in_path: already_runnable,
            path_entry: None,
        };
    };
    let dir_string = dir.to_string_lossy().into_owned();
    match register_windows_user_path(&dir_string) {
        Ok(changed) => {
            info!(
                "Agent CLI directory registered in user PATH: {} (changed={})",
                dir_string, changed
            );
            AgentCliInfo {
                path: display,
                in_path: true,
                path_entry: Some(dir_string),
            }
        }
        Err(error) => {
            warn!("Failed to register jlocal-cli directory in user PATH: {error}");
            AgentCliInfo {
                path: display,
                in_path: already_runnable,
                path_entry: None,
            }
        }
    }
}

#[cfg(windows)]
fn register_windows_user_path(dir: &str) -> Result<bool, String> {
    use windows::core::w;
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, LPARAM, WPARAM};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_READ, KEY_WRITE, REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE,
    };

    let mut hkey = HKEY(std::ptr::null_mut());
    let status = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Environment"),
            None,
            KEY_READ | KEY_WRITE,
            &mut hkey,
        )
    };
    if status != ERROR_SUCCESS {
        return Err(format!("打开用户环境变量注册表失败（Win32 {}）", status.0));
    }

    let result = (|| -> Result<bool, String> {
        let value_name = w!("Path");
        let mut value_type = REG_VALUE_TYPE::default();
        let mut size = 0u32;
        let query = unsafe {
            RegQueryValueExW(
                hkey,
                value_name,
                None,
                Some(&mut value_type),
                None,
                Some(&mut size),
            )
        };
        let (existing, kind) = if query == ERROR_FILE_NOT_FOUND {
            (String::new(), REG_SZ)
        } else if query == ERROR_SUCCESS {
            let mut buffer = vec![0u8; size as usize];
            let mut read_size = size;
            let mut read_type = REG_VALUE_TYPE::default();
            let read = unsafe {
                RegQueryValueExW(
                    hkey,
                    value_name,
                    None,
                    Some(&mut read_type),
                    if buffer.is_empty() {
                        None
                    } else {
                        Some(buffer.as_mut_ptr())
                    },
                    Some(&mut read_size),
                )
            };
            if read != ERROR_SUCCESS {
                return Err(format!("读取用户 PATH 失败（Win32 {}）", read.0));
            }
            buffer.truncate(read_size as usize);
            let units: Vec<u16> = buffer
                .chunks_exact(2)
                .map(|chunk| u16::from_le_bytes([chunk[0], chunk[1]]))
                .collect();
            let decoded = String::from_utf16_lossy(&units);
            let cleaned = decoded.trim_end_matches('\0').to_string();
            let kind = if read_type == REG_EXPAND_SZ {
                REG_EXPAND_SZ
            } else {
                REG_SZ
            };
            (cleaned, kind)
        } else {
            return Err(format!("查询用户 PATH 失败（Win32 {}）", query.0));
        };

        if windows_path_has_dir(&existing, dir) {
            return Ok(false);
        }
        let new_value = append_windows_path(&existing, dir);
        let mut wide: Vec<u16> = new_value.encode_utf16().collect();
        wide.push(0);
        let bytes: Vec<u8> = wide.iter().flat_map(|unit| unit.to_le_bytes()).collect();
        let set = unsafe { RegSetValueExW(hkey, value_name, None, kind, Some(bytes.as_slice())) };
        if set != ERROR_SUCCESS {
            return Err(format!("写入用户 PATH 失败（Win32 {}）", set.0));
        }

        // 通知资源管理器 / 其他窗口环境变量已变化，新开的终端可以继承更新后的 PATH。
        let env_name: Vec<u16> = "Environment"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let _ = unsafe {
            SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_SETTINGCHANGE,
                WPARAM(0),
                LPARAM(env_name.as_ptr() as isize),
                SMTO_ABORTIFHUNG,
                5000,
                None,
            )
        };
        Ok(true)
    })();

    unsafe {
        let _ = RegCloseKey(hkey);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_cli_next_to_main_executable() {
        #[cfg(unix)]
        {
            let mac = resolve_cli_from_exe(Path::new(
                "/Applications/JlocalMusic.app/Contents/MacOS/jlocal",
            ))
            .expect("resolve mac path");
            assert_eq!(
                mac,
                PathBuf::from("/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli")
            );
        }
        #[cfg(windows)]
        {
            let win = resolve_cli_from_exe(Path::new(
                r"C:\Users\Jerry Zero\AppData\Local\JlocalMusic\jlocal.exe",
            ))
            .expect("resolve windows path");
            assert_eq!(
                win,
                PathBuf::from(r"C:\Users\Jerry Zero\AppData\Local\JlocalMusic\jlocal-cli.exe")
            );
        }
    }

    #[test]
    fn windows_path_helpers_are_case_insensitive_and_idempotent() {
        let dir = r"C:\Users\Jerry Zero\AppData\Local\JlocalMusic";
        let existing = r"C:\Windows;C:\Tools\";
        assert!(!windows_path_has_dir(existing, dir));
        let appended = append_windows_path(existing, dir);
        assert_eq!(appended, format!(r"C:\Windows;C:\Tools\;{dir}"));
        assert!(windows_path_has_dir(
            &appended,
            r"c:\users\jerry zero\appdata\local\jlocalmusic\"
        ));
        assert_eq!(append_windows_path(&appended, dir), appended);
        assert_eq!(append_windows_path("", dir), dir);
        assert_eq!(
            append_windows_path("C:\\Windows;", dir),
            format!(r"C:\Windows;{dir}")
        );
    }

    #[cfg(unix)]
    fn make_fake_cli(dir: &Path) -> PathBuf {
        let cli = dir.join(cli_file_name());
        std::fs::write(&cli, b"#!/bin/sh\n").expect("write fake cli");
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o755))
            .expect("chmod fake cli");
        cli
    }

    #[cfg(unix)]
    #[test]
    fn installs_and_updates_symlink_in_candidate_dir() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let cli_dir = tmp.path().join("app/Contents/MacOS");
        std::fs::create_dir_all(&cli_dir).expect("create app dir");
        let cli = make_fake_cli(&cli_dir);
        let bin_dir = tmp.path().join("bin");
        std::fs::create_dir_all(&bin_dir).expect("create bin dir");

        let dest = link_cli_in_candidates(&cli, std::slice::from_ref(&bin_dir)).expect("link");
        assert_eq!(dest, bin_dir.join(cli_file_name()));
        assert_eq!(std::fs::read_link(&dest).expect("readlink"), cli);
        assert_eq!(
            find_cli_in_path(&cli, bin_dir.as_os_str()),
            Some(dest.clone())
        );

        // 重复执行幂等
        let again = link_cli_in_candidates(&cli, std::slice::from_ref(&bin_dir)).expect("relink");
        assert_eq!(again, dest);

        // CLI 移动到新路径后，已有软链接会被更新
        let moved_dir = tmp.path().join("moved/Contents/MacOS");
        std::fs::create_dir_all(&moved_dir).expect("create moved dir");
        let moved_cli = make_fake_cli(&moved_dir);
        link_cli_in_candidates(&moved_cli, std::slice::from_ref(&bin_dir)).expect("replace");
        assert_eq!(std::fs::read_link(&dest).expect("readlink"), moved_cli);
    }

    #[cfg(unix)]
    #[test]
    fn skips_non_symlink_and_falls_back_to_next_dir() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let cli_dir = tmp.path().join("app");
        std::fs::create_dir_all(&cli_dir).expect("create app dir");
        let cli = make_fake_cli(&cli_dir);
        let first = tmp.path().join("first");
        let second = tmp.path().join("second");
        std::fs::create_dir_all(&first).expect("create first");
        std::fs::create_dir_all(&second).expect("create second");
        let occupied = first.join(cli_file_name());
        std::fs::write(&occupied, b"user file").expect("write existing file");

        let dest = link_cli_in_candidates(&cli, &[first.clone(), second.clone()]).expect("link");
        assert_eq!(dest, second.join(cli_file_name()));
        // 不覆盖用户原有文件
        assert_eq!(
            std::fs::read(&occupied).expect("read occupied"),
            b"user file"
        );
    }

    #[cfg(unix)]
    #[test]
    fn writes_shell_path_block_once_and_detects_existing_mentions() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let home = tmp.path();
        let local_bin = home.join(".local/bin");
        std::fs::create_dir_all(&local_bin).expect("create local bin");
        assert!(!shell_profiles_mention(home, ".local/bin"));

        ensure_shell_path(home, &local_bin, Some("/bin/zsh")).expect("write zshenv");
        let zshenv = std::fs::read_to_string(home.join(".zshenv")).expect("read zshenv");
        assert!(zshenv.contains(SHELL_PATH_MARKER_START));
        assert!(zshenv.contains("$HOME/.local/bin"));
        assert!(shell_profiles_mention(home, ".local/bin"));

        ensure_shell_path(home, &local_bin, Some("/bin/zsh")).expect("idempotent");
        let zshenv_again = std::fs::read_to_string(home.join(".zshenv")).expect("read zshenv");
        assert_eq!(zshenv, zshenv_again);
    }
}
