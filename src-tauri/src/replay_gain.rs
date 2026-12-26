//! ReplayGain 音量归一化：从音频标签读取 Track/Album Gain（dB）。
//!
//! 只依赖 lofty 已有的标签解析能力；播放入口读取一次标签并缓存到播放状态，
//! 播放过程中不再重复解析。未找到标签时返回 0 dB（不改变音量）。

use lofty::file::TaggedFileExt;
use lofty::probe::Probe;
use lofty::tag::ItemKey;

/// 增益上限/下限，防止异常标签导致音量爆炸或静音。
/// （-24 dB ≈ 放大 0.063 倍；+12 dB ≈ 放大 4 倍）
pub const MIN_GAIN_DB: f64 = -24.0;
pub const MAX_GAIN_DB: f64 = 12.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReplayGainMode {
    Off,
    Track,
    Album,
}

impl ReplayGainMode {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "track" => Self::Track,
            "album" => Self::Album,
            _ => Self::Off,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Track => "track",
            Self::Album => "album",
        }
    }

    /// 存进 AtomicU8 的编码（player 设置用）
    pub fn to_u8(self) -> u8 {
        match self {
            Self::Off => 0,
            Self::Track => 1,
            Self::Album => 2,
        }
    }

    pub fn from_u8(value: u8) -> Self {
        match value {
            1 => Self::Track,
            2 => Self::Album,
            _ => Self::Off,
        }
    }
}

/// 解析 ReplayGain 标签字符串，例如 `"-7.25 dB"`、`"+2.1 dB"`。
pub fn parse_gain_db(raw: &str) -> Option<f64> {
    let trimmed = raw.trim();
    let number = trimmed
        .strip_suffix("dB")
        .or_else(|| trimmed.strip_suffix("db"))
        .or_else(|| trimmed.strip_suffix("DB"))
        .unwrap_or(trimmed)
        .trim();
    let value: f64 = number.parse().ok()?;
    if !value.is_finite() {
        return None;
    }
    Some(clamp_gain_db(value))
}

pub fn clamp_gain_db(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    value.clamp(MIN_GAIN_DB, MAX_GAIN_DB)
}

/// 读取指定模式下的 ReplayGain 增益（dB）。
///
/// - `Off` → `None`
/// - `Track` → 只读 TRACK_GAIN
/// - `Album` → 优先 ALBUM_GAIN，缺失时回退 TRACK_GAIN（常见播放器行为）
pub fn read_replay_gain_db(path: &str, mode: ReplayGainMode) -> Option<f64> {
    if mode == ReplayGainMode::Off {
        return None;
    }
    let tagged_file = Probe::open(path).ok()?.read().ok()?;

    let mut tags: Vec<&lofty::tag::Tag> = Vec::new();
    if let Some(primary) = tagged_file.primary_tag() {
        tags.push(primary);
    }
    for tag in tagged_file.tags() {
        if !tags.iter().any(|t| std::ptr::eq(*t, tag)) {
            tags.push(tag);
        }
    }

    let keys: &[ItemKey] = match mode {
        ReplayGainMode::Track => &[ItemKey::ReplayGainTrackGain],
        ReplayGainMode::Album => &[ItemKey::ReplayGainAlbumGain, ItemKey::ReplayGainTrackGain],
        ReplayGainMode::Off => return None,
    };

    for key in keys {
        for tag in &tags {
            if let Some(raw) = tag.get_string(*key) {
                if let Some(gain) = parse_gain_db(raw) {
                    return Some(gain);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gain_strings_with_various_suffixes() {
        assert!((parse_gain_db("-7.25 dB").unwrap() + 7.25).abs() < 1e-9);
        assert!((parse_gain_db("+2.5 db").unwrap() - 2.5).abs() < 1e-9);
        assert!((parse_gain_db(" -3.0 ").unwrap() + 3.0).abs() < 1e-9);
        assert_eq!(parse_gain_db("not a number"), None);
        assert_eq!(parse_gain_db("inf dB"), None);
    }

    #[test]
    fn clamps_extreme_gain_values() {
        assert_eq!(parse_gain_db("-100 dB").unwrap(), MIN_GAIN_DB);
        assert_eq!(parse_gain_db("+50 dB").unwrap(), MAX_GAIN_DB);
        assert_eq!(clamp_gain_db(f64::NAN), 0.0);
    }

    #[test]
    fn mode_roundtrip_and_parse() {
        for mode in [
            ReplayGainMode::Off,
            ReplayGainMode::Track,
            ReplayGainMode::Album,
        ] {
            assert_eq!(ReplayGainMode::from_u8(mode.to_u8()), mode);
            assert_eq!(ReplayGainMode::parse(mode.as_str()), mode);
        }
        assert_eq!(ReplayGainMode::parse("unknown"), ReplayGainMode::Off);
    }
}
