use std::sync::{
    atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering},
    Arc,
};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, Notify, RwLock};
use tracing::{debug, info, warn};

use crate::audio_decoder::{AudioDecoder, AudioDecoderError};
use crate::constants::PROGRESS_EMIT_INTERVAL_MS;
use crate::database::Database;
use crate::replay_gain::{self, ReplayGainMode};
use kira::{
    sound::streaming::{StreamingSoundData, StreamingSoundHandle},
    sound::PlaybackState as KiraPlaybackState,
    StartTime, Tween,
};
#[cfg(not(feature = "pro-formats"))]
use kira::{AudioManager, DefaultBackend};

#[cfg(feature = "pro-formats")]
type PlaybackManager = output::AudioEngine;
#[cfg(not(feature = "pro-formats"))]
type PlaybackManager = AudioManager<DefaultBackend>;

#[cfg(feature = "pro-formats")]
mod automix;
#[cfg(feature = "pro-formats")]
mod automix_analysis;
#[cfg(all(test, feature = "pro-formats"))]
mod automix_eval_tests;
#[cfg(feature = "pro-formats")]
mod automix_key;
#[cfg(feature = "pro-formats")]
mod automix_limiter;
#[cfg(feature = "pro-formats")]
mod automix_producer;
#[cfg(all(test, feature = "pro-formats"))]
mod automix_render_tests;
#[cfg(feature = "pro-formats")]
mod automix_scoring;
#[cfg(feature = "pro-formats")]
mod automix_stretch;
#[cfg(feature = "pro-formats")]
mod automix_structure;
mod coordination;
mod gapless;
mod intent;
mod output;
mod settlement;
mod state;

#[cfg(test)]
mod tests;

use coordination::{
    decide_device_switch_commit, lock_play_and_handle, prepare_device_switch_playback,
    refresh_current_gain_outside_locks, DeviceSwitchCommitDecision,
};
use gapless::{
    decide_gapless_prepare, GaplessPrepareAction, GaplessState, PreparedNext, ScheduledNext,
};
use intent::{PlayCommit, PlayIntent};
use output::{build_audio_manager, resolve_output_device, BuiltAudioManager};
use settlement::PlaySettlement;
use state::{effective_decibels, file_name_for_log};

#[cfg(feature = "pro-formats")]
use automix::{AutoMixControllerContext, AutoMixShared};
#[cfg(feature = "pro-formats")]
pub use automix::{AutoMixMode, AutoMixPrewarmProgress};
#[cfg(feature = "pro-formats")]
pub use automix_producer::{ProducerCandidate, ProducerPick};
#[cfg(not(feature = "aura-beta"))]
pub use output::{list_output_devices, OutputDeviceInfo};
pub use state::{PlaybackState, PlayerState};

const GAPLESS_SCHEDULE_LEAD_SECS: f64 = 0.8;
/// 退出前淡出当前音轨/已调度下一首/AutoMix outgoing 的时长；短淡出可消除波形截断爆音，
/// 正常退出也不会产生明显延迟。
const EXIT_AUDIO_FADE_OUT_DURATION: Duration = Duration::from_millis(40);
/// 淡出结束后等待音频线程刷完输出缓冲的时长，确保释放输出流前已经真正静音。
const EXIT_AUDIO_FLUSH_WAIT: Duration = Duration::from_millis(100);

fn exit_audio_fade_tween() -> Tween {
    Tween {
        duration: EXIT_AUDIO_FADE_OUT_DURATION,
        ..Default::default()
    }
}

/// 主句柄自然结束时如何推进下一首：
/// - 已按延迟排程的 Gapless 下一首优先；
/// - 否则若仍有预解码好的下一首，且 Gapless/AutoMix 至少一个处于开启状态，
///   直接起播兜底，避免 AutoMix 尚在分析/等待时本曲结束导致直接停播。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FinishedPromotion {
    Scheduled,
    PreparedFallback,
    None,
}

fn decide_finished_promotion(
    has_scheduled: bool,
    has_prepared: bool,
    gapless_enabled: bool,
    automix_active: bool,
) -> FinishedPromotion {
    if has_scheduled {
        FinishedPromotion::Scheduled
    } else if has_prepared && (gapless_enabled || automix_active) {
        FinishedPromotion::PreparedFallback
    } else {
        FinishedPromotion::None
    }
}

/// 进度循环的一步决策（S6-14）：
/// - `WaitForWake`：无句柄或应用层非 Playing（含暂停），等待状态变化唤醒，不轮询也不 emit；
/// - `HandleFinished`：kira 句柄已停止，做 gapless 衔接或收尾；
/// - `Tick { emit }`：仅 Playing 态按 200ms 节奏检查衔接/结束，并按 250ms 节流 emit。
///
/// 注意：活跃判断以应用层 `PlayerState` 为准，kira 的 `Pausing`/`Resuming`/
/// `WaitingToResume` 等过渡态仍归入 Tick，否则 resume 后的瞬时过渡态会因等不到
/// 下一次 notify 而让进度循环永久停在 WaitForWake。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ProgressLoopStep {
    WaitForWake,
    HandleFinished,
    Tick { emit: bool },
}

fn progress_loop_step(
    app_state: PlaybackState,
    kira_state: KiraPlaybackState,
    emit_due: bool,
) -> ProgressLoopStep {
    if kira_state == KiraPlaybackState::Stopped {
        ProgressLoopStep::HandleFinished
    } else if app_state == PlaybackState::Playing {
        ProgressLoopStep::Tick { emit: emit_due }
    } else {
        ProgressLoopStep::WaitForWake
    }
}

/// S6-15：解码阶段对 play 请求有效性的检查点。
///
/// 在解码前、解码后（读 ReplayGain 前）各检查一次代数；过期请求返回
/// `Superseded`，既不等于解码失败，也不得触碰新请求的播放状态。
#[derive(Debug)]
enum PlayPreparation<D> {
    Ready { decoder: D, gain_db: f64 },
    Superseded,
}

fn prepare_play_track<D, Decode, ReadGain>(
    intent: &PlayIntent,
    request_generation: u64,
    gain_mode: ReplayGainMode,
    decode: Decode,
    read_gain: ReadGain,
) -> Result<PlayPreparation<D>, String>
where
    Decode: FnOnce() -> Result<D, String>,
    ReadGain: FnOnce() -> f64,
{
    if intent.commit_decision(request_generation) == PlayCommit::Abort {
        return Ok(PlayPreparation::Superseded);
    }
    let decoder = decode()?;
    if intent.commit_decision(request_generation) == PlayCommit::Abort {
        return Ok(PlayPreparation::Superseded);
    }
    let gain_db = if gain_mode == ReplayGainMode::Off {
        0.0
    } else {
        read_gain()
    };
    if intent.commit_decision(request_generation) == PlayCommit::Abort {
        return Ok(PlayPreparation::Superseded);
    }
    Ok(PlayPreparation::Ready { decoder, gain_db })
}

/// S6-19：seek 时间校验（在 play_lock + handle 临界区内调用，duration 必须来自当前曲目）。
fn validate_seek_time(time: f64, duration: Option<f64>) -> Result<(), String> {
    if !time.is_finite() || time < 0.0 {
        return Err("Invalid seek time".to_string());
    }
    if let Some(duration) = duration {
        if duration > 0.0 && time > duration {
            return Err("Seek time exceeds duration".to_string());
        }
    }
    Ok(())
}

fn emit_playback_progress(app_handle: &AppHandle, position: f64, duration: Option<f64>) {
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

/// 构造播放失败事件载荷；携带前端发起命令时的播放操作代号（若提供），
/// 前端据此丢弃迟到的旧操作事件，避免误重置新播放状态。
fn playback_error_payload(message: &str, operation_id: Option<u64>) -> serde_json::Value {
    let mut payload = serde_json::json!({ "error": message });
    if let Some(id) = operation_id {
        payload["operationId"] = serde_json::json!(id);
    }
    payload
}

/// 记录最近一次前端播放操作代号（仅在前端显式携带时覆盖）。
fn record_client_operation(st: &mut PlayerState, operation_id: Option<u64>) {
    if operation_id.is_some() {
        st.client_operation_id = operation_id;
    }
}

fn emit_playback_error(app_handle: &AppHandle, message: &str, operation_id: Option<u64>) {
    if let Err(e) = app_handle.emit(
        "playback_error",
        playback_error_payload(message, operation_id),
    ) {
        warn!("Failed to emit playback_error: {}", e);
    }
}

pub struct AudioPlayer {
    /// 音频后端管理器；启动时没有可用音频设备时为 None（应用仍可正常打开，
    /// 首次播放或切换设备时再尝试初始化默认输出，避免无声卡 / 蓝牙未连接时启动崩溃）。
    manager: Arc<Mutex<Option<PlaybackManager>>>,
    handle: Arc<Mutex<Option<StreamingSoundHandle<AudioDecoderError>>>>,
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
    /// 进度循环唤醒信号（S6-14）：play/pause/resume/seek/stop/切设备等状态变化时通知，
    /// 空闲与暂停态等待该信号而不是定时轮询。
    progress_wake: Arc<Notify>,
    /// 播放结算后端唯一权威入口（S9-17）：统一写播放次数/最近播放/播放历史。
    settlement: PlaySettlement,
    /// AutoMix 过渡共享状态（仅 Pro 构建）
    #[cfg(feature = "pro-formats")]
    automix: Arc<AutoMixShared>,
}

impl AudioPlayer {
    pub fn new(
        app_handle: AppHandle,
        output_device: Option<String>,
        db: Database,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let device = resolve_output_device(output_device.as_deref())
            .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
        let built =
            build_audio_manager(device).map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
        Ok(Self::with_manager(app_handle, Some(built), db))
    }

    /// 无音频设备时仍创建可用的播放器外壳：所有控制命令正常返回，首次播放时再懒初始化。
    fn without_audio_device(app_handle: AppHandle, db: Database) -> Self {
        Self::with_manager(app_handle, None, db)
    }

    fn with_manager(app_handle: AppHandle, built: Option<BuiltAudioManager>, db: Database) -> Self {
        let mut initial_manager = None;
        #[cfg(feature = "pro-formats")]
        let mut initial_handles = None;
        if let Some(built) = built {
            #[cfg(feature = "pro-formats")]
            {
                let (manager, filters, limiter) = built.into_parts();
                let decks = manager.deck_eq_handles();
                initial_manager = Some(manager);
                initial_handles = Some((filters, limiter, decks));
            }
            #[cfg(not(feature = "pro-formats"))]
            {
                initial_manager = Some(built.into_parts());
            }
        }
        let manager = Arc::new(Mutex::new(initial_manager));
        let state = Arc::new(RwLock::new(PlayerState {
            state: PlaybackState::Stopped,
            volume: 0.8,
            position: 0.0,
            duration: None,
            current_path: None,
            client_operation_id: None,
        }));
        let handle = Arc::new(Mutex::new(None));
        let gapless = Arc::new(Mutex::new(GaplessState::default()));
        let gapless_enabled = Arc::new(AtomicBool::new(true));
        let replay_gain_mode = Arc::new(AtomicU8::new(ReplayGainMode::Off.to_u8()));
        let gapless_epoch = Arc::new(AtomicU64::new(0));
        let play_intent = Arc::new(PlayIntent::default());
        let play_lock = Arc::new(Mutex::new(()));
        let progress_wake = Arc::new(Notify::new());
        #[cfg(feature = "pro-formats")]
        let automix = AutoMixShared::with_database(db.clone());
        let settlement = PlaySettlement::new(db, app_handle.clone());
        #[cfg(feature = "pro-formats")]
        if let Some((filters, limiter, decks)) = initial_handles {
            automix.replace_output_handles(filters, limiter, decks);
        }

        // 启动进度循环 task：事件驱动唤醒 + 检测播放完成 + 仅 Playing 定期 emit + gapless 调度/衔接
        let progress_task = Self::start_progress_loop(
            handle.clone(),
            state.clone(),
            app_handle.clone(),
            gapless.clone(),
            manager.clone(),
            gapless_enabled.clone(),
            gapless_epoch.clone(),
            progress_wake.clone(),
            settlement.clone(),
            play_lock.clone(),
            #[cfg(feature = "pro-formats")]
            automix.clone(),
        );

        info!("Audio player initialized (kira backend)");
        Self {
            manager,
            handle,
            state,
            app_handle,
            progress_task,
            play_lock,
            play_intent,
            gapless,
            gapless_enabled,
            replay_gain_mode,
            gapless_epoch,
            progress_wake,
            settlement,
            #[cfg(feature = "pro-formats")]
            automix,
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
        handle: Arc<Mutex<Option<StreamingSoundHandle<AudioDecoderError>>>>,
        state: Arc<RwLock<PlayerState>>,
        app_handle: AppHandle,
        gapless: Arc<Mutex<GaplessState>>,
        manager: Arc<Mutex<Option<PlaybackManager>>>,
        gapless_enabled: Arc<AtomicBool>,
        gapless_epoch: Arc<AtomicU64>,
        wake: Arc<Notify>,
        settlement: PlaySettlement,
        _play_lock: Arc<Mutex<()>>,
        #[cfg(feature = "pro-formats")] automix: Arc<AutoMixShared>,
    ) -> tauri::async_runtime::JoinHandle<()> {
        // 用 tauri::async_runtime::spawn 而非 tokio::spawn：
        // AudioPlayer::new 在 Tauri setup 闭包中调用，此时主线程不在 Tokio runtime 上下文，
        // tokio::spawn 会 panic；tauri::async_runtime 内部使用 Tauri 管理的 Tokio runtime
        tauri::async_runtime::spawn(async move {
            let mut last_emit = tokio::time::Instant::now();
            let poll_interval = Duration::from_millis(200);

            loop {
                let mut handle_guard = handle.lock().await;
                let Some(sound_handle) = handle_guard.as_ref() else {
                    // 空闲态：无句柄时不轮询，等待 play/设备恢复等事件唤醒（S6-14）。
                    drop(handle_guard);
                    wake.notified().await;
                    continue;
                };

                let kira_state = sound_handle.state();
                let app_state = state.read().await.state;
                let emit_due = last_emit.elapsed().as_millis() >= PROGRESS_EMIT_INTERVAL_MS as u128;

                match progress_loop_step(app_state, kira_state, emit_due) {
                    ProgressLoopStep::WaitForWake => {
                        // 暂停/过渡态：不轮询、不 emit 周期进度，等 pause/resume/seek/切歌唤醒。
                        drop(handle_guard);
                        wake.notified().await;
                        continue;
                    }
                    ProgressLoopStep::HandleFinished => {
                        // 若主句柄自然结束，结束可能残留的 AutoMix outgoing，避免旧曲继续发声。
                        #[cfg(feature = "pro-formats")]
                        automix.cancel_transition_only().await;
                        // 播放完成检测：优先切换已排程的 Gapless 下一首；若 AutoMix 已占用过渡但
                        // 尚未起播（例如仍在分析/等待），则直接起播预解码好的下一首兜底，避免停播。
                        #[cfg(feature = "pro-formats")]
                        let automix_active = automix.mode() != AutoMixMode::Off;
                        #[cfg(not(feature = "pro-formats"))]
                        let automix_active = false;
                        let promoted = {
                            let mut g = gapless.lock().await;
                            let promotion = decide_finished_promotion(
                                g.scheduled.is_some(),
                                g.prepared.is_some(),
                                gapless_enabled.load(Ordering::Acquire),
                                automix_active,
                            );
                            match promotion {
                                FinishedPromotion::Scheduled => {
                                    g.scheduled.take().map(|scheduled| {
                                        let ScheduledNext {
                                            source_path,
                                            playback_path,
                                            handle,
                                            duration,
                                            gain_db,
                                        } = scheduled;
                                        g.apply_promoted_track(playback_path, gain_db, 1.0);
                                        (handle, source_path, duration)
                                    })
                                }
                                FinishedPromotion::PreparedFallback => {
                                    if let Some(prepared) = g.prepared.take() {
                                        let PreparedNext {
                                            source_path,
                                            playback_path,
                                            sound,
                                            duration,
                                            gain_db,
                                        } = prepared;
                                        let volume = state.read().await.volume;
                                        let mut mgr_guard = manager.lock().await;
                                        if let Some(mgr) = mgr_guard.as_mut() {
                                            let target_db = effective_decibels(volume, gain_db);
                                            match mgr.play(sound.volume(target_db)) {
                                                Ok(handle) => {
                                                    g.apply_promoted_track(
                                                        playback_path,
                                                        gain_db,
                                                        1.0,
                                                    );
                                                    info!(
                                                        "AutoMix prepared fallback started next track ({source_path})"
                                                    );
                                                    Some((handle, source_path, duration))
                                                }
                                                Err(e) => {
                                                    warn!(
                                                        "AutoMix prepared fallback failed to play next track: {e}"
                                                    );
                                                    let _ = app_handle.emit(
                                                        "gapless_schedule_failed",
                                                        serde_json::json!({ "path": source_path }),
                                                    );
                                                    None
                                                }
                                            }
                                        } else {
                                            warn!(
                                                "AutoMix prepared fallback skipped: no audio output manager"
                                            );
                                            g.prepared = Some(PreparedNext {
                                                source_path,
                                                playback_path,
                                                sound,
                                                duration,
                                                gain_db,
                                            });
                                            None
                                        }
                                    } else {
                                        None
                                    }
                                }
                                FinishedPromotion::None => None,
                            }
                        };
                        if let Some((next_handle, source_path, duration)) = promoted {
                            // S9-17：在 handle 锁内原子结算上一首（completed=true）并为下一首开启新会话计数，
                            // 避免与并发 play/stop 交错造成历史或计数重复/丢失。
                            let (previous_position, previous_duration) = {
                                let st = state.read().await;
                                (st.position, st.duration)
                            };
                            settlement.advance_session(
                                previous_duration.unwrap_or(previous_position),
                                &source_path,
                            );
                            *handle_guard = Some(next_handle);
                            drop(handle_guard);
                            last_emit = tokio::time::Instant::now();
                            gapless_epoch.fetch_add(1, Ordering::AcqRel);
                            {
                                let mut st = state.write().await;
                                st.state = PlaybackState::Playing;
                                st.position = 0.0;
                                st.duration = duration;
                                st.current_path = Some(source_path.clone());
                            }
                            let _ = app_handle.emit(
                                "gapless_advanced",
                                serde_json::json!({
                                    "path": source_path,
                                    "duration": duration.unwrap_or(0.0)
                                }),
                            );
                            emit_playback_progress(&app_handle, 0.0, duration);
                            info!("Gapless advanced to next track");
                            continue;
                        }

                        let (finished_duration, last_position, finished_path) = {
                            let st = state.read().await;
                            (st.duration, st.position, st.current_path.clone())
                        };
                        // S9-17：自然结束在释放 handle 锁前结算当前会话，completed=true。
                        settlement.settle_active(finished_duration.unwrap_or(last_position), true);
                        *handle_guard = None;

                        // 持有 handle 锁直到 state 更新完成，防止 play() 在此期间插入并覆写 state
                        {
                            let mut st = state.write().await;
                            st.state = PlaybackState::Stopped;
                            st.position = 0.0;
                            st.duration = None;
                            st.current_path = None;
                        }
                        drop(handle_guard);

                        if let Err(e) = app_handle.emit(
                            "track_finished",
                            serde_json::json!({
                                "duration": finished_duration.unwrap_or(0.0),
                                "path": finished_path,
                            }),
                        ) {
                            debug!("Failed to emit track_finished: {}", e);
                        }
                        info!("Track finished (duration: {:?})", finished_duration);
                        continue;
                    }
                    ProgressLoopStep::Tick { emit } => {
                        // handle.position()/调度延迟使用 Kira 输出时间（真实墙钟秒）；状态与界面
                        // 进度始终使用原曲时间。整 Tick 持有 handle 锁期间当前曲倍率不会变化。
                        let playback_speed = gapless.lock().await.playback_speed();
                        #[cfg(feature = "pro-formats")]
                        if kira_state == KiraPlaybackState::Playing
                            && automix.mode() != AutoMixMode::Off
                            && !automix.is_busy()
                        {
                            let prepared = {
                                let g = gapless.lock().await;
                                g.prepared.as_ref().map(|p| p.identity())
                            };
                            if let Some(prepared) = prepared {
                                let position = sound_handle.position() * playback_speed;
                                let duration = state.read().await.duration;
                                let ctx = AutoMixControllerContext {
                                    automix: automix.clone(),
                                    handle: handle.clone(),
                                    manager: manager.clone(),
                                    gapless: gapless.clone(),
                                    state: state.clone(),
                                    play_lock: _play_lock.clone(),
                                    gapless_epoch: gapless_epoch.clone(),
                                    settlement: settlement.clone(),
                                    app_handle: app_handle.clone(),
                                };
                                let _ =
                                    automix::maybe_arm_and_spawn(ctx, position, duration, prepared)
                                        .await;
                            }
                        }

                        // Gapless 调度：真正处于 kira Playing（非暂停/恢复过渡态）且接近结尾时，
                        // 把预解码好的下一首按剩余时长延迟启动。
                        // AutoMix 开启时由过渡控制器接管；仅在它未接管/启动失败时保留兜底。
                        #[cfg(feature = "pro-formats")]
                        let automix_owns = {
                            let prepared_path = gapless
                                .lock()
                                .await
                                .prepared
                                .as_ref()
                                .map(|p| p.source_path.clone());
                            automix::owns_transition(&automix, prepared_path.as_deref())
                        };
                        #[cfg(not(feature = "pro-formats"))]
                        let automix_owns = false;
                        if kira_state == KiraPlaybackState::Playing
                            && gapless_enabled.load(Ordering::Acquire)
                            && !automix_owns
                        {
                            let position = sound_handle.position() * playback_speed;
                            let duration = state.read().await.duration;
                            if let Some(duration) = duration.filter(|d| *d > 0.0) {
                                let remaining = ((duration - position) / playback_speed).max(0.0);
                                if remaining <= GAPLESS_SCHEDULE_LEAD_SECS {
                                    let mut g = gapless.lock().await;
                                    if g.scheduled.is_none() && g.prepared.is_some() {
                                        let volume = state.read().await.volume;
                                        let mut mgr_guard = manager.lock().await;
                                        match mgr_guard.as_mut() {
                                            Some(mgr) => {
                                                let prepared =
                                                    g.prepared.take().expect("checked is_some");
                                                let failed_path = prepared.source_path.clone();
                                                let delay =
                                                    Duration::from_secs_f64(remaining.max(0.0));
                                                let sound = prepared
                                                    .sound
                                                    .start_time(StartTime::Delayed(delay));
                                                match mgr.play(sound) {
                                                    Ok(mut next_handle) => {
                                                        next_handle.set_volume(
                                                            effective_decibels(
                                                                volume,
                                                                prepared.gain_db,
                                                            ),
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
                                                        warn!(
                                                            "Failed to schedule gapless next track: {e}"
                                                        );
                                                        // 预解码已被 mgr.play 消费，通知前端重置
                                                        // gaplessPreparedKey，让临近结尾的进度事件可重新 prepare（C-18）。
                                                        let _ = app_handle.emit(
                                                            "gapless_schedule_failed",
                                                            serde_json::json!({
                                                                "path": failed_path
                                                            }),
                                                        );
                                                    }
                                                }
                                            }
                                            None => {
                                                // 没有可用输出后端时不 take prepared，保留到后续 tick 重试（C-18）。
                                                warn!(
                                                    "Gapless scheduling skipped: no audio output manager"
                                                );
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // 仅 Playing 周期 emit；先释放 handle 锁再 emit，避免持锁 IPC 拉长 pause/seek 等待
                        if emit {
                            last_emit = tokio::time::Instant::now();
                            let position = sound_handle.position() * playback_speed;
                            {
                                let mut st = state.write().await;
                                st.position = position;
                            }
                            let duration = state.read().await.duration;
                            drop(handle_guard);
                            emit_playback_progress(&app_handle, position, duration);
                        } else {
                            drop(handle_guard);
                        }

                        // 等待下一个 200ms 检查点，或被 play/pause/resume/seek/stop 等事件提前唤醒
                        tokio::select! {
                            _ = tokio::time::sleep(poll_interval) => {}
                            _ = wake.notified() => {}
                        }
                    }
                }
            }
        })
    }

    /// 播放新曲，并在领取代数后、等待 play_lock 前同步询问是否应以暂停态启动。
    ///
    /// S6-10：命令层解密期间收到 pause 时，把「取出准备态暂停位」的闭包传进来；
    /// `begin_play()` 先置在途标记，再调用闭包，随后如为暂停立即登记暂停意图。
    /// 这样 pause_song 无论在闭包前/后到达都有落点：之前置准备位由闭包消费，
    /// 之后看到在途标记由 `pause()` 登记暂停（与 S6-07 衔接），不存在
    /// “已取出暂停位但 play 尚未开始”的丢暂停窗口。句柄创建后保持暂停，可 resume。
    /// - `path`：实际用于解码播放的路径（加密曲为解密缓存路径）
    /// - `source_path`：曲库原始路径，仅用于 S9-17 播放结算；外部文件传 `None`（不写库）
    pub(crate) async fn play<F>(
        &self,
        path: &str,
        source_path: Option<&str>,
        operation_id: Option<u64>,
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

        // 手动播放新曲：立刻作废旧 AutoMix 过渡，避免旧 outgoing 与控制器残留。
        #[cfg(feature = "pro-formats")]
        self.automix.cancel_transition_only().await;

        // S6-15：在排队等 play_lock 之前就检查代数，已被新 play/stop 取代的请求
        // 不再排队、解码或读标签。
        if self.play_intent.commit_decision(request_generation) == PlayCommit::Abort {
            info!(
                "Play request superseded before waiting for play lock: {}",
                file_name_for_log(path)
            );
            return Err("Play request superseded".to_string());
        }

        // 串行化 play 操作，防止快速切歌时并发 play 导致旧音轨泄漏
        let _guard = self.play_lock.lock().await;

        // 排队期间可能已有新 play/stop 到来；拿到锁后再判一次，过期请求跳过解码。
        if self.play_intent.commit_decision(request_generation) == PlayCommit::Abort {
            info!(
                "Play request superseded while waiting for play lock: {}",
                file_name_for_log(path)
            );
            return Err("Play request superseded".to_string());
        }

        // 在阻塞线程中创建 decoder（文件 I/O + symphonia probe），同时读取 ReplayGain 标签。
        // S6-15：解码前/解码后/读标签后都检查请求代数；过期请求跳过后续标签读与解码。
        let path_owned = path.to_string();
        let gain_mode = self.replay_gain_mode();
        let intent = self.play_intent.clone();
        let decoded = tokio::task::spawn_blocking(move || {
            prepare_play_track(
                &intent,
                request_generation,
                gain_mode,
                || AudioDecoder::open(&path_owned).map_err(|e| e.to_string()),
                || replay_gain::read_replay_gain_db(&path_owned, gain_mode).unwrap_or(0.0),
            )
        })
        .await;
        let (decoder, gain_db) = match decoded {
            Ok(Ok(PlayPreparation::Ready { decoder, gain_db })) => (decoder, gain_db),
            Ok(Ok(PlayPreparation::Superseded)) => {
                info!(
                    "Play request superseded during preparation: {}",
                    file_name_for_log(path)
                );
                return Err("Play request superseded".to_string());
            }
            Ok(Err(error)) => {
                // 解码失败发生在提交判定前：若请求仍有效，消费本请求可能登记的暂停意图，
                // 避免 pause_pending 残留到后续流程（S6-05）；若已过期则不得触碰新请求状态。
                if self.play_intent.commit_decision(request_generation) == PlayCommit::Abort {
                    info!(
                        "Play request superseded after preparation failure: {}",
                        file_name_for_log(path)
                    );
                    return Err("Play request superseded".to_string());
                }
                self.play_intent.abort_inflight(request_generation);
                self.revert_deferred_state_if_no_handle().await;
                return Err(error);
            }
            Err(error) => {
                if self.play_intent.commit_decision(request_generation) == PlayCommit::Abort {
                    info!(
                        "Play request superseded after preparation join error: {}",
                        file_name_for_log(path)
                    );
                    return Err("Play request superseded".to_string());
                }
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
        let previous_position = self.state.read().await.position;
        let previous_speed = self.gapless.lock().await.playback_speed();
        if let Some(ref mut h) = *handle_guard {
            // 旧 handle 一旦真正停止，旧会话就应结算一次（completed=false）；
            // 若本次新播放最终失败，旧曲也不会再继续，因此这里立即结算。
            // handle.position() 是输出去速后的时间，结算写库统一使用原曲秒数。
            let position = h.position() * previous_speed;
            h.stop(Tween::default());
            self.settlement.settle_active(position, false);
        } else {
            // 正常情况下无旧 handle 时也无活跃会话；若存在则兜底结算，避免泄漏。
            self.settlement.settle_active(previous_position, false);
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
                Ok(built) => {
                    #[cfg(feature = "pro-formats")]
                    {
                        let (manager, filters, limiter) = built.into_parts();
                        let decks = manager.deck_eq_handles();
                        *manager_guard = Some(manager);
                        self.automix.replace_output_handles(filters, limiter, decks);
                    }
                    #[cfg(not(feature = "pro-formats"))]
                    {
                        *manager_guard = Some(built.into_parts());
                    }
                }
                Err(msg) => {
                    self.play_intent.abort_inflight(request_generation);
                    self.settlement.settle_active(previous_position, false);
                    drop(manager_guard);
                    drop(handle_guard);
                    {
                        let mut st = self.state.write().await;
                        st.state = PlaybackState::Stopped;
                        st.position = 0.0;
                        st.duration = None;
                        st.current_path = None;
                    }
                    emit_playback_error(&self.app_handle, &msg, operation_id);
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
                self.settlement.settle_active(previous_position, false);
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
                    st.current_path = None;
                }
                // 广播播放失败，让前端立即停止计时器/清掉播放态
                // （payload 结构与 resume() 的 playback_error 保持一致）。
                emit_playback_error(&self.app_handle, &msg, operation_id);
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
                    st.current_path = Some(source_path.unwrap_or(path).to_string());
                    record_client_operation(&mut st, operation_id);
                }
                if let Some(source_path) = source_path {
                    self.settlement.start_session(source_path);
                }
                drop(handle_guard);
                info!(
                    "Play committed as paused: {} (duration: {:?}s, replay_gain: {:.2}dB)",
                    file_name_for_log(path),
                    duration,
                    gain_db
                );
                // 与 Play 分支保持一致的初始进度事件序列
                emit_playback_progress(&self.app_handle, 0.0, duration);
                // S6-14：唤醒进度循环识别新状态（Paused 态会直接等待下一次事件）。
                self.progress_wake.notify_one();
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
                    st.current_path = Some(source_path.unwrap_or(path).to_string());
                    record_client_operation(&mut st, operation_id);
                }
                if let Some(source_path) = source_path {
                    self.settlement.start_session(source_path);
                }
                drop(handle_guard);

                info!(
                    "Playing: {} (duration: {:?}s, replay_gain: {:.2}dB)",
                    file_name_for_log(path),
                    duration,
                    gain_db
                );

                // emit 初始进度
                emit_playback_progress(&self.app_handle, 0.0, duration);
                // S6-14：唤醒空闲/暂停中等待的进度循环，立即进入 Playing 节奏。
                self.progress_wake.notify_one();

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
                st.current_path = None;
            }
        }
    }

    pub async fn pause(&self, operation_id: Option<u64>) -> Result<(), String> {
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
            #[cfg(feature = "pro-formats")]
            self.automix.pause_outgoing().await;
            let playback_speed = self.gapless.lock().await.playback_speed();
            let position = h.position() * playback_speed;

            // 已调度/已预解码的下一首都不能跨暂停保留：scheduled 无法可靠保持延迟启动，
            // prepared 若在恢复后新 prepare 失败时仍可能被调度（C-23）。统一清空并推进
            // epoch，恢复播放后由前端重新 prepare；当前曲目倍率由 clear_pending 保留。
            {
                let mut g = self.gapless.lock().await;
                g.clear_pending(&self.gapless_epoch);
            }

            let duration = {
                let mut st = self.state.write().await;
                st.state = PlaybackState::Paused;
                st.position = position;
                record_client_operation(&mut st, operation_id);
                st.duration
            };
            // S6-14：暂停瞬间发一次终态位置；在释放 handle 锁前 emit，避免紧接着的
            // resume/seek 进度事件先于暂停终态到达。之后进度循环进入 WaitForWake，
            // 不再周期 emit。
            emit_playback_progress(&self.app_handle, position, duration);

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
                record_client_operation(&mut st, operation_id);
                info!("Pause requested (no handle, deferred)");
            }
        }
        drop(handle_guard);
        // 唤醒进度循环重新判定：Playing → 立即停下等待事件。
        self.progress_wake.notify_one();
        Ok(())
    }

    pub async fn resume(&self, operation_id: Option<u64>) -> Result<(), String> {
        // 仅在 Paused 态恢复，避免幽灵播放/进度回跳
        let current_state = self.state.read().await.state;
        if current_state != PlaybackState::Paused {
            info!("Resume ignored in {:?} state (not Paused)", current_state);
            return Ok(());
        }

        let mut handle_guard = self.handle.lock().await;
        if let Some(ref mut h) = *handle_guard {
            h.resume(Tween::default());
            #[cfg(feature = "pro-formats")]
            self.automix.resume_outgoing().await;
            self.play_intent.clear_pause();

            {
                let mut st = self.state.write().await;
                st.state = PlaybackState::Playing;
                record_client_operation(&mut st, operation_id);
            }
            drop(handle_guard);
            // S6-14：立即唤醒进度循环恢复 Playing 周期 tick，无需等待固定轮询。
            self.progress_wake.notify_one();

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
                {
                    let mut st = self.state.write().await;
                    st.state = PlaybackState::Playing;
                    record_client_operation(&mut st, operation_id);
                }
                drop(handle_guard);
                self.progress_wake.notify_one();
                info!("Resume accepted while play in flight");
                return Ok(());
            }
            // 真正的 handle 丢失（音频输出流故障）
            warn!("Resume failed: no active sound handle");
            {
                let position = self.state.read().await.position;
                self.settlement.settle_active(position, false);
            }
            emit_playback_error(
                &self.app_handle,
                "Audio output stream lost, cannot resume",
                operation_id,
            );
            Err("Audio output stream lost, cannot resume".to_string())
        }
    }

    pub async fn stop(&self, operation_id: Option<u64>) -> Result<(), String> {
        self.play_intent.supersede();

        // 与 play() 串行化：否则 play 可能在 stop 清空 handle 后仍把 state
        // 写成 Playing，出现「界面在播放、实际无音频」的卡死态。
        let _play_guard = self.play_lock.lock().await;

        let stop_position = {
            let mut handle_guard = self.handle.lock().await;
            #[cfg(feature = "pro-formats")]
            self.automix.cancel_transition_only().await;
            let position = if let Some(ref mut h) = *handle_guard {
                // 会话结算/状态保存统一使用原曲秒数；handle.position() 是拉伸后的输出秒。
                let playback_speed = self.gapless.lock().await.playback_speed();
                let position = h.position() * playback_speed;
                h.stop(Tween::default());
                position
            } else {
                self.state.read().await.position
            };
            *handle_guard = None;

            let mut g = self.gapless.lock().await;
            g.reset_for_track(&self.gapless_epoch, None, 0.0);
            position
        };
        self.settlement.settle_active(stop_position, false);

        let mut st = self.state.write().await;
        st.state = PlaybackState::Stopped;
        st.position = 0.0;
        st.duration = None;
        st.current_path = None;
        record_client_operation(&mut st, operation_id);
        drop(st);
        // S6-14：唤醒进度循环立刻看到 handle=None 并进入空闲等待，不再空转轮询。
        self.progress_wake.notify_one();

        info!("Stopped");
        Ok(())
    }

    pub async fn seek(&self, time: f64) -> Result<(), String> {
        // S6-10：先等 play_lock（与 play/stop 相同的 play_lock → handle 加锁顺序），
        // 避免解码新曲期间把 seek 落到底层旧 handle/旧进度上，随后被新曲提交覆盖；
        // 等 play 提交后这里的 handle 就是新曲，seek 才会真正作用到目标曲目。
        let (_play_guard, mut handle_guard) =
            lock_play_and_handle(&self.play_lock, &self.handle).await;
        // S6-19：上界校验必须在同一 play_lock + handle 临界区内读取当前曲目 duration，
        // 命令层锁外读取旧/新曲时长会误拒或误判；无效时间也在锁内统一拒绝。
        let current_duration = self.state.read().await.duration;
        validate_seek_time(time, current_duration)?;
        if let Some(ref mut h) = *handle_guard {
            // 进度基准改变，已调度/预解码的下一首时间不再准确 → 作废，由前端重新 prepare；
            // 当前曲目的 ReplayGain、路径与锁调倍率保持不变。
            let playback_speed = {
                let mut g = self.gapless.lock().await;
                let speed = g.playback_speed();
                g.clear_pending(&self.gapless_epoch);
                speed
            };
            // seek 参数是原曲/歌词时间，Kira 需要拉伸后的输出秒。
            h.seek_to(time / playback_speed);
            #[cfg(feature = "pro-formats")]
            {
                let g = self.gapless.lock().await;
                let volume = self.state.read().await.volume;
                let base = effective_decibels(volume, g.current_gain_db);
                self.automix.cancel_with_handle(Some(h), base).await;
            }

            let duration = {
                let mut st = self.state.write().await;
                st.position = time;
                st.duration
            };
            // S6-14：seek 后立即发一次终态位置（暂停态同样适用）；在释放 handle 锁前
            // emit，保证与紧随其后的 play/pause 事件顺序一致。
            emit_playback_progress(&self.app_handle, time, duration);

            info!("Seeked to {:.1}s", time);
            drop(handle_guard);
            drop(_play_guard);
            // 唤醒循环重新判定状态：暂停态会继续 WaitForWake，不产生周期 emit。
            self.progress_wake.notify_one();
            return Ok(());
        }
        Ok(())
    }

    pub async fn set_volume(&self, volume: f32) -> Result<(), String> {
        let clamped = volume.clamp(0.0, 1.0);

        let mut handle_guard = self.handle.lock().await;
        let mut g = self.gapless.lock().await;
        if let Some(ref mut h) = *handle_guard {
            #[cfg(feature = "pro-formats")]
            let effective = clamped * self.automix.current_fade();
            #[cfg(not(feature = "pro-formats"))]
            let effective = clamped;
            #[cfg(feature = "pro-formats")]
            let gain_db = g.current_gain_db + self.automix.current_extra_db();
            #[cfg(not(feature = "pro-formats"))]
            let gain_db = g.current_gain_db;
            h.set_volume(effective_decibels(effective, gain_db), Tween::default());
        }
        if let Some(ref mut scheduled) = g.scheduled {
            scheduled.handle.set_volume(
                effective_decibels(clamped, scheduled.gain_db),
                Tween::default(),
            );
        }
        drop(g);
        drop(handle_guard);

        // AutoMix 过渡期间 outgoing 仍可能发声，音量/静音必须同步到旧曲，否则旧曲会按旧音量继续淡出。
        #[cfg(feature = "pro-formats")]
        self.automix.update_outgoing_volume(clamped).await;

        let mut st = self.state.write().await;
        st.volume = clamped;
        Ok(())
    }

    /// 制作人模式（随机热播）下一首选择：按当前曲 BPM 锚点筛选候选并热度加权随机。
    #[cfg(feature = "pro-formats")]
    pub async fn pick_producer_next(
        &self,
        current_path: &str,
        candidates: Vec<ProducerCandidate>,
    ) -> ProducerPick {
        self.automix
            .pick_producer_next(current_path, candidates)
            .await
    }

    /// 启动整库后台预热分析（仅 Pro 构建）；替换旧任务并立即返回初始进度。
    #[cfg(feature = "pro-formats")]
    pub async fn start_automix_prewarm(&self, paths: Vec<String>) -> AutoMixPrewarmProgress {
        self.automix
            .start_library_prewarm(paths, self.app_handle.clone())
            .await
    }

    /// 取消进行中的整库后台预热分析（仅 Pro 构建）。
    #[cfg(feature = "pro-formats")]
    pub async fn cancel_automix_prewarm(&self) -> AutoMixPrewarmProgress {
        self.automix.cancel_library_prewarm(&self.app_handle).await
    }

    /// 读取当前整库后台预热进度快照（仅 Pro 构建）。
    #[cfg(feature = "pro-formats")]
    pub async fn automix_prewarm_status(&self) -> AutoMixPrewarmProgress {
        self.automix.prewarm_status().await
    }

    /// 设置 AutoMix 档位（仅 Pro 构建）：取消进行中的过渡并把当前句柄恢复到正常播放状态。
    #[cfg(feature = "pro-formats")]
    pub async fn set_automix_mode(&self, mode: AutoMixMode) -> Result<(), String> {
        let _play_guard = self.play_lock.lock().await;
        let mut handle_guard = self.handle.lock().await;
        let g = self.gapless.lock().await;
        let volume = self.state.read().await.volume;
        let base_db = effective_decibels(volume, g.current_gain_db);
        self.automix
            .cancel_with_handle(handle_guard.as_mut(), base_db)
            .await;
        self.automix.store_mode(mode);
        #[cfg(feature = "pro-formats")]
        if mode != AutoMixMode::Off {
            // 播放途中开启或切换档位时，当前曲的曲尾/曲首预取批次此前可能没有启动，
            // 这里补发一次预取，避免等到临近曲尾才同步分析而错过尾静音提前量。
            let current = g.current_playback_path.clone();
            let next = g
                .prepared
                .as_ref()
                .map(|prepared| prepared.playback_path.clone())
                .unwrap_or_default();
            let epoch = self.automix.begin_prefetch_batch();
            let analysis_paths = automix::analysis_paths_for_mode(mode, current.as_deref(), &next);
            if !analysis_paths.is_empty() {
                automix::prefetch_analysis(self.automix.clone(), analysis_paths, epoch);
            }
            if mode.uses_current_beat_grid() {
                if let Some(path) = current.clone().filter(|path| !path.is_empty()) {
                    automix::prefetch_tail_beat(self.automix.clone(), path, epoch);
                }
            }
            if let Some(path) = current.filter(|path| !path.is_empty()) {
                automix::prefetch_tail_loudness(self.automix.clone(), path, epoch);
            }
            if !next.is_empty() {
                automix::prefetch_head_loudness(self.automix.clone(), next, epoch);
            }
        }
        info!("AutoMix mode set to {}", mode.as_str());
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
        // 播放选项变化时结束正在进行的 AutoMix 过渡，避免旧淡入曲线/增益残留。
        #[cfg(feature = "pro-formats")]
        {
            let mut handle_guard = self.handle.lock().await;
            let g = self.gapless.lock().await;
            let volume = self.state.read().await.volume;
            let base_db = effective_decibels(volume, g.current_gain_db);
            self.automix
                .cancel_with_handle(handle_guard.as_mut(), base_db)
                .await;
        }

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
            let decoder =
                AudioDecoder::open(&playback_path_for_decode).map_err(|e| e.to_string())?;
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
        #[cfg(feature = "pro-formats")]
        let preload_enabled =
            self.gapless_enabled.load(Ordering::Acquire) || self.automix.mode() != AutoMixMode::Off;
        #[cfg(not(feature = "pro-formats"))]
        let preload_enabled = self.gapless_enabled.load(Ordering::Acquire);
        let action = decide_gapless_prepare(
            epoch,
            self.gapless_epoch.load(Ordering::Acquire),
            request_seq,
            g.request_seq,
            preload_enabled,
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
        #[cfg(feature = "pro-formats")]
        let prepared_source = source_path.clone();
        #[cfg(feature = "pro-formats")]
        let analysis_paths = automix::analysis_paths_for_mode(
            self.automix.mode(),
            g.current_playback_path.as_deref(),
            &playback_path,
        );
        #[cfg(feature = "pro-formats")]
        let tail_beat_path = if self.automix.mode().uses_current_beat_grid() {
            g.current_playback_path
                .clone()
                .filter(|path| !path.is_empty())
        } else {
            None
        };
        // 所有 AutoMix 档位（含柔滑渐变）都预取当前曲尾与下一首曲首响度，供过渡期匹配。
        #[cfg(feature = "pro-formats")]
        let loudness_prefetch = if self.automix.mode() != AutoMixMode::Off {
            (
                g.current_playback_path
                    .clone()
                    .filter(|path| !path.is_empty()),
                Some(playback_path.clone()),
            )
        } else {
            (None, None)
        };
        g.prepared = Some(PreparedNext {
            source_path,
            playback_path,
            sound,
            duration,
            gain_db: replay_gain::clamp_gain_db(gain_db),
        });
        drop(g);
        #[cfg(feature = "pro-formats")]
        automix::note_prepared(&self.automix, &prepared_source).await;
        #[cfg(feature = "pro-formats")]
        let prefetch_epoch = self.automix.begin_prefetch_batch();
        #[cfg(feature = "pro-formats")]
        if !analysis_paths.is_empty() {
            automix::prefetch_analysis(self.automix.clone(), analysis_paths, prefetch_epoch);
        }
        #[cfg(feature = "pro-formats")]
        if let Some(path) = tail_beat_path {
            automix::prefetch_tail_beat(self.automix.clone(), path, prefetch_epoch);
        }
        #[cfg(feature = "pro-formats")]
        {
            let (current_loudness_path, next_loudness_path) = loudness_prefetch;
            if let Some(path) = current_loudness_path {
                automix::prefetch_tail_loudness(self.automix.clone(), path, prefetch_epoch);
            }
            if let Some(path) = next_loudness_path {
                automix::prefetch_head_loudness(self.automix.clone(), path, prefetch_epoch);
            }
        }
        debug!("Gapless next track prepared");
        Ok(())
    }

    /// 切换音频输出设备（None = 系统默认）。重建 kira AudioManager，并在原来正在播放/暂停时
    /// 从原位置恢复当前曲目。
    #[cfg_attr(feature = "aura-beta", allow(dead_code))]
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
            // 切换设备重建解码器时若当前曲目处于锁调拉伸倍率，需要恢复同样的倍率与
            // 源曲时间位置；倍率快照在锁外解码前读取，提交锁内复核倍率未变。
            let restore_speed = self.gapless.lock().await.playback_speed();
            let prepared = prepare_device_switch_playback(
                &self.play_lock,
                &self.handle,
                &self.gapless,
                &self.state,
                |path| async move {
                    tokio::task::spawn_blocking(
                        move || -> Result<(StreamingSoundData<AudioDecoderError>, Option<f64>), String> {
                            let decoder = AudioDecoder::open(&path)
                                .map_err(|e| format!("无法解码当前曲目: {e}"))?;
                            let sample_rate = decoder.sample_rate();
                            let num_frames = decoder.num_frames();
                            let duration = if sample_rate > 0 {
                                Some(num_frames as f64 / sample_rate as f64)
                            } else {
                                None
                            };
                            #[cfg(feature = "pro-formats")]
                            let sound = if (restore_speed - 1.0).abs() > 1e-6 {
                                let stretched =
                                    automix_stretch::WsolaStreamDecoder::new(decoder, restore_speed)
                                        .map_err(|e| {
                                            format!("无法恢复锁调播放倍率 {restore_speed:.4}x: {e:?}")
                                        })?;
                                StreamingSoundData::from_decoder(stretched)
                            } else {
                                StreamingSoundData::from_decoder(decoder)
                            };
                            #[cfg(not(feature = "pro-formats"))]
                            let sound = {
                                let _ = restore_speed;
                                StreamingSoundData::from_decoder(decoder)
                            };
                            Ok((sound, duration))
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

            let (prev_state, volume, state_position, client_operation_id) = {
                let st = self.state.read().await;
                (st.state, st.volume, st.position, st.client_operation_id)
            };
            let current_path = if prev_state == PlaybackState::Stopped {
                None
            } else {
                g.current_playback_path.clone()
            };
            let current_speed = g.playback_speed();
            let speed_changed =
                snapshot_path.is_some() && (current_speed - restore_speed).abs() > 1e-6;
            if decide_device_switch_commit(
                snapshot_path.as_deref(),
                prev_state,
                current_path.as_deref(),
            ) == DeviceSwitchCommitDecision::Retry
                || speed_changed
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
            #[cfg(feature = "pro-formats")]
            self.automix.cancel_transition_only().await;
            // 状态与结算统一用原曲秒数；起播 seek 用输出秒（源位置 / 恢复倍率）。
            let position = handle_guard
                .as_ref()
                .map(|h| h.position() * current_speed)
                .unwrap_or(state_position);
            let restore_output_position = position / current_speed;
            let gain_db = g.current_gain_db;

            if let Some(mut old_handle) = handle_guard.take() {
                old_handle.stop(Tween::default());
            }
            #[cfg(feature = "pro-formats")]
            if let Some(built) = new_manager.take() {
                let (manager, filters, limiter) = built.into_parts();
                let decks = manager.deck_eq_handles();
                {
                    let mut manager_guard = self.manager.lock().await;
                    *manager_guard = Some(manager);
                }
                self.automix.replace_output_handles(filters, limiter, decks);
            }
            #[cfg(not(feature = "pro-formats"))]
            {
                let mut manager_guard = self.manager.lock().await;
                *manager_guard = new_manager.take().map(BuiltAudioManager::into_parts);
            }

            let Some((_, (sound, duration))) = prepared else {
                self.progress_wake.notify_one();
                return Ok(());
            };
            let mut manager_guard = self.manager.lock().await;
            let play_result = match manager_guard.as_mut() {
                Some(manager) => {
                    let sound = sound.start_position(restore_output_position.max(0.0));
                    manager
                        .play(sound)
                        .map_err(|e| format!("恢复播放失败: {e}"))
                }
                None => Err("音频输出设备不可用".to_string()),
            };
            return match play_result {
                Ok(mut new_handle) => {
                    new_handle.set_volume(effective_decibels(volume, gain_db), Tween::default());
                    if prev_state == PlaybackState::Paused {
                        new_handle.pause(Tween::default());
                    }
                    *handle_guard = Some(new_handle);
                    {
                        let mut st = self.state.write().await;
                        st.position = position;
                        st.duration = duration;
                    }
                    emit_playback_progress(&self.app_handle, position, duration);
                    // S6-14：切设备恢复后唤醒进度循环（Playing 恢复 tick，Paused 保持等待）。
                    self.progress_wake.notify_one();
                    info!(
                        "Output device switched; restored at {:.1}s ({:?})",
                        position, prev_state
                    );
                    Ok(())
                }
                Err(message) => {
                    // C-18：与 play() 失败路径一致，丢弃失败的新后端，避免下次播放继续复用
                    // 坏 manager；同时回滚 state/handle，防止残留幽灵播放态。
                    *manager_guard = None;
                    drop(manager_guard);
                    self.settlement.settle_active(position, false);
                    {
                        let mut st = self.state.write().await;
                        st.state = PlaybackState::Stopped;
                        st.position = 0.0;
                        st.duration = None;
                        st.current_path = None;
                    }
                    self.progress_wake.notify_one();
                    emit_playback_error(&self.app_handle, &message, client_operation_id);
                    Err(message)
                }
            };
        }
    }

    /// 应用退出前淡出并停止当前曲目、已调度下一首和 AutoMix outgoing，等待输出缓冲静音后
    /// 再释放音频后端，并结算当前活跃会话、等待数据库写入完成（S9-17）。
    ///
    /// 若直接随进程退出销毁 Kira 输出流，正在播放的波形会在非零处被截断，产生类似拔设备的
    /// click/pop 声；先做短淡出并等待输出缓冲刷完，再释放 cpal 流可避免这种退出杂音。
    pub async fn shutdown_for_exit(&self) {
        // 先停掉进度循环，防止退出淡出过程中它又检测自然结束并提升 Gapless 下一首开始发声。
        self.progress_task.abort();
        self.play_intent.supersede();

        let fade_tween = exit_audio_fade_tween();
        let _play_guard = self.play_lock.lock().await;

        #[cfg(feature = "pro-formats")]
        let had_outgoing = self.automix.fade_out_outgoing_for_exit(fade_tween).await;
        #[cfg(not(feature = "pro-formats"))]
        let had_outgoing = false;

        // 进度任务已中止且持 play_lock，当前曲锁调倍率在退出淡出期间不会再变化；
        // 先取出倍率，把 handle 的输出秒换算回结算使用的原曲秒。
        let playback_speed = self.gapless.lock().await.playback_speed();
        let (position, had_active) = {
            let mut handle_guard = self.handle.lock().await;
            let had_active = handle_guard.is_some();
            let position = if let Some(ref mut h) = *handle_guard {
                let position = h.position() * playback_speed;
                h.stop(fade_tween);
                position
            } else {
                self.state.read().await.position
            };
            *handle_guard = None;
            (position, had_active)
        };

        let had_scheduled = {
            let mut g = self.gapless.lock().await;
            let had_scheduled = g.scheduled.is_some();
            self.gapless_epoch.fetch_add(1, Ordering::AcqRel);
            g.stop_scheduled_with_tween(fade_tween);
            g.prepared = None;
            g.request_seq = 0;
            had_scheduled
        };
        drop(_play_guard);

        if had_active || had_scheduled || had_outgoing {
            tokio::time::sleep(EXIT_AUDIO_FLUSH_WAIT).await;
        }
        // 已淡出并静音后再释放播放管理器；避免进程退出/析构时强拆仍在发声的 cpal 输出流。
        drop(self.manager.lock().await.take());

        // S9-17：退出前结算当前播放会话并等待历史/计数落盘。
        self.settlement.settle_active(position, false);
        self.settlement.flush().await;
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
    db: Database,
) -> Result<AudioPlayer, Box<dyn std::error::Error>> {
    info!("Initializing audio player...");
    let had_saved_device = output_device
        .as_deref()
        .is_some_and(|id| !id.trim().is_empty());
    if had_saved_device {
        info!("Using saved audio output device setting");
    }
    match AudioPlayer::new(app_handle.clone(), output_device, db.clone()) {
        Ok(player) => Ok(player),
        Err(e) if had_saved_device => {
            warn!("Saved audio output device unavailable ({e}); falling back to system default");
            match AudioPlayer::new(app_handle.clone(), None, db.clone()) {
                Ok(player) => Ok(player),
                Err(default_err) => {
                    // 没有任何可用输出设备时也不能让 setup 失败退出：保留播放器外壳，
                    // 首次播放 / 切换输出设备时再重试打开音频后端。
                    warn!("No audio output available at startup ({default_err}); starting in silent mode");
                    Ok(AudioPlayer::without_audio_device(app_handle, db))
                }
            }
        }
        Err(e) => {
            warn!("No audio output available at startup ({e}); starting in silent mode");
            Ok(AudioPlayer::without_audio_device(app_handle, db))
        }
    }
}
