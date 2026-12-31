//! 标准版 / Pro 版 / Aura Beta 的编译期应用身份常量。
//!
//! Pro 构建启用 Cargo feature `pro-formats`，Aura Beta 构建启用 `aura-beta`，前端 edition 由 `.env.pro` / `.env.aura` 切换。
//! 各版使用不同的应用标识：应用数据目录、单实例锁、开机自启项与日志目录随之隔离；
//! 曲库指针仍共用标准版数据目录下的 `library-root`，让各版指向同一主音乐文件夹，
//! 共享 `<主音乐文件夹>/.jlocal/music.db` 与 `JlocalData`。

#[cfg(all(feature = "pro-formats", feature = "aura-beta"))]
compile_error!("Cargo features `pro-formats` and `aura-beta` are mutually exclusive");

/// 标准版应用标识（也是各版共享的曲库指针所在目录名）。
pub const STANDARD_APP_IDENTIFIER: &str = "com.jlocalmusic.app";
/// Aura Beta 应用标识（独立单实例锁 / 数据目录，曲库指针重定向到标准版目录）。
#[cfg(feature = "aura-beta")]
pub const AURA_BETA_APP_IDENTIFIER: &str = "com.jlocalmusic.aura.beta";

#[cfg(feature = "aura-beta")]
pub const APP_IDENTIFIER: &str = AURA_BETA_APP_IDENTIFIER;
#[cfg(all(feature = "pro-formats", not(feature = "aura-beta")))]
pub const APP_IDENTIFIER: &str = "com.jlocalmusic.pro";
#[cfg(not(any(feature = "pro-formats", feature = "aura-beta")))]
pub const APP_IDENTIFIER: &str = STANDARD_APP_IDENTIFIER;

#[cfg(feature = "aura-beta")]
pub const APP_DISPLAY_NAME: &str = "Aura (Beta)";
#[cfg(all(feature = "pro-formats", not(feature = "aura-beta")))]
pub const APP_DISPLAY_NAME: &str = "JlocalMusic Pro (Beta)";
#[cfg(not(any(feature = "pro-formats", feature = "aura-beta")))]
pub const APP_DISPLAY_NAME: &str = "JlocalMusic";

/// Aura (Beta) 内部开发号；来源仓库根 `.env.aura` 的 `VITE_AURA_DEV_VERSION`（由 build.rs 注入）。
/// 仅 Aura 构建使用；测试构建保留以校验开发号展示。
#[cfg(any(feature = "aura-beta", test))]
pub const AURA_DEV_VERSION: &str = env!("JLOCAL_AURA_DEV_VERSION");

/// 应用完整展示名：Aura 附带主版本与内部开发号，标准/Pro 保持原名。
pub fn version_display_label() -> String {
    #[cfg(feature = "aura-beta")]
    {
        format!(
            "{} {} · {}",
            APP_DISPLAY_NAME,
            env!("CARGO_PKG_VERSION"),
            AURA_DEV_VERSION
        )
    }
    #[cfg(not(feature = "aura-beta"))]
    {
        APP_DISPLAY_NAME.to_string()
    }
}

/// 从工作区可执行文件路径提取 worktree 短名（`.../jlocal-build/<worktree>/src-tauri/...`）。
fn worktree_name_from_exe(path: &std::path::Path) -> Option<String> {
    let parts: Vec<&str> = path.iter().filter_map(|segment| segment.to_str()).collect();
    parts
        .windows(2)
        .find(|pair| pair[0] == "jlocal-build")
        .map(|pair| pair[1].to_string())
}

/// 从 worktree 名取开头的数字作为测试窗口代号（如 `3-lyrics-p4` -> `3`）。
fn worktree_number(worktree: &str) -> &str {
    let end = worktree
        .char_indices()
        .find(|(_, ch)| !ch.is_ascii_digit())
        .map(|(index, _)| index)
        .unwrap_or(worktree.len());
    &worktree[..end]
}

/// 主窗口标题：正式版保持品牌名；开发/测试版缩成底栏可见的 `测<编号>-<序号>`。
fn window_title_for_channel(
    channel: crate::startup_isolation::StartupChannel,
    worktree: Option<&str>,
    sequence: u32,
) -> String {
    use crate::startup_isolation::StartupChannel;
    match channel {
        StartupChannel::Official => APP_DISPLAY_NAME.to_string(),
        StartupChannel::Dev | StartupChannel::Test => {
            let number = worktree
                .map(worktree_number)
                .filter(|value| !value.is_empty())
                .unwrap_or("0");
            format!("测{number}-{sequence}")
        }
    }
}

/// 每次启动开发/测试实例，为同一 worktree 递增一个两位以内的短序号（1–99）。
fn next_test_sequence(key: &str) -> u32 {
    let safe_key: String = key
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    let path = std::env::temp_dir().join(format!("jlocal-test-window-seq-{safe_key}.txt"));
    let current = std::fs::read_to_string(&path)
        .ok()
        .and_then(|value| value.trim().parse::<u32>().ok())
        .unwrap_or(0);
    let next = if current >= 99 { 1 } else { current + 1 };
    let _ = std::fs::write(&path, next.to_string());
    next
}

/// 当前构建主窗口应显示的标题（正式版不追加测试标记）。
pub fn window_title(channel: crate::startup_isolation::StartupChannel) -> String {
    use crate::startup_isolation::StartupChannel;
    let exe_path = std::env::current_exe().ok();
    let worktree = exe_path.as_deref().and_then(worktree_name_from_exe);
    let sequence = if channel == StartupChannel::Official {
        1
    } else {
        next_test_sequence(worktree.as_deref().unwrap_or("test"))
    };
    window_title_for_channel(channel, worktree.as_deref(), sequence)
}

#[cfg(any(target_os = "windows", test))]
#[cfg(feature = "aura-beta")]
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub const WINDOWS_RUN_VALUE_NAME: &str = "Aura (Beta)";
#[cfg(any(target_os = "windows", test))]
#[cfg(all(feature = "pro-formats", not(feature = "aura-beta")))]
pub const WINDOWS_RUN_VALUE_NAME: &str = "JlocalMusic Pro";
#[cfg(any(target_os = "windows", test))]
#[cfg(not(any(feature = "pro-formats", feature = "aura-beta")))]
pub const WINDOWS_RUN_VALUE_NAME: &str = "JlocalMusic";

#[cfg(any(all(unix, not(target_os = "macos")), test))]
#[cfg(feature = "aura-beta")]
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub const LINUX_AUTOSTART_FILE: &str = "jlocalmusic-aura-beta.desktop";
#[cfg(any(all(unix, not(target_os = "macos")), test))]
#[cfg(all(feature = "pro-formats", not(feature = "aura-beta")))]
pub const LINUX_AUTOSTART_FILE: &str = "jlocalmusic-pro.desktop";
#[cfg(any(all(unix, not(target_os = "macos")), test))]
#[cfg(not(any(feature = "pro-formats", feature = "aura-beta")))]
pub const LINUX_AUTOSTART_FILE: &str = "jlocalmusic.desktop";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_follows_build_edition() {
        if cfg!(feature = "aura-beta") {
            assert_eq!(APP_IDENTIFIER, "com.jlocalmusic.aura.beta");
            assert_eq!(APP_DISPLAY_NAME, "Aura (Beta)");
            assert_eq!(AURA_DEV_VERSION, "Dev A017");
            assert_eq!(
                version_display_label(),
                format!("Aura (Beta) {} · Dev A017", env!("CARGO_PKG_VERSION"))
            );
            assert_eq!(WINDOWS_RUN_VALUE_NAME, "Aura (Beta)");
            assert_eq!(LINUX_AUTOSTART_FILE, "jlocalmusic-aura-beta.desktop");
        } else if cfg!(feature = "pro-formats") {
            assert_eq!(APP_IDENTIFIER, "com.jlocalmusic.pro");
            assert_eq!(APP_DISPLAY_NAME, "JlocalMusic Pro (Beta)");
            assert_eq!(version_display_label(), "JlocalMusic Pro (Beta)");
            // Windows Run 键值保持旧名，避免升级后遗留旧的 Pro 开机自启项。
            assert_eq!(WINDOWS_RUN_VALUE_NAME, "JlocalMusic Pro");
            assert_eq!(LINUX_AUTOSTART_FILE, "jlocalmusic-pro.desktop");
        } else {
            assert_eq!(APP_IDENTIFIER, STANDARD_APP_IDENTIFIER);
            assert_eq!(APP_DISPLAY_NAME, "JlocalMusic");
            assert_eq!(version_display_label(), "JlocalMusic");
            assert_eq!(WINDOWS_RUN_VALUE_NAME, "JlocalMusic");
            assert_eq!(LINUX_AUTOSTART_FILE, "jlocalmusic.desktop");
        }
    }

    #[test]
    fn window_title_marks_dev_and_test_builds() {
        use crate::startup_isolation::StartupChannel;

        assert_eq!(
            window_title_for_channel(StartupChannel::Official, Some("3-lyrics-p4"), 1),
            APP_DISPLAY_NAME
        );
        assert_eq!(
            window_title_for_channel(StartupChannel::Dev, Some("3-lyrics-p4"), 1),
            "测3-1"
        );
        assert_eq!(
            window_title_for_channel(StartupChannel::Dev, Some("3-lyrics-p4"), 12),
            "测3-12"
        );
        assert_eq!(
            window_title_for_channel(StartupChannel::Dev, Some("2-sidebar-nav"), 2),
            "测2-2"
        );
        assert_eq!(
            window_title_for_channel(StartupChannel::Test, None, 3),
            "测0-3"
        );
    }
}
