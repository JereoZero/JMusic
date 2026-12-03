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

/// 仅判断是否为可播放格式（NORMAL + ENCRYPTED），排除 wma/ape 等不支持格式。
/// 用于播放入口校验和扫描时的 supported 判定，避免不支持的格式进入库中导致播放失败。
pub fn is_playable_extension(ext: &str) -> bool {
    let ext_lower = ext.to_lowercase();
    NORMAL_AUDIO_EXTENSIONS.contains(&ext_lower.as_str())
        || ENCRYPTED_AUDIO_EXTENSIONS.contains(&ext_lower.as_str())
}

pub fn is_encrypted_extension(ext: &str) -> bool {
    ENCRYPTED_AUDIO_EXTENSIONS.contains(&ext.to_lowercase().as_str())
}

// 播放器配置
pub const PROGRESS_EMIT_INTERVAL_MS: u64 = 250;
