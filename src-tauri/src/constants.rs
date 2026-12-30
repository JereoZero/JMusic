// 音频格式配置
pub const NORMAL_AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "wav", "ogg", "m4a", "aac", "alac", "dsd", "dsf", "dff", "aif", "aiff", "opus",
    "caf", "oga",
];

/// 加密格式扩展名（NCM / QQ 音乐 QMC 系列）。
/// 原先 ncm.rs / qmc.rs 两个微型模块只做扩展名判断，这里合并为唯一真源。
pub const ENCRYPTED_AUDIO_EXTENSIONS: &[&str] = &[
    "ncm", "qmc", "qmc0", "qmc2", "qmc3", "qmc4", "qmc6", "qmc8", "qmcflac", "qmcogg", "mflac",
    "mflac0", "mgg", "mgg0", "mgg1", "mggl", "mmp4", "tkm",
];

/// 需要外部转码处理的历史不支持格式列表（批量转码工具使用）。
///
/// 注意：播放/曲库扫描是否支持应以 `is_library_audio_extension` 为准；
/// Pro 构建会在运行时开关开启时把 WMA / APE / TAK / MPC / WavPack / TTA / MKA
/// 与 AC-3 / E-AC-3 / DTS / DTS-HD 裸流纳入正常曲库格式，关闭开关或标准版仍按
/// 不支持格式占位处理。
pub const UNSUPPORTED_AUDIO_EXTENSIONS: &[&str] = &[
    "wma", "ape", "tak", "mpc", "wv", "wvc", "tta", "mka", "ac3", "eac3", "dts", "dtshd",
];

/// 不支持格式占位记录的固定字段值（扫描写入与升级迁移识别共用）。
pub const UNSUPPORTED_PLACEHOLDER_ARTIST: &str = "无法播放";
pub const UNSUPPORTED_PLACEHOLDER_ALBUM: &str = "不支持的格式";

/// 受 Pro 运行时开关控制的全部扩展名（含标准版永远关闭的 Pro 专属格式）。
///
/// 与编译期 `pro-formats` 特性无关；用于入口校验与解码前的显式拒绝，避免
/// Symphonia 等内建能力在开关关闭时绕过白名单。
pub const PRO_GATED_AUDIO_EXTENSIONS: &[&str] = &[
    "wma", "ape", "tak", "mpc", "wv", "tta", "mka", "ac3", "eac3", "dts", "dtshd",
];

pub fn is_pro_gated_audio_extension(ext: &str) -> bool {
    PRO_GATED_AUDIO_EXTENSIONS.contains(&ext.to_lowercase().as_str())
}

/// Pro 构建（`pro-formats`）可提供的额外曲库/播放格式全集。
///
/// 实际是否启用还要经过 `format_switches` 运行时开关（旧格式默认开，MKA 与裸流默认关）。
/// 标准构建不编译 FFmpeg 后端，也不能在曲库/入口接受这些文件，仍按不支持处理。
#[cfg(feature = "pro-formats")]
pub const PRO_LIBRARY_AUDIO_EXTENSIONS: &[&str] = PRO_GATED_AUDIO_EXTENSIONS;

#[cfg(not(feature = "pro-formats"))]
pub const PRO_LIBRARY_AUDIO_EXTENSIONS: &[&str] = &[];

/// 该扩展名属于 Pro 扩展格式且当前运行时开关已开启。
pub fn is_pro_library_extension_enabled(ext: &str) -> bool {
    let ext_lower = ext.to_lowercase();
    PRO_LIBRARY_AUDIO_EXTENSIONS.contains(&ext_lower.as_str())
        && crate::format_switches::is_enabled(&ext_lower)
}

/// 当前构建下曲库扫描与正常歌曲处理认可的音频扩展名（不含加密格式）。
pub fn is_library_audio_extension(ext: &str) -> bool {
    let ext_lower = ext.to_lowercase();
    let ext = ext_lower.as_str();
    NORMAL_AUDIO_EXTENSIONS.contains(&ext) || is_pro_library_extension_enabled(ext)
}

/// 当前构建下仍按「不支持格式」处理（转换器计数/转码、占位记录）的扩展名。
///
/// Pro 构建已将 `PRO_LIBRARY_AUDIO_EXTENSIONS` 纳入正常曲库，这些格式不再计入
/// 转换器的不支持来源，避免把可播放文件重复转出副本。
pub fn is_unsupported_audio_extension(ext: &str) -> bool {
    let ext_lower = ext.to_lowercase();
    UNSUPPORTED_AUDIO_EXTENSIONS.contains(&ext_lower.as_str())
        && !is_library_audio_extension(&ext_lower)
}

/// 播放入口校验：正常/曲库格式 + 加密格式。
pub fn is_playable_extension(ext: &str) -> bool {
    is_library_audio_extension(ext) || is_encrypted_extension(ext)
}

/// 当前构建下前端应视为“可播放”的扩展名集合（小写）。
///
/// 供前端能力查询使用，保证标准版与 Pro 版共用同一套前端资源时，
/// 歌曲行的可播放状态、隐藏列表的“格式不支持”标记与后端白名单一致。
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub fn supported_playback_extensions() -> Vec<&'static str> {
    NORMAL_AUDIO_EXTENSIONS
        .iter()
        .copied()
        .chain(
            PRO_LIBRARY_AUDIO_EXTENSIONS
                .iter()
                .copied()
                .filter(|ext| is_pro_library_extension_enabled(ext)),
        )
        .chain(ENCRYPTED_AUDIO_EXTENSIONS.iter().copied())
        .collect()
}

pub fn is_encrypted_extension(ext: &str) -> bool {
    ENCRYPTED_AUDIO_EXTENSIONS.contains(&ext.to_lowercase().as_str())
}

// 播放器配置
pub const PROGRESS_EMIT_INTERVAL_MS: u64 = 250;

/// 目录树遍历的最大深度，**扫描器与路径校验白名单共用同一个上限**。
///
/// 原先两处各自写死 50（scanner 的 `max_depth(50)` 与
/// `path_validator::MAX_SECONDARY_SCAN_DEPTH`）。50 层对绝大多数曲库足够，
/// 但「歌手/专辑/CD/碟/版本」这类多层归档、或经符号链接再套一层目录树时会撞上限，
/// 表现为深层目录静默扫不到。
///
/// 提到 512 后仍然保留上限作为兜底：walkdir 自带符号链接成环检测
/// （成环时产出 Err 条目而非死循环），这里只是防止病态目录树拖垮遍历。
///
/// 必须是同一个值：扫描器能跟进多深，白名单就要登记多深，否则会出现
/// 「歌曲以链接路径入库、canonicalize 后被判越权」的幽灵歌。
pub const MAX_SCAN_DEPTH: usize = 512;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_and_playback_extensions_are_checked_separately() {
        let _guard = crate::format_switches::test_support::lock_default();
        assert!(is_library_audio_extension("FLAC"));
        assert!(is_library_audio_extension("OGA"));
        assert!(is_playable_extension("flac"));
        assert!(is_playable_extension("oga"));
        assert!(is_playable_extension("ncm"));
        assert!(!is_library_audio_extension("ncm"));
        assert_eq!(
            is_library_audio_extension("wma"),
            cfg!(feature = "pro-formats")
        );
    }

    #[test]
    fn pro_formats_are_library_supported_only_with_feature() {
        let _guard = crate::format_switches::test_support::lock_default();
        for ext in [
            "wma", "ape", "tak", "mpc", "wv", "tta", "WMA", "APE", "TAK", "MPC",
        ] {
            assert_eq!(
                is_library_audio_extension(ext),
                cfg!(feature = "pro-formats"),
                "{ext} library support should follow pro-formats feature"
            );
            assert_eq!(
                is_playable_extension(ext),
                cfg!(feature = "pro-formats"),
                "{ext} playability should follow pro-formats feature"
            );
        }
        assert!(!is_playable_extension("wvc"));
    }

    #[test]
    fn unsupported_conversion_extensions_follow_build_capabilities() {
        let _guard = crate::format_switches::test_support::lock_default();
        assert_eq!(
            is_unsupported_audio_extension("wma"),
            !cfg!(feature = "pro-formats"),
            "wma should only remain a conversion source outside Pro builds"
        );
        assert_eq!(
            is_unsupported_audio_extension("WV"),
            !cfg!(feature = "pro-formats")
        );
        assert_eq!(
            is_unsupported_audio_extension("tta"),
            !cfg!(feature = "pro-formats")
        );
        assert_eq!(
            is_unsupported_audio_extension("ape"),
            !cfg!(feature = "pro-formats"),
            "ape should only remain a conversion source outside Pro builds"
        );
        assert_eq!(
            is_unsupported_audio_extension("tak"),
            !cfg!(feature = "pro-formats"),
            "tak should only remain a conversion source outside Pro builds"
        );
        assert_eq!(
            is_unsupported_audio_extension("mpc"),
            !cfg!(feature = "pro-formats"),
            "mpc should only remain a conversion source outside Pro builds"
        );
        assert!(!is_library_audio_extension("mp+"));
        assert!(!is_library_audio_extension("mpp"));
        assert!(is_unsupported_audio_extension("wvc"));
        assert!(!is_unsupported_audio_extension("flac"));
    }

    #[test]
    fn supported_playback_extensions_match_build_capabilities() {
        let _guard = crate::format_switches::test_support::lock_default();
        let supported = supported_playback_extensions();
        assert!(supported.contains(&"oga"));
        assert!(supported.contains(&"opus"));
        assert!(supported.contains(&"ncm"));
        for ext in ["wma", "ape", "tak", "mpc", "wv", "tta"] {
            assert_eq!(
                supported.contains(&ext),
                cfg!(feature = "pro-formats"),
                "{ext} capability should follow pro-formats feature"
            );
        }
        assert!(!supported.contains(&"mka"));
        for ext in ["ac3", "eac3", "dts", "dtshd"] {
            assert!(!supported.contains(&ext), "{ext} is gated off by default");
        }
        assert!(!supported.contains(&"wvc"));
    }

    #[test]
    fn mka_defaults_unsupported_and_follows_runtime_switch_only_in_pro() {
        {
            let _guard = crate::format_switches::test_support::lock_default();
            assert!(!is_library_audio_extension("mka"));
            assert!(!is_playable_extension("MKA"));
            assert!(is_unsupported_audio_extension("mka"));
        }
        #[cfg(feature = "pro-formats")]
        {
            let _guard = crate::format_switches::test_support::lock_with(|switches| {
                switches.mka = true;
            });
            assert!(is_library_audio_extension("mka"));
            assert!(is_playable_extension("MKA"));
            assert!(!is_unsupported_audio_extension("mka"));
            assert!(supported_playback_extensions().contains(&"mka"));
        }
    }

    #[test]
    fn raw_stream_formats_default_unsupported_and_follow_runtime_switches_only_in_pro() {
        {
            let _guard = crate::format_switches::test_support::lock_default();
            for ext in ["ac3", "eac3", "dts", "dtshd"] {
                assert!(!is_library_audio_extension(ext), "{ext}");
                assert!(!is_playable_extension(&ext.to_uppercase()), "{ext}");
                assert!(is_unsupported_audio_extension(ext), "{ext}");
                assert!(is_pro_gated_audio_extension(ext), "{ext}");
            }
            assert!(!is_pro_gated_audio_extension("thd"));
        }
        #[cfg(feature = "pro-formats")]
        {
            let _guard = crate::format_switches::test_support::lock_with(|switches| {
                switches.ac3 = true;
                switches.eac3 = true;
                switches.dts = true;
                switches.dtshd = true;
            });
            for ext in ["ac3", "eac3", "dts", "dtshd"] {
                assert!(is_library_audio_extension(ext), "{ext}");
                assert!(is_playable_extension(&ext.to_uppercase()), "{ext}");
                assert!(!is_unsupported_audio_extension(ext), "{ext}");
                assert!(
                    supported_playback_extensions().contains(&ext),
                    "{ext} capability"
                );
            }
        }
    }
}
