//! JlocalMusic · 本机 Agent 控制白名单服务
//!
//! 设计边界（代码级权限）：
//! - 仅监听 `127.0.0.1` 随机端口，使用运行时随机令牌认证；
//! - 请求先经过 [`parse_command`] 的**固定白名单**解析成强类型 [`AgentCommand`]，
//!   未列出的命令、字段、越界参数在进入前端之前就被拒绝；
//! - 通过 Tauri 事件把已通过校验的命令交给前端执行，前端再按同一白名单分发，
//!   不存在通用 `invoke` / 任意方法名 / 脚本执行入口；
//! - 不向调用方返回文件路径、令牌或数据库内容。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tokio::sync::{oneshot, Mutex};
use tracing::{debug, info, warn};

pub const AGENT_CONTROL_EVENT: &str = "agent-control-request";
pub const AGENT_CONTROL_RUNTIME_FILE: &str = "agent-control.json";
pub const AGENT_CONTROL_SETTING_KEY: &str = "agent_control_enabled";
pub const AGENT_CONTROL_PROTOCOL_VERSION: u8 = 1;

const MAX_LINE_BYTES: usize = 16 * 1024;
const FRONTEND_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_PENDING_REQUESTS: usize = 16;
const MAX_SEARCH_QUERY_CHARS: usize = 100;
const MAX_SEARCH_LIMIT: usize = 20;
const MAX_PLAYLIST_TRACKS_LIMIT: usize = 200;
const MAX_ID_CHARS: usize = 128;
const MAX_ENTITY_NAME_CHARS: usize = 100;
const MAX_ENTITY_LIST_LIMIT: usize = 100;
const MAX_ENTITY_SHOW_LIMIT: usize = 200;
const MAX_SEEK_SECONDS: f64 = 86_400.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AgentErrorPayload {
    pub code: String,
    pub message: String,
}

/// 前端回传给 Rust、再原样返回给 CLI 的统一响应信封。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentFrontendResponse {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<AgentErrorPayload>,
}

impl AgentFrontendResponse {
    #[cfg(test)]
    pub fn ok(data: Value) -> Self {
        Self {
            ok: true,
            data: Some(data),
            error: None,
        }
    }

    pub fn error(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            ok: false,
            data: None,
            error: Some(AgentErrorPayload {
                code: code.into(),
                message: message.into(),
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AgentControlStatus {
    pub enabled: bool,
    pub protocol_version: u8,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AgentPlayMode {
    List,
    Loop,
    Shuffle,
    Hot,
}

/// Agent 可进入的界面白名单：基础浏览视图 + 专辑视图的两种浏览方式。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AgentView {
    Liked,
    History,
    Local,
    Albums,
    Artists,
    Playlists,
    Hidden,
    Settings,
}

/// 唯一允许的控制命令集合。新增能力必须显式修改此枚举与前端白名单。
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "command", rename_all = "snake_case")]
pub enum AgentCommand {
    Status,
    Search {
        query: String,
        limit: usize,
    },
    PlaylistsList,
    PlaylistsShow {
        playlist_id: String,
        limit: usize,
    },
    PlaySong {
        song_id: String,
    },
    PlayPlaylist {
        playlist_id: String,
    },
    PlaylistsOpen {
        playlist: String,
    },
    ViewOpen {
        view: AgentView,
    },
    SidebarSet {
        collapsed: bool,
    },
    SidebarToggle,
    QueueSet {
        open: bool,
    },
    QueueToggle,
    LocateCurrent,
    ArtistsList {
        query: String,
        limit: usize,
    },
    ArtistsShow {
        artist: String,
        limit: usize,
    },
    AlbumsList {
        query: String,
        limit: usize,
    },
    AlbumsShow {
        album: String,
        artist: String,
        limit: usize,
    },
    ArtistOpen {
        artist: String,
    },
    AlbumOpen {
        album: String,
        artist: String,
    },
    PlayArtist {
        artist: String,
    },
    PlayAlbum {
        album: String,
        artist: String,
    },
    Pause,
    Resume,
    Toggle,
    Next,
    Prev,
    VolumeSet {
        percent: u8,
    },
    VolumeAdjust {
        delta: i16,
    },
    MuteSet {
        muted: bool,
    },
    MuteToggle,
    SeekAbs {
        seconds: f64,
    },
    SeekRel {
        delta_seconds: f64,
    },
    ModeSet {
        mode: AgentPlayMode,
    },
    ModeNext,
    LyricsOpen,
    LyricsClose,
    LyricsStyle {
        style: u8,
    },
    MiniEnter,
    MiniExit,
    MiniLyricsOpen,
    MiniLyricsClose,
    MiniQueueOpen,
    MiniQueueClose,
    MiniQueueToggle,
    CurrentLike,
    CurrentUnlike,
    CurrentHide,
    CurrentUnhide,
    CurrentAddToPlaylist {
        playlist: String,
    },
}

#[derive(Debug, Clone, Serialize)]
struct AgentControlRequest {
    request_id: String,
    command: AgentCommand,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct WireRequest {
    #[serde(default = "default_protocol")]
    protocol: u8,
    token: String,
    command: String,
    #[serde(default = "default_args")]
    args: Value,
}

fn default_protocol() -> u8 {
    AGENT_CONTROL_PROTOCOL_VERSION
}

fn default_args() -> Value {
    json!({})
}

fn default_search_limit() -> usize {
    10
}

fn default_playlist_tracks_limit() -> usize {
    100
}

fn default_entity_list_limit() -> usize {
    30
}

fn default_entity_show_limit() -> usize {
    100
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SearchArgs {
    query: String,
    #[serde(default = "default_search_limit")]
    limit: usize,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct PlaylistShowArgs {
    playlist_id: String,
    #[serde(default = "default_playlist_tracks_limit")]
    limit: usize,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SongIdArgs {
    song_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct PlaylistIdArgs {
    playlist_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct PlaylistOpenArgs {
    playlist: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ViewOpenArgs {
    view: AgentView,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SidebarSetArgs {
    collapsed: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct QueueSetArgs {
    open: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct EntityListArgs {
    #[serde(default)]
    query: String,
    #[serde(default = "default_entity_list_limit")]
    limit: usize,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ArtistShowArgs {
    artist: String,
    #[serde(default = "default_entity_show_limit")]
    limit: usize,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct AlbumShowArgs {
    album: String,
    #[serde(default)]
    artist: String,
    #[serde(default = "default_entity_show_limit")]
    limit: usize,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ArtistNameArgs {
    artist: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct AlbumNameArgs {
    album: String,
    #[serde(default)]
    artist: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct VolumeSetArgs {
    percent: u8,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct VolumeAdjustArgs {
    delta: i16,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct MuteSetArgs {
    muted: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SeekAbsArgs {
    seconds: f64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SeekRelArgs {
    delta_seconds: f64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ModeSetArgs {
    mode: AgentPlayMode,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct LyricsStyleArgs {
    style: u8,
}

struct Inner {
    app: AppHandle,
    enabled: AtomicBool,
    frontend_ready: AtomicBool,
    token: String,
    port: u16,
    /// 仅真正启动控制服务时存在；缺失 jlocal-cli 时为 None（不监听端口、不写运行文件）。
    runtime_file: Option<PathBuf>,
    cli_info: crate::agent_cli::AgentCliInfo,
    pending: Mutex<HashMap<String, oneshot::Sender<AgentFrontendResponse>>>,
}

#[derive(Clone)]
pub struct AgentControlState {
    inner: Arc<Inner>,
}

impl AgentControlState {
    /// 控制服务是否已启动（随应用分发的 jlocal-cli 存在且监听已建立）。
    pub fn is_active(&self) -> bool {
        self.inner.runtime_file.is_some()
    }

    pub fn status(&self) -> AgentControlStatus {
        AgentControlStatus {
            enabled: self.is_active() && self.inner.enabled.load(Ordering::SeqCst),
            protocol_version: AGENT_CONTROL_PROTOCOL_VERSION,
        }
    }

    pub fn set_enabled(&self, enabled: bool) {
        if self.is_active() {
            self.inner.enabled.store(enabled, Ordering::SeqCst);
        }
    }

    /// 随应用分发的 jlocal-cli 完整路径与 PATH 注册状态。
    pub fn cli_info(&self) -> crate::agent_cli::AgentCliInfo {
        self.inner.cli_info.clone()
    }

    /// 前端事件监听与界面动作注册完成后再标记就绪，CLI 冷启动时会等待这个标记。
    pub fn mark_frontend_ready(&self) -> Result<(), String> {
        if !self.is_active() {
            return Ok(());
        }
        self.inner.frontend_ready.store(true, Ordering::SeqCst);
        write_runtime_file(&self.inner)
    }

    pub async fn resolve(
        &self,
        request_id: &str,
        response: AgentFrontendResponse,
    ) -> Result<(), String> {
        let sender = self.inner.pending.lock().await.remove(request_id);
        match sender {
            Some(tx) => tx
                .send(response)
                .map_err(|_| "控制请求已过期，响应未被接收".to_string()),
            None => Err("控制请求不存在或已超时".to_string()),
        }
    }
}

fn runtime_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(explicit) = std::env::var("JLOCAL_AGENT_RUNTIME_FILE") {
        if !explicit.trim().is_empty() {
            return Ok(PathBuf::from(explicit));
        }
    }
    let dir = crate::paths::get_app_data_dir(app)?;
    Ok(dir.join(AGENT_CONTROL_RUNTIME_FILE))
}

fn write_runtime_file(inner: &Inner) -> Result<(), String> {
    let Some(runtime_file) = inner.runtime_file.as_ref() else {
        return Ok(());
    };
    if let Some(parent) = runtime_file.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建 Agent 控制运行目录失败: {e}"))?;
    }
    let payload = json!({
        "protocol": AGENT_CONTROL_PROTOCOL_VERSION,
        "port": inner.port,
        "token": inner.token,
        "pid": std::process::id(),
        "ready": inner.frontend_ready.load(Ordering::SeqCst),
    });
    let bytes =
        serde_json::to_vec(&payload).map_err(|e| format!("序列化 Agent 控制运行文件失败: {e}"))?;
    std::fs::write(runtime_file, bytes).map_err(|e| format!("写入 Agent 控制运行文件失败: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(runtime_file, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn cli_is_available(info: &crate::agent_cli::AgentCliInfo) -> bool {
    !info.path.is_empty() && std::path::Path::new(&info.path).is_file()
}

/// 启动本机 Agent 控制服务。监听失败不阻断应用启动，由调用方决定是否记录告警。
///
/// 桌面交付已不包含 bundle 内 `jlocal-cli`；此时不监听本地端口、不写运行文件，
/// 仅保留可查询的 CLI 路径状态并返回未激活的 state，避免启动无意义 WARN 和空转服务。
pub fn init(app: &AppHandle, db: &crate::database::Database) -> Result<AgentControlState, String> {
    // 启动时定位随应用分发的 CLI 并注册到用户级 PATH，并提供完整路径给 Agent Skill。
    let cli_info = crate::agent_cli::ensure_agent_cli_on_path();
    if !cli_is_available(&cli_info) {
        info!(
            "Bundled jlocal-cli not found at {}; Agent control service disabled",
            if cli_info.path.is_empty() {
                "<unknown>"
            } else {
                &cli_info.path
            }
        );
        return Ok(AgentControlState {
            inner: Arc::new(Inner {
                app: app.clone(),
                enabled: AtomicBool::new(false),
                frontend_ready: AtomicBool::new(false),
                token: String::new(),
                port: 0,
                runtime_file: None,
                cli_info,
                pending: Mutex::new(HashMap::new()),
            }),
        });
    }
    info!(
        "Agent CLI path: {} (in_path={}, entry={:?})",
        cli_info.path, cli_info.in_path, cli_info.path_entry
    );

    let enabled = match tauri::async_runtime::block_on(db.get_setting(AGENT_CONTROL_SETTING_KEY)) {
        Ok(Some(value)) => value != "false" && value != "0",
        _ => true,
    };

    let listener =
        tauri::async_runtime::block_on(async { TcpListener::bind(("127.0.0.1", 0)).await })
            .map_err(|e| format!("绑定 Agent 控制端口失败: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("读取 Agent 控制端口失败: {e}"))?
        .port();

    let token = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let runtime_file = runtime_file_path(app)?;

    let inner = Arc::new(Inner {
        app: app.clone(),
        enabled: AtomicBool::new(enabled),
        frontend_ready: AtomicBool::new(false),
        token,
        port,
        runtime_file: Some(runtime_file),
        cli_info,
        pending: Mutex::new(HashMap::new()),
    });

    write_runtime_file(&inner)?;
    info!(
        "Agent control listening on 127.0.0.1:{} (enabled={})",
        port, enabled
    );

    let serve_inner = inner.clone();
    tauri::async_runtime::spawn(async move {
        serve(listener, serve_inner).await;
    });

    Ok(AgentControlState { inner })
}

/// 应用退出时清理运行文件；被强制结束留下的陈旧文件由 CLI 通过连接失败识别。
pub fn cleanup(app: &AppHandle) {
    if let Some(state) = app.try_state::<AgentControlState>() {
        if let Some(runtime_file) = state.inner.runtime_file.as_ref() {
            let _ = std::fs::remove_file(runtime_file);
        }
    }
}

async fn serve(listener: TcpListener, inner: Arc<Inner>) {
    loop {
        match listener.accept().await {
            Ok((stream, _peer)) => {
                let inner = inner.clone();
                tokio::spawn(async move {
                    handle_connection(stream, inner).await;
                });
            }
            Err(e) => {
                warn!("Agent control accept failed: {e}");
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        }
    }
}

async fn handle_connection(stream: tokio::net::TcpStream, inner: Arc<Inner>) {
    let (read_half, mut write_half) = stream.into_split();
    let limited = read_half.take(MAX_LINE_BYTES as u64 + 1);
    let mut reader = BufReader::new(limited);
    let mut line = String::new();

    let response =
        match tokio::time::timeout(Duration::from_secs(3), reader.read_line(&mut line)).await {
            Err(_) => AgentFrontendResponse::error("TIMEOUT", "读取控制请求超时"),
            Ok(Err(_)) => AgentFrontendResponse::error("INVALID_ARGUMENT", "无法读取控制请求"),
            Ok(Ok(0)) => return,
            Ok(Ok(_)) if line.len() > MAX_LINE_BYTES => {
                AgentFrontendResponse::error("INVALID_ARGUMENT", "控制请求过长")
            }
            Ok(Ok(_)) => process_request_line(&line, &inner).await,
        };

    let payload = serde_json::to_string(&response).unwrap_or_else(|_| {
        "{\"ok\":false,\"error\":{\"code\":\"INTERNAL\",\"message\":\"响应序列化失败\"}}"
            .to_string()
    });
    let _ = tokio::time::timeout(Duration::from_secs(3), async {
        let _ = write_half.write_all(payload.as_bytes()).await;
        let _ = write_half.write_all(b"\n").await;
        let _ = write_half.flush().await;
    })
    .await;
}

async fn process_request_line(line: &str, inner: &Arc<Inner>) -> AgentFrontendResponse {
    let wire: WireRequest = match serde_json::from_str(line.trim()) {
        Ok(value) => value,
        Err(_) => return AgentFrontendResponse::error("INVALID_ARGUMENT", "请求不是有效的 JSON"),
    };

    if wire.protocol != AGENT_CONTROL_PROTOCOL_VERSION {
        return AgentFrontendResponse::error("UNSUPPORTED", "不支持的控制协议版本");
    }
    if !tokens_match(&wire.token, &inner.token) {
        return AgentFrontendResponse::error("AUTH_FAILED", "Agent 控制令牌无效");
    }
    if !inner.enabled.load(Ordering::SeqCst) {
        return AgentFrontendResponse::error(
            "CONTROL_DISABLED",
            "Agent 控制已在 JlocalMusic 设置中关闭",
        );
    }

    let command = match parse_command(&wire.command, &wire.args) {
        Ok(command) => command,
        Err(response) => return response,
    };

    let request_id = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = oneshot::channel();
    {
        let mut pending = inner.pending.lock().await;
        if pending.len() >= MAX_PENDING_REQUESTS {
            return AgentFrontendResponse::error("BUSY", "同时进行的控制请求过多，请稍后再试");
        }
        pending.insert(request_id.clone(), tx);
    }

    debug!("Agent control command accepted: {}", wire.command);
    if let Err(e) = inner.app.emit(
        AGENT_CONTROL_EVENT,
        AgentControlRequest {
            request_id: request_id.clone(),
            command,
        },
    ) {
        inner.pending.lock().await.remove(&request_id);
        return AgentFrontendResponse::error("FRONTEND_UNAVAILABLE", format!("无法通知界面: {e}"));
    }

    match tokio::time::timeout(FRONTEND_TIMEOUT, rx).await {
        Ok(Ok(response)) => response,
        Ok(Err(_)) => AgentFrontendResponse::error("FRONTEND_UNAVAILABLE", "界面未返回控制结果"),
        Err(_) => {
            inner.pending.lock().await.remove(&request_id);
            AgentFrontendResponse::error("TIMEOUT", "等待界面响应超时")
        }
    }
}

fn tokens_match(a: &str, b: &str) -> bool {
    let a = a.as_bytes();
    let b = b.as_bytes();
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn invalid_arg(message: impl Into<String>) -> AgentFrontendResponse {
    AgentFrontendResponse::error("INVALID_ARGUMENT", message)
}

fn ensure_empty_args(args: &Value) -> Result<(), AgentFrontendResponse> {
    match args {
        Value::Null => Ok(()),
        Value::Object(map) if map.is_empty() => Ok(()),
        _ => Err(invalid_arg("该命令不接受参数")),
    }
}

fn parse_args<T: for<'de> Deserialize<'de>>(args: &Value) -> Result<T, AgentFrontendResponse> {
    serde_json::from_value(args.clone()).map_err(|_| invalid_arg("命令参数无效"))
}

fn validate_id(field: &str, value: &str) -> Result<String, AgentFrontendResponse> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(invalid_arg(format!("{field} 不能为空")));
    }
    if trimmed.chars().count() > MAX_ID_CHARS {
        return Err(invalid_arg(format!("{field} 过长")));
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(invalid_arg(format!("{field} 包含非法字符")));
    }
    Ok(trimmed.to_string())
}

fn validate_entity_name(field: &str, value: &str) -> Result<String, AgentFrontendResponse> {
    let trimmed = validate_id(field, value)?;
    if trimmed.chars().count() > MAX_ENTITY_NAME_CHARS {
        return Err(invalid_arg(format!("{field} 过长")));
    }
    Ok(trimmed)
}

fn validate_optional_entity_name(
    field: &str,
    value: &str,
) -> Result<String, AgentFrontendResponse> {
    if value.trim().is_empty() {
        return Ok(String::new());
    }
    validate_entity_name(field, value)
}

fn validate_optional_query(field: &str, value: &str) -> Result<String, AgentFrontendResponse> {
    let trimmed = value.trim();
    if trimmed.chars().count() > MAX_ENTITY_NAME_CHARS {
        return Err(invalid_arg(format!("{field} 过长")));
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(invalid_arg(format!("{field} 包含非法字符")));
    }
    Ok(trimmed.to_string())
}

/// 固定白名单解析：任何不在枚举内的命令/字段一律拒绝。
pub fn parse_command(command: &str, args: &Value) -> Result<AgentCommand, AgentFrontendResponse> {
    let name = command.trim();
    match name {
        "status" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::Status)
        }
        "search" => {
            let parsed: SearchArgs = parse_args(args)?;
            let query = parsed.query.trim().to_string();
            if query.is_empty() {
                return Err(invalid_arg("搜索关键词不能为空"));
            }
            if query.chars().count() > MAX_SEARCH_QUERY_CHARS {
                return Err(invalid_arg("搜索关键词过长"));
            }
            if !(1..=MAX_SEARCH_LIMIT).contains(&parsed.limit) {
                return Err(invalid_arg("limit 必须在 1-20 之间"));
            }
            Ok(AgentCommand::Search {
                query,
                limit: parsed.limit,
            })
        }
        "playlists_list" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::PlaylistsList)
        }
        "playlists_show" => {
            let parsed: PlaylistShowArgs = parse_args(args)?;
            let playlist_id = validate_id("playlist_id", &parsed.playlist_id)?;
            if !(1..=MAX_PLAYLIST_TRACKS_LIMIT).contains(&parsed.limit) {
                return Err(invalid_arg("limit 必须在 1-200 之间"));
            }
            Ok(AgentCommand::PlaylistsShow {
                playlist_id,
                limit: parsed.limit,
            })
        }
        "play_song" => {
            let parsed: SongIdArgs = parse_args(args)?;
            Ok(AgentCommand::PlaySong {
                song_id: validate_id("song_id", &parsed.song_id)?,
            })
        }
        "play_playlist" => {
            let parsed: PlaylistIdArgs = parse_args(args)?;
            Ok(AgentCommand::PlayPlaylist {
                playlist_id: validate_id("playlist_id", &parsed.playlist_id)?,
            })
        }
        "playlists_open" => {
            let parsed: PlaylistOpenArgs = parse_args(args)?;
            Ok(AgentCommand::PlaylistsOpen {
                playlist: validate_id("playlist", &parsed.playlist)?,
            })
        }
        "current_like" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::CurrentLike)
        }
        "current_unlike" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::CurrentUnlike)
        }
        "current_hide" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::CurrentHide)
        }
        "current_unhide" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::CurrentUnhide)
        }
        "current_add_to_playlist" => {
            let parsed: PlaylistOpenArgs = parse_args(args)?;
            Ok(AgentCommand::CurrentAddToPlaylist {
                playlist: validate_id("playlist", &parsed.playlist)?,
            })
        }
        "view_open" => {
            let parsed: ViewOpenArgs = parse_args(args)?;
            Ok(AgentCommand::ViewOpen { view: parsed.view })
        }
        "sidebar_set" => {
            let parsed: SidebarSetArgs = parse_args(args)?;
            Ok(AgentCommand::SidebarSet {
                collapsed: parsed.collapsed,
            })
        }
        "sidebar_toggle" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::SidebarToggle)
        }
        "queue_set" => {
            let parsed: QueueSetArgs = parse_args(args)?;
            Ok(AgentCommand::QueueSet { open: parsed.open })
        }
        "queue_toggle" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::QueueToggle)
        }
        "locate_current" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::LocateCurrent)
        }
        "artists_list" => {
            let parsed: EntityListArgs = parse_args(args)?;
            let query = validate_optional_query("query", &parsed.query)?;
            if !(1..=MAX_ENTITY_LIST_LIMIT).contains(&parsed.limit) {
                return Err(invalid_arg("limit 必须在 1-100 之间"));
            }
            Ok(AgentCommand::ArtistsList {
                query,
                limit: parsed.limit,
            })
        }
        "artists_show" => {
            let parsed: ArtistShowArgs = parse_args(args)?;
            let artist = validate_entity_name("artist", &parsed.artist)?;
            if !(1..=MAX_ENTITY_SHOW_LIMIT).contains(&parsed.limit) {
                return Err(invalid_arg("limit 必须在 1-200 之间"));
            }
            Ok(AgentCommand::ArtistsShow {
                artist,
                limit: parsed.limit,
            })
        }
        "albums_list" => {
            let parsed: EntityListArgs = parse_args(args)?;
            let query = validate_optional_query("query", &parsed.query)?;
            if !(1..=MAX_ENTITY_LIST_LIMIT).contains(&parsed.limit) {
                return Err(invalid_arg("limit 必须在 1-100 之间"));
            }
            Ok(AgentCommand::AlbumsList {
                query,
                limit: parsed.limit,
            })
        }
        "albums_show" => {
            let parsed: AlbumShowArgs = parse_args(args)?;
            let album = validate_entity_name("album", &parsed.album)?;
            let artist = validate_optional_entity_name("artist", &parsed.artist)?;
            if !(1..=MAX_ENTITY_SHOW_LIMIT).contains(&parsed.limit) {
                return Err(invalid_arg("limit 必须在 1-200 之间"));
            }
            Ok(AgentCommand::AlbumsShow {
                album,
                artist,
                limit: parsed.limit,
            })
        }
        "artist_open" => {
            let parsed: ArtistNameArgs = parse_args(args)?;
            Ok(AgentCommand::ArtistOpen {
                artist: validate_entity_name("artist", &parsed.artist)?,
            })
        }
        "album_open" => {
            let parsed: AlbumNameArgs = parse_args(args)?;
            Ok(AgentCommand::AlbumOpen {
                album: validate_entity_name("album", &parsed.album)?,
                artist: validate_optional_entity_name("artist", &parsed.artist)?,
            })
        }
        "play_artist" => {
            let parsed: ArtistNameArgs = parse_args(args)?;
            Ok(AgentCommand::PlayArtist {
                artist: validate_entity_name("artist", &parsed.artist)?,
            })
        }
        "play_album" => {
            let parsed: AlbumNameArgs = parse_args(args)?;
            Ok(AgentCommand::PlayAlbum {
                album: validate_entity_name("album", &parsed.album)?,
                artist: validate_optional_entity_name("artist", &parsed.artist)?,
            })
        }
        "pause" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::Pause)
        }
        "resume" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::Resume)
        }
        "toggle" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::Toggle)
        }
        "next" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::Next)
        }
        "prev" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::Prev)
        }
        "volume_set" => {
            let parsed: VolumeSetArgs = parse_args(args)?;
            if parsed.percent > 100 {
                return Err(invalid_arg("percent 必须在 0-100 之间"));
            }
            Ok(AgentCommand::VolumeSet {
                percent: parsed.percent,
            })
        }
        "volume_adjust" => {
            let parsed: VolumeAdjustArgs = parse_args(args)?;
            if parsed.delta == 0 || !(-100..=100).contains(&parsed.delta) {
                return Err(invalid_arg("delta 必须在 -100 到 100 之间且不能为 0"));
            }
            Ok(AgentCommand::VolumeAdjust {
                delta: parsed.delta,
            })
        }
        "mute_set" => {
            let parsed: MuteSetArgs = parse_args(args)?;
            Ok(AgentCommand::MuteSet {
                muted: parsed.muted,
            })
        }
        "mute_toggle" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::MuteToggle)
        }
        "seek_abs" => {
            let parsed: SeekAbsArgs = parse_args(args)?;
            if !parsed.seconds.is_finite() || !(0.0..=MAX_SEEK_SECONDS).contains(&parsed.seconds) {
                return Err(invalid_arg("seconds 必须是 0 到 86400 之间的有限数字"));
            }
            Ok(AgentCommand::SeekAbs {
                seconds: parsed.seconds,
            })
        }
        "seek_rel" => {
            let parsed: SeekRelArgs = parse_args(args)?;
            if !parsed.delta_seconds.is_finite()
                || parsed.delta_seconds == 0.0
                || parsed.delta_seconds.abs() > MAX_SEEK_SECONDS
            {
                return Err(invalid_arg(
                    "delta_seconds 必须是非零且绝对值不超过 86400 的有限数字",
                ));
            }
            Ok(AgentCommand::SeekRel {
                delta_seconds: parsed.delta_seconds,
            })
        }
        "mode_set" => {
            let parsed: ModeSetArgs = parse_args(args)?;
            Ok(AgentCommand::ModeSet { mode: parsed.mode })
        }
        "mode_next" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::ModeNext)
        }
        "lyrics_open" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::LyricsOpen)
        }
        "lyrics_close" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::LyricsClose)
        }
        "lyrics_style" => {
            let parsed: LyricsStyleArgs = parse_args(args)?;
            if !matches!(parsed.style, 1 | 2 | 3 | 4 | 6 | 7) {
                return Err(invalid_arg("style 必须是 1、2、3、4、6 或 7"));
            }
            Ok(AgentCommand::LyricsStyle {
                style: parsed.style,
            })
        }
        "mini_enter" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::MiniEnter)
        }
        "mini_exit" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::MiniExit)
        }
        "mini_lyrics_open" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::MiniLyricsOpen)
        }
        "mini_lyrics_close" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::MiniLyricsClose)
        }
        "mini_queue_open" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::MiniQueueOpen)
        }
        "mini_queue_close" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::MiniQueueClose)
        }
        "mini_queue_toggle" => {
            ensure_empty_args(args)?;
            Ok(AgentCommand::MiniQueueToggle)
        }
        _ => {
            let shown: String = name.chars().take(64).collect();
            Err(AgentFrontendResponse::error(
                "UNSUPPORTED",
                format!("不支持的控制命令：{shown}"),
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_unsupported(command: &str, args: Value) {
        let err = parse_command(command, &args).expect_err("command should be rejected");
        assert!(!err.ok);
        assert_eq!(err.error.unwrap().code, "UNSUPPORTED");
    }

    fn assert_invalid(command: &str, args: Value) {
        let err = parse_command(command, &args).expect_err("args should be rejected");
        assert_eq!(err.error.unwrap().code, "INVALID_ARGUMENT");
    }

    #[test]
    fn parses_all_whitelisted_commands() {
        assert_eq!(
            parse_command("status", &json!({})).unwrap(),
            AgentCommand::Status
        );
        assert_eq!(
            parse_command("search", &json!({"query": " 晴天 ", "limit": 5})).unwrap(),
            AgentCommand::Search {
                query: "晴天".to_string(),
                limit: 5
            }
        );
        assert_eq!(
            parse_command("playlists_list", &json!({})).unwrap(),
            AgentCommand::PlaylistsList
        );
        assert_eq!(
            parse_command("playlists_show", &json!({"playlist_id": "p1", "limit": 20})).unwrap(),
            AgentCommand::PlaylistsShow {
                playlist_id: "p1".to_string(),
                limit: 20
            }
        );
        assert_eq!(
            parse_command("play_song", &json!({"song_id": "s1"})).unwrap(),
            AgentCommand::PlaySong {
                song_id: "s1".to_string()
            }
        );
        assert_eq!(
            parse_command("play_playlist", &json!({"playlist_id": "p1"})).unwrap(),
            AgentCommand::PlayPlaylist {
                playlist_id: "p1".to_string()
            }
        );
        assert_eq!(
            parse_command("playlists_open", &json!({"playlist": "通勤"})).unwrap(),
            AgentCommand::PlaylistsOpen {
                playlist: "通勤".to_string()
            }
        );
        for (view, expected) in [
            ("liked", AgentView::Liked),
            ("artists", AgentView::Artists),
            ("hidden", AgentView::Hidden),
            ("settings", AgentView::Settings),
        ] {
            assert_eq!(
                parse_command("view_open", &json!({"view": view})).unwrap(),
                AgentCommand::ViewOpen { view: expected }
            );
        }
        assert_eq!(
            parse_command("artists_list", &json!({"query": " 王嘉尔 ", "limit": 20})).unwrap(),
            AgentCommand::ArtistsList {
                query: "王嘉尔".to_string(),
                limit: 20
            }
        );
        assert_eq!(
            parse_command("artists_show", &json!({"artist": "王嘉尔"})).unwrap(),
            AgentCommand::ArtistsShow {
                artist: "王嘉尔".to_string(),
                limit: 100
            }
        );
        assert_eq!(
            parse_command("albums_list", &json!({})).unwrap(),
            AgentCommand::AlbumsList {
                query: String::new(),
                limit: 30
            }
        );
        assert_eq!(
            parse_command(
                "albums_show",
                &json!({"album": "黑马", "artist": "李荣浩", "limit": 50})
            )
            .unwrap(),
            AgentCommand::AlbumsShow {
                album: "黑马".to_string(),
                artist: "李荣浩".to_string(),
                limit: 50
            }
        );
        assert_eq!(
            parse_command("artist_open", &json!({"artist": "王嘉尔"})).unwrap(),
            AgentCommand::ArtistOpen {
                artist: "王嘉尔".to_string()
            }
        );
        assert_eq!(
            parse_command("album_open", &json!({"album": "黑马"})).unwrap(),
            AgentCommand::AlbumOpen {
                album: "黑马".to_string(),
                artist: String::new()
            }
        );
        assert_eq!(
            parse_command("play_artist", &json!({"artist": "王嘉尔"})).unwrap(),
            AgentCommand::PlayArtist {
                artist: "王嘉尔".to_string()
            }
        );
        assert_eq!(
            parse_command("play_album", &json!({"album": "黑马", "artist": "李荣浩"})).unwrap(),
            AgentCommand::PlayAlbum {
                album: "黑马".to_string(),
                artist: "李荣浩".to_string()
            }
        );
        for (name, expected) in [
            ("pause", AgentCommand::Pause),
            ("resume", AgentCommand::Resume),
            ("toggle", AgentCommand::Toggle),
            ("next", AgentCommand::Next),
            ("prev", AgentCommand::Prev),
            ("mode_next", AgentCommand::ModeNext),
            ("lyrics_open", AgentCommand::LyricsOpen),
            ("lyrics_close", AgentCommand::LyricsClose),
            ("mini_enter", AgentCommand::MiniEnter),
            ("mini_exit", AgentCommand::MiniExit),
            ("mini_lyrics_open", AgentCommand::MiniLyricsOpen),
            ("mini_lyrics_close", AgentCommand::MiniLyricsClose),
            ("mini_queue_open", AgentCommand::MiniQueueOpen),
            ("mini_queue_close", AgentCommand::MiniQueueClose),
            ("mini_queue_toggle", AgentCommand::MiniQueueToggle),
            ("sidebar_toggle", AgentCommand::SidebarToggle),
            ("queue_toggle", AgentCommand::QueueToggle),
            ("locate_current", AgentCommand::LocateCurrent),
            ("mute_toggle", AgentCommand::MuteToggle),
            ("current_like", AgentCommand::CurrentLike),
            ("current_unlike", AgentCommand::CurrentUnlike),
            ("current_hide", AgentCommand::CurrentHide),
            ("current_unhide", AgentCommand::CurrentUnhide),
        ] {
            assert_eq!(parse_command(name, &json!({})).unwrap(), expected);
        }
        assert_eq!(
            parse_command("sidebar_set", &json!({"collapsed": true})).unwrap(),
            AgentCommand::SidebarSet { collapsed: true }
        );
        assert_eq!(
            parse_command("queue_set", &json!({"open": false})).unwrap(),
            AgentCommand::QueueSet { open: false }
        );
        assert_eq!(
            parse_command("mute_set", &json!({"muted": true})).unwrap(),
            AgentCommand::MuteSet { muted: true }
        );
        assert_eq!(
            parse_command("volume_set", &json!({"percent": 65})).unwrap(),
            AgentCommand::VolumeSet { percent: 65 }
        );
        assert_eq!(
            parse_command("volume_adjust", &json!({"delta": -10})).unwrap(),
            AgentCommand::VolumeAdjust { delta: -10 }
        );
        assert_eq!(
            parse_command("seek_abs", &json!({"seconds": 42.5})).unwrap(),
            AgentCommand::SeekAbs { seconds: 42.5 }
        );
        assert_eq!(
            parse_command("seek_rel", &json!({"delta_seconds": 20.0})).unwrap(),
            AgentCommand::SeekRel {
                delta_seconds: 20.0
            }
        );
        assert_eq!(
            parse_command("mode_set", &json!({"mode": "shuffle"})).unwrap(),
            AgentCommand::ModeSet {
                mode: AgentPlayMode::Shuffle
            }
        );
        assert_eq!(
            parse_command("current_add_to_playlist", &json!({"playlist": " 通勤 "})).unwrap(),
            AgentCommand::CurrentAddToPlaylist {
                playlist: "通勤".to_string()
            }
        );
        assert_eq!(
            parse_command("lyrics_style", &json!({"style": 3})).unwrap(),
            AgentCommand::LyricsStyle { style: 3 }
        );
        assert_eq!(
            parse_command("lyrics_style", &json!({"style": 6})).unwrap(),
            AgentCommand::LyricsStyle { style: 6 }
        );
        assert_eq!(
            parse_command("lyrics_style", &json!({"style": 7})).unwrap(),
            AgentCommand::LyricsStyle { style: 7 }
        );
    }

    #[test]
    fn rejects_unknown_commands_and_fields() {
        for command in [
            "delete_playlist",
            "delete_song",
            "clear_liked",
            "set_setting",
            "invoke",
            "exec",
            "read_file",
            "play_path",
            "shutdown",
            "",
        ] {
            assert_unsupported(command, json!({}));
        }
        assert_invalid("status", json!({"unexpected": true}));
        assert_invalid("play_song", json!({"song_id": "s1", "path": "/tmp/a.mp3"}));
        assert_invalid("search", json!({"query": "a", "extra": 1}));
    }

    #[test]
    fn rejects_out_of_range_arguments() {
        assert_invalid("search", json!({"query": "   "}));
        assert_invalid("search", json!({"query": "a".repeat(101)}));
        assert_invalid("search", json!({"query": "a", "limit": 21}));
        assert_invalid("playlists_show", json!({"playlist_id": "", "limit": 10}));
        assert_invalid("playlists_show", json!({"playlist_id": "p", "limit": 201}));
        assert_invalid("play_song", json!({"song_id": ""}));
        assert_invalid("volume_set", json!({"percent": 101}));
        assert_invalid("volume_adjust", json!({"delta": 0}));
        assert_invalid("volume_adjust", json!({"delta": 101}));
        assert_invalid("seek_abs", json!({"seconds": -1}));
        assert_invalid("seek_rel", json!({"delta_seconds": 0}));
        assert_invalid("seek_rel", json!({"delta_seconds": 90000}));
        assert_invalid("mode_set", json!({"mode": "random"}));
        assert_invalid("lyrics_style", json!({"style": 5}));
        assert_invalid("mini_lyrics_open", json!({"unexpected": true}));
        assert_invalid("mini_lyrics_close", json!({"unexpected": true}));
        assert_invalid("mini_queue_open", json!({"unexpected": true}));
        assert_invalid("mini_queue_close", json!({"unexpected": true}));
        assert_invalid("mini_queue_toggle", json!({"unexpected": true}));
        assert_invalid("current_like", json!({"unexpected": true}));
        assert_invalid("current_unlike", json!({"unexpected": true}));
        assert_invalid("current_hide", json!({"unexpected": true}));
        assert_invalid("current_unhide", json!({"unexpected": true}));
        assert_invalid("current_add_to_playlist", json!({"playlist": "   "}));
        assert_invalid(
            "current_add_to_playlist",
            json!({"playlist": "通勤", "extra": true}),
        );
        assert_invalid(
            "current_add_to_playlist",
            json!({"playlist": "通勤", "path": "/tmp/a.mp3"}),
        );
        assert_invalid("sidebar_set", json!({"collapsed": "yes"}));
        assert_invalid("sidebar_set", json!({"collapsed": true, "extra": 1}));
        assert_invalid("sidebar_toggle", json!({"unexpected": true}));
        assert_invalid("queue_set", json!({"open": 1}));
        assert_invalid("queue_set", json!({"open": true, "extra": 1}));
        assert_invalid("queue_toggle", json!({"unexpected": true}));
        assert_invalid("locate_current", json!({"unexpected": true}));
        assert_invalid("mute_set", json!({"muted": null}));
        assert_invalid("mute_set", json!({"muted": true, "extra": 1}));
        assert_invalid("mute_toggle", json!({"unexpected": true}));
        assert_invalid("view_open", json!({"view": "mini"}));
        assert_invalid("view_open", json!({"view": "nowhere"}));
        assert_invalid("playlists_open", json!({"playlist": "   "}));
        assert_invalid("playlists_open", json!({"playlist": "通勤", "extra": true}));
        assert_invalid("artists_list", json!({"query": "", "limit": 101}));
        assert_invalid("artists_show", json!({"artist": ""}));
        assert_invalid("albums_show", json!({"album": "x", "limit": 201}));
        assert_invalid("play_artist", json!({"artist": "  "}));
        assert_invalid("play_album", json!({"album": "黑马", "path": "/tmp/a.mp3"}));
    }

    #[test]
    fn cli_availability_requires_existing_file() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let missing = crate::agent_cli::AgentCliInfo {
            path: tmp
                .path()
                .join("missing-jlocal-cli")
                .to_string_lossy()
                .into_owned(),
            in_path: false,
            path_entry: None,
        };
        assert!(!cli_is_available(&missing));
        assert!(!cli_is_available(&crate::agent_cli::AgentCliInfo {
            path: String::new(),
            in_path: false,
            path_entry: None,
        }));

        let file = tmp.path().join("jlocal-cli");
        std::fs::write(&file, b"#!/bin/sh\n").expect("write fake cli");
        let present = crate::agent_cli::AgentCliInfo {
            path: file.to_string_lossy().into_owned(),
            in_path: false,
            path_entry: None,
        };
        assert!(cli_is_available(&present));
    }

    #[test]
    fn token_compare_is_exact() {
        assert!(tokens_match("abc123", "abc123"));
        assert!(!tokens_match("abc123", "abc124"));
        assert!(!tokens_match("abc123", "abc12"));
    }

    #[test]
    fn response_envelope_omits_unused_fields() {
        let ok = serde_json::to_value(AgentFrontendResponse::ok(json!({"x": 1}))).unwrap();
        assert_eq!(ok, json!({"ok": true, "data": {"x": 1}}));
        let err = serde_json::to_value(AgentFrontendResponse::error("UNSUPPORTED", "no")).unwrap();
        assert_eq!(
            err,
            json!({"ok": false, "error": {"code": "UNSUPPORTED", "message": "no"}})
        );
    }
}
