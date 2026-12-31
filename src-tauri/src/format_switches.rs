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

/// 当前构建是否启用 `pro-formats`（标准版始终为 `false`）。
pub const PRO_FORMATS_ENABLED: bool = cfg!(feature = "pro-formats");

/// 定义 Pro 扩展格式清单的唯一真源：固定顺序 ID、持久化结构、默认值与查找表
/// 都由同一张表生成，避免新增格式时多处漏改。
macro_rules! define_pro_format_switches {
    ($( $field:ident : $id:literal => $default:expr ),+ $(,)?) => {
        /// 固定顺序的 Pro 扩展格式（前端设置页与命令回包共用）。
        pub const PRO_FORMAT_IDS: &[&str] = &[$( $id ),+];

        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
        #[serde(default)]
        pub struct ProFormatSwitches {
            $( pub $field: bool, )+
        }

        impl Default for ProFormatSwitches {
            fn default() -> Self {
                Self {
                    $( $field: $default, )+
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
                    $( $id => self.$field, )+
                    _ => false,
                }
            }

            /// 修改单个格式；未知格式返回 `false` 且不改变状态。
            pub fn set_enabled(&mut self, format: &str, enabled: bool) -> bool {
                match format.to_ascii_lowercase().as_str() {
                    $( $id => self.$field = enabled, )+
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
    };
}

define_pro_format_switches! {
    wma: "wma" => true,
    ape: "ape" => true,
    tak: "tak" => true,
    mpc: "mpc" => true,
    wv: "wv" => true,
    tta: "tta" => true,
    // 新增格式默认关闭，需要用户在开发者选项里显式开启。
    mka: "mka" => false,
    ac3: "ac3" => false,
    eac3: "eac3" => false,
    dts: "dts" => false,
    dtshd: "dtshd" => false,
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
    if PRO_FORMATS_ENABLED {
        current().is_enabled(format)
    } else {
        false
    }
}

/// 从数据库启动加载；标准版忽略持久化值。
pub fn load_from_setting(raw: Option<&str>) {
    if PRO_FORMATS_ENABLED {
        replace(ProFormatSwitches::from_setting(raw));
    } else {
        replace(ProFormatSwitches::default());
    }
}

pub fn current_response() -> ProFormatSwitchesResponse {
    if PRO_FORMATS_ENABLED {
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
    if !PRO_FORMATS_ENABLED {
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
    if PRO_FORMATS_ENABLED {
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
