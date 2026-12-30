//! 系统集成与播放选项命令：播放设置、输出设备、系统媒体控制、托盘/自启、文件关联。

use super::common::{get_music_folder_and_targets, ApiResponse};
#[cfg(not(feature = "aura-beta"))]
use crate::autostart;
use crate::database::Database;
use crate::media_controls::{self, MediaInfo};
use crate::path_validator::{resolve_path_in_music_folder, validate_audio_extension};
#[cfg(not(feature = "aura-beta"))]
use crate::player;
use crate::player::AudioPlayer;
#[cfg(not(feature = "aura-beta"))]
use crate::player::OutputDeviceInfo;
#[cfg(test)]
use crate::replay_gain;
use crate::replay_gain::ReplayGainMode;
#[cfg(not(feature = "aura-beta"))]
use crate::tray::TrayState;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

const SETTING_GAPLESS: &str = "gapless";
const SETTING_REPLAY_GAIN_MODE: &str = "replay_gain_mode";
const SETTING_OUTPUT_DEVICE: &str = "output_device";
#[cfg(feature = "pro-formats")]
const SETTING_AUTOMIX_MODE: &str = "automix_mode";
#[cfg(feature = "pro-formats")]
const SETTING_PRODUCER_MODE: &str = "producer_mode";
const SETTING_CLOSE_TO_TRAY: &str = "close_to_tray";

#[derive(Debug, Clone, Serialize)]
pub struct PlaybackSettings {
    pub gapless: bool,
    pub replay_gain_mode: String,
    pub output_device: Option<String>,
    #[cfg(feature = "pro-formats")]
    pub automix_mode: String,
    /// 制作人模式开关（仅 Pro 构建返回；开启后随机热播按当前曲 BPM 锚点选曲）。
    #[cfg(feature = "pro-formats")]
    pub producer_mode: bool,
}

#[cfg(not(feature = "aura-beta"))]
#[derive(Debug, Clone, Serialize)]
pub struct SystemSettings {
    pub close_to_tray: bool,
    pub autostart: bool,
}

/// 当前构建的音频格式能力（供前端判断歌曲是否可播放、隐藏列表是否标注“格式不支持”）。
#[cfg(not(feature = "aura-beta"))]
#[derive(Debug, Clone, Serialize)]
pub struct AudioFormatCapabilities {
    pub supported_extensions: Vec<String>,
    pub pro_formats: bool,
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn get_audio_format_capabilities() -> ApiResponse<AudioFormatCapabilities> {
    ApiResponse::ok(AudioFormatCapabilities {
        supported_extensions: crate::constants::supported_playback_extensions()
            .into_iter()
            .map(str::to_string)
            .collect(),
        pro_formats: crate::format_switches::PRO_FORMATS_ENABLED,
    })
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub fn get_pro_format_switches() -> ApiResponse<crate::format_switches::ProFormatSwitchesResponse> {
    ApiResponse::ok(crate::format_switches::current_response())
}

/// 修改 Pro 扩展格式运行时开关：先持久化到 settings，成功后再切换进程内缓存。
/// 标准版始终返回失败且不写数据库。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn set_pro_format_switch(
    db: State<'_, Database>,
    format_id: String,
    enabled: bool,
) -> Result<ApiResponse<crate::format_switches::ProFormatSwitchesResponse>, String> {
    let next = match crate::format_switches::next_for_toggle(&format_id, enabled) {
        Ok(next) => next,
        Err(error) => return Ok(ApiResponse::err(error)),
    };
    let payload = next.to_setting_json();
    if let Err(error) = db
        .set_setting(
            crate::format_switches::PRO_FORMAT_SWITCHES_SETTING_KEY,
            &payload,
        )
        .await
    {
        return Ok(ApiResponse::err(format!(
            "保存 Pro 扩展格式开关失败: {error}"
        )));
    }
    crate::format_switches::apply(next);
    Ok(ApiResponse::ok(crate::format_switches::current_response()))
}

/// 启动 / 单实例转交时尚未被前端取走的待打开文件。
#[derive(Default)]
pub struct PendingOpenFiles {
    paths: Mutex<Vec<String>>,
}

impl PendingOpenFiles {
    fn push(&self, paths: Vec<String>) {
        if paths.is_empty() {
            return;
        }
        if let Ok(mut guard) = self.paths.lock() {
            for path in paths {
                if !guard.contains(&path) {
                    guard.push(path);
                }
            }
        }
    }

    fn take(&self) -> Vec<String> {
        self.paths
            .lock()
            .map(|mut guard| std::mem::take(&mut *guard))
            .unwrap_or_default()
    }
}

/// 过滤命令行 / 文件关联传入的参数：去掉选项、相对路径补全、仅保留存在且扩展名受支持的普通文件。
pub fn filter_open_paths<I: IntoIterator<Item = String>>(
    args: I,
    cwd: Option<&Path>,
) -> Vec<String> {
    let mut result = Vec::new();
    for raw in args {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('-') {
            continue;
        }
        let mut candidate = PathBuf::from(trimmed);
        if candidate.is_relative() {
            if let Some(cwd) = cwd {
                candidate = cwd.join(candidate);
            }
        }
        let candidate = std::path::absolute(&candidate).unwrap_or(candidate);
        let path_str = candidate.to_string_lossy().to_string();
        if !validate_audio_extension(&path_str) {
            continue;
        }
        if !candidate.is_file() {
            continue;
        }
        if crate::path_validator::is_sensitive_path(&candidate) {
            continue;
        }
        if !result.contains(&path_str) {
            result.push(path_str);
        }
    }
    result
}

/// 把待打开文件放入状态并通知前端（同时按当前界面模式唤回 Mini / 主窗口）。
pub fn enqueue_open_paths(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    let state = app.state::<PendingOpenFiles>();
    state.push(paths.clone());
    crate::tray::show_interface(app);
    let _ = app.emit("open_audio_file", serde_json::json!({ "paths": paths }));
}

/// 处理单实例回调 / macOS Opened 的原始参数或绝对路径。
pub fn handle_open_args(app: &AppHandle, args: Vec<String>, cwd: Option<&Path>) {
    let filtered = filter_open_paths(args, cwd);
    enqueue_open_paths(app, filtered);
}

/// 前端启动后取走尚未处理的外部打开文件。
#[tauri::command]
pub fn take_pending_open_files(state: State<'_, PendingOpenFiles>) -> ApiResponse<Vec<String>> {
    ApiResponse::ok(state.take())
}

// ==================== 播放选项 ====================

#[tauri::command]
pub async fn get_playback_settings(
    db: State<'_, Database>,
) -> Result<ApiResponse<PlaybackSettings>, String> {
    let gapless = match db.get_setting(SETTING_GAPLESS).await {
        Ok(Some(value)) => value != "false" && value != "0",
        _ => true,
    };
    let replay_gain_mode = match db.get_setting(SETTING_REPLAY_GAIN_MODE).await {
        Ok(Some(value)) => ReplayGainMode::parse(&value).as_str().to_string(),
        _ => "off".to_string(),
    };
    let output_device = db
        .get_setting(SETTING_OUTPUT_DEVICE)
        .await
        .ok()
        .flatten()
        .filter(|v| !v.trim().is_empty());
    #[cfg(feature = "pro-formats")]
    let automix_mode = db
        .get_setting(SETTING_AUTOMIX_MODE)
        .await
        .ok()
        .flatten()
        .map(|value| {
            crate::player::AutoMixMode::parse(&value)
                .as_str()
                .to_string()
        })
        .unwrap_or_else(|| "off".to_string());
    #[cfg(feature = "pro-formats")]
    let producer_mode = db
        .get_setting(SETTING_PRODUCER_MODE)
        .await
        .ok()
        .flatten()
        .map(|value| value == "true" || value == "1")
        .unwrap_or(false);
    Ok(ApiResponse::ok(PlaybackSettings {
        gapless,
        replay_gain_mode,
        output_device,
        #[cfg(feature = "pro-formats")]
        automix_mode,
        #[cfg(feature = "pro-formats")]
        producer_mode,
    }))
}

#[tauri::command]
pub async fn set_playback_options(
    db: State<'_, Database>,
    player: State<'_, AudioPlayer>,
    gapless: bool,
    replay_gain_mode: String,
) -> Result<ApiResponse<()>, String> {
    let mode = match replay_gain_mode.trim().to_ascii_lowercase().as_str() {
        "off" => ReplayGainMode::Off,
        "track" => ReplayGainMode::Track,
        "album" => ReplayGainMode::Album,
        _ => return Err("无效的 ReplayGain 模式".to_string()),
    };
    db.set_setting(SETTING_GAPLESS, if gapless { "true" } else { "false" })
        .await
        .map_err(|e| e.to_string())?;
    db.set_setting(SETTING_REPLAY_GAIN_MODE, mode.as_str())
        .await
        .map_err(|e| e.to_string())?;
    player.set_playback_options(gapless, mode).await?;
    Ok(ApiResponse::ok(()))
}

/// 设置 AutoMix 档位（仅 Pro 构建编译并注册该命令）。
#[cfg(feature = "pro-formats")]
#[tauri::command]
pub async fn set_automix_mode(
    db: State<'_, Database>,
    player: State<'_, AudioPlayer>,
    mode: String,
) -> Result<ApiResponse<()>, String> {
    let parsed = crate::player::AutoMixMode::parse_setting(&mode)?;
    db.set_setting(SETTING_AUTOMIX_MODE, parsed.as_str())
        .await
        .map_err(|e| e.to_string())?;
    player.set_automix_mode(parsed).await?;
    Ok(ApiResponse::ok(()))
}

/// 设置制作人模式开关（仅 Pro 构建；入口/图标/界面后续接入，这里只提供核心状态）。
#[cfg(feature = "pro-formats")]
#[tauri::command]
pub async fn set_producer_mode(
    db: State<'_, Database>,
    enabled: bool,
) -> Result<ApiResponse<()>, String> {
    db.set_setting(
        SETTING_PRODUCER_MODE,
        if enabled { "true" } else { "false" },
    )
    .await
    .map_err(|e| e.to_string())?;
    Ok(ApiResponse::ok(()))
}

/// 制作人模式随机热播选曲：按当前曲 BPM 锚点从候选中选下一首（仅 Pro 构建）。
#[cfg(feature = "pro-formats")]
#[tauri::command]
pub async fn pick_producer_next_track(
    player: State<'_, AudioPlayer>,
    current_path: String,
    candidates: Vec<crate::player::ProducerCandidate>,
) -> Result<ApiResponse<crate::player::ProducerPick>, String> {
    let pick = player.pick_producer_next(&current_path, candidates).await;
    Ok(ApiResponse::ok(pick))
}

/// 启动整库后台预热分析：替换旧任务并立即返回初始进度（仅 Pro 构建）。
#[cfg(feature = "pro-formats")]
#[tauri::command]
pub async fn start_automix_prewarm(
    player: State<'_, AudioPlayer>,
    paths: Vec<String>,
) -> Result<ApiResponse<crate::player::AutoMixPrewarmProgress>, String> {
    let progress = player.start_automix_prewarm(paths).await;
    Ok(ApiResponse::ok(progress))
}

/// 取消进行中的整库后台预热分析；未运行时保持原状态（仅 Pro 构建）。
#[cfg(feature = "pro-formats")]
#[tauri::command]
pub async fn cancel_automix_prewarm(
    player: State<'_, AudioPlayer>,
) -> Result<ApiResponse<crate::player::AutoMixPrewarmProgress>, String> {
    let progress = player.cancel_automix_prewarm().await;
    Ok(ApiResponse::ok(progress))
}

/// 读取整库后台预热进度快照，供前端晚订阅时补齐状态（仅 Pro 构建）。
#[cfg(feature = "pro-formats")]
#[tauri::command]
pub async fn get_automix_prewarm_status(
    player: State<'_, AudioPlayer>,
) -> Result<ApiResponse<crate::player::AutoMixPrewarmProgress>, String> {
    let progress = player.automix_prewarm_status().await;
    Ok(ApiResponse::ok(progress))
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn list_output_devices() -> Result<ApiResponse<Vec<OutputDeviceInfo>>, String> {
    let devices = tokio::task::spawn_blocking(player::list_output_devices)
        .await
        .map_err(|e| e.to_string())??;
    Ok(ApiResponse::ok(devices))
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn set_output_device(
    db: State<'_, Database>,
    player: State<'_, AudioPlayer>,
    device_id: Option<String>,
) -> Result<ApiResponse<()>, String> {
    let normalized = device_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    player.set_output_device(normalized.clone()).await?;
    db.set_setting(SETTING_OUTPUT_DEVICE, normalized.as_deref().unwrap_or(""))
        .await
        .map_err(|e| e.to_string())?;
    Ok(ApiResponse::ok(()))
}

/// 预解码下一首，供 gapless 无缝衔接。
#[tauri::command]
pub async fn prepare_next_song(
    player: State<'_, AudioPlayer>,
    db: State<'_, Database>,
    path: Option<String>,
    seq: u64,
) -> Result<ApiResponse<()>, String> {
    let epoch = player.gapless_epoch();
    let Some(path) = path else {
        // 队列无下一首：取消可能仍在解密的旧预取，再清空已准备/已调度项（S6-20）。
        crate::converter::cancel_active_playback_prefetch();
        player
            .prepare_next_track(epoch, seq, None, None, 0.0)
            .await?;
        return Ok(ApiResponse::ok(()));
    };
    // 新预取请求取代旧预取：旧请求会在下一个 NCM 32KB 块/um 子进程等待点迅速中断，
    // 不再让过期预取继续占 CPU/解密锁（S6-20）。
    let prefetch = crate::converter::begin_playback_prefetch();
    if !validate_audio_extension(&path) {
        clear_gapless_after_prepare_failure(player.inner(), epoch, seq).await;
        return Ok(ApiResponse::err("Invalid audio file format"));
    }
    let (music_folder, secondary_targets) = match get_music_folder_and_targets(&db).await {
        Ok(v) => v,
        Err(e) => {
            if prefetch.is_cancelled() {
                return Ok(ApiResponse::ok(()));
            }
            clear_gapless_after_prepare_failure(player.inner(), epoch, seq).await;
            return Ok(ApiResponse::err(e));
        }
    };
    let path_for_check = path.clone();
    let resolved = match tokio::task::spawn_blocking(move || {
        resolve_path_in_music_folder(&path_for_check, &music_folder, &secondary_targets)
    })
    .await
    {
        Ok(resolved) => resolved,
        Err(e) => {
            if prefetch.is_cancelled() {
                return Ok(ApiResponse::ok(()));
            }
            clear_gapless_after_prepare_failure(player.inner(), epoch, seq).await;
            return Err(e.to_string());
        }
    };
    let Some(safe_path) = resolved else {
        if prefetch.is_cancelled() {
            return Ok(ApiResponse::ok(()));
        }
        clear_gapless_after_prepare_failure(player.inner(), epoch, seq).await;
        return Ok(ApiResponse::err("File not found or outside music folder"));
    };
    if prefetch.is_cancelled() {
        return Ok(ApiResponse::ok(()));
    }

    let playback_path =
        match crate::converter::prepare_playback_path_prefetch(db.inner(), &safe_path, &prefetch)
            .await
        {
            Ok(p) => p,
            Err(e) => {
                if prefetch.is_cancelled() || crate::converter::is_playback_prefetch_cancelled(&e) {
                    return Ok(ApiResponse::ok(()));
                }
                clear_gapless_after_prepare_failure(player.inner(), epoch, seq).await;
                return Ok(ApiResponse::err(e));
            }
        };
    if prefetch.is_cancelled() {
        return Ok(ApiResponse::ok(()));
    }
    // ReplayGain 标签位于解密后的可播放文件上；加密源路径（如 .ncm）不含原始标签，
    // 必须在 prepare_playback_path 之后从 playback_path 读取（S6-12）。
    let gain_mode = player.replay_gain_mode();
    let gain_db = read_gapless_gain_db(&playback_path, gain_mode).await;
    if prefetch.is_cancelled() {
        return Ok(ApiResponse::ok(()));
    }
    if let Err(e) = player
        .prepare_next_track(
            epoch,
            seq,
            Some(path),
            Some(playback_path.to_string_lossy().to_string()),
            gain_db,
        )
        .await
    {
        // 解码/登记失败：撤销旧 prepared/scheduled，避免继续调度过期下一首（C-23）。
        clear_gapless_after_prepare_failure(player.inner(), epoch, seq).await;
        return Err(e);
    }
    Ok(ApiResponse::ok(()))
}

/// 当前预解码请求失败时撤销旧的 prepared/scheduled（C-23）。
///
/// 复用 `prepare_next_track(None)` 的 epoch/seq 守卫：若更新请求已登记，
/// 旧请求迟到的失败不会清掉新状态。
async fn clear_gapless_after_prepare_failure(player: &AudioPlayer, epoch: u64, seq: u64) {
    if let Err(error) = player.prepare_next_track(epoch, seq, None, None, 0.0).await {
        tracing::warn!("Failed to clear gapless state after prepare_next_song failure: {error}");
    }
}

/// 读取 gapless 下一首的 ReplayGain 增益（dB）。
///
/// 传入的必须是解密后的可播放路径（`prepare_playback_path` 的返回值）；
/// Off 或读取失败/缺失标签时返回 0.0。
async fn read_gapless_gain_db(playback_path: &Path, gain_mode: ReplayGainMode) -> f64 {
    if gain_mode == ReplayGainMode::Off {
        return 0.0;
    }
    let path_for_gain = playback_path.to_string_lossy().to_string();
    tokio::task::spawn_blocking(move || {
        crate::replay_gain::read_replay_gain_db(&path_for_gain, gain_mode).unwrap_or(0.0)
    })
    .await
    .unwrap_or(0.0)
}

// ==================== 系统媒体控制 ====================

/// 记住上一条媒体控制错误：默认 `jlocal=info` 过滤下，首次/变化后的失败用 warn 进日志面板，
/// 连续相同的失败降为 debug，避免平台未初始化或持续失败时刷屏冲掉其他日志。
static LAST_MEDIA_CONTROL_ERROR: Mutex<Option<String>> = Mutex::new(None);

fn report_media_control_error(command: &str, error: String) {
    let repeated = {
        let mut last = match LAST_MEDIA_CONTROL_ERROR.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let repeated = last.as_deref() == Some(error.as_str());
        if !repeated {
            *last = Some(error.clone());
        }
        repeated
    };
    if repeated {
        tracing::debug!("{command} failed: {error}");
    } else {
        tracing::warn!("{command} failed: {error}");
    }
}

fn clear_media_control_error() {
    if let Ok(mut last) = LAST_MEDIA_CONTROL_ERROR.lock() {
        *last = None;
    }
}

fn media_control_response(command: &str, result: Result<(), String>) -> ApiResponse<()> {
    match result {
        Ok(()) => {
            clear_media_control_error();
            ApiResponse::ok(())
        }
        Err(error) => {
            report_media_control_error(command, error.clone());
            ApiResponse::err(error)
        }
    }
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn update_media_controls(app: AppHandle, info: MediaInfo) -> ApiResponse<()> {
    let result = media_controls::update(&app, info).await;
    media_control_response("update_media_controls", result)
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn update_media_controls(app: AppHandle, info: MediaInfo) -> ApiResponse<()> {
    let result = media_controls::update(&app, info);
    media_control_response("update_media_controls", result)
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn clear_media_controls(app: AppHandle) -> ApiResponse<()> {
    let result = media_controls::clear(&app).await;
    media_control_response("clear_media_controls", result)
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn clear_media_controls(app: AppHandle) -> ApiResponse<()> {
    let result = media_controls::clear(&app);
    media_control_response("clear_media_controls", result)
}

/// 放行被 Windows「启动即 Mini」延迟的启动曲库扫描（进入主界面后调用；重复调用安全）
#[tauri::command]
pub fn trigger_startup_scan(
    gate: State<'_, crate::startup_scan::StartupScanGate>,
) -> ApiResponse<()> {
    gate.trigger();
    ApiResponse::ok(())
}

/// 同步当前歌曲名到系统托盘与 macOS Dock 菜单的「正在播放」标题项
#[tauri::command]
pub fn set_now_playing_title(title: String) -> ApiResponse<()> {
    crate::tray::update_now_playing_title(&title);
    ApiResponse::ok(())
}

// ==================== 托盘 / 自启 ====================

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn get_system_settings(
    db: State<'_, Database>,
) -> Result<ApiResponse<SystemSettings>, String> {
    let close_to_tray = db
        .get_setting(SETTING_CLOSE_TO_TRAY)
        .await
        .map(|value| parse_close_to_tray_setting(value.as_deref()))
        .unwrap_or(DEFAULT_CLOSE_TO_TRAY);
    let autostart_enabled =
        tokio::task::spawn_blocking(|| autostart::is_enabled().unwrap_or(false))
            .await
            .unwrap_or(false);
    Ok(ApiResponse::ok(SystemSettings {
        close_to_tray,
        autostart: autostart_enabled,
    }))
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn set_close_to_tray(
    db: State<'_, Database>,
    tray_state: State<'_, TrayState>,
    enabled: bool,
) -> Result<ApiResponse<()>, String> {
    let enabled = effective_close_to_tray(enabled);
    db.set_setting(
        SETTING_CLOSE_TO_TRAY,
        if enabled { "true" } else { "false" },
    )
    .await
    .map_err(|e| e.to_string())?;
    tray_state.set_close_to_tray(enabled);
    Ok(ApiResponse::ok(()))
}

#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
pub async fn set_autostart(enabled: bool) -> Result<ApiResponse<bool>, String> {
    tokio::task::spawn_blocking(move || autostart::set_enabled(enabled))
        .await
        .map_err(|e| e.to_string())??;
    let actual = tokio::task::spawn_blocking(autostart::is_enabled)
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or(enabled);
    Ok(ApiResponse::ok(actual))
}

/// 关闭窗口是否缩小到托盘：未保存过设置时默认开启，老用户显式关闭过则保持关闭。
pub const DEFAULT_CLOSE_TO_TRAY: bool = true;

fn parse_close_to_tray_setting(value: Option<&str>) -> bool {
    match value {
        None => DEFAULT_CLOSE_TO_TRAY,
        Some("false") | Some("0") => false,
        Some("true") | Some("1") => true,
        Some(_) => DEFAULT_CLOSE_TO_TRAY,
    }
}

/// Aura 无设置页且只能经托盘 / 应用菜单退出，红叉必须始终隐藏到托盘；标准/Pro 尊重共享设置。
pub fn effective_close_to_tray(saved: bool) -> bool {
    #[cfg(feature = "aura-beta")]
    {
        let _ = saved;
        true
    }
    #[cfg(not(feature = "aura-beta"))]
    {
        saved
    }
}

pub fn load_close_to_tray(db: &Database) -> bool {
    let saved = tauri::async_runtime::block_on(async {
        db.get_setting(SETTING_CLOSE_TO_TRAY)
            .await
            .map(|value| parse_close_to_tray_setting(value.as_deref()))
            .unwrap_or(DEFAULT_CLOSE_TO_TRAY)
    });
    effective_close_to_tray(saved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn close_to_tray_defaults_on_and_respects_saved_off() {
        const { assert!(DEFAULT_CLOSE_TO_TRAY) };
        assert!(parse_close_to_tray_setting(None));
        assert!(parse_close_to_tray_setting(Some("true")));
        assert!(parse_close_to_tray_setting(Some("1")));
        assert!(!parse_close_to_tray_setting(Some("false")));
        assert!(!parse_close_to_tray_setting(Some("0")));
        assert!(parse_close_to_tray_setting(Some("unexpected")));
    }

    #[test]
    fn aura_forces_close_to_tray_while_other_editions_respect_saved() {
        assert!(effective_close_to_tray(true));
        #[cfg(feature = "aura-beta")]
        assert!(effective_close_to_tray(false));
        #[cfg(not(feature = "aura-beta"))]
        assert!(!effective_close_to_tray(false));
    }

    #[test]
    fn filter_open_paths_keeps_only_existing_audio_files() {
        // 避免使用系统临时目录（/var、/tmp 属于敏感路径，会被安全校验正确拦截）
        let test_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("open-path-tests");
        std::fs::create_dir_all(&test_root).unwrap();
        let dir = tempfile::Builder::new().tempdir_in(&test_root).unwrap();
        let audio = dir.path().join("song.mp3");
        let text = dir.path().join("note.txt");
        let missing = dir.path().join("gone.flac");
        std::fs::write(&audio, b"x").unwrap();
        std::fs::write(&text, b"x").unwrap();

        let args = vec![
            "--some-flag".to_string(),
            audio.to_string_lossy().to_string(),
            text.to_string_lossy().to_string(),
            missing.to_string_lossy().to_string(),
            "song.mp3".to_string(),
        ];
        let filtered = filter_open_paths(args, Some(dir.path()));
        assert_eq!(filtered, vec![audio.to_string_lossy().to_string()]);
    }

    #[test]
    #[cfg(not(feature = "aura-beta"))]
    fn audio_format_capabilities_follow_build_feature() {
        let _guard = crate::format_switches::test_support::lock_default();
        let response = get_audio_format_capabilities();
        assert!(response.success);
        let data = response.data.expect("capabilities payload");
        assert_eq!(data.pro_formats, cfg!(feature = "pro-formats"));
        assert!(data.supported_extensions.iter().any(|ext| ext == "oga"));
        for ext in ["wma", "ape", "tak", "mpc", "wv", "tta"] {
            assert_eq!(
                data.supported_extensions.iter().any(|item| item == ext),
                cfg!(feature = "pro-formats"),
                "{ext} capability should follow pro-formats feature"
            );
        }
        assert!(!data.supported_extensions.iter().any(|ext| ext == "mka"));
        for ext in ["ac3", "eac3", "dts", "dtshd"] {
            assert!(
                !data.supported_extensions.iter().any(|item| item == ext),
                "{ext} stays off by default"
            );
        }
        assert!(!data.supported_extensions.iter().any(|ext| ext == "wvc"));
    }

    #[test]
    #[cfg(not(feature = "aura-beta"))]
    fn pro_format_switch_response_exposes_fixed_entries_only_in_pro() {
        let _guard = crate::format_switches::test_support::lock_default();
        let response = get_pro_format_switches();
        assert!(response.success);
        let data = response.data.expect("switches payload");
        assert_eq!(data.pro_formats, cfg!(feature = "pro-formats"));
        if cfg!(feature = "pro-formats") {
            let ids: Vec<&str> = data
                .switches
                .iter()
                .map(|entry| entry.format.as_str())
                .collect();
            assert_eq!(ids, crate::format_switches::PRO_FORMAT_IDS);
            assert!(data
                .switches
                .iter()
                .filter(|entry| matches!(
                    entry.format.as_str(),
                    "wma" | "ape" | "tak" | "mpc" | "wv" | "tta"
                ))
                .all(|entry| entry.enabled));
            assert!(data
                .switches
                .iter()
                .filter(|entry| matches!(
                    entry.format.as_str(),
                    "mka" | "ac3" | "eac3" | "dts" | "dtshd"
                ))
                .all(|entry| !entry.enabled));
        } else {
            assert!(data.switches.is_empty());
        }
    }

    #[test]
    fn filter_open_paths_feature_gates_pro_playback_formats() {
        let _guard = crate::format_switches::test_support::lock_default();
        let test_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("open-path-tests");
        std::fs::create_dir_all(&test_root).unwrap();
        let dir = tempfile::Builder::new().tempdir_in(&test_root).unwrap();
        let mut args = Vec::new();
        for name in [
            "song.wma",
            "song.APE",
            "song.TAK",
            "song.MPC",
            "song.wv",
            "song.tta",
            "song.mka",
            "song.ac3",
            "song.eac3",
            "song.dts",
            "song.dtshd",
        ] {
            let path = dir.path().join(name);
            std::fs::write(&path, b"x").unwrap();
            args.push(path.to_string_lossy().to_string());
        }

        let filtered = filter_open_paths(args, Some(dir.path()));
        if cfg!(feature = "pro-formats") {
            assert_eq!(filtered.len(), 6, "mka and raw streams stay off by default");
        } else {
            assert!(filtered.is_empty());
        }
    }

    #[test]
    fn pending_open_files_deduplicates_and_drains() {
        let state = PendingOpenFiles::default();
        state.push(vec!["/a.mp3".into(), "/b.flac".into()]);
        state.push(vec!["/a.mp3".into(), "/c.wav".into()]);
        assert_eq!(state.take(), vec!["/a.mp3", "/b.flac", "/c.wav"]);
        assert!(state.take().is_empty());
    }

    /// 构造一个带 ReplayGain 标签的最小 WAV 文件（1 个静音采样）。
    fn write_tagged_wav(path: &Path, track_gain: &str) {
        use lofty::file::{AudioFile, TaggedFileExt};
        let mut wav = Vec::new();
        let data_len = 2u32;
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&(36 + data_len).to_le_bytes());
        wav.extend_from_slice(b"WAVE");
        wav.extend_from_slice(b"fmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&44_100u32.to_le_bytes());
        wav.extend_from_slice(&(44_100u32 * 2).to_le_bytes());
        wav.extend_from_slice(&2u16.to_le_bytes());
        wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&data_len.to_le_bytes());
        wav.extend_from_slice(&[0u8; 2]);
        std::fs::write(path, wav).unwrap();

        let mut tagged = lofty::read_from_path(path).unwrap();
        let mut tag = lofty::tag::Tag::new(lofty::tag::TagType::Id3v2);
        assert!(tag.insert_text(
            lofty::tag::ItemKey::ReplayGainTrackGain,
            track_gain.to_string()
        ));
        tagged.insert_tag(tag);
        tagged
            .save_to_path(path, lofty::config::WriteOptions::default())
            .unwrap();
    }

    #[tokio::test]
    async fn gapless_gain_reads_decrypted_playback_path_not_encrypted_source() {
        let test_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("gapless-gain-tests");
        std::fs::create_dir_all(&test_root).unwrap();
        let dir = tempfile::Builder::new().tempdir_in(&test_root).unwrap();
        // 原始加密源路径（无 ReplayGain 标签）与解密后的可播放文件（带标签）
        let encrypted_source = dir.path().join("song.ncm");
        let playback_path = dir.path().join("song.wav");
        std::fs::write(&encrypted_source, b"not a real ncm container").unwrap();
        write_tagged_wav(&playback_path, "-6.5 dB");

        assert_eq!(
            replay_gain::read_replay_gain_db(
                &encrypted_source.to_string_lossy(),
                ReplayGainMode::Track
            ),
            None
        );
        assert_eq!(
            read_gapless_gain_db(&encrypted_source, ReplayGainMode::Track).await,
            0.0
        );
        let gain = read_gapless_gain_db(&playback_path, ReplayGainMode::Track).await;
        assert!((gain + 6.5).abs() < 1e-9, "unexpected gain: {gain}");
        assert_eq!(
            read_gapless_gain_db(&playback_path, ReplayGainMode::Off).await,
            0.0
        );
    }
}
