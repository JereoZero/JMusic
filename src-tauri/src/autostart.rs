//! 开机自启：不引入额外依赖，直接写各平台标准的自启配置。
//!
//! - macOS：`~/Library/LaunchAgents/<应用标识>.plist`
//! - Linux：`~/.config/autostart/<应用标识>.desktop`
//! - Windows：`HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 的 `JlocalMusic`（Pro 为 `JlocalMusic Pro`）值

use std::path::{Path, PathBuf};

#[cfg(any(target_os = "macos", test))]
pub const MAC_LAUNCH_AGENT_LABEL: &str = crate::branding::APP_IDENTIFIER;
#[cfg(target_os = "windows")]
pub const WINDOWS_RUN_VALUE_NAME: &str = crate::branding::WINDOWS_RUN_VALUE_NAME;

#[cfg(any(target_os = "macos", test))]
pub fn launch_agent_plist(executable: &Path) -> String {
    let exe = xml_escape(&executable.to_string_lossy());
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{label}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{exe}</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <false/>
</dict>
</plist>
"#,
        label = MAC_LAUNCH_AGENT_LABEL
    )
}

#[cfg(any(all(unix, not(target_os = "macos")), test))]
pub fn desktop_entry(executable: &Path) -> String {
    let exe = executable.to_string_lossy().replace('"', "\\\"");
    format!(
        "[Desktop Entry]\nType=Application\nName={}\nComment=Local music player\nExec=\"{exe}\"\nX-GNOME-Autostart-enabled=true\n",
        crate::branding::APP_DISPLAY_NAME
    )
}

/// Windows Run 键值：路径带空格时必须加引号
#[cfg(any(target_os = "windows", test))]
pub fn windows_run_value(executable: &Path) -> String {
    format!("\"{}\"", executable.to_string_lossy())
}

#[cfg(any(target_os = "macos", test))]
fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn current_executable() -> Result<PathBuf, String> {
    std::env::current_exe().map_err(|e| format!("无法获取应用可执行文件路径: {e}"))
}

#[cfg(target_os = "macos")]
fn mac_plist_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "无法获取用户主目录".to_string())?;
    Ok(home
        .join("Library")
        .join("LaunchAgents")
        .join(format!("{MAC_LAUNCH_AGENT_LABEL}.plist")))
}

#[cfg(target_os = "macos")]
pub fn is_enabled() -> Result<bool, String> {
    Ok(mac_plist_path()?.is_file())
}

#[cfg(target_os = "macos")]
pub fn set_enabled(enabled: bool) -> Result<(), String> {
    let path = mac_plist_path()?;
    if enabled {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("创建 LaunchAgents 目录失败: {e}"))?;
        }
        let exe = current_executable()?;
        std::fs::write(&path, launch_agent_plist(&exe))
            .map_err(|e| format!("写入开机自启配置失败: {e}"))?;
    } else if path.exists() {
        std::fs::remove_file(&path).map_err(|e| format!("移除开机自启配置失败: {e}"))?;
    }
    Ok(())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn desktop_file_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "无法获取用户主目录".to_string())?;
    Ok(home
        .join(".config")
        .join("autostart")
        .join(crate::branding::LINUX_AUTOSTART_FILE))
}

#[cfg(all(unix, not(target_os = "macos")))]
pub fn is_enabled() -> Result<bool, String> {
    Ok(desktop_file_path()?.is_file())
}

#[cfg(all(unix, not(target_os = "macos")))]
pub fn set_enabled(enabled: bool) -> Result<(), String> {
    let path = desktop_file_path()?;
    if enabled {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建 autostart 目录失败: {e}"))?;
        }
        let exe = current_executable()?;
        std::fs::write(&path, desktop_entry(&exe))
            .map_err(|e| format!("写入开机自启配置失败: {e}"))?;
    } else if path.exists() {
        std::fs::remove_file(&path).map_err(|e| format!("移除开机自启配置失败: {e}"))?;
    }
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn is_enabled() -> Result<bool, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let status = std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
            "/v",
            WINDOWS_RUN_VALUE_NAME,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("查询开机自启状态失败: {e}"))?;
    Ok(status.status.success())
}

#[cfg(target_os = "windows")]
pub fn set_enabled(enabled: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    if enabled {
        let exe = current_executable()?;
        let value = windows_run_value(&exe);
        let status = std::process::Command::new("reg")
            .args([
                "add",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                WINDOWS_RUN_VALUE_NAME,
                "/t",
                "REG_SZ",
                "/d",
                &value,
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("写入开机自启注册表失败: {e}"))?;
        if !status.status.success() {
            return Err("写入开机自启注册表失败".to_string());
        }
    } else {
        let status = std::process::Command::new("reg")
            .args([
                "delete",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                WINDOWS_RUN_VALUE_NAME,
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("移除开机自启注册表失败: {e}"))?;
        // 值本来就不存在时 reg delete 返回非 0，视为关闭成功
        let _ = status;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_agent_plist_contains_escaped_executable() {
        let plist = launch_agent_plist(Path::new(
            "/Applications/Jlocal & Music.app/Contents/MacOS/jlocal",
        ));
        assert!(plist.contains(
            "<string>/Applications/Jlocal &amp; Music.app/Contents/MacOS/jlocal</string>"
        ));
        assert!(plist.contains("<key>RunAtLoad</key>"));
        assert!(plist.contains(MAC_LAUNCH_AGENT_LABEL));
    }

    #[test]
    fn desktop_entry_quotes_executable() {
        let entry = desktop_entry(Path::new("/opt/My Music/jlocal"));
        assert!(entry.contains("Exec=\"/opt/My Music/jlocal\""));
        assert!(entry.contains("X-GNOME-Autostart-enabled=true"));
    }

    #[test]
    fn windows_run_value_is_quoted() {
        assert_eq!(
            windows_run_value(Path::new(r"C:\Program Files\Jlocal\jlocal.exe")),
            "\"C:\\Program Files\\Jlocal\\jlocal.exe\""
        );
    }
}
