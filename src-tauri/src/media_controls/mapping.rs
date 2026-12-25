//! 平台无关的纯映射与清洗逻辑（macOS / Windows / fallback 共享）。
//!
//! 不调用任何系统 Now Playing / SMTC API，可在无音频设备、无权限条件下做单测。

/// 字符串是否为空（忽略首尾空白）。
pub(crate) fn is_blank(s: &str) -> bool {
    s.trim().is_empty()
}

/// 取出封面 base64 的有效载荷：去掉 `data:...;base64,` 前缀并 trim；空白/空返回 None。
/// 返回原始切片（不复制），调用方再做 base64 解码。
pub(crate) fn artwork_payload(artwork_base64: &str) -> Option<&str> {
    let trimmed = artwork_base64.trim();
    if trimmed.is_empty() {
        return None;
    }
    let payload = trimmed.split(',').next_back().unwrap_or(trimmed);
    if payload.is_empty() {
        None
    } else {
        Some(payload)
    }
}

/// 解码 base64 封面；解码失败或字节为空返回 None（不区分错误原因，与原语义一致）。
pub(crate) fn decode_base64_payload(payload: &str) -> Option<Vec<u8>> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    let bytes = STANDARD.decode(payload).ok()?;
    if bytes.is_empty() {
        None
    } else {
        Some(bytes)
    }
}

/// 有效时长：仅接受有限且 > 0 的值；其余返回 None。
pub(crate) fn valid_duration(duration: Option<f64>) -> Option<f64> {
    duration.filter(|d| d.is_finite() && *d > 0.0)
}

/// 进度位置下限保护：负数与 NaN 归零（`f64::max` 在 NaN 时返回另一操作数 0.0，与原行为一致）。
pub(crate) fn clamp_position(position: f64) -> f64 {
    position.max(0.0)
}

/// 播放速率：播放中 1.0，暂停/停止 0.0。
pub(crate) fn playback_rate(is_playing: bool) -> f64 {
    if is_playing {
        1.0
    } else {
        0.0
    }
}

/// macOS MPNowPlayingPlaybackState 编码：1 = Playing, 2 = Paused。
pub(crate) fn playback_state_code(is_playing: bool) -> usize {
    if is_playing {
        1
    } else {
        2
    }
}

/// Windows `Foundation.TimeSpan` 使用 100ns 为单位；秒 → ticks。
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) const TICKS_PER_SECOND: f64 = 10_000_000.0;

/// 秒 → 100ns ticks（负数/NaN/Inf → 0，饱和到 i64::MAX）。
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn seconds_to_ticks(seconds: f64) -> i64 {
    if !seconds.is_finite() || seconds <= 0.0 {
        return 0;
    }
    let ticks = (seconds * TICKS_PER_SECOND).round();
    if ticks >= i64::MAX as f64 {
        i64::MAX
    } else {
        ticks as i64
    }
}

/// 100ns ticks → 秒（负数归零）。
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn ticks_to_seconds(ticks: i64) -> f64 {
    ticks.max(0) as f64 / TICKS_PER_SECOND
}

/// Windows SMTC 时间线：返回 `(end_ticks, position_ticks)`。
///
/// - 无有效时长时 end=0、position=0（避免进度条显示无意义位置）；
/// - 有有效时长时 position 限制在 `[0, end]`，与 macOS 的 `clamp_position` 语义对齐。
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn timeline_ticks(duration: Option<f64>, position: f64) -> (i64, i64) {
    let Some(duration) = valid_duration(duration) else {
        return (0, 0);
    };
    let end = seconds_to_ticks(duration);
    let position = seconds_to_ticks(clamp_position(position).min(duration));
    (end, position.min(end))
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine as _};

    #[test]
    fn is_blank_handles_empty_and_whitespace() {
        assert!(is_blank(""));
        assert!(is_blank("   \t\n "));
        assert!(!is_blank("a"));
        assert!(!is_blank("  title  "));
    }

    #[test]
    fn artwork_payload_strips_data_uri_prefix() {
        assert_eq!(
            artwork_payload("data:image/png;base64,abc123"),
            Some("abc123")
        );
        assert_eq!(artwork_payload("plainpayload"), Some("plainpayload"));
        assert_eq!(artwork_payload("  spaced  "), Some("spaced"));
    }

    #[test]
    fn artwork_payload_none_for_blank_or_empty_segment() {
        assert_eq!(artwork_payload(""), None);
        assert_eq!(artwork_payload("   "), None);
        // 前缀后为空段
        assert_eq!(artwork_payload("data:image/png;base64,"), None);
    }

    #[test]
    fn decode_base64_roundtrip_and_rejects_garbage() {
        let raw = b"hello jlocal cover";
        let encoded = STANDARD.encode(raw);
        let decoded = decode_base64_payload(&encoded).expect("decode should succeed");
        assert_eq!(decoded, raw);
        // 非法 base64 / 空字节 → None
        assert!(decode_base64_payload("!!!not-base64!!!").is_none());
        assert!(decode_base64_payload("").is_none());
    }

    #[test]
    fn valid_duration_filters_non_finite_and_non_positive() {
        assert_eq!(valid_duration(Some(12.5)), Some(12.5));
        assert_eq!(valid_duration(Some(0.0)), None);
        assert_eq!(valid_duration(Some(-3.0)), None);
        assert_eq!(valid_duration(Some(f64::NAN)), None);
        assert_eq!(valid_duration(Some(f64::INFINITY)), None);
        assert_eq!(valid_duration(None), None);
    }

    #[test]
    fn clamp_position_floors_negative_and_nan_to_zero() {
        assert_eq!(clamp_position(0.0), 0.0);
        assert_eq!(clamp_position(12.4), 12.4);
        assert_eq!(clamp_position(-2.7), 0.0);
        // NaN 经 f64::max 返回另一操作数 0.0（与原行为一致）
        assert_eq!(clamp_position(f64::NAN), 0.0);
    }

    #[test]
    fn playback_rate_and_state_code_map_playing_state() {
        assert_eq!(playback_rate(true), 1.0);
        assert_eq!(playback_rate(false), 0.0);
        assert_eq!(playback_state_code(true), 1);
        assert_eq!(playback_state_code(false), 2);
    }

    #[test]
    fn ticks_convert_seconds_and_saturate_invalid_values() {
        assert_eq!(seconds_to_ticks(0.0), 0);
        assert_eq!(seconds_to_ticks(-1.5), 0);
        assert_eq!(seconds_to_ticks(f64::NAN), 0);
        assert_eq!(seconds_to_ticks(f64::INFINITY), 0);
        assert_eq!(seconds_to_ticks(1.0), 10_000_000);
        assert_eq!(seconds_to_ticks(1.5), 15_000_000);
        assert_eq!(seconds_to_ticks(1e20), i64::MAX);
        assert_eq!(ticks_to_seconds(10_000_000), 1.0);
        assert_eq!(ticks_to_seconds(-10), 0.0);
    }

    #[test]
    fn timeline_ticks_clamps_position_and_handles_missing_duration() {
        assert_eq!(timeline_ticks(None, 12.0), (0, 0));
        assert_eq!(timeline_ticks(Some(0.0), 12.0), (0, 0));
        assert_eq!(timeline_ticks(Some(10.0), 3.5), (100_000_000, 35_000_000));
        // 负位置归零；超出时长夹到时長末端
        assert_eq!(timeline_ticks(Some(10.0), -2.0), (100_000_000, 0));
        assert_eq!(timeline_ticks(Some(10.0), 99.0), (100_000_000, 100_000_000));
    }
}
