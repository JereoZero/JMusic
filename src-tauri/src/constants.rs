// 音频格式配置
pub const NORMAL_AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "wav", "ogg", "m4a", "aac", "alac", "dsd", "dsf", "dff", "aif", "aiff", "opus",
    "caf",
];

/// 加密格式扩展名（NCM / QQ 音乐 QMC 系列）。
/// 原先 ncm.rs / qmc.rs 两个微型模块只做扩展名判断，这里合并为唯一真源。
pub const ENCRYPTED_AUDIO_EXTENSIONS: &[&str] = &[
    "ncm", "qmc", "qmc0", "qmc2", "qmc3", "qmc4", "qmc6", "qmc8", "qmcflac", "qmcogg", "mflac",
    "mflac0", "mgg", "mgg0", "mgg1", "mggl", "mmp4", "tkm",
];

pub const UNSUPPORTED_AUDIO_EXTENSIONS: &[&str] = &["wma", "ape", "wv", "wvc", "tta"];

/// 仅由播放后端支持、暂不纳入曲库扫描的扩展名。
///
/// 播放格式分支只往这里放行并验证“能出声”，扫描/元数据收口时再迁入
/// `NORMAL_AUDIO_EXTENSIONS`，避免解码分支影响曲库扫描结果。
pub const PLAYBACK_ONLY_AUDIO_EXTENSIONS: &[&str] = &[];

/// 曲库扫描与正常歌曲处理认可的音频扩展名（不含仅播放格式与加密格式）。
pub fn is_library_audio_extension(ext: &str) -> bool {
    NORMAL_AUDIO_EXTENSIONS.contains(&ext.to_lowercase().as_str())
}

/// 播放入口校验：正常格式 + 加密格式 + 仅播放格式。
pub fn is_playable_extension(ext: &str) -> bool {
    let ext_lower = ext.to_lowercase();
    NORMAL_AUDIO_EXTENSIONS.contains(&ext_lower.as_str())
        || ENCRYPTED_AUDIO_EXTENSIONS.contains(&ext_lower.as_str())
        || PLAYBACK_ONLY_AUDIO_EXTENSIONS.contains(&ext_lower.as_str())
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
        assert!(is_library_audio_extension("FLAC"));
        assert!(is_playable_extension("flac"));
        assert!(is_playable_extension("ncm"));
        assert!(!is_library_audio_extension("ncm"));
        assert!(!is_library_audio_extension("wma"));
    }
}
