//! Pro 版 AutoMix 自动混音过渡引擎。
//!
//! 仅在 `pro-formats`（Pro 构建）下编译。核心流程：
//! 1. 进度循环在当前曲目接近结尾、下一首已预解码时，生成一次性过渡令牌并启动控制器；
//! 2. 控制器按当前档位启动下一首、把上一首移入 outgoing 并在后台按曲线混合音量；
//! 3. 过渡完成后只保留新曲目，取消/暂停/切歌/seek 通过递增令牌代数使控制器退出。
//!
//! 当前已接入「柔滑渐变」与「节拍融合」两档；滤波冲切在后续提交中接入。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use kira::sound::streaming::StreamingSoundHandle;
use kira::{Decibels, PlaybackRate, Tween};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock};
use tracing::{info, warn};

use crate::audio_decoder::AudioDecoderError;

use super::automix_analysis::{analyze_file, match_tempo_rate, TrackAnalysis};
use super::gapless::{GaplessState, PreparedNext};
use super::settlement::PlaySettlement;
use super::state::{effective_decibels, PlaybackState, PlayerState};

/// AutoMix 档位。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutoMixMode {
    Off,
    Smooth,
    Beat,
    Filter,
}

impl AutoMixMode {
    pub fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "smooth" => Self::Smooth,
            "beat" => Self::Beat,
            "filter" => Self::Filter,
            _ => Self::Off,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Smooth => "smooth",
            Self::Beat => "beat",
            Self::Filter => "filter",
        }
    }

    fn to_u8(self) -> u8 {
        match self {
            Self::Off => 0,
            Self::Smooth => 1,
            Self::Beat => 2,
            Self::Filter => 3,
        }
    }

    fn from_u8(value: u8) -> Self {
        match value {
            1 => Self::Smooth,
            2 => Self::Beat,
            3 => Self::Filter,
            _ => Self::Off,
        }
    }
}

/// 柔滑渐变的目标重叠时长（秒）。
pub const SMOOTH_OVERLAP_SECS: f64 = 8.0;
/// 进度循环提前启动控制器的余量（秒）。
const ARM_LEAD_MARGIN_SECS: f64 = 0.35;
const TICK: Duration = Duration::from_millis(25);
/// 节拍融合：剩余不足 4 秒时不再等待下一个拍点，避免过渡过短。
const MIN_BEAT_OVERLAP_SECS: f64 = 4.0;
/// 节拍融合：过渡结束后恢复原速的渐变时长（毫秒）。
const RATE_RESTORE_MS: u64 = 600;
/// 分析缓存上限，超出时整体清空（旧曲目分析可重新计算）。
const ANALYSIS_CACHE_CAP: usize = 24;

/// 等功率交叉淡化曲线：A 出、B 入，满足 gain_a² + gain_b² = 1。
pub(crate) fn equal_power_gains(progress: f64) -> (f32, f32) {
    let x = progress.clamp(0.0, 1.0);
    let angle = x * std::f64::consts::FRAC_PI_2;
    (angle.cos() as f32, angle.sin() as f32)
}

/// 过渡的实际重叠时长：目标时长与当前剩余时长取较小值，并至少保留 1 秒。
pub(crate) fn effective_overlap_secs(remaining_secs: f64, desired_secs: f64) -> f64 {
    remaining_secs.clamp(1.0, desired_secs.max(1.0))
}

struct OutgoingTrack {
    handle: StreamingSoundHandle<AudioDecoderError>,
    gain_db: f64,
    generation: u64,
}

struct AutoMixRuntime {
    outgoing: Option<OutgoingTrack>,
    /// 上一次启动失败对应的下一首源路径；同一路径不反复尝试，让 Gapless 兜底。
    failed_source_path: Option<String>,
}

/// 跨命令共享的 AutoMix 状态（Arc 内部可变，供进度循环、控制器与播放控制并发访问）。
pub struct AutoMixShared {
    mode: AtomicU8,
    /// 过渡令牌代数：任何取消/切歌/seek/停止都会递增，使旧控制器自行退出。
    generation: AtomicU64,
    /// 0 = idle，1 = armed / running（含过渡期）。
    status: AtomicU8,
    /// 当前主句柄的淡入增益系数（0..=1），供 set_volume 计算实际 dB。
    current_fade_bits: AtomicU32,
    runtime: Mutex<AutoMixRuntime>,
    analysis_cache: Mutex<HashMap<String, Arc<TrackAnalysis>>>,
}

/// 启动控制器所需的外部句柄（由进度循环提供，全部为 Arc 克隆）。
pub struct AutoMixControllerContext {
    pub automix: Arc<AutoMixShared>,
    pub handle: Arc<Mutex<Option<StreamingSoundHandle<AudioDecoderError>>>>,
    pub manager: Arc<Mutex<Option<kira::AudioManager<kira::DefaultBackend>>>>,
    pub gapless: Arc<Mutex<GaplessState>>,
    pub state: Arc<RwLock<PlayerState>>,
    pub play_lock: Arc<Mutex<()>>,
    pub gapless_epoch: Arc<AtomicU64>,
    pub settlement: PlaySettlement,
    pub app_handle: AppHandle,
}

impl AutoMixShared {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            mode: AtomicU8::new(AutoMixMode::Off.to_u8()),
            generation: AtomicU64::new(0),
            status: AtomicU8::new(0),
            current_fade_bits: AtomicU32::new(1.0f32.to_bits()),
            runtime: Mutex::new(AutoMixRuntime {
                outgoing: None,
                failed_source_path: None,
            }),
            analysis_cache: Mutex::new(HashMap::new()),
        })
    }

    pub fn mode(&self) -> AutoMixMode {
        AutoMixMode::from_u8(self.mode.load(Ordering::Acquire))
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    pub fn is_busy(&self) -> bool {
        self.status.load(Ordering::Acquire) != 0
    }

    pub fn current_fade(&self) -> f32 {
        f32::from_bits(self.current_fade_bits.load(Ordering::Acquire))
    }

    fn set_current_fade(&self, fade: f32) {
        self.current_fade_bits
            .store(fade.clamp(0.0, 1.0).to_bits(), Ordering::Release);
    }

    /// 设置档位本身（不做取消/复位；调用方需先处理正在进行的过渡）。
    pub fn store_mode(&self, mode: AutoMixMode) {
        self.mode.store(mode.to_u8(), Ordering::SeqCst);
    }

    /// 恢复普通播放：取消控制器令牌、停掉 outgoing、重置淡入系数。
    pub async fn cancel_transition_only(&self) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        self.status.store(0, Ordering::Release);
        self.set_current_fade(1.0);
        let mut rt = self.runtime.lock().await;
        if let Some(mut outgoing) = rt.outgoing.take() {
            outgoing.handle.stop(Tween::default());
        }
    }

    /// 取消过渡并将当前主句柄恢复为正常音量与 1× 速率（seek / 切档位等场景）。
    pub async fn cancel_with_handle(
        &self,
        handle: Option<&mut StreamingSoundHandle<AudioDecoderError>>,
        base_db: Decibels,
    ) {
        self.cancel_transition_only().await;
        if let Some(handle) = handle {
            handle.set_playback_rate(PlaybackRate(1.0), Tween::default());
            handle.set_volume(base_db, Tween::default());
        }
    }

    pub async fn pause_outgoing(&self) {
        let mut rt = self.runtime.lock().await;
        if let Some(outgoing) = rt.outgoing.as_mut() {
            outgoing.handle.pause(Tween::default());
        }
    }

    pub async fn resume_outgoing(&self) {
        let mut rt = self.runtime.lock().await;
        if let Some(outgoing) = rt.outgoing.as_mut() {
            outgoing.handle.resume(Tween::default());
        }
    }

    async fn try_arm(&self, source_path: &str) -> Option<u64> {
        let mut rt = self.runtime.lock().await;
        if self.is_busy() {
            return None;
        }
        if rt.failed_source_path.as_deref() == Some(source_path) {
            return None;
        }
        rt.failed_source_path = None;
        let generation = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        self.status.store(1, Ordering::Release);
        self.set_current_fade(1.0);
        Some(generation)
    }

    async fn mark_failed(&self, generation: u64, source_path: Option<String>) {
        if self.generation.load(Ordering::Acquire) != generation {
            return;
        }
        self.status.store(0, Ordering::Release);
        self.set_current_fade(1.0);
        if let Some(path) = source_path {
            let mut rt = self.runtime.lock().await;
            rt.failed_source_path = Some(path);
        }
    }

    /// 读取缓存的分析结果；未命中时在阻塞线程池解码分析并写入缓存。
    async fn ensure_analysis(&self, path: &str) -> Option<Arc<TrackAnalysis>> {
        if path.is_empty() {
            return None;
        }
        {
            let cache = self.analysis_cache.lock().await;
            if let Some(found) = cache.get(path) {
                return Some(found.clone());
            }
        }
        let path_owned = path.to_string();
        let result = tokio::task::spawn_blocking(move || analyze_file(&path_owned)).await;
        let analysis = match result {
            Ok(Ok(analysis)) => analysis,
            Ok(Err(err)) => {
                warn!("AutoMix 音频分析失败（{path}）：{err}");
                return None;
            }
            Err(err) => {
                warn!("AutoMix 音频分析任务异常（{path}）：{err}");
                return None;
            }
        };
        let arc = Arc::new(analysis);
        {
            let mut cache = self.analysis_cache.lock().await;
            if cache.len() >= ANALYSIS_CACHE_CAP {
                cache.clear();
            }
            cache.insert(path.to_string(), arc.clone());
        }
        Some(arc)
    }

    async fn clear_failed_if_preparing(&self, source_path: &str) {
        let mut rt = self.runtime.lock().await;
        if rt.failed_source_path.as_deref() != Some(source_path) {
            rt.failed_source_path = None;
        }
    }
}

/// 在后台预分析需要节拍/起音信息的曲目，不阻塞预解码与播放控制。
pub fn prefetch_analysis(automix: Arc<AutoMixShared>, paths: Vec<String>) {
    tauri::async_runtime::spawn(async move {
        for path in paths {
            if path.is_empty() {
                continue;
            }
            let cached = {
                let cache = automix.analysis_cache.lock().await;
                cache.contains_key(&path)
            };
            if !cached {
                let _ = automix.ensure_analysis(&path).await;
            }
        }
    });
}

/// 判断是否应启动 AutoMix 控制器（进度循环每 200ms 调用）。
/// 返回 true 表示已占用过渡令牌并已 spawn 控制器。
pub async fn maybe_arm_and_spawn(
    ctx: AutoMixControllerContext,
    position: f64,
    duration: Option<f64>,
    prepared_source_path: String,
) -> bool {
    let mode = ctx.automix.mode();
    if mode == AutoMixMode::Off {
        return false;
    }
    let Some(duration) = duration.filter(|d| *d > 0.0) else {
        return false;
    };
    let remaining = duration - position;
    if remaining > SMOOTH_OVERLAP_SECS + ARM_LEAD_MARGIN_SECS || remaining < -0.2 {
        return false;
    }
    let Some(generation) = ctx.automix.try_arm(&prepared_source_path).await else {
        return false;
    };
    tauri::async_runtime::spawn(async move {
        run_controller(ctx, generation, mode, prepared_source_path).await;
    });
    true
}

/// 进度循环是否应跳过传统 Gapless 延迟调度（AutoMix 开启且尚未失败兜底时）。
pub fn owns_transition(automix: &AutoMixShared, prepared_source_path: Option<&str>) -> bool {
    if automix.mode() == AutoMixMode::Off {
        return false;
    }
    if automix.is_busy() {
        return true;
    }
    // 失败标记存在时允许传统 Gapless 兜底
    if let Some(path) = prepared_source_path {
        if let Ok(rt) = automix.runtime.try_lock() {
            return rt.failed_source_path.as_deref() != Some(path);
        }
    }
    true
}

#[derive(Debug, Clone, Copy)]
struct TransitionPlan {
    mode: AutoMixMode,
    /// 目标重叠时长上限（秒），实际按当前剩余时长收紧。
    overlap_target: f64,
    /// 下一首过渡期间的播放倍率（柔滑渐变为 1.0）。
    rate_b: f64,
    /// 下一首起播前 seek 到的位置（秒，0 表示从曲目开头播放）。
    start_offset_b: f64,
}

impl TransitionPlan {
    fn smooth() -> Self {
        Self {
            mode: AutoMixMode::Smooth,
            overlap_target: SMOOTH_OVERLAP_SECS,
            rate_b: 1.0,
            start_offset_b: 0.0,
        }
    }

    fn restores_rate(&self) -> bool {
        (self.rate_b - 1.0).abs() > 1e-4
    }
}

async fn run_controller(
    ctx: AutoMixControllerContext,
    generation: u64,
    mode: AutoMixMode,
    source_path: String,
) {
    let (current_playback_path, next_playback_path) = {
        let g = ctx.gapless.lock().await;
        (
            g.current_playback_path.clone(),
            g.prepared.as_ref().map(|p| p.playback_path.clone()),
        )
    };

    let mut plan = TransitionPlan::smooth();
    let mut wait_beat: Option<Arc<TrackAnalysis>> = None;

    if matches!(mode, AutoMixMode::Beat | AutoMixMode::Filter) {
        let next_analysis = match next_playback_path.as_deref() {
            Some(path) => ctx.automix.ensure_analysis(path).await,
            None => None,
        };
        let current_analysis = match current_playback_path.as_deref() {
            Some(path) => ctx.automix.ensure_analysis(path).await,
            None => None,
        };
        if ctx.automix.generation() != generation {
            return;
        }
        if ctx.automix.mode() != mode {
            ctx.automix.mark_failed(generation, None).await;
            return;
        }
        if mode == AutoMixMode::Beat {
            match (current_analysis, next_analysis) {
                (Some(a), Some(b)) if a.is_reliable() && b.is_reliable() => {
                    if let Some(rate) = match_tempo_rate(a.bpm, b.bpm) {
                        let start_offset = b.beat_entry_offset();
                        plan = TransitionPlan {
                            mode,
                            overlap_target: SMOOTH_OVERLAP_SECS,
                            rate_b: rate,
                            start_offset_b: start_offset,
                        };
                        wait_beat = Some(a.clone());
                        info!(
                            "AutoMix beat plan: A {:.1} BPM, B {:.1} BPM, rate {:.3}, B entry {:.2}s",
                            a.bpm, b.bpm, rate, start_offset
                        );
                    } else {
                        info!(
                            "AutoMix beat fallback to smooth: tempo mismatch A {:.1} BPM, B {:.1} BPM",
                            a.bpm, b.bpm
                        );
                    }
                }
                _ => {
                    info!("AutoMix beat fallback to smooth: analysis unavailable or low confidence");
                }
            }
        }
    }

    // 等待过渡起点：柔滑渐变按剩余时长触发；节拍融合等到触发后的第一个 A 拍点。
    let mut beat_target: Option<f64> = None;
    loop {
        if ctx.automix.generation() != generation {
            return;
        }
        if ctx.automix.mode() != mode {
            ctx.automix.mark_failed(generation, None).await;
            return;
        }
        let app_state = ctx.state.read().await.state;
        if app_state == PlaybackState::Stopped {
            ctx.automix.mark_failed(generation, Some(source_path)).await;
            return;
        }
        if app_state == PlaybackState::Paused {
            tokio::time::sleep(TICK).await;
            continue;
        }
        let position = {
            let handle = ctx.handle.lock().await;
            handle.as_ref().map(|h| h.position()).unwrap_or(0.0)
        };
        let duration = ctx.state.read().await.duration;
        let remaining = duration.map(|d| d - position).unwrap_or(0.0);

        if let Some(a) = wait_beat.as_ref() {
            if beat_target.is_none() && remaining <= plan.overlap_target + 0.01 {
                let delay = a.time_to_next_beat(position);
                if delay > 0.03 && remaining - delay >= MIN_BEAT_OVERLAP_SECS {
                    beat_target = Some(position + delay);
                } else {
                    break;
                }
            }
            if let Some(target) = beat_target {
                if position >= target - 0.015 {
                    break;
                }
            }
        } else if remaining <= plan.overlap_target {
            break;
        }
        tokio::time::sleep(TICK).await;
    }

    if let Err(err) = start_transition(&ctx, generation, &source_path, plan).await {
        warn!("AutoMix 启动失败（{err}）；交回普通播放兜底");
        ctx.automix.mark_failed(generation, Some(source_path)).await;
    }
}

/// 启动一次双 deck 过渡：把下一首以静音起播并提升为当前句柄，旧曲移入 outgoing 后按等功率曲线淡化。
async fn start_transition(
    ctx: &AutoMixControllerContext,
    generation: u64,
    source_path: &str,
    plan: TransitionPlan,
) -> Result<(), String> {
    let _play_guard = ctx.play_lock.lock().await;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".to_string());
    }
    let mut handle_guard = ctx.handle.lock().await;
    let mut g = ctx.gapless.lock().await;
    let Some(prepared) = g.prepared.take() else {
        return Err("no prepared next track".to_string());
    };
    let (app_state, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.duration)
    };
    if app_state != PlaybackState::Playing {
        g.prepared = Some(prepared);
        return Err("player not playing".to_string());
    }
    let position = handle_guard.as_ref().map(|h| h.position()).unwrap_or(0.0);
    let remaining = duration
        .map(|d| d - position)
        .unwrap_or(plan.overlap_target);
    let overlap = effective_overlap_secs(remaining, plan.overlap_target);
    let gain_a = g.current_gain_db;
    let PreparedNext {
        source_path: next_source_path,
        playback_path: next_playback_path,
        sound: next_sound,
        duration: next_duration,
        gain_db: gain_b,
    } = prepared;

    // 下一首入场位置不合法（接近结尾）时回到曲首，避免一入场就结束。
    let start_offset = if plan.start_offset_b < 0.02
        || next_duration
            .map(|d| plan.start_offset_b >= (d - 2.0).max(0.0))
            .unwrap_or(false)
    {
        0.0
    } else {
        plan.start_offset_b
    };

    let mut manager_guard = ctx.manager.lock().await;
    let Some(manager) = manager_guard.as_mut() else {
        g.prepared = Some(PreparedNext {
            source_path: next_source_path,
            playback_path: next_playback_path,
            sound: next_sound,
            duration: next_duration,
            gain_db: gain_b,
        });
        return Err("no audio output manager".to_string());
    };
    let mut next_handle = match manager.play(next_sound) {
        Ok(handle) => handle,
        Err(e) => {
            return Err(format!("play next failed: {e}"));
        }
    };
    next_handle.set_volume(Decibels::SILENCE, Tween::default());
    if start_offset > 0.0 {
        next_handle.seek_to(start_offset);
    }
    if plan.rate_b != 1.0 {
        next_handle.set_playback_rate(PlaybackRate(plan.rate_b), Tween::default());
    }
    drop(manager_guard);

    let Some(outgoing_handle) = handle_guard.take() else {
        next_handle.stop(Tween::default());
        return Err("no current sound handle".to_string());
    };

    // 提升下一首为当前曲目
    *handle_guard = Some(next_handle);
    g.apply_promoted_track(next_playback_path, gain_b);
    g.stop_scheduled();
    ctx.settlement
        .advance_session(duration.unwrap_or(position), &next_source_path);
    ctx.gapless_epoch.fetch_add(1, Ordering::AcqRel);
    {
        let mut st = ctx.state.write().await;
        st.state = PlaybackState::Playing;
        st.position = start_offset;
        st.duration = next_duration;
    }
    drop(handle_guard);
    drop(g);

    let _ = ctx.app_handle.emit(
        "automix_advanced",
        serde_json::json!({
            "path": next_source_path,
            "duration": next_duration.unwrap_or(0.0),
            "position": start_offset,
            "mode": plan.mode.as_str()
        }),
    );
    let _ = ctx.app_handle.emit(
        "playback_progress",
        serde_json::json!({
            "position": start_offset,
            "duration": next_duration.unwrap_or(0.0)
        }),
    );

    {
        let mut rt = ctx.automix.runtime.lock().await;
        rt.outgoing = Some(OutgoingTrack {
            handle: outgoing_handle,
            gain_db: gain_a,
            generation,
        });
    }
    ctx.automix.set_current_fade(0.0);
    ctx.automix.status.store(1, Ordering::Release);
    info!(
        "AutoMix {} transition started (overlap {:.2}s, rate {:.3}, offset {:.2}s, src {})",
        plan.mode.as_str(),
        overlap,
        plan.rate_b,
        start_offset,
        source_path
    );

    run_equal_power_fade(
        ctx,
        generation,
        overlap,
        gain_b,
        plan.restores_rate(),
        plan.mode,
    )
    .await;
    Ok(())
}

async fn run_equal_power_fade(
    ctx: &AutoMixControllerContext,
    generation: u64,
    overlap: f64,
    gain_b: f64,
    restore_rate: bool,
    mode: AutoMixMode,
) {
    let mut elapsed = 0.0f64;
    let mut last = Instant::now();
    loop {
        if ctx.automix.generation() != generation {
            break;
        }
        let app_state = ctx.state.read().await.state;
        if app_state == PlaybackState::Stopped {
            break;
        }
        if app_state == PlaybackState::Paused {
            last = Instant::now();
            tokio::time::sleep(TICK).await;
            continue;
        }
        let now = Instant::now();
        elapsed += now.duration_since(last).as_secs_f64();
        last = now;
        let progress = (elapsed / overlap.max(0.001)).clamp(0.0, 1.0);
        let (fade_a, fade_b) = equal_power_gains(progress);
        let volume = ctx.state.read().await.volume;
        ctx.automix.set_current_fade(fade_b);

        {
            let mut handle = ctx.handle.lock().await;
            if let Some(h) = handle.as_mut() {
                h.set_volume(effective_decibels(volume * fade_b, gain_b), Tween::default());
            }
        }
        {
            let mut rt = ctx.automix.runtime.lock().await;
            if let Some(outgoing) = rt.outgoing.as_mut() {
                if outgoing.generation == generation {
                    outgoing.handle.set_volume(
                        effective_decibels(volume * fade_a, outgoing.gain_db),
                        Tween::default(),
                    );
                }
            }
        }
        if progress >= 1.0 {
            break;
        }
        tokio::time::sleep(TICK).await;
    }

    if ctx.automix.generation() == generation {
        // 正常收尾：主句柄恢复目标音量与 1.0× 原速，停止并释放 outgoing。
        let volume = ctx.state.read().await.volume;
        {
            let mut handle = ctx.handle.lock().await;
            if let Some(h) = handle.as_mut() {
                h.set_volume(effective_decibels(volume, gain_b), Tween::default());
                if restore_rate {
                    h.set_playback_rate(
                        PlaybackRate(1.0),
                        Tween {
                            duration: Duration::from_millis(RATE_RESTORE_MS),
                            ..Default::default()
                        },
                    );
                } else {
                    h.set_playback_rate(PlaybackRate(1.0), Tween::default());
                }
            }
        }
        let mut rt = ctx.automix.runtime.lock().await;
        if let Some(mut outgoing) = rt.outgoing.take() {
            if outgoing.generation == generation {
                outgoing.handle.stop(Tween::default());
            } else {
                rt.outgoing = Some(outgoing);
            }
        }
        ctx.automix.status.store(0, Ordering::Release);
        ctx.automix.set_current_fade(1.0);
        info!("AutoMix {} transition finished", mode.as_str());
    }
}

/// 准备下一首时，若该路径上次 AutoMix 失败过，新 prepare 视为新的尝试。
pub async fn note_prepared(automix: &AutoMixShared, source_path: &str) {
    automix.clear_failed_if_preparing(source_path).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equal_power_curve_keeps_constant_power() {
        for step in 0..=20 {
            let progress = step as f64 / 20.0;
            let (a, b) = equal_power_gains(progress);
            let power = a * a + b * b;
            assert!(
                (power - 1.0).abs() < 1e-4,
                "progress {progress} power {power}"
            );
        }
        assert_eq!(equal_power_gains(0.0), (1.0, 0.0));
        let (a, b) = equal_power_gains(1.0);
        assert!(a.abs() < 1e-6);
        assert!((b - 1.0).abs() < 1e-6);
    }

    #[test]
    fn effective_overlap_clamps_to_remaining_and_minimum() {
        assert_eq!(effective_overlap_secs(6.0, 8.0), 6.0);
        assert_eq!(effective_overlap_secs(9.0, 8.0), 8.0);
        assert_eq!(effective_overlap_secs(0.2, 8.0), 1.0);
    }

    #[test]
    fn mode_parse_round_trip() {
        for (raw, mode) in [
            ("off", AutoMixMode::Off),
            ("smooth", AutoMixMode::Smooth),
            ("beat", AutoMixMode::Beat),
            ("filter", AutoMixMode::Filter),
            ("unknown", AutoMixMode::Off),
        ] {
            assert_eq!(AutoMixMode::parse(raw), mode);
            assert_eq!(AutoMixMode::from_u8(mode.to_u8()), mode);
        }
    }
}