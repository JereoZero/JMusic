//! Pro 扩展格式运行时开关。
//!
//! 标准版不编译 FFmpeg 后端，这些格式永远不支持；Pro 构建在旧版编译期白名单之上
//! 增加一层运行时开关，持久化在数据库 `settings` 表，供扫描、路径校验、播放解码、
//! 元数据提取与转换器来源判断共同读取。

#![cfg_attr(feature = "aura-beta", allow(dead_code))]

use serde::{Deserialize, Serialize};
use std::sync::{OnceLock, RwLock};

/// 数据库 settings 表键名。
pub const PRO_FORMAT_SWITCHES_SETTING_KEY: &str = "pro_format_switches";

/// 固定顺序的 Pro 扩展格式（前端设置页与命令回包共用）。
pub const PRO_FORMAT_IDS: [&str; 11] = [
    "wma", "ape", "tak", "mpc", "wv", "tta", "mka", "ac3", "eac3", "dts", "dtshd",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ProFormatSwitches {
    pub wma: bool,
    pub ape: bool,
    pub tak: bool,
    pub mpc: bool,
    pub wv: bool,
    pub tta: bool,
    pub mka: bool,
    pub ac3: bool,
    pub eac3: bool,
    pub dts: bool,
    pub dtshd: bool,
}

impl Default for ProFormatSwitches {
    fn default() -> Self {
        Self {
            wma: true,
            ape: true,
            tak: true,
            mpc: true,
            wv: true,
            tta: true,
            // 新增格式默认关闭，需要用户在开发者选项里显式开启。
            mka: false,
            ac3: false,
            eac3: false,
            dts: false,
            dtshd: false,
        }
    }
}

impl ProFormatSwitches {
    /// 从未知/缺失/损坏的设置值解析；缺省字段回到默认值（旧格式开，MKA 与裸流关）。
    pub fn from_setting(raw: Option<&str>) -> Self {
        raw.and_then(|value| serde_json::from_str::<Self>(value).ok())
            .unwrap_or_default()
    }

    pub fn to_setting_json(self) -> String {
        serde_json::to_string(&self).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn is_enabled(&self, format: &str) -> bool {
        match format.to_ascii_lowercase().as_str() {
            "wma" => self.wma,
            "ape" => self.ape,
            "tak" => self.tak,
            "mpc" => self.mpc,
            "wv" => self.wv,
            "tta" => self.tta,
            "mka" => self.mka,
            "ac3" => self.ac3,
            "eac3" => self.eac3,
            "dts" => self.dts,
            "dtshd" => self.dtshd,
            _ => false,
        }
    }

    /// 修改单个格式；未知格式返回 `false` 且不改变状态。
    pub fn set_enabled(&mut self, format: &str, enabled: bool) -> bool {
        match format.to_ascii_lowercase().as_str() {
            "wma" => self.wma = enabled,
            "ape" => self.ape = enabled,
            "tak" => self.tak = enabled,
            "mpc" => self.mpc = enabled,
            "wv" => self.wv = enabled,
            "tta" => self.tta = enabled,
            "mka" => self.mka = enabled,
            "ac3" => self.ac3 = enabled,
            "eac3" => self.eac3 = enabled,
            "dts" => self.dts = enabled,
            "dtshd" => self.dtshd = enabled,
            _ => return false,
        }
        true
    }

    pub fn entries(&self) -> Vec<ProFormatSwitchItem> {
        PRO_FORMAT_IDS
            .iter()
            .map(|format| ProFormatSwitchItem {
                format: (*format).to_string(),
                enabled: self.is_enabled(format),
            })
            .collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProFormatSwitchItem {
    pub format: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProFormatSwitchesResponse {
    pub pro_formats: bool,
    pub switches: Vec<ProFormatSwitchItem>,
}

static SWITCHES: OnceLock<RwLock<ProFormatSwitches>> = OnceLock::new();

fn cache() -> &'static RwLock<ProFormatSwitches> {
    SWITCHES.get_or_init(|| RwLock::new(ProFormatSwitches::default()))
}

pub fn current() -> ProFormatSwitches {
    *cache().read().unwrap_or_else(|error| error.into_inner())
}

fn replace(next: ProFormatSwitches) {
    *cache().write().unwrap_or_else(|error| error.into_inner()) = next;
}

/// 当前构建下某格式是否实际启用。标准版始终为 `false`。
pub fn is_enabled(format: &str) -> bool {
    if cfg!(feature = "pro-formats") {
        current().is_enabled(format)
    } else {
        false
    }
}

/// 从数据库启动加载；标准版忽略持久化值。
pub fn load_from_setting(raw: Option<&str>) {
    if cfg!(feature = "pro-formats") {
        replace(ProFormatSwitches::from_setting(raw));
    } else {
        replace(ProFormatSwitches::default());
    }
}

pub fn current_response() -> ProFormatSwitchesResponse {
    if cfg!(feature = "pro-formats") {
        ProFormatSwitchesResponse {
            pro_formats: true,
            switches: current().entries(),
        }
    } else {
        ProFormatSwitchesResponse {
            pro_formats: false,
            switches: Vec::new(),
        }
    }
}

/// 基于当前状态计算切换后的结果；标准版或未知格式返回错误，不写缓存。
pub fn next_for_toggle(format: &str, enabled: bool) -> Result<ProFormatSwitches, String> {
    if !cfg!(feature = "pro-formats") {
        return Err("仅 Pro 版支持 Pro 扩展格式开关".to_string());
    }
    let mut next = current();
    if !next.set_enabled(format, enabled) {
        return Err(format!("未知的 Pro 扩展格式: {format}"));
    }
    Ok(next)
}

/// 持久化成功后应用到进程内缓存。
pub fn apply(next: ProFormatSwitches) {
    if cfg!(feature = "pro-formats") {
        replace(next);
    }
}

#[cfg(test)]
pub mod test_support {
    use super::*;
    use std::sync::Mutex;

    static TEST_MUTEX: Mutex<()> = Mutex::new(());

    /// 串行化会修改全局开关的测试，并在离开作用域时恢复进入前的状态。
    pub struct SwitchGuard {
        _lock: std::sync::MutexGuard<'static, ()>,
        previous: ProFormatSwitches,
    }

    impl Drop for SwitchGuard {
        fn drop(&mut self) {
            replace(self.previous);
        }
    }

    pub fn lock_with(mutate: impl FnOnce(&mut ProFormatSwitches)) -> SwitchGuard {
        let lock = TEST_MUTEX
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let previous = current();
        let mut next = previous;
        mutate(&mut next);
        replace(next);
        SwitchGuard {
            _lock: lock,
            previous,
        }
    }

    pub fn lock_default() -> SwitchGuard {
        lock_with(|_| {})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_keep_legacy_formats_on_and_new_gated_formats_off() {
        let switches = ProFormatSwitches::default();
        for format in ["wma", "ape", "tak", "mpc", "wv", "tta"] {
            assert!(switches.is_enabled(format), "{format} should default on");
            assert!(switches.is_enabled(&format.to_uppercase()));
        }
        for format in ["mka", "ac3", "eac3", "dts", "dtshd"] {
            assert!(!switches.is_enabled(format), "{format} should default off");
        }
        assert!(!switches.is_enabled("wvc"));
        assert!(!switches.is_enabled("thd"));
        assert!(!switches.is_enabled("unknown"));
    }

    #[test]
    fn setting_parser_handles_missing_partial_and_invalid_values() {
        assert_eq!(
            ProFormatSwitches::from_setting(None),
            ProFormatSwitches::default()
        );
        let partial = ProFormatSwitches::from_setting(Some(
            r#"{"mka":true,"ac3":true,"eac3":true,"dts":true,"dtshd":true}"#,
        ));
        assert!(partial.mka);
        assert!(partial.ac3);
        assert!(partial.eac3);
        assert!(partial.dts);
        assert!(partial.dtshd);
        assert!(partial.wma);
        assert!(partial.mpc);
        let legacy = ProFormatSwitches::from_setting(Some(r#"{"wma":false,"unknown":true}"#));
        assert!(!legacy.wma);
        assert!(legacy.ape);
        assert!(!legacy.mka);
        assert!(!legacy.ac3);
        assert_eq!(
            ProFormatSwitches::from_setting(Some("not-json")),
            ProFormatSwitches::default()
        );
    }

    #[test]
    fn set_enabled_and_entries_keep_fixed_order() {
        let mut switches = ProFormatSwitches::default();
        for format in ["MKA", "AC3", "EAC3", "DTS", "DTSHD"] {
            assert!(switches.set_enabled(format, true), "{format}");
        }
        assert!(switches.mka);
        assert!(switches.ac3);
        assert!(switches.eac3);
        assert!(switches.dts);
        assert!(switches.dtshd);
        assert!(!switches.set_enabled("wvc", true));
        assert!(!switches.set_enabled("thd", true));
        let entries = switches.entries();
        let ids: Vec<&str> = entries.iter().map(|entry| entry.format.as_str()).collect();
        assert_eq!(ids, PRO_FORMAT_IDS);
        assert!(
            entries.iter().all(|entry| entry.enabled),
            "all gated formats should now be enabled"
        );
        assert_eq!(entries.len(), 11);
    }

    #[test]
    fn setting_round_trips_through_json() {
        let switches = ProFormatSwitches {
            wma: false,
            mka: true,
            ..Default::default()
        };
        let parsed = ProFormatSwitches::from_setting(Some(&switches.to_setting_json()));
        assert_eq!(parsed, switches);
    }

    #[test]
    fn runtime_toggle_respects_build_edition() {
        let _guard = test_support::lock_with(|switches| switches.mka = false);
        if cfg!(feature = "pro-formats") {
            let next = next_for_toggle("mka", true).expect("pro toggle should validate");
            assert!(next.mka);
            apply(next);
            assert!(is_enabled("mka"));
            assert!(next_for_toggle("wvc", true).is_err());
        } else {
            assert!(!is_enabled("wma"));
            assert!(next_for_toggle("mka", true).is_err());
            assert!(!current_response().pro_formats);
            assert!(current_response().switches.is_empty());
        }
    }
}
