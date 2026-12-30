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
}
