//! 批量转换（加密解锁 / 不支持格式转码）主循环、暂存落盘与 FFmpeg 产物校验。

use std::path::{Path, PathBuf};
use std::time::Duration;

use tauri::{AppHandle, Emitter};
use tracing::{info, warn};

use crate::database::Database;

use super::cache::{
    batch_cache_profile_key, find_trusted_cached_output, run_um, source_cache_dir_name,
    write_cache_manifest, CacheManifest, MANIFEST_KIND_BATCH_FFMPEG, MANIFEST_KIND_BATCH_UM,
};
use super::gc::cleanup_orphan_converted_outputs;
use super::process::{command_error, run_command_with_timeout, truncate_error, PROCESS_TIMEOUT};
use super::tool::{
    collect_unsupported_files, filter_encrypted_paths, output_folder, output_parent_for,
    resolve_tool_from_db, tool_setting,
};
use super::{ConversionError, ConversionSummary, ConvertKind, ConvertProgress};

/// 同一时间只允许一个转换任务，避免重复点击/多入口并发写同一输出目录。
static CONVERSION_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub async fn run_conversion(
    db: &Database,
    app: &AppHandle,
    kind: ConvertKind,
) -> Result<ConversionSummary, String> {
    let _guard = CONVERSION_LOCK
        .try_lock()
        .map_err(|_| "已有转换任务在进行中，请稍后再试".to_string())?;

    let mut summary = convert_targets(db, kind, |progress| {
        let _ = app.emit("convert_progress", progress);
    })
    .await?;

    if summary.converted > 0 {
        // 只扫描输出目录：不会触发全局清理，也不会影响主曲库中其他歌曲。
        if let Err(e) = crate::scanner::scan_and_persist(
            db,
            &summary.output_folder,
            crate::scanner::CleanupScope::Folder,
            app,
        )
        .await
        {
            warn!("Scan converted output failed: {}", e);
            summary.scan_error = Some(e.to_string());
        }
    }

    info!(
        "Conversion finished: {} converted, {} skipped, {} failed",
        summary.converted, summary.skipped, summary.failed
    );

    Ok(summary)
}

/// 执行转换主循环。与事件发送、转换后扫描解耦，便于单元测试。
pub(super) async fn convert_targets<F>(
    db: &Database,
    kind: ConvertKind,
    mut on_progress: F,
) -> Result<ConversionSummary, String>
where
    F: FnMut(ConvertProgress),
{
    let music_folder = db
        .get_setting("music_folder")
        .await
        .map_err(|e| e.to_string())?
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "请先设置音乐文件夹".to_string())?;
    let music_path = PathBuf::from(&music_folder);
    if !music_path.is_dir() {
        return Err(format!("音乐文件夹不存在: {}", music_folder));
    }

    let (_, tool_name) = tool_setting(kind);
    let tool = resolve_tool_from_db(db, kind)
        .await?
        .ok_or_else(|| format!("未找到 {}，请在设置中选择可执行文件", tool_name))?;
    let profile_key =
        batch_cache_profile_key(kind, &tool).map_err(|e| format!("计算转换缓存指纹失败: {}", e))?;
    let manifest_kind = match kind {
        ConvertKind::Encrypted => MANIFEST_KIND_BATCH_UM,
        ConvertKind::Unsupported => MANIFEST_KIND_BATCH_FFMPEG,
    };
    let expected_extension = match kind {
        ConvertKind::Encrypted => None,
        ConvertKind::Unsupported => Some("flac"),
    };

    let inputs = match kind {
        ConvertKind::Encrypted => {
            filter_encrypted_paths(db.get_all_song_paths().await.map_err(|e| e.to_string())?)
        }
        ConvertKind::Unsupported => {
            let folder = music_folder.clone();
            tokio::task::spawn_blocking(move || collect_unsupported_files(&folder))
                .await
                .map_err(|e| e.to_string())?
        }
    };

    let total = inputs.len();
    let out_dir = output_folder(&music_folder);
    tokio::fs::create_dir_all(&out_dir)
        .await
        .map_err(|e| format!("创建输出目录失败: {}", e))?;

    let mut summary = ConversionSummary {
        total,
        converted: 0,
        skipped: 0,
        failed: 0,
        output_folder: out_dir.to_string_lossy().to_string(),
        errors: Vec::new(),
        scan_error: None,
    };

    info!(
        "Starting {:?} conversion: {} file(s) -> {}",
        kind, total, summary.output_folder
    );

    let mut report = |processed: usize, current: &str, status: &str, error: Option<String>| {
        on_progress(ConvertProgress {
            kind,
            processed,
            total,
            current: current.to_string(),
            status: status.to_string(),
            error,
        });
    };

    for (index, input) in inputs.iter().enumerate() {
        let display = input
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| input.to_string_lossy().to_string());
        report(index, &display, "converting", None);

        if !input.is_file() {
            record_failure(&mut summary, input, "文件不存在");
            report(
                index + 1,
                &display,
                "failed",
                Some("文件不存在".to_string()),
            );
            continue;
        }

        let out_parent = output_parent_for(&music_path, &out_dir, input);
        let meta = match tokio::fs::metadata(input).await {
            Ok(meta) => meta,
            Err(e) => {
                let error = format!("读取文件信息失败: {}", e);
                record_failure(&mut summary, input, &error);
                report(index + 1, &display, "failed", Some(error));
                continue;
            }
        };
        // 同一源文件的输出落在「源身份 + 输出 profile」子目录；同 stem 不同源、
        // 同源但不同工具/输出格式互不串用缓存。
        let source_dir = out_parent.join(source_cache_dir_name(input, &meta, &profile_key));
        if let Err(e) = tokio::fs::create_dir_all(&source_dir).await {
            let error = format!("创建输出目录失败: {}", e);
            record_failure(&mut summary, input, &error);
            report(index + 1, &display, "failed", Some(error));
            continue;
        }

        let stem = input
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("audio");

        if find_trusted_cached_output(
            &source_dir,
            stem,
            expected_extension,
            manifest_kind,
            &profile_key,
            input,
            &meta,
        )
        .await
        .is_some()
        {
            summary.skipped += 1;
            report(index + 1, &display, "done", None);
            continue;
        }

        let result = match kind {
            ConvertKind::Encrypted => match run_um(&tool, input, &source_dir, stem).await {
                Ok(outputs) => {
                    let manifest =
                        CacheManifest::new(manifest_kind, input, &meta, &profile_key, &outputs);
                    write_cache_manifest(&source_dir, &manifest).await;
                    Ok(())
                }
                Err(error) => Err(error),
            },
            ConvertKind::Unsupported => {
                let output = source_dir.join(format!("{}.flac", stem));
                match run_ffmpeg(&tool, input, &output).await {
                    Ok(()) => {
                        let manifest = CacheManifest::new(
                            manifest_kind,
                            input,
                            &meta,
                            &profile_key,
                            std::slice::from_ref(&output),
                        );
                        write_cache_manifest(&source_dir, &manifest).await;
                        Ok(())
                    }
                    Err(error) => Err(error),
                }
            }
        };

        match result {
            Ok(()) => {
                summary.converted += 1;
                report(index + 1, &display, "done", None);
            }
            Err(error) => {
                record_failure(&mut summary, input, &error);
                report(index + 1, &display, "failed", Some(error));
            }
        }
    }

    // 批次结束顺带清理失效身份目录；GC 失败只记日志，不影响转换结果。
    match cleanup_orphan_converted_outputs(db, &music_folder).await {
        Ok(report) => {
            if report.removed_files > 0 || report.removed_dirs > 0 || report.kept_db_files > 0 {
                info!(
                    "Converted output GC: removed {} file(s), {} dir(s); kept {} DB-referenced file(s)",
                    report.removed_files, report.removed_dirs, report.kept_db_files
                );
            }
        }
        Err(e) => warn!("Converted output GC failed: {}", e),
    }

    Ok(summary)
}

fn record_failure(summary: &mut ConversionSummary, input: &Path, error: &str) {
    summary.failed += 1;
    summary.errors.push(ConversionError {
        path: input.to_string_lossy().to_string(),
        error: truncate_error(error),
    });
}

/// 最终输出对应的半成品临时文件：同目录、`.part` 后缀，扩展名不属于任何可播放格式，
/// 因此不会被 `find_existing_output` 误判为有效缓存。
pub(super) fn part_path(output: &Path) -> PathBuf {
    let mut name = output
        .file_name()
        .map(|name| name.to_os_string())
        .unwrap_or_default();
    name.push(".part");
    output.with_file_name(name)
}

async fn remove_temp_file(path: &Path) {
    let _ = tokio::fs::remove_file(path).await;
}

/// 读取产物前 4 字节，校验 FLAC 魔数 `fLaC`（ffmpeg flac 编码器的固定容器头）。
async fn looks_like_flac(path: &Path) -> bool {
    use tokio::io::AsyncReadExt;
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return false;
    };
    let mut header = [0u8; 4];
    file.read_exact(&mut header).await.is_ok() && header == *b"fLaC"
}

pub(super) async fn run_ffmpeg(tool: &Path, input: &Path, output: &Path) -> Result<(), String> {
    run_ffmpeg_with_timeout(tool, input, output, PROCESS_TIMEOUT).await
}

pub(super) async fn run_ffmpeg_with_timeout(
    tool: &Path,
    input: &Path,
    output: &Path,
    timeout: Duration,
) -> Result<(), String> {
    let tmp = part_path(output);
    // 清掉上次崩溃遗留的同名半成品，避免旧半截内容被本次续写或干扰校验。
    remove_temp_file(&tmp).await;

    let exec = match run_command_with_timeout(
        tool,
        vec![
            "-hide_banner".into(),
            "-loglevel".into(),
            "error".into(),
            "-y".into(),
            "-i".into(),
            input.as_os_str().to_owned(),
            "-map".into(),
            "0:a:0".into(),
            "-vn".into(),
            "-map_metadata".into(),
            "0".into(),
            "-c:a".into(),
            "flac".into(),
            // 临时文件用 `.part` 后缀，muxer 必须显式指定，不能靠扩展名推断
            "-f".into(),
            "flac".into(),
            tmp.as_os_str().to_owned(),
        ],
        timeout,
    )
    .await
    {
        Ok(exec) => exec,
        Err(e) => {
            remove_temp_file(&tmp).await;
            return Err(e);
        }
    };

    if !exec.status.success() {
        remove_temp_file(&tmp).await;
        return Err(command_error(&exec));
    }

    // 校验临时产物：存在、非空、FLAC 魔数；任一不通过都不得落成有效缓存。
    let meta = match tokio::fs::metadata(&tmp).await {
        Ok(meta) => meta,
        Err(_) => {
            remove_temp_file(&tmp).await;
            return Err("转码完成但未找到输出文件".to_string());
        }
    };
    if meta.len() == 0 {
        remove_temp_file(&tmp).await;
        return Err("转码输出为空".to_string());
    }
    if !looks_like_flac(&tmp).await {
        remove_temp_file(&tmp).await;
        return Err("转码输出格式校验失败".to_string());
    }

    // 同目录 rename 是原子操作：只有校验通过的完整产物才会出现在最终路径上。
    if let Err(e) = tokio::fs::rename(&tmp, output).await {
        remove_temp_file(&tmp).await;
        return Err(format!("写入输出文件失败: {}", e));
    }
    Ok(())
}
