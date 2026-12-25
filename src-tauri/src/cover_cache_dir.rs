//! 封面 / 缩略图缓存目录的统一解析。
//!
//! `cover_store`（原图落盘）与 `thumbnail`（分档缩略图）原先各自缓存一份
//! 「本地数据目录 → 子目录」的解析结果，目录在进程生命周期内不会变，
//! 这里合并为一份带进程内缓存的解析器，避免两处重复解析环境变量 / 重复建目录。

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// 只缓存成功解析的目录：瞬时失败（磁盘满、权限、数据目录暂不可用）不能
/// 永久留在缓存里，否则恢复后整个进程仍会一直返回 Err 直到重启。
static CACHE: Mutex<Option<HashMap<String, PathBuf>>> = Mutex::new(None);

fn resolve_in_base(base: &Path, name: &str) -> Result<PathBuf, String> {
    let dir = base.join(name);
    if !dir.is_dir() {
        // 若同名路径被普通文件占用，create_dir_all 会返回错误，让调用方重试/报错；
        // 不再像旧实现那样只看 exists() 就把文件路径当成可用目录返回。
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create {name} directory: {e}"))?;
    }
    Ok(dir)
}

fn resolve_data_subdir_with(
    cache: &Mutex<Option<HashMap<String, PathBuf>>>,
    name: &str,
    base_provider: impl FnOnce() -> Result<PathBuf, String>,
) -> Result<PathBuf, String> {
    if let Ok(mut guard) = cache.lock() {
        if let Some(dir) = guard.as_ref().and_then(|map| map.get(name)) {
            // 命中缓存也确认目录仍存在：缓存目录可能被用户 / 清理工具删除，
            // 这时重新走创建流程自愈，而不是把不存在的路径继续交给读写方。
            if dir.is_dir() {
                return Ok(dir.clone());
            }
        }
        let resolved = base_provider().and_then(|base| resolve_in_base(&base, name));
        // 仅成功结果入缓存；失败保持不缓存，下一次调用可重试。
        if let Ok(dir) = &resolved {
            let map = guard.get_or_insert_with(HashMap::new);
            map.insert(name.to_string(), dir.clone());
        }
        return resolved;
    }
    let base = base_provider()?;
    resolve_in_base(&base, name)
}

/// 解析本地数据目录下名为 `name` 的缓存子目录（不存在则创建），结果进程内缓存。
///
/// 只缓存成功结果；缓存命中时若目录已被删除会重新创建。锁中毒（其他线程 panic）
/// 时降级为直接解析，不走缓存但功能正常。
pub fn resolve_data_subdir(name: &str) -> Result<PathBuf, String> {
    resolve_data_subdir_with(&CACHE, name, crate::paths::get_local_data_dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "jlocal-cover-cache-dir-{}-{}",
            tag,
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn second_call_reuses_resolved_dir() {
        let first = resolve_data_subdir("unit-test-subdir");
        let second = resolve_data_subdir("unit-test-subdir");
        assert_eq!(first.as_ref().ok(), second.as_ref().ok());
    }

    #[test]
    fn failed_resolution_is_not_cached_and_retries_after_recovery() {
        let base = temp_dir("retry");
        let name = "covers";
        // 同名普通文件占位，让第一次 create_dir_all 失败（模拟瞬时磁盘/权限问题）
        fs::write(base.join(name), b"blocker").unwrap();
        let cache = Mutex::new(None);

        let first = resolve_data_subdir_with(&cache, name, || Ok(base.clone()));
        assert!(first.is_err(), "file collision must fail first resolution");

        fs::remove_file(base.join(name)).unwrap();
        let second = resolve_data_subdir_with(&cache, name, || Ok(base.clone()));
        assert!(
            second.is_ok(),
            "recovered filesystem must retry, not reuse cached Err"
        );
        let dir = second.unwrap();
        assert!(dir.is_dir());
        assert_eq!(dir, base.join(name));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn cached_dir_is_recreated_after_external_deletion() {
        let base = temp_dir("self-heal");
        let name = "thumbnails";
        let cache = Mutex::new(None);

        let first = resolve_data_subdir_with(&cache, name, || Ok(base.clone())).unwrap();
        assert!(first.is_dir());

        fs::remove_dir_all(&first).unwrap();
        assert!(!first.exists());

        let second = resolve_data_subdir_with(&cache, name, || Ok(base.clone())).unwrap();
        assert_eq!(second, first);
        assert!(
            second.is_dir(),
            "cached miss after deletion must recreate dir"
        );

        let _ = fs::remove_dir_all(&base);
    }
}
