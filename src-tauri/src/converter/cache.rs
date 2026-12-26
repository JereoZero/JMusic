//! 播放解密缓存（NCM 内置解密 / `um` 回退）与音频缓存有效性校验。

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};

use md5::compute as md5_compute;
use tracing::{info, warn};
use walkdir::WalkDir;

use crate::constants::{is_encrypted_extension, NORMAL_AUDIO_EXTENSIONS};
use crate::database::Database;

use super::process::{command_error, run_command, truncate_error};
use super::tool::resolve_tool_from_db;
use super::ConvertKind;

/// 播放时解密缓存目录名（位于应用本地数据目录，不进入音乐库扫描范围）。
const PLAYBACK_CACHE_DIR: &str = "playback_cache";
/// 播放缓存的最大保留时间，过期文件在首次解密时顺带清理。
const PLAYBACK_CACHE_MAX_AGE: Duration = Duration::from_secs(30 * 24 * 60 * 60);
/// 播放解密串行化，避免同一首/多首同时解密互相干扰。
static PLAYBACK_DECRYPT_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static PLAYBACK_CACHE_CLEANED: AtomicBool = AtomicBool::new(false);

/// 面向界面的通用错误：不暴露解密/加密格式细节。
const UNSUPPORTED_PLAYBACK_ERROR: &str = "无法播放该文件（格式不受支持）";

/// 缓存布局/产物约定版本；输出规则变化时递增，使旧目录自然成为孤儿。
const CACHE_SCHEMA_VERSION: &str = "v1";

fn modified_ms(meta: &std::fs::Metadata) -> u128 {
    meta.modified()
        .ok()
        .and_then(|time| time.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

/// 源文件身份原始标识：完整路径 + 大小 + 修改时间。
/// 路径、大小或 mtime 任一变化即视为不同源，避免不同文件串用转换缓存。
pub(super) fn source_identity(input: &Path, meta: &std::fs::Metadata) -> String {
    format!(
        "{}\u{0}{}\u{0}{}",
        input.to_string_lossy(),
        meta.len(),
        modified_ms(meta)
    )
}

/// 外部工具指纹：解析后的真实路径 + 文件大小 + mtime。
/// 换配置路径、替换二进制或升级工具都会得到不同指纹，使旧缓存不再命中。
pub(super) fn tool_fingerprint(tool: &Path) -> Result<String, String> {
    let canonical = std::fs::canonicalize(tool).map_err(|e| format!("解析工具路径失败: {}", e))?;
    let meta = std::fs::metadata(&canonical).map_err(|e| format!("读取工具信息失败: {}", e))?;
    if !meta.is_file() {
        return Err("工具路径不是文件".to_string());
    }
    Ok(format!(
        "{}\u{0}{}\u{0}{}",
        canonical.to_string_lossy(),
        meta.len(),
        modified_ms(&meta)
    ))
}

/// NCM 内置解码播放缓存 profile：输出格式由 NCM 头决定，仅需隔离解码器规则版本。
pub(super) fn ncm_playback_profile_key() -> String {
    format!("playback-ncm\u{0}{}", CACHE_SCHEMA_VERSION)
}

/// 外部 `um` 播放缓存 profile。
pub(super) fn um_playback_profile_key(tool: &Path) -> Result<String, String> {
    Ok(format!(
        "playback-um\u{0}{}\u{0}{}",
        CACHE_SCHEMA_VERSION,
        tool_fingerprint(tool)?
    ))
}

/// 批量转换缓存 profile：转换器类型 + 已知输出格式 + 工具指纹 + 缓存规则版本。
pub(super) fn batch_cache_profile_key(kind: ConvertKind, tool: &Path) -> Result<String, String> {
    let pipeline = match kind {
        ConvertKind::Encrypted => "batch-um",
        ConvertKind::Unsupported => "batch-ffmpeg-flac",
    };
    Ok(format!(
        "{}\u{0}{}\u{0}{}",
        pipeline,
        CACHE_SCHEMA_VERSION,
        tool_fingerprint(tool)?
    ))
}

fn cache_identity(input: &Path, meta: &std::fs::Metadata, profile_key: &str) -> String {
    format!("{}\u{0}{}", source_identity(input, meta), profile_key)
}

/// 批次转换输出子目录名：源身份 + 输出 profile 的 md5 前 8 字节（16 hex）。
/// 同 stem 的不同源、不同转换工具/输出 profile 落到不同目录互不命中；
/// 只有源身份与 profile 都相同的二次转换才复用缓存。
pub(super) fn source_cache_dir_name(
    input: &Path,
    meta: &std::fs::Metadata,
    profile_key: &str,
) -> String {
    let digest = md5_compute(cache_identity(input, meta, profile_key).as_bytes());
    digest[..8]
        .iter()
        .map(|byte| format!("{:02x}", byte))
        .collect()
}

/// 播放解密缓存目录名：源身份 + 输出 profile 的完整 md5。
fn playback_cache_dir_name(input: &Path, meta: &std::fs::Metadata, profile_key: &str) -> String {
    format!(
        "{:x}",
        md5_compute(cache_identity(input, meta, profile_key).as_bytes())
    )
}

/// 播放前准备：加密文件先在底层解密到应用缓存目录，返回可直接交给播放器的路径。
/// 非加密文件原样返回，不产生任何额外 I/O。
pub async fn prepare_playback_path(db: &Database, input: &Path) -> Result<PathBuf, String> {
    if !is_encrypted_path(input) {
        return Ok(input.to_path_buf());
    }
    let cache_root = crate::paths::get_local_data_dir()
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?
        .join(PLAYBACK_CACHE_DIR);
    prepare_playback_path_in(db, input, &cache_root).await
}

pub(super) async fn prepare_playback_path_in(
    db: &Database,
    input: &Path,
    cache_root: &Path,
) -> Result<PathBuf, String> {
    if !is_encrypted_path(input) {
        return Ok(input.to_path_buf());
    }

    let metadata = tokio::fs::metadata(input)
        .await
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?;
    let ncm = is_ncm_path(input);
    let um_tool = if ncm {
        None
    } else {
        Some(
            resolve_tool_from_db(db, ConvertKind::Encrypted)
                .await?
                .ok_or_else(|| UNSUPPORTED_PLAYBACK_ERROR.to_string())?,
        )
    };
    let profile_key = if ncm {
        ncm_playback_profile_key()
    } else {
        let Some(tool) = um_tool.as_deref() else {
            return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
        };
        um_playback_profile_key(tool).map_err(|e| {
            warn!(
                "Failed to fingerprint um tool for playback {}: {}",
                display_file_name(input),
                truncate_error(&e)
            );
            UNSUPPORTED_PLAYBACK_ERROR.to_string()
        })?
    };
    let cache_dir = cache_root.join(playback_cache_dir_name(input, &metadata, &profile_key));
    tokio::fs::create_dir_all(&cache_dir)
        .await
        .map_err(|_| UNSUPPORTED_PLAYBACK_ERROR.to_string())?;

    schedule_cache_cleanup(cache_root.to_path_buf());

    let stem = input
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("audio");

    if let Some(existing) = find_existing_output(&cache_dir, stem, None).await {
        return Ok(existing);
    }

    let _guard = PLAYBACK_DECRYPT_LOCK.lock().await;
    // 等锁期间可能已有同一首歌完成解密
    if let Some(existing) = find_existing_output(&cache_dir, stem, None).await {
        return Ok(existing);
    }

    let output = if ncm {
        // NCM 内置解密：不依赖外部 um，流式解出原始音频
        match run_ncm_decrypt(input, &cache_dir).await {
            Ok(path) => path,
            Err(e) => {
                warn!(
                    "NCM playback decrypt failed for {}: {}",
                    display_file_name(input),
                    truncate_error(&e)
                );
                return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
            }
        }
    } else {
        let Some(tool) = um_tool.as_deref() else {
            return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
        };
        if let Err(e) = run_um(tool, input, &cache_dir, stem).await {
            warn!(
                "Playback decrypt failed for {}: {}",
                display_file_name(input),
                truncate_error(&e)
            );
            return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
        }
        find_existing_output(&cache_dir, stem, None)
            .await
            .ok_or_else(|| UNSUPPORTED_PLAYBACK_ERROR.to_string())?
    };

    if !output.is_file() {
        return Err(UNSUPPORTED_PLAYBACK_ERROR.to_string());
    }

    info!(
        "Decrypted encrypted song for playback: {}",
        display_file_name(input)
    );
    Ok(output)
}

fn display_file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "<unknown>".to_string())
}

fn is_ncm_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("ncm"))
}

/// 在 blocking 线程中流式解密 NCM 到缓存目录，返回实际输出文件路径。
///
/// 写入策略：先写同目录临时文件（`<stem>.<ext>.part`），`sync_all` 后再 rename 到
/// 最终名。rename 在同一文件系统内是原子的 —— 否则解码中途失败会留下半截文件，
/// 而 `find_existing_output` 只判断「文件存在」，下次播放会命中这个损坏缓存
/// （表现为播放失败或杂音，且永远不会自愈）。
pub(super) async fn run_ncm_decrypt(input: &Path, out_dir: &Path) -> Result<PathBuf, String> {
    let input = input.to_path_buf();
    let out_dir = out_dir.to_path_buf();
    tokio::task::spawn_blocking(move || {
        let (mut decoder, headers) = ncm2mp3_core::NcmDecoder::open(&input)
            .map_err(|e| format!("NCM parse failed: {}", e))?;
        // 嗅探失败说明解出的音频头不是已知格式，通常是损坏文件，不能写入
        if headers.detected_format.extension() == "bin" {
            return Err("NCM audio format is unknown".to_string());
        }
        let extension = headers.effective_format().extension();
        let stem = input
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("audio");
        let output = out_dir.join(format!("{}.{}", stem, extension));
        // 临时名带 `.part`：`find_existing_output` 要求扩展名是可播放格式且 stem
        // 完全一致，因此半成品不会被误认成有效缓存。
        let tmp = out_dir.join(format!("{}.{}.part", stem, extension));

        let write_result = (|| -> Result<(), String> {
            let mut file = std::fs::File::create(&tmp)
                .map_err(|e| format!("Failed to create decrypted file: {}", e))?;
            decoder
                .decode_to_writer(&mut file)
                .map_err(|e| format!("NCM decode failed: {}", e))?;
            file.sync_all()
                .map_err(|e| format!("Failed to flush decrypted file: {}", e))?;
            // 0 字节输出说明解码实际没写出数据，不能落成有效缓存
            let size = file.metadata().map(|m| m.len()).unwrap_or(0);
            if size == 0 {
                return Err("NCM decode produced an empty file".to_string());
            }
            std::fs::rename(&tmp, &output)
                .map_err(|e| format!("Failed to finalize decrypted file: {}", e))?;
            Ok(())
        })();

        if let Err(e) = write_result {
            // 清理半截临时文件，避免缓存目录堆积无效数据
            let _ = std::fs::remove_file(&tmp);
            return Err(e);
        }
        Ok(output)
    })
    .await
    .map_err(|e| format!("NCM decode task failed: {}", e))?
}

/// 递归收集 staging 目录下的普通音频文件（外部 um 可能保留子目录）。
fn collect_staged_audio_files(staging: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    for entry in WalkDir::new(staging).min_depth(1).into_iter() {
        let entry = entry.map_err(|e| format!("读取临时输出目录失败: {}", e))?;
        if !entry.file_type().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if is_normal_audio_file(&name) {
            files.push(entry.into_path());
        }
    }
    files.sort();
    Ok(files)
}

/// 调用外部 `um` 解密：先写入同目录的隔离 staging 目录，确认进程成功、文件非空后
/// 再原子 rename 到 `out_parent`。
///
/// 旧实现直接让 `um` 写 `out_parent` 并用 before/after 文件列表 diff 判断输出：
/// ① `um` 失败/崩溃留下的非空半截文件会留在缓存目录，下次 `find_existing_output`
/// 仅凭「非空」把它当有效缓存，永久命中坏文件且不再重试；② 覆盖同名输出时 diff
/// 为空，只能靠 stem 回退，无法区分「成功覆盖」与「旧残留」。staging 后失败或
/// 空文件都不会污染 `out_parent`，重试时能重新调用工具。
pub(super) async fn run_um(
    tool: &Path,
    input: &Path,
    out_parent: &Path,
    _stem: &str,
) -> Result<(), String> {
    let staging = out_parent.join(format!(".um-staging-{}", uuid::Uuid::new_v4()));
    tokio::fs::create_dir_all(&staging)
        .await
        .map_err(|e| format!("创建临时输出目录失败: {}", e))?;

    let result = run_um_in_staging(tool, input, out_parent, &staging).await;
    if let Err(e) = tokio::fs::remove_dir_all(&staging).await {
        tracing::debug!("Failed to clean um staging dir {:?}: {}", staging, e);
    }
    result
}

async fn run_um_in_staging(
    tool: &Path,
    input: &Path,
    out_parent: &Path,
    staging: &Path,
) -> Result<(), String> {
    let output = run_command(
        tool,
        vec![
            "-o".into(),
            staging.as_os_str().to_owned(),
            input.as_os_str().to_owned(),
        ],
    )
    .await?;
    if !output.status.success() {
        return Err(command_error(&output));
    }

    let staging_path = staging.to_path_buf();
    let files = tokio::task::spawn_blocking(move || collect_staged_audio_files(&staging_path))
        .await
        .map_err(|e| format!("读取临时输出目录任务失败: {}", e))??;
    if files.is_empty() {
        return Err("转换完成但未找到输出文件".to_string());
    }

    // 校验全部产物非空后再统一搬运，避免把半截/空文件落成有效缓存。
    for src in &files {
        let meta = tokio::fs::metadata(src)
            .await
            .map_err(|e| format!("读取转换输出信息失败: {}", e))?;
        if meta.len() == 0 {
            return Err("转换输出为空文件".to_string());
        }
    }

    let mut moved: Vec<PathBuf> = Vec::with_capacity(files.len());
    for src in files {
        let Some(file_name) = src.file_name().map(|name| name.to_os_string()) else {
            return Err("转换输出文件名无效".to_string());
        };
        let dest = out_parent.join(&file_name);
        if tokio::fs::metadata(&dest).await.is_ok() {
            if let Err(e) = tokio::fs::remove_file(&dest).await {
                for path in moved {
                    let _ = tokio::fs::remove_file(path).await;
                }
                return Err(format!("替换旧输出文件失败: {}", e));
            }
        }
        if let Err(e) = tokio::fs::rename(&src, &dest).await {
            for path in moved {
                let _ = tokio::fs::remove_file(path).await;
            }
            return Err(format!("移动转换输出文件失败: {}", e));
        }
        moved.push(dest);
    }
    Ok(())
}

fn is_encrypted_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(is_encrypted_extension)
}

fn schedule_cache_cleanup(root: PathBuf) {
    if PLAYBACK_CACHE_CLEANED.swap(true, Ordering::Relaxed) {
        return;
    }
    tokio::task::spawn_blocking(move || {
        let removed = cleanup_old_cache(&root, PLAYBACK_CACHE_MAX_AGE);
        if removed > 0 {
            info!("Playback cache cleanup removed {} expired file(s)", removed);
        }
    });
}

fn cleanup_old_cache(root: &Path, max_age: Duration) -> usize {
    let Ok(entries) = std::fs::read_dir(root) else {
        return 0;
    };
    let now = SystemTime::now();
    let mut removed = 0;
    for entry in entries.flatten() {
        let Ok(files) = std::fs::read_dir(entry.path()) else {
            continue;
        };
        for file in files.flatten() {
            let is_file = file
                .file_type()
                .map(|file_type| file_type.is_file())
                .unwrap_or(false);
            if !is_file {
                continue;
            }
            let expired = file
                .metadata()
                .ok()
                .and_then(|metadata| metadata.modified().ok())
                .and_then(|modified| now.duration_since(modified).ok())
                .is_some_and(|age| age >= max_age);
            if expired && std::fs::remove_file(file.path()).is_ok() {
                removed += 1;
            }
        }
    }
    removed
}

pub(super) fn is_normal_audio_file(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_lowercase())
        .is_some_and(|ext| NORMAL_AUDIO_EXTENSIONS.contains(&ext.as_str()))
}

/// 读取文件头（最多 12 字节），用于轻量音频签名校验。
fn read_audio_header(path: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let mut file = std::fs::File::open(path)?;
    let mut buffer = [0u8; 12];
    let read = file.read(&mut buffer)?;
    Ok(buffer[..read].to_vec())
}

/// 按扩展名校验轻量音频文件头；只识别常见容器魔数，不解析完整容器。
pub(super) fn has_valid_audio_header(extension: &str, header: &[u8]) -> bool {
    let starts_with = |magic: &[u8]| header.len() >= magic.len() && &header[..magic.len()] == magic;
    let at = |start: usize, end: usize| -> Option<&[u8]> {
        if header.len() >= end {
            Some(&header[start..end])
        } else {
            None
        }
    };
    let ext = extension.to_ascii_lowercase();
    match ext.as_str() {
        "flac" => starts_with(b"fLaC"),
        "wav" => {
            (starts_with(b"RIFF") || starts_with(b"RF64") || starts_with(b"BW64"))
                && at(8, 12) == Some(b"WAVE")
        }
        "ogg" | "opus" => starts_with(b"OggS"),
        "mp3" => {
            starts_with(b"ID3")
                || (header.len() >= 4
                    && header[0] == 0xFF
                    && (header[1] & 0xE0) == 0xE0
                    && (header[1] & 0x18) != 0x08
                    && (header[1] & 0x06) != 0
                    && (header[2] & 0xF0) != 0xF0
                    && (header[2] & 0x0C) != 0x0C)
        }
        "m4a" | "alac" => at(4, 8) == Some(b"ftyp"),
        "aac" => {
            (header.len() >= 2 && header[0] == 0xFF && (header[1] & 0xF6) == 0xF0)
                || starts_with(b"ID3")
                || at(4, 8) == Some(b"ftyp")
        }
        "aif" | "aiff" => {
            starts_with(b"FORM") && matches!(at(8, 12), Some(b"AIFF") | Some(b"AIFC"))
        }
        "caf" => starts_with(b"caff"),
        "dsf" => starts_with(b"DSD "),
        "dff" => starts_with(b"FRM8"),
        "dsd" => starts_with(b"DSD ") || starts_with(b"FRM8") || starts_with(b"DSDIFF"),
        _ => false,
    }
}

/// 输出目录中是否已有同名的可播放文件（大小写不敏感，避免重复转换）。
///
/// `expected_extension` 为 `Some` 时只接受精确匹配的扩展名（如 FFmpeg 固定产出 `.flac`），
/// 其它格式的旧文件不会挡住正确格式的转换；`None` 用于工具 profile 已隔离、输出后缀
/// 由工具/源决定的场景。多个候选按路径排序后取第一个，避免依赖目录遍历顺序。
///
/// 空文件或音频文件头损坏的文件不能当作有效缓存 —— 旧版本/异常中断留下的
/// 非空截断文件若被命中，播放会一直失败且不会触发重新转换；命中校验失败时
/// 删除该损坏缓存并返回 None，让调用方重新生成。
pub(super) async fn find_existing_output(
    dir: &Path,
    stem: &str,
    expected_extension: Option<&str>,
) -> Option<PathBuf> {
    let mut entries = tokio::fs::read_dir(dir).await.ok()?;
    let mut candidates = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        let is_file = entry
            .file_type()
            .await
            .map(|file_type| file_type.is_file())
            .unwrap_or(false);
        if !is_file {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let path = Path::new(&name);
        let entry_stem = path.file_stem().and_then(|value| value.to_str());
        let extension = path.extension().and_then(|value| value.to_str());
        if !entry_stem.is_some_and(|value| value.eq_ignore_ascii_case(stem))
            || !is_normal_audio_file(&name)
        {
            continue;
        }
        if let Some(expected) = expected_extension {
            if !extension.is_some_and(|ext| ext.eq_ignore_ascii_case(expected)) {
                continue;
            }
        }
        candidates.push(entry.path());
    }
    candidates.sort();

    for path in candidates {
        let non_empty = tokio::fs::metadata(&path)
            .await
            .map(|m| m.len() > 0)
            .unwrap_or(false);
        if !non_empty {
            continue;
        }
        let Some(extension) = path.extension().and_then(|value| value.to_str()) else {
            continue;
        };
        let header = match read_audio_header(&path) {
            Ok(header) => header,
            Err(e) => {
                tracing::warn!("Failed to read audio cache header {:?}: {}", path, e);
                continue;
            }
        };
        if !has_valid_audio_header(extension, &header) {
            tracing::warn!("Removing audio cache with invalid header: {:?}", path);
            if let Err(e) = tokio::fs::remove_file(&path).await {
                tracing::warn!("Failed to remove invalid audio cache {:?}: {}", path, e);
            }
            continue;
        }
        return Some(path);
    }
    None
}
