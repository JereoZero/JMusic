use std::sync::{
    atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering},
    Arc,
};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock};
use tracing::{debug, info, warn};

use crate::constants::PROGRESS_EMIT_INTERVAL_MS;
use crate::dsd_decoder::{DsdDecoder, DsdDecoderError};
use crate::replay_gain::{self, ReplayGainMode};
use kira::{
    backend::cpal::CpalBackendSettings,
    sound::streaming::{Decoder as KiraDecoder, StreamingSoundData, StreamingSoundHandle},
    sound::PlaybackState as KiraPlaybackState,
    AudioManager, AudioManagerSettings, Decibels, DefaultBackend, StartTime, Tween,
};

/// 距离当前歌曲结束还剩多少秒时把已预解码的下一首排入 kira 队列。
const GAPLESS_SCHEDULE_LEAD_SECS: f64 = 0.8;

/// 日志中只暴露文件名，避免完整路径（含用户名）被用户复制到反馈渠道。
fn file_name_for_log(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "<unknown>".to_string())
}

/// 线性音量 (0.0-1.0) 转换为 kira Decibels。
fn amplitude_to_decibels(amplitude: f32) -> Decibels {
    if amplitude <= 0.0 {
        Decibels::SILENCE
    } else {
        Decibels(20.0 * amplitude.log10())
    }
}

/// 用户音量 × ReplayGain 线性增益；限制到 [0, 4]（最多 +12 dB）。
fn effective_volume(volume: f32, gain_db: f64) -> f32 {
    let base = volume.clamp(0.0, 1.0) as f64;
    if base <= 0.0 {
        return 0.0;
    }
    let gain = replay_gain::clamp_gain_db(gain_db);
    let linear = base * 10f64.powf(gain / 20.0);
    linear.clamp(0.0, 4.0) as f32
}

fn effective_decibels(volume: f32, gain_db: f64) -> Decibels {
    amplitude_to_decibels(effective_volume(volume, gain_db))
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PlaybackState {
    Playing,
    Paused,
    Stopped,
}

#[derive(Debug, Clone)]
pub struct PlayerState {
    pub state: PlaybackState,
    pub volume: f32,
    pub position: f64,
    pub duration: Option<f64>,
}

/// 预解码完成、等待排入队列的下一首。
struct PreparedNext {
    source_path: String,
    playback_path: String,
    sound: StreamingSoundData<DsdDecoderError>,
    duration: Option<f64>,
    gain_db: f64,
}

/// 已按剩余时长延迟启动的下一首（已交给 kira，当前曲目结束后会无缝接上）。
struct ScheduledNext {
    source_path: String,
    playback_path: String,
    handle: StreamingSoundHandle<DsdDecoderError>,
    duration: Option<f64>,
    gain_db: f64,
}

#[derive(Default)]
struct GaplessState {
    /// 前端最近一次 prepare 的序号（单调递增；旧请求丢弃）
    request_seq: u64,
    prepared: Option<PreparedNext>,
    scheduled: Option<ScheduledNext>,
    /// 当前曲目的 ReplayGain（dB）
    current_gain_db: f64,
    /// 当前曲目实际播放路径（用于切换 ReplayGain 模式时重读标签）
    current_playback_path: Option<String>,
}

impl GaplessState {
    fn stop_scheduled(&mut self) {
        if let Some(mut scheduled) = self.scheduled.take() {
            scheduled.handle.stop(Tween::default());
        }
    }

    /// 作废预解码/已调度下一首并推进 epoch；保留当前曲目的增益与播放路径。
    ///
    /// 用于 seek/ReplayGain 选项刷新/切设备提交等「当前曲目不变、只清下一首计划」
    /// 的场景（S6-08/S6-13）：这些路径不能在清计划时把 current_gain_db 重置为 0，
    /// 否则后续 set_volume 会用错误增益计算当前曲目音量。
    fn clear_pending(&mut self, gapless_epoch: &AtomicU64) {
        gapless_epoch.fetch_add(1, Ordering::AcqRel);
        self.stop_scheduled();
        self.prepared = None;
        self.request_seq = 0;
    }

    /// 普通播放切到新曲 / stop 清理全部衔接状态并重置当前曲目增益与路径（S6-08）。
    fn reset_for_track(
        &mut self,
        gapless_epoch: &AtomicU64,
        playback_path: Option<String>,
        gain_db: f64,
    ) {
        self.clear_pending(gapless_epoch);
        self.current_gain_db = gain_db;
        self.current_playback_path = playback_path;
    }

    /// gapless 已调度下一首提升为当前曲目：继承下一首自己的增益与路径，
    /// 不能沿用上一首的 ReplayGain（S6-08）。
    fn apply_promoted_track(&mut self, playback_path: String, gain_db: f64) {
        self.current_gain_db = gain_db;
        self.current_playback_path = Some(playback_path);
        self.prepared = None;
    }
}

/// play 提交点的去向判定（纯结果，便于在无音频设备的单测中驱动状态机）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PlayCommit {
    /// 正常提交为播放中。
    Play,
    /// 暂停意图胜出：句柄已创建但立即暂停，最终落定为 Paused，可 resume。
    Paused,
    /// 请求已被后续 play / stop 取代，丢弃本次提交（不保留新句柄）。
    Abort,
}

/// play 与 pause 之间的竞态判定状态机：
///
/// - `generation`：play / stop 递增，用于作废 decoder 创建期间过期的 play 请求；
/// - `pause_pending`：play 加载 / 解码期间收到 pause 时登记暂停意图，commit 时按
///   Paused 落定，避免在途 play 完成后把状态覆盖回 Playing（#213）；
/// - `play_in_flight`：当前代数是否仍有 play 请求未完成提交/失败回滚。pause 在
///   handle 为 None 且 state 已是 Stopped（首次播放）时，靠它判断是否需要登记
///   暂停意图；输出设备切换也只清除 idle 时的遗留暂停位（S6-07）。
///
/// 三个字段打包在同一个 `AtomicU64` 里（高 62 位代数、bit1 在途标记、bit0 暂停
/// 意图），这样「作废当前代数的等待中 play 并清暂停/在途位」可以由一次 CAS
/// 原子完成，不会误清后来新 play / pause 登记的状态（#213 遗留，S6-05/S6-07）。
const PAUSE_PENDING_BIT: u64 = 1;
const PLAY_IN_FLIGHT_BIT: u64 = 2;
const GENERATION_STEP: u64 = 4;
const GENERATION_SHIFT: u32 = 2;

#[derive(Default)]
struct PlayIntent {
    packed: AtomicU64,
}

impl PlayIntent {
    /// 新的主动播放请求：领取新代数，标记在途，并清除上一轮遗留的暂停意图
    /// （用户明确选择播放，覆盖此前的暂停意图）。
    fn begin_play(&self) -> u64 {
        let previous = self
            .packed
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |value| {
                Some(
                    ((value & !PAUSE_PENDING_BIT) | PLAY_IN_FLIGHT_BIT)
                        .wrapping_add(GENERATION_STEP),
                )
            })
            .expect("update closure always returns Some");
        (previous >> GENERATION_SHIFT) + 1
    }

    /// 在加载/旧 handle 仍在时收到 pause：登记暂停意图，等待在途 play 提交时按
    /// Paused 落定。
    fn request_pause(&self) {
        self.packed.fetch_or(PAUSE_PENDING_BIT, Ordering::Release);
    }

    /// 暂停意图已被消费或被明确操作清除。
    fn clear_pause(&self) {
        self.packed.fetch_and(!PAUSE_PENDING_BIT, Ordering::Release);
    }

    /// 仅在无在途 play 时清除遗留暂停意图。输出设备切换用：在途 play 的暂停意图
    /// 属于新曲，不能被切设备流程误清（S6-07）。
    fn clear_pause_if_idle(&self) {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if current & PLAY_IN_FLIGHT_BIT != 0 {
                return;
            }
            let next = current & !PAUSE_PENDING_BIT;
            if next == current {
                return;
            }
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return,
                Err(actual) => current = actual,
            }
        }
    }

    fn is_in_flight(&self) -> bool {
        self.packed.load(Ordering::Acquire) & PLAY_IN_FLIGHT_BIT != 0
    }

    /// stop / 终态操作：作废所有在途 play 并清除暂停意图与在途标记。
    fn supersede(&self) {
        let _ = self
            .packed
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |value| {
                Some(
                    (value & !(PAUSE_PENDING_BIT | PLAY_IN_FLIGHT_BIT))
                        .wrapping_add(GENERATION_STEP),
                )
            });
    }

    /// 提交前失败（解码失败 / join 失败 / 输出设备不可用等）时清理本请求的暂停
    /// 意图与在途标记。
    ///
    /// 只清理**仍然属于该代数**的状态：若期间已有新 play 或 stop 推进代数，
    /// 必须不碰新代数的状态，避免旧请求迟到返回时把新请求刚登记的状态抹掉。
    fn abort_inflight(&self, generation: u64) {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if (current >> GENERATION_SHIFT) != generation {
                return;
            }
            let next = current & !(PAUSE_PENDING_BIT | PLAY_IN_FLIGHT_BIT);
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return,
                Err(actual) => current = actual,
            }
        }
    }

    /// Play 提交：原子确认代数未过期并清除在途标记；代数已过期返回 false。
    fn finish_play(&self, generation: u64) -> bool {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if (current >> GENERATION_SHIFT) != generation {
                return false;
            }
            let next = current & !PLAY_IN_FLIGHT_BIT;
            if next == current {
                return true;
            }
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return true,
                Err(actual) => current = actual,
            }
        }
    }

    /// Paused 提交：原子确认代数未过期，并同时消费暂停意图与在途标记；
    /// 代数已过期返回 false。不能拆成 superseded + clear_pause 两步，
    /// 否则新 play 在这两步之间登记的暂停意图会被旧请求误清（S6-07）。
    fn consume_paused(&self, generation: u64) -> bool {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if (current >> GENERATION_SHIFT) != generation {
                return false;
            }
            let next = current & !(PAUSE_PENDING_BIT | PLAY_IN_FLIGHT_BIT);
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return true,
                Err(actual) => current = actual,
            }
        }
    }

    /// 在途 play 期间收到 resume：原子清除暂停意图（不结束在途标记），让 play
    /// 继续按 Play 提交。没有在途 play 时返回 false，交由稳定态逻辑处理。
    fn resume_inflight(&self) -> bool {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if current & PLAY_IN_FLIGHT_BIT == 0 {
                return false;
            }
            let next = current & !PAUSE_PENDING_BIT;
            if next == current {
                return true;
            }
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return true,
                Err(actual) => current = actual,
            }
        }
    }

    fn generation(&self) -> u64 {
        self.packed.load(Ordering::Acquire) >> GENERATION_SHIFT
    }

    fn superseded(&self, generation: u64) -> bool {
        self.generation() != generation
    }

    /// 提交点判定：代数不符 → Abort；否则按暂停意图决定 Play / Paused。
    fn commit_decision(&self, generation: u64) -> PlayCommit {
        let value = self.packed.load(Ordering::Acquire);
        decide_play_commit(
            value >> GENERATION_SHIFT,
            generation,
            value & PAUSE_PENDING_BIT != 0,
        )
    }
}

/// 纯函数判定：代数不符时暂停意图也不生效（请求已被取代）。
fn decide_play_commit(generation: u64, request_generation: u64, pause_pending: bool) -> PlayCommit {
    if generation != request_generation {
        PlayCommit::Abort
    } else if pause_pending {
        PlayCommit::Paused
    } else {
        PlayCommit::Play
    }
}

/// prepare_next_track 的判定结果（纯判定，便于单测；不含 kira 句柄）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GaplessPrepareAction {
    /// 登记新 prepared；登记前撤销旧 scheduled（#214）。
    RegisterNew,
    /// 队列无下一首：清空 prepared 与 scheduled。
    ClearAll,
    /// 过期 epoch/seq、gapless 关闭或缺少播放路径：忽略，不动现有 scheduled/prepared。
    Ignore,
}

/// 纯函数判定：与 `prepare_next_track` 的过期忽略/清空/登记规则保持一致。
fn decide_gapless_prepare(
    epoch: u64,
    current_epoch: u64,
    request_seq: u64,
    current_seq: u64,
    gapless_enabled: bool,
    has_next: bool,
) -> GaplessPrepareAction {
    if epoch != current_epoch {
        return GaplessPrepareAction::Ignore;
    }
    if !has_next {
        return GaplessPrepareAction::ClearAll;
    }
    if !gapless_enabled || request_seq < current_seq {
        return GaplessPrepareAction::Ignore;
    }
    GaplessPrepareAction::RegisterNew
}

pub struct AudioPlayer {
    /// 音频后端管理器；启动时没有可用音频设备时为 None（应用仍可正常打开，
    /// 首次播放或切换设备时再尝试初始化默认输出，避免无声卡 / 蓝牙未连接时启动崩溃）。
    manager: Arc<Mutex<Option<AudioManager<DefaultBackend>>>>,
    handle: Arc<Mutex<Option<StreamingSoundHandle<DsdDecoderError>>>>,
    state: Arc<RwLock<PlayerState>>,
    app_handle: AppHandle,
    /// 进度轮询 task，AudioPlayer drop 时 abort 以避免泄漏
    progress_task: tauri::async_runtime::JoinHandle<()>,
    /// 串行化 play 操作，防止快速切歌时并发 play 导致旧音轨泄漏
    play_lock: Arc<Mutex<()>>,
    /// play / stop 代数与暂停意图状态机，用于作废过期请求并让暂停意图胜出（#213）。
    play_intent: Arc<PlayIntent>,
    gapless: Arc<Mutex<GaplessState>>,
    gapless_enabled: Arc<AtomicBool>,
    replay_gain_mode: Arc<AtomicU8>,
    /// 曲目/队列代数：切歌、停止、seek、切设备、切设置后递增，用于丢弃过期的 prepare 请求。
    gapless_epoch: Arc<AtomicU64>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct OutputDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

fn resolve_output_device(device_id: Option<&str>) -> Result<Option<cpal::Device>, String> {
    use cpal::traits::{DeviceTrait, HostTrait};
    let Some(id_str) = device_id.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let host = cpal::default_host();
    let parsed: cpal::DeviceId = id_str
        .parse()
        .map_err(|e| format!("音频输出设备 ID 无效: {e}"))?;
    let device = host
        .device_by_id(&parsed)
        .ok_or_else(|| "找不到所选音频输出设备（可能已拔出）".to_string())?;
    // 提前确认该设备能作为输出打开
    device
        .default_output_config()
        .map_err(|e| format!("音频输出设备不可用: {e}"))?;
    Ok(Some(device))
}

fn build_audio_manager(
    device: Option<cpal::Device>,
) -> Result<AudioManager<DefaultBackend>, String> {
    let settings = AudioManagerSettings::<DefaultBackend> {
        backend_settings: CpalBackendSettings {
            device,
            config: None,
        },
        ..Default::default()
    };
    AudioManager::<DefaultBackend>::new(settings).map_err(|e| format!("初始化音频输出失败: {e}"))
}

/// 列出当前系统可用的音频输出设备。
pub fn list_output_devices() -> Result<Vec<OutputDeviceInfo>, String> {
    use cpal::traits::{DeviceTrait, HostTrait};
    let host = cpal::default_host();
    let default_id = host
        .default_output_device()
        .and_then(|d| d.id().ok())
        .map(|id| id.to_string());
    let devices = host
        .output_devices()
        .map_err(|e| format!("枚举音频输出设备失败: {e}"))?;
    let mut result = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for device in devices {
        let Ok(id) = device.id() else {
            continue;
        };
        let id = id.to_string();
        if !seen.insert(id.clone()) {
            continue;
        }
        let name = device
            .description()
            .map(|d| d.name().to_string())
            .unwrap_or_else(|_| "未知音频设备".to_string());
        let is_default = default_id.as_deref() == Some(id.as_str());
        result.push(OutputDeviceInfo {
            id,
            name,
            is_default,
        });
    }
    Ok(result)
}

impl AudioPlayer {
    pub fn new(
        app_handle: AppHandle,
        output_device: Option<String>,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let device = resolve_output_device(output_device.as_deref())
            .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
        let manager =
            build_audio_manager(device).map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
        Ok(Self::with_manager(app_handle, Some(manager)))
    }

    /// 无音频设备时仍创建可用的播放器外壳：所有控制命令正常返回，首次播放时再懒初始化。
    fn without_audio_device(app_handle: AppHandle) -> Self {
        Self::with_manager(app_handle, None)
    }

    fn with_manager(app_handle: AppHandle, manager: Option<AudioManager<DefaultBackend>>) -> Self {
        let manager = Arc::new(Mutex::new(manager));
        let state = Arc::new(RwLock::new(PlayerState {
            state: PlaybackState::Stopped,
            volume: 0.8,
            position: 0.0,
            duration: None,
        }));
        let handle = Arc::new(Mutex::new(None));
        let gapless = Arc::new(Mutex::new(GaplessState::default()));
        let gapless_enabled = Arc::new(AtomicBool::new(true));
        let replay_gain_mode = Arc::new(AtomicU8::new(ReplayGainMode::Off.to_u8()));
        let gapless_epoch = Arc::new(AtomicU64::new(0));
        let play_intent = Arc::new(PlayIntent::default());

        // 启动进度轮询 task：检测播放完成 + 定期 emit playback_progress + gapless 调度/衔接
        let progress_task = Self::start_progress_loop(
            handle.clone(),
            state.clone(),
            app_handle.clone(),
            gapless.clone(),
            manager.clone(),
            gapless_enabled.clone(),
            gapless_epoch.clone(),
        );

        info!("Audio player initialized (kira backend)");
        Self {
            manager,
            handle,
            state,
            app_handle,
            progress_task,
            play_lock: Arc::new(Mutex::new(())),
            play_intent,
            gapless,
            gapless_enabled,
            replay_gain_mode,
            gapless_epoch,
        }
    }

    pub fn gapless_epoch(&self) -> u64 {
        self.gapless_epoch.load(Ordering::Acquire)
    }

    pub fn replay_gain_mode(&self) -> ReplayGainMode {
        ReplayGainMode::from_u8(self.replay_gain_mode.load(Ordering::Acquire))
    }

    #[allow(clippy::too_many_arguments)]
    fn start_progress_loop(
        handle: Arc<Mutex<Option<StreamingSoundHandle<DsdDecoderError>>>>,
        state: Arc<RwLock<PlayerState>>,
        app_handle: AppHandle,
        gapless: Arc<Mutex<GaplessState>>,
        manager: Arc<Mutex<Option<AudioManager<DefaultBackend>>>>,
        gapless_enabled: Arc<AtomicBool>,
        gapless_epoch: Arc<AtomicU64>,
    ) -> tauri::async_runtime::JoinHandle<()> {
        // 用 tauri::async_runtime::spawn 而非 tokio::spawn：
        // AudioPlayer::new 在 Tauri setup 闭包中调用，此时主线程不在 Tokio runtime 上下文，
        // tokio::spawn 会 panic；tauri::async_runtime 内部使用 Tauri 管理的 Tokio runtime
        tauri::async_runtime::spawn(async move {
            let mut last_emit = tokio::time::Instant::now();
            // H1 优化：轮询间隔与 emit 间隔(250ms)对齐，减少 80% 空轮询加锁
            let poll_interval = Duration::from_millis(200);
            // 空闲时(handle=None)用更长间隔，减少后台 CPU 占用
            let idle_interval = Duration::from_secs(1);

            loop {
                tokio::time::sleep(poll_interval).await;

                let mut handle_guard = handle.lock().await;
                let Some(sound_handle) = handle_guard.as_ref() else {
                    drop(handle_guard);
                    tokio::time::sleep(idle_interval).await;
                    continue;
                };

                let kira_state = sound_handle.state();

                // 播放完成检测
                if kira_state == KiraPlaybackState::Stopped {
                    // 若已调度下一首（gapless），直接无缝切换为当前 handle
                    let promoted = {
                        let mut g = gapless.lock().await;
                        g.scheduled.take().map(|scheduled| {
                            let ScheduledNext {
                                source_path,
                                playback_path,
                                handle,
                                duration,
                                gain_db,
                            } = scheduled;
                            g.apply_promoted_track(playback_path, gain_db);
                            (handle, source_path, duration)
                        })
                    };
                    if let Some((next_handle, source_path, duration)) = promoted {
                        *handle_guard = Some(next_handle);
                        drop(handle_guard);
                        gapless_epoch.fetch_add(1, Ordering::AcqRel);
                        {
                            let mut st = state.write().await;
                            st.state = PlaybackState::Playing;
                            st.position = 0.0;
                            st.duration = duration;
                        }
                        let _ = app_handle.emit(
                            "gapless_advanced",
                            serde_json::json!({
                                "path": source_path,
                                "duration": duration.unwrap_or(0.0)
                            }),
                        );
                        let _ = app_handle.emit(
                            "playback_progress",
                            serde_json::json!({
                                "position": 0.0,
                                "duration": duration.unwrap_or(0.0)
                            }),
                        );
                        info!("Gapless advanced to next track");
                        continue;
                    }

                    let finished_duration = state.read().await.duration;
                    *handle_guard = None;

                    // 持有 handle 锁直到 state 更新完成，防止 play() 在此期间插入并覆写 state
                    {
                        let mut st = state.write().await;
                        st.state = PlaybackState::Stopped;
                        st.position = 0.0;
                        st.duration = None;
                    }
                    drop(handle_guard);

                    if let Err(e) = app_handle.emit(
                        "track_finished",
                        serde_json::json!({
                            "duration": finished_duration.unwrap_or(0.0)
                        }),
                    ) {
                        debug!("Failed to emit track_finished: {}", e);
                    }
                    info!("Track finished (duration: {:?})", finished_duration);
                    continue;
                }

                // Gapless 调度：播放中且接近结尾时，把预解码好的下一首按剩余时长延迟启动
                if kira_state == KiraPlaybackState::Playing
                    && gapless_enabled.load(Ordering::Acquire)
                {
                    let position = sound_handle.position();
                    let duration = state.read().await.duration;
                    if let Some(duration) = duration.filter(|d| *d > 0.0) {
                        let remaining = duration - position;
                        if remaining <= GAPLESS_SCHEDULE_LEAD_SECS {
                            let mut g = gapless.lock().await;
                            if g.scheduled.is_none() && g.prepared.is_some() {
                                let prepared = g.prepared.take().expect("checked is_some");
                                let delay = Duration::from_secs_f64(remaining.max(0.0));
                                let sound = prepared.sound.start_time(StartTime::Delayed(delay));
                                let volume = state.read().await.volume;
                                let mut mgr_guard = manager.lock().await;
                                if let Some(mgr) = mgr_guard.as_mut() {
                                    match mgr.play(sound) {
                                        Ok(mut next_handle) => {
                                            next_handle.set_volume(
                                                effective_decibels(volume, prepared.gain_db),
                                                Tween::default(),
                                            );
                                            g.scheduled = Some(ScheduledNext {
                                                source_path: prepared.source_path,
                                                playback_path: prepared.playback_path,
                                                handle: next_handle,
                                                duration: prepared.duration,
                                                gain_db: prepared.gain_db,
                                            });
                                            debug!(
                                                "Gapless next track scheduled (delay {:.3}s)",
                                                delay.as_secs_f64()
                                            );
                                        }
                                        Err(e) => {
                                            warn!("Failed to schedule gapless next track: {e}");
                                        }
                                    }
                                } else {
                                    warn!("Gapless scheduling skipped: no audio output manager");
                                }
                            }
                        }
                    }
                }

                // 定期 emit 进度
                if last_emit.elapsed().as_millis() >= PROGRESS_EMIT_INTERVAL_MS as u128 {
                    last_emit = tokio::time::Instant::now();
                    let position = sound_handle.position();

                    {
                        let mut st = state.write().await;
                        st.position = position;
                    }

                    let duration = state.read().await.duration;
                    if let Err(e) = app_handle.emit(
                        "playback_progress",
                        serde_json::json!({
                            "position": position,
                            "duration": duration.unwrap_or(0.0)
                        }),
                    ) {
                        debug!("Failed to emit playback_progress: {}", e);
                    }
                }
            }
        })
    }

    pub async fn play(&self, path: &str) -> Result<(), String> {
        self.play_with_pause_probe(path, || false).await
    }

    /// 播放新曲，并在领取代数后、等待 play_lock 前同步询问是否应以暂停态启动。
    ///
    /// S6-10：命令层解密期间收到 pause 时，把「取出准备态暂停位」的闭包传进来；
    /// `begin_play()` 先置在途标记，再调用闭包，随后如为暂停立即登记暂停意图。
    /// 这样 pause_song 无论在闭包前/后到达都有落点：之前置准备位由闭包消费，
    /// 之后看到在途标记由 `pause()` 登记暂停（与 S6-07 衔接），不存在
    /// “已取出暂停位但 play 尚未开始”的丢暂停窗口。句柄创建后保持暂停，可 resume。
    pub(crate) async fn play_with_pause_probe<F>(
        &self,
        path: &str,
        take_start_paused: F,
    ) -> Result<(), String>
    where
        F: FnOnce() -> bool + Send,
    {
        let request_generation = self.play_intent.begin_play();
        if take_start_paused() {
            // 同步登记，必须在第一个 await（play_lock）之前完成，避免解码/等待期间
            // 的 pause/resume 语义与提交判定脱节。
            self.play_intent.request_pause();
        }

        // 串行化 play 操作，防止快速切歌时并发 play 导致旧音轨泄漏
        let _guard = self.play_lock.lock().await;

        // 在阻塞线程中创建 decoder（文件 I/O + symphonia probe），同时读取 ReplayGain 标签
        let path_owned = path.to_string();
        let gain_mode = self.replay_gain_mode();
        let decoded = tokio::task::spawn_blocking(move || {
            let decoder = DsdDecoder::new(&path_owned).map_err(|e| e.to_string())?;
            let gain = if gain_mode == ReplayGainMode::Off {
                0.0
            } else {
                replay_gain::read_replay_gain_db(&path_owned, gain_mode).unwrap_or(0.0)
            };
            Ok::<_, String>((decoder, gain))
        })
        .await;
        let (decoder, gain_db) = match decoded {
            Ok(Ok(value)) => value,
            Ok(Err(error)) => {
                // 解码失败发生在提交判定前：消费本请求可能登记的暂停意图，
                // 避免 pause_pending 残留到后续流程（S6-05）。
                self.play_intent.abort_inflight(request_generation);
                self.revert_deferred_state_if_no_handle().await;
                return Err(error);
            }
            Err(error) => {
                self.play_intent.abort_inflight(request_generation);
                self.revert_deferred_state_if_no_handle().await;
                return Err(format!("Join error: {}", error));
            }
        };

        let sample_rate = decoder.sample_rate();
        let num_frames = decoder.num_frames();
        let duration = if sample_rate > 0 {
            Some(num_frames as f64 / sample_rate as f64)
        } else {
            None
        };

        let sound_data = StreamingSoundData::from_decoder(decoder);

        if self.play_intent.commit_decision(request_generation) == PlayCommit::Abort {
            info!(
                "Play request superseded before audio start: {}",
                file_name_for_log(path)
            );
            return Err("Play request superseded".to_string());
        }

        // 停止当前播放
        let mut handle_guard = self.handle.lock().await;
        if self.play_intent.commit_decision(request_generation) == PlayCommit::Abort {
            info!(
                "Play request cancelled before replacing handle: {}",
                file_name_for_log(path)
            );
            return Err("Play request cancelled".to_string());
        }
        // 在持有 handle 锁内读取音量：set_volume 也是先拿 handle 锁再写 state。
        // 若在锁外读取，并发 set_volume 可能落在「读取音量」与「写入新 handle」之间，
        // 导致新音轨仍以旧音量开始播放（UI 显示的音量与实际输出不一致）。
        let volume = self.state.read().await.volume;
        if let Some(ref mut h) = *handle_guard {
            h.stop(Tween::default());
        }
        *handle_guard = None;

        // 清理 gapless 计划（旧曲目的预解码/已调度下一首全部作废）并写入新曲增益
        {
            let mut g = self.gapless.lock().await;
            g.reset_for_track(&self.gapless_epoch, Some(path.to_string()), gain_db);
        }

        // 播放新音轨：启动时没有音频设备（声卡驱动未就绪 / 蓝牙耳机未连接）则懒初始化默认输出
        let mut manager_guard = self.manager.lock().await;
        if manager_guard.is_none() {
            let built = tokio::task::spawn_blocking(|| {
                resolve_output_device(None).and_then(build_audio_manager)
            })
            .await
            .unwrap_or_else(|e| Err(format!("音频设备初始化任务失败: {e}")));
            match built {
                Ok(manager) => *manager_guard = Some(manager),
                Err(msg) => {
                    self.play_intent.abort_inflight(request_generation);
                    drop(manager_guard);
                    drop(handle_guard);
                    {
                        let mut st = self.state.write().await;
                        st.state = PlaybackState::Stopped;
                        st.position = 0.0;
                        st.duration = None;
                    }
                    let _ = self.app_handle.emit(
                        "playback_error",
                        serde_json::json!({ "error": msg.clone() }),
                    );
                    return Err(msg);
                }
            }
        }
        if self.play_intent.commit_decision(request_generation) == PlayCommit::Abort {
            info!(
                "Play request cancelled before manager play: {}",
                file_name_for_log(path)
            );
            return Err("Play request cancelled".to_string());
        }
        let play_result = match manager_guard.as_mut() {
            Some(manager) => manager.play(sound_data),
            None => {
                self.play_intent.abort_inflight(request_generation);
                drop(manager_guard);
                drop(handle_guard);
                self.revert_deferred_state_if_no_handle().await;
                return Err("音频输出设备不可用".to_string());
            }
        };
        let mut new_handle = match play_result {
            Ok(handle) => handle,
            Err(e) => {
                self.play_intent.abort_inflight(request_generation);
                let msg = e.to_string();
                // manager.play() 失败：上面已把 handle 清空，但 state 仍停留在上一首的
                // Playing/Paused。必须显式回滚到终态 Stopped 并清空 position/duration，
                // 否则界面会残留「播放中」、进度条冻结，且 handle=None 会让进度轮询进入
                // idle 而永不自我纠正。Stopped 与 stop() / 自然结束(progress_loop) 的终态
                // 一致，前端据此停止计时器并清空播放态。
                // 播放失败可能意味着原输出设备已断开（拔耳机 / 蓝牙掉线）：丢弃旧后端，
                // 下次播放自动重新打开系统默认设备，避免此后一直播放失败。
                *manager_guard = None;
                drop(manager_guard);
                drop(handle_guard);
                {
                    let mut st = self.state.write().await;
                    st.state = PlaybackState::Stopped;
                    st.position = 0.0;
                    st.duration = None;
                }
                // 广播播放失败，让前端立即停止计时器/清掉播放态
                // （payload 结构与 resume() 的 playback_error 保持一致）。
                if let Err(emit_err) = self.app_handle.emit(
                    "playback_error",
                    serde_json::json!({ "error": msg.clone() }),
                ) {
                    warn!("Failed to emit playback_error: {}", emit_err);
                }
                return Err(msg);
            }
        };

        // 立即设置音量（play 与 set_volume 之间无 await，窗口为亚微秒级）
        new_handle.set_volume(effective_decibels(volume, gain_db), Tween::default());

        let commit = self.play_intent.commit_decision(request_generation);
        if commit == PlayCommit::Paused {
            // 暂停意图胜出（#213）：新句柄先暂停再登记，不开始出声，
            // 最终落定为 Paused 且保留句柄，可直接 resume。
            new_handle.pause(Tween::default());
        }
        *handle_guard = Some(new_handle);
        drop(manager_guard);

        // 提交判定与 state 落盘期间继续持有 handle 锁（S6-07）：否则 seek /
        // resume / pause 可能插进「新 handle 已登记但 state 仍属于上一首」的窗口，
        // 出现 seek 位置被旧请求写回 0、resume 被随后写入的 Paused 覆盖等问题。
        match commit {
            PlayCommit::Abort => {
                if let Some(ref mut h) = *handle_guard {
                    h.stop(Tween::default());
                }
                *handle_guard = None;
                drop(handle_guard);
                info!(
                    "Play request cancelled before state update: {}",
                    file_name_for_log(path)
                );
                Err("Play request cancelled".to_string())
            }
            PlayCommit::Paused => {
                // 原子核对代数并同时消费暂停意图/在途标记：新 play 若已抢先在
                // 本请求提交前登记了自己的暂停意图，这里不能误清（S6-07）。
                if !self.play_intent.consume_paused(request_generation) {
                    if let Some(ref mut h) = *handle_guard {
                        h.stop(Tween::default());
                    }
                    *handle_guard = None;
                    drop(handle_guard);
                    info!(
                        "Play request cancelled before paused state update: {}",
                        file_name_for_log(path)
                    );
                    return Err("Play request cancelled".to_string());
                }
                {
                    let mut st = self.state.write().await;
                    st.state = PlaybackState::Paused;
                    st.position = 0.0;
                    st.duration = duration;
                }
                drop(handle_guard);
                info!(
                    "Play committed as paused: {} (duration: {:?}s, replay_gain: {:.2}dB)",
                    file_name_for_log(path),
                    duration,
                    gain_db
                );
                // 与 Play 分支保持一致的初始进度事件序列
                if let Err(e) = self.app_handle.emit(
                    "playback_progress",
                    serde_json::json!({
                        "position": 0.0,
                        "duration": duration.unwrap_or(0.0)
                    }),
                ) {
                    debug!("Failed to emit playback_progress: {}", e);
                }
                Ok(())
            }
            PlayCommit::Play => {
                // 原子核对代数并清除在途标记；若 stop / 新 play 已在提交前推进
                // 代数，丢弃本次句柄，避免短暂覆盖新请求的状态（S6-07）。
                if !self.play_intent.finish_play(request_generation) {
                    if let Some(ref mut h) = *handle_guard {
                        h.stop(Tween::default());
                    }
                    *handle_guard = None;
                    drop(handle_guard);
                    info!(
                        "Play request cancelled before playing state update: {}",
                        file_name_for_log(path)
                    );
                    return Err("Play request cancelled".to_string());
                }
                {
                    let mut st = self.state.write().await;
                    st.state = PlaybackState::Playing;
                    st.position = 0.0;
                    st.duration = duration;
                }
                drop(handle_guard);

                info!(
                    "Playing: {} (duration: {:?}s, replay_gain: {:.2}dB)",
                    file_name_for_log(path),
                    duration,
                    gain_db
                );

                // emit 初始进度
                if let Err(e) = self.app_handle.emit(
                    "playback_progress",
                    serde_json::json!({
                        "position": 0.0,
                        "duration": duration.unwrap_or(0.0)
                    }),
                ) {
                    debug!("Failed to emit playback_progress: {}", e);
                }

                Ok(())
            }
        }
    }

    /// 在途 play 在登记新 handle 之前失败时，若 state 曾被延迟 pause/resume 写成
    /// Paused/Playing 而当前仍无句柄，则回滚到 Stopped，避免留下无法 resume 的幽灵态。
    async fn revert_deferred_state_if_no_handle(&self) {
        let handle_guard = self.handle.lock().await;
        if handle_guard.is_none() {
            let mut st = self.state.write().await;
            if st.state != PlaybackState::Stopped {
                st.state = PlaybackState::Stopped;
                st.position = 0.0;
                st.duration = None;
            }
        }
    }

    pub async fn pause(&self) -> Result<(), String> {
        let mut handle_guard = self.handle.lock().await;
        if let Some(ref mut h) = *handle_guard {
            // #213 延伸（S6-07）：在途 play 解码新曲时旧 handle 仍然存在。
            // 此处的 pause 可能是针对新曲加载的暂停请求，必须登记暂停意图；
            // 若只暂停旧 handle 并清除意图，在途 play 会在提交点判定为 Play，
            // 把这次暂停覆盖回 Playing。稳定态暂停则清除遗留意图，避免影响下次提交。
            if self.play_intent.is_in_flight() {
                self.play_intent.request_pause();
            } else {
                self.play_intent.clear_pause();
            }
            h.pause(Tween::default());
            let position = h.position();

            // 已调度但尚未开始的下一首无法跨暂停可靠保持延迟启动，
            // 取消它并在恢复播放后由前端重新 prepare（避免恢复瞬间双曲重叠）。
            {
                let mut g = self.gapless.lock().await;
                g.stop_scheduled();
            }

            let mut st = self.state.write().await;
            st.state = PlaybackState::Paused;
            st.position = position;

            info!("Paused at {:.1}s", position);
        } else {
            // handle 为 None（play 进行中或歌曲已结束）：登记暂停意图（#213）。
            // 在途 play 完成加载后，commit 判定为 Paused：句柄创建即暂停、不开始出声，
            // 最终处于可 resume 的暂停态，不会再被 play 覆盖回 Playing。
            // 若已是终态 Stopped（上一首自然结束），不登记暂停意图。
            let mut st = self.state.write().await;
            // 首次播放加载期间 state 仍是 Stopped：必须结合在途标记判断，
            // 否则 pause 被当作「上一首自然结束后的无效暂停」而忽略（S6-07）。
            if st.state != PlaybackState::Stopped || self.play_intent.is_in_flight() {
                self.play_intent.request_pause();
                st.state = PlaybackState::Paused;
                info!("Pause requested (no handle, deferred)");
            }
        }
        Ok(())
    }

    pub async fn resume(&self) -> Result<(), String> {
        // 仅在 Paused 态恢复，避免幽灵播放/进度回跳
        let current_state = self.state.read().await.state;
        if current_state != PlaybackState::Paused {
            info!("Resume ignored in {:?} state (not Paused)", current_state);
            return Ok(());
        }

        let mut handle_guard = self.handle.lock().await;
        if let Some(ref mut h) = *handle_guard {
            h.resume(Tween::default());
            self.play_intent.clear_pause();

            let mut st = self.state.write().await;
            st.state = PlaybackState::Playing;

            info!("Resumed");
            Ok(())
        } else {
            // handle 为 None：可能是歌曲在 pause 后自然结束（progress_loop 清理了 handle）
            // 重新检查 state，若已 Stopped 则静默返回，避免误导性错误
            let current_state = self.state.read().await.state;
            if current_state == PlaybackState::Stopped {
                info!("Resume: track already finished, ignoring");
                return Ok(());
            }
            // 在途 play 加载期间先 pause 再 resume（尚未登记句柄）：
            // 原子清除暂停意图，让本次 play 按 Play 提交（S6-07）。
            if self.play_intent.resume_inflight() {
                let mut st = self.state.write().await;
                st.state = PlaybackState::Playing;
                info!("Resume accepted while play in flight");
                return Ok(());
            }
            // 真正的 handle 丢失（音频输出流故障）
            warn!("Resume failed: no active sound handle");
            if let Err(e) = self.app_handle.emit(
                "playback_error",
                serde_json::json!({
                    "error": "Audio output stream lost, cannot resume"
                }),
            ) {
                warn!("Failed to emit playback_error: {}", e);
            }
            Err("Audio output stream lost, cannot resume".to_string())
        }
    }

    pub async fn stop(&self) -> Result<(), String> {
        self.play_intent.supersede();

        // 与 play() 串行化：否则 play 可能在 stop 清空 handle 后仍把 state
        // 写成 Playing，出现「界面在播放、实际无音频」的卡死态。
        let _play_guard = self.play_lock.lock().await;

        {
            let mut handle_guard = self.handle.lock().await;
            if let Some(ref mut h) = *handle_guard {
                h.stop(Tween::default());
            }
            *handle_guard = None;

            let mut g = self.gapless.lock().await;
            g.reset_for_track(&self.gapless_epoch, None, 0.0);
        }

        let mut st = self.state.write().await;
        st.state = PlaybackState::Stopped;
        st.position = 0.0;
        st.duration = None;

        info!("Stopped");
        Ok(())
    }

    pub async fn seek(&self, time: f64) -> Result<(), String> {
        // S6-10：先等 play_lock（与 play/stop 相同的 play_lock → handle 加锁顺序），
        // 避免解码新曲期间把 seek 落到底层旧 handle/旧进度上，随后被新曲提交覆盖；
        // 等 play 提交后这里的 handle 就是新曲，seek 才会真正作用到目标曲目。
        let (_play_guard, mut handle_guard) =
            lock_play_and_handle(&self.play_lock, &self.handle).await;
        if let Some(ref mut h) = *handle_guard {
            h.seek_to(time);
            // 进度基准改变，已调度/预解码的下一首时间不再准确 → 作废，由前端重新 prepare；
            // 当前曲目的 ReplayGain 与路径保持不变。
            {
                let mut g = self.gapless.lock().await;
                g.clear_pending(&self.gapless_epoch);
            }

            self.state.write().await.position = time;

            info!("Seeked to {:.1}s", time);
        }
        Ok(())
    }

    pub async fn set_volume(&self, volume: f32) -> Result<(), String> {
        let clamped = volume.clamp(0.0, 1.0);

        let mut handle_guard = self.handle.lock().await;
        let mut g = self.gapless.lock().await;
        if let Some(ref mut h) = *handle_guard {
            h.set_volume(
                effective_decibels(clamped, g.current_gain_db),
                Tween::default(),
            );
        }
        if let Some(ref mut scheduled) = g.scheduled {
            scheduled.handle.set_volume(
                effective_decibels(clamped, scheduled.gain_db),
                Tween::default(),
            );
        }
        drop(g);
        drop(handle_guard);

        let mut st = self.state.write().await;
        st.volume = clamped;
        Ok(())
    }

    /// 设置 Gapless / ReplayGain 选项；会作废当前的预解码/已调度下一首。
    pub async fn set_playback_options(
        &self,
        gapless_enabled: bool,
        replay_gain_mode: ReplayGainMode,
    ) -> Result<(), String> {
        self.gapless_enabled
            .store(gapless_enabled, Ordering::SeqCst);
        self.replay_gain_mode
            .store(replay_gain_mode.to_u8(), Ordering::SeqCst);

        // S6-13：ReplayGain 标签读取在锁外进行；快照路径/模式下锁仅用于清空
        // gapless 与回写前复核，不再阻塞 pause/seek/resume 与进度轮询。
        refresh_current_gain_outside_locks(
            &self.play_lock,
            &self.handle,
            &self.gapless,
            &self.state,
            &self.gapless_epoch,
            &self.replay_gain_mode,
            replay_gain_mode,
            |h, volume, gain| {
                h.set_volume(effective_decibels(volume, gain), Tween::default());
            },
            |path, mode| replay_gain::read_replay_gain_db(&path, mode).unwrap_or(0.0),
        )
        .await;
        Ok(())
    }

    /// 预解码下一首并登记为待调度。过期 epoch / seq 的请求会被静默忽略。
    ///
    /// - `source_path = None` 表示队列没有下一首，清空预解码与已调度项
    /// - `playback_path` 是实际可播放路径（NCM 已解密后的路径）
    pub async fn prepare_next_track(
        &self,
        epoch: u64,
        request_seq: u64,
        source_path: Option<String>,
        playback_path: Option<String>,
        gain_db: f64,
    ) -> Result<(), String> {
        if epoch != self.gapless_epoch.load(Ordering::Acquire) {
            return Ok(());
        }
        let Some(source_path) = source_path else {
            // 没有下一首：取消已调度项，清空预解码
            let _play_guard = self.play_lock.lock().await;
            let _handle_guard = self.handle.lock().await;
            let mut g = self.gapless.lock().await;
            if request_seq < g.request_seq {
                return Ok(());
            }
            g.request_seq = request_seq;
            g.prepared = None;
            g.stop_scheduled();
            return Ok(());
        };
        let Some(playback_path) = playback_path else {
            return Ok(());
        };
        let playback_path_for_decode = playback_path.clone();

        let decoded = tokio::task::spawn_blocking(move || {
            let decoder = DsdDecoder::new(&playback_path_for_decode).map_err(|e| e.to_string())?;
            let sample_rate = decoder.sample_rate();
            let num_frames = decoder.num_frames();
            let duration = if sample_rate > 0 {
                Some(num_frames as f64 / sample_rate as f64)
            } else {
                None
            };
            Ok::<_, String>((decoder, duration))
        })
        .await
        .map_err(|e| format!("Join error: {e}"))??;

        let (decoder, duration) = decoded;
        let sound = StreamingSoundData::from_decoder(decoder);
        let mut g = self.gapless.lock().await;
        let action = decide_gapless_prepare(
            epoch,
            self.gapless_epoch.load(Ordering::Acquire),
            request_seq,
            g.request_seq,
            self.gapless_enabled.load(Ordering::Acquire),
            true,
        );
        if action != GaplessPrepareAction::RegisterNew {
            return Ok(());
        }
        // 登记新 prepared 前先撤销旧的已调度下一首（#214）：
        // 若此前已有 scheduled（旧下一首已排队延迟启动），只替换 prepared 而不
        // stop_scheduled 会让旧曲继续接上、新 prepared 因 scheduled.is_some() 永不调度。
        // scheduled.handle 是下一首的延迟句柄，不影响当前正在播放的 handle。
        g.stop_scheduled();
        g.request_seq = request_seq;
        g.prepared = Some(PreparedNext {
            source_path,
            playback_path,
            sound,
            duration,
            gain_db: replay_gain::clamp_gain_db(gain_db),
        });
        debug!("Gapless next track prepared");
        Ok(())
    }

    /// 切换音频输出设备（None = 系统默认）。重建 kira AudioManager，并在原来正在播放/暂停时
    /// 从原位置恢复当前曲目。
    pub async fn set_output_device(&self, device_id: Option<String>) -> Result<(), String> {
        let new_manager = tokio::task::spawn_blocking(move || {
            let device = resolve_output_device(device_id.as_deref())?;
            build_audio_manager(device)
        })
        .await
        .map_err(|e| format!("Join error: {e}"))??;
        let mut new_manager = Some(new_manager);

        loop {
            // S6-13：快照当前曲目并在锁外解码；解码期间 pause/seek/resume 与进度轮询
            // 不再被 handle/gapless/play_lock 阻塞。解码完成后在提交锁内复核目标曲目，
            // 若被切歌/停止改变则丢弃本次解码并重试，避免用旧曲目覆盖新状态。
            let prepared = prepare_device_switch_playback(
                &self.play_lock,
                &self.handle,
                &self.gapless,
                &self.state,
                |path| async move {
                    tokio::task::spawn_blocking(
                        move || -> Result<(StreamingSoundData<DsdDecoderError>, Option<f64>), String> {
                            let decoder = DsdDecoder::new(&path)
                                .map_err(|e| format!("无法解码当前曲目: {e}"))?;
                            let sample_rate = decoder.sample_rate();
                            let num_frames = decoder.num_frames();
                            let duration = if sample_rate > 0 {
                                Some(num_frames as f64 / sample_rate as f64)
                            } else {
                                None
                            };
                            Ok((StreamingSoundData::from_decoder(decoder), duration))
                        },
                    )
                    .await
                    .map_err(|e| format!("Join error: {e}"))?
                },
            )
            .await?;

            let snapshot_path = prepared.as_ref().map(|(path, _)| path.clone());
            let _play_guard = self.play_lock.lock().await;
            let mut handle_guard = self.handle.lock().await;
            let mut g = self.gapless.lock().await;

            let (prev_state, volume, state_position) = {
                let st = self.state.read().await;
                (st.state, st.volume, st.position)
            };
            let current_path = if prev_state == PlaybackState::Stopped {
                None
            } else {
                g.current_playback_path.clone()
            };
            if decide_device_switch_commit(
                snapshot_path.as_deref(),
                prev_state,
                current_path.as_deref(),
            ) == DeviceSwitchCommitDecision::Retry
            {
                drop(g);
                drop(handle_guard);
                drop(_play_guard);
                continue;
            }

            // S6-10：解码成功且目标曲目未变化后才清理 gapless 计划并推进 epoch；
            // 解码失败直接提前返回时，原曲目的预解码/已调度下一首保持有效。
            self.play_intent.clear_pause_if_idle();
            g.clear_pending(&self.gapless_epoch);
            let position = handle_guard
                .as_ref()
                .map(|h| h.position())
                .unwrap_or(state_position);
            let gain_db = g.current_gain_db;

            if let Some(mut old_handle) = handle_guard.take() {
                old_handle.stop(Tween::default());
            }
            {
                let mut manager_guard = self.manager.lock().await;
                *manager_guard = new_manager.take();
            }

            let Some((_, (sound, duration))) = prepared else {
                return Ok(());
            };
            let mut manager_guard = self.manager.lock().await;
            let Some(manager) = manager_guard.as_mut() else {
                return Err("音频输出设备不可用".to_string());
            };
            let sound = sound.start_position(position.max(0.0));
            return match manager.play(sound) {
                Ok(mut new_handle) => {
                    new_handle.set_volume(effective_decibels(volume, gain_db), Tween::default());
                    if prev_state == PlaybackState::Paused {
                        new_handle.pause(Tween::default());
                    }
                    *handle_guard = Some(new_handle);
                    let mut st = self.state.write().await;
                    st.position = position;
                    st.duration = duration;
                    info!(
                        "Output device switched; restored at {:.1}s ({:?})",
                        position, prev_state
                    );
                    Ok(())
                }
                Err(e) => {
                    drop(manager_guard);
                    let mut st = self.state.write().await;
                    st.state = PlaybackState::Stopped;
                    st.position = 0.0;
                    st.duration = None;
                    drop(st);
                    let message = format!("恢复播放失败: {e}");
                    let _ = self
                        .app_handle
                        .emit("playback_error", serde_json::json!({ "error": message }));
                    Err(message)
                }
            };
        }
    }

    /// 轻量获取 duration，仅读 state 不同步 kira、不 clone PlayerState
    /// 用于 seek 校验等只需 duration 的场景，避免 handle lock + write + clone 开销
    pub async fn get_duration(&self) -> Option<f64> {
        self.state.read().await.duration
    }
}

/// 读取当前曲目的 ReplayGain 并在锁外计算；只清空 gapless 与回写结果时短暂持锁（S6-13）。
///
/// 返回 true 表示结果已回写；若读取期间曲目路径或 ReplayGain 模式已变化则丢弃结果。
#[allow(clippy::too_many_arguments)]
async fn refresh_current_gain_outside_locks<H, SetGain, ReadGain>(
    play_lock: &Mutex<()>,
    handle_lock: &Mutex<Option<H>>,
    gapless: &Mutex<GaplessState>,
    state: &RwLock<PlayerState>,
    gapless_epoch: &AtomicU64,
    replay_gain_mode: &AtomicU8,
    gain_mode: ReplayGainMode,
    mut set_handle_gain: SetGain,
    read_gain: ReadGain,
) -> bool
where
    SetGain: FnMut(&mut H, f32, f64),
    ReadGain: FnOnce(String, ReplayGainMode) -> f64 + Send + 'static,
{
    let snapshot_path = {
        let _play_guard = play_lock.lock().await;
        let _handle_guard = handle_lock.lock().await;
        let mut g = gapless.lock().await;
        g.clear_pending(gapless_epoch);
        g.current_playback_path.clone()
    };

    let new_gain = match snapshot_path.clone() {
        Some(path) if gain_mode != ReplayGainMode::Off => {
            tokio::task::spawn_blocking(move || read_gain(path, gain_mode))
                .await
                .unwrap_or(0.0)
        }
        _ => 0.0,
    };

    let _play_guard = play_lock.lock().await;
    let mut handle_guard = handle_lock.lock().await;
    let mut g = gapless.lock().await;
    if g.current_playback_path != snapshot_path
        || ReplayGainMode::from_u8(replay_gain_mode.load(Ordering::Acquire)) != gain_mode
    {
        return false;
    }
    g.current_gain_db = new_gain;
    let volume = state.read().await.volume;
    if let Some(h) = handle_guard.as_mut() {
        set_handle_gain(h, volume, new_gain);
    }
    true
}

/// 切换输出设备前的快照与源曲目解码：记录目标路径后释放全部播放锁，在锁外执行
/// decode（S6-13）。此阶段**不修改** gapless 槽位与 epoch；只有解码成功且提交
/// 目标仍一致时才在提交锁内清理，避免解码失败提前返回时把原 gapless 预排作废
/// （S6-10）。
async fn prepare_device_switch_playback<H, T, D, Fut>(
    play_lock: &Mutex<()>,
    handle_lock: &Mutex<Option<H>>,
    gapless: &Mutex<GaplessState>,
    state: &RwLock<PlayerState>,
    decode: D,
) -> Result<Option<(String, T)>, String>
where
    D: FnOnce(String) -> Fut,
    Fut: std::future::Future<Output = Result<T, String>>,
{
    let target_path = {
        let _play_guard = play_lock.lock().await;
        let _handle_guard = handle_lock.lock().await;
        let g = gapless.lock().await;
        let playback_state = state.read().await.state;
        if playback_state == PlaybackState::Stopped {
            None
        } else {
            g.current_playback_path.clone()
        }
    };

    match target_path {
        Some(path) => {
            let decoded = decode(path.clone()).await?;
            Ok(Some((path, decoded)))
        }
        None => Ok(None),
    }
}

/// seek 的统一加锁入口：固定 `play_lock → handle` 顺序（与 play/stop/选项刷新/
/// 切设备一致），确保解码新曲期间到达的 seek 会等提交完成后再作用于新 handle，
/// 而不是落到底层旧 handle 后被覆盖（S6-10）。
async fn lock_play_and_handle<'a, H>(
    play_lock: &'a Mutex<()>,
    handle_lock: &'a Mutex<Option<H>>,
) -> (
    tokio::sync::MutexGuard<'a, ()>,
    tokio::sync::MutexGuard<'a, Option<H>>,
) {
    let play_guard = play_lock.lock().await;
    let handle_guard = handle_lock.lock().await;
    (play_guard, handle_guard)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DeviceSwitchCommitDecision {
    Commit,
    Retry,
}

/// 切换输出设备解码完成后复核目标是否仍是当前曲目（纯判定，便于无音频设备单测）。
fn decide_device_switch_commit(
    snapshot_path: Option<&str>,
    current_state: PlaybackState,
    current_path: Option<&str>,
) -> DeviceSwitchCommitDecision {
    let current = if current_state == PlaybackState::Stopped {
        None
    } else {
        current_path
    };
    if snapshot_path == current {
        DeviceSwitchCommitDecision::Commit
    } else {
        DeviceSwitchCommitDecision::Retry
    }
}

impl Drop for AudioPlayer {
    fn drop(&mut self) {
        // 停止进度轮询 task，避免 AudioPlayer 释放后 task 仍持有 Arc 泄漏
        self.progress_task.abort();
        debug!("AudioPlayer dropped, progress task aborted");
    }
}

pub fn init(
    app_handle: AppHandle,
    output_device: Option<String>,
) -> Result<AudioPlayer, Box<dyn std::error::Error>> {
    info!("Initializing audio player...");
    let had_saved_device = output_device
        .as_deref()
        .is_some_and(|id| !id.trim().is_empty());
    if had_saved_device {
        info!("Using saved audio output device setting");
    }
    match AudioPlayer::new(app_handle.clone(), output_device) {
        Ok(player) => Ok(player),
        Err(e) if had_saved_device => {
            warn!("Saved audio output device unavailable ({e}); falling back to system default");
            match AudioPlayer::new(app_handle.clone(), None) {
                Ok(player) => Ok(player),
                Err(default_err) => {
                    // 没有任何可用输出设备时也不能让 setup 失败退出：保留播放器外壳，
                    // 首次播放 / 切换输出设备时再重试打开音频后端。
                    warn!("No audio output available at startup ({default_err}); starting in silent mode");
                    Ok(AudioPlayer::without_audio_device(app_handle))
                }
            }
        }
        Err(e) => {
            warn!("No audio output available at startup ({e}); starting in silent mode");
            Ok(AudioPlayer::without_audio_device(app_handle))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // ===== amplitude_to_decibels =====

    #[test]
    fn amplitude_to_decibels_matches_log_curve() {
        // 0 与负数 → 静音；1.0 → 0dB；其余按 20*log10(amplitude) 换算
        assert_eq!(amplitude_to_decibels(0.0), Decibels::SILENCE);
        assert_eq!(amplitude_to_decibels(-1.0), Decibels::SILENCE);
        assert_eq!(amplitude_to_decibels(1.0), Decibels::IDENTITY);

        for (amplitude, expected_db) in [(0.5, -6.0206), (0.8, -1.9382)] {
            let db = amplitude_to_decibels(amplitude);
            assert!(
                (db.0 - expected_db).abs() < 0.001,
                "amplitude {amplitude} should map to {expected_db}dB, got {}",
                db.0
            );
        }
    }

    #[test]
    fn amplitude_to_decibels_is_monotonic() {
        // 音量越大，dB 越高（在 0~1 区间内单调递增）
        let db_low = amplitude_to_decibels(0.1).0;
        let db_mid = amplitude_to_decibels(0.5).0;
        let db_high = amplitude_to_decibels(1.0).0;
        assert!(db_low < db_mid);
        assert!(db_mid < db_high);
    }

    #[test]
    fn effective_volume_applies_db_gain_and_clamps() {
        // 0.5 × 10^(-6/20) ≈ 0.2506
        let half_minus_6 = effective_volume(0.5, -6.0206);
        assert!((half_minus_6 - 0.25).abs() < 0.001);
        // 静音始终为 0，不受正增益影响
        assert_eq!(effective_volume(0.0, 12.0), 0.0);
        // 增益被限制在 [-24, +12] dB：+12 dB ≈ 3.981，不会无限放大
        let max_gain = 10f64.powf(12.0 / 20.0) as f32;
        assert!((effective_volume(1.0, 100.0) - max_gain).abs() < 1e-4);
        assert!((effective_volume(1.0, 12.0) - max_gain).abs() < 1e-4);
        assert!((effective_volume(1.0, -100.0) - 10f64.powf(-24.0 / 20.0) as f32).abs() < 1e-4);
    }

    // ===== PlayIntent 状态机（#213：加载中 pause → 最终暂停，不开始播放） =====

    #[test]
    fn play_without_pause_intent_commits_play() {
        let intent = PlayIntent::default();
        let gen = intent.begin_play();
        assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
    }

    #[test]
    fn pause_during_load_commits_paused_instead_of_playing() {
        // 复现 #213：play 解码期间收到 pause，提交点必须落定为 Paused，
        // 而不是被在途 play 覆盖回 Playing。
        let intent = PlayIntent::default();
        let gen = intent.begin_play();
        intent.request_pause();
        assert_eq!(intent.commit_decision(gen), PlayCommit::Paused);
        // 暂停意图被消费后清除，后续提交恢复正常 Play 判定
        intent.clear_pause();
        assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
    }

    #[test]
    fn later_play_supersedes_pending_pause_and_old_request() {
        // 快速连续 play(A) → pause → play(B)：新的主动播放覆盖暂停意图，
        // 旧请求 A 过期 Abort，B 正常 Play。
        let intent = PlayIntent::default();
        let gen_a = intent.begin_play();
        intent.request_pause();
        let gen_b = intent.begin_play();
        assert_ne!(gen_a, gen_b);
        assert_eq!(intent.commit_decision(gen_a), PlayCommit::Abort);
        assert_eq!(intent.commit_decision(gen_b), PlayCommit::Play);
    }

    #[test]
    fn stop_supersedes_inflight_play() {
        let intent = PlayIntent::default();
        let gen = intent.begin_play();
        intent.supersede();
        assert_eq!(intent.commit_decision(gen), PlayCommit::Abort);
    }

    #[test]
    fn pause_pending_is_cleared_by_new_play() {
        let intent = PlayIntent::default();
        intent.request_pause();
        let gen = intent.begin_play();
        assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
    }

    #[test]
    fn decide_play_commit_pure_function_cases() {
        // 纯函数判定：代数一致 → 按暂停意图；代数不符 → Abort（暂停意图也不生效）
        assert_eq!(decide_play_commit(1, 1, false), PlayCommit::Play);
        assert_eq!(decide_play_commit(1, 1, true), PlayCommit::Paused);
        assert_eq!(decide_play_commit(2, 1, false), PlayCommit::Abort);
        assert_eq!(decide_play_commit(2, 1, true), PlayCommit::Abort);
    }

    #[test]
    fn abort_inflight_consumes_pause_pending_for_same_generation() {
        // 解码/设备初始化失败发生在提交判定前：本请求的暂停意图必须被消费，
        // 不能残留到后续（S6-05）。
        let intent = PlayIntent::default();
        let gen = intent.begin_play();
        intent.request_pause();
        intent.abort_inflight(gen);
        assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
        // 重复清理幂等
        intent.abort_inflight(gen);
        assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
    }

    #[test]
    fn abort_inflight_does_not_touch_newer_generation_pause_intent() {
        // 旧请求迟到失败时，新 play 已领取新代数并登记了自己的暂停意图；
        // 旧请求的清理必须不碰新代数的暂停意图（S6-05 并发边界）。
        let intent = PlayIntent::default();
        let gen_old = intent.begin_play();
        let gen_new = intent.begin_play();
        assert_ne!(gen_old, gen_new);
        intent.request_pause();
        intent.abort_inflight(gen_old);
        assert_eq!(intent.commit_decision(gen_new), PlayCommit::Paused);
        assert_eq!(intent.commit_decision(gen_old), PlayCommit::Abort);
    }

    // ===== S6-07：在途标记与 seek/stop/输出设备切换一致性 =====

    #[test]
    fn play_in_flight_bit_tracks_commit_and_generation() {
        let intent = PlayIntent::default();
        assert!(!intent.is_in_flight());
        let gen = intent.begin_play();
        assert!(intent.is_in_flight());
        assert!(intent.finish_play(gen));
        assert!(!intent.is_in_flight());
        // 旧代数迟到调用 finish_play 不能动当前代数
        let gen_next = intent.begin_play();
        assert!(!intent.finish_play(gen));
        assert!(intent.is_in_flight());
        assert!(intent.finish_play(gen_next));
    }

    #[test]
    fn first_load_pause_is_deferred_by_in_flight_marker() {
        // 首次播放时 handle=None、state=Stopped，pause 需要靠 in_flight 判定
        // 并登记暂停意图；提交为 Paused 后与在途标记一起被原子消费。
        let intent = PlayIntent::default();
        let gen = intent.begin_play();
        assert!(intent.is_in_flight());
        intent.request_pause();
        assert_eq!(intent.commit_decision(gen), PlayCommit::Paused);
        assert!(intent.consume_paused(gen));
        assert!(!intent.is_in_flight());
    }

    #[test]
    fn resume_during_inflight_play_clears_deferred_pause() {
        let intent = PlayIntent::default();
        let gen = intent.begin_play();
        intent.request_pause();
        assert!(intent.resume_inflight());
        assert!(intent.is_in_flight());
        assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
        assert!(intent.finish_play(gen));
        assert!(!intent.is_in_flight());
        // 稳定态下没有在途 play，resume_inflight 必须返回 false
        assert!(!intent.resume_inflight());
    }

    #[test]
    fn device_switch_clears_only_idle_stale_pause() {
        // 稳定态遗留暂停位：无在途 play 时由切设备清除
        let intent = PlayIntent::default();
        intent.request_pause();
        intent.clear_pause_if_idle();
        assert_eq!(intent.commit_decision(0), PlayCommit::Play);

        // 新 play 已在途并登记了暂停意图：切设备不得误清
        let gen = intent.begin_play();
        intent.request_pause();
        intent.clear_pause_if_idle();
        assert_eq!(intent.commit_decision(gen), PlayCommit::Paused);
    }

    #[test]
    fn stop_then_queued_play_survives_old_request_late_abort() {
        // stop 先 supersede 再等 play_lock；排队的新 play 领取代数后，
        // 旧请求迟到失败调用 abort_inflight 不能清新请求的在途/暂停状态。
        let intent = PlayIntent::default();
        let gen_old = intent.begin_play();
        intent.supersede();
        assert!(!intent.is_in_flight());
        let gen_new = intent.begin_play();
        intent.request_pause();
        intent.abort_inflight(gen_old);
        assert!(intent.is_in_flight());
        assert_eq!(intent.commit_decision(gen_new), PlayCommit::Paused);
        assert_eq!(intent.commit_decision(gen_old), PlayCommit::Abort);
    }

    #[test]
    fn newer_play_before_paused_commit_keeps_its_pause_intent() {
        // 旧请求已判定 Paused，但新 play 抢先领取代数并登记自己的暂停意图：
        // 旧请求迟到的 consume_paused / finish_play 都不得误清或误判。
        let intent = PlayIntent::default();
        let gen_old = intent.begin_play();
        intent.request_pause();
        let gen_new = intent.begin_play();
        intent.request_pause();
        assert!(!intent.consume_paused(gen_old));
        assert!(!intent.finish_play(gen_old));
        assert!(intent.is_in_flight());
        assert_eq!(intent.commit_decision(gen_new), PlayCommit::Paused);
        assert_eq!(intent.commit_decision(gen_old), PlayCommit::Abort);
    }

    // ===== Gapless scheduled 替换（#214） =====

    /// 纯逻辑镜像 GaplessState 的槽位（用身份字符串代表曲目，不含 kira 句柄），
    /// 转换规则与 `prepare_next_track` 生产路径一致。
    #[derive(Default, Debug, PartialEq)]
    struct GaplessSlotPlan {
        request_seq: u64,
        prepared: Option<&'static str>,
        scheduled: Option<&'static str>,
    }

    fn plan_register(plan: &mut GaplessSlotPlan, seq: u64, identity: &'static str) {
        plan.request_seq = seq;
        plan.scheduled = None; // 撤销旧 scheduled（对应 stop_scheduled）
        plan.prepared = Some(identity);
    }

    fn plan_clear(plan: &mut GaplessSlotPlan, seq: u64) {
        plan.request_seq = seq;
        plan.prepared = None;
        plan.scheduled = None;
    }

    #[test]
    fn gapless_decision_rules() {
        // 有效请求 → 登记新 prepared
        assert_eq!(
            decide_gapless_prepare(1, 1, 2, 1, true, true),
            GaplessPrepareAction::RegisterNew
        );
        // 无下一首 → 清空
        assert_eq!(
            decide_gapless_prepare(1, 1, 1, 1, true, false),
            GaplessPrepareAction::ClearAll
        );
        // epoch 过期 / gapless 关闭 / 过期 seq → 忽略
        assert_eq!(
            decide_gapless_prepare(2, 1, 2, 1, true, true),
            GaplessPrepareAction::Ignore
        );
        assert_eq!(
            decide_gapless_prepare(1, 1, 2, 1, false, true),
            GaplessPrepareAction::Ignore
        );
        assert_eq!(
            decide_gapless_prepare(1, 1, 0, 1, true, true),
            GaplessPrepareAction::Ignore
        );
    }

    #[test]
    fn replacing_prepared_stops_old_scheduled_and_keeps_new() {
        // ① scheduled Some + 新 prepared → 旧被 stop、新 prepared 生效
        let mut plan = GaplessSlotPlan {
            request_seq: 1,
            prepared: Some("old-prep"),
            scheduled: Some("old-next"),
        };
        plan_register(&mut plan, 2, "new-next");
        assert_eq!(plan.scheduled, None);
        assert_eq!(plan.prepared, Some("new-next"));
        assert_eq!(plan.request_seq, 2);
    }

    #[test]
    fn clear_branch_clears_scheduled_and_prepared() {
        // ② None 分支仍清空 scheduled 与 prepared（回归）
        let mut plan = GaplessSlotPlan {
            request_seq: 2,
            prepared: Some("p"),
            scheduled: Some("s"),
        };
        plan_clear(&mut plan, 3);
        assert_eq!(plan.prepared, None);
        assert_eq!(plan.scheduled, None);
    }

    #[test]
    fn stale_request_leaves_existing_slots_untouched() {
        // ③ 过期 epoch/seq 判定为 Ignore，现有 scheduled/prepared 不动
        let plan = GaplessSlotPlan {
            request_seq: 5,
            prepared: Some("p"),
            scheduled: Some("s"),
        };
        let action = decide_gapless_prepare(9, 1, 4, 5, true, true);
        assert_eq!(action, GaplessPrepareAction::Ignore);
        assert_eq!(plan.prepared, Some("p"));
        assert_eq!(plan.scheduled, Some("s"));
    }

    #[test]
    fn repeat_prepare_after_scheduled_has_no_residual_scheduled() {
        // ④ 同曲重复 prepare：旧 scheduled 不残留，新 prepared 正常登记
        let mut plan = GaplessSlotPlan::default();
        plan_register(&mut plan, 1, "song-a");
        // progress loop 调度：prepared 提升为 scheduled，prepared 清空
        plan.scheduled = plan.prepared.take();
        assert_eq!(plan.scheduled, Some("song-a"));
        plan_register(&mut plan, 2, "song-a");
        assert_eq!(plan.scheduled, None);
        assert_eq!(plan.prepared, Some("song-a"));
    }

    #[test]
    fn gapless_decision_precondition_priority_is_stable() {
        // S6-06：把已折叠进锁内的前置条件优先级用测试钉死，后续新增条件时先看这里。
        // 判定顺序：epoch → has_next → gapless_enabled/seq。
        // 1) epoch 不符优先级最高：即使没有下一首也不清空，避免旧 epoch 损坏新状态。
        assert_eq!(
            decide_gapless_prepare(9, 1, 1, 5, true, false),
            GaplessPrepareAction::Ignore
        );
        assert_eq!(
            decide_gapless_prepare(9, 1, 99, 1, false, false),
            GaplessPrepareAction::Ignore
        );
        // 2) 无下一首：即使 gapless 关闭或 seq 过期也清空（队列确实已空）。
        assert_eq!(
            decide_gapless_prepare(1, 1, 1, 5, false, false),
            GaplessPrepareAction::ClearAll
        );
        assert_eq!(
            decide_gapless_prepare(1, 1, 0, 5, false, false),
            GaplessPrepareAction::ClearAll
        );
        // 3) 有下一首但 gapless 关闭：忽略且不清现有槽位。
        assert_eq!(
            decide_gapless_prepare(1, 1, 99, 1, false, true),
            GaplessPrepareAction::Ignore
        );
        // 4) seq 单调：等于或大于当前 seq 都允许登记；小于当前 seq 忽略。
        assert_eq!(
            decide_gapless_prepare(1, 1, 1, 1, true, true),
            GaplessPrepareAction::RegisterNew
        );
        assert_eq!(
            decide_gapless_prepare(1, 1, 7, 4, true, true),
            GaplessPrepareAction::RegisterNew
        );
        assert_eq!(
            decide_gapless_prepare(1, 1, 3, 4, true, true),
            GaplessPrepareAction::Ignore
        );
    }
    // ===== S6-13：锁外读取/解码与并发回写保护 =====

    #[test]
    fn device_switch_commit_decision_requires_same_target() {
        assert_eq!(
            decide_device_switch_commit(Some("a.flac"), PlaybackState::Playing, Some("a.flac")),
            DeviceSwitchCommitDecision::Commit
        );
        assert_eq!(
            decide_device_switch_commit(Some("a.flac"), PlaybackState::Paused, Some("a.flac")),
            DeviceSwitchCommitDecision::Commit
        );
        // 解码期间切歌：旧路径不能覆盖新播放
        assert_eq!(
            decide_device_switch_commit(Some("a.flac"), PlaybackState::Playing, Some("b.flac")),
            DeviceSwitchCommitDecision::Retry
        );
        // 解码期间停止：不能复活已停止的旧曲目
        assert_eq!(
            decide_device_switch_commit(Some("a.flac"), PlaybackState::Stopped, Some("a.flac")),
            DeviceSwitchCommitDecision::Retry
        );
        // 解码期间从停止态开始新播放：需要重新解码新路径
        assert_eq!(
            decide_device_switch_commit(None, PlaybackState::Playing, Some("b.flac")),
            DeviceSwitchCommitDecision::Retry
        );
        // 无曲目可恢复：只要仍处于停止态就允许只切换设备
        assert_eq!(
            decide_device_switch_commit(None, PlaybackState::Stopped, Some("stale.flac")),
            DeviceSwitchCommitDecision::Commit
        );
        assert_eq!(
            decide_device_switch_commit(None, PlaybackState::Stopped, None),
            DeviceSwitchCommitDecision::Commit
        );
    }

    fn test_player_state(state: PlaybackState, volume: f32) -> PlayerState {
        PlayerState {
            state,
            volume,
            position: 0.0,
            duration: Some(10.0),
        }
    }

    fn test_gapless_with_path(path: Option<&str>) -> GaplessState {
        GaplessState {
            current_playback_path: path.map(str::to_string),
            ..GaplessState::default()
        }
    }

    #[tokio::test]
    async fn gain_refresh_releases_locks_during_tag_read() {
        let play_lock = Arc::new(Mutex::new(()));
        let handle = Arc::new(Mutex::new(Some(0.0f32)));
        let gapless = Arc::new(Mutex::new(test_gapless_with_path(Some("song.flac"))));
        let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.5)));
        let epoch = Arc::new(AtomicU64::new(0));
        let mode = Arc::new(AtomicU8::new(ReplayGainMode::Track.to_u8()));
        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

        let play_lock_t = play_lock.clone();
        let handle_t = handle.clone();
        let gapless_t = gapless.clone();
        let state_t = state.clone();
        let epoch_t = epoch.clone();
        let mode_t = mode.clone();
        let task = tokio::spawn(async move {
            refresh_current_gain_outside_locks(
                &play_lock_t,
                &handle_t,
                &gapless_t,
                &state_t,
                &epoch_t,
                &mode_t,
                ReplayGainMode::Track,
                |h: &mut f32, volume, gain| {
                    *h = effective_volume(volume, gain);
                },
                move |path, gain_mode| {
                    assert_eq!(path, "song.flac");
                    assert_eq!(gain_mode, ReplayGainMode::Track);
                    let _ = started_tx.send(());
                    let _ = release_rx.recv();
                    -6.5
                },
            )
            .await
        });

        started_rx.await.unwrap();
        // 标签读取阻塞期间，pause/seek/resume 与进度轮询所需的三把锁都必须可获取。
        assert!(
            play_lock.try_lock().is_ok(),
            "play_lock must not be held during ReplayGain read"
        );
        assert!(
            handle.try_lock().is_ok(),
            "handle lock must not be held during ReplayGain read"
        );
        assert!(
            gapless.try_lock().is_ok(),
            "gapless lock must not be held during ReplayGain read"
        );

        release_tx.send(()).unwrap();
        assert!(task.await.unwrap());
        assert_eq!(epoch.load(Ordering::Acquire), 1);
        let g = gapless.lock().await;
        assert_eq!(g.current_gain_db, -6.5);
        assert_eq!(g.current_playback_path.as_deref(), Some("song.flac"));
        drop(g);
        let expected = effective_volume(0.5, -6.5);
        assert!((handle.lock().await.unwrap() - expected).abs() < 1e-6);
    }

    #[tokio::test]
    async fn gain_refresh_discards_stale_track_result() {
        let play_lock = Arc::new(Mutex::new(()));
        let handle = Arc::new(Mutex::new(Some(0.25f32)));
        let mut initial_gapless = test_gapless_with_path(Some("song.flac"));
        initial_gapless.current_gain_db = 1.5;
        let gapless = Arc::new(Mutex::new(initial_gapless));
        let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.8)));
        let epoch = Arc::new(AtomicU64::new(0));
        let mode = Arc::new(AtomicU8::new(ReplayGainMode::Track.to_u8()));
        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

        let play_lock_t = play_lock.clone();
        let handle_t = handle.clone();
        let gapless_t = gapless.clone();
        let state_t = state.clone();
        let epoch_t = epoch.clone();
        let mode_t = mode.clone();
        let task = tokio::spawn(async move {
            refresh_current_gain_outside_locks(
                &play_lock_t,
                &handle_t,
                &gapless_t,
                &state_t,
                &epoch_t,
                &mode_t,
                ReplayGainMode::Track,
                |h: &mut f32, volume, gain| {
                    *h = effective_volume(volume, gain);
                },
                move |_path, _gain_mode| {
                    let _ = started_tx.send(());
                    let _ = release_rx.recv();
                    -9.0
                },
            )
            .await
        });

        started_rx.await.unwrap();
        // 模拟读取期间切歌：旧曲目的增益结果必须丢弃。
        gapless.lock().await.current_playback_path = Some("other.flac".to_string());
        release_tx.send(()).unwrap();
        assert!(!task.await.unwrap());
        let g = gapless.lock().await;
        assert_eq!(g.current_gain_db, 1.5);
        assert_eq!(g.current_playback_path.as_deref(), Some("other.flac"));
        drop(g);
        assert_eq!(handle.lock().await.unwrap(), 0.25);
    }

    #[tokio::test]
    async fn gain_refresh_discards_result_when_mode_changes() {
        let play_lock = Arc::new(Mutex::new(()));
        let handle = Arc::new(Mutex::new(Some(0.25f32)));
        let gapless = Arc::new(Mutex::new(test_gapless_with_path(Some("song.flac"))));
        let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.8)));
        let epoch = Arc::new(AtomicU64::new(0));
        let mode = Arc::new(AtomicU8::new(ReplayGainMode::Track.to_u8()));
        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

        let play_lock_t = play_lock.clone();
        let handle_t = handle.clone();
        let gapless_t = gapless.clone();
        let state_t = state.clone();
        let epoch_t = epoch.clone();
        let mode_t = mode.clone();
        let task = tokio::spawn(async move {
            refresh_current_gain_outside_locks(
                &play_lock_t,
                &handle_t,
                &gapless_t,
                &state_t,
                &epoch_t,
                &mode_t,
                ReplayGainMode::Track,
                |h: &mut f32, volume, gain| {
                    *h = effective_volume(volume, gain);
                },
                move |_path, _gain_mode| {
                    let _ = started_tx.send(());
                    let _ = release_rx.recv();
                    -9.0
                },
            )
            .await
        });

        started_rx.await.unwrap();
        // 读取期间用户切到 Album：旧的 Track 结果不得覆盖当前模式。
        mode.store(ReplayGainMode::Album.to_u8(), Ordering::SeqCst);
        release_tx.send(()).unwrap();
        assert!(!task.await.unwrap());
        assert_eq!(gapless.lock().await.current_gain_db, 0.0);
        assert_eq!(handle.lock().await.unwrap(), 0.25);
    }

    #[tokio::test]
    async fn device_switch_decode_runs_outside_playback_locks() {
        let play_lock = Arc::new(Mutex::new(()));
        let handle = Arc::new(Mutex::new(Some(7u32)));
        let mut initial_gapless = test_gapless_with_path(Some("current.flac"));
        initial_gapless.request_seq = 7;
        let gapless = Arc::new(Mutex::new(initial_gapless));
        let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.6)));
        let epoch = Arc::new(AtomicU64::new(3));
        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

        let play_lock_t = play_lock.clone();
        let handle_t = handle.clone();
        let gapless_t = gapless.clone();
        let state_t = state.clone();
        let task = tokio::spawn(async move {
            prepare_device_switch_playback(
                &play_lock_t,
                &handle_t,
                &gapless_t,
                &state_t,
                move |path| async move {
                    assert_eq!(path, "current.flac");
                    let _ = started_tx.send(());
                    tokio::task::spawn_blocking(move || {
                        let _ = release_rx.recv();
                    })
                    .await
                    .unwrap();
                    Ok::<u32, String>(42)
                },
            )
            .await
        });

        started_rx.await.unwrap();
        // 解码阻塞期间，play_lock/handle/gapless 都必须可获取。
        assert!(
            play_lock.try_lock().is_ok(),
            "play_lock must not be held during device-switch decode"
        );
        assert!(
            handle.try_lock().is_ok(),
            "handle lock must not be held during device-switch decode"
        );
        assert!(
            gapless.try_lock().is_ok(),
            "gapless lock must not be held during device-switch decode"
        );
        // S6-10：准备阶段不改 gapless；只有提交且目标未变时才清理/推进 epoch。
        let g = gapless.lock().await;
        assert_eq!(g.request_seq, 7);
        assert_eq!(g.current_playback_path.as_deref(), Some("current.flac"));
        drop(g);
        assert_eq!(epoch.load(Ordering::Acquire), 3);

        release_tx.send(()).unwrap();
        let prepared = task.await.unwrap().unwrap();
        assert_eq!(prepared, Some(("current.flac".to_string(), 42u32)));
        let g = gapless.lock().await;
        assert_eq!(g.request_seq, 7);
        drop(g);
        assert_eq!(epoch.load(Ordering::Acquire), 3);
    }

    #[tokio::test]
    async fn device_switch_stopped_state_skips_decode() {
        let play_lock = Mutex::new(());
        let handle = Mutex::new(Some(7u32));
        let gapless = Mutex::new(test_gapless_with_path(Some("stale.flac")));
        let state = RwLock::new(test_player_state(PlaybackState::Stopped, 0.6));
        // 解码闭包不会被调用（调用即报错）；gapless 留到提交阶段再清理。
        let prepared = prepare_device_switch_playback(
            &play_lock,
            &handle,
            &gapless,
            &state,
            |_path| async move { Err::<u32, String>("must not decode".to_string()) },
        )
        .await
        .unwrap();
        assert_eq!(prepared, None);
    }

    /// 生成一个极小的有效 PCM WAV（8kHz/8-bit/mono，0.01s），用于构造
    /// StreamingSoundData 以测试切设备解码失败时 gapless 预排不被破坏。
    fn create_tiny_wav() -> tempfile::NamedTempFile {
        use std::io::Write;
        const SAMPLE_RATE: u32 = 8_000;
        const DATA_LEN: u32 = 80; // 10ms
        let mut buf = Vec::new();
        buf.extend_from_slice(b"RIFF");
        buf.extend_from_slice(&(36 + DATA_LEN).to_le_bytes());
        buf.extend_from_slice(b"WAVE");
        buf.extend_from_slice(b"fmt ");
        buf.extend_from_slice(&16u32.to_le_bytes());
        buf.extend_from_slice(&1u16.to_le_bytes()); // PCM
        buf.extend_from_slice(&1u16.to_le_bytes()); // mono
        buf.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
        buf.extend_from_slice(&SAMPLE_RATE.to_le_bytes()); // byte rate (8-bit mono)
        buf.extend_from_slice(&1u16.to_le_bytes()); // block align
        buf.extend_from_slice(&8u16.to_le_bytes()); // bits per sample
        buf.extend_from_slice(b"data");
        buf.extend_from_slice(&DATA_LEN.to_le_bytes());
        buf.resize(buf.len() + DATA_LEN as usize, 0x80);
        let mut tmp = tempfile::NamedTempFile::new().expect("create temp wav");
        tmp.write_all(&buf).expect("write wav");
        tmp.flush().expect("flush wav");
        tmp
    }

    #[tokio::test]
    async fn seek_lock_waits_for_inflight_play_without_holding_handle() {
        // S6-10：seek 先等 play_lock；等待期间不能抢先用 handle 锁，
        // 否则 pause/resume/进度轮询会被 seek 堵住，且 seek 会落到底层旧 handle。
        let play_lock = Arc::new(Mutex::new(()));
        let handle = Arc::new(Mutex::new(Some(5u32)));
        let play_lock_t = play_lock.clone();
        let handle_t = handle.clone();

        let held_play = play_lock.lock().await; // 模拟 play 解码持有 play_lock
        let task = tokio::spawn(async move {
            let (_play_guard, handle_guard) = lock_play_and_handle(&play_lock_t, &handle_t).await;
            let value = *handle_guard;
            drop(handle_guard);
            drop(_play_guard);
            value
        });
        tokio::task::yield_now().await;

        assert!(
            handle.try_lock().is_ok(),
            "seek must wait on play_lock before touching the handle lock"
        );
        assert!(!task.is_finished());
        drop(held_play);
        assert_eq!(task.await.unwrap(), Some(5));
    }

    #[tokio::test]
    async fn device_switch_decode_failure_preserves_gapless_plan() {
        // S6-10：切设备在锁外解码失败时，原曲目的 gapless 预解码、请求序号、
        // epoch 与当前增益/路径都必须原样保留。
        let wav = create_tiny_wav();
        let decoder =
            DsdDecoder::new(wav.path().to_str().expect("utf8 path")).expect("tiny wav decodes");
        let sound = StreamingSoundData::from_decoder(decoder);
        let mut initial = test_gapless_with_path(Some("current.flac"));
        initial.request_seq = 7;
        initial.current_gain_db = -2.5;
        initial.prepared = Some(PreparedNext {
            source_path: "next.flac".to_string(),
            playback_path: "next.wav".to_string(),
            sound,
            duration: Some(0.01),
            gain_db: -5.0,
        });
        let play_lock = Mutex::new(());
        let handle = Mutex::new(Some(7u32));
        let gapless = Mutex::new(initial);
        let state = RwLock::new(test_player_state(PlaybackState::Playing, 0.6));
        let epoch = AtomicU64::new(3);

        let result = prepare_device_switch_playback(
            &play_lock,
            &handle,
            &gapless,
            &state,
            |_path| async move { Err::<u32, String>("decode failed".to_string()) },
        )
        .await;
        assert_eq!(result, Err("decode failed".to_string()));
        let g = gapless.lock().await;
        assert_eq!(g.request_seq, 7);
        assert!(g.prepared.is_some());
        assert_eq!(g.current_gain_db, -2.5);
        assert_eq!(g.current_playback_path.as_deref(), Some("current.flac"));
        assert_eq!(epoch.load(Ordering::Acquire), 3);
    }

    // ===== S6-08：ReplayGain / gapless / 普播衔接与切换边界 =====

    #[test]
    fn ordinary_play_clears_pending_gapless_and_sets_new_track_gain() {
        let epoch = AtomicU64::new(4);
        let mut g = test_gapless_with_path(Some("old.flac"));
        g.current_gain_db = -9.0;
        g.request_seq = 7;

        g.reset_for_track(&epoch, Some("new.flac".to_string()), -6.5);

        assert_eq!(g.request_seq, 0);
        assert!(g.prepared.is_none());
        assert_eq!(g.current_gain_db, -6.5);
        assert_eq!(g.current_playback_path.as_deref(), Some("new.flac"));
        assert_eq!(epoch.load(Ordering::Acquire), 5);
    }

    #[test]
    fn stop_resets_current_gain_and_playback_path() {
        let epoch = AtomicU64::new(2);
        let mut g = test_gapless_with_path(Some("song.flac"));
        g.current_gain_db = -7.25;
        g.request_seq = 3;

        g.reset_for_track(&epoch, None, 0.0);

        assert_eq!(g.request_seq, 0);
        assert!(g.prepared.is_none());
        assert_eq!(g.current_gain_db, 0.0);
        assert_eq!(g.current_playback_path, None);
        assert_eq!(epoch.load(Ordering::Acquire), 3);
    }

    #[test]
    fn seek_invalidation_keeps_current_gain_and_path() {
        // seek/选项刷新只清下一首计划，不得把当前曲目 ReplayGain 清零，
        // 否则 set_volume 会按 0 dB 错误计算当前曲目音量。
        let epoch = AtomicU64::new(3);
        let mut g = test_gapless_with_path(Some("song.flac"));
        g.current_gain_db = -7.25;
        g.request_seq = 5;

        g.clear_pending(&epoch);

        assert_eq!(g.request_seq, 0);
        assert!(g.prepared.is_none());
        assert_eq!(g.current_gain_db, -7.25);
        assert_eq!(g.current_playback_path.as_deref(), Some("song.flac"));
        assert_eq!(epoch.load(Ordering::Acquire), 4);
    }

    #[test]
    fn gapless_promotion_inherits_scheduled_track_gain() {
        let mut g = test_gapless_with_path(Some("song-a.flac"));
        g.current_gain_db = -9.0;

        g.apply_promoted_track("song-b.flac".to_string(), -2.5);

        assert_eq!(g.current_gain_db, -2.5);
        assert_eq!(g.current_playback_path.as_deref(), Some("song-b.flac"));
        assert!(g.prepared.is_none());
    }
}
