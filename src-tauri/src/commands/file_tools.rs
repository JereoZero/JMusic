use std::path::{Path, PathBuf};
use std::process::Command;

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::Accessor;
use serde::Serialize;
use tauri::{AppHandle, State};
use ts_rs::TS;

use super::common::{validate_path_in_music_folder, ApiResponse};
use crate::constants::is_playable_extension;
use crate::database::Database;
use crate::scanner::{scan_and_persist, CleanupScope, ScanSummary};
use crate::secondary_folders::{
    classify_target_coverage, collect_managed_links, map_canonical_to_library_path, SecondaryLink,
    TargetCoverage,
};

/// 单首歌曲的文件与音频属性（右键「歌曲属性」使用）。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct SongFileInfo {
    pub path: String,
    pub file_name: String,
    pub extension: String,
    #[ts(type = "number")]
    pub file_size: u64,
    pub duration: f64,
    pub bitrate_kbps: Option<u32>,
    pub sample_rate_hz: Option<u32>,
    pub channels: Option<u32>,
    pub bit_depth: Option<u32>,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub track_number: Option<u32>,
    #[ts(type = "number | null")]
    pub modified_at_ms: Option<i64>,
}

/// 拖入文件 / 文件夹后的导入结果。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct DropImportResult {
    /// 因为歌曲不在主目录（或既有副文件夹）下而自动新增的副文件夹目标路径
    pub added_secondary_folders: Vec<String>,
    /// 非音频文件 / 不存在的路径等被忽略的项
    pub ignored_paths: Vec<String>,
    pub summary: ScanSummary,
}

fn build_song_file_info(path: &Path) -> Result<SongFileInfo, String> {
    let fs_meta = std::fs::metadata(path).map_err(|e| format!("无法读取文件信息: {e}"))?;
    let file_name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let extension = path
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    let mut info = SongFileInfo {
        path: path.to_string_lossy().to_string(),
        file_name,
        extension,
        file_size: fs_meta.len(),
        duration: 0.0,
        bitrate_kbps: None,
        sample_rate_hz: None,
        channels: None,
        bit_depth: None,
        title: None,
        artist: None,
        album: None,
        track_number: None,
        modified_at_ms: fs_meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64),
    };

    // 音频属性与标签是锦上添花：加密格式 / 损坏文件读取失败时仍返回基本文件信息
    if let Ok(tagged_file) = Probe::open(path).and_then(|probe| probe.read()) {
        let properties = tagged_file.properties();
        info.duration = properties.duration().as_secs_f64();
        info.bitrate_kbps = properties.audio_bitrate();
        info.sample_rate_hz = properties.sample_rate();
        info.channels = properties.channels().map(u32::from);
        info.bit_depth = properties.bit_depth().map(u32::from);

        if let Some(tag) = tagged_file.primary_tag() {
            info.title = tag.title().map(|s| s.to_string());
            info.artist = tag.artist().map(|s| s.to_string());
            info.album = tag.album().map(|s| s.to_string());
            info.track_number = tag.track();
        }
    }

    Ok(info)
}

#[tauri::command]
pub async fn get_song_file_info(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<SongFileInfo>, String> {
    if let Err(err) = validate_path_in_music_folder(&db, &path).await {
        return Ok(ApiResponse::err(err));
    }
    let path_buf = PathBuf::from(&path);
    match tokio::task::spawn_blocking(move || build_song_file_info(&path_buf)).await {
        Ok(Ok(info)) => Ok(ApiResponse::ok(info)),
        Ok(Err(err)) => Ok(ApiResponse::err(err)),
        Err(err) => Ok(ApiResponse::err(err)),
    }
}

fn spawn_reveal(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn()
            .map_err(|e| format!("无法在访达中显示: {e}"))?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new("explorer.exe");
        cmd.raw_arg(format!("/select,\"{}\"", path.to_string_lossy()));
        cmd.spawn()
            .map_err(|e| format!("无法在资源管理器中显示: {e}"))?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let target = path.parent().unwrap_or(path);
        Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("无法打开所在文件夹: {e}"))?;
        Ok(())
    }
}

/// 在系统文件管理器中选中并显示歌曲文件。
#[tauri::command]
pub async fn reveal_song_in_folder(
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<()>, String> {
    if let Err(err) = validate_path_in_music_folder(&db, &path).await {
        return Ok(ApiResponse::err(err));
    }
    let path_buf = PathBuf::from(&path);
    if !path_buf.exists() {
        return Ok(ApiResponse::err("文件不存在或已被移动"));
    }
    match spawn_reveal(&path_buf) {
        Ok(()) => Ok(ApiResponse::ok(())),
        Err(err) => Ok(ApiResponse::err(err)),
    }
}

/// 在系统默认浏览器中打开外部链接（仅允许 http/https）。
#[tauri::command]
pub async fn open_external_url(url: String) -> Result<ApiResponse<()>, String> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Ok(ApiResponse::err("只允许打开 http/https 链接"));
    }
    if url.chars().any(|c| c.is_control()) {
        return Ok(ApiResponse::err("链接格式无效"));
    }

    #[cfg(target_os = "macos")]
    let child = Command::new("open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let child = Command::new("rundll32.exe")
        .arg("url.dll,FileProtocolHandler")
        .arg(url)
        .spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let child = Command::new("xdg-open").arg(url).spawn();

    match child {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(err) => Ok(ApiResponse::err(format!("无法打开浏览器: {err}"))),
    }
}

fn canonical_or_original(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

fn is_within(path: &Path, base: &Path) -> bool {
    path == base || path.starts_with(base)
}

fn zero_scan_summary() -> ScanSummary {
    ScanSummary {
        normal: 0,
        encrypted: 0,
        skipped: 0,
        metadata_errors: 0,
        saved: 0,
        save_failed: 0,
        covers: 0,
        lyrics: 0,
        artist_avatars_changed: false,
        changed_cover_paths: Some(Vec::new()),
    }
}

fn merge_scan_summary(total: &mut ScanSummary, part: ScanSummary) {
    total.normal += part.normal;
    total.encrypted += part.encrypted;
    total.skipped += part.skipped;
    total.metadata_errors += part.metadata_errors;
    total.saved += part.saved;
    total.save_failed += part.save_failed;
    total.covers += part.covers;
    total.lyrics += part.lyrics;
    total.artist_avatars_changed |= part.artist_avatars_changed;
    // 任一批次无法给出完整封面变更快照时，合并结果也标记为未知，让前端安全回退为全量失效。
    total.changed_cover_paths = match (total.changed_cover_paths.take(), part.changed_cover_paths) {
        (Some(mut paths), Some(part_paths)) => {
            paths.extend(part_paths);
            paths.sort();
            paths.dedup();
            Some(paths)
        }
        _ => None,
    };
}

/// 输入路径是否与曲库现有范围构成无法安全导入的父子重叠。
///
/// - 新候选是主目录或某个已有副文件夹目标的严格父目录：会给同一批文件同时
///   挂两个入口（扫描路径/DB 记录互相覆盖），保守忽略，不新增链接；
/// - 候选本身已在主目录/已有副文件夹内、或是它们的子目录，会在反向映射阶
///   段被识别为「已在曲库内」，不进入这里。
fn overlaps_existing_forest(
    candidate: &Path,
    primary_canon: &Path,
    existing: &[SecondaryLink],
) -> bool {
    let is_strict_ancestor =
        |ancestor: &Path, child: &Path| ancestor != child && child.starts_with(ancestor);
    is_strict_ancestor(candidate, primary_canon)
        || matches!(
            classify_target_coverage(candidate, existing),
            TargetCoverage::ContainsExisting { .. }
        )
}

#[derive(Debug, Default, PartialEq, Eq)]
struct ImportPlan {
    /// 需要新建副文件夹链接的外部目录（已做父子/完全重复去重）。
    new_targets: Vec<PathBuf>,
    /// 已在曲库内的拖入项对应的扫描根（词法路径，位于主目录或其副文件夹链接下）。
    existing_scan_roots: Vec<PathBuf>,
    ignored: Vec<String>,
}

/// 纯规划（仅做路径映射与去重，不创建链接、不扫描）：
/// - 文件/目录位于主目录或已有副文件夹内：记录对应的词法扫描根（只扫受影响范围）；
/// - 位于主目录外：把目录（或音频文件父目录）作为新副文件夹候选；
/// - 候选按组件数排序，完全重复与子目录只保留最外层；
/// - 与主目录/已有副文件夹目标构成父子重叠的候选忽略（不制造重复入口）。
fn plan_import_paths(
    primary: &Path,
    existing: &[SecondaryLink],
    input_paths: &[String],
) -> ImportPlan {
    let primary_canon = canonical_or_original(primary);
    let mut plan = ImportPlan::default();
    let mut candidate_dirs: Vec<PathBuf> = Vec::new();

    for raw in input_paths {
        let raw_path = PathBuf::from(raw);
        if !raw_path.exists() {
            plan.ignored.push(raw.clone());
            continue;
        }
        let canonical = canonical_or_original(&raw_path);

        if canonical.is_dir() {
            if let Some(lexical) =
                map_canonical_to_library_path(&canonical, primary, &primary_canon, existing)
            {
                plan.existing_scan_roots.push(lexical);
            } else if overlaps_existing_forest(&canonical, &primary_canon, existing) {
                plan.ignored.push(raw.clone());
            } else {
                candidate_dirs.push(canonical);
            }
        } else if canonical.is_file() {
            let ext = canonical
                .extension()
                .map(|s| s.to_string_lossy().to_lowercase())
                .unwrap_or_default();
            if ext.is_empty() || !is_playable_extension(&ext) {
                plan.ignored.push(raw.clone());
                continue;
            }
            if let Some(lexical) =
                map_canonical_to_library_path(&canonical, primary, &primary_canon, existing)
            {
                // 单个文件只扫所在目录；目录可能已很大，但仍是相对整库更小的范围，
                // 且 Folder 清理只会影响这个目录下的记录。
                plan.existing_scan_roots
                    .push(lexical.parent().map(Path::to_path_buf).unwrap_or(lexical));
            } else if let Some(parent) = canonical.parent() {
                if overlaps_existing_forest(parent, &primary_canon, existing) {
                    plan.ignored.push(raw.clone());
                } else {
                    candidate_dirs.push(parent.to_path_buf());
                }
            } else {
                plan.ignored.push(raw.clone());
            }
        } else {
            plan.ignored.push(raw.clone());
        }
    }

    // 去重 + 只保留最外层目录（拖入同一文件夹里的多首歌只建一个副文件夹）
    candidate_dirs.sort_by_key(|dir| dir.components().count());
    let mut unique_dirs: Vec<PathBuf> = Vec::new();
    for dir in candidate_dirs {
        if unique_dirs
            .iter()
            .any(|existing| existing == &dir || is_within(&dir, existing))
        {
            continue;
        }
        unique_dirs.push(dir);
    }
    plan.new_targets = unique_dirs;
    plan
}

/// 合并多组扫描根：完全重复或已被外层根覆盖的子目录丢弃，避免重复遍历。
fn normalize_scan_roots(roots: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut sorted = roots;
    sorted.sort_by_key(|dir| dir.components().count());
    let mut unique: Vec<PathBuf> = Vec::new();
    for root in sorted {
        if unique
            .iter()
            .any(|existing| existing == &root || is_within(&root, existing))
        {
            continue;
        }
        unique.push(root);
    }
    unique
}

fn is_primary_scan_root(root: &Path, primary: &Path) -> bool {
    if root == primary {
        return true;
    }
    match (root.canonicalize(), primary.canonicalize()) {
        (Ok(root_canon), Ok(primary_canon)) => root_canon == primary_canon,
        _ => false,
    }
}

/// 只扫描本次导入实际涉及的范围：
/// - 新增副文件夹：扫描新建的链接路径（`Folder` 清理，只动该副文件夹）；
/// - 拖入已有曲库内的文件/目录：扫描其所在目录/该目录（`Folder` 清理）；
/// - 仅当范围本身就是主目录时退回 `Global`（与手动全库扫描语义一致）。
async fn scan_import_roots<E>(
    db: &Database,
    primary_folder: &str,
    roots: &[PathBuf],
    emitter: &E,
) -> Result<ScanSummary, String>
where
    E: crate::scanner::ScanEmitter + Clone + 'static,
{
    let primary_path = Path::new(primary_folder);
    let mut total = zero_scan_summary();
    for root in roots {
        let scope = if is_primary_scan_root(root, primary_path) {
            CleanupScope::Global
        } else {
            CleanupScope::Folder
        };
        let root_str = root.to_string_lossy();
        let part = scan_and_persist(db, &root_str, scope, emitter)
            .await
            .map_err(|e| format!("扫描导入的歌曲失败: {e}"))?;
        merge_scan_summary(&mut total, part);
    }
    Ok(total)
}

struct ImportBlockingOutcome {
    added_secondary_folders: Vec<String>,
    ignored_paths: Vec<String>,
    scan_roots: Vec<PathBuf>,
}

fn apply_import_plan(primary: &Path, plan: ImportPlan) -> Result<ImportBlockingOutcome, String> {
    let mut added_secondary_folders = Vec::with_capacity(plan.new_targets.len());
    let mut scan_roots = plan.existing_scan_roots;

    for dir in plan.new_targets {
        let link_path = super::misc::create_secondary_folder_link(primary, &dir)?;
        added_secondary_folders.push(dir.to_string_lossy().to_string());
        // 扫描主目录下的链接路径，保持与全局扫描一致的 DB 路径（{music_folder}/link/...）
        scan_roots.push(PathBuf::from(link_path));
    }
    if !added_secondary_folders.is_empty() {
        crate::path_validator::invalidate_secondary_targets_cache();
    }

    Ok(ImportBlockingOutcome {
        added_secondary_folders,
        ignored_paths: plan.ignored,
        scan_roots: normalize_scan_roots(scan_roots),
    })
}

/// 导入核心实现（与 Tauri 命令解耦，便于用临时目录 + 测试发射器验证完整流程）。
async fn import_paths_with_emitter<E>(
    db: &Database,
    primary_folder: &str,
    paths: Vec<String>,
    emitter: &E,
) -> Result<DropImportResult, String>
where
    E: crate::scanner::ScanEmitter + Clone + 'static,
{
    let primary_for_blocking = PathBuf::from(primary_folder);
    let outcome = tokio::task::spawn_blocking(move || {
        let existing = collect_managed_links(&primary_for_blocking);
        let plan = plan_import_paths(&primary_for_blocking, &existing, &paths);
        apply_import_plan(&primary_for_blocking, plan)
    })
    .await
    .map_err(|e| e.to_string())??;

    let summary = if outcome.scan_roots.is_empty() {
        zero_scan_summary()
    } else {
        scan_import_roots(db, primary_folder, &outcome.scan_roots, emitter).await?
    };

    Ok(DropImportResult {
        added_secondary_folders: outcome.added_secondary_folders,
        ignored_paths: outcome.ignored_paths,
        summary,
    })
}

/// 把拖入窗口的歌曲 / 文件夹纳入曲库：
/// - 文件 / 文件夹位于主目录或已有副文件夹内：只扫描对应子范围，不整库重扫；
/// - 文件位于主目录外：自动把歌曲所在目录添加为主目录的副文件夹；
/// - 拖入的文件夹位于主目录外：自动把该文件夹添加为副文件夹；
/// - 多个拖入项落在同一目录或父子目录时自动去重；与已有副文件夹目标父子重叠的
///   外部候选保守忽略，避免同一批文件出现两个入口；
/// - 新增副文件夹只扫描新链接路径（`Folder` 清理），不遍历整个曲库。
#[tauri::command]
pub async fn import_dropped_paths(
    app: AppHandle,
    db: State<'_, Database>,
    paths: Vec<String>,
) -> Result<ApiResponse<DropImportResult>, String> {
    if paths.is_empty() {
        return Ok(ApiResponse::err("没有可导入的路径"));
    }

    let primary_folder = crate::paths::resolve_music_folder(&app, &db)
        .await
        .map_err(|e| e.to_string())?;
    let primary_path = PathBuf::from(&primary_folder);
    if let Err(err) = std::fs::create_dir_all(&primary_path) {
        return Ok(ApiResponse::err(format!("无法创建音乐主目录: {err}")));
    }

    match import_paths_with_emitter(&db, &primary_folder.to_string_lossy(), paths, &app).await {
        Ok(result) => Ok(ApiResponse::ok(result)),
        Err(err) => Ok(ApiResponse::err(err)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scanner::ScanEmitter;
    use std::fs;

    #[derive(Clone)]
    struct NoopScanEmitter;
    impl ScanEmitter for NoopScanEmitter {
        fn emit_progress(&self, _payload: serde_json::Value) {}
        fn emit_scan_complete(&self, _summary: ScanSummary) {}
        fn emit_scan_error(&self, _message: String) {}
    }

    /// 临时目录必须避开 `/tmp`、`/var` 等敏感路径（`create_secondary_folder_link` 会拒绝），
    /// 放在 crate 的 target 下并随 TempDir drop 清理。
    fn test_tempdir() -> tempfile::TempDir {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-tmp");
        fs::create_dir_all(&base).unwrap();
        tempfile::Builder::new()
            .prefix("import-flow-")
            .tempdir_in(base)
            .unwrap()
    }

    fn write_fake_audio(path: &Path) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, b"not audio").unwrap();
    }

    fn secondary_links(primary: &Path) -> Vec<(String, String)> {
        crate::commands::misc::collect_secondary_folders(primary)
    }

    #[tokio::test]
    async fn import_batches_multiple_folders_and_dedupes_parent_child() {
        let tmp = test_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        fs::create_dir_all(&primary).unwrap();
        let db = Database::new_test(&root.join("test.db")).await.unwrap();

        let ext = root.join("ext");
        let parent = ext.join("parent");
        let child = parent.join("child");
        let sibling = ext.join("sibling");
        write_fake_audio(&parent.join("a.mp3"));
        write_fake_audio(&parent.join("b.flac"));
        write_fake_audio(&child.join("c.mp3"));
        write_fake_audio(&sibling.join("d.mp3"));

        let paths = vec![
            child.to_string_lossy().to_string(),
            parent.to_string_lossy().to_string(),
            parent.to_string_lossy().to_string(),
            sibling.to_string_lossy().to_string(),
        ];
        let result =
            import_paths_with_emitter(&db, primary.to_str().unwrap(), paths, &NoopScanEmitter)
                .await
                .unwrap();

        assert_eq!(
            result.added_secondary_folders.len(),
            2,
            "只保留最外层父目录 + 独立兄弟目录"
        );
        assert!(result
            .added_secondary_folders
            .iter()
            .any(|p| Path::new(p) == parent));
        assert!(result
            .added_secondary_folders
            .iter()
            .any(|p| Path::new(p) == sibling));
        assert!(!result
            .added_secondary_folders
            .iter()
            .any(|p| Path::new(p) == child));
        assert!(result.ignored_paths.is_empty());
        assert_eq!(result.summary.saved, 4, "跨多个新增副文件夹的摘要应累加");
        assert_eq!(secondary_links(&primary).len(), 2);

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 4);
        assert!(songs
            .iter()
            .all(|song| Path::new(&song.path).starts_with(&primary)));
    }

    #[tokio::test]
    async fn import_new_secondary_folder_scans_only_new_range() {
        let tmp = test_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        write_fake_audio(&primary.join("old.mp3"));
        let db = Database::new_test(&root.join("test.db")).await.unwrap();
        let primary_str = primary.to_str().unwrap().to_string();
        let initial = scan_and_persist(&db, &primary_str, CleanupScope::Global, &NoopScanEmitter)
            .await
            .unwrap();
        assert_eq!(initial.saved, 1);

        let new_dir = root.join("ext-new");
        write_fake_audio(&new_dir.join("new.mp3"));
        let result = import_paths_with_emitter(
            &db,
            &primary_str,
            vec![new_dir.to_string_lossy().to_string()],
            &NoopScanEmitter,
        )
        .await
        .unwrap();

        assert_eq!(result.added_secondary_folders.len(), 1);
        assert_eq!(result.summary.saved, 1);
        // 若仍做全库扫描，旧歌曲会被计入 skipped；只扫新增副文件夹时应为 0
        assert_eq!(
            result.summary.skipped, 0,
            "新增副文件夹不应顺带遍历主目录已有歌曲"
        );
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 2);
        assert!(songs.iter().any(|song| song.path.ends_with("old.mp3")));
        assert!(songs.iter().any(|song| song.path.ends_with("new.mp3")));
    }

    #[tokio::test]
    async fn import_dropped_file_inside_library_scans_only_its_folder() {
        let tmp = test_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        let album = primary.join("album");
        write_fake_audio(&album.join("old.mp3"));
        write_fake_audio(&primary.join("other").join("other.mp3"));
        let db = Database::new_test(&root.join("test.db")).await.unwrap();
        let primary_str = primary.to_str().unwrap().to_string();
        let initial = scan_and_persist(&db, &primary_str, CleanupScope::Global, &NoopScanEmitter)
            .await
            .unwrap();
        assert_eq!(initial.saved, 2);

        let new_file = album.join("new.mp3");
        write_fake_audio(&new_file);
        let result = import_paths_with_emitter(
            &db,
            &primary_str,
            vec![new_file.to_string_lossy().to_string()],
            &NoopScanEmitter,
        )
        .await
        .unwrap();

        assert!(result.added_secondary_folders.is_empty());
        assert_eq!(result.summary.saved, 1);
        // 只扫描 album 目录：仅 album/old.mp3 被增量跳过，other/other.mp3 不应被遍历
        assert_eq!(result.summary.skipped, 1);
        assert_eq!(db.get_songs().await.unwrap().len(), 3);
    }

    #[tokio::test]
    async fn import_file_inside_existing_secondary_uses_link_path_and_scans_folder() {
        let tmp = test_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        fs::create_dir_all(&primary).unwrap();
        let extra = root.join("extra");
        write_fake_audio(&extra.join("old.mp3"));
        let link = crate::commands::misc::create_secondary_folder_link(&primary, &extra).unwrap();
        crate::path_validator::invalidate_secondary_targets_cache();
        assert_eq!(PathBuf::from(&link), primary.join("extra"));

        let db = Database::new_test(&root.join("test.db")).await.unwrap();
        let primary_str = primary.to_str().unwrap().to_string();
        let initial = scan_and_persist(&db, &primary_str, CleanupScope::Global, &NoopScanEmitter)
            .await
            .unwrap();
        assert_eq!(initial.saved, 1);
        assert_eq!(
            db.get_songs().await.unwrap()[0].path,
            primary.join("extra").join("old.mp3").to_string_lossy()
        );

        let new_file = extra.join("new.mp3");
        write_fake_audio(&new_file);
        let result = import_paths_with_emitter(
            &db,
            &primary_str,
            vec![new_file.to_string_lossy().to_string()],
            &NoopScanEmitter,
        )
        .await
        .unwrap();

        assert!(
            result.added_secondary_folders.is_empty(),
            "已有副文件夹不应重复建链接"
        );
        assert!(result.ignored_paths.is_empty());
        assert_eq!(result.summary.saved, 1);
        assert_eq!(secondary_links(&primary).len(), 1);
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 2);
        let expected = primary.join("extra").join("new.mp3");
        assert!(
            songs.iter().any(|song| Path::new(&song.path) == expected),
            "拖入真实目标路径应映射回主目录链接路径落库: {:?}",
            songs.iter().map(|s| &s.path).collect::<Vec<_>>()
        );
    }

    #[tokio::test]
    async fn import_parent_of_existing_secondary_is_ignored_to_avoid_overlap() {
        let tmp = test_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        fs::create_dir_all(&primary).unwrap();
        let ext = root.join("ext");
        let album = ext.join("album");
        write_fake_audio(&album.join("a.mp3"));
        crate::commands::misc::create_secondary_folder_link(&primary, &album).unwrap();
        crate::path_validator::invalidate_secondary_targets_cache();
        let db = Database::new_test(&root.join("test.db")).await.unwrap();

        let result = import_paths_with_emitter(
            &db,
            primary.to_str().unwrap(),
            vec![
                ext.to_string_lossy().to_string(),
                root.to_string_lossy().to_string(),
            ],
            &NoopScanEmitter,
        )
        .await
        .unwrap();

        assert!(result.added_secondary_folders.is_empty());
        assert_eq!(result.ignored_paths.len(), 2);
        assert_eq!(
            secondary_links(&primary).len(),
            1,
            "不应新增与已有目标重叠的父链接"
        );
        assert_eq!(result.summary.saved, 0, "全部忽略时不应触发扫描");
        assert!(db.get_songs().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn import_existing_secondary_target_itself_reuses_link_and_scans_once() {
        let tmp = test_tempdir();
        let root = tmp.path().canonicalize().unwrap();
        let primary = root.join("music");
        fs::create_dir_all(&primary).unwrap();
        let extra = root.join("extra");
        write_fake_audio(&extra.join("song.mp3"));
        crate::commands::misc::create_secondary_folder_link(&primary, &extra).unwrap();
        crate::path_validator::invalidate_secondary_targets_cache();
        let db = Database::new_test(&root.join("test.db")).await.unwrap();

        let result = import_paths_with_emitter(
            &db,
            primary.to_str().unwrap(),
            vec![extra.to_string_lossy().to_string()],
            &NoopScanEmitter,
        )
        .await
        .unwrap();

        assert!(result.added_secondary_folders.is_empty());
        assert!(result.ignored_paths.is_empty());
        assert_eq!(result.summary.saved, 1);
        assert_eq!(secondary_links(&primary).len(), 1);
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(
            Path::new(&songs[0].path),
            primary.join("extra").join("song.mp3")
        );
    }
}
