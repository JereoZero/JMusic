//! 封面 / 缩略图缓存目录的统一解析。
//!
//! `cover_store`（原图落盘）与 `thumbnail`（分档缩略图）原先各自缓存一份
//! 「本地数据目录 → 子目录」的解析结果，目录在进程生命周期内不会变，
//! 这里合并为一份带进程内缓存的解析器，避免两处重复解析环境变量 / 重复建目录。

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

static CACHE: Mutex<Option<HashMap<String, Result<PathBuf, String>>>> = Mutex::new(None);

fn resolve(name: &str) -> Result<PathBuf, String> {
    let dir = crate::paths::get_local_data_dir()?.join(name);
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create {name} directory: {e}"))?;
    }
    Ok(dir)
}

/// 解析本地数据目录下名为 `name` 的缓存子目录（不存在则创建），结果进程内缓存。
///
/// 锁中毒（其他线程 panic）时降级为直接解析，不走缓存但功能正常。
pub fn resolve_data_subdir(name: &str) -> Result<PathBuf, String> {
    let name_owned = name.to_string();
    if let Ok(mut cache) = CACHE.lock() {
        if let Some(map) = cache.as_ref() {
            if let Some(entry) = map.get(&name_owned) {
                return entry.clone();
            }
        }
        let resolved = resolve(name);
        if cache.is_none() {
            *cache = Some(HashMap::new());
        }
        if let Some(map) = cache.as_mut() {
            map.insert(name_owned, resolved.clone());
        }
        return resolved;
    }
    resolve(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn second_call_reuses_resolved_dir() {
        let first = resolve_data_subdir("unit-test-subdir");
        let second = resolve_data_subdir("unit-test-subdir");
        assert_eq!(first.as_ref().ok(), second.as_ref().ok());
    }
}
