use std::collections::HashMap;
#[cfg(not(feature = "aura-beta"))]
use std::fmt::Write as _;
#[cfg(not(feature = "aura-beta"))]
use std::fs;
use tauri::State;

use super::common::{validate_path_in_music_folder, ApiResponse};
#[cfg(not(feature = "aura-beta"))]
use crate::app_log;
use crate::database::Database;
use crate::database::PlayHistory;

/// 合法日志级别白名单
#[cfg(not(feature = "aura-beta"))]
fn is_valid_level(level: &str) -> bool {
    const VALID_LEVELS: &[&str] = &["INFO", "WARN", "ERROR", "DEBUG", "TRACE"];
    VALID_LEVELS.contains(&level)
}

// ==================== 日志（读取内存环形缓冲，见 crate::app_log） ====================

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn get_logs(
    level: Option<String>,
    limit: Option<i64>,
) -> Result<ApiResponse<Vec<app_log::AppLog>>, String> {
    if let Some(ref l) = level {
        if !is_valid_level(l) {
            return Ok(ApiResponse::err(format!("Invalid log level: {}", l)));
        }
    }
    Ok(ApiResponse::ok(app_log::get_logs(level.as_deref(), limit)))
}

/// 清空当前会话系统日志与持久化日志文件（含轮转备份）；前端操作日志由调用方同步清空。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn clear_logs() -> Result<ApiResponse<usize>, String> {
    Ok(ApiResponse::ok(app_log::clear()))
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn get_logs_as_text() -> Result<ApiResponse<String>, String> {
    let logs = app_log::get_logs(None, Some(app_log::MAX_LOG_ENTRIES as i64));

    let mut output = String::new();
    let _ = writeln!(&mut output, "=== JlocalMusic 日志 ===");
    let _ = writeln!(&mut output, "应用版本: v{}", env!("CARGO_PKG_VERSION"));
    #[cfg(feature = "aura-beta")]
    let _ = writeln!(
        &mut output,
        "Aura 开发号: {}",
        crate::branding::AURA_DEV_VERSION
    );
    let _ = writeln!(&mut output, "平台: {}", std::env::consts::OS);
    let _ = writeln!(&mut output, "架构: {}", std::env::consts::ARCH);
    match app_log::get_log_file_path() {
        Some(path) => {
            let _ = writeln!(&mut output, "日志文件: {}", path.display());
        }
        None => {
            let _ = writeln!(&mut output, "日志文件: (未启用)");
        }
    }
    let _ = writeln!(&mut output, "===================");
    let _ = writeln!(&mut output);

    for log in logs {
        let _ = writeln!(
            &mut output,
            "{}",
            app_log::format_log_line(
                &log.created_at,
                &log.level,
                log.target.as_deref(),
                &log.message,
                log.fields.as_ref()
            )
        );
    }

    Ok(ApiResponse::ok(output))
}

/// 前端主动上报错误 / 关键操作：写入同一份 tracing 日志（内存 + 持久化文件）。
#[tauri::command]
pub fn log_frontend(
    level: Option<String>,
    message: String,
    detail: Option<String>,
) -> Result<ApiResponse<()>, String> {
    let message = message.trim();
    if message.is_empty() {
        return Ok(ApiResponse::ok(()));
    }
    let detail = detail.unwrap_or_default();
    let detail = detail.trim();
    let mut text = if detail.is_empty() {
        message.to_string()
    } else {
        format!("{} | {}", message, detail)
    };
    if text.chars().count() > 8000 {
        text = text.chars().take(8000).collect::<String>() + "…[truncated]";
    }

    match level
        .unwrap_or_else(|| "INFO".into())
        .to_uppercase()
        .as_str()
    {
        "ERROR" => tracing::error!(target: "frontend", "{}", text),
        "WARN" => tracing::warn!(target: "frontend", "{}", text),
        "DEBUG" => tracing::debug!(target: "frontend", "{}", text),
        "TRACE" => tracing::trace!(target: "frontend", "{}", text),
        _ => tracing::info!(target: "frontend", "{}", text),
    }
    Ok(ApiResponse::ok(()))
}

/// 读取持久化日志末尾 `limit` 行（含上一轮轮转备份），默认 500 行、上限 2000 行。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn get_persistent_logs(limit: Option<usize>) -> Result<ApiResponse<String>, String> {
    let limit = limit.unwrap_or(500).clamp(1, 2000);
    Ok(ApiResponse::ok(app_log::read_persistent_log_tail(limit)))
}

/// 返回当前持久化日志文件路径（未启用时为空字符串）。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn get_log_file_path() -> Result<ApiResponse<String>, String> {
    Ok(ApiResponse::ok(
        app_log::get_log_file_path()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
    ))
}

/// 收集最近 3 份 macOS 崩溃报告（仅文件名 + 末尾 12000 字符，避免诊断文本过大）。
#[cfg(all(target_os = "macos", not(feature = "aura-beta")))]
fn collect_crash_reports() -> Vec<(String, String)> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let dir = home.join("Library/Logs/DiagnosticReports");
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut files: Vec<(std::path::PathBuf, std::time::SystemTime)> = entries
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.file_name()
                .to_string_lossy()
                .to_lowercase()
                .contains("jlocal")
        })
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            Some((e.path(), meta.modified().ok()?))
        })
        .collect();
    files.sort_by_key(|b| std::cmp::Reverse(b.1));
    files
        .into_iter()
        .take(3)
        .map(|(path, _)| {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "crash-report".to_string());
            let content = fs::read_to_string(&path).unwrap_or_default();
            let tail: String = if content.chars().count() > 12_000 {
                let skip = content.chars().count() - 12_000;
                content.chars().skip(skip).collect()
            } else {
                content
            };
            (name, tail)
        })
        .collect()
}

#[cfg(all(not(target_os = "macos"), not(feature = "aura-beta")))]
fn collect_crash_reports() -> Vec<(String, String)> {
    Vec::new()
}

/// 生成完整的诊断文本（内存日志 + 持久化日志 + 前端操作日志 + 最近崩溃报告）。
#[cfg(not(feature = "aura-beta"))]
pub fn build_diagnostics_report(operation_logs: &[String]) -> String {
    let mut output = String::new();
    let _ = writeln!(&mut output, "=== JlocalMusic 诊断信息 ===");
    let _ = writeln!(
        &mut output,
        "生成时间: {}",
        chrono::Local::now().format("%Y-%m-%d %H:%M:%S")
    );
    let _ = writeln!(&mut output, "应用版本: v{}", env!("CARGO_PKG_VERSION"));
    #[cfg(feature = "aura-beta")]
    let _ = writeln!(
        &mut output,
        "Aura 开发号: {}",
        crate::branding::AURA_DEV_VERSION
    );
    let _ = writeln!(
        &mut output,
        "系统: {} {}",
        std::env::consts::OS,
        std::env::consts::ARCH
    );
    match app_log::get_log_file_path() {
        Some(path) => {
            let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            let _ = writeln!(&mut output, "日志文件: {} ({} bytes)", path.display(), size);
        }
        None => {
            let _ = writeln!(&mut output, "日志文件: (未启用)");
        }
    }
    let _ = writeln!(&mut output);

    let _ = writeln!(
        &mut output,
        "=== 当前会话内存日志（新→旧，最多 500 条） ==="
    );
    let logs = app_log::get_logs(None, Some(app_log::MAX_LOG_ENTRIES as i64));
    if logs.is_empty() {
        let _ = writeln!(&mut output, "(暂无日志)");
    } else {
        for log in &logs {
            let _ = writeln!(
                &mut output,
                "{}",
                app_log::format_log_line(
                    &log.created_at,
                    &log.level,
                    log.target.as_deref(),
                    &log.message,
                    log.fields.as_ref()
                )
            );
        }
    }
    let _ = writeln!(&mut output);

    let _ = writeln!(
        &mut output,
        "=== 持久化日志（末尾 800 行，含上一轮轮转备份） ==="
    );
    let tail = app_log::read_persistent_log_tail(800);
    if tail.is_empty() {
        let _ = writeln!(&mut output, "(暂无持久化日志)");
    } else {
        let _ = writeln!(&mut output, "{}", tail);
    }
    let _ = writeln!(&mut output);

    let _ = writeln!(&mut output, "=== 操作日志（最近 500 条） ===");
    if operation_logs.is_empty() {
        let _ = writeln!(&mut output, "(暂无操作日志)");
    } else {
        for line in operation_logs {
            let _ = writeln!(&mut output, "{}", line);
        }
    }
    let _ = writeln!(&mut output);

    let crash_reports = collect_crash_reports();
    if !crash_reports.is_empty() {
        let _ = writeln!(&mut output, "=== 最近崩溃报告 ===");
        for (name, content) in crash_reports {
            let _ = writeln!(&mut output, "--- {} ---", name);
            let _ = writeln!(&mut output, "{}", content);
        }
        let _ = writeln!(&mut output);
    }
    output
}

/// 返回完整诊断文本，供前端一键复制到剪贴板（不落盘）。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn get_diagnostics_report(
    operation_logs: Option<Vec<String>>,
) -> Result<ApiResponse<String>, String> {
    Ok(ApiResponse::ok(build_diagnostics_report(
        &operation_logs.unwrap_or_default(),
    )))
}

// ==================== 播放历史 ====================

#[tauri::command]
pub async fn add_play_history(
    db: State<'_, Database>,
    path: String,
    duration: i64,
    completed: bool,
) -> Result<ApiResponse<()>, String> {
    if duration < 0 {
        return Ok(ApiResponse::err("Duration must be non-negative"));
    }
    if let Err(e) = validate_path_in_music_folder(&db, &path).await {
        return Ok(ApiResponse::err(e));
    }

    match db.add_play_history(&path, duration, completed).await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[tauri::command]
pub async fn get_play_history(
    db: State<'_, Database>,
    limit: Option<i64>,
) -> Result<ApiResponse<Vec<PlayHistory>>, String> {
    match db.get_play_history(limit).await {
        Ok(history) => Ok(ApiResponse::ok(history)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 一次性获取全部歌曲的播放次数（path -> count），供本地列表显示。
/// 后端 `play_song` 成功时已递增 `play_counts`，这里只读一张小表，不做逐首查询。
#[tauri::command]
pub async fn get_play_counts(
    db: State<'_, Database>,
) -> Result<ApiResponse<HashMap<String, i64>>, String> {
    match db.get_play_count_map().await {
        Ok(counts) => Ok(ApiResponse::ok(counts)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

/// 一次性获取每首歌最近播放时间（path -> UNIX 毫秒），供主界面「最近播放」排序使用。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn get_play_last_played(
    db: State<'_, Database>,
) -> Result<ApiResponse<HashMap<String, i64>>, String> {
    match db.get_play_last_played_map().await {
        Ok(map) => Ok(ApiResponse::ok(map)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn clear_play_history(db: State<'_, Database>) -> Result<ApiResponse<()>, String> {
    match db.clear_play_history().await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[cfg(all(test, not(feature = "aura-beta")))]
mod tests {
    use super::*;

    #[test]
    fn diagnostics_report_contains_header_and_operation_logs() {
        let report = build_diagnostics_report(&[
            "[2026-12-26 12:00:00] [操作] [INFO] 播放 - 测试歌曲".to_string(),
        ]);
        assert!(report.contains("JlocalMusic 诊断信息"));
        assert!(report.contains(env!("CARGO_PKG_VERSION")));
        #[cfg(feature = "aura-beta")]
        assert!(report.contains(&format!(
            "Aura 开发号: {}",
            crate::branding::AURA_DEV_VERSION
        )));
        assert!(report.contains("当前会话内存日志"));
        assert!(report.contains("持久化日志"));
        assert!(report.contains("操作日志（最近 500 条）"));
        assert!(report.contains("[2026-12-26 12:00:00] [操作] [INFO] 播放 - 测试歌曲"));
    }

    #[test]
    fn diagnostics_report_command_returns_report() {
        let response = get_diagnostics_report(Some(vec!["[操作] 测试动作".to_string()])).unwrap();
        assert!(response.success);
        let report = response.data.unwrap();
        assert!(report.contains("JlocalMusic 诊断信息"));
        assert!(report.contains("[操作] 测试动作"));
    }
}
