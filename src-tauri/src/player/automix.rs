//! Pro 版 AutoMix 自动混音过渡引擎。
//!
//! 仅在 `pro-formats`（Pro 构建）下编译。核心流程：
//! 1. 进度循环在当前曲目接近结尾、下一首已预解码时，生成一次性过渡令牌并启动控制器；
//! 2. 控制器按当前档位启动下一首、把上一首移入 outgoing 并在后台按曲线混合音量；
//! 3. 过渡完成后只保留新曲目，取消/暂停/切歌/seek 通过递增令牌代数使控制器退出。
//!
//! 框架按两条方向组织，由 `ModeSpec` 的声明式规格统一驱动规划、等待与执行：
//! - 平顺收束（Finish）：旧曲先结束，再让下一首进入。
//!   - 顺序交接（1-1 标准 2.4s、1-2 短叠 1.4s、1-3 自然 0.7s）：全频平滑淡出到静音后干声微淡入；
//!   - 滤波交接（3-1 标准、3-2 快切、3-3 轻量长扫、4-2 短扫切）：低通扫频并在低通中淡出后干声进入。
//! - 连续混音（Continuous）：不允许静默断层。
//!   - 1-4 长融（12s 拍点/乐句对齐）、2-1/2-2 拍点叠合、2-3/2-4 乐句/小节叠合、4-1 强拍直切（0.3s）；
//!   - 拍点叠合按两首曲目不变速下的相位漂移上限（1/4 拍）自动收紧重叠时长；不可对齐时
//!     按“长融/乐句→短拍点→曲尾极短等功率交叠”逐级兜底，绝不回退为顺序静默交接；
//!   - 等功率双轨叠合期间只对旧曲所在 Deck 的 1–4 kHz 人声频段做轻量衰减（不静音、不动低频）。
//!
//! 所有档位共用尾静音对齐、前导静音跳过、响度匹配、过渡期前瞻限幅与结构化规划日志。

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};

use kira::effect::filter::{FilterHandle, FilterMode};
use kira::sound::streaming::StreamingSoundHandle;
use kira::sound::PlaybackPosition;
use kira::{Decibels, Mix, PlaybackRate, Tween};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock, Semaphore};
use tracing::{info, warn};

use crate::audio_decoder::AudioDecoderError;
use crate::database::Database;

use super::automix_analysis::{
    analyze_file, analyze_head_loudness, analyze_tail_beat, analyze_tail_loudness, BeatGrid,
    LoudnessProfile, TrackAnalysis,
};
use super::automix_limiter::AutoMixLimiterHandle;
use super::automix_producer::{
    reliable_bpm, select_analysis_batch, select_producer_next, ProducerCandidate, ProducerPick,
    PRODUCER_ANALYZE_BATCH,
};
use super::gapless::{GaplessState, PreparedNext};
use super::output::{AudioEngine, DeckFilterHandle, DeckVocalHandle};
use super::settlement::PlaySettlement;
use super::state::{effective_decibels, PlaybackState, PlayerState};

/// 持久化分析结果的结构版本；TrackAnalysis 语义/字段变化时递增使旧行自然失效。
const AUTOMIX_ANALYSIS_VERSION: i64 = 2;

/// 制作人模式索引里按文件指纹校验过的一首曲目分析。
#[derive(Debug, Clone)]
struct IndexedAnalysis {
    file_size: i64,
    file_mtime: i64,
    analysis: TrackAnalysis,
}

fn analysis_file_fingerprint(path: &str) -> Option<(i64, i64)> {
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
fn random_roll() -> f64 {
    let bits = (uuid::Uuid::new_v4().as_u128() >> 64) as u64;
    bits as f64 / (u64::MAX as f64 + 1.0)
}

mod dsp;
mod schedule;
mod spec;

pub(crate) use dsp::*;
pub(crate) use schedule::*;
pub use spec::AutoMixMode;
pub(crate) use spec::*;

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
    fn idle() -> Self {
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

    fn running(total: usize, run_id: u64) -> Self {
        Self {
            status: PrewarmStatus::Running,
            run_id,
            total,
            ..Self::idle()
        }
    }

    fn record(&mut self, outcome: PrewarmOutcome) {
        self.processed += 1;
        match outcome {
            PrewarmOutcome::Analyzed => self.analyzed += 1,
            PrewarmOutcome::Cached => self.cached += 1,
            PrewarmOutcome::Failed => self.failed += 1,
        }
    }
}

#[derive(Debug, Clone, Copy)]
enum PrewarmOutcome {
    Analyzed,
    Cached,
    Failed,
}

/// 去空、保序去重，避免前端曲库刷新或重复路径导致同一首被并行预热。
fn normalize_prewarm_paths(paths: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::with_capacity(paths.len());
    paths
        .into_iter()
        .filter(|path| !path.is_empty() && seen.insert(path.clone()))
        .collect()
}

fn emit_prewarm_progress(app_handle: Option<&AppHandle>, progress: &AutoMixPrewarmProgress) {
    if let Some(app_handle) = app_handle {
        let _ = app_handle.emit(AUTOMIX_PREWARM_PROGRESS_EVENT, progress);
    }
}

struct OutgoingTrack {
    handle: StreamingSoundHandle<AudioDecoderError>,
    gain_db: f64,
    /// 当前淡出增益系数（0..=1），供过渡中调音量/静音时同步旧曲音量。
    fade: f32,
    /// 过渡期额外增益（响度匹配，dB），供过渡中调音量/静音时同步旧曲音量。
    extra_db: f64,
    generation: u64,
}

struct AutoMixRuntime {
    outgoing: Option<OutgoingTrack>,
    /// 旧曲所在 Deck 索引（0/1）；连续叠合期间只对该 Deck 的人声频段做自动化。
    outgoing_deck: Option<u8>,
    /// 上一次启动失败对应的下一首源路径；同一路径不反复尝试，让 Gapless 兜底。
    failed_source_path: Option<String>,
}

mod cache;
pub(crate) use cache::*;

/// 跨命令共享的 AutoMix 状态（Arc 内部可变，供进度循环、控制器与播放控制并发访问）。
pub struct AutoMixShared {
    mode: AtomicU8,
    /// 过渡令牌代数：任何取消/切歌/seek/停止都会递增，使旧控制器自行退出。
    generation: AtomicU64,
    /// 0 = idle，1 = armed / running（含过渡期）。
    status: AtomicU8,
    /// 当前主句柄的淡入增益系数（0..=1），供 set_volume 计算实际 dB。
    current_fade_bits: AtomicU32,
    /// 当前主句柄在过渡期的额外增益（dB：响度匹配），供 set_volume 同步。
    current_extra_db_bits: AtomicU64,
    runtime: Mutex<AutoMixRuntime>,
    /// 分析结果持久化数据库；测试/无数据库场景为 None，仅保留进程内索引。
    db: Option<Database>,
    /// 制作人模式 BPM 索引（路径 → 分析 + 文件指纹），首次使用时从 SQLite 懒加载。
    producer_index: Mutex<Option<HashMap<String, IndexedAnalysis>>>,
    analysis_cache: CachedAnalysis<Arc<TrackAnalysis>>,
    /// 当前曲尾段局部节拍网格缓存（含失败缓存，避免反复分析同一曲）。
    tail_beat_cache: CachedAnalysis<BeatGrid>,
    /// 曲首/曲尾响度缓存（含失败缓存）；所有档位都用它做过渡期响度匹配。
    head_loudness_cache: CachedAnalysis<LoudnessProfile>,
    tail_loudness_cache: CachedAnalysis<LoudnessProfile>,
    analysis_permits: Semaphore,
    /// 整库预热任务代数：开始新任务或取消时递增，让旧任务在下一首前自行退出。
    prewarm_epoch: AtomicU64,
    /// 整库预热进度快照；状态查询与事件使用同一份数据。
    prewarm_progress: Mutex<AutoMixPrewarmProgress>,
    /// 预取批次代数：每次准备下一首或切换档位递增，使尚未开始的旧预取任务自动放弃。
    prefetch_epoch: AtomicU64,
    /// Pro 版两条 Deck 的独立低通滤波句柄；常规播放时各自保持纯干声（Mix::DRY），
    /// AutoMix 滤波交接只自动化旧曲所在 Deck。
    deck_filters: StdMutex<Option<[DeckFilterHandle; 2]>>,
    /// Pro 版主轨过渡期峰值限幅器句柄；仅在 AutoMix 双轨等功率交叉期间启用。
    limiter: StdMutex<Option<AutoMixLimiterHandle>>,
    /// Pro 版两条 Deck 的旧曲人声频段均衡句柄；仅对旧曲所在 Deck 自动化。
    deck_vocals: StdMutex<Option<[DeckVocalHandle; 2]>>,
    /// 拍点调度实际起播偏差的滚动采样（毫秒）；用于每 N 次过渡输出 p50/p95 诊断。
    schedule_timing: StdMutex<ScheduleTimingStats>,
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

impl AutoMixShared {
    #[cfg(test)]
    pub fn new() -> Arc<Self> {
        Self::build(None)
    }

    /// 带持久化分析索引的实例（应用运行时由播放器初始化传入数据库）。
    pub fn with_database(db: Database) -> Arc<Self> {
        Self::build(Some(db))
    }

    fn build(db: Option<Database>) -> Arc<Self> {
        Arc::new(Self {
            mode: AtomicU8::new(AutoMixMode::Off.to_u8()),
            generation: AtomicU64::new(0),
            status: AtomicU8::new(0),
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
            deck_vocals: StdMutex::new(None),
            schedule_timing: StdMutex::new(ScheduleTimingStats::default()),
        })
    }

    /// 记录一次拍点调度的实际起播偏差；每到汇总间隔输出滚动窗口的 p50/p95。
    fn record_schedule_timing(&self, report: TransitionScheduleReport) {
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

    /// 安装/替换两条 Deck 的独立低通、过渡期峰值限幅句柄与人声均衡句柄
    /// （音频管理器初始化或切换输出设备时调用）。
    pub(crate) fn replace_output_handles(
        &self,
        filters: [DeckFilterHandle; 2],
        limiter: AutoMixLimiterHandle,
        decks: [DeckVocalHandle; 2],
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
            let mut guard = self.deck_vocals.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(decks);
        }
    }

    fn set_deck_vocal_gain(&self, deck: u8, gain_db: f64, tween: Tween) {
        let guard = self.deck_vocals.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handles) = guard.as_ref() {
            if let Some(handle) = handles.get(usize::from(deck)) {
                handle.set_gain_db(gain_db, tween);
            }
        }
    }

    fn reset_deck_vocals(&self) {
        let guard = self.deck_vocals.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handles) = guard.as_ref() {
            for handle in handles {
                handle.reset_dry();
            }
        }
    }

    fn set_limiter_enabled(&self, enabled: bool) {
        let guard = self.limiter.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handle) = guard.as_ref() {
            handle.set_enabled(enabled);
        }
    }

    fn with_filter<R>(&self, deck: u8, f: impl FnOnce(&mut FilterHandle) -> R) -> Option<R> {
        let guard = self.deck_filters.lock().unwrap_or_else(|e| e.into_inner());
        let handles = guard.as_ref()?;
        let handle = handles.get(usize::from(deck))?;
        handle.with(f)
    }

    /// 恢复单条 Deck 为纯干声直通：取消扫频/切歌/seek 后不留下滤波残留。
    fn reset_deck_filter(&self, deck: u8) {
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

    fn begin_filter_sweep(&self, deck: u8, tuning: FilterTuning) {
        self.with_filter(deck, |fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(FILTER_OPEN_HZ, Tween::default());
            fh.set_resonance(tuning.resonance_start, Tween::default());
            fh.set_mix(Mix::WET, Tween::default());
        });
    }

    fn update_filter_sweep(&self, deck: u8, progress: f64, tuning: FilterTuning) {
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
        self.status.load(Ordering::Acquire) != 0
    }

    pub fn current_fade(&self) -> f32 {
        f32::from_bits(self.current_fade_bits.load(Ordering::Acquire))
    }

    pub fn current_extra_db(&self) -> f64 {
        f64::from_bits(self.current_extra_db_bits.load(Ordering::Acquire))
    }

    fn set_current_fade(&self, fade: f32) {
        self.current_fade_bits
            .store(fade.clamp(0.0, 1.0).to_bits(), Ordering::Release);
    }

    fn set_current_extra_db(&self, extra_db: f64) {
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

    fn prefetch_is_current(&self, epoch: u64) -> bool {
        self.mode() != AutoMixMode::Off && self.prefetch_epoch.load(Ordering::Acquire) == epoch
    }

    /// 恢复普通播放：取消控制器令牌、停掉 outgoing、重置淡入系数。
    pub async fn cancel_transition_only(&self) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        self.status.store(0, Ordering::Release);
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        {
            let mut rt = self.runtime.lock().await;
            if let Some(mut outgoing) = rt.outgoing.take() {
                outgoing.handle.stop(Tween::default());
            }
            rt.outgoing_deck = None;
        }
        self.reset_deck_vocals();
        self.reset_filter();
        self.set_limiter_enabled(false);
    }

    /// 应用退出前按指定淡出曲线停掉仍在发声的 outgoing 旧曲，并作废过渡控制器令牌。
    /// 返回是否存在 outgoing 句柄，供调用方决定是否需要等待输出缓冲刷完。
    pub async fn fade_out_outgoing_for_exit(&self, tween: Tween) -> bool {
        self.generation.fetch_add(1, Ordering::AcqRel);
        self.status.store(0, Ordering::Release);
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        let mut rt = self.runtime.lock().await;
        let had_outgoing = rt.outgoing.is_some();
        if let Some(mut outgoing) = rt.outgoing.take() {
            outgoing.handle.stop(tween);
        }
        rt.outgoing_deck = None;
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
        self.set_current_extra_db(0.0);
        Some(generation)
    }

    async fn mark_failed(&self, generation: u64, source_path: Option<String>) {
        if self.generation.load(Ordering::Acquire) != generation {
            return;
        }
        self.status.store(0, Ordering::Release);
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        self.set_limiter_enabled(false);
        if let Some(path) = source_path {
            let mut rt = self.runtime.lock().await;
            rt.failed_source_path = Some(path);
        }
    }

    /// 首次访问制作人索引时从 SQLite 一次性加载并校验文件指纹；
    /// 无数据库或读取失败时保持空表，之后仅使用进程内索引。
    async fn ensure_producer_index_loaded(&self) {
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
    async fn persisted_analysis(&self, path: &str) -> Option<TrackAnalysis> {
        self.ensure_producer_index_loaded().await;
        let guard = self.producer_index.lock().await;
        let entry = guard.as_ref()?.get(path)?;
        let (file_size, file_mtime) = analysis_file_fingerprint(path)?;
        (entry.file_size == file_size && entry.file_mtime == file_mtime)
            .then(|| entry.analysis.clone())
    }

    /// 把分析结果写入进程内索引与 SQLite；写库失败只记录日志，不影响当前播放。
    async fn persist_analysis(&self, path: &str, analysis: &TrackAnalysis) {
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
    async fn analysis_index_matches(&self, path: &str) -> bool {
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

    async fn run_library_prewarm(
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

    /// 制作人模式选曲快照：可靠 BPM 表 + 已有分析结果的全部路径（含不可靠结果，避免反复补分析）。
    async fn producer_analysis_snapshot(&self) -> (HashMap<String, f64>, HashSet<String>) {
        self.ensure_producer_index_loaded().await;
        let guard = self.producer_index.lock().await;
        let mut bpm_by_path = HashMap::new();
        let mut analyzed_paths = HashSet::new();
        if let Some(index) = guard.as_ref() {
            for (path, entry) in index {
                analyzed_paths.insert(path.clone());
                if let Some(bpm) = reliable_bpm(&entry.analysis) {
                    bpm_by_path.insert(path.clone(), bpm);
                }
            }
        }
        (bpm_by_path, analyzed_paths)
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
        let (bpm_by_path, analyzed_paths) = self.producer_analysis_snapshot().await;
        let roll = random_roll();
        let mut pick = select_producer_next(
            current_path,
            current_bpm,
            &candidates,
            |path| bpm_by_path.get(path).copied(),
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
                    let (bpm_by_path, _) = self.producer_analysis_snapshot().await;
                    pick = select_producer_next(
                        current_path,
                        current_bpm,
                        &candidates,
                        |path| bpm_by_path.get(path).copied(),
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
        info!(
            "Producer pick: path={:?} reason={} tier={} bpm_a={:?} bpm_b={:?} mismatch={:?} analyzed={}/{}",
            pick.path,
            pick.reason,
            pick.tier,
            pick.bpm_a,
            pick.bpm_b,
            pick.mismatch,
            pick.analyzed_count,
            pick.candidate_count
        );
        pick
    }

    /// 读取缓存的分析结果；未命中时先查持久化索引，再在阻塞线程池解码分析并写入缓存/索引。
    async fn ensure_analysis(&self, path: &str, epoch: Option<u64>) -> Option<Arc<TrackAnalysis>> {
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
    async fn ensure_tail_beat(&self, path: &str, epoch: Option<u64>) -> Option<BeatGrid> {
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
    async fn ensure_head_loudness(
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
    async fn ensure_tail_loudness(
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
    async fn cached_tail_loudness(&self, path: &str) -> Option<LoudnessProfile> {
        self.tail_loudness_cache.peek(path).await.flatten()
    }

    async fn clear_failed_for_other_source(&self, source_path: &str) {
        let mut rt = self.runtime.lock().await;
        if rt.failed_source_path.as_deref() != Some(source_path) {
            rt.failed_source_path = None;
        }
    }
}

/// 按当前 AutoMix 档位列出需要预分析的曲目：
/// - 节拍融合需要当前曲（拍点等待）与下一首（BPM/拍点）；
/// - 滤波冲切只需要下一首的强起音点，不浪费当前曲分析；
/// - 柔滑渐变不做 BPM 分析，但所有档位都会另行预取曲首/曲尾响度做过渡期响度匹配。
pub fn analysis_paths_for_mode(
    mode: AutoMixMode,
    current_playback_path: Option<&str>,
    next_playback_path: &str,
) -> Vec<String> {
    let mut paths = Vec::new();
    if mode.uses_current_beat_grid() {
        if let Some(current) = current_playback_path.filter(|path| !path.is_empty()) {
            paths.push(current.to_string());
        }
    }
    if mode.needs_next_beat_analysis() && !next_playback_path.is_empty() {
        paths.push(next_playback_path.to_string());
    }
    paths
}

/// 曲尾局部 BPM 与曲首分析 BPM 偏差不超过 3% 时才视为同一速度，避免局部误判。
const MAX_TAIL_BPM_DRIFT: f64 = 0.03;

pub(crate) fn tail_bpm_compatible(head_bpm: f64, tail_bpm: f64) -> bool {
    if !head_bpm.is_finite() || !tail_bpm.is_finite() || head_bpm <= 0.0 || tail_bpm <= 0.0 {
        return false;
    }
    ((tail_bpm - head_bpm) / head_bpm).abs() <= MAX_TAIL_BPM_DRIFT
}

fn octave_related_bpm(a: f64, b: f64) -> bool {
    if !a.is_finite() || !b.is_finite() || a <= 0.0 || b <= 0.0 {
        return false;
    }
    let ratio = if a >= b { a / b } else { b / a };
    (ratio - 2.0).abs() <= 0.06
}

/// 3:2 / 4:3 / 2:1 等节拍层级伪峰值关系：两个窗口都可能抓到真实脉冲的
/// 不同分频，但通常应以曲首可靠网格为准，避免曲尾置信度略高就切到错误速度。
fn metrical_alias_bpm(a: f64, b: f64) -> bool {
    if !a.is_finite() || !b.is_finite() || a <= 0.0 || b <= 0.0 {
        return false;
    }
    let ratio = if a >= b { a / b } else { b / a };
    [1.5, 4.0 / 3.0, 2.0]
        .iter()
        .any(|multiple| (ratio - multiple).abs() <= multiple * 0.035)
}

/// 选择节拍等待网格：默认曲尾局部网格（更贴近实际交接拍点）；
/// 当局部 BPM 与曲首偏差超过 3% 时，只有局部置信度明显更高才采用局部网格，
/// 否则回退曲首网格，避免尾段安静/变奏造成局部误判。
/// 曲首不可靠时允许直接采用可靠的曲尾网格；但若二者是八度关系，宁可回退柔滑，
/// 避免把半速/双速网格当作真实拍点去切入下一首。
pub(crate) fn select_wait_grid(
    head: &TrackAnalysis,
    tail: Option<BeatGrid>,
) -> Option<(BeatGrid, bool)> {
    let head_grid = head.beat_grid();
    let tail = tail.filter(|grid| grid.is_reliable());
    if !head.is_reliable() {
        let tail = tail?;
        if octave_related_bpm(head.bpm, tail.bpm) {
            return None;
        }
        return Some((tail, true));
    }
    let Some(tail) = tail else {
        return Some((head_grid, false));
    };
    // 曲首可靠却与曲尾呈 3:2 / 4:3 / 八度关系时，曲尾多半抓到了分频伪峰值
    // （如《烟花易冷》曲首 153≈2×77 正确、曲尾 118≈3/2×77 错误）。此时即使
    // 曲尾置信度略高，也保留曲首网格；若曲首本身不可靠，上方逻辑仍允许用曲尾。
    if metrical_alias_bpm(head.bpm, tail.bpm) {
        return Some((head_grid, false));
    }
    if tail_bpm_compatible(head.bpm, tail.bpm) || tail.confidence >= head.confidence + 0.05 {
        Some((tail, true))
    } else {
        Some((head_grid, false))
    }
}

/// 在后台预分析需要节拍/起音信息的曲目，不阻塞预解码与播放控制。
pub fn prefetch_analysis(automix: Arc<AutoMixShared>, paths: Vec<String>, epoch: u64) {
    tauri::async_runtime::spawn(async move {
        for path in paths {
            if path.is_empty() {
                continue;
            }
            if !automix.prefetch_is_current(epoch) {
                break;
            }
            if !automix.analysis_cache.contains(&path).await {
                let _ = automix.ensure_analysis(&path, Some(epoch)).await;
            }
        }
    });
}

/// 在后台预分析当前曲尾段节拍网格，避免临近曲尾才开始解码 Hi-Res 曲目造成等待延迟。
pub fn prefetch_tail_beat(automix: Arc<AutoMixShared>, path: String, epoch: u64) {
    if path.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if automix.prefetch_is_current(epoch) {
            let _ = automix.ensure_tail_beat(&path, Some(epoch)).await;
        }
    });
}

/// 在后台预分析下一首曲首响度，避免临近过渡才开始解码。
pub fn prefetch_head_loudness(automix: Arc<AutoMixShared>, path: String, epoch: u64) {
    if path.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if automix.prefetch_is_current(epoch) {
            let _ = automix.ensure_head_loudness(&path, Some(epoch)).await;
        }
    });
}

/// 在后台预分析当前曲尾响度，避免临近过渡才开始解码。
pub fn prefetch_tail_loudness(automix: Arc<AutoMixShared>, path: String, epoch: u64) {
    if path.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if automix.prefetch_is_current(epoch) {
            let _ = automix.ensure_tail_loudness(&path, Some(epoch)).await;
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
    // 曲尾响度预取以当前实际播放路径为键（NCM 等加密格式的解密路径与源路径不同）。
    let current_playback_path = ctx.gapless.lock().await.current_playback_path.clone();
    let trailing_silence = match current_playback_path.as_deref() {
        Some(path) => ctx
            .automix
            .cached_tail_loudness(path)
            .await
            .map(|profile| profile.trailing_silence)
            .unwrap_or(0.0),
        None => 0.0,
    };
    let audible_remaining = audible_remaining_secs(remaining, trailing_silence);
    let arm_window = mode.arm_window_secs() + ARM_LEAD_MARGIN_SECS;
    if !(-0.2..=arm_window).contains(&audible_remaining) {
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

mod planner;
pub(crate) use planner::*;
mod controller;
pub use controller::note_prepared;
use controller::run_controller;

#[cfg(test)]
mod tests;
