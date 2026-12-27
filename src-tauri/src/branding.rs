//! 标准版 / Pro 版的编译期应用身份常量。
//!
//! Pro 构建启用 Cargo feature `pro-formats`，前端 edition 由 `.env.pro` 切换。
//! 两版使用不同的应用标识：应用数据目录、单实例锁、开机自启项与日志目录随之隔离；
//! 曲库指针仍共用标准版数据目录下的 `library-root`，让两版指向同一主音乐文件夹，
//! 共享 `<主音乐文件夹>/.jlocal/music.db` 与 `JlocalData`。

/// 标准版应用标识（也是两版共享的曲库指针所在目录名）。
pub const STANDARD_APP_IDENTIFIER: &str = "com.jlocalmusic.app";

#[cfg(feature = "pro-formats")]
pub const APP_IDENTIFIER: &str = "com.jlocalmusic.pro";
#[cfg(not(feature = "pro-formats"))]
pub const APP_IDENTIFIER: &str = STANDARD_APP_IDENTIFIER;

#[cfg(feature = "pro-formats")]
pub const APP_DISPLAY_NAME: &str = "JlocalMusic Pro";
#[cfg(not(feature = "pro-formats"))]
pub const APP_DISPLAY_NAME: &str = "JlocalMusic";

#[cfg(any(target_os = "windows", test))]
#[cfg(feature = "pro-formats")]
pub const WINDOWS_RUN_VALUE_NAME: &str = "JlocalMusic Pro";
#[cfg(any(target_os = "windows", test))]
#[cfg(not(feature = "pro-formats"))]
pub const WINDOWS_RUN_VALUE_NAME: &str = "JlocalMusic";

#[cfg(any(all(unix, not(target_os = "macos")), test))]
#[cfg(feature = "pro-formats")]
pub const LINUX_AUTOSTART_FILE: &str = "jlocalmusic-pro.desktop";
#[cfg(any(all(unix, not(target_os = "macos")), test))]
#[cfg(not(feature = "pro-formats"))]
pub const LINUX_AUTOSTART_FILE: &str = "jlocalmusic.desktop";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_follows_build_edition() {
        if cfg!(feature = "pro-formats") {
            assert_eq!(APP_IDENTIFIER, "com.jlocalmusic.pro");
            assert_eq!(APP_DISPLAY_NAME, "JlocalMusic Pro");
            assert_eq!(WINDOWS_RUN_VALUE_NAME, "JlocalMusic Pro");
            assert_eq!(LINUX_AUTOSTART_FILE, "jlocalmusic-pro.desktop");
        } else {
            assert_eq!(APP_IDENTIFIER, STANDARD_APP_IDENTIFIER);
            assert_eq!(APP_DISPLAY_NAME, "JlocalMusic");
            assert_eq!(WINDOWS_RUN_VALUE_NAME, "JlocalMusic");
            assert_eq!(LINUX_AUTOSTART_FILE, "jlocalmusic.desktop");
        }
    }
}
