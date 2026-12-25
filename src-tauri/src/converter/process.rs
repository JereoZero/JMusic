//! 外部工具子进程执行（超时/回收/错误文本处理）。

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;

/// 单个文件的转换超时。
pub(super) const PROCESS_TIMEOUT: Duration = Duration::from_secs(600);
/// 错误信息回传前截断，避免把整段 stderr 塞进 IPC。
pub(super) const MAX_ERROR_CHARS: usize = 500;

pub(super) fn truncate_error(error: &str) -> String {
    let trimmed = error.trim();
    if trimmed.chars().count() <= MAX_ERROR_CHARS {
        return trimmed.to_string();
    }
    let mut result: String = trimmed.chars().take(MAX_ERROR_CHARS).collect();
    result.push('…');
    result
}

/// 统一进程执行：直接传参，不经过 shell。
pub(super) async fn run_command(
    tool: &Path,
    args: Vec<std::ffi::OsString>,
) -> Result<std::process::Output, String> {
    run_command_with_timeout(tool, args, PROCESS_TIMEOUT).await
}

pub(super) async fn run_command_with_timeout(
    tool: &Path,
    args: Vec<std::ffi::OsString>,
    timeout: Duration,
) -> Result<std::process::Output, String> {
    let mut command = Command::new(tool);
    command
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // Windows：ffmpeg / ffprobe 等控制台工具默认会弹出终端窗口，转码时隐藏子进程窗口
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|e| format!("启动转换工具失败: {}", e))?;
    let mut stdout = child.stdout.take().ok_or("启动转换工具失败: 缺少 stdout")?;
    let mut stderr = child.stderr.take().ok_or("启动转换工具失败: 缺少 stderr")?;

    match tokio::time::timeout(timeout, child.wait()).await {
        Ok(Ok(status)) => {
            use tokio::io::AsyncReadExt;
            let mut out = Vec::new();
            stdout
                .read_to_end(&mut out)
                .await
                .map_err(|e| format!("读取转换工具输出失败: {}", e))?;
            let mut err = Vec::new();
            stderr
                .read_to_end(&mut err)
                .await
                .map_err(|e| format!("读取转换工具输出失败: {}", e))?;
            Ok(std::process::Output {
                status,
                stdout: out,
                stderr: err,
            })
        }
        Ok(Err(e)) => Err(format!("启动转换工具失败: {}", e)),
        Err(_) => {
            // 超时：显式 kill 子进程并 wait 回收，避免留下僵尸/泄露进程；
            // 半成品临时文件由调用方清理。
            let _ = child.kill().await;
            let _ = child.wait().await;
            Err("转换超时（超过 10 分钟）".to_string())
        }
    }
}

pub(super) fn command_error(output: &std::process::Output) -> String {
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !stderr.trim().is_empty() {
        return truncate_error(&stderr);
    }
    truncate_error(&format!("转换工具退出码: {:?}", output.status.code()))
}
