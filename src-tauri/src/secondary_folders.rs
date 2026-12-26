//! 副文件夹（音乐主目录下的符号链接 / Windows junction）统一关系模型。
//!
//! 本模块是「主目录里哪些链接受应用管理、它们指向哪里、与候选目录如何判重/重叠」
//! 的唯一事实源，供以下调用方共用：
//! - [`crate::commands::misc`]：副文件夹列表、创建、移除；
//! - [`crate::commands::file_tools`]：拖入 / 批量导入的路径映射与重叠判定；
//! - [`crate::path_validator`]：路径校验白名单；
//! - [`crate::library_backup`]：备份导出的副文件夹列表。
//!
//! ## 统一语义
//!
//! 1. **受管理链接（managed link）**：位于主目录「真实目录树」内、深度不超过
//!    [`crate::path_validator::MAX_SECONDARY_SCAN_DEPTH`] 的目录符号链接 / junction。
//!    与扫描器保持一致：隐藏条目（`.` 开头）与 NAS 元数据目录 `@eaDir` 一律忽略。
//!    只有受管理链接会出现在界面列表、备份和「移除副文件夹」入口中。
//! 2. **扫描目标（scan target）**：扫描器使用 `follow_links(true)`，会跟进受管理链接
//!    目标内部任意深度的链接。为了让这些链接下的歌曲能通过路径校验（不成为幽灵歌），
//!    [`collect_scan_targets`] 递归收集主目录真实目录树 + 链接目标内部的链接目标；
//!    但**链接目标内部的嵌套链接不属于受管理链接**：界面不列出、不能通过
//!    `remove_secondary_link` 单独移除（中间组件是符号链接会被拒绝），随父链接生命周期。
//! 3. **候选目标与已有链接的关系**（[`classify_target_coverage`]）：
//!    - `Exact`：已有链接指向同一 canonical 目标 → 复用该链接，不新建；
//!    - `Inside`：候选目标位于已有链接目标内部 → 由父链接覆盖，返回父链接内相对路径；
//!    - `ContainsExisting`：候选目标包含一个或多个已有链接目标 → 拒绝新建（否则同一批
//!      文件出现父/子两个入口，DB 路径与扫描清理语义二义；替换子链接会改变路径并使
//!      喜欢/播放历史级联丢失），调用方应提示先移除被包含的链接；
//!    - `None`：无关系 → 可在主目录根新建唯一命名链接。
//! 4. **主目录自身约束**：候选目标等于/位于主目录内无需登记；候选目标是主目录的
//!    上级目录会形成循环链接，必须拒绝。
//! 5. **顺序与重名**：[`collect_managed_links`] 按相对路径排序（界面/备份稳定）；
//!    新建链接固定挂在主目录根下，名称与已有同级条目冲突时追加 `_1`、`_2`…。
//!    重复添加同一目标复用已有链接；dangling 链接（目标不可达）仍列出但
//!    `canonical_target = None`，不参与目标判重/白名单，可正常移除。

use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

/// 受管理链接的元信息。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecondaryLink {
    /// 相对主目录的组件路径（`/` 分隔，如 `Artist/Album/deep-link`），删除时的唯一标识。
    pub rel: String,
    /// 主目录内的链接路径（词法路径，不解析链接）。
    pub link_path: PathBuf,
    /// 展示 / 备份用目标：绝对路径（相对链接按父目录解析为绝对路径；应用创建的链接
    /// 本身就是 canonical 目标）。悬空时保留解析后的词法路径，不影响 `canonical_target`。
    pub target: String,
    /// 目标可达时经 canonicalize 的真实目录；悬空链接为 `None`。
    pub canonical_target: Option<PathBuf>,
}

impl SecondaryLink {
    #[allow(dead_code)] // 模型查询接口：测试与后续调用方用；当前业务路径直接判 canonical_target
    pub fn is_dangling(&self) -> bool {
        self.canonical_target.is_none()
    }
}

/// 候选目标 canonical 路径相对已有副文件夹的关系。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TargetCoverage {
    /// 没有覆盖关系，可新建链接。
    None,
    /// 已有链接指向同一目标。
    Exact { link_path: PathBuf },
    /// 候选目标位于某个已有链接目标内部（由该父链接覆盖）。
    Inside {
        link_path: PathBuf,
        relative: PathBuf,
    },
    /// 候选目标包含一个或多个已有链接目标（会形成父子重叠）。
    ContainsExisting { links: Vec<String> },
}

fn is_ignored_entry_name(name: &str) -> bool {
    name.starts_with('.') || name == "@eaDir"
}

/// 主目录真实目录树内的普通条目是否受管理：隐藏条目与 `@eaDir` 一律忽略。
pub fn is_managed_entry_name(name: &str) -> bool {
    !is_ignored_entry_name(name)
}

fn sorted_entries(dir: &Path) -> Vec<std::fs::DirEntry> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|entry| entry.file_name());
    entries
}

/// 相对主目录的 `/` 分隔路径（与既有 `collect_secondary_folders` 返回格式一致）。
fn relative_label(parent: &str, name: &str) -> String {
    if parent.is_empty() {
        name.to_string()
    } else {
        format!("{parent}/{name}")
    }
}

/// 词法归一化绝对路径（不访问文件系统）：折叠 `.` / `..`，用于悬空链接目标的展示。
fn lexical_normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push("..");
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// 读取链接目标：展示用绝对路径 + 可达时的 canonical 目标。
///
/// 手工创建的相对符号链接按链接所在目录解析为绝对路径；Windows junction 的
/// `read_link` 结果原样保留（避免额外 `\\?\` 前缀影响界面显示），可达性由
/// `canonical_target` 单独表达。
fn describe_link(link_path: &Path, primary: &Path) -> (String, Option<PathBuf>) {
    let canonical_target = link_path.canonicalize().ok();
    let target = match std::fs::read_link(link_path) {
        Ok(raw) => {
            let resolved = if raw.is_absolute() {
                raw
            } else {
                let base = link_path.parent().unwrap_or(primary);
                base.join(raw)
            };
            lexical_normalize(&resolve_against_primary(&resolved, primary))
        }
        Err(_) => match canonical_target.as_ref() {
            Some(canon) => canon.clone(),
            None => return ("unknown".to_string(), None),
        },
    };
    (target.to_string_lossy().to_string(), canonical_target)
}

/// 若相对链接解析后仍非绝对（极少数平台情况），拼上主目录保证展示为绝对路径。
fn resolve_against_primary(path: &Path, primary: &Path) -> PathBuf {
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        primary.join(path)
    }
}

/// 收集主目录真实目录树内的全部受管理副文件夹链接（按 `rel` 排序，结果稳定）。
///
/// 不跟进链接目标（链接目标内部的嵌套链接不属于受管理链接，见模块文档）。
pub fn collect_managed_links(primary: &Path) -> Vec<SecondaryLink> {
    let mut links = Vec::new();
    if !primary.is_dir() {
        return links;
    }

    let max_depth = crate::path_validator::MAX_SECONDARY_SCAN_DEPTH;
    // (目录路径, 相对主目录的组件路径, 当前深度)
    let mut stack = vec![(primary.to_path_buf(), String::new(), 0usize)];
    while let Some((dir, rel, depth)) = stack.pop() {
        if depth >= max_depth {
            continue;
        }
        for entry in sorted_entries(&dir) {
            let name = entry.file_name();
            let name_lossy = name.to_string_lossy();
            if is_ignored_entry_name(&name_lossy) {
                continue;
            }
            let path = entry.path();
            let Ok(metadata) = std::fs::symlink_metadata(&path) else {
                continue;
            };
            let file_type = metadata.file_type();
            let child_rel = relative_label(&rel, &name_lossy);

            if file_type.is_symlink() {
                let (target, canonical_target) = describe_link(&path, primary);
                links.push(SecondaryLink {
                    rel: child_rel,
                    link_path: path,
                    target,
                    canonical_target,
                });
                continue;
            }
            if file_type.is_dir() {
                stack.push((path, child_rel, depth + 1));
            }
        }
    }

    links.sort_by(|a, b| a.rel.cmp(&b.rel));
    links
}

/// 递归收集扫描器可见的全部链接目标（canonical 路径白名单）。
///
/// 与 [`collect_managed_links`] 的区别：扫描器使用 `follow_links(true)`，会跟进
/// 副文件夹目标内部的嵌套链接；这里也递归进入链接目标，同时维护 `visited`
/// canonical 目录集合避免符号链接成环，深度与隐藏条目过滤与扫描器一致。
pub fn collect_scan_targets(primary: &Path) -> Vec<PathBuf> {
    let Ok(primary_canon) = primary.canonicalize() else {
        return Vec::new();
    };
    let mut targets = Vec::new();
    let mut visited = HashSet::new();
    visited.insert(primary_canon.clone());
    walk_scan_targets(&primary_canon, 0, &mut targets, &mut visited);
    targets
}

fn walk_scan_targets(
    dir: &Path,
    depth: usize,
    out: &mut Vec<PathBuf>,
    visited: &mut HashSet<PathBuf>,
) {
    if depth >= crate::path_validator::MAX_SECONDARY_SCAN_DEPTH {
        return;
    }
    for entry in sorted_entries(dir) {
        let name = entry.file_name();
        let name_lossy = name.to_string_lossy();
        if is_ignored_entry_name(&name_lossy) {
            continue;
        }
        let path = entry.path();
        let Ok(metadata) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        let file_type = metadata.file_type();
        if file_type.is_symlink() {
            // 悬空链接（目标盘未挂载 / 目标已删）cannot canonicalize → 不进白名单；
            // 它仍在受管理链接列表中（见 collect_managed_links），用户可以移除。
            let Ok(target) = path.canonicalize() else {
                continue;
            };
            out.push(target.clone());
            if target.is_dir() && visited.insert(target.clone()) {
                walk_scan_targets(&target, depth + 1, out, visited);
            }
        } else if file_type.is_dir() {
            if let Ok(canon) = path.canonicalize() {
                if !visited.insert(canon) {
                    continue;
                }
            }
            walk_scan_targets(&path, depth + 1, out, visited);
        }
    }
}

/// 找出覆盖 `canonical_path` 的已有副文件夹链接（若有多个重叠，选择最深的父目标）。
///
/// 返回 `(链接, 相对链接目标的词法子路径)`。
pub fn find_covering_link<'a>(
    canonical_path: &Path,
    links: &'a [SecondaryLink],
) -> Option<(&'a SecondaryLink, PathBuf)> {
    links
        .iter()
        .filter_map(|link| {
            let target = link.canonical_target.as_ref()?;
            let relative = canonical_path.strip_prefix(target).ok()?;
            Some((target.components().count(), link, relative.to_path_buf()))
        })
        .max_by_key(|(depth, link, _)| (*depth, link.rel.clone()))
        .map(|(_, link, relative)| (link, relative))
}

/// 把 canonical 输入路径映射回主目录内的词法路径（DB / 扫描使用的路径形式）。
///
/// - 位于主目录内：映射到 `primary.join(rel)`；
/// - 位于某个已有副文件夹目标内：映射到 `{link_path}/rel`（优先最深的覆盖链接）。
pub fn map_canonical_to_library_path(
    canonical: &Path,
    primary: &Path,
    primary_canon: &Path,
    links: &[SecondaryLink],
) -> Option<PathBuf> {
    if let Ok(rel) = canonical.strip_prefix(primary_canon) {
        return Some(primary.join(rel));
    }
    find_covering_link(canonical, links).map(|(link, relative)| link.link_path.join(relative))
}

/// 判定候选目标（canonical 路径）与已有受管理链接的关系。
///
/// 优先级：Exact → Inside（最深父链接）→ ContainsExisting → None。
/// 悬空链接没有 canonical 目标，不参与判重/重叠。
pub fn classify_target_coverage(target: &Path, links: &[SecondaryLink]) -> TargetCoverage {
    if let Some(exact) = links.iter().find(|link| {
        link.canonical_target
            .as_ref()
            .is_some_and(|existing| existing == target)
    }) {
        return TargetCoverage::Exact {
            link_path: exact.link_path.clone(),
        };
    }

    if let Some((link, relative)) = find_covering_link(target, links) {
        return TargetCoverage::Inside {
            link_path: link.link_path.clone(),
            relative,
        };
    }

    let mut containing: Vec<String> = links
        .iter()
        .filter_map(|link| {
            let existing = link.canonical_target.as_ref()?;
            if existing != target && existing.starts_with(target) {
                Some(link.rel.clone())
            } else {
                None
            }
        })
        .collect();
    if !containing.is_empty() {
        containing.sort();
        containing.dedup();
        return TargetCoverage::ContainsExisting { links: containing };
    }

    TargetCoverage::None
}

/// 校验候选目标（canonical 路径）不在主目录内、也不是主目录的上级目录。
pub fn validate_target_outside_primary(
    primary_canon: &Path,
    target_canon: &Path,
) -> Result<(), String> {
    if target_canon == primary_canon || target_canon.starts_with(primary_canon) {
        return Err("目标文件夹已在主目录内，无需添加为副文件夹".to_string());
    }
    if primary_canon.starts_with(target_canon) {
        return Err("不能把主目录的上级文件夹添加为副文件夹（会形成循环链接）".to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    use super::*;
    #[cfg(unix)]
    use std::fs;
    #[cfg(unix)]
    use std::os::unix::fs::symlink;

    #[cfg(unix)]
    fn test_tempdir() -> tempfile::TempDir {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-tmp");
        fs::create_dir_all(&base).unwrap();
        tempfile::Builder::new()
            .prefix("secondary-folders-")
            .tempdir_in(base)
            .unwrap()
    }

    #[cfg(unix)]
    fn make_tree() -> (tempfile::TempDir, PathBuf, PathBuf, PathBuf, PathBuf) {
        let tmp = test_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        fs::create_dir_all(&primary).unwrap();
        let ext_a = root.join("ext-a");
        let ext_b = root.join("ext-b");
        fs::create_dir_all(&ext_a).unwrap();
        fs::create_dir_all(&ext_b).unwrap();
        (tmp, primary, ext_a, ext_b, root)
    }

    #[cfg(unix)]
    #[test]
    fn managed_links_are_sorted_and_skip_hidden_and_metadata_entries() {
        let (_tmp, primary, ext_a, ext_b, root) = make_tree();
        fs::create_dir_all(primary.join("Artist")).unwrap();
        symlink(&ext_b, primary.join("z-link")).unwrap();
        symlink(&ext_a, primary.join("Artist").join("a-link")).unwrap();
        // 隐藏链接、隐藏目录内链接、@eaDir 内链接都不属于受管理链接
        symlink(&ext_a, primary.join(".hidden-link")).unwrap();
        fs::create_dir_all(primary.join(".hidden-dir")).unwrap();
        symlink(&ext_b, primary.join(".hidden-dir").join("inner")).unwrap();
        fs::create_dir_all(primary.join("@eaDir")).unwrap();
        symlink(&ext_a, primary.join("@eaDir").join("nas-link")).unwrap();
        // 悬空链接仍然受管理（可移除）
        symlink(root.join("offline"), primary.join("dangling")).unwrap();

        let links = collect_managed_links(&primary);
        let rels: Vec<&str> = links.iter().map(|link| link.rel.as_str()).collect();
        assert_eq!(rels, vec!["Artist/a-link", "dangling", "z-link"]);

        let nested = &links[0];
        assert_eq!(
            nested.target,
            ext_a.canonicalize().unwrap().to_string_lossy()
        );
        assert_eq!(nested.canonical_target, Some(ext_a.canonicalize().unwrap()));
        let dangling = &links[1];
        assert!(dangling.is_dangling());
        assert_eq!(dangling.target, root.join("offline").to_string_lossy());
        let z = &links[2];
        assert_eq!(z.canonical_target, Some(ext_b.canonicalize().unwrap()));
    }

    #[cfg(unix)]
    #[test]
    fn relative_symlink_target_is_resolved_against_link_parent() {
        let (_tmp, primary, ext_a, _ext_b, _root) = make_tree();
        let _ = ext_a;
        // 手工创建的相对链接：primary/link -> ../ext-a
        symlink(Path::new("../ext-a"), primary.join("rel-link")).unwrap();
        let links = collect_managed_links(&primary);
        assert_eq!(links.len(), 1);
        assert_eq!(
            PathBuf::from(&links[0].target),
            primary.parent().unwrap().join("ext-a")
        );
        assert_eq!(
            links[0].canonical_target,
            Some(ext_a.canonicalize().unwrap())
        );
    }

    #[cfg(unix)]
    #[test]
    fn nested_link_inside_secondary_target_is_scan_target_but_not_managed() {
        let (_tmp, primary, ext_a, ext_b, _root) = make_tree();
        symlink(&ext_b, ext_a.join("nested")).unwrap();
        symlink(&ext_a, primary.join("link-a")).unwrap();

        let managed = collect_managed_links(&primary);
        assert_eq!(
            managed.iter().map(|l| l.rel.as_str()).collect::<Vec<_>>(),
            vec!["link-a"],
            "链接目标内部的嵌套链接不属于受管理链接"
        );

        let targets = collect_scan_targets(&primary);
        assert!(targets.contains(&ext_a.canonicalize().unwrap()));
        assert!(
            targets.contains(&ext_b.canonicalize().unwrap()),
            "扫描器会跟进目标内部链接，白名单必须登记其目标，否则产生幽灵歌"
        );
    }

    #[cfg(unix)]
    #[test]
    fn scan_targets_skip_hidden_and_metadata_links_like_managed_links() {
        let (_tmp, primary, ext_a, _ext_b, _root) = make_tree();
        fs::create_dir_all(primary.join(".hidden-dir")).unwrap();
        fs::create_dir_all(primary.join("@eaDir")).unwrap();
        symlink(&ext_a, primary.join(".hidden-link")).unwrap();
        symlink(&ext_a, primary.join(".hidden-dir").join("inner")).unwrap();
        symlink(&ext_a, primary.join("@eaDir").join("nas-link")).unwrap();

        assert!(collect_managed_links(&primary).is_empty());
        let targets = collect_scan_targets(&primary);
        assert!(
            targets.is_empty(),
            "扫描器会过滤隐藏条目与 @eaDir，白名单也不应登记其中的链接: {targets:?}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn coverage_classification_handles_exact_inside_contains_and_none() {
        let (_tmp, primary, ext_a, ext_b, root) = make_tree();
        let nested = ext_a.join("Album");
        fs::create_dir_all(&nested).unwrap();
        symlink(&nested, primary.join("album-link")).unwrap();
        let links = collect_managed_links(&primary);
        let album_canon = nested.canonicalize().unwrap();
        let ext_a_canon = ext_a.canonicalize().unwrap();

        assert_eq!(
            classify_target_coverage(&album_canon, &links),
            TargetCoverage::Exact {
                link_path: primary.join("album-link")
            }
        );

        let deeper = album_canon.join("Disc1");
        fs::create_dir_all(&deeper).unwrap();
        assert_eq!(
            classify_target_coverage(&deeper.canonicalize().unwrap(), &links),
            TargetCoverage::Inside {
                link_path: primary.join("album-link"),
                relative: PathBuf::from("Disc1"),
            }
        );

        assert_eq!(
            classify_target_coverage(&ext_a_canon, &links),
            TargetCoverage::ContainsExisting {
                links: vec!["album-link".to_string()]
            },
            "候选父目录包含已有链接目标时必须识别为冲突"
        );

        let unrelated = ext_b.canonicalize().unwrap();
        assert_eq!(
            classify_target_coverage(&unrelated, &links),
            TargetCoverage::None
        );

        // find_covering_link 在重叠旧链接中选最深的父目标
        symlink(&ext_a, primary.join("parent-link")).unwrap();
        let links = collect_managed_links(&primary);
        let (covering, rel) = find_covering_link(&deeper.canonicalize().unwrap(), &links).unwrap();
        assert_eq!(covering.rel, "album-link", "应选最深的覆盖链接");
        assert_eq!(rel, PathBuf::from("Disc1"));
        let _ = root;
    }

    #[cfg(unix)]
    #[test]
    fn map_canonical_to_library_path_prefers_primary_then_deepest_link() {
        let (_tmp, primary, ext_a, _ext_b, _root) = make_tree();
        let primary_canon = primary.canonicalize().unwrap();
        let inside = primary.join("local").join("song.mp3");
        fs::create_dir_all(inside.parent().unwrap()).unwrap();
        fs::write(&inside, b"x").unwrap();
        let links = collect_managed_links(&primary);
        assert_eq!(
            map_canonical_to_library_path(
                &inside.canonicalize().unwrap(),
                &primary,
                &primary_canon,
                &links
            ),
            Some(inside.clone()),
            "主目录内的路径应映射为词法形式"
        );

        symlink(&ext_a, primary.join("link-a")).unwrap();
        let song = ext_a.join("song.mp3");
        fs::write(&song, b"x").unwrap();
        let links = collect_managed_links(&primary);
        assert_eq!(
            map_canonical_to_library_path(
                &song.canonicalize().unwrap(),
                &primary,
                &primary_canon,
                &links
            ),
            Some(primary.join("link-a").join("song.mp3")),
            "外部真实路径应映射回链接下的词法路径"
        );
    }

    #[cfg(unix)]
    #[test]
    fn validate_target_outside_primary_rejects_inside_and_ancestor() {
        let (_tmp, primary, ext_a, _ext_b, root) = make_tree();
        let primary_canon = primary.canonicalize().unwrap();
        let ext_canon = ext_a.canonicalize().unwrap();
        assert!(validate_target_outside_primary(&primary_canon, &ext_canon).is_ok());

        let sub = primary.join("sub");
        fs::create_dir_all(&sub).unwrap();
        let sub_canon = sub.canonicalize().unwrap();
        assert!(validate_target_outside_primary(&primary_canon, &sub_canon).is_err());

        let root_canon = root.canonicalize().unwrap();
        assert!(
            validate_target_outside_primary(&primary_canon, &root_canon).is_err(),
            "主目录的上级目录会形成循环链接，必须拒绝"
        );
        assert!(validate_target_outside_primary(&primary_canon, &primary_canon).is_err());
    }
}
