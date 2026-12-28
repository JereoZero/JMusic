//! Pro 版 AutoMix 自动混音过渡引擎。
//!
//! 仅在 `pro-formats`（Pro 构建）下编译。核心流程：
//! 1. 进度循环在当前曲目接近结尾、下一首已预解码时，生成一次性过渡令牌并启动控制器；
//! 2. 控制器按当前档位启动下一首、把上一首移入 outgoing 并在后台按曲线混合音量；
//! 3. 过渡完成后只保留新曲目，取消/暂停/切歌/seek 通过递增令牌代数使控制器退出。
//!
//! 已接入三档：柔滑渐变（等功率长交叉）、节拍融合（BPM/拍点匹配）与
//! 滤波冲切（尾段低通扫频收紧，在下一首强起音点打开滤波并快速交接）。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};

use kira::effect::filter::{FilterHandle, FilterMode};
use kira::sound::streaming::StreamingSoundHandle;
use kira::sound::PlaybackPosition;
use kira::{Decibels, Mix, PlaybackRate, Tween};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock};
use tracing::{info, warn};

use crate::audio_decoder::AudioDecoderError;

use super::automix_analysis::{
    analyze_file, analyze_tail_beat, match_tempo_rate, BeatGrid, TrackAnalysis,
};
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
const TICK: Duration = Duration::from_millis(16);
/// 节拍融合：剩余不足 4 秒时不再等待下一个拍点，避免过渡过短。
const MIN_BEAT_OVERLAP_SECS: f64 = 4.0;
/// 节拍融合：过渡结束后恢复原速的渐变时长（毫秒）。
const RATE_RESTORE_MS: u64 = 600;
/// 分析缓存上限，超出时整体清空（旧曲目分析可重新计算）。
const ANALYSIS_CACHE_CAP: usize = 24;
/// 滤波冲切：打开状态截止频率与扫频终点频率（Hz）。
pub const FILTER_OPEN_HZ: f64 = 20_000.0;
pub const FILTER_CLOSED_HZ: f64 = 320.0;
/// 滤波冲切：目标在曲尾约 2 秒处打开滤波并交接，扫频 1.2–6 秒、快速交接 0.4–1.4 秒。
const FILTER_DROP_REMAINING_SECS: f64 = 2.0;
const FILTER_SWEEP_MIN_SECS: f64 = 1.2;
const FILTER_SWEEP_MAX_SECS: f64 = 6.0;
const FILTER_HANDOFF_MIN_SECS: f64 = 0.4;
const FILTER_HANDOFF_MAX_SECS: f64 = 1.4;
const FILTER_RES_START: f64 = 0.12;
const FILTER_RES_END: f64 = 0.72;

/// 等功率交叉淡化曲线：A 出、B 入，满足 gain_a² + gain_b² = 1。
pub(crate) fn equal_power_gains(progress: f64) -> (f32, f32) {
    let x = progress.clamp(0.0, 1.0);
    let angle = x * std::f64::consts::FRAC_PI_2;
    (angle.cos() as f32, angle.sin() as f32)
}

/// 节拍融合等待 A 拍点时提前进入交接的窗口与最小轮询间隔。
const BEAT_WAIT_EARLY_SECS: f64 = 0.006;
const BEAT_WAIT_MIN_SLEEP_SECS: f64 = 0.002;

/// 节拍融合临近目标拍点时按剩余时间缩短轮询间隔，避免固定 16ms 轮询造成拍点抖动。
pub(crate) fn beat_wait_sleep(target_secs: f64, position_secs: f64, tick: Duration) -> Duration {
    let remaining = (target_secs - position_secs - BEAT_WAIT_EARLY_SECS).max(0.0);
    let secs = remaining.min(tick.as_secs_f64());
    Duration::from_secs_f64(secs.max(BEAT_WAIT_MIN_SLEEP_SECS))
}

/// 过渡的实际重叠时长：目标时长与当前剩余时长取较小值，并至少保留 1 秒。
pub(crate) fn effective_overlap_secs(remaining_secs: f64, desired_secs: f64) -> f64 {
    remaining_secs.clamp(1.0, desired_secs.max(1.0))
}

/// 过渡实际重叠还需不超过下一首入场后的剩余时长，避免短曲在交叉淡化尚未完成时结束；下限保留 0.25 秒淡入。
pub(crate) fn effective_overlap_with_next(
    remaining_secs: f64,
    desired_secs: f64,
    next_remaining_secs: Option<f64>,
) -> f64 {
    let overlap = effective_overlap_secs(remaining_secs, desired_secs);
    match next_remaining_secs.filter(|secs| secs.is_finite()) {
        Some(next_remaining) => overlap.min(next_remaining.clamp(0.25, SMOOTH_OVERLAP_SECS)),
        None => overlap,
    }
}

/// 滤波冲切扫频曲线：从 20kHz 指数下降到 320Hz。
pub(crate) fn filter_sweep_cutoff(progress: f64) -> f64 {
    let x = progress.clamp(0.0, 1.0);
    FILTER_OPEN_HZ * (FILTER_CLOSED_HZ / FILTER_OPEN_HZ).powf(x)
}

/// 滤波冲切的两个阶段时长（秒）：先扫频收紧，再快速交接。
/// 返回值满足 `sweep + handoff <= total_overlap`。
pub(crate) fn filter_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.4);
    if total <= 1.6 {
        return (total * 0.5, total * 0.5);
    }
    let sweep =
        (total - FILTER_DROP_REMAINING_SECS).clamp(FILTER_SWEEP_MIN_SECS, FILTER_SWEEP_MAX_SECS);
    let handoff = (total - sweep).clamp(FILTER_HANDOFF_MIN_SECS, FILTER_HANDOFF_MAX_SECS);
    (sweep, handoff)
}

struct OutgoingTrack {
    handle: StreamingSoundHandle<AudioDecoderError>,
    gain_db: f64,
    /// 当前淡出增益系数（0..=1），供过渡中调音量/静音时同步旧曲音量。
    fade: f32,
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
    /// 当前曲尾段局部节拍网格缓存（含失败缓存，避免反复分析同一曲）。
    tail_beat_cache: Mutex<HashMap<String, Option<BeatGrid>>>,
    /// Pro 版主轨低通滤波器句柄；正常播放时保持纯干声（Mix::DRY）。
    filter: StdMutex<Option<FilterHandle>>,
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
            tail_beat_cache: Mutex::new(HashMap::new()),
            filter: StdMutex::new(None),
        })
    }

    /// 安装/替换主轨滤波句柄（音频管理器初始化或切换输出设备时调用）。
    pub(crate) fn replace_filter_handle(&self, handle: FilterHandle) {
        let mut guard = self.filter.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some(handle);
    }

    fn with_filter<R>(&self, f: impl FnOnce(&mut FilterHandle) -> R) -> Option<R> {
        let mut guard = self.filter.lock().unwrap_or_else(|e| e.into_inner());
        guard.as_mut().map(f)
    }

    /// 恢复纯干声直通：取消扫频/切歌/seek 后不留下滤波残留。
    pub(crate) fn reset_filter(&self) {
        self.with_filter(|fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(FILTER_OPEN_HZ, Tween::default());
            fh.set_resonance(0.0, Tween::default());
            fh.set_mix(Mix::DRY, Tween::default());
        });
    }

    fn begin_filter_sweep(&self) {
        self.with_filter(|fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(FILTER_OPEN_HZ, Tween::default());
            fh.set_resonance(FILTER_RES_START, Tween::default());
            fh.set_mix(Mix::WET, Tween::default());
        });
    }

    fn update_filter_sweep(&self, progress: f64) {
        let cutoff = filter_sweep_cutoff(progress);
        let resonance =
            FILTER_RES_START + (FILTER_RES_END - FILTER_RES_START) * progress.clamp(0.0, 1.0);
        let tween = Tween {
            duration: TICK,
            ..Default::default()
        };
        self.with_filter(|fh| {
            fh.set_cutoff(cutoff, tween);
            fh.set_resonance(resonance, tween);
        });
    }

    /// 在强起拍处迅速打开低通滤波并退出湿声，让下一首起音直接通过。
    fn open_filter_now(&self) {
        self.with_filter(|fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(FILTER_OPEN_HZ, Tween::default());
            fh.set_resonance(0.0, Tween::default());
            fh.set_mix(Mix::DRY, Tween::default());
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
        {
            let mut rt = self.runtime.lock().await;
            if let Some(mut outgoing) = rt.outgoing.take() {
                outgoing.handle.stop(Tween::default());
            }
        }
        self.reset_filter();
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
                effective_decibels(volume * outgoing.fade, outgoing.gain_db),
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

    /// 读取/分析当前曲尾段的局部节拍网格；失败结果也会缓存，控制器直接回退曲首网格。
    async fn ensure_tail_beat(&self, path: &str) -> Option<BeatGrid> {
        if path.is_empty() {
            return None;
        }
        {
            let cache = self.tail_beat_cache.lock().await;
            if let Some(cached) = cache.get(path) {
                return *cached;
            }
        }
        let path_owned = path.to_string();
        let result = tokio::task::spawn_blocking(move || analyze_tail_beat(&path_owned)).await;
        let grid = match result {
            Ok(Ok(grid)) => grid,
            Ok(Err(err)) => {
                warn!("AutoMix 曲尾节拍分析失败（{path}）：{err}");
                None
            }
            Err(err) => {
                warn!("AutoMix 曲尾节拍分析任务异常（{path}）：{err}");
                None
            }
        };
        {
            let mut cache = self.tail_beat_cache.lock().await;
            if cache.len() >= ANALYSIS_CACHE_CAP {
                cache.clear();
            }
            cache.insert(path.to_string(), grid);
        }
        grid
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
/// - 柔滑渐变不依赖音频分析。
pub fn analysis_paths_for_mode(
    mode: AutoMixMode,
    current_playback_path: Option<&str>,
    next_playback_path: &str,
) -> Vec<String> {
    let mut paths = Vec::new();
    if mode == AutoMixMode::Beat {
        if let Some(current) = current_playback_path.filter(|path| !path.is_empty()) {
            paths.push(current.to_string());
        }
    }
    if matches!(mode, AutoMixMode::Beat | AutoMixMode::Filter) && !next_playback_path.is_empty() {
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
fn select_wait_grid(head: &TrackAnalysis, tail: Option<BeatGrid>) -> Option<(BeatGrid, bool)> {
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

/// 在后台预分析当前曲尾段节拍网格，避免临近曲尾才开始解码 Hi-Res 曲目造成等待延迟。
pub fn prefetch_tail_beat(automix: Arc<AutoMixShared>, path: String) {
    if path.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let _ = automix.ensure_tail_beat(&path).await;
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
    if !(-0.2..=SMOOTH_OVERLAP_SECS + ARM_LEAD_MARGIN_SECS).contains(&remaining) {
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
    let mut wait_beat: Option<BeatGrid> = None;
    let mut filter_entry_offset: f64 = 0.0;

    if matches!(mode, AutoMixMode::Beat | AutoMixMode::Filter) {
        let next_analysis = match next_playback_path.as_deref() {
            Some(path) => ctx.automix.ensure_analysis(path).await,
            None => None,
        };
        let (current_analysis, tail_grid) = if mode == AutoMixMode::Beat {
            let current_fut = async {
                match current_playback_path.as_deref() {
                    Some(path) => ctx.automix.ensure_analysis(path).await,
                    None => None,
                }
            };
            let tail_fut = async {
                match current_playback_path.as_deref() {
                    Some(path) => ctx.automix.ensure_tail_beat(path).await,
                    None => None,
                }
            };
            tokio::join!(current_fut, tail_fut)
        } else {
            (None, None)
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
                (Some(a), Some(b))
                    if b.is_reliable()
                        && (a.is_reliable()
                            || tail_grid.is_some_and(|grid| grid.is_reliable())) =>
                {
                    if let Some((wait_grid, using_tail)) = select_wait_grid(&a, tail_grid) {
                        let a_bpm = wait_grid.bpm;
                        if let Some(rate) = match_tempo_rate(a_bpm, b.bpm) {
                            let start_offset = b.beat_entry_offset();
                            plan = TransitionPlan {
                                mode,
                                overlap_target: SMOOTH_OVERLAP_SECS,
                                rate_b: rate,
                                start_offset_b: start_offset,
                            };
                            wait_beat = Some(wait_grid);
                            info!(
                                "AutoMix beat plan: A {:.1} BPM ({} conf {:.2}), B {:.1} BPM (conf {:.2}), rate {:.3}, B entry {:.2}s",
                                a_bpm,
                                if using_tail { "tail grid" } else { "head grid" },
                                wait_grid.confidence,
                                b.bpm,
                                b.confidence,
                                rate,
                                start_offset
                            );
                        } else {
                            info!(
                                "AutoMix beat fallback to smooth: tempo mismatch A {:.1} BPM, B {:.1} BPM",
                                a_bpm, b.bpm
                            );
                        }
                    } else {
                        info!(
                            "AutoMix beat fallback to smooth: weak head grid with octave-shifted tail grid"
                        );
                    }
                }
                _ => {
                    info!(
                        "AutoMix beat fallback to smooth: analysis unavailable or low confidence"
                    );
                }
            }
        } else if mode == AutoMixMode::Filter {
            match next_analysis.as_ref().filter(|b| b.is_reliable()) {
                Some(b) => {
                    filter_entry_offset = b.strong_entry;
                    info!(
                        "AutoMix filter plan: B strong entry {:.2}s (BPM {:.1})",
                        filter_entry_offset, b.bpm
                    );
                }
                None => {
                    info!("AutoMix filter plan: no reliable B analysis, entry from 0.00s");
                }
            }
        }
    }

    // 等待过渡起点：柔滑渐变/滤波冲切按剩余时长触发；节拍融合等到触发后的第一个 A 拍点。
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
                if position >= target - BEAT_WAIT_EARLY_SECS {
                    break;
                }
            }
        } else if remaining <= plan.overlap_target {
            break;
        }
        let sleep_for = match beat_target {
            Some(target) => beat_wait_sleep(target, position, TICK),
            None => TICK,
        };
        tokio::time::sleep(sleep_for).await;
    }

    if mode == AutoMixMode::Filter {
        if let Err(err) =
            run_filter_transition(&ctx, generation, &source_path, filter_entry_offset).await
        {
            warn!("AutoMix 滤波冲切启动失败（{err}）；交回普通播放兜底");
            if ctx.automix.generation() == generation {
                ctx.automix.reset_filter();
            }
            ctx.automix.mark_failed(generation, Some(source_path)).await;
        }
        return;
    }

    if let Err(err) = start_transition(&ctx, generation, &source_path, plan).await {
        warn!("AutoMix 启动失败（{err}）；交回普通播放兜底");
        if ctx.automix.generation() == generation {
            ctx.automix.reset_filter();
        }
        ctx.automix.mark_failed(generation, Some(source_path)).await;
    }
}

/// 滤波冲切：先自动收紧当前曲的低通截止频率，然后打开滤波并在下一首强起音点快速交接。
async fn run_filter_transition(
    ctx: &AutoMixControllerContext,
    generation: u64,
    source_path: &str,
    entry_offset: f64,
) -> Result<(), String> {
    if ctx.automix.generation() != generation {
        return Err("transition superseded".to_string());
    }
    let (app_state, position, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.position, st.duration)
    };
    if app_state != PlaybackState::Playing {
        return Err("player not playing".to_string());
    }
    let actual_position = {
        let handle = ctx.handle.lock().await;
        handle.as_ref().map(|h| h.position()).unwrap_or(position)
    };
    let remaining = duration
        .map(|d| d - actual_position)
        .unwrap_or(SMOOTH_OVERLAP_SECS);
    let total_overlap = effective_overlap_secs(remaining, SMOOTH_OVERLAP_SECS);
    let (sweep_secs, handoff_secs) = filter_phases(total_overlap);

    ctx.automix.begin_filter_sweep();
    info!(
        "AutoMix filter sweep started (sweep {:.2}s, handoff {:.2}s, B entry {:.2}s)",
        sweep_secs, handoff_secs, entry_offset
    );

    // 扫频阶段：不持有 play_lock，保证用户暂停/seek/切歌时可立即响应。
    let mut elapsed = 0.0f64;
    let mut last = Instant::now();
    loop {
        if ctx.automix.generation() != generation {
            return Err("transition superseded".to_string());
        }
        if ctx.automix.mode() != AutoMixMode::Filter {
            return Err("mode changed".to_string());
        }
        let state = ctx.state.read().await.state;
        if state == PlaybackState::Stopped {
            return Err("player stopped".to_string());
        }
        if state == PlaybackState::Paused {
            last = Instant::now();
            tokio::time::sleep(TICK).await;
            continue;
        }
        let now = Instant::now();
        elapsed += now.duration_since(last).as_secs_f64();
        last = now;
        let progress = (elapsed / sweep_secs.max(0.001)).clamp(0.0, 1.0);
        ctx.automix.update_filter_sweep(progress);
        if progress >= 1.0 {
            break;
        }
        tokio::time::sleep(TICK).await;
    }

    if ctx.automix.generation() != generation {
        return Err("transition superseded".to_string());
    }
    if ctx.automix.mode() != AutoMixMode::Filter {
        return Err("mode changed".to_string());
    }
    if ctx.state.read().await.state != PlaybackState::Playing {
        return Err("player not playing".to_string());
    }

    // 强起拍处：迅速打开滤波，再从下一首有效起音点进入并快速交接旧歌。
    ctx.automix.open_filter_now();
    let plan = TransitionPlan {
        mode: AutoMixMode::Filter,
        overlap_target: handoff_secs,
        rate_b: 1.0,
        start_offset_b: entry_offset,
    };
    info!(
        "AutoMix filter drop: opening filter and handing off (handoff {:.2}s, offset {:.2}s)",
        handoff_secs, entry_offset
    );
    start_transition(ctx, generation, source_path, plan).await
}

/// 下一首预解码已被 AutoMix 消费但无法起播时，通知前端重置 gapless 准备 key，
/// 与 Gapless 调度失败路径（C-18）保持一致，便于重新预解码下一首。
fn notify_prepare_failed(ctx: &AutoMixControllerContext, source_path: &str) {
    let _ = ctx.app_handle.emit(
        "gapless_schedule_failed",
        serde_json::json!({ "path": source_path }),
    );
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
    let overlap = effective_overlap_with_next(
        remaining,
        plan.overlap_target,
        next_duration.map(|duration| duration - start_offset),
    );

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
    // 起播参数随 StreamingSoundData 一次性下发：从静音与目标位置/倍率开始，
    // 避免先以默认音量起播再补 set_volume/seek 造成的首帧漏音或时序抖动。
    let mut next_handle = match manager.play(
        next_sound
            .volume(Decibels::SILENCE)
            .start_position(PlaybackPosition::Seconds(start_offset))
            .playback_rate(PlaybackRate(plan.rate_b)),
    ) {
        Ok(handle) => handle,
        Err(e) => {
            drop(manager_guard);
            notify_prepare_failed(ctx, &next_source_path);
            return Err(format!("play next failed: {e}"));
        }
    };
    drop(manager_guard);

    let Some(outgoing_handle) = handle_guard.take() else {
        next_handle.stop(Tween::default());
        notify_prepare_failed(ctx, &next_source_path);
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
            fade: 1.0,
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

        let fade_tween = Tween {
            duration: TICK,
            ..Default::default()
        };
        {
            let mut handle = ctx.handle.lock().await;
            if let Some(h) = handle.as_mut() {
                h.set_volume(effective_decibels(volume * fade_b, gain_b), fade_tween);
            }
        }
        {
            let mut rt = ctx.automix.runtime.lock().await;
            if let Some(outgoing) = rt.outgoing.as_mut() {
                if outgoing.generation == generation {
                    outgoing.fade = fade_a;
                    outgoing.handle.set_volume(
                        effective_decibels(volume * fade_a, outgoing.gain_db),
                        fade_tween,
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

/// 准备下一首时维护失败兜底标记：同一首曲目上次 AutoMix 失败后保持兜底，
/// 不反复重试；准备其他下一首时清除旧标记，允许再次尝试 AutoMix。
pub async fn note_prepared(automix: &AutoMixShared, source_path: &str) {
    automix.clear_failed_for_other_source(source_path).await;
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
    fn effective_overlap_with_next_caps_for_short_tracks() {
        assert_eq!(effective_overlap_with_next(8.0, 8.0, Some(3.0)), 3.0);
        assert_eq!(effective_overlap_with_next(8.0, 8.0, Some(12.0)), 8.0);
        assert_eq!(effective_overlap_with_next(4.0, 8.0, None), 4.0);
        assert_eq!(effective_overlap_with_next(8.0, 8.0, Some(0.0)), 0.25);
    }

    #[test]
    fn filter_sweep_curve_is_monotonic_and_reaches_closed_cutoff() {
        assert_eq!(filter_sweep_cutoff(0.0), FILTER_OPEN_HZ);
        assert!((filter_sweep_cutoff(1.0) - FILTER_CLOSED_HZ).abs() < 1e-6);
        let mut prev = filter_sweep_cutoff(0.0);
        for step in 1..=10 {
            let cur = filter_sweep_cutoff(step as f64 / 10.0);
            assert!(cur < prev, "step {step}: {prev} -> {cur}");
            prev = cur;
        }
        assert_eq!(filter_sweep_cutoff(-1.0), FILTER_OPEN_HZ);
        assert!((filter_sweep_cutoff(2.0) - FILTER_CLOSED_HZ).abs() < 1e-6);
    }

    #[test]
    fn filter_phases_within_overlap_budget() {
        for overlap in [0.5, 1.0, 1.6, 1.8, 2.0, 2.5, 4.0, 6.0, 7.0, 8.0] {
            let (sweep, handoff) = filter_phases(overlap);
            assert!(sweep > 0.0 && handoff > 0.0);
            assert!(
                sweep + handoff <= overlap + 1e-9,
                "overlap {overlap}: sweep {sweep} handoff {handoff}"
            );
            assert!(handoff <= FILTER_HANDOFF_MAX_SECS + 1e-9);
        }
        let (sweep, handoff) = filter_phases(8.0);
        assert!((sweep - 6.0).abs() < 1e-9);
        assert!((handoff - 1.4).abs() < 1e-9);
    }

    #[tokio::test]
    async fn failed_source_allows_gapless_fallback() {
        let automix = AutoMixShared::new();
        automix.store_mode(AutoMixMode::Smooth);
        assert!(owns_transition(&automix, Some("/music/next.mp3")));

        let generation = automix.try_arm("/music/next.mp3").await.expect("arm");
        assert!(automix.is_busy());
        automix
            .mark_failed(generation, Some("/music/next.mp3".to_string()))
            .await;

        assert!(!automix.is_busy());
        assert!(!owns_transition(&automix, Some("/music/next.mp3")));
    }

    #[tokio::test]
    async fn preparing_other_source_clears_failed_fallback() {
        let automix = AutoMixShared::new();
        automix.store_mode(AutoMixMode::Smooth);
        let generation = automix.try_arm("/music/next.mp3").await.expect("arm");
        automix
            .mark_failed(generation, Some("/music/next.mp3".to_string()))
            .await;

        // 同一路径重新 prepare 不重试 AutoMix，仍由 Gapless 兜底
        note_prepared(&automix, "/music/next.mp3").await;
        assert!(!owns_transition(&automix, Some("/music/next.mp3")));
        assert!(automix.try_arm("/music/next.mp3").await.is_none());

        // 换成另一首后清除旧失败标记，允许重新尝试 AutoMix
        note_prepared(&automix, "/music/other.mp3").await;
        assert!(owns_transition(&automix, Some("/music/next.mp3")));
        assert!(automix.try_arm("/music/next.mp3").await.is_some());
    }

    #[test]
    fn beat_wait_sleep_shrinks_near_target() {
        let tick = Duration::from_millis(16);
        assert_eq!(beat_wait_sleep(10.0, 9.0, tick), tick);
        let near = beat_wait_sleep(10.0, 9.994, tick);
        assert!(near < tick && near >= Duration::from_millis(2));
        let at_target = beat_wait_sleep(10.0, 10.0, tick);
        assert_eq!(at_target, Duration::from_millis(2));
    }

    #[test]
    fn select_wait_grid_prefers_reliable_tail() {
        let head = TrackAnalysis {
            bpm: 84.0,
            confidence: 0.123,
            beat_phase: 0.2,
            first_audible: 0.0,
            strong_entry: 0.0,
        };
        // 曲首低置信、曲尾置信明显更高：即使 BPM 偏差超过 3% 也采用曲尾局部网格。
        let tail = BeatGrid {
            bpm: 87.5,
            beat_phase: 0.4,
            confidence: 0.38,
        };
        let (grid, using_tail) = select_wait_grid(&head, Some(tail)).expect("grid");
        assert!(using_tail);
        assert_eq!(grid.bpm, 87.5);

        // 曲尾置信不足且 BPM 偏差超限：回退曲首网格。
        let weak_tail = BeatGrid {
            bpm: 80.0,
            beat_phase: 0.1,
            confidence: 0.13,
        };
        let (grid, using_tail) = select_wait_grid(&head, Some(weak_tail)).expect("grid");
        assert!(!using_tail);
        assert_eq!(grid.bpm, 84.0);
    }

    #[test]
    fn select_wait_grid_uses_reliable_tail_when_head_is_weak() {
        let weak_head = TrackAnalysis {
            bpm: 126.0,
            confidence: 0.11,
            beat_phase: 0.2,
            first_audible: 0.0,
            strong_entry: 0.0,
        };
        let tail = BeatGrid {
            bpm: 95.95,
            beat_phase: 0.3,
            confidence: 0.46,
        };
        let (grid, using_tail) = select_wait_grid(&weak_head, Some(tail)).expect("tail grid");
        assert!(using_tail);
        assert_eq!(grid.bpm, 95.95);
    }

    #[test]
    fn select_wait_grid_rejects_octave_split_when_head_is_weak() {
        let weak_head = TrackAnalysis {
            bpm: 80.0,
            confidence: 0.06,
            beat_phase: 0.2,
            first_audible: 0.0,
            strong_entry: 0.0,
        };
        let double_tail = BeatGrid {
            bpm: 158.7,
            beat_phase: 0.3,
            confidence: 0.25,
        };
        assert!(select_wait_grid(&weak_head, Some(double_tail)).is_none());
    }

    #[test]
    fn select_wait_grid_keeps_reliable_head_on_metrical_alias() {
        // 真实样本映射：烟花易冷 实际约 77 BPM，曲首 152.95≈2×77、曲尾 117.95≈3/2×77。
        let head = TrackAnalysis {
            bpm: 152.95,
            confidence: 0.18,
            beat_phase: 0.2,
            first_audible: 0.0,
            strong_entry: 0.0,
        };
        let tail = BeatGrid {
            bpm: 117.95,
            beat_phase: 0.4,
            confidence: 0.24,
        };
        let (grid, using_tail) = select_wait_grid(&head, Some(tail)).expect("grid");
        assert!(!using_tail);
        assert_eq!(grid.bpm, 152.95);

        // 3:2 伪峰（伊斯坦堡：曲首 105.95、曲尾 158.75、曲尾置信略高）同样保留曲首。
        let head_3_2 = TrackAnalysis {
            bpm: 105.95,
            confidence: 0.24,
            beat_phase: 0.1,
            first_audible: 0.0,
            strong_entry: 0.0,
        };
        let tail_3_2 = BeatGrid {
            bpm: 158.75,
            beat_phase: 0.2,
            confidence: 0.30,
        };
        let (grid, using_tail) = select_wait_grid(&head_3_2, Some(tail_3_2)).expect("grid");
        assert!(!using_tail);
        assert_eq!(grid.bpm, 105.95);
    }

    #[test]
    fn tail_bpm_drift_is_bounded() {
        assert!(tail_bpm_compatible(120.0, 123.0));
        assert!(tail_bpm_compatible(120.0, 116.5));
        assert!(!tail_bpm_compatible(120.0, 124.0));
        assert!(!tail_bpm_compatible(120.0, 80.0));
        assert!(!tail_bpm_compatible(0.0, 120.0));
    }

    #[test]
    fn analysis_paths_match_mode_requirements() {
        assert_eq!(
            analysis_paths_for_mode(AutoMixMode::Beat, Some("/a.mp3"), "/b.mp3"),
            vec!["/a.mp3".to_string(), "/b.mp3".to_string()]
        );
        assert_eq!(
            analysis_paths_for_mode(AutoMixMode::Beat, None, "/b.mp3"),
            vec!["/b.mp3".to_string()]
        );
        assert_eq!(
            analysis_paths_for_mode(AutoMixMode::Filter, Some("/a.mp3"), "/b.mp3"),
            vec!["/b.mp3".to_string()]
        );
        assert!(analysis_paths_for_mode(AutoMixMode::Smooth, Some("/a.mp3"), "/b.mp3").is_empty());
        assert!(analysis_paths_for_mode(AutoMixMode::Off, Some("/a.mp3"), "/b.mp3").is_empty());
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
