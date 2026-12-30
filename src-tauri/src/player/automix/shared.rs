//! AutoMix 共享状态：分析/节拍/响度缓存、制作人索引、整库预热进度与生命周期令牌。

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex as StdMutex};

use kira::effect::filter::{FilterHandle, FilterMode};
use kira::sound::streaming::StreamingSoundHandle;
use kira::{Decibels, Mix, PlaybackRate, Tween};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock, Semaphore};
use tracing::{info, warn};

use crate::audio_decoder::AudioDecoderError;
use crate::database::Database;

use super::super::automix_analysis::{
    analyze_file, analyze_head_loudness, analyze_tail_beat, analyze_tail_loudness, BeatGrid,
    LoudnessProfile, TrackAnalysis,
};
use super::super::automix_key::TrackKey;
use super::super::automix_limiter::AutoMixLimiterHandle;
use super::super::automix_producer::{
    reliable_bpm, select_analysis_batch, select_producer_next_with_key, ProducerCandidate,
    ProducerPick, PRODUCER_ANALYZE_BATCH,
};
use super::super::gapless::GaplessState;
use super::super::output::{AudioEngine, DeckEqHandle, DeckFilterHandle};
use super::super::settlement::PlaySettlement;
use super::super::state::{effective_decibels, PlayerState};
use super::cache::CachedAnalysis;
use super::dsp::filter_sweep_cutoff_to;
use super::schedule::{ScheduleTimingStats, TransitionScheduleReport};
use super::spec::*;

pub(crate) const AUTOMIX_ANALYSIS_VERSION: i64 = 3;

/// 制作人模式索引里按文件指纹校验过的一首曲目分析。
#[derive(Debug, Clone)]
pub(crate) struct IndexedAnalysis {
    pub(crate) file_size: i64,
    pub(crate) file_mtime: i64,
    pub(crate) analysis: TrackAnalysis,
}

pub(crate) fn analysis_file_fingerprint(path: &str) -> Option<(i64, i64)> {
    let metadata = std::fs::metadata(path).ok()?;
    let file_size = i64::try_from(metadata.len()).unwrap_or(i64::MAX);
    let file_mtime = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0);
    Some((file_size, file_mtime))
}

/// [0, 1) 随机数，用于制作人模式池内加权随机（复用已有 uuid 依赖，不额外引入 rand）。
pub(crate) fn random_roll() -> f64 {
    let bits = (uuid::Uuid::new_v4().as_u128() >> 64) as u64;
    bits as f64 / (u64::MAX as f64 + 1.0)
}
/// 整库后台预热分析任务状态。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PrewarmStatus {
    Idle,
    Running,
    Completed,
    Cancelled,
}

/// 整库后台预热分析进度快照；事件与状态查询返回同一结构。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoMixPrewarmProgress {
    pub status: PrewarmStatus,
    pub run_id: u64,
    pub total: usize,
    /// 已处理数（含跳过缓存、分析成功与失败），等于 analyzed + cached + failed。
    pub processed: usize,
    /// 本次任务中新完成并写入索引的曲目数。
    pub analyzed: usize,
    /// 已有有效索引、无需重新分析的曲目数。
    pub cached: usize,
    /// 解码/分析失败的曲目数。
    pub failed: usize,
}

impl AutoMixPrewarmProgress {
    pub(crate) fn idle() -> Self {
        Self {
            status: PrewarmStatus::Idle,
            run_id: 0,
            total: 0,
            processed: 0,
            analyzed: 0,
            cached: 0,
            failed: 0,
        }
    }

    pub(crate) fn running(total: usize, run_id: u64) -> Self {
        Self {
            status: PrewarmStatus::Running,
            run_id,
            total,
            ..Self::idle()
        }
    }

    pub(crate) fn record(&mut self, outcome: PrewarmOutcome) {
        self.processed += 1;
        match outcome {
            PrewarmOutcome::Analyzed => self.analyzed += 1,
            PrewarmOutcome::Cached => self.cached += 1,
            PrewarmOutcome::Failed => self.failed += 1,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum PrewarmOutcome {
    Analyzed,
    Cached,
    Failed,
}

/// 去空、保序去重，避免前端曲库刷新或重复路径导致同一首被并行预热。
pub(crate) fn normalize_prewarm_paths(paths: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::with_capacity(paths.len());
    paths
        .into_iter()
        .filter(|path| !path.is_empty() && seen.insert(path.clone()))
        .collect()
}

pub(crate) fn emit_prewarm_progress(
    app_handle: Option<&AppHandle>,
    progress: &AutoMixPrewarmProgress,
) {
    if let Some(app_handle) = app_handle {
        let _ = app_handle.emit(AUTOMIX_PREWARM_PROGRESS_EVENT, progress);
    }
}

pub(crate) struct OutgoingTrack {
    pub(crate) handle: StreamingSoundHandle<AudioDecoderError>,
    pub(crate) gain_db: f64,
    /// 当前淡出增益系数（0..=1），供过渡中调音量/静音时同步旧曲音量。
    pub(crate) fade: f32,
    /// 过渡期额外增益（响度匹配，dB），供过渡中调音量/静音时同步旧曲音量。
    pub(crate) extra_db: f64,
    pub(crate) generation: u64,
}

pub(crate) struct AutoMixRuntime {
    pub(crate) outgoing: Option<OutgoingTrack>,
    /// 旧曲所在 Deck 索引（0/1）；连续叠合期间只对该 Deck 的人声频段做自动化。
    pub(crate) outgoing_deck: Option<u8>,
    /// 上一次启动失败对应的下一首源路径；同一路径不反复尝试，让 Gapless 兜底。
    pub(crate) failed_source_path: Option<String>,
}
fn stop_outgoing_locked(rt: &mut AutoMixRuntime) {
    if let Some(mut outgoing) = rt.outgoing.take() {
        outgoing.handle.stop(Tween::default());
    }
    rt.outgoing_deck = None;
}

/// AutoMix 过渡生命周期：Idle 可启动新过渡，Active 表示控制器令牌已占用。
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TransitionLifecycle {
    Idle = 0,
    Active = 1,
}

impl TransitionLifecycle {
    fn from_u8(raw: u8) -> Self {
        if raw == Self::Active as u8 {
            Self::Active
        } else {
            Self::Idle
        }
    }
}

/// 跨命令共享的 AutoMix 状态（Arc 内部可变，供进度循环、控制器与播放控制并发访问）。
pub struct AutoMixShared {
    pub(crate) mode: AtomicU8,
    /// 过渡令牌代数：任何取消/切歌/seek/停止都会递增，使旧控制器自行退出。
    pub(crate) generation: AtomicU64,
    /// 当前过渡生命周期状态（Idle / Active）。
    pub(crate) lifecycle: AtomicU8,
    /// 当前主句柄的淡入增益系数（0..=1），供 set_volume 计算实际 dB。
    pub(crate) current_fade_bits: AtomicU32,
    /// 当前主句柄在过渡期的额外增益（dB：响度匹配），供 set_volume 同步。
    pub(crate) current_extra_db_bits: AtomicU64,
    pub(crate) runtime: Mutex<AutoMixRuntime>,
    /// 分析结果持久化数据库；测试/无数据库场景为 None，仅保留进程内索引。
    pub(crate) db: Option<Database>,
    /// 制作人模式 BPM 索引（路径 → 分析 + 文件指纹），首次使用时从 SQLite 懒加载。
    pub(crate) producer_index: Mutex<Option<HashMap<String, IndexedAnalysis>>>,
    pub(crate) analysis_cache: CachedAnalysis<Arc<TrackAnalysis>>,
    /// 当前曲尾段局部节拍网格缓存（含失败缓存，避免反复分析同一曲）。
    pub(crate) tail_beat_cache: CachedAnalysis<BeatGrid>,
    /// 曲首/曲尾响度缓存（含失败缓存）；所有档位都用它做过渡期响度匹配。
    pub(crate) head_loudness_cache: CachedAnalysis<LoudnessProfile>,
    pub(crate) tail_loudness_cache: CachedAnalysis<LoudnessProfile>,
    pub(crate) analysis_permits: Semaphore,
    /// 整库预热任务代数：开始新任务或取消时递增，让旧任务在下一首前自行退出。
    pub(crate) prewarm_epoch: AtomicU64,
    /// 整库预热进度快照；状态查询与事件使用同一份数据。
    pub(crate) prewarm_progress: Mutex<AutoMixPrewarmProgress>,
    /// 预取批次代数：每次准备下一首或切换档位递增，使尚未开始的旧预取任务自动放弃。
    pub(crate) prefetch_epoch: AtomicU64,
    /// Pro 版两条 Deck 的独立低通滤波句柄；常规播放时各自保持纯干声（Mix::DRY），
    /// AutoMix 滤波交接只自动化旧曲所在 Deck。
    pub(crate) deck_filters: StdMutex<Option<[DeckFilterHandle; 2]>>,
    /// Pro 版主轨过渡期峰值限幅器句柄；仅在 AutoMix 双轨等功率交叉期间启用。
    pub(crate) limiter: StdMutex<Option<AutoMixLimiterHandle>>,
    /// Pro 版两条 Deck 的混音均衡句柄（人声钟形 + 低频低架）；等功率叠合时
    /// 旧曲/新曲分处不同 Deck，可独立自动化人声让位与低频所有权交换。
    pub(crate) deck_eqs: StdMutex<Option<[DeckEqHandle; 2]>>,
    /// 拍点调度实际起播偏差的滚动采样（毫秒）；用于每 N 次过渡输出 p50/p95 诊断。
    pub(crate) schedule_timing: StdMutex<ScheduleTimingStats>,
}

/// 启动控制器所需的外部句柄（由进度循环提供，全部为 Arc 克隆）。
pub struct AutoMixControllerContext {
    pub automix: Arc<AutoMixShared>,
    pub handle: Arc<Mutex<Option<StreamingSoundHandle<AudioDecoderError>>>>,
    pub manager: Arc<Mutex<Option<AudioEngine>>>,
    pub gapless: Arc<Mutex<GaplessState>>,
    pub state: Arc<RwLock<PlayerState>>,
    pub play_lock: Arc<Mutex<()>>,
    pub gapless_epoch: Arc<AtomicU64>,
    pub settlement: PlaySettlement,
    pub app_handle: AppHandle,
}

/// 控制器令牌的 RAII 守卫：正常完成或取消时会先把生命周期置为 Idle，Drop 无事发生；
/// 若控制器 future 提前返回、被取消或 panic 展开且仍持有当前令牌，则兜底释放 busy 与混音状态。
pub(crate) struct TransitionGuard {
    automix: Arc<AutoMixShared>,
    generation: u64,
}

impl TransitionGuard {
    pub(crate) fn new(automix: Arc<AutoMixShared>, generation: u64) -> Self {
        Self {
            automix,
            generation,
        }
    }
}

impl Drop for TransitionGuard {
    fn drop(&mut self) {
        self.automix.abandon_if_current(self.generation);
    }
}

impl AutoMixShared {
    #[cfg(test)]
    pub fn new() -> Arc<Self> {
        Self::build(None)
    }

    /// 带持久化分析索引的实例（应用运行时由播放器初始化传入数据库）。
    pub fn with_database(db: Database) -> Arc<Self> {
        Self::build(Some(db))
    }

    pub(crate) fn build(db: Option<Database>) -> Arc<Self> {
        Arc::new(Self {
            mode: AtomicU8::new(AutoMixMode::Off.to_u8()),
            generation: AtomicU64::new(0),
            lifecycle: AtomicU8::new(TransitionLifecycle::Idle as u8),
            current_fade_bits: AtomicU32::new(1.0f32.to_bits()),
            current_extra_db_bits: AtomicU64::new(0.0f64.to_bits()),
            runtime: Mutex::new(AutoMixRuntime {
                outgoing: None,
                outgoing_deck: None,
                failed_source_path: None,
            }),
            db,
            producer_index: Mutex::new(None),
            analysis_cache: CachedAnalysis::new(ANALYSIS_CACHE_CAP),
            tail_beat_cache: CachedAnalysis::new(ANALYSIS_CACHE_CAP),
            head_loudness_cache: CachedAnalysis::new(ANALYSIS_CACHE_CAP),
            tail_loudness_cache: CachedAnalysis::new(ANALYSIS_CACHE_CAP),
            analysis_permits: Semaphore::new(ANALYSIS_MAX_CONCURRENCY),
            prewarm_epoch: AtomicU64::new(0),
            prewarm_progress: Mutex::new(AutoMixPrewarmProgress::idle()),
            prefetch_epoch: AtomicU64::new(0),
            deck_filters: StdMutex::new(None),
            limiter: StdMutex::new(None),
            deck_eqs: StdMutex::new(None),
            schedule_timing: StdMutex::new(ScheduleTimingStats::default()),
        })
    }

    /// 记录一次拍点调度的实际起播偏差；每到汇总间隔输出滚动窗口的 p50/p95。
    pub(crate) fn record_schedule_timing(&self, report: TransitionScheduleReport) {
        let summary = {
            let mut stats = self
                .schedule_timing
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            stats.record(report.start_late_ms)
        };
        if let Some(summary) = summary {
            info!(
                "AutoMix schedule timing summary: total {} (window {}), p50 {:+.1}ms, p95 {:+.1}ms, min {:+.1}ms, max {:+.1}ms",
                summary.total,
                summary.window_samples,
                summary.p50_ms,
                summary.p95_ms,
                summary.min_ms,
                summary.max_ms
            );
        }
    }

    /// 安装/替换两条 Deck 的独立低通、过渡期峰值限幅句柄与混音均衡句柄
    /// （音频管理器初始化或切换输出设备时调用）。
    pub(crate) fn replace_output_handles(
        &self,
        filters: [DeckFilterHandle; 2],
        limiter: AutoMixLimiterHandle,
        decks: [DeckEqHandle; 2],
    ) {
        {
            let mut guard = self.deck_filters.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(filters);
        }
        {
            let mut guard = self.limiter.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(limiter);
        }
        {
            let mut guard = self.deck_eqs.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(decks);
        }
    }

    pub(crate) fn set_deck_vocal_gain(&self, deck: u8, gain_db: f64, tween: Tween) {
        let guard = self.deck_eqs.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handles) = guard.as_ref() {
            if let Some(handle) = handles.get(usize::from(deck)) {
                handle.set_gain_db(gain_db, tween);
            }
        }
    }

    pub(crate) fn set_deck_bass_gain(&self, deck: u8, gain_db: f64, tween: Tween) {
        let guard = self.deck_eqs.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handles) = guard.as_ref() {
            if let Some(handle) = handles.get(usize::from(deck)) {
                handle.set_bass_gain_db(gain_db, tween);
            }
        }
    }

    /// 复位两条 Deck 的人声钟形与低频低架均衡；正常播放/过渡收尾/取消时调用。
    pub(crate) fn reset_deck_eq(&self) {
        let guard = self.deck_eqs.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handles) = guard.as_ref() {
            for handle in handles {
                handle.reset_dry();
            }
        }
    }

    pub(crate) fn set_limiter_enabled(&self, enabled: bool) {
        let guard = self.limiter.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handle) = guard.as_ref() {
            handle.set_enabled(enabled);
        }
    }

    pub(crate) fn with_filter<R>(
        &self,
        deck: u8,
        f: impl FnOnce(&mut FilterHandle) -> R,
    ) -> Option<R> {
        let guard = self.deck_filters.lock().unwrap_or_else(|e| e.into_inner());
        let handles = guard.as_ref()?;
        let handle = handles.get(usize::from(deck))?;
        handle.with(f)
    }

    /// 恢复单条 Deck 为纯干声直通：取消扫频/切歌/seek 后不留下滤波残留。
    pub(crate) fn reset_deck_filter(&self, deck: u8) {
        self.with_filter(deck, |fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(FILTER_OPEN_HZ, Tween::default());
            fh.set_resonance(0.0, Tween::default());
            fh.set_mix(Mix::DRY, Tween::default());
        });
    }

    /// 恢复两条 Deck 为纯干声直通：取消过渡、切歌、seek、停止或滤波交接收尾时调用。
    pub(crate) fn reset_filter(&self) {
        self.reset_deck_filter(0);
        self.reset_deck_filter(1);
    }

    pub(crate) fn begin_filter_sweep(&self, deck: u8, tuning: FilterTuning) {
        self.with_filter(deck, |fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(FILTER_OPEN_HZ, Tween::default());
            fh.set_resonance(tuning.resonance_start, Tween::default());
            fh.set_mix(Mix::WET, Tween::default());
        });
    }

    pub(crate) fn update_filter_sweep(&self, deck: u8, progress: f64, tuning: FilterTuning) {
        let p = progress.clamp(0.0, 1.0);
        let cutoff = filter_sweep_cutoff_to(p, tuning.cutoff_floor_hz);
        let resonance =
            tuning.resonance_start + (tuning.resonance_end - tuning.resonance_start) * p;
        let tween = Tween {
            duration: TICK,
            ..Default::default()
        };
        self.with_filter(deck, |fh| {
            fh.set_cutoff(cutoff, tween);
            fh.set_resonance(resonance, tween);
        });
    }

    pub fn mode(&self) -> AutoMixMode {
        AutoMixMode::from_u8(self.mode.load(Ordering::Acquire))
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    pub fn is_busy(&self) -> bool {
        self.lifecycle() != TransitionLifecycle::Idle
    }

    pub(crate) fn lifecycle(&self) -> TransitionLifecycle {
        TransitionLifecycle::from_u8(self.lifecycle.load(Ordering::Acquire))
    }

    pub(crate) fn set_active(&self) {
        self.lifecycle
            .store(TransitionLifecycle::Active as u8, Ordering::Release);
    }

    pub(crate) fn set_idle(&self) {
        self.lifecycle
            .store(TransitionLifecycle::Idle as u8, Ordering::Release);
    }

    /// 统一复位过渡期混音状态；调用方负责与 runtime 生命周期操作串行化。
    pub(crate) fn reset_transition_mix_state(&self) {
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        self.reset_deck_eq();
        self.reset_filter();
        self.set_limiter_enabled(false);
    }

    pub fn current_fade(&self) -> f32 {
        f32::from_bits(self.current_fade_bits.load(Ordering::Acquire))
    }

    pub fn current_extra_db(&self) -> f64 {
        f64::from_bits(self.current_extra_db_bits.load(Ordering::Acquire))
    }

    pub(crate) fn set_current_fade(&self, fade: f32) {
        self.current_fade_bits
            .store(fade.clamp(0.0, 1.0).to_bits(), Ordering::Release);
    }

    pub(crate) fn set_current_extra_db(&self, extra_db: f64) {
        let value = if extra_db.is_finite() {
            extra_db.clamp(-24.0, 12.0)
        } else {
            0.0
        };
        self.current_extra_db_bits
            .store(value.to_bits(), Ordering::Release);
    }

    /// 设置档位本身（不做取消/复位；调用方需先处理正在进行的过渡）。
    pub fn store_mode(&self, mode: AutoMixMode) {
        self.mode.store(mode.to_u8(), Ordering::SeqCst);
        self.prefetch_epoch.fetch_add(1, Ordering::AcqRel);
    }

    /// 开始新的预取批次并返回批次代数；旧的排队预取任务拿到并发额度后会自行放弃。
    pub fn begin_prefetch_batch(&self) -> u64 {
        self.prefetch_epoch.fetch_add(1, Ordering::AcqRel) + 1
    }

    pub(crate) fn prefetch_is_current(&self, epoch: u64) -> bool {
        self.mode() != AutoMixMode::Off && self.prefetch_epoch.load(Ordering::Acquire) == epoch
    }

    /// 恢复普通播放：取消控制器令牌、停掉 outgoing、重置淡入系数与过渡处理状态。
    pub async fn cancel_transition_only(&self) {
        let cancel_generation = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        let mut rt = self.runtime.lock().await;
        if self.generation.load(Ordering::Acquire) != cancel_generation {
            return;
        }
        stop_outgoing_locked(&mut rt);
        self.reset_transition_mix_state();
        self.set_idle();
    }

    /// 应用退出前按指定淡出曲线停掉仍在发声的 outgoing 旧曲，并作废过渡控制器令牌。
    /// 返回是否存在 outgoing 句柄，供调用方决定是否需要等待输出缓冲刷完。
    pub async fn fade_out_outgoing_for_exit(&self, tween: Tween) -> bool {
        let cancel_generation = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        let mut rt = self.runtime.lock().await;
        if self.generation.load(Ordering::Acquire) != cancel_generation {
            return false;
        }
        let had_outgoing = rt.outgoing.is_some();
        if let Some(mut outgoing) = rt.outgoing.take() {
            outgoing.handle.stop(tween);
        }
        rt.outgoing_deck = None;
        self.reset_transition_mix_state();
        self.set_idle();
        had_outgoing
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

    /// 过渡期间用户调整音量/静音时，同步更新仍在淡出的旧曲，避免旧曲按旧音量继续发声。
    pub async fn update_outgoing_volume(&self, volume: f32) {
        let mut rt = self.runtime.lock().await;
        if let Some(outgoing) = rt.outgoing.as_mut() {
            outgoing.handle.set_volume(
                effective_decibels(volume * outgoing.fade, outgoing.gain_db + outgoing.extra_db),
                Tween::default(),
            );
        }
    }

    pub async fn resume_outgoing(&self) {
        let mut rt = self.runtime.lock().await;
        if let Some(outgoing) = rt.outgoing.as_mut() {
            outgoing.handle.resume(Tween::default());
        }
    }

    pub(crate) async fn try_arm(&self, source_path: &str) -> Option<u64> {
        let mut rt = self.runtime.lock().await;
        if self.is_busy() {
            return None;
        }
        if rt.failed_source_path.as_deref() == Some(source_path) {
            return None;
        }
        rt.failed_source_path = None;
        let generation = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        self.set_active();
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        Some(generation)
    }

    pub(crate) async fn mark_failed(&self, generation: u64, source_path: Option<String>) {
        if self.generation.load(Ordering::Acquire) != generation {
            return;
        }
        // 与 try_arm / cancel 共用 runtime 锁串行化：复位混音状态、写入完整失败记录后再开放下次启动。
        let mut rt = self.runtime.lock().await;
        if self.generation.load(Ordering::Acquire) != generation {
            return;
        }
        self.reset_transition_mix_state();
        if let Some(path) = source_path {
            rt.failed_source_path = Some(path);
        }
        self.set_idle();
    }

    /// 控制器 future 被提前丢弃 / panic 展开时的同步兜底：只在仍持有当前令牌且处于 Active 时复位。
    /// runtime 锁竞争失败时转交异步清理任务，避免在 Drop 中阻塞或留下永久 busy。
    pub(crate) fn abandon_if_current(self: &Arc<Self>, generation: u64) {
        if self.generation.load(Ordering::Acquire) != generation || !self.is_busy() {
            return;
        }
        match self.runtime.try_lock() {
            Ok(mut rt) => {
                if self.generation.load(Ordering::Acquire) != generation || !self.is_busy() {
                    return;
                }
                stop_outgoing_locked(&mut rt);
                self.reset_transition_mix_state();
                self.set_idle();
            }
            Err(_) => {
                if let Ok(handle) = tokio::runtime::Handle::try_current() {
                    let automix = Arc::clone(self);
                    handle.spawn(async move {
                        automix.finish_abandoned_transition(generation).await;
                    });
                }
            }
        }
    }

    async fn finish_abandoned_transition(&self, generation: u64) {
        let mut rt = self.runtime.lock().await;
        if self.generation.load(Ordering::Acquire) != generation || !self.is_busy() {
            return;
        }
        stop_outgoing_locked(&mut rt);
        self.reset_transition_mix_state();
        self.set_idle();
    }

    /// 首次访问制作人索引时从 SQLite 一次性加载并校验文件指纹；
    /// 无数据库或读取失败时保持空表，之后仅使用进程内索引。
    pub(crate) async fn ensure_producer_index_loaded(&self) {
        let mut guard = self.producer_index.lock().await;
        if guard.is_some() {
            return;
        }
        let Some(db) = self.db.clone() else {
            *guard = Some(HashMap::new());
            return;
        };
        let rows = match db.load_automix_analysis_index().await {
            Ok(rows) => rows,
            Err(err) => {
                warn!("AutoMix 分析索引读取失败：{err}");
                Vec::new()
            }
        };
        let validated = tokio::task::spawn_blocking(move || {
            let mut index = HashMap::new();
            for row in rows {
                if row.analysis_version != AUTOMIX_ANALYSIS_VERSION {
                    continue;
                }
                let Some((file_size, file_mtime)) = analysis_file_fingerprint(&row.path) else {
                    continue;
                };
                if file_size != row.file_size || file_mtime != row.file_mtime {
                    continue;
                }
                let Ok(analysis) = serde_json::from_str::<TrackAnalysis>(&row.payload) else {
                    continue;
                };
                index.insert(
                    row.path,
                    IndexedAnalysis {
                        file_size,
                        file_mtime,
                        analysis,
                    },
                );
            }
            index
        })
        .await
        .unwrap_or_default();
        *guard = Some(validated);
    }

    /// 检查进程内持久化索引是否命中且文件指纹仍一致。
    pub(crate) async fn persisted_analysis(&self, path: &str) -> Option<TrackAnalysis> {
        self.ensure_producer_index_loaded().await;
        let guard = self.producer_index.lock().await;
        let entry = guard.as_ref()?.get(path)?;
        let (file_size, file_mtime) = analysis_file_fingerprint(path)?;
        (entry.file_size == file_size && entry.file_mtime == file_mtime)
            .then(|| entry.analysis.clone())
    }

    /// 把分析结果写入进程内索引与 SQLite；写库失败只记录日志，不影响当前播放。
    pub(crate) async fn persist_analysis(&self, path: &str, analysis: &TrackAnalysis) {
        self.ensure_producer_index_loaded().await;
        let Some((file_size, file_mtime)) = analysis_file_fingerprint(path) else {
            return;
        };
        {
            let mut guard = self.producer_index.lock().await;
            let index = guard.get_or_insert_with(HashMap::new);
            index.insert(
                path.to_string(),
                IndexedAnalysis {
                    file_size,
                    file_mtime,
                    analysis: analysis.clone(),
                },
            );
        }
        let Some(db) = self.db.clone() else {
            return;
        };
        match serde_json::to_string(analysis) {
            Ok(payload) => {
                if let Err(err) = db
                    .upsert_automix_analysis(
                        path,
                        file_size,
                        file_mtime,
                        AUTOMIX_ANALYSIS_VERSION,
                        &payload,
                    )
                    .await
                {
                    warn!("AutoMix 分析结果写入索引失败（{path}）：{err}");
                }
            }
            Err(err) => warn!("AutoMix 分析结果序列化失败（{path}）：{err}"),
        }
    }

    /// 只检查索引命中与文件指纹，不克隆沉重的分析结果，供整库预热跳过已分析曲目。
    pub(crate) async fn analysis_index_matches(&self, path: &str) -> bool {
        let Some((file_size, file_mtime)) = analysis_file_fingerprint(path) else {
            return false;
        };
        self.ensure_producer_index_loaded().await;
        let guard = self.producer_index.lock().await;
        guard
            .as_ref()
            .and_then(|index| index.get(path))
            .is_some_and(|entry| entry.file_size == file_size && entry.file_mtime == file_mtime)
    }

    /// 当前整库后台预热进度快照（未开始过时为 idle）。
    pub async fn prewarm_status(&self) -> AutoMixPrewarmProgress {
        self.prewarm_progress.lock().await.clone()
    }

    /// 启动整库后台预热分析：保序去重后逐首补全分析索引，并广播进度事件。
    /// 新启动会使旧任务在下一首前退出；预热单任务串行执行，始终给点播/过渡分析留出并发额度。
    pub async fn start_library_prewarm(
        self: &Arc<Self>,
        paths: Vec<String>,
        app_handle: AppHandle,
    ) -> AutoMixPrewarmProgress {
        let paths = normalize_prewarm_paths(paths);
        let run_id = self.prewarm_epoch.fetch_add(1, Ordering::AcqRel) + 1;
        let snapshot = {
            let mut progress = self.prewarm_progress.lock().await;
            *progress = AutoMixPrewarmProgress::running(paths.len(), run_id);
            emit_prewarm_progress(Some(&app_handle), &progress);
            progress.clone()
        };
        let shared = Arc::clone(self);
        tokio::spawn(async move {
            shared
                .run_library_prewarm(paths, run_id, Some(app_handle))
                .await;
        });
        snapshot
    }

    /// 取消进行中的整库预热任务；幂等，未运行时保持原状态。
    pub async fn cancel_library_prewarm(&self, app_handle: &AppHandle) -> AutoMixPrewarmProgress {
        let next_run = self.prewarm_epoch.fetch_add(1, Ordering::AcqRel) + 1;
        let mut progress = self.prewarm_progress.lock().await;
        if progress.status == PrewarmStatus::Running {
            progress.status = PrewarmStatus::Cancelled;
            progress.run_id = next_run;
            emit_prewarm_progress(Some(app_handle), &progress);
        }
        progress.clone()
    }

    pub(crate) async fn run_library_prewarm(
        &self,
        paths: Vec<String>,
        run_id: u64,
        app_handle: Option<AppHandle>,
    ) {
        info!(
            "AutoMix prewarm start: run={} total={}",
            run_id,
            paths.len()
        );
        for path in paths {
            {
                let progress = self.prewarm_progress.lock().await;
                if progress.run_id != run_id || self.prewarm_epoch.load(Ordering::Acquire) != run_id
                {
                    return;
                }
            }
            let outcome = if self.analysis_index_matches(&path).await {
                PrewarmOutcome::Cached
            } else if self.ensure_analysis(&path, None).await.is_some() {
                PrewarmOutcome::Analyzed
            } else {
                PrewarmOutcome::Failed
            };
            {
                let mut progress = self.prewarm_progress.lock().await;
                if progress.run_id != run_id || self.prewarm_epoch.load(Ordering::Acquire) != run_id
                {
                    return;
                }
                progress.record(outcome);
                emit_prewarm_progress(app_handle.as_ref(), &progress);
            }
            // 让出调度权，避免长任务连续占用工作线程。
            tokio::task::yield_now().await;
        }
        let mut progress = self.prewarm_progress.lock().await;
        if progress.run_id != run_id || self.prewarm_epoch.load(Ordering::Acquire) != run_id {
            return;
        }
        progress.status = PrewarmStatus::Completed;
        emit_prewarm_progress(app_handle.as_ref(), &progress);
        info!(
            "AutoMix prewarm completed: run={} analyzed={} cached={} failed={}",
            run_id, progress.analyzed, progress.cached, progress.failed
        );
    }

    /// 制作人模式选曲快照：可靠 BPM 表、可靠调性表 + 已有分析结果的全部路径（含不可靠结果，避免反复补分析）。
    pub(crate) async fn producer_analysis_snapshot(
        &self,
    ) -> (
        HashMap<String, f64>,
        HashMap<String, TrackKey>,
        HashSet<String>,
    ) {
        self.ensure_producer_index_loaded().await;
        let guard = self.producer_index.lock().await;
        let mut bpm_by_path = HashMap::new();
        let mut key_by_path = HashMap::new();
        let mut analyzed_paths = HashSet::new();
        if let Some(index) = guard.as_ref() {
            for (path, entry) in index {
                analyzed_paths.insert(path.clone());
                if let Some(bpm) = reliable_bpm(&entry.analysis) {
                    bpm_by_path.insert(path.clone(), bpm);
                }
                if let Some(key) = entry.analysis.key.filter(|key| key.is_reliable()) {
                    key_by_path.insert(path.clone(), key);
                }
            }
        }
        (bpm_by_path, key_by_path, analyzed_paths)
    }

    /// 制作人模式下一首选择：当前曲 BPM 锚点 + 候选拍速分档 + 热度加权随机；
    /// 已有锚点时，无命中会同步补分析一小批再重选；即使命中也只在后台补分析，
    /// 持续扩大 BPM 候选池，避免长期只在最早分析的几首歌之间来回切换。
    pub(crate) async fn pick_producer_next(
        self: &Arc<Self>,
        current_path: &str,
        candidates: Vec<ProducerCandidate>,
    ) -> ProducerPick {
        let current_analysis = self.ensure_analysis(current_path, None).await;
        let current_bpm = current_analysis.as_deref().and_then(reliable_bpm);
        let current_key = current_analysis
            .as_deref()
            .and_then(|analysis| analysis.key)
            .filter(|key| key.is_reliable());
        let (bpm_by_path, key_by_path, analyzed_paths) = self.producer_analysis_snapshot().await;
        let roll = random_roll();
        let mut pick = select_producer_next_with_key(
            current_path,
            current_bpm,
            current_key,
            &candidates,
            |path| bpm_by_path.get(path).copied(),
            |path| key_by_path.get(path).copied(),
            roll,
        );
        if current_bpm.is_some() {
            let batch = select_analysis_batch(
                current_path,
                &candidates,
                &analyzed_paths,
                PRODUCER_ANALYZE_BATCH,
            );
            if !batch.is_empty() {
                if pick.tier == "none" {
                    let mut handles = Vec::with_capacity(batch.len());
                    for path in batch {
                        let automix = Arc::clone(self);
                        handles.push(tokio::spawn(async move {
                            let _ = automix.ensure_analysis(&path, None).await;
                        }));
                    }
                    for handle in handles {
                        let _ = handle.await;
                    }
                    let (bpm_by_path, key_by_path, _) = self.producer_analysis_snapshot().await;
                    pick = select_producer_next_with_key(
                        current_path,
                        current_bpm,
                        current_key,
                        &candidates,
                        |path| bpm_by_path.get(path).copied(),
                        |path| key_by_path.get(path).copied(),
                        random_roll(),
                    );
                } else {
                    // 已命中档位：不阻塞当前预解码，后台补分析继续充实候选池。
                    for path in batch {
                        let automix = Arc::clone(self);
                        tokio::spawn(async move {
                            let _ = automix.ensure_analysis(&path, None).await;
                        });
                    }
                }
            }
        }
        let key_label = |key: Option<TrackKey>| {
            key.and_then(|key| key.camelot_label())
                .unwrap_or_else(|| "n/a".to_string())
        };
        let key_a = key_label(current_key);
        let key_b = key_label(
            pick.path
                .as_deref()
                .and_then(|path| key_by_path.get(path).copied()),
        );
        info!(
            "Producer pick: path={:?} reason={} tier={} bpm_a={:?} bpm_b={:?} mismatch={:?} key_compat={:?} key_a={} key_b={} analyzed={}/{}",
            pick.path,
            pick.reason,
            pick.tier,
            pick.bpm_a,
            pick.bpm_b,
            pick.mismatch,
            pick.key_compatibility,
            key_a,
            key_b,
            pick.analyzed_count,
            pick.candidate_count
        );
        pick
    }

    /// 读取缓存的分析结果；未命中时先查持久化索引，再在阻塞线程池解码分析并写入缓存/索引。
    pub(crate) async fn ensure_analysis(
        &self,
        path: &str,
        epoch: Option<u64>,
    ) -> Option<Arc<TrackAnalysis>> {
        let permits = &self.analysis_permits;
        let is_current = || epoch.is_none_or(|value| self.prefetch_is_current(value));
        self.analysis_cache
            .get_or_load(path, permits, is_current, |path_owned| async move {
                if let Some(cached) = self.persisted_analysis(&path_owned).await {
                    return Some(Arc::new(cached));
                }
                let decode_path = path_owned.clone();
                let result = tokio::task::spawn_blocking(move || analyze_file(&decode_path)).await;
                match result {
                    Ok(Ok(analysis)) => {
                        self.persist_analysis(&path_owned, &analysis).await;
                        Some(Arc::new(analysis))
                    }
                    Ok(Err(err)) => {
                        warn!("AutoMix 音频分析失败（{path}）：{err}");
                        None
                    }
                    Err(err) => {
                        warn!("AutoMix 音频分析任务异常（{path}）：{err}");
                        None
                    }
                }
            })
            .await
    }

    /// 读取/分析当前曲尾段的局部节拍网格；失败结果也会缓存，控制器直接回退曲首网格。
    pub(crate) async fn ensure_tail_beat(
        &self,
        path: &str,
        epoch: Option<u64>,
    ) -> Option<BeatGrid> {
        let permits = &self.analysis_permits;
        let is_current = || epoch.is_none_or(|value| self.prefetch_is_current(value));
        self.tail_beat_cache
            .get_or_load(path, permits, is_current, |path_owned| async move {
                let result =
                    tokio::task::spawn_blocking(move || analyze_tail_beat(&path_owned)).await;
                match result {
                    Ok(Ok(grid)) => grid,
                    Ok(Err(err)) => {
                        warn!("AutoMix 曲尾节拍分析失败（{path}）：{err}");
                        None
                    }
                    Err(err) => {
                        warn!("AutoMix 曲尾节拍分析任务异常（{path}）：{err}");
                        None
                    }
                }
            })
            .await
    }

    /// 读取/分析下一首曲首约 8 秒的响度；失败结果也会缓存，过渡时跳过响度匹配。
    pub(crate) async fn ensure_head_loudness(
        &self,
        path: &str,
        epoch: Option<u64>,
    ) -> Option<LoudnessProfile> {
        let permits = &self.analysis_permits;
        let is_current = || epoch.is_none_or(|value| self.prefetch_is_current(value));
        self.head_loudness_cache
            .get_or_load(path, permits, is_current, |path_owned| async move {
                let result =
                    tokio::task::spawn_blocking(move || analyze_head_loudness(&path_owned)).await;
                match result {
                    Ok(Ok(profile)) => Some(profile),
                    Ok(Err(err)) => {
                        warn!("AutoMix 曲首响度分析失败（{path}）：{err}");
                        None
                    }
                    Err(err) => {
                        warn!("AutoMix 曲首响度分析任务异常（{path}）：{err}");
                        None
                    }
                }
            })
            .await
    }

    /// 读取/分析当前曲尾约 8 秒的响度；失败结果也会缓存，过渡时跳过响度匹配。
    pub(crate) async fn ensure_tail_loudness(
        &self,
        path: &str,
        epoch: Option<u64>,
    ) -> Option<LoudnessProfile> {
        let permits = &self.analysis_permits;
        let is_current = || epoch.is_none_or(|value| self.prefetch_is_current(value));
        self.tail_loudness_cache
            .get_or_load(path, permits, is_current, |path_owned| async move {
                let result =
                    tokio::task::spawn_blocking(move || analyze_tail_loudness(&path_owned)).await;
                match result {
                    Ok(Ok(profile)) => Some(profile),
                    Ok(Err(err)) => {
                        warn!("AutoMix 曲尾响度分析失败（{path}）：{err}");
                        None
                    }
                    Err(err) => {
                        warn!("AutoMix 曲尾响度分析任务异常（{path}）：{err}");
                        None
                    }
                }
            })
            .await
    }

    /// 读取已缓存的当前曲尾响度与尾静音（不等待后台分析）；未命中返回 None。
    pub(crate) async fn cached_tail_loudness(&self, path: &str) -> Option<LoudnessProfile> {
        self.tail_loudness_cache.peek(path).await.flatten()
    }

    pub(crate) async fn clear_failed_for_other_source(&self, source_path: &str) {
        let mut rt = self.runtime.lock().await;
        if rt.failed_source_path.as_deref() != Some(source_path) {
            rt.failed_source_path = None;
        }
    }
}
