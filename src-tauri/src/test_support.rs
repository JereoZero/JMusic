//! 测试专用公共辅助：FFmpeg/FFprobe 相关测试的严格开关。
//!
//! 默认行为保持与既有测试一致：缺少 FFmpeg/FFprobe 时打印提示并跳过。
//! 设置 `JLOCAL_REQUIRE_FFMPEG=1`（也接受 `true`/`yes`/`on`）后，
//! 需要 FFmpeg/FFprobe 的测试若找不到工具会直接失败，不允许静默跳过。

/// 解析 `JLOCAL_REQUIRE_FFMPEG` 的原始值；忽略大小写与首尾空白。
pub(crate) fn env_requires_ffmpeg(raw: Option<&str>) -> bool {
    raw.is_some_and(|value| {
        matches!(
            value.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

/// 当前进程是否启用了 FFmpeg 测试严格模式。
pub(crate) fn requires_ffmpeg() -> bool {
    env_requires_ffmpeg(std::env::var("JLOCAL_REQUIRE_FFMPEG").ok().as_deref())
}

/// 需要 FFmpeg/FFprobe 的测试发现工具缺失时的统一处理：
/// 严格模式直接 panic 使测试失败；默认模式打印跳过提示，由调用方 return。
pub(crate) fn skip_or_fail_missing_tool(tool: &str, context: &str) {
    if requires_ffmpeg() {
        let raw = std::env::var("JLOCAL_REQUIRE_FFMPEG").unwrap_or_default();
        panic!(
            "JLOCAL_REQUIRE_FFMPEG={raw} 要求 FFmpeg/FFprobe 测试不得跳过，但未找到 {tool}（{context}）。\
             请把 ffmpeg/ffprobe 所在目录加入 PATH 后重试。"
        );
    }
    eprintln!(
        "skipping {context}: {tool} not available (set JLOCAL_REQUIRE_FFMPEG=1 to fail instead)"
    );
}

#[cfg(test)]
mod tests {
    use super::env_requires_ffmpeg;

    #[test]
    fn strict_flag_parses_truthy_values_only() {
        for value in ["1", "true", "TRUE", " yes ", "On"] {
            assert!(env_requires_ffmpeg(Some(value)), "value={value:?}");
        }
        for value in [
            None,
            Some(""),
            Some("0"),
            Some("false"),
            Some("no"),
            Some("2"),
        ] {
            assert!(!env_requires_ffmpeg(value), "value={value:?}");
        }
    }
}
