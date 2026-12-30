//! 应用内日志：tracing 事件同时进入有界内存环形队列（设置页展示）和持久化日志文件。
//!
//! # 持久化日志（故障排查）
//!
//! 进程崩溃 / 被强制退出后内存缓冲会丢失，因此每个事件还会同步追加到：
//! `~/Library/Application Support/<应用标识>/logs/jlocal.log`（macOS）
//! 或 `%APPDATA%/<应用标识>/logs/jlocal.log`（Windows）；标准版标识为
//! `com.jlocalmusic.app`，Pro 版为 `com.jlocalmusic.pro`。
//! 启动时与运行期间（超过 5 MB 时）都会把日志轮转为 `jlocal.log.1`，长时间不重启
//! 也不会让日志文件无限增长；panic hook 也会把位置与 backtrace 写入同一文件，
//! 配合 `scripts/collect-diagnostics.sh` 一次取齐现场。
//!
//! # 为什么不再写 SQLite（`app_logs` 表）
//!
//! 原方案靠前端主动调 `add_log` 命令写库，但后端 Rust 从未调用过它 —— `app_logs`
//! 表零写入方，日志面板与「复制日志」始终无数据可看（功能等于失效）。改为由
//! tracing subscriber 直接捕获后，任何 `info!/warn!/error!` 都自动进面板，
//! 无需逐处插桩，也不会再漏。
//!
//! # 为什么是内存而不是落库
//!
//! - **有界**：固定 [`MAX_LOG_ENTRIES`] 条，超出丢最旧。扫描大曲库时 info 日志量很大
//!   （每个阶段都有汇总），落库会长期膨胀 —— 旧 `app_logs` 无上限轮转正是已记录的隐患。
//! - **无阻塞**：写库要走 async 通道 + 后台任务，而 tracing 的写入点遍布扫描/播放热路径；
//!   内存 push 只是一次加锁，代价可忽略。
//! - 日志面板是调试视图，重启后清空可接受。

use chrono::{DateTime, Local, Utc};
use serde::Serialize;
use std::collections::{BTreeMap, VecDeque};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tracing::field::{Field, Visit};
use tracing::{Event, Subscriber};
use tracing_subscriber::layer::{Context, Layer};
use tracing_subscriber::registry::LookupSpan;
use ts_rs::TS;

/// 缓冲区上限。前端默认一次拉满 500 条（与缓冲一致），持久化日志可另读更早内容；
/// 500 足够覆盖一次完整扫描的日志量，又不会占内存。
pub const MAX_LOG_ENTRIES: usize = 500;
/// 单个日志文件超过该大小时在启动阶段轮转为 `.1`
pub const MAX_LOG_FILE_BYTES: u64 = 5 * 1024 * 1024;
/// 单条日志最大字符数，防止异常长消息（例如整段错误 JSON）撑爆日志文件
const MAX_LOG_MESSAGE_CHARS: usize = 4000;
/// panic backtrace 最大字符数
const MAX_PANIC_BACKTRACE_CHARS: usize = 16_000;
/// 日志文件统一放在应用数据目录的 `logs/jlocal.log`
const LOG_FILE_NAME: &str = "jlocal.log";

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct AppLog {
    // SQLite INTEGER 序列化为 JSON number（不会超 2^55），覆盖 ts-rs 默认的 bigint
    #[ts(type = "number")]
    pub id: i64,
    pub level: String,
    pub message: String,
    pub target: Option<String>,
    pub created_at: DateTime<Utc>,
    /// tracing 结构化字段（key=value），例如 count / path / duration_ms
    #[serde(default, skip_serializing_if = "Option::is_none")]
    // ts-rs 12 起 BTreeMap 默认生成 `{ [key in string]: string }`；前端类型与
    // compactOptionalFields 依赖可选值映射，这里显式固定生成结果，避免类型漂移。
    #[ts(
        optional = nullable,
        type = "{ [key in string]?: string } | null"
    )]
    pub fields: Option<BTreeMap<String, String>>,
}

struct Buffer {
    entries: VecDeque<AppLog>,
    next_id: i64,
}

/// 锁中毒（其他线程 panic 时）不 unwrap：降级为空缓冲，
/// 日志面板暂时无数据，但不影响扫描/播放等主流程。
static BUFFER: Mutex<Buffer> = Mutex::new(Buffer {
    entries: VecDeque::new(),
    next_id: 1,
});

/// 当前会话打开的日志文件；未初始化时写入为空操作
static LOG_FILE: Mutex<Option<LogFileSink>> = Mutex::new(None);
/// 日志文件绝对路径（初始化成功后固定）
static LOG_PATH: OnceLock<PathBuf> = OnceLock::new();

/// 持久化日志句柄 + 当前文件已写字节数。运行期到达 [`MAX_LOG_FILE_BYTES`] 时
/// 关闭句柄、轮转并重新打开，避免长时间运行（不重启）日志无限膨胀。
struct LogFileSink {
    file: Option<File>,
    bytes_written: u64,
}

impl LogFileSink {
    fn open_append(path: &Path) -> io::Result<Self> {
        let file = OpenOptions::new().create(true).append(true).open(path)?;
        let bytes_written = file.metadata().map(|m| m.len()).unwrap_or(0);
        Ok(Self {
            file: Some(file),
            bytes_written,
        })
    }

    fn write_line(&mut self, line: &str, path: &Path) -> io::Result<()> {
        self.write_line_with_limit(line, path, MAX_LOG_FILE_BYTES)
    }

    fn write_line_with_limit(&mut self, line: &str, path: &Path, max_bytes: u64) -> io::Result<()> {
        if self.bytes_written >= max_bytes {
            self.rotate(path, max_bytes);
        }
        let Some(file) = self.file.as_mut() else {
            return Ok(());
        };
        let written = append_line_to_file(file, line)?;
        self.bytes_written = self.bytes_written.saturating_add(written as u64);
        Ok(())
    }

    /// 先释放当前文件句柄再 rename（Windows 上持有句柄时 rename 会报 sharing violation），
    /// 随后重新打开新文件。任何一步失败都不 panic，只记录到 stderr，日志绝不能影响主流程。
    fn rotate(&mut self, path: &Path, max_bytes: u64) {
        self.file = None;
        if let Err(e) = rotate_log_file_if_larger(path, max_bytes) {
            eprintln!("Failed to rotate log file {}: {}", path.display(), e);
        }
        match LogFileSink::open_append(path) {
            Ok(reopened) => {
                // 轮转成功时新文件长度 0；轮转失败时不要沿用旧长度，否则之后每条日志都会重试 rename
                self.file = reopened.file;
                self.bytes_written = 0;
            }
            Err(e) => {
                self.file = None;
                self.bytes_written = 0;
                eprintln!("Failed to reopen log file {}: {}", path.display(), e);
            }
        }
    }

    /// 清空当前日志文件并删除轮转备份，随后以追加模式重新打开并重置计数。
    /// 轮转阈值仍由后续写入按 [`MAX_LOG_FILE_BYTES`] 控制。
    #[cfg_attr(feature = "aura-beta", allow(dead_code))]
    fn clear(&mut self, path: &Path) {
        self.file = None;
        if let Err(e) = truncate_log_files(path) {
            eprintln!("Failed to clear log file {}: {}", path.display(), e);
        }
        match LogFileSink::open_append(path) {
            Ok(reopened) => {
                self.file = reopened.file;
                self.bytes_written = 0;
            }
            Err(e) => {
                self.file = None;
                self.bytes_written = 0;
                eprintln!("Failed to reopen log file {}: {}", path.display(), e);
            }
        }
    }
}

/// 清空日志文件本体并删除唯一轮转备份 `jlocal.log.1`。
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
fn truncate_log_files(path: &Path) -> io::Result<()> {
    let backup = path.with_extension("log.1");
    if backup.exists() {
        let _ = fs::remove_file(&backup);
    }
    OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(path)
        .map(|_| ())
}

impl Buffer {
    /// 仅测试用：生产代码的全局缓冲是 `static Mutex<Buffer>`（const 初始化）。
    #[cfg(test)]
    fn new() -> Self {
        Self {
            entries: VecDeque::new(),
            next_id: 1,
        }
    }

    fn push(&mut self, level: &str, message: String, target: Option<String>) {
        self.push_with_fields(level, message, target, BTreeMap::new());
    }

    fn push_with_fields(
        &mut self,
        level: &str,
        message: String,
        target: Option<String>,
        fields: BTreeMap<String, String>,
    ) {
        if self.entries.len() >= MAX_LOG_ENTRIES {
            self.entries.pop_front();
        }
        let id = self.next_id;
        self.next_id += 1;
        self.entries.push_back(AppLog {
            id,
            level: level.to_string(),
            message,
            target,
            created_at: Utc::now(),
            fields: if fields.is_empty() {
                None
            } else {
                Some(fields)
            },
        });
    }

    /// 按级别过滤 + 取最新 `limit` 条（新→旧），与设置页列表顺序一致。
    fn get(&self, level: Option<&str>, limit: Option<i64>) -> Vec<AppLog> {
        let limit = limit
            .filter(|&l| l > 0)
            .unwrap_or(100)
            .min(MAX_LOG_ENTRIES as i64) as usize;
        self.entries
            .iter()
            .rev()
            .filter(|e| level.is_none_or(|l| e.level == l))
            .take(limit)
            .cloned()
            .collect()
    }

    #[cfg_attr(feature = "aura-beta", allow(dead_code))]
    fn clear(&mut self) -> usize {
        let n = self.entries.len();
        self.entries.clear();
        n
    }
}

/// 全局访问入口：逻辑全部委托给 [`Buffer`] 的方法，
/// 便于测试用本地实例验证（避免共享 static 导致并行测试互相干扰）。
pub fn get_logs(level: Option<&str>, limit: Option<i64>) -> Vec<AppLog> {
    let Ok(buf) = BUFFER.lock() else {
        return Vec::new();
    };
    buf.get(level, limit)
}

/// 清空当前会话内存日志，并同步截断持久化日志文件（含轮转备份），保持轮转策略。
/// 返回清空的内存日志条数。
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub fn clear() -> usize {
    let count = {
        let Ok(mut buf) = BUFFER.lock() else { return 0 };
        buf.clear()
    };
    clear_persistent_log_file();
    count
}

#[cfg_attr(feature = "aura-beta", allow(dead_code))]
fn clear_persistent_log_file() {
    let Some(path) = LOG_PATH.get() else {
        return;
    };
    let Ok(mut guard) = LOG_FILE.lock() else {
        return;
    };
    if let Some(sink) = guard.as_mut() {
        sink.clear(path);
    } else if let Err(e) = truncate_log_files(path) {
        eprintln!("Failed to clear log file {}: {}", path.display(), e);
    }
}

// ==================== 持久化日志文件 ====================

/// 跨平台默认日志文件路径：应用数据目录下的 `logs/jlocal.log`。
/// 开发时可被 `JLOCAL_DATA_DIR` 覆盖（与数据库/封面缓存一致）。
pub fn default_log_file_path() -> PathBuf {
    let base = if let Ok(dir) = std::env::var("JLOCAL_DATA_DIR") {
        PathBuf::from(dir)
    } else {
        dirs::data_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join(crate::branding::APP_IDENTIFIER)
    };
    base.join("logs").join(LOG_FILE_NAME)
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let mut out: String = text.chars().take(max_chars).collect();
    out.push_str("…[truncated]");
    out
}

/// 统一的一行日志格式（本地时间，方便和系统日志对照）
pub fn format_log_line(
    created_at: &DateTime<Utc>,
    level: &str,
    target: Option<&str>,
    message: &str,
    fields: Option<&BTreeMap<String, String>>,
) -> String {
    let local = created_at.with_timezone(&Local);
    let mut line = format!(
        "[{}] [{}] [{}] {}",
        local.format("%Y-%m-%d %H:%M:%S%.3f"),
        level,
        target.unwrap_or("-"),
        truncate_chars(message, MAX_LOG_MESSAGE_CHARS)
    );
    if let Some(fields) = fields.filter(|f| !f.is_empty()) {
        let pairs = fields
            .iter()
            .map(|(k, v)| format!("{}={}", k, truncate_chars(v, 500)))
            .collect::<Vec<_>>()
            .join(", ");
        line.push_str(&format!(" [字段: {}]", pairs));
    }
    line
}

/// 文件超过阈值时轮转：`jlocal.log` → `jlocal.log.1`（只保留一份轮转备份）。
/// 阈值参数化便于单测，不需要真的写 5 MB。
fn rotate_log_file_if_larger(path: &Path, max_bytes: u64) -> io::Result<bool> {
    let metadata = match fs::metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e),
    };
    if metadata.len() < max_bytes {
        return Ok(false);
    }
    let backup = path.with_extension("log.1");
    if backup.exists() {
        let _ = fs::remove_file(&backup);
    }
    fs::rename(path, &backup)?;
    Ok(true)
}

fn append_line_to_file(file: &mut File, line: &str) -> io::Result<usize> {
    let bytes = line.as_bytes();
    file.write_all(bytes)?;
    file.write_all(b"\n")?;
    // 每行都 flush：崩溃/强杀时最多丢当前一行，代价相对日志频率可忽略
    file.flush()?;
    Ok(bytes.len() + 1)
}

/// 向持久化文件追加一行；未初始化或写入失败时静默忽略（日志不能影响主流程）。
fn write_file_line(line: &str) {
    let Some(path) = LOG_PATH.get() else {
        return;
    };
    let Ok(mut guard) = LOG_FILE.lock() else {
        return;
    };
    if let Some(sink) = guard.as_mut() {
        let _ = sink.write_line(line, path);
    }
}

/// panic hook 专用：优先用 try_lock，锁被占用时直接另开句柄追加，避免 panic 现场丢失。
pub fn append_panic_line(line: &str) {
    let Some(path) = LOG_PATH.get() else {
        return;
    };
    if let Ok(mut guard) = LOG_FILE.try_lock() {
        if let Some(sink) = guard.as_mut() {
            if sink.write_line(line, path).is_ok() {
                return;
            }
        }
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = append_line_to_file(&mut file, line);
    }
}

/// 在 `main()` 最早期调用：创建 logs 目录、按需轮转旧日志、打开文件并写入会话分隔头。
/// 返回日志文件路径；失败时返回 `None`（应用仍可运行，只是没有持久化日志）。
pub fn init_file_logging() -> Option<PathBuf> {
    if let Some(path) = LOG_PATH.get() {
        return Some(path.clone());
    }
    init_file_logging_with_path(default_log_file_path())
}

fn init_file_logging_with_path(path: PathBuf) -> Option<PathBuf> {
    if let Some(parent) = path.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            eprintln!("Failed to create log directory {}: {}", parent.display(), e);
            return None;
        }
    }
    if let Err(e) = rotate_log_file_if_larger(&path, MAX_LOG_FILE_BYTES) {
        eprintln!("Failed to rotate log file {}: {}", path.display(), e);
    }
    let sink = match LogFileSink::open_append(&path) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("Failed to open log file {}: {}", path.display(), e);
            return None;
        }
    };

    // 先取快照再挂文件句柄，避免与 LogLayer（BUFFER → LOG_FILE）形成反向锁顺序
    let existing = get_logs(None, Some(MAX_LOG_ENTRIES as i64));
    if let Ok(mut guard) = LOG_FILE.lock() {
        *guard = Some(sink);
    }
    let _ = LOG_PATH.set(path.clone());

    let header = format!(
        "=== {} v{} session start | {} {} | pid {} | {} ===",
        crate::branding::APP_DISPLAY_NAME,
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        std::process::id(),
        Local::now().format("%Y-%m-%d %H:%M:%S")
    );
    write_file_line(&header);
    for log in existing.iter().rev() {
        write_file_line(&format_log_line(
            &log.created_at,
            &log.level,
            log.target.as_deref(),
            &log.message,
            log.fields.as_ref(),
        ));
    }
    Some(path)
}

#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub fn get_log_file_path() -> Option<PathBuf> {
    LOG_PATH.get().cloned()
}

/// 读取持久化日志末尾 `max_lines` 行（包含上一轮轮转备份），用于诊断导出。
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub fn read_persistent_log_tail(max_lines: usize) -> String {
    let Some(path) = LOG_PATH.get() else {
        return String::new();
    };
    let backup = path.with_extension("log.1");
    let mut lines: Vec<String> = Vec::new();
    for file_path in [Some(backup.as_path()), Some(path.as_path())] {
        let Some(file_path) = file_path else { continue };
        if let Ok(content) = fs::read_to_string(file_path) {
            lines.extend(content.lines().map(ToString::to_string));
        }
    }
    let start = lines.len().saturating_sub(max_lines);
    lines[start..].join("\n")
}

/// 安装 panic hook：panic 位置、消息和 backtrace 写入持久化日志，同时保留默认输出。
pub fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| (*s).to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "(non-string panic payload)".to_string());
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let backtrace = truncate_chars(
            &std::backtrace::Backtrace::force_capture().to_string(),
            MAX_PANIC_BACKTRACE_CHARS,
        );
        let entry = format!(
            "[{}] [PANIC] at {}: {}\n--- backtrace ---\n{}\n--- end backtrace ---",
            Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
            location,
            payload,
            backtrace
        );
        if let Ok(mut buf) = BUFFER.try_lock() {
            buf.push(
                "PANIC",
                format!("{}: {}", location, payload),
                Some("panic".to_string()),
            );
        }
        append_panic_line(&entry);
        previous(info);
    }));
}

/// tracing Layer：把事件的 message 与结构化字段送进缓冲区并写入文件。
pub struct LogLayer;

/// 从事件里取出 `message` 与其余 `key=value` 结构化字段。
///
/// `info!("共 {} 首", n)` 这类宏调用把格式化结果记进名为 `message` 的字段，
/// 且经 `record_debug` 递送 —— `format_args!` 的 Debug 即其 Display 输出，
/// 所以 `format!("{:?}", v)` 不会多出引号。
#[derive(Default)]
struct EventVisitor {
    message: String,
    fields: BTreeMap<String, String>,
}

impl EventVisitor {
    fn record_field(&mut self, field: &Field, value: String) {
        let name = field.name();
        if name == "message" {
            self.message = value;
        } else if !name.is_empty() {
            self.fields
                .insert(name.to_string(), truncate_chars(&value, 500));
        }
    }
}

impl Visit for EventVisitor {
    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        self.record_field(field, format!("{:?}", value));
    }

    // 显式覆盖 record_str：默认实现会转调 record_debug，
    // 给 &str 字段加上引号（"xxx"），对 message 字段是干扰。
    fn record_str(&mut self, field: &Field, value: &str) {
        self.record_field(field, value.to_string());
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        self.record_field(field, value.to_string());
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        self.record_field(field, value.to_string());
    }

    fn record_f64(&mut self, field: &Field, value: f64) {
        self.record_field(field, value.to_string());
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        self.record_field(field, value.to_string());
    }
}

impl<S> Layer<S> for LogLayer
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    fn on_event(&self, event: &Event<'_>, _ctx: Context<'_, S>) {
        let meta = event.metadata();
        let mut visitor = EventVisitor::default();
        event.record(&mut visitor);
        if visitor.message.is_empty() {
            return;
        }
        let level = meta.level().as_str();
        let target = meta.target().to_string();
        let message = visitor.message;
        let fields = visitor.fields;
        let created_at = Utc::now();
        if let Ok(mut buf) = BUFFER.lock() {
            buf.push_with_fields(level, message.clone(), Some(target.clone()), fields.clone());
        }
        write_file_line(&format_log_line(
            &created_at,
            level,
            Some(&target),
            &message,
            Some(&fields),
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // 逻辑全部作用在本地 Buffer 实例上：此前用共享的全局 static，
    // 并行测试互相清空/追加导致断言随机失败（与 useSongCover 缓存测试同款问题）。

    #[test]
    fn get_logs_returns_newest_first_and_respects_limit() {
        let mut buf = Buffer::new();
        buf.push("INFO", "first".into(), None);
        buf.push("WARN", "second".into(), None);
        buf.push("ERROR", "third".into(), None);

        let logs = buf.get(None, Some(2));
        assert_eq!(logs.len(), 2);
        assert_eq!(logs[0].message, "third", "应为新→旧");
        assert_eq!(logs[1].message, "second");
    }

    #[test]
    fn get_logs_filters_by_level() {
        let mut buf = Buffer::new();
        buf.push("INFO", "a".into(), None);
        buf.push("ERROR", "b".into(), None);
        buf.push("INFO", "c".into(), None);

        let errors = buf.get(Some("ERROR"), None);
        assert_eq!(errors.len(), 1);
        assert_eq!(errors[0].message, "b");

        let infos = buf.get(Some("INFO"), None);
        assert_eq!(infos.len(), 2);
    }

    #[test]
    fn get_logs_clamps_non_positive_limit() {
        let mut buf = Buffer::new();
        buf.push("INFO", "x".into(), None);
        // limit=0 / 负数按未指定处理，走默认 100，不返回空
        assert_eq!(buf.get(None, Some(0)).len(), 1);
        assert_eq!(buf.get(None, Some(-5)).len(), 1);
        // 超过上限的 limit 也应被夹到 MAX_LOG_ENTRIES
        assert_eq!(buf.get(None, Some(i64::MAX)).len(), 1);
    }

    #[test]
    fn buffer_drops_oldest_when_full() {
        let mut buf = Buffer::new();
        // 推满 + 1 条，最早的应被挤掉
        for i in 0..=MAX_LOG_ENTRIES {
            buf.push("INFO", format!("msg-{i}"), None);
        }
        let logs = buf.get(None, Some(MAX_LOG_ENTRIES as i64));
        assert_eq!(logs.len(), MAX_LOG_ENTRIES, "条数应被封顶");
        assert_eq!(logs[0].message, "msg-500", "最新一条");
        assert_eq!(
            logs.last().unwrap().message,
            "msg-1",
            "最旧的 msg-0 应已被丢弃，msg-1 是现存最旧"
        );
    }

    #[test]
    fn clear_empties_buffer_and_reports_count() {
        let mut buf = Buffer::new();
        buf.push("INFO", "a".into(), None);
        buf.push("INFO", "b".into(), None);
        assert_eq!(buf.clear(), 2);
        assert!(buf.get(None, None).is_empty());
    }

    #[test]
    fn ids_are_monotonic_even_after_dropping() {
        let mut buf = Buffer::new();
        for i in 0..=MAX_LOG_ENTRIES {
            buf.push("INFO", format!("m{i}"), None);
        }
        let logs = buf.get(None, Some(MAX_LOG_ENTRIES as i64));
        // 返回顺序是新→旧，所以 id 应严格递减；且首条 id 必须是最后分配的
        assert_eq!(logs[0].id, (MAX_LOG_ENTRIES + 1) as i64, "首条为最新 id");
        for pair in logs.windows(2) {
            assert!(
                pair[1].id < pair[0].id,
                "丢最旧后 id 仍应严格递减（前端按 key 使用，不能重复）"
            );
        }
        assert_eq!(logs.last().unwrap().id, 2, "msg-0(id=1) 已被丢弃");
    }

    #[test]
    fn log_line_truncates_huge_messages_and_keeps_format() {
        let huge = "错".repeat(MAX_LOG_MESSAGE_CHARS + 100);
        let line = format_log_line(&Utc::now(), "ERROR", Some("jlocal::test"), &huge, None);
        assert!(line.contains("[ERROR] [jlocal::test]"));
        assert!(line.contains("…[truncated]"));
        assert!(line.chars().count() < MAX_LOG_MESSAGE_CHARS + 120);
    }

    #[test]
    fn oversized_log_file_is_rotated_to_backup() {
        let dir = tempfile::TempDir::new().unwrap();
        let path = dir.path().join("jlocal.log");
        fs::write(&path, b"0123456789").unwrap();

        // 未超过阈值不轮转
        assert!(!rotate_log_file_if_larger(&path, 100).unwrap());
        assert!(path.exists());

        // 超过阈值：当前文件移到 .1，旧备份被替换
        let backup = path.with_extension("log.1");
        fs::write(&backup, b"older").unwrap();
        assert!(rotate_log_file_if_larger(&path, 5).unwrap());
        assert!(!path.exists());
        assert_eq!(fs::read(&backup).unwrap(), b"0123456789");

        // 不存在的文件视为无需轮转
        assert!(!rotate_log_file_if_larger(&path, 5).unwrap());
    }

    #[test]
    fn clearing_log_sink_truncates_current_and_removes_backup() {
        let dir = tempfile::TempDir::new().unwrap();
        let path = dir.path().join("jlocal.log");
        let backup = path.with_extension("log.1");
        let mut sink = LogFileSink::open_append(&path).unwrap();
        sink.write_line_with_limit("old-line", &path, 1024).unwrap();
        fs::write(&backup, b"older backup").unwrap();

        sink.clear(&path);
        assert_eq!(fs::metadata(&path).unwrap().len(), 0);
        assert!(!backup.exists());

        // 清空后仍可继续追加，轮转计数已重置
        sink.write_line_with_limit("new-line", &path, 1024).unwrap();
        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("new-line"));
        assert!(!content.contains("old-line"));
    }

    #[test]
    fn running_log_file_rotates_without_restart() {
        let dir = tempfile::TempDir::new().unwrap();
        let path = dir.path().join("jlocal.log");
        let mut sink = LogFileSink::open_append(&path).unwrap();
        // 用很小的阈值模拟长期运行：写满后无需重开进程即可自动轮转
        for i in 0..6 {
            sink.write_line_with_limit(&format!("line-{i}-padding"), &path, 32)
                .unwrap();
        }

        let backup = path.with_extension("log.1");
        let current = fs::read_to_string(&path).unwrap();
        let rotated = fs::read_to_string(&backup).unwrap();
        assert!(rotated.contains("line-0-padding"), "最早的行应进入轮转备份");
        assert!(
            current.contains("line-5-padding"),
            "当前文件应继续写入最新行"
        );
        assert!(
            fs::metadata(&path).unwrap().len() <= 64,
            "运行期轮转后当前日志文件应保持有界"
        );
    }

    #[test]
    fn file_logging_init_creates_log_and_tail_includes_written_lines() {
        let dir = tempfile::TempDir::new().unwrap();
        let path = dir.path().join("nested").join("logs").join("jlocal.log");
        let initialized = init_file_logging_with_path(path.clone());
        assert_eq!(initialized.as_deref(), Some(path.as_path()));
        assert_eq!(get_log_file_path().as_deref(), Some(path.as_path()));

        write_file_line("[test] persistent line-1");
        append_panic_line("[test] panic line");

        // 通过真实 LogLayer 分发一条 tracing 事件，验证「内存缓冲 + 文件」双写链路
        use tracing_subscriber::prelude::*;
        let subscriber = tracing_subscriber::registry().with(LogLayer);
        tracing::subscriber::with_default(subscriber, || {
            tracing::info!(target: "jlocal::test", "hello via layer");
            tracing::info!(
                target: "jlocal::test",
                count = 3,
                song = "/music/a.mp3",
                "structured event"
            );
        });

        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("session start"));
        assert!(content.contains("persistent line-1"));
        assert!(content.contains("panic line"));
        assert!(content.contains("[INFO] [jlocal::test] hello via layer"));
        assert!(content.contains("structured event"));
        assert!(content.contains("count=3"), "应保留 tracing 数值字段");
        assert!(
            content.contains("song=/music/a.mp3"),
            "应保留 tracing 字符串字段"
        );

        let tail = read_persistent_log_tail(4);
        let lines: Vec<&str> = tail.lines().collect();
        assert_eq!(lines.len(), 4);
        assert!(lines[0].contains("persistent line-1"));
        assert!(lines[1].contains("panic line"));
        assert!(lines[2].contains("hello via layer"));
        assert!(lines[3].contains("structured event"));
        assert!(lines[3].contains("count=3"));
        assert!(lines[3].contains("song=/music/a.mp3"));
    }
}
