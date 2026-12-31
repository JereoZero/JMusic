//! AutoMix 轻量音频分析：BPM、节拍相位、首个有效起音点。
//!
//! 仅随 Pro 版 AutoMix 模块编译。分析前约 45 秒音频，按 100Hz 计算 RMS 包络与
//! 半波整流起音强度，再用自相关估计 BPM、梳状搜索确定拍点相位。全程在
//! `spawn_blocking` 中执行，不占用音频线程；分析失败或置信度不足时由调用方回退到
//! 柔滑渐变，不影响正常播放。

use kira::sound::streaming::Decoder as KiraDecoder;
use serde::{Deserialize, Serialize};

use super::automix_key::{estimate_key_from_mono, TrackKey};
use super::automix_structure::{analyze_track_structure, TrackStructure};
use crate::audio_decoder::AudioDecoder;

/// 包络采样率（帧/秒）。
pub const ENVELOPE_HZ: f64 = 100.0;
/// BPM 搜索范围。
pub const SEARCH_MIN_BPM: f64 = 70.0;
pub const SEARCH_MAX_BPM: f64 = 180.0;
/// 输出 BPM 的规范区间：区间外的速度按倍速/半速折叠，便于不同曲目比较。
pub const CANONICAL_MIN_BPM: f64 = 80.0;
pub const CANONICAL_MAX_BPM: f64 = 160.0;
/// 参与节拍匹配的最低置信度。
pub const MIN_BEAT_CONFIDENCE: f32 = 0.12;
/// 强拍位置的最低置信度；低于此值时不进行小节/乐句边界对齐。
pub const MIN_DOWNBEAT_CONFIDENCE: f32 = 0.08;
/// 非默认 4/4 拍号的最低强拍置信度；更严格以防 4/4 曲目被 2/3/6 拍模板偶然拟合。
const NON_DEFAULT_METER_MIN_DOWNBEAT_CONFIDENCE: f32 = 0.15;
/// 默认 4/4 拍一小节 4 拍；实际拍号与乐句长度由分析结果给出。
pub const BEATS_PER_BAR: usize = 4;
/// 支持的拍号（每小节拍数：4/4、3/4、6/8 复拍子按 2 或 6 个脉冲表示）与乐句小节数。
pub const SUPPORTED_BEATS_PER_BAR: [u8; 4] = [2, 3, 4, 6];
pub const SUPPORTED_PHRASE_BARS: [u8; 3] = [2, 4, 8];
pub const DEFAULT_BEATS_PER_BAR: u8 = 4;
pub const DEFAULT_PHRASE_BARS: u8 = 4;

fn default_beats_per_bar() -> u8 {
    DEFAULT_BEATS_PER_BAR
}

fn default_phrase_bars() -> u8 {
    DEFAULT_PHRASE_BARS
}
/// 分析时长上限与最短可靠时长（秒）。
const ANALYSIS_MAX_SECS: f64 = 45.0;
const MIN_ANALYSIS_SECS: f64 = 6.0;
/// 拍点相位拟合优先使用的前段时长；前段节拍能量不足时再回退到完整分析窗口，
/// 避免整段平均相位在曲目后段出现轻微速度漂移时把入场拍点带偏。
const PHASE_FIT_SECS: f64 = 24.0;
/// 当前曲目曲尾局部节拍网格的解码窗口时长（秒）。
const TAIL_ANALYSIS_SECS: f64 = 16.0;
/// 速度先验：以 120 BPM 为中心、标准差 0.5 个八度的对数正态先验，
/// 抑制 3:2 / 4:3 切分节奏产生的伪峰值（参考 librosa tempo 的 logprior 思路）。
const TEMPO_PRIOR_CENTER_BPM: f64 = 120.0;
const TEMPO_PRIOR_STD_OCTAVES: f64 = 0.5;
/// BPM 粗搜 / 细搜步长。
const BPM_COARSE_STEP: f64 = 0.5;
const BPM_FINE_STEP: f64 = 0.05;

/// 可独立使用的拍点网格（BPM 与绝对拍点相位），用于曲尾局部节拍等待。
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BeatGrid {
    pub bpm: f64,
    /// 从曲目起点算起的第一个拍点相位，范围 `[0, beat_period)`。
    pub beat_phase: f64,
    pub confidence: f32,
    /// 每小节拍数（2/3/4/6；6/8 复拍子可按 2 个附点四分拍或 6 个八分脉冲表示）。
    pub beats_per_bar: u8,
    /// 强拍相对于网格拍序号的相位：拍序号满足 `k % beats_per_bar == downbeat_index` 的拍为强拍。
    pub downbeat_index: u8,
    /// 强拍位置置信度（0..1，基于各拍位低频/全频重音均值差距）；低置信度不做小节对齐。
    pub downbeat_confidence: f32,
    /// 乐句包含的小节数（2/4/8；由多频带节拍特征自相似自适应估计，默认 4）。
    pub phrase_bars: u8,
}

impl BeatGrid {
    pub fn beat_period(&self) -> f64 {
        60.0 / self.bpm
    }

    /// 每小节拍数；数据非法时退回默认 4/4。
    pub fn bar_beats(&self) -> usize {
        if SUPPORTED_BEATS_PER_BAR.contains(&self.beats_per_bar) {
            self.beats_per_bar as usize
        } else {
            BEATS_PER_BAR
        }
    }

    /// 乐句小节数；数据非法时退回默认 4 小节。
    pub fn phrase_bars(&self) -> usize {
        if SUPPORTED_PHRASE_BARS.contains(&self.phrase_bars) {
            self.phrase_bars as usize
        } else {
            DEFAULT_PHRASE_BARS as usize
        }
    }

    /// 一个乐句包含的拍数（每小节拍数 × 乐句小节数）。
    pub fn phrase_beats(&self) -> usize {
        self.bar_beats() * self.phrase_bars()
    }

    pub fn phase_at(&self, position_secs: f64) -> f64 {
        phase_at_with(self.beat_phase, self.beat_period(), position_secs)
    }

    pub fn is_reliable(&self) -> bool {
        self.confidence >= MIN_BEAT_CONFIDENCE
            && self.bpm.is_finite()
            && self.bpm > 0.0
            && self.beat_phase.is_finite()
    }

    pub fn has_reliable_downbeat(&self) -> bool {
        self.is_reliable()
            && SUPPORTED_BEATS_PER_BAR.contains(&self.beats_per_bar)
            && (self.downbeat_index as usize) < self.beats_per_bar as usize
            && self.downbeat_confidence.is_finite()
            && self.downbeat_confidence >= MIN_DOWNBEAT_CONFIDENCE
    }

    pub fn time_to_next_beat(&self, position_secs: f64) -> f64 {
        let period = self.beat_period();
        let phase = self.phase_at(position_secs);
        if phase <= 1e-6 {
            0.0
        } else {
            (period - phase).clamp(0.0, period)
        }
    }

    /// 不大于给定时间的最晚拍点；若该时间早于网格首拍则返回 None。
    pub fn beat_at_or_before(&self, secs: f64) -> Option<f64> {
        if !self.is_reliable() || !secs.is_finite() {
            return None;
        }
        let period = self.beat_period();
        let steps = ((secs - self.beat_phase) / period + 1e-9).floor();
        if !steps.is_finite() || steps < 0.0 {
            return None;
        }
        Some(self.beat_phase + steps * period)
    }

    /// 不小于给定时间的最早拍点；若网格不可靠或结果非法则返回 None。
    pub fn beat_at_or_after(&self, secs: f64) -> Option<f64> {
        if !self.is_reliable() || !secs.is_finite() {
            return None;
        }
        let period = self.beat_period();
        let steps = ((secs - self.beat_phase) / period - 1e-9).ceil().max(0.0);
        if !steps.is_finite() {
            return None;
        }
        Some((self.beat_phase + steps * period).max(0.0))
    }

    fn boundary_at_or_after(&self, secs: f64, stride: usize) -> Option<f64> {
        if !self.has_reliable_downbeat() || !secs.is_finite() {
            return None;
        }
        let period = self.beat_period();
        let interval = period * stride as f64;
        let base = self.beat_phase + self.downbeat_index as f64 * period;
        if secs <= base {
            return Some(base);
        }
        let steps = ((secs - base) / interval - 1e-9).ceil().max(0.0);
        if !steps.is_finite() {
            return None;
        }
        Some(base + steps * interval)
    }

    fn boundary_at_or_before(&self, secs: f64, stride: usize) -> Option<f64> {
        if !self.has_reliable_downbeat() || !secs.is_finite() {
            return None;
        }
        let period = self.beat_period();
        let interval = period * stride as f64;
        let base = self.beat_phase + self.downbeat_index as f64 * period;
        if secs < base {
            return None;
        }
        let steps = ((secs - base) / interval + 1e-9).floor().max(0.0);
        if !steps.is_finite() {
            return None;
        }
        Some(base + steps * interval)
    }

    /// 大于等于给定时间的最早强拍（小节起点）。
    pub fn downbeat_at_or_after(&self, secs: f64) -> Option<f64> {
        self.boundary_at_or_after(secs, self.bar_beats())
    }

    /// 大于等于给定时间的最早乐句起点（默认 4/4 为 16 拍；其他拍号按实际小节拍数 × 乐句小节数）。
    pub fn phrase_start_at_or_after(&self, secs: f64) -> Option<f64> {
        self.boundary_at_or_after(secs, self.phrase_beats())
    }

    /// 不晚于给定时间的最晚强拍。
    pub fn downbeat_at_or_before(&self, secs: f64) -> Option<f64> {
        self.boundary_at_or_before(secs, self.bar_beats())
    }

    /// 不晚于给定时间的最晚乐句起点。
    pub fn phrase_start_at_or_before(&self, secs: f64) -> Option<f64> {
        self.boundary_at_or_before(secs, self.phrase_beats())
    }
}

fn phase_at_with(beat_phase: f64, period: f64, position_secs: f64) -> f64 {
    let raw = (position_secs - beat_phase).rem_euclid(period);
    if raw >= period {
        0.0
    } else {
        raw
    }
}

/// 单曲分析结果。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TrackAnalysis {
    /// 规范区间内的 BPM。
    pub bpm: f64,
    /// 节拍自相关置信度（约 0..1）。
    pub confidence: f32,
    /// 拍点网格相位：从曲目起点到第一个拍点的秒数，范围 `[0, beat_period)`。
    pub beat_phase: f64,
    /// 第一个可听音频位置（秒）。
    pub first_audible: f64,
    /// 第一个强起音点（秒），用于滤波冲切档位定位下一首切入点。
    pub strong_entry: f64,
    /// 每小节拍数（2/3/4/6），与 `beat_phase`/`downbeat_index` 对应；旧缓存缺失时默认 4。
    #[serde(default = "default_beats_per_bar")]
    pub beats_per_bar: u8,
    /// 强拍相位（0..beats_per_bar-1），与 `beat_phase` 对应拍序号取模。
    pub downbeat_index: u8,
    /// 强拍位置置信度（0..1）；不足时乐句/小节档位退回普通拍点或柔滑路径。
    pub downbeat_confidence: f32,
    /// 乐句小节数（2/4/8），由分析阶段按拍点特征自相似估计；旧缓存缺失时默认 4。
    #[serde(default = "default_phrase_bars")]
    pub phrase_bars: u8,
    /// 调性估计；缺失或低置信度时调用方视为未知调性（不参与和声评分）。
    #[serde(default)]
    pub key: Option<TrackKey>,
    /// 前 45 秒结构摘要（逐秒能量/人声活动度、段落与 cue）；旧缓存缺失时为 None。
    #[serde(default)]
    pub structure: Option<TrackStructure>,
}

impl TrackAnalysis {
    pub fn beat_period(&self) -> f64 {
        60.0 / self.bpm
    }

    pub fn bar_beats(&self) -> usize {
        if SUPPORTED_BEATS_PER_BAR.contains(&self.beats_per_bar) {
            self.beats_per_bar as usize
        } else {
            BEATS_PER_BAR
        }
    }

    pub fn phrase_bars(&self) -> usize {
        if SUPPORTED_PHRASE_BARS.contains(&self.phrase_bars) {
            self.phrase_bars as usize
        } else {
            DEFAULT_PHRASE_BARS as usize
        }
    }

    pub fn is_reliable(&self) -> bool {
        self.confidence >= MIN_BEAT_CONFIDENCE
            && self.bpm.is_finite()
            && self.bpm > 0.0
            && self.beat_phase.is_finite()
    }

    pub fn beat_grid(&self) -> BeatGrid {
        BeatGrid {
            bpm: self.bpm,
            beat_phase: self.beat_phase,
            confidence: self.confidence,
            beats_per_bar: self.beats_per_bar,
            downbeat_index: self.downbeat_index,
            downbeat_confidence: self.downbeat_confidence,
            phrase_bars: self.phrase_bars,
        }
    }

    /// 大于等于给定时间的最早拍点。
    pub fn beat_at_or_after(&self, secs: f64) -> f64 {
        let period = self.beat_period();
        let offset = secs - self.beat_phase;
        let steps = (offset / period - 1e-9).ceil().max(0.0);
        (self.beat_phase + steps * period).max(0.0)
    }

    /// 节拍融合档位从下一首切入时使用的起点：对齐到第一个有效声音后的拍点，
    /// 跳过前导静音且保证下一首从拍点开始播放。
    pub fn beat_entry_offset(&self) -> f64 {
        self.beat_at_or_after(self.first_audible)
    }

    /// 下一首最早可靠强拍（或首可听点的下一拍）入场位置；强拍不可靠时返回拍点兜底。
    pub fn downbeat_entry_offset(&self) -> (f64, bool) {
        if let Some(offset) = self.beat_grid().downbeat_at_or_after(self.first_audible) {
            (offset, true)
        } else if self.is_reliable() {
            (self.beat_entry_offset(), false)
        } else {
            (self.first_audible.max(0.0), false)
        }
    }

    /// 下一首最早可靠四小节乐句起点入场位置；乐句不可靠时返回拍点或首可听点兜底。
    pub fn phrase_entry_offset(&self) -> (f64, bool) {
        if let Some(offset) = self
            .beat_grid()
            .phrase_start_at_or_after(self.first_audible)
        {
            (offset, true)
        } else if self.is_reliable() {
            (self.beat_entry_offset(), false)
        } else {
            (self.first_audible.max(0.0), false)
        }
    }
}

/// 过渡期响度匹配读取的曲首/曲尾窗口时长（秒）。
pub const LOUDNESS_WINDOW_SECS: f64 = 8.0;
/// 曲尾响度分析的回看时长（秒）：需覆盖整段尾静音，再从中截取末尾 8 秒有效音乐作为响度窗口。
const TAIL_LOUDNESS_LOOKBACK_SECS: f64 = 20.0;
/// 曲首/曲尾长静音边缘扫描上限（秒）：前 20 秒/后 20 秒窗口找不到可听端点时，
/// 按 20 秒分块继续向前/向后搜索，最多扫描 120 秒，避免极端文件整曲解码。
const EDGE_SILENCE_SCAN_MAX_SECS: f64 = 120.0;
const EDGE_SCAN_CHUNK_SECS: f64 = 20.0;
/// 有效响度帧门限：低于窗口峰值 5%（约 -26 dB）的帧视为静音/淡出尾音，不计入平均响度。
const LOUDNESS_GATE_RATIO: f32 = 0.05;
/// 跳过前导静音的相对门限：仅把低于窗口峰值 0.2%（约 -54 dB）且连续 3 帧（30ms）的片段视为静音，
/// 避免把弱起、慢渐入等安静的编曲前奏误判成静音而跳过。
const LEADING_SILENCE_RATIO: f32 = 0.002;
/// 静音块的绝对峰值下限：低于该值的窗口不参与静音门限计算，视为全静音。
const SILENCE_PEAK_FLOOR: f32 = 1e-4;

/// 过渡期人声频段能量估计的下限/上限频率（Hz）：约覆盖 1–4 kHz 人声主体。
pub const VOCAL_BAND_LOW_HZ: f64 = 1000.0;
pub const VOCAL_BAND_HIGH_HZ: f64 = 4000.0;

/// 音频窗口的响度与峰值（线性幅度）。过渡期用它对两首曲目做响度匹配和峰值余量保护。
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LoudnessProfile {
    /// 有效帧的 RMS 响度（线性幅度）。
    pub rms: f32,
    /// 有效帧中约 1–4 kHz 人声频段的 RMS 响度（线性幅度）；分析不可用时为 0。
    pub vocal_rms: f32,
    /// 有效帧经 ITU-R BS.1770 K 加权后的 RMS 响度（线性幅度）；K 加权不可用时为 0，
    /// 过渡匹配应回退到未加权的 `rms`。
    pub perceptual_rms: f32,
    /// 窗口内真实采样峰值（线性幅度，未乘 ReplayGain）。
    pub peak: f32,
    /// 窗口内首个可听音频相对窗口起点的位置（秒）；用于柔滑/回退路径跳过前导静音。
    pub first_audible: f64,
    /// 曲尾窗口末尾距最后一个可听帧的时长（秒）；用于把过渡终点对齐到可听曲尾而非文件末尾。
    /// 曲首分析固定为 0。
    pub trailing_silence: f64,
}

impl LoudnessProfile {
    pub fn is_valid(&self) -> bool {
        self.rms.is_finite()
            && self.vocal_rms.is_finite()
            && self.vocal_rms >= 0.0
            && self.perceptual_rms.is_finite()
            && self.perceptual_rms >= 0.0
            && self.peak.is_finite()
            && self.rms > 1e-4
            && self.peak > 1e-4
            && self.first_audible.is_finite()
            && self.first_audible >= 0.0
            && self.trailing_silence.is_finite()
            && self.trailing_silence >= 0.0
    }
}

/// 分析曲首约 8 秒的响度与峰值，供 AutoMix 过渡期匹配下一首入场响度。
/// 前 8 秒全静音时按 20 秒分块向后搜索首个可听起点（上限 120 秒），
/// 再以该起点后的 8 秒作为响度窗口，并把绝对起点写入 `first_audible`。
pub fn analyze_head_loudness(path: &str) -> Result<LoudnessProfile, String> {
    let mut decoder = AudioDecoder::open(path).map_err(|e| e.to_string())?;
    let sample_rate = decoder.sample_rate();
    if sample_rate == 0 {
        return Err("sample rate is zero".to_string());
    }
    let window = decode_loudness_window(&mut decoder, LOUDNESS_WINDOW_SECS)?;
    if let Some(profile) = summarize_loudness_with_k(
        &window.hop_rms,
        &window.hop_vocal_rms,
        Some(&window.hop_k_rms),
        &window.hop_peaks,
        window.envelope_rate,
    ) {
        return Ok(profile);
    }
    let Some(audible_start_frames) = locate_head_audible_start(&mut decoder, sample_rate)? else {
        return Err("音频窗口为静音或无法测量响度".to_string());
    };
    let rate = sample_rate as f64;
    decoder
        .seek(audible_start_frames)
        .map_err(|e| e.to_string())?;
    let window = decode_loudness_window(&mut decoder, LOUDNESS_WINDOW_SECS)?;
    let mut profile = summarize_loudness_with_k(
        &window.hop_rms,
        &window.hop_vocal_rms,
        Some(&window.hop_k_rms),
        &window.hop_peaks,
        window.envelope_rate,
    )
    .ok_or_else(|| "音频窗口为静音或无法测量响度".to_string())?;
    profile.first_audible += audible_start_frames as f64 / rate;
    Ok(profile)
}

/// 分析曲尾响度、峰值与尾静音时长：先回看曲尾约 20 秒，定位最后一个可听帧，
/// 再以该点截取末尾 8 秒作为响度匹配窗口。若最后 20 秒全是尾静音，
/// 按 20 秒分块向前搜索真正的可听曲尾（上限 120 秒），使长尾静音也能被识别并跳过。
pub fn analyze_tail_loudness(path: &str) -> Result<LoudnessProfile, String> {
    let mut decoder = AudioDecoder::open(path).map_err(|e| e.to_string())?;
    let sample_rate = decoder.sample_rate();
    if sample_rate == 0 {
        return Err("sample rate is zero".to_string());
    }
    let total_frames = decoder.num_frames();
    if total_frames == 0 {
        return Err("frame count unavailable".to_string());
    }
    let rate = sample_rate as f64;
    let lookback_frames = (rate * TAIL_LOUDNESS_LOOKBACK_SECS).round() as usize;
    let target = total_frames.saturating_sub(lookback_frames);
    decoder.seek(target).map_err(|e| e.to_string())?;
    let window = decode_loudness_window(&mut decoder, TAIL_LOUDNESS_LOOKBACK_SECS)?;
    if let Some(profile) = summarize_tail_loudness(&window) {
        return Ok(profile);
    }
    let Some(audible_end_frames) = locate_tail_audible_end(&mut decoder, rate, total_frames)?
    else {
        return Err("音频窗口为静音或无法测量响度".to_string());
    };
    let profile = decode_tail_loudness_window(&mut decoder, rate, audible_end_frames)?;
    let trailing_frames = total_frames.saturating_sub(audible_end_frames);
    Ok(LoudnessProfile {
        trailing_silence: trailing_frames as f64 / rate,
        ..profile
    })
}

/// 一段音频窗口按 10ms 帧采集的响度序列与解码长度信息。
struct LoudnessWindow {
    hop_rms: Vec<f32>,
    hop_vocal_rms: Vec<f32>,
    /// 逐帧 K 加权 RMS；仅用于感知响度匹配的对比与后续切换，不影响旧 `rms`。
    hop_k_rms: Vec<f32>,
    hop_peaks: Vec<f32>,
    envelope_rate: f64,
    hop_frames: usize,
    decoded_frames: u64,
    sample_rate: f64,
}

/// 二阶 IIR 双二阶滤波器（Direct Form II Transposed），用于在人声频段分析中
/// 低成本提取约 1–4 kHz 能量，不依赖 FFT。
#[derive(Debug, Clone, Copy)]
struct Biquad {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
}

impl Biquad {
    fn high_pass(sample_rate: f64, cutoff_hz: f64, q: f64) -> Option<Self> {
        let (w0, cos_w0, alpha) = biquad_common(sample_rate, cutoff_hz, q)?;
        let _ = w0;
        let a0 = 1.0 + alpha;
        let b0 = ((1.0 + cos_w0) * 0.5) / a0;
        let b1 = (-(1.0 + cos_w0)) / a0;
        let b2 = b0;
        Some(Self {
            b0,
            b1,
            b2,
            a1: (-2.0 * cos_w0) / a0,
            a2: (1.0 - alpha) / a0,
            z1: 0.0,
            z2: 0.0,
        })
    }

    fn low_pass(sample_rate: f64, cutoff_hz: f64, q: f64) -> Option<Self> {
        let (w0, cos_w0, alpha) = biquad_common(sample_rate, cutoff_hz, q)?;
        let _ = w0;
        let a0 = 1.0 + alpha;
        let b0 = ((1.0 - cos_w0) * 0.5) / a0;
        let b1 = (1.0 - cos_w0) / a0;
        let b2 = b0;
        Some(Self {
            b0,
            b1,
            b2,
            a1: (-2.0 * cos_w0) / a0,
            a2: (1.0 - alpha) / a0,
            z1: 0.0,
            z2: 0.0,
        })
    }

    fn process(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

fn biquad_common(sample_rate: f64, cutoff_hz: f64, q: f64) -> Option<(f64, f64, f64)> {
    if !sample_rate.is_finite()
        || !cutoff_hz.is_finite()
        || !q.is_finite()
        || sample_rate <= 0.0
        || cutoff_hz <= 0.0
        || cutoff_hz >= sample_rate * 0.48
        || q <= 0.0
    {
        return None;
    }
    let w0 = 2.0 * std::f64::consts::PI * cutoff_hz / sample_rate;
    let cos_w0 = w0.cos();
    let alpha = w0.sin() / (2.0 * q);
    Some((w0, cos_w0, alpha))
}

const VOCAL_BAND_FILTER_Q: f64 = std::f64::consts::FRAC_1_SQRT_2;

/// 1–4 kHz 人声频段带通滤波器链（二阶高通 + 二阶低通，Butterworth 响应）。
pub(crate) struct VocalBandFilter {
    high_pass: Biquad,
    low_pass: Biquad,
}

impl VocalBandFilter {
    pub(crate) fn new(sample_rate: f64) -> Option<Self> {
        Some(Self {
            high_pass: Biquad::high_pass(sample_rate, VOCAL_BAND_LOW_HZ, VOCAL_BAND_FILTER_Q)?,
            low_pass: Biquad::low_pass(sample_rate, VOCAL_BAND_HIGH_HZ, VOCAL_BAND_FILTER_Q)?,
        })
    }

    pub(crate) fn process(&mut self, mono: f64) -> f64 {
        let high = self.high_pass.process(mono);
        self.low_pass.process(high)
    }
}

/// ITU-R BS.1770-4 K 加权参数（按采样率用双线性变换生成系数；48kHz 下与标准表一致）。
const K_WEIGHT_SHELF_F0_HZ: f64 = 1681.974450955533;
const K_WEIGHT_SHELF_GAIN_DB: f64 = 3.999843853973347;
const K_WEIGHT_SHELF_Q: f64 = 0.7071752369554196;
const K_WEIGHT_HIGHPASS_F0_HZ: f64 = 38.13547087602444;
const K_WEIGHT_HIGHPASS_Q: f64 = 0.5003270373238773;

fn k_weight_shelf(sample_rate: f64) -> Option<Biquad> {
    if !sample_rate.is_finite() || sample_rate <= 0.0 {
        return None;
    }
    let k = (std::f64::consts::PI * K_WEIGHT_SHELF_F0_HZ / sample_rate).tan();
    let vh = 10f64.powf(K_WEIGHT_SHELF_GAIN_DB / 20.0);
    let vb = vh.powf(0.4996667741545416);
    let k_sq = k * k;
    let q_term = k / K_WEIGHT_SHELF_Q;
    let den = 1.0 + q_term + k_sq;
    let b0 = (vh + vb * q_term + k_sq) / den;
    let b1 = 2.0 * (k_sq - vh) / den;
    let b2 = (vh - vb * q_term + k_sq) / den;
    let a1 = 2.0 * (k_sq - 1.0) / den;
    let a2 = (1.0 - q_term + k_sq) / den;
    [b0, b1, b2, a1, a2]
        .iter()
        .all(|value| value.is_finite())
        .then_some(Biquad {
            b0,
            b1,
            b2,
            a1,
            a2,
            z1: 0.0,
            z2: 0.0,
        })
}

fn k_weight_highpass(sample_rate: f64) -> Option<Biquad> {
    if !sample_rate.is_finite() || sample_rate <= 0.0 {
        return None;
    }
    let k = (std::f64::consts::PI * K_WEIGHT_HIGHPASS_F0_HZ / sample_rate).tan();
    let k_sq = k * k;
    let q_term = k / K_WEIGHT_HIGHPASS_Q;
    let den = 1.0 + q_term + k_sq;
    let a1 = 2.0 * (k_sq - 1.0) / den;
    let a2 = (1.0 - q_term + k_sq) / den;
    [a1, a2]
        .iter()
        .all(|value| value.is_finite())
        .then_some(Biquad {
            b0: 1.0,
            b1: -2.0,
            b2: 1.0,
            a1,
            a2,
            z1: 0.0,
            z2: 0.0,
        })
}

struct KWeightChannel {
    shelf: Biquad,
    high_pass: Biquad,
}

impl KWeightChannel {
    fn new(sample_rate: f64) -> Option<Self> {
        Some(Self {
            shelf: k_weight_shelf(sample_rate)?,
            high_pass: k_weight_highpass(sample_rate)?,
        })
    }

    fn process(&mut self, sample: f64) -> f64 {
        let shelved = self.shelf.process(sample);
        self.high_pass.process(shelved)
    }
}

/// 立体声 K 加权滤波器链：左右声道各自先过高架预滤波，再过低频 RLB 高通。
struct KWeightFilter {
    left: KWeightChannel,
    right: KWeightChannel,
}

impl KWeightFilter {
    fn new(sample_rate: f64) -> Option<Self> {
        Some(Self {
            left: KWeightChannel::new(sample_rate)?,
            right: KWeightChannel::new(sample_rate)?,
        })
    }

    fn process(&mut self, left: f64, right: f64) -> (f64, f64) {
        (self.left.process(left), self.right.process(right))
    }
}

/// 从当前解码位置读取最多 `max_secs` 秒，按 10ms 帧计算立体声 RMS、1–4 kHz 人声频段
/// RMS 与真实峰值。
fn decode_loudness_window(
    decoder: &mut AudioDecoder,
    max_secs: f64,
) -> Result<LoudnessWindow, String> {
    let sample_rate = decoder.sample_rate();
    if sample_rate == 0 {
        return Err("sample rate is zero".to_string());
    }
    let rate = sample_rate as f64;
    let hop_frames = ((rate / ENVELOPE_HZ).round() as usize).max(1);
    let max_frames = (rate * max_secs) as usize;
    let cap = (max_secs * ENVELOPE_HZ) as usize + 1;
    let mut hop_rms: Vec<f32> = Vec::with_capacity(cap);
    let mut hop_vocal_rms: Vec<f32> = Vec::with_capacity(cap);
    let mut hop_k_rms: Vec<f32> = Vec::with_capacity(cap);
    let mut hop_peaks: Vec<f32> = Vec::with_capacity(cap);
    let mut vocal_filter = VocalBandFilter::new(rate);
    let mut k_weight = KWeightFilter::new(rate);
    let mut sum_sq = 0.0f64;
    let mut vocal_sum_sq = 0.0f64;
    let mut k_sum_sq = 0.0f64;
    let mut hop_peak = 0.0f32;
    let mut count = 0usize;
    let mut total = 0usize;
    let mut trailing_empty_reads = 0usize;
    loop {
        let frames = match decoder.decode() {
            Ok(frames) => frames,
            Err(error) if crate::audio_decoder::is_end_of_stream_error(&error) => break,
            Err(error) => return Err(error.to_string()),
        };
        if frames.is_empty() {
            // 与包络解码一致：Vorbis/Ogg 首包可能为空，连续空块才视为流结束。
            trailing_empty_reads += 1;
            if trailing_empty_reads >= 8 {
                break;
            }
            continue;
        }
        trailing_empty_reads = 0;
        for frame in frames {
            if total >= max_frames {
                break;
            }
            let left = frame.left as f64;
            let right = frame.right as f64;
            if left.is_finite() {
                sum_sq += left * left;
            }
            if right.is_finite() {
                sum_sq += right * right;
            }
            let mono = if left.is_finite() && right.is_finite() {
                (left + right) * 0.5
            } else if left.is_finite() {
                left
            } else if right.is_finite() {
                right
            } else {
                0.0
            };
            if let Some(filter) = vocal_filter.as_mut() {
                let filtered = filter.process(mono);
                if filtered.is_finite() {
                    vocal_sum_sq += filtered * filtered;
                }
            }
            if let Some(filter) = k_weight.as_mut() {
                let left_sample = if left.is_finite() { left } else { 0.0 };
                let right_sample = if right.is_finite() { right } else { 0.0 };
                let (k_left, k_right) = filter.process(left_sample, right_sample);
                if k_left.is_finite() {
                    k_sum_sq += k_left * k_left;
                }
                if k_right.is_finite() {
                    k_sum_sq += k_right * k_right;
                }
            }
            let sample_peak = frame.left.abs().max(frame.right.abs());
            if sample_peak.is_finite() {
                hop_peak = hop_peak.max(sample_peak);
            }
            count += 1;
            total += 1;
            if count >= hop_frames {
                hop_rms.push((sum_sq / (2.0 * count as f64)).sqrt() as f32);
                hop_vocal_rms.push((vocal_sum_sq / count as f64).sqrt() as f32);
                hop_k_rms.push(if k_weight.is_some() {
                    (k_sum_sq / (2.0 * count as f64)).sqrt() as f32
                } else {
                    0.0
                });
                hop_peaks.push(hop_peak);
                sum_sq = 0.0;
                vocal_sum_sq = 0.0;
                k_sum_sq = 0.0;
                hop_peak = 0.0;
                count = 0;
            }
        }
        if total >= max_frames {
            break;
        }
    }
    if count > hop_frames / 2 {
        hop_rms.push((sum_sq / (2.0 * count as f64)).sqrt() as f32);
        hop_vocal_rms.push((vocal_sum_sq / count as f64).sqrt() as f32);
        hop_k_rms.push(if k_weight.is_some() {
            (k_sum_sq / (2.0 * count as f64)).sqrt() as f32
        } else {
            0.0
        });
        hop_peaks.push(hop_peak);
    }
    Ok(LoudnessWindow {
        hop_rms,
        hop_vocal_rms,
        hop_k_rms,
        hop_peaks,
        envelope_rate: rate / hop_frames as f64,
        hop_frames,
        decoded_frames: total as u64,
        sample_rate: rate,
    })
}

/// 汇总逐帧 RMS/人声频段 RMS/峰值：按峰值 5% 门限剔除静音与淡出尾音，返回有效帧
/// RMS、人声频段 RMS、窗口真实峰值与首个可听音频位置（按峰值 0.2% 静音门限、连续
/// 3 帧确认，只跳过真正的前导静音）。`hop_k_rms` 为可选的逐帧 K 加权 RMS，
/// 与有效帧门限同步累计为 `perceptual_rms`；缺失时该字段为 0 供调用方回退。
fn summarize_loudness_with_k(
    hop_rms: &[f32],
    hop_vocal_rms: &[f32],
    hop_k_rms: Option<&[f32]>,
    hop_peaks: &[f32],
    envelope_rate: f64,
) -> Option<LoudnessProfile> {
    if hop_rms.is_empty()
        || hop_rms.len() != hop_peaks.len()
        || hop_rms.len() != hop_vocal_rms.len()
    {
        return None;
    }
    if let Some(k) = hop_k_rms {
        if k.len() != hop_rms.len() {
            return None;
        }
    }
    let peak = hop_peaks
        .iter()
        .copied()
        .filter(|v| v.is_finite())
        .fold(0.0f32, f32::max);
    if !peak.is_finite() || peak < 1e-4 {
        return None;
    }
    let gate = (peak * LOUDNESS_GATE_RATIO).max(1e-4);
    let mut energy = 0.0f64;
    let mut vocal_energy = 0.0f64;
    let mut k_energy = 0.0f64;
    let mut active = 0usize;
    for (index, ((&frame_rms, &frame_vocal_rms), _)) in hop_rms
        .iter()
        .zip(hop_vocal_rms.iter())
        .zip(hop_peaks.iter())
        .enumerate()
    {
        if !frame_rms.is_finite() || frame_rms < gate {
            continue;
        }
        energy += (frame_rms as f64) * (frame_rms as f64);
        if frame_vocal_rms.is_finite() && frame_vocal_rms > 0.0 {
            vocal_energy += (frame_vocal_rms as f64) * (frame_vocal_rms as f64);
        }
        if let Some(k) = hop_k_rms.and_then(|values| values.get(index)) {
            if k.is_finite() && *k > 0.0 {
                k_energy += (*k as f64) * (*k as f64);
            }
        }
        active += 1;
    }
    if active == 0 {
        return None;
    }
    let rms = (energy / active as f64).sqrt() as f32;
    let vocal_rms = (vocal_energy / active as f64).sqrt() as f32;
    let perceptual_rms = (k_energy / active as f64).sqrt() as f32;
    let audible_threshold = (peak * LEADING_SILENCE_RATIO).max(1e-4);
    let is_audible = |v: f32| v.is_finite() && v >= audible_threshold;
    let first_idx = hop_rms
        .windows(3)
        .position(|window| window.iter().all(|&v| is_audible(v)))
        .or_else(|| hop_rms.iter().position(|&v| is_audible(v)))
        .unwrap_or(0);
    let first_audible = if envelope_rate.is_finite() && envelope_rate > 0.0 {
        first_idx as f64 / envelope_rate
    } else {
        0.0
    };
    let profile = LoudnessProfile {
        rms,
        vocal_rms,
        perceptual_rms: if k_energy > 0.0 { perceptual_rms } else { 0.0 },
        peak,
        first_audible,
        trailing_silence: 0.0,
    };
    profile.is_valid().then_some(profile)
}

#[cfg(test)]
fn summarize_loudness(
    hop_rms: &[f32],
    hop_vocal_rms: &[f32],
    hop_peaks: &[f32],
    envelope_rate: f64,
) -> Option<LoudnessProfile> {
    summarize_loudness_with_k(hop_rms, hop_vocal_rms, None, hop_peaks, envelope_rate)
}

/// 曲尾窗口汇总：按整段回看峰值定位最后一个连续可听点，截取它之前的 8 秒作为响度窗口，
/// 并把该点之后的时长记为 `trailing_silence`。
fn summarize_tail_loudness(window: &LoudnessWindow) -> Option<LoudnessProfile> {
    if window.hop_rms.is_empty() || window.hop_rms.len() != window.hop_peaks.len() {
        return None;
    }
    let peak = window
        .hop_peaks
        .iter()
        .copied()
        .filter(|v| v.is_finite())
        .fold(0.0f32, f32::max);
    if !peak.is_finite() || peak < 1e-4 {
        return None;
    }
    let audible_threshold = (peak * LEADING_SILENCE_RATIO).max(1e-4);
    let is_audible = |v: f32| v.is_finite() && v >= audible_threshold;
    let last_idx = window
        .hop_rms
        .windows(3)
        .rposition(|frames| frames.iter().all(|&v| is_audible(v)))
        .map(|start| start + 2)
        .or_else(|| window.hop_rms.iter().rposition(|&v| is_audible(v)))?;
    let window_end = last_idx + 1;
    let window_hops = ((window.envelope_rate * LOUDNESS_WINDOW_SECS).round() as usize).max(1);
    let window_start = window_end.saturating_sub(window_hops);
    let mut profile = summarize_loudness_with_k(
        &window.hop_rms[window_start..window_end],
        &window.hop_vocal_rms[window_start..window_end],
        Some(&window.hop_k_rms[window_start..window_end]),
        &window.hop_peaks[window_start..window_end],
        window.envelope_rate,
    )?;
    let audible_end_frames =
        ((window_end as u64).saturating_mul(window.hop_frames as u64)).min(window.decoded_frames);
    let trailing_frames = window.decoded_frames.saturating_sub(audible_end_frames);
    profile.trailing_silence = trailing_frames as f64 / window.sample_rate;
    profile.is_valid().then_some(profile)
}

/// 在一个响度窗口内按与曲首/曲尾相同的静音门限定位连续可听区间：
/// 返回 `(首个可听 hop, 最后一个可听 hop 的后一位)`；全静音或无效窗口返回 None。
fn audible_hop_bounds(hop_rms: &[f32], hop_peaks: &[f32]) -> Option<(usize, usize)> {
    if hop_rms.is_empty() || hop_rms.len() != hop_peaks.len() {
        return None;
    }
    let peak = hop_peaks
        .iter()
        .copied()
        .filter(|v| v.is_finite())
        .fold(0.0f32, f32::max);
    if !peak.is_finite() || peak < SILENCE_PEAK_FLOOR {
        return None;
    }
    let gate = (peak * LEADING_SILENCE_RATIO).max(SILENCE_PEAK_FLOOR);
    let is_audible = |v: f32| v.is_finite() && v >= gate;
    let first = hop_rms
        .windows(3)
        .position(|frames| frames.iter().all(|&v| is_audible(v)))
        .or_else(|| hop_rms.iter().position(|&v| is_audible(v)))?;
    let end = hop_rms
        .windows(3)
        .rposition(|frames| frames.iter().all(|&v| is_audible(v)))
        .map(|start| start + 3)
        .or_else(|| hop_rms.iter().rposition(|&v| is_audible(v)).map(|i| i + 1))?;
    (end > first).then_some((first, end))
}

/// 前 8 秒全静音时，从第 8 秒起按 20 秒分块向后搜索首个可听起点（最多 120 秒），
/// 返回从曲目起点算起的绝对帧位置。
fn locate_head_audible_start(
    decoder: &mut AudioDecoder,
    sample_rate: u32,
) -> Result<Option<usize>, String> {
    let rate = sample_rate as f64;
    let chunk_frames = ((rate * EDGE_SCAN_CHUNK_SECS).round() as usize).max(1);
    let max_scan_frames = ((rate * EDGE_SILENCE_SCAN_MAX_SECS).round() as usize).max(1);
    let first_window_frames = ((rate * LOUDNESS_WINDOW_SECS).round() as usize).max(1);
    let mut chunk_start = first_window_frames;
    while chunk_start < max_scan_frames {
        let want_frames = chunk_frames.min(max_scan_frames - chunk_start);
        decoder.seek(chunk_start).map_err(|e| e.to_string())?;
        let window = decode_loudness_window(decoder, want_frames as f64 / rate)?;
        if window.decoded_frames == 0 {
            return Ok(None);
        }
        if let Some((first_hop, _end)) = audible_hop_bounds(&window.hop_rms, &window.hop_peaks) {
            let rel_frames = (first_hop as u64)
                .saturating_mul(window.hop_frames as u64)
                .min(window.decoded_frames);
            return Ok(Some(chunk_start + rel_frames as usize));
        }
        if window.decoded_frames < want_frames as u64 {
            return Ok(None);
        }
        chunk_start += want_frames;
    }
    Ok(None)
}

/// 从曲尾向曲首按 20 秒分块搜索可听曲尾（最多 120 秒），返回最后一个连续可听帧之后的
/// 绝对帧位置；全静音或超过扫描上限时返回 None。
fn locate_tail_audible_end(
    decoder: &mut AudioDecoder,
    rate: f64,
    total_frames: usize,
) -> Result<Option<usize>, String> {
    let chunk_frames = ((rate * EDGE_SCAN_CHUNK_SECS).round() as usize).max(1);
    let scan_limit_frames = ((rate * EDGE_SILENCE_SCAN_MAX_SECS).round() as usize).max(1);
    let scan_start = total_frames.saturating_sub(scan_limit_frames);
    let mut chunk_end = total_frames;
    while chunk_end > scan_start {
        let chunk_start = chunk_end.saturating_sub(chunk_frames).max(scan_start);
        let want_frames = chunk_end - chunk_start;
        decoder.seek(chunk_start).map_err(|e| e.to_string())?;
        let window = decode_loudness_window(decoder, want_frames as f64 / rate)?;
        if let Some((_first, end_hop)) = audible_hop_bounds(&window.hop_rms, &window.hop_peaks) {
            let end_rel_frames = (end_hop as u64)
                .saturating_mul(window.hop_frames as u64)
                .min(window.decoded_frames)
                .min(want_frames as u64);
            if end_rel_frames > 0 {
                return Ok(Some(chunk_start + end_rel_frames as usize));
            }
        }
        if chunk_start == scan_start {
            break;
        }
        chunk_end = chunk_start;
    }
    Ok(None)
}

/// 在已定位的可听曲尾前截取末尾 8 秒有效音乐并汇总响度（尾静音由调用方按文件总帧数写入）。
fn decode_tail_loudness_window(
    decoder: &mut AudioDecoder,
    rate: f64,
    audible_end_frames: usize,
) -> Result<LoudnessProfile, String> {
    let window_frames = ((rate * LOUDNESS_WINDOW_SECS).round() as usize).max(1);
    let start_frames = audible_end_frames.saturating_sub(window_frames);
    let span_frames = audible_end_frames.saturating_sub(start_frames);
    if span_frames == 0 {
        return Err("音频窗口为静音或无法测量响度".to_string());
    }
    decoder.seek(start_frames).map_err(|e| e.to_string())?;
    let window = decode_loudness_window(decoder, span_frames as f64 / rate)?;
    summarize_loudness_with_k(
        &window.hop_rms,
        &window.hop_vocal_rms,
        Some(&window.hop_k_rms),
        &window.hop_peaks,
        window.envelope_rate,
    )
    .ok_or_else(|| "音频窗口为静音或无法测量响度".to_string())
}

/// 解码并分析单个音频文件。失败返回可读原因，由调用方回退。
pub fn analyze_file(path: &str) -> Result<TrackAnalysis, String> {
    let mut decoder = AudioDecoder::open(path).map_err(|e| e.to_string())?;
    let sample_rate = decoder.sample_rate();
    if sample_rate == 0 {
        return Err("sample rate is zero".to_string());
    }
    match analyze_decoder(&mut decoder) {
        Ok(analysis) => Ok(analysis),
        Err(first_error) => {
            // 曲首超过 45 秒分析窗口的长前导静音会导致整窗无足够音乐而失败：
            // 定位首个可听起点后从该处重新取分析窗，再把时间字段换算回曲目绝对时间。
            let rate = sample_rate as f64;
            let Some(audible_start_frames) = locate_head_audible_start(&mut decoder, sample_rate)?
            else {
                return Err(first_error);
            };
            let audible_start_secs = audible_start_frames as f64 / rate;
            if audible_start_secs < 1.0 {
                return Err(first_error);
            }
            let actual_frames = decoder
                .seek(audible_start_frames)
                .map_err(|e| e.to_string())?;
            let local = analyze_decoder(&mut decoder).map_err(|_| first_error)?;
            Ok(shift_track_analysis(local, actual_frames as f64 / rate))
        }
    }
}

fn shift_track_analysis(local: TrackAnalysis, segment_start_secs: f64) -> TrackAnalysis {
    if !segment_start_secs.is_finite() || segment_start_secs <= 0.0 || local.bpm <= 0.0 {
        return local;
    }
    let period = 60.0 / local.bpm;
    let absolute_first = segment_start_secs + local.beat_phase;
    let beat_phase = absolute_first.rem_euclid(period);
    let q = (absolute_first / period).floor() as i64;
    let bar_beats = local.bar_beats();
    let q_mod = q.rem_euclid(bar_beats as i64) as usize;
    let downbeat_index = ((local.downbeat_index as usize + q_mod) % bar_beats) as u8;
    TrackAnalysis {
        bpm: local.bpm,
        beat_phase,
        confidence: local.confidence,
        first_audible: segment_start_secs + local.first_audible,
        strong_entry: segment_start_secs + local.strong_entry,
        beats_per_bar: bar_beats as u8,
        downbeat_index,
        downbeat_confidence: local.downbeat_confidence,
        phrase_bars: local.phrase_bars() as u8,
        key: local.key,
        structure: local
            .structure
            .map(|structure| structure.shifted(segment_start_secs)),
    }
}

fn tail_grid_from_local(local: &TrackAnalysis, segment_start_secs: f64) -> Option<BeatGrid> {
    if !local.is_reliable() || !segment_start_secs.is_finite() || segment_start_secs < 0.0 {
        return None;
    }
    let period = 60.0 / local.bpm;
    let absolute_first = segment_start_secs + local.beat_phase;
    let beat_phase = absolute_first.rem_euclid(period);
    // local 的第 k 拍对应全局拍序号 q + k；local 强拍在 k % bar_beats == local.downbeat_index，
    // 换算到以绝对相位 beat_phase 为第 0 拍的网格上，强拍序号为 (q + downbeat_index) mod bar_beats。
    let q = (absolute_first / period).floor() as i64;
    let bar_beats = local.bar_beats();
    let q_mod = q.rem_euclid(bar_beats as i64) as usize;
    let downbeat_index = ((local.downbeat_index as usize + q_mod) % bar_beats) as u8;
    Some(BeatGrid {
        bpm: local.bpm,
        beat_phase,
        confidence: local.confidence,
        beats_per_bar: bar_beats as u8,
        downbeat_index,
        downbeat_confidence: local.downbeat_confidence,
        phrase_bars: local.phrase_bars() as u8,
    })
}

/// 分析当前曲目尾段约 16 秒的局部节拍网格（绝对拍点相位）。
/// 仅节拍融合档位对当前曲调用，用于修正长曲目后段轻微速度漂移造成的拍点偏移；
/// 解码失败或置信度不足返回 `Ok(None)`，调用方回退到曲首分析网格。
pub fn analyze_tail_beat(path: &str) -> Result<Option<BeatGrid>, String> {
    let mut decoder = AudioDecoder::open(path).map_err(|e| e.to_string())?;
    let sample_rate = decoder.sample_rate();
    if sample_rate == 0 {
        return Err("sample rate is zero".to_string());
    }
    let rate = sample_rate as f64;
    let total_frames = decoder.num_frames();
    let target_window = (rate * TAIL_ANALYSIS_SECS) as usize;
    let target = total_frames.saturating_sub(target_window);
    let actual_frames = if target > 0 {
        decoder.seek(target).map_err(|e| e.to_string())?
    } else {
        0
    };
    let segment_start_secs = actual_frames as f64 / rate;
    let bands = decode_envelope_bands(&mut decoder, TAIL_ANALYSIS_SECS, false)?;
    if let Some(local) =
        analyze_multiband_envelope(&bands.full, &bands.low, &bands.high, bands.rate)
    {
        if let Some(grid) = tail_grid_from_local(&local, segment_start_secs) {
            return Ok(Some(grid));
        }
    }
    if total_frames == 0 {
        return Ok(None);
    }
    // 曲尾 16 秒窗口落在长尾静音里（或只剩很少音乐导致置信度不足）时，
    // 定位真正的可听曲尾后再重试一次；正常曲目低置信度不重复解码。
    let Some(audible_end_frames) = locate_tail_audible_end(&mut decoder, rate, total_frames)?
    else {
        return Ok(None);
    };
    let trailing_gap_frames = total_frames.saturating_sub(audible_end_frames);
    let retry_min_gap_frames = ((rate * 0.25).round() as usize).max(1);
    if trailing_gap_frames < retry_min_gap_frames {
        return Ok(None);
    }
    let retry_target = audible_end_frames.saturating_sub(target_window);
    let retry_actual = if retry_target > 0 {
        decoder.seek(retry_target).map_err(|e| e.to_string())?
    } else {
        0
    };
    let span_frames = audible_end_frames.saturating_sub(retry_actual);
    if span_frames == 0 {
        return Ok(None);
    }
    let span_secs = (span_frames as f64 / rate).min(TAIL_ANALYSIS_SECS);
    let bands = decode_envelope_bands(&mut decoder, span_secs, false)?;
    let Some(local) = analyze_multiband_envelope(&bands.full, &bands.low, &bands.high, bands.rate)
    else {
        return Ok(None);
    };
    Ok(tail_grid_from_local(&local, retry_actual as f64 / rate))
}

fn analyze_decoder(decoder: &mut AudioDecoder) -> Result<TrackAnalysis, String> {
    let bands = decode_envelope_bands(decoder, ANALYSIS_MAX_SECS, true)?;
    let mut analysis = analyze_multiband_envelope(&bands.full, &bands.low, &bands.high, bands.rate)
        .ok_or_else(|| "音频分析置信度不足".to_string())?;
    analysis.key = estimate_key_from_mono(&bands.pitch_samples, bands.pitch_rate);
    analysis.structure = analyze_track_structure(&bands.full, &bands.vocal, bands.rate, &analysis);
    Ok(analysis)
}

/// 解码得到的分频段 RMS 包络；`analyze_decoder` 额外捕获降采样单声道给调性分析，
/// 以及 1–4 kHz 人声频段包络给结构/人声活动度分析。
pub(crate) struct DecodedEnvelopeBands {
    pub full: Vec<f32>,
    pub low: Vec<f32>,
    pub high: Vec<f32>,
    pub vocal: Vec<f32>,
    pub rate: f64,
    pub pitch_samples: Vec<f32>,
    pub pitch_rate: f64,
}

/// 降采样单声道目标采样率：调性分析看 65–1000Hz 基频与泛音，约 11–12 kHz 已足够且省内存。
const PITCH_SAMPLE_RATE_TARGET: f64 = 11_025.0;

/// 低频段截止频率：突出底鼓/贝斯起音，避免持续旋律把节拍能量淹没。
const LOW_BAND_CUTOFF_HZ: f64 = 180.0;
/// 多频段融合权重：全频段为主，低频与中高频补充起音细节。
const FULL_BAND_WEIGHT: f64 = 0.40;
const LOW_BAND_WEIGHT: f64 = 0.35;
const HIGH_BAND_WEIGHT: f64 = 0.25;

/// 从当前解码位置读取最多 `max_secs` 秒，输出全频、低频（一阶低通）与中高频包络。
fn decode_envelope_bands(
    decoder: &mut AudioDecoder,
    max_secs: f64,
    capture_pitch: bool,
) -> Result<DecodedEnvelopeBands, String> {
    let sample_rate = decoder.sample_rate();
    if sample_rate == 0 {
        return Err("sample rate is zero".to_string());
    }
    let rate = sample_rate as f64;
    let hop_frames = ((rate / ENVELOPE_HZ).round() as usize).max(1);
    let max_frames = (rate * max_secs) as usize;
    let cap = (max_secs * ENVELOPE_HZ) as usize + 1;
    let mut full: Vec<f32> = Vec::with_capacity(cap);
    let mut low: Vec<f32> = Vec::with_capacity(cap);
    let mut high: Vec<f32> = Vec::with_capacity(cap);
    let mut vocal: Vec<f32> = Vec::with_capacity(if capture_pitch { cap } else { 0 });
    let mut vocal_filter = if capture_pitch {
        VocalBandFilter::new(rate)
    } else {
        None
    };
    let mut vocal_acc = 0.0f64;
    let pitch_decimation = ((rate / PITCH_SAMPLE_RATE_TARGET).round() as usize).max(1);
    let pitch_capacity = if capture_pitch {
        ((max_secs * rate / pitch_decimation as f64) as usize).saturating_add(1)
    } else {
        0
    };
    let mut pitch_samples: Vec<f32> = Vec::with_capacity(pitch_capacity);
    let mut pitch_acc = 0.0f64;
    let mut pitch_count = 0usize;
    let alpha = 1.0 - (-2.0 * std::f64::consts::PI * LOW_BAND_CUTOFF_HZ / rate).exp();
    let mut low_state = 0.0f64;
    let mut full_acc = 0.0f64;
    let mut low_acc = 0.0f64;
    let mut high_acc = 0.0f64;
    let mut count = 0usize;
    let mut total = 0usize;
    let mut trailing_empty_reads = 0usize;
    loop {
        let frames = match decoder.decode() {
            Ok(frames) => frames,
            Err(error) if crate::audio_decoder::is_end_of_stream_error(&error) => break,
            Err(error) => return Err(error.to_string()),
        };
        if frames.is_empty() {
            // 部分 Vorbis/Ogg 文件首包解码为空块、下一包才出音频；不能把单个空块当 EOF。
            // 连续多个空块（Opus/FFmpeg 末尾可能持续返回空）才视为流结束。
            trailing_empty_reads += 1;
            if trailing_empty_reads >= 8 {
                break;
            }
            continue;
        }
        trailing_empty_reads = 0;
        for frame in frames {
            if total >= max_frames {
                break;
            }
            let mono = ((frame.left + frame.right) * 0.5) as f64;
            low_state += alpha * (mono - low_state);
            let high_sample = mono - low_state;
            full_acc += mono * mono;
            low_acc += low_state * low_state;
            high_acc += high_sample * high_sample;
            if let Some(filter) = vocal_filter.as_mut() {
                let filtered = filter.process(mono);
                vocal_acc += filtered * filtered;
            }
            if capture_pitch {
                pitch_acc += mono;
                pitch_count += 1;
                if pitch_count >= pitch_decimation {
                    pitch_samples.push((pitch_acc / pitch_count as f64) as f32);
                    pitch_acc = 0.0;
                    pitch_count = 0;
                }
            }
            count += 1;
            total += 1;
            if count >= hop_frames {
                full.push((full_acc / count as f64).sqrt() as f32);
                low.push((low_acc / count as f64).sqrt() as f32);
                high.push((high_acc / count as f64).sqrt() as f32);
                if capture_pitch {
                    vocal.push(if vocal_filter.is_some() {
                        (vocal_acc / count as f64).sqrt() as f32
                    } else {
                        0.0
                    });
                    vocal_acc = 0.0;
                }
                full_acc = 0.0;
                low_acc = 0.0;
                high_acc = 0.0;
                count = 0;
            }
        }
        if total >= max_frames {
            break;
        }
    }
    if count > hop_frames / 2 {
        full.push((full_acc / count as f64).sqrt() as f32);
        low.push((low_acc / count as f64).sqrt() as f32);
        high.push((high_acc / count as f64).sqrt() as f32);
        if capture_pitch {
            vocal.push(if vocal_filter.is_some() {
                (vocal_acc / count as f64).sqrt() as f32
            } else {
                0.0
            });
        }
    }
    if capture_pitch && pitch_count > pitch_decimation / 2 {
        pitch_samples.push((pitch_acc / pitch_count as f64) as f32);
    }
    // 解码时按整数 hop_frames 采样，实际包络帧率是 采样率 / hop_frames。
    let envelope_rate = rate / hop_frames as f64;
    let pitch_rate = if capture_pitch {
        rate / pitch_decimation as f64
    } else {
        0.0
    };
    Ok(DecodedEnvelopeBands {
        full,
        low,
        high,
        vocal,
        rate: envelope_rate,
        pitch_samples,
        pitch_rate,
    })
}

/// 对单频段 RMS 包络做 BPM / 拍点相位分析（仅测试与单频段回归使用）。
#[cfg(test)]
pub fn analyze_envelope(envelope: &[f32], rate: f64) -> Option<TrackAnalysis> {
    analyze_bands(envelope, None, None, rate)
}

/// 合并全频、低频与中高频起音强度后分析 BPM / 拍点；各频段分别做对数起音与
/// 标准化，避免某一频段音量过大主导节拍判断。纯函数，便于单测。
pub fn analyze_multiband_envelope(
    full: &[f32],
    low: &[f32],
    high: &[f32],
    rate: f64,
) -> Option<TrackAnalysis> {
    analyze_bands(full, Some(low), Some(high), rate)
}

fn smooth_envelope(envelope: &[f32]) -> Vec<f64> {
    let n = envelope.len();
    let mut smoothed = vec![0.0f64; n];
    for i in 0..n {
        let prev = if i > 0 {
            envelope[i - 1] as f64
        } else {
            envelope[i] as f64
        };
        let next = if i + 1 < n {
            envelope[i + 1] as f64
        } else {
            envelope[i] as f64
        };
        smoothed[i] = (prev + 2.0 * envelope[i] as f64 + next) / 4.0;
    }
    smoothed
}

/// 单个频段的对数起音强度，返回标准化后的曲线；静音或无明显起音时返回 None。
fn normalized_onset_flux(envelope: &[f32]) -> Option<Vec<f64>> {
    let n = envelope.len();
    if n < 3 {
        return None;
    }
    let peak = envelope.iter().cloned().fold(0.0f32, f32::max);
    if !peak.is_finite() || peak < 1e-4 {
        return None;
    }
    let smoothed = smooth_envelope(envelope);
    let mut flux = vec![0.0f64; n];
    let mut prev_log = (1.0 + 50.0 * smoothed[0]).ln();
    for i in 1..n {
        let cur_log = (1.0 + 50.0 * smoothed[i]).ln();
        flux[i] = (cur_log - prev_log).max(0.0);
        prev_log = cur_log;
    }
    let flux_mean = flux.iter().sum::<f64>() / n as f64;
    let centered: Vec<f64> = flux.iter().map(|v| v - flux_mean).collect();
    let variance: f64 = centered.iter().map(|v| v * v).sum::<f64>() / n as f64;
    if variance <= 1e-12 {
        return None;
    }
    let std = variance.sqrt();
    Some(centered.into_iter().map(|v| v / std).collect())
}

/// 拍点同步特征：低频重音、全频能量、高频能量与起音强度，用于拍号/乐句自相似估计。
#[derive(Debug, Clone, Copy, Default)]
struct BeatFeatures {
    low: f64,
    full: f64,
    high: f64,
    onset: f64,
}

#[derive(Debug, Clone, Copy)]
struct MeterEstimate {
    beats_per_bar: u8,
    downbeat_index: u8,
    downbeat_confidence: f32,
}

impl Default for MeterEstimate {
    fn default() -> Self {
        Self {
            beats_per_bar: DEFAULT_BEATS_PER_BAR,
            downbeat_index: 0,
            downbeat_confidence: 0.0,
        }
    }
}

/// 按拍点相位对齐采样各频带在拍点附近 ±1 帧的峰值与起音强度。
fn collect_beat_features(
    full: &[f32],
    low_band: Option<&[f32]>,
    high_band: Option<&[f32]>,
    flux: &[f64],
    period_frames: f64,
    beat_phase_frames: f64,
    first_idx: usize,
) -> (usize, Vec<BeatFeatures>) {
    let n = full.len();
    if n < 4 || period_frames <= 1.0 || flux.len() != n {
        return (0, Vec::new());
    }
    let smoothed_full = smooth_envelope(full);
    let smoothed_low = low_band.filter(|band| band.len() == n).and_then(|band| {
        let peak = band.iter().cloned().fold(0.0f32, f32::max);
        (peak.is_finite() && peak >= 1e-4).then(|| smooth_envelope(band))
    });
    let smoothed_high = high_band.filter(|band| band.len() == n).and_then(|band| {
        let peak = band.iter().cloned().fold(0.0f32, f32::max);
        (peak.is_finite() && peak >= 1e-4).then(|| smooth_envelope(band))
    });
    let first_beat_steps = ((first_idx as f64 - beat_phase_frames) / period_frames - 1e-9).ceil();
    if !first_beat_steps.is_finite() {
        return (0, Vec::new());
    }
    let k_start = first_beat_steps.max(0.0) as usize;
    let mut features = Vec::new();
    let mut k = k_start;
    loop {
        let idx_f = beat_phase_frames + k as f64 * period_frames;
        if idx_f >= n as f64 - 1.0 {
            break;
        }
        let center = idx_f.round() as isize;
        let peak = |series: &[f64]| -> f64 {
            let mut value = 0.0f64;
            for offset in -1isize..=1 {
                let idx = (center + offset).clamp(0, n as isize - 1) as usize;
                value = value.max(series[idx]);
            }
            value
        };
        let low = smoothed_low
            .as_deref()
            .map(&peak)
            .unwrap_or_else(|| peak(&smoothed_full));
        let high = smoothed_high
            .as_deref()
            .map(&peak)
            .unwrap_or_else(|| peak(&smoothed_full));
        let mut onset = f64::MIN;
        for offset in -1isize..=1 {
            let idx = (center + offset).clamp(0, n as isize - 1) as usize;
            onset = onset.max(flux[idx]);
        }
        features.push(BeatFeatures {
            low,
            full: peak(&smoothed_full),
            high,
            onset,
        });
        k += 1;
    }
    (k_start, features)
}

/// 轻量拍号/强拍估计：对 4/4、3/4、6/8（2 个附点四分拍或 6 个八分脉冲）候选拍位
/// 计算低频重音模板得分，保留可靠性门限；样本不足或重音不清晰时回退默认 4/4 且强拍不可靠。
fn estimate_meter_and_downbeat(features: &[BeatFeatures], k_start: usize) -> MeterEstimate {
    if features.len() < 12 {
        return MeterEstimate::default();
    }
    let mut best: Option<(f64, MeterEstimate)> = None;
    let mut four_four: Option<MeterEstimate> = None;
    let mut candidates: Vec<(u8, f64, f32)> = Vec::new();
    // 先评估默认 4/4，得分接近时保持一致行为；6/8 额外要求中拍（第 4 拍）有次级重音证据。
    for (meter, prior) in [(4u8, 1.0f64), (3, 0.96), (2, 0.75), (6, 0.95)] {
        let m = meter as usize;
        let mut sums = vec![0.0f64; m];
        let mut counts = vec![0usize; m];
        for (i, feature) in features.iter().enumerate() {
            let slot = (k_start + i) % m;
            sums[slot] += feature.low;
            counts[slot] += 1;
        }
        if counts.contains(&0) {
            continue;
        }
        let means: Vec<f64> = sums
            .iter()
            .zip(counts.iter())
            .map(|(&sum, &count)| sum / count as f64)
            .collect();
        let mut best_slot = 0usize;
        let mut best_mean = f64::MIN;
        for (slot, &mean) in means.iter().enumerate() {
            if mean > best_mean {
                best_mean = mean;
                best_slot = slot;
            }
        }
        let second_mean = means
            .iter()
            .enumerate()
            .filter(|&(slot, _)| slot != best_slot)
            .map(|(_, &mean)| mean)
            .fold(f64::MIN, f64::max);
        if !best_mean.is_finite()
            || best_mean <= 1e-9
            || !second_mean.is_finite()
            || second_mean < 0.0
        {
            continue;
        }
        let other_mean = (means.iter().sum::<f64>() - best_mean) / (m.saturating_sub(1)) as f64;
        let contrast = ((best_mean - other_mean) / best_mean).clamp(0.0, 1.0);
        let mut score = contrast * prior;
        if meter == 6 {
            let secondary_slot = (best_slot + 3) % 6;
            let weak_mean = means
                .iter()
                .enumerate()
                .filter(|&(slot, _)| slot != best_slot && slot != secondary_slot)
                .map(|(_, &mean)| mean)
                .sum::<f64>()
                / 4.0;
            let secondary_ratio = means[secondary_slot] / best_mean;
            // 6/8 的中拍（第 4 拍）应明显弱于第一强拍但强于弱拍；若两个拍位一样强，
            // 更可能是 3/4 拍跨两小节对齐，不给予 6 拍复拍子加分。
            if secondary_ratio <= 0.75 && means[secondary_slot] > weak_mean * 1.1 {
                let secondary = ((means[secondary_slot] - weak_mean) / best_mean).clamp(0.0, 1.0);
                score += 0.25 * secondary;
            }
        }
        let confidence = ((best_mean - second_mean) / best_mean).clamp(0.0, 1.0) as f32;
        let estimate = MeterEstimate {
            beats_per_bar: meter,
            downbeat_index: best_slot as u8,
            downbeat_confidence: confidence,
        };
        candidates.push((meter, contrast, confidence));
        if meter == DEFAULT_BEATS_PER_BAR {
            four_four = Some(estimate);
        }
        if best
            .as_ref()
            .is_none_or(|(best_score, _)| score > *best_score + 1e-9)
        {
            best = Some((score, estimate));
        }
    }
    let mut chosen = best.map(|(_, estimate)| estimate).unwrap_or_default();
    if chosen.beats_per_bar != DEFAULT_BEATS_PER_BAR {
        let contrast_of = |meter: u8| {
            candidates
                .iter()
                .find(|(candidate, _, _)| *candidate == meter)
                .map(|(_, contrast, _)| *contrast)
                .unwrap_or(0.0)
        };
        let non_default_margin = if matches!(chosen.beats_per_bar, 3 | 6) {
            0.10
        } else {
            0.08
        };
        // 4/4 流行/电子曲目容易因低频重音或相位抖动被 6 拍模板偶然拟合得略好；
        // 非 4/4 拍号必须有足够强的单拍对比、可靠强拍差和相对 4/4 的明显优势才采用，
        // 否则回退到 4/4 候选本身（保留其强拍相位，弱则交给 has_reliable_downbeat 拒绝）。
        let non_default_contrast = contrast_of(chosen.beats_per_bar);
        let default_contrast = contrast_of(DEFAULT_BEATS_PER_BAR);
        if chosen.downbeat_confidence < NON_DEFAULT_METER_MIN_DOWNBEAT_CONFIDENCE
            || non_default_contrast < default_contrast + non_default_margin
        {
            chosen = four_four.unwrap_or_default();
        }
    }
    chosen
}

fn normalized_feature_series(values: &[f64]) -> Vec<f64> {
    let n = values.len();
    if n == 0 {
        return Vec::new();
    }
    let mean = values.iter().sum::<f64>() / n as f64;
    let variance = values
        .iter()
        .map(|v| {
            let d = v - mean;
            d * d
        })
        .sum::<f64>()
        / n as f64;
    let std = variance.sqrt();
    // 小节特征几乎不变时不要用微小数值漂移放大成伪新颖度（否则会把稳定循环误判成 8 小节）。
    let floor = mean.abs() * 0.05 + 1e-9;
    if !std.is_finite() || std <= floor {
        return vec![0.0; n];
    }
    values.iter().map(|v| (v - mean) / std).collect()
}

/// 估计 2/4/8 小节乐句：按强拍对齐聚合每小节的多频带拍点特征，计算相邻小节的新颖度，
/// 从 8 小节向下逐级检查二分周期是否显著（8→4、4→2、2→1 小节），避免短周期重复被误判成
/// 更长乐句；证据不足时回退默认 4 小节。
fn estimate_phrase_bars(
    features: &[BeatFeatures],
    k_start: usize,
    beats_per_bar: u8,
    downbeat_index: u8,
) -> u8 {
    if features.len() < 12 || !SUPPORTED_BEATS_PER_BAR.contains(&beats_per_bar) {
        return DEFAULT_PHRASE_BARS;
    }
    let bar_len = beats_per_bar as usize;
    let Some(start) =
        (0..features.len()).find(|&i| (k_start + i) % bar_len == downbeat_index as usize)
    else {
        return DEFAULT_PHRASE_BARS;
    };
    let bar_count = (features.len() - start) / bar_len;
    if bar_count < 5 {
        return DEFAULT_PHRASE_BARS;
    }
    let mut dims = vec![vec![0.0f64; bar_count]; 4];
    for (bar_idx, bar_start) in (start..features.len()).step_by(bar_len).enumerate() {
        if bar_idx >= bar_count {
            break;
        }
        let mut sums = [0.0f64; 4];
        for feature in &features[bar_start..bar_start + bar_len] {
            sums[0] += feature.low;
            sums[1] += feature.full;
            sums[2] += feature.high;
            sums[3] += feature.onset;
        }
        for (dim, sum) in sums.iter().enumerate() {
            dims[dim][bar_idx] = *sum / bar_len as f64;
        }
    }
    for series in &mut dims {
        *series = normalized_feature_series(series);
    }
    let mut novelty = vec![0.0f64; bar_count];
    for bar_idx in 1..bar_count {
        let mut sum_sq = 0.0f64;
        for series in &dims {
            let diff = series[bar_idx] - series[bar_idx - 1];
            sum_sq += diff * diff;
        }
        novelty[bar_idx] = (sum_sq / dims.len() as f64).sqrt();
    }
    let mean = |values: &[f64]| -> f64 { values.iter().sum::<f64>() / values.len() as f64 };
    for period in [8usize, 4, 2] {
        let half = period / 2;
        let high: Vec<f64> = (period..bar_count)
            .step_by(period)
            .map(|idx| novelty[idx])
            .collect();
        let low: Vec<f64> = (half..bar_count)
            .step_by(period)
            .map(|idx| novelty[idx])
            .collect();
        if high.len() < 2 || low.len() < 2 {
            continue;
        }
        let high_mean = mean(&high);
        let low_mean = mean(&low);
        if high_mean >= 0.12 && high_mean >= low_mean * 1.35 + 0.04 {
            return period as u8;
        }
    }
    DEFAULT_PHRASE_BARS
}

fn analyze_bands(
    full: &[f32],
    low_band: Option<&[f32]>,
    high_band: Option<&[f32]>,
    rate: f64,
) -> Option<TrackAnalysis> {
    if !rate.is_finite() || rate <= 0.0 {
        return None;
    }
    let n = full.len();
    if (n as f64) < MIN_ANALYSIS_SECS * rate {
        return None;
    }
    let peak = full.iter().cloned().fold(0.0f32, f32::max);
    if !peak.is_finite() || peak < 1e-4 {
        return None;
    }

    // 强起音判定仍用峰值 2%（约 -34 dB）门限；首可听点则用更保守的 0.2% 静音门限，
    // 只跳过真正的前导静音，不把弱起/慢渐入的安静前奏当成静音跳过。
    let amp_threshold = (peak * 0.02).max(1e-4);
    let audible_threshold = (peak * LEADING_SILENCE_RATIO).max(1e-4);
    let first_idx = full
        .windows(3)
        .position(|w| w.iter().all(|&v| v >= audible_threshold))
        .or_else(|| full.iter().position(|&v| v >= audible_threshold))
        .unwrap_or(0);
    let first_audible = first_idx as f64 / rate;

    // 各频段独立做对数起音与标准化后加权融合；辅助频段静音或不足时自动跳过。
    let full_flux = normalized_onset_flux(full)?;
    let mut flux = vec![0.0f64; n];
    let mut total_weight = FULL_BAND_WEIGHT;
    for (i, v) in full_flux.iter().enumerate() {
        flux[i] += FULL_BAND_WEIGHT * v;
    }
    for (band, weight) in [(low_band, LOW_BAND_WEIGHT), (high_band, HIGH_BAND_WEIGHT)] {
        let Some(band) = band.filter(|band| band.len() == n) else {
            continue;
        };
        if let Some(band_flux) = normalized_onset_flux(band) {
            total_weight += weight;
            for (i, v) in band_flux.iter().enumerate() {
                flux[i] += weight * v;
            }
        }
    }
    if total_weight <= 0.0 {
        return None;
    }
    for value in &mut flux {
        *value /= total_weight;
    }

    let flux_mean = flux.iter().sum::<f64>() / n as f64;
    let centered: Vec<f64> = flux.iter().map(|v| v - flux_mean).collect();
    let total_energy: f64 = centered.iter().map(|v| v * v).sum();
    if total_energy <= 1e-12 {
        return None;
    }
    let smoothed_full = smooth_envelope(full);

    let corr_at = |lag_secs: f64| -> f64 {
        let lag = lag_secs * rate;
        if lag < 1.0 {
            return 0.0;
        }
        let max_i = (n as f64 - lag).floor();
        if max_i < rate * 1.5 {
            return 0.0;
        }
        let max_i = max_i as usize;
        let mut xy = 0.0f64;
        let mut xx = 0.0f64;
        let mut yy = 0.0f64;
        for i in 0..max_i {
            let jf = i as f64 + lag;
            let j = (jf.floor() as usize).min(n - 1);
            let frac = (jf - j as f64).clamp(0.0, 1.0);
            let y = centered[j] * (1.0 - frac) + centered[(j + 1).min(n - 1)] * frac;
            let x = centered[i];
            xy += x * y;
            xx += x * x;
            yy += y * y;
        }
        if xx <= 1e-12 || yy <= 1e-12 {
            0.0
        } else {
            xy / (xx.sqrt() * yy.sqrt())
        }
    };

    // 搜索 BPM，按周期、2 倍周期、3 倍周期加权，再叠加 120 BPM 对数正态先验。
    let raw_score_bpm = |bpm: f64| -> f64 {
        let period = 60.0 / bpm;
        let c1 = corr_at(period);
        let c2 = corr_at(period * 2.0);
        let c3 = corr_at(period * 3.0);
        0.65 * c1 + 0.25 * c2 + 0.10 * c3
    };
    let tempo_prior = |bpm: f64| -> f64 {
        let octaves = (bpm / TEMPO_PRIOR_CENTER_BPM).log2();
        (-0.5 * (octaves / TEMPO_PRIOR_STD_OCTAVES).powi(2)).exp()
    };
    let score_bpm = |bpm: f64| -> f64 { raw_score_bpm(bpm) * tempo_prior(bpm) };
    let steps = ((SEARCH_MAX_BPM - SEARCH_MIN_BPM) / BPM_COARSE_STEP).round() as usize;
    let mut best_bpm = SEARCH_MIN_BPM;
    let mut best_score = f64::MIN;
    for step in 0..=steps {
        let bpm = SEARCH_MIN_BPM + step as f64 * BPM_COARSE_STEP;
        let score = score_bpm(bpm);
        if score > best_score {
            best_score = score;
            best_bpm = bpm;
        }
    }
    if !best_score.is_finite() || best_score <= 0.0 {
        return None;
    }
    // 在粗搜最优值附近做 0.05 BPM 细搜，避免 0.5 BPM 档位把两首歌的拍点缓慢拉开。
    let fine_start = (best_bpm - BPM_COARSE_STEP).max(SEARCH_MIN_BPM);
    let fine_end = (best_bpm + BPM_COARSE_STEP).min(SEARCH_MAX_BPM);
    let fine_steps = ((fine_end - fine_start) / BPM_FINE_STEP).round() as usize;
    let coarse_bpm = best_bpm;
    let coarse_score = best_score;
    for step in 0..=fine_steps {
        let bpm = (fine_start + step as f64 * BPM_FINE_STEP).min(fine_end);
        let score = score_bpm(bpm);
        if score > best_score {
            best_score = score;
            best_bpm = bpm;
        }
    }
    // 细搜没有超过粗搜峰值时保留粗搜结果（边界候选），否则采用细化结果。
    if best_score <= coarse_score {
        best_bpm = coarse_bpm;
    }
    // 置信度保留先验之前的周期相关强度，避免先验收窄后把可靠曲目误压到阈值以下。
    let best_confidence = raw_score_bpm(best_bpm);

    // 折叠到规范区间 [80, 160)。
    let bpm = canonicalize_bpm(best_bpm);
    let period_frames = rate * 60.0 / bpm;
    if period_frames <= 1.0 {
        return None;
    }

    // 梳状搜索拍点相位：以 0.25 帧为步长，取拍点处起音强度平均最高的相位。
    let grid_value = |idx_f: f64| -> f64 {
        let i = (idx_f.floor() as usize).min(n - 1);
        let frac = (idx_f - i as f64).clamp(0.0, 1.0);
        let center = flux[i] * (1.0 - frac) + flux[(i + 1).min(n - 1)] * frac;
        let prev = if i > 0 { flux[i - 1] } else { 0.0 };
        let next = if i + 1 < n { flux[i + 1] } else { 0.0 };
        center + 0.35 * (prev + next)
    };
    let phase_step = 0.25f64;
    let phase_count = (period_frames / phase_step).ceil() as usize;
    let best_phase_in = |frame_limit: usize| -> (f64, f64) {
        let limit = frame_limit.max(1);
        let end_f = (limit - 1) as f64;
        let mut best_phi = 0.0;
        let mut best_avg = f64::MIN;
        for s in 0..phase_count {
            let phi = s as f64 * phase_step;
            let mut sum = 0.0;
            let mut count = 0usize;
            let mut k = 0usize;
            loop {
                let idx_f = phi + k as f64 * period_frames;
                if idx_f >= end_f {
                    break;
                }
                sum += grid_value(idx_f);
                count += 1;
                k += 1;
            }
            if count == 0 {
                continue;
            }
            let avg = sum / count as f64;
            if avg > best_avg {
                best_avg = avg;
                best_phi = phi;
            }
        }
        (best_phi, best_avg)
    };
    let (full_phi, full_avg) = best_phase_in(n - 1);
    let prefix_frames = ((rate * PHASE_FIT_SECS).round() as usize).clamp(1, n - 1);
    let (mut best_phase_frames, best_grid) = if prefix_frames < n - 1 {
        let (prefix_phi, prefix_avg) = best_phase_in(prefix_frames);
        if prefix_avg >= full_avg * 0.7 {
            (prefix_phi, prefix_avg)
        } else {
            (full_phi, full_avg)
        }
    } else {
        (full_phi, full_avg)
    };
    if best_grid == f64::MIN {
        best_phase_frames = 0.0;
    }
    let mut beat_phase = best_phase_frames / rate;
    if beat_phase >= 60.0 / bpm {
        beat_phase = 0.0;
    }

    let variance: f64 = centered.iter().map(|v| v * v).sum::<f64>() / n as f64;
    let flux_std = variance.sqrt();
    let strong_threshold = flux_mean + 0.6 * flux_std;
    let strong_idx = (first_idx..n)
        .find(|&i| flux[i] >= strong_threshold && smoothed_full[i] >= amp_threshold as f64 * 1.5)
        .unwrap_or(first_idx);
    let strong_entry = (strong_idx as f64 / rate).max(first_audible);

    let (k_start, beat_features) = collect_beat_features(
        full,
        low_band,
        high_band,
        &flux,
        period_frames,
        beat_phase * rate,
        first_idx,
    );
    let meter = estimate_meter_and_downbeat(&beat_features, k_start);
    let phrase_bars = estimate_phrase_bars(
        &beat_features,
        k_start,
        meter.beats_per_bar,
        meter.downbeat_index,
    );
    Some(TrackAnalysis {
        bpm,
        confidence: best_confidence.clamp(0.0, 1.0) as f32,
        beat_phase,
        first_audible,
        strong_entry,
        beats_per_bar: meter.beats_per_bar,
        downbeat_index: meter.downbeat_index,
        downbeat_confidence: meter.downbeat_confidence,
        phrase_bars,
        key: None,
        structure: None,
    })
}

/// 规范区间边界容差（BPM）：估计值在 80/160 边界 ±0.25 BPM 内统一落到 80.0。
/// 160 BPM 附近的曲目因 0.05 BPM 细搜误差可能在 159.9 与 160.0 之间摆动；
/// 若不做边界收口，同一速度族会在曲首/曲尾网格间被误判成 2:1 节拍别名，
/// 导致 `select_wait_grid` 放弃局部曲尾网格，影响律动漂移修正与日志可读性。
const CANONICAL_BOUNDARY_SNAP_BPM: f64 = 0.25;

/// 把估计 BPM 折叠到 `[80, 160)` 规范区间，并在边界 ±0.25 BPM 内统一吸附到 80.0。
fn canonicalize_bpm(mut bpm: f64) -> f64 {
    if !bpm.is_finite() || bpm <= 0.0 {
        return bpm;
    }
    while bpm < CANONICAL_MIN_BPM {
        bpm *= 2.0;
    }
    while bpm >= CANONICAL_MAX_BPM {
        bpm *= 0.5;
    }
    if (bpm - CANONICAL_MIN_BPM).abs() <= CANONICAL_BOUNDARY_SNAP_BPM
        || (bpm - CANONICAL_MAX_BPM).abs() <= CANONICAL_BOUNDARY_SNAP_BPM
    {
        return CANONICAL_MIN_BPM;
    }
    bpm
}

/// 连续拍点叠合期间允许的最大相位漂移（拍）：从对齐入场开始，到过渡结束时两轨拍点
/// 仍应保持在对齐拍附近；超过约四分之一拍后听感会从“合拍”变成“打架”。
pub const MAX_BEAT_PHASE_DRIFT_BEATS: f64 = 0.25;

/// 两首曲目在当前播放速度（不变速）下的最小相对速度差，已做 2× / 0.5× 八度等价归一化。
/// 例如 80 与 160 BPM 视为同一拍速；128 与 125 BPM 的相对差约 2.4%。
pub fn tempo_relative_mismatch(a_bpm: f64, b_bpm: f64) -> Option<f64> {
    if !a_bpm.is_finite() || !b_bpm.is_finite() || a_bpm <= 0.0 || b_bpm <= 0.0 {
        return None;
    }
    [1.0, 2.0, 0.5]
        .into_iter()
        .map(|multiple| ((b_bpm * multiple) / a_bpm - 1.0).abs())
        .min_by(|x, y| x.total_cmp(y))
}

/// 连续拍点叠合允许的最大重叠时长（秒）：在 `target_secs` 与 `min_secs` 之间，
/// 按两首曲目拍速差造成的相位漂移上限反推可用重叠；若连最短重叠都无法保持对齐，
/// 返回 None，由调用方回退到不会长时间拍点打架的连续兜底路径。
pub fn tempo_compatible_overlap_secs(
    a_bpm: f64,
    b_bpm: f64,
    target_secs: f64,
    min_secs: f64,
) -> Option<f64> {
    if !target_secs.is_finite() || !min_secs.is_finite() || target_secs <= 0.0 {
        return None;
    }
    let mismatch = tempo_relative_mismatch(a_bpm, b_bpm)?;
    let max_overlap = if mismatch <= 1e-9 {
        target_secs
    } else {
        let beat_period = 60.0 / a_bpm;
        MAX_BEAT_PHASE_DRIFT_BEATS * beat_period / mismatch
    };
    let overlap = target_secs.min(max_overlap);
    (overlap + 1e-6 >= min_secs).then_some(overlap)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 构造三频带合成律动：每拍在 low/high 上放脉冲（下一帧 0.35 衰减），
    /// `bar_levels` 按小节循环缩放整拍振幅，用于制造 2/4/8 小节的新颖度边界。
    fn synthetic_groove(
        bpm: f64,
        phase: f64,
        secs: f64,
        low_slots: &[f64],
        high_slots: &[f64],
        bar_levels: &[f64],
    ) -> (Vec<f32>, Vec<f32>, Vec<f32>) {
        assert_eq!(low_slots.len(), high_slots.len());
        let rate = ENVELOPE_HZ;
        let n = (secs * rate) as usize;
        let mut low = vec![0.02f32; n];
        let mut high = vec![0.02f32; n];
        let period = 60.0 / bpm;
        let mut t = phase;
        let mut beat = 0usize;
        while t < secs {
            let idx = (t * rate).round() as usize;
            if idx < n {
                let slot = beat % low_slots.len();
                let bar = beat / low_slots.len();
                let level = bar_levels[bar % bar_levels.len()];
                let low_impulse = (low_slots[slot] * level).max(0.02);
                let high_impulse = (high_slots[slot] * level).max(0.02);
                low[idx] = low_impulse as f32;
                high[idx] = high_impulse as f32;
                if idx + 1 < n {
                    low[idx + 1] = (low_impulse * 0.35).max(0.02) as f32;
                    high[idx + 1] = (high_impulse * 0.35).max(0.02) as f32;
                }
            }
            beat += 1;
            t += period;
        }
        let full: Vec<f32> = low
            .iter()
            .zip(high.iter())
            .map(|(l, h)| ((l * l + h * h) as f64).sqrt() as f32)
            .collect();
        (full, low, high)
    }

    fn analyze_groove(
        bpm: f64,
        low_slots: &[f64],
        high_slots: &[f64],
        bar_levels: &[f64],
    ) -> TrackAnalysis {
        let (full, low, high) =
            synthetic_groove(bpm, 0.25, 30.0, low_slots, high_slots, bar_levels);
        analyze_multiband_envelope(&full, &low, &high, ENVELOPE_HZ).expect("groove analyzable")
    }

    fn biquad_magnitude_at(filter: &Biquad, sample_rate: f64, freq: f64) -> f64 {
        let w = 2.0 * std::f64::consts::PI * freq / sample_rate;
        let (cos_w, sin_w) = (w.cos(), w.sin());
        let (cos_2w, sin_2w) = ((2.0 * w).cos(), (2.0 * w).sin());
        let num_re = filter.b0 + filter.b1 * cos_w + filter.b2 * cos_2w;
        let num_im = -filter.b1 * sin_w - filter.b2 * sin_2w;
        let den_re = 1.0 + filter.a1 * cos_w + filter.a2 * cos_2w;
        let den_im = -filter.a1 * sin_w - filter.a2 * sin_2w;
        ((num_re * num_re + num_im * num_im) / (den_re * den_re + den_im * den_im)).sqrt()
    }

    #[test]
    fn k_weighting_matches_bs1770_coefficients_and_shapes_spectrum() {
        let shelf = k_weight_shelf(48_000.0).expect("shelf");
        assert!((shelf.b0 - 1.53512485958697).abs() < 1e-6, "{shelf:?}");
        assert!((shelf.b1 + 2.69169618940638).abs() < 1e-6, "{shelf:?}");
        assert!((shelf.b2 - 1.19839281085285).abs() < 1e-6, "{shelf:?}");
        assert!((shelf.a1 + 1.69065929318241).abs() < 1e-6, "{shelf:?}");
        assert!((shelf.a2 - 0.73248077421585).abs() < 1e-6, "{shelf:?}");
        let high_pass = k_weight_highpass(48_000.0).expect("highpass");
        assert_eq!(high_pass.b0, 1.0);
        assert_eq!(high_pass.b1, -2.0);
        assert_eq!(high_pass.b2, 1.0);
        assert!(
            (high_pass.a1 + 1.99004745483398).abs() < 1e-5,
            "{high_pass:?}"
        );
        assert!(
            (high_pass.a2 - 0.99007225036621).abs() < 1e-5,
            "{high_pass:?}"
        );

        let filter = KWeightFilter::new(48_000.0).expect("k filter");
        let mag_at = |freq: f64| {
            biquad_magnitude_at(&filter.left.shelf, 48_000.0, freq)
                * biquad_magnitude_at(&filter.left.high_pass, 48_000.0, freq)
        };
        let low = mag_at(40.0);
        let mid = mag_at(1_000.0);
        let high = mag_at(10_000.0);
        assert!(low < mid * 0.5, "40Hz {low} should be below 1kHz {mid}");
        assert!(high > mid * 1.2, "10kHz {high} should be above 1kHz {mid}");
        assert!(KWeightFilter::new(0.0).is_none());
    }

    #[test]
    fn perceptual_loudness_uses_active_frames_and_falls_back_when_missing() {
        let rms = [0.2f32, 0.0001, 0.4, 0.4];
        let vocal = [0.1f32; 4];
        let peaks = [0.8f32; 4];
        let k = [0.1f32, 9.0, 0.5, 0.5];
        let profile =
            summarize_loudness_with_k(&rms, &vocal, Some(&k), &peaks, 100.0).expect("有效响度");
        let expected = ((0.01 + 0.25 + 0.25) / 3.0f64).sqrt() as f32;
        assert!(
            (profile.perceptual_rms - expected).abs() < 1e-6,
            "{profile:?}"
        );
        assert!(profile.rms > 0.2, "{profile:?}");
        let fallback = summarize_loudness(&rms, &vocal, &peaks, 100.0).expect("回退响度");
        assert_eq!(fallback.perceptual_rms, 0.0);
        assert!(summarize_loudness_with_k(&rms, &vocal, Some(&k[..2]), &peaks, 100.0).is_none());
    }

    #[test]
    fn loudness_fixture_reports_perceptual_rms() {
        let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let fixture = manifest_dir.join("tests/fixtures/audio/pcm.aiff");
        let path = fixture.to_string_lossy().to_string();
        let head = analyze_head_loudness(&path).expect("head loudness");
        assert!(head.is_valid(), "{head:?}");
        assert!(head.perceptual_rms > 0.0, "{head:?}");
        let tail = analyze_tail_loudness(&path).expect("tail loudness");
        assert!(tail.perceptual_rms > 0.0, "{tail:?}");
    }

    #[test]
    fn loudness_summary_gates_silence_keeps_peak_and_finds_first_audible() {
        // 前 4 帧静音（0.001），后三帧 -6 dB（0.5/0.5/0.4）有效音频，窗口峰值为 0.9。
        let rms = [0.001f32, 0.001, 0.001, 0.001, 0.5, 0.5, 0.4];
        let vocal = [0.0005f32, 0.0005, 0.0005, 0.0005, 0.3, 0.3, 0.2];
        let peaks = [0.002f32, 0.002, 0.002, 0.002, 0.7, 0.7, 0.9];
        let profile = summarize_loudness(&rms, &vocal, &peaks, 100.0).expect("有效响度");
        // 0.001 低于 5% 峰值门限 0.045 被剔除，0.4/0.5/0.5 参与平均。
        let expected = (((0.25 + 0.25 + 0.16) / 3.0f64).sqrt()) as f32;
        assert!((profile.rms - expected).abs() < 1e-5, "{profile:?}");
        let expected_vocal = (((0.09 + 0.09 + 0.04) / 3.0f64).sqrt()) as f32;
        assert!(
            (profile.vocal_rms - expected_vocal).abs() < 1e-5,
            "{profile:?}"
        );
        assert!((profile.peak - 0.9).abs() < 1e-6, "{profile:?}");
        // 首个可听点按峰值 0.2% 静音门限（0.0018）取连续 3 帧起点：索引 4 → 0.04s。
        assert!((profile.first_audible - 0.04).abs() < 1e-6, "{profile:?}");

        // 单帧突然越过静音门限不算持续可听；后面连续 3 帧才确认。
        let single = [0.00001f32, 0.00001, 0.07, 0.07, 0.07, 0.00001];
        let single_vocal = [0.00001f32, 0.00001, 0.04, 0.04, 0.04, 0.00001];
        let single_peaks = [0.001f32, 0.001, 0.009, 0.009, 0.009, 0.001];
        let sparse =
            summarize_loudness(&single, &single_vocal, &single_peaks, 100.0).expect("仍有有效帧");
        assert!((sparse.first_audible - 0.02).abs() < 1e-6, "{sparse:?}");

        // 安静但仍有编曲内容的弱起前奏（约 -40 dB 相对峰值）不应被当成静音跳过。
        let quiet_intro = [0.01f32, 0.01, 0.01, 0.01, 0.5, 0.5];
        let quiet_vocal = [0.004f32, 0.004, 0.004, 0.004, 0.3, 0.3];
        let quiet_peaks = [0.9f32, 0.9, 0.9, 0.9, 0.9, 0.9];
        let weak =
            summarize_loudness(&quiet_intro, &quiet_vocal, &quiet_peaks, 100.0).expect("有效响度");
        assert_eq!(weak.first_audible, 0.0, "{weak:?}");
    }

    #[test]
    fn loudness_summary_rejects_silence_or_mismatched_inputs() {
        assert!(summarize_loudness(&[], &[], &[], 100.0).is_none());
        assert!(summarize_loudness(&[0.5, 0.5], &[0.5, 0.5], &[0.7], 100.0).is_none());
        assert!(summarize_loudness(&[0.5, 0.5], &[0.5], &[0.7, 0.7], 100.0).is_none());
        assert!(summarize_loudness(
            &[0.00001, 0.00001],
            &[0.00001, 0.00001],
            &[0.00001, 0.00001],
            100.0
        )
        .is_none());
        assert!(summarize_loudness(&[f32::NAN], &[0.0], &[f32::NAN], 100.0).is_none());
    }

    fn loudness_window(rms: Vec<f32>, peaks: Vec<f32>) -> LoudnessWindow {
        let hops = rms.len() as u64;
        let vocal = rms.iter().map(|v| v * 0.5).collect();
        let k_weighted = vec![0.0; rms.len()];
        LoudnessWindow {
            hop_rms: rms,
            hop_vocal_rms: vocal,
            hop_k_rms: k_weighted,
            hop_peaks: peaks,
            envelope_rate: 100.0,
            hop_frames: 480,
            decoded_frames: hops * 480,
            sample_rate: 48_000.0,
        }
    }

    #[test]
    fn tail_summary_skips_trailing_silence_and_uses_audible_end() {
        // 20s 回看窗口：前 17s 音乐（RMS 0.5 / 峰值 0.8），后 3s 尾静音。
        let mut rms = vec![0.5f32; 1700];
        rms.extend(std::iter::repeat_n(0.0002f32, 300));
        let mut peaks = vec![0.8f32; 1700];
        peaks.extend(std::iter::repeat_n(0.0004f32, 300));
        let profile = summarize_tail_loudness(&loudness_window(rms, peaks)).expect("尾响度");
        assert!((profile.trailing_silence - 3.0).abs() < 1e-6, "{profile:?}");
        assert!((profile.rms - 0.5).abs() < 1e-6, "{profile:?}");
        assert!((profile.peak - 0.8).abs() < 1e-6, "{profile:?}");

        // 安静但高于静音门限的尾奏（约 -38 dB 相对峰值）不能被当成静音裁掉。
        let mut rms = vec![0.5f32; 1400];
        rms.extend(std::iter::repeat_n(0.01f32, 400));
        rms.extend(std::iter::repeat_n(0.0001f32, 200));
        let mut peaks = vec![0.8f32; 1400];
        peaks.extend(std::iter::repeat_n(0.02f32, 400));
        peaks.extend(std::iter::repeat_n(0.0002f32, 200));
        let profile = summarize_tail_loudness(&loudness_window(rms, peaks)).expect("尾响度");
        assert!((profile.trailing_silence - 2.0).abs() < 1e-6, "{profile:?}");
        assert!(profile.rms > 0.1, "尾响度窗口应覆盖完整可听段：{profile:?}");
    }

    #[test]
    fn tail_summary_rejects_all_silent_window() {
        let rms = vec![0.00001f32; 200];
        let peaks = vec![0.00001f32; 200];
        assert!(summarize_tail_loudness(&loudness_window(rms, peaks)).is_none());
    }

    #[test]
    fn loudness_profile_reads_short_audio_fixtures() {
        let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let fixture = manifest_dir.join("tests/fixtures/audio/pcm.aiff");
        let path = fixture.to_string_lossy().to_string();
        let profile = analyze_head_loudness(&path).expect("短音频也应可测量");
        assert!(profile.is_valid(), "{profile:?}");
        assert!(profile.peak >= profile.rms, "{profile:?}");
        let tail = analyze_tail_loudness(&path).expect("短音频曲尾也应可测量");
        assert!(tail.is_valid(), "{tail:?}");
    }

    #[test]
    fn vocal_band_filter_passes_vocal_band_and_attenuates_outside() {
        fn filtered_rms(freq_hz: f64) -> f64 {
            let mut filter = VocalBandFilter::new(48_000.0).expect("filter");
            let n = 48_000usize;
            let mut sum_sq = 0.0f64;
            let mut counted = 0usize;
            for i in 0..n {
                let x = (2.0 * std::f64::consts::PI * freq_hz * i as f64 / 48_000.0).sin();
                let y = filter.process(x);
                if i >= 2_400 {
                    sum_sq += y * y;
                    counted += 1;
                }
            }
            (sum_sq / counted as f64).sqrt()
        }
        let in_band = filtered_rms(2_000.0);
        let low = filtered_rms(150.0);
        let high = filtered_rms(10_000.0);
        // 1 kHz–4 kHz 通带保留大部分能量，带外明显衰减。
        assert!(in_band > 0.45, "in_band {in_band}");
        assert!(low < in_band * 0.25, "low {low} vs {in_band}");
        assert!(high < in_band * 0.25, "high {high} vs {in_band}");
        assert!(VocalBandFilter::new(16_000.0).is_some());
        // 采样率过低时 4 kHz 低通已超出可用带宽，视为不可分析而不是 panic。
        assert!(VocalBandFilter::new(8_000.0).is_none());
        assert!(VocalBandFilter::new(0.0).is_none());
    }

    fn click_track(bpm: f64, phase_secs: f64, secs: f64, rate: f64) -> Vec<f32> {
        let n = (secs * rate) as usize;
        let period = 60.0 / bpm;
        let mut env = vec![0.02f32; n];
        let mut t = phase_secs;
        while t < secs {
            let idx = (t * rate).round() as usize;
            if idx < n {
                env[idx] = 1.0;
                if idx + 1 < n {
                    env[idx + 1] = 0.4;
                }
            }
            t += period;
        }
        env
    }

    fn click_pcm(bpm: f64, phase_secs: f64, secs: f64, rate: u32) -> Vec<f32> {
        let rate_f = rate as f64;
        let n = (secs * rate_f) as usize;
        let mut samples = vec![0.0f32; n];
        for (i, sample) in samples.iter_mut().enumerate() {
            let t = i as f64 / rate_f;
            *sample = (0.02 * (2.0 * std::f64::consts::PI * 220.0 * t).sin()) as f32;
        }
        let period = 60.0 / bpm;
        let click_len = (0.025 * rate_f) as usize;
        let mut t = phase_secs;
        while t < secs {
            let start = (t * rate_f).round() as usize;
            for offset in 0..click_len {
                let idx = start + offset;
                if idx >= n {
                    break;
                }
                let elapsed = offset as f64 / rate_f;
                let decay = (-elapsed * 50.0).exp();
                let burst = 0.85 * decay * (2.0 * std::f64::consts::PI * 120.0 * elapsed).sin();
                samples[idx] = (samples[idx] as f64 + burst) as f32;
            }
            t += period;
        }
        samples
    }

    fn write_stereo_wav(path: &std::path::Path, sample_rate: u32, mono: &[f32]) {
        let mut data = Vec::with_capacity(mono.len() * 4);
        for &sample in mono {
            let value = (sample.clamp(-1.0, 1.0) * 32767.0).round() as i16;
            data.extend_from_slice(&value.to_le_bytes());
            data.extend_from_slice(&value.to_le_bytes());
        }
        let data_len = data.len() as u32;
        let mut bytes = Vec::with_capacity(44 + data.len());
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
        bytes.extend_from_slice(b"WAVE");
        bytes.extend_from_slice(b"fmt ");
        bytes.extend_from_slice(&16u32.to_le_bytes());
        bytes.extend_from_slice(&1u16.to_le_bytes());
        bytes.extend_from_slice(&2u16.to_le_bytes());
        bytes.extend_from_slice(&sample_rate.to_le_bytes());
        bytes.extend_from_slice(&(sample_rate * 4).to_le_bytes());
        bytes.extend_from_slice(&4u16.to_le_bytes());
        bytes.extend_from_slice(&16u16.to_le_bytes());
        bytes.extend_from_slice(b"data");
        bytes.extend_from_slice(&data_len.to_le_bytes());
        bytes.extend_from_slice(&data);
        std::fs::write(path, bytes).expect("write wav fixture");
    }

    #[test]
    fn tail_loudness_and_tail_beat_scan_long_trailing_silence() {
        const RATE: u32 = 12_000;
        const MUSIC_SECS: f64 = 16.0;
        let tmp = tempfile::tempdir().expect("tempdir");
        for silence_secs in [0u32, 5, 15, 30, 60] {
            let mut samples = click_pcm(120.0, 0.1, MUSIC_SECS, RATE);
            samples.resize(samples.len() + silence_secs as usize * RATE as usize, 0.0);
            let path_buf = tmp.path().join(format!("tail-silence-{silence_secs}.wav"));
            write_stereo_wav(&path_buf, RATE, &samples);
            let path = path_buf.to_string_lossy().to_string();

            let tail = analyze_tail_loudness(&path)
                .unwrap_or_else(|err| panic!("{silence_secs}s 尾静音应可测量：{err}"));
            assert!(
                (tail.trailing_silence - silence_secs as f64).abs() < 0.15,
                "{silence_secs}s 尾静音识别偏差：{tail:?}"
            );
            assert!(tail.is_valid(), "{silence_secs}s profile invalid: {tail:?}");

            let grid = analyze_tail_beat(&path)
                .unwrap_or_else(|err| panic!("{silence_secs}s 尾静音 tail beat 失败：{err}"))
                .unwrap_or_else(|| panic!("{silence_secs}s 尾静音应定位到可听曲尾拍点"));
            assert!(
                (grid.bpm - 120.0).abs() < 2.0,
                "{silence_secs}s expected ~120 BPM, got {grid:?}"
            );
        }
    }

    #[test]
    fn head_loudness_scans_long_leading_silence() {
        const RATE: u32 = 12_000;
        let tmp = tempfile::tempdir().expect("tempdir");
        let mut samples = vec![0.0f32; 30 * RATE as usize];
        samples.extend(click_pcm(120.0, 0.1, 16.0, RATE));
        let path_buf = tmp.path().join("head-silence-30.wav");
        write_stereo_wav(&path_buf, RATE, &samples);
        let path = path_buf.to_string_lossy().to_string();

        let head = analyze_head_loudness(&path).expect("30s 前导静音后应能测量曲首响度");
        assert!(head.is_valid(), "{head:?}");
        assert!(
            (head.first_audible - 30.0).abs() < 0.15,
            "first_audible {} vs 30s: {head:?}",
            head.first_audible
        );
        assert!(head.rms > 0.005, "{head:?}");
    }

    #[test]
    fn beat_analysis_scans_long_leading_silence() {
        const RATE: u32 = 12_000;
        let tmp = tempfile::tempdir().expect("tempdir");
        let mut samples = vec![0.0f32; 60 * RATE as usize];
        samples.extend(click_pcm(120.0, 0.1, 20.0, RATE));
        let path_buf = tmp.path().join("beat-head-silence-60.wav");
        write_stereo_wav(&path_buf, RATE, &samples);
        let path = path_buf.to_string_lossy().to_string();

        let analysis = analyze_file(&path).expect("60s 前导静音后应能分析节拍");
        assert!(
            (analysis.bpm - 120.0).abs() < 2.0,
            "expected ~120 BPM, got {analysis:?}"
        );
        assert!(
            (analysis.first_audible - 60.0).abs() < 0.2,
            "first_audible {} vs 60s: {analysis:?}",
            analysis.first_audible
        );
        let phase_delta = (analysis.beat_phase - 0.1).abs();
        assert!(
            phase_delta < 0.08,
            "beat_phase {} vs 0.1: {analysis:?}",
            analysis.beat_phase
        );
    }

    #[test]
    fn detects_bpm_and_phase_of_click_track() {
        let env = click_track(120.0, 0.25, 20.0, ENVELOPE_HZ);
        let result = analyze_envelope(&env, ENVELOPE_HZ).expect("click track analyzable");
        assert!(
            (result.bpm - 120.0).abs() < 1.0,
            "bpm {} conf {}",
            result.bpm,
            result.confidence
        );
        assert!(
            result.confidence >= MIN_BEAT_CONFIDENCE,
            "{}",
            result.confidence
        );
        let phase = result.beat_grid().phase_at(0.25);
        assert!(
            phase < 0.08 || phase > result.beat_period() - 0.08,
            "phase {phase}"
        );
    }

    #[test]
    fn detects_slow_and_fast_tempos() {
        for bpm in [84.0, 87.3, 100.0, 128.0, 143.7, 150.0] {
            let env = click_track(bpm, 0.1, 30.0, ENVELOPE_HZ);
            let result = analyze_envelope(&env, ENVELOPE_HZ).expect("analyzed");
            assert!(
                (result.bpm - bpm).abs() < 0.4,
                "expected {bpm}, got {} conf {}",
                result.bpm,
                result.confidence
            );
        }
    }

    #[test]
    fn canonical_bpm_snaps_both_sides_of_octave_boundaries() {
        // 160 BPM 附近因 0.05 BPM 细搜误差可能落在 159.9~160.2 或 80.0~80.2；
        // 统一吸附到 80.0，保证同一速度族不会在曲首/曲尾网格间被误判为 2:1 别名。
        let approx = |actual: f64, expected: f64| (actual - expected).abs() < 1e-9;
        for bpm in [159.75, 159.9, 159.95, 160.0, 160.1, 160.2] {
            assert!(
                approx(canonicalize_bpm(bpm), 80.0),
                "upper boundary {bpm} -> {}",
                canonicalize_bpm(bpm)
            );
        }
        assert!(approx(canonicalize_bpm(80.2), 80.0), "lower boundary");
        assert!(
            approx(canonicalize_bpm(79.9), 80.0),
            "folded lower boundary"
        );
        // 远离边界的值保持原有速度族与精度。
        assert!(approx(canonicalize_bpm(168.0), 84.0), "168 folds to 84");
        assert!(approx(canonicalize_bpm(174.0), 87.0), "174 folds to 87");
        assert!(approx(canonicalize_bpm(128.05), 128.05), "interior");
        assert!(approx(canonicalize_bpm(159.5), 159.5), "far from boundary");
        assert_eq!(canonicalize_bpm(0.0), 0.0);
        assert!(canonicalize_bpm(f64::NAN).is_nan());
    }

    #[test]
    fn fast_tempos_fold_into_canonical_range_without_losing_beat() {
        // 160/168/174/180 BPM（快步舞曲、DnB 等）按倍速折叠到 80/84/87/90；
        // 折叠后仍保持可靠拍点置信度与相位，供制作人模式/相位漂移门控比较。
        for (source_bpm, expected) in [(160.0, 80.0), (168.0, 84.0), (174.0, 87.0), (180.0, 90.0)] {
            let env = click_track(source_bpm, 0.1, 30.0, ENVELOPE_HZ);
            let result = analyze_envelope(&env, ENVELOPE_HZ).expect("analyzed");
            let octave_equivalent = (result.bpm - expected).abs() < 0.6;
            assert!(
                octave_equivalent,
                "source {source_bpm}, expected canonical {expected}, got {} conf {}",
                result.bpm, result.confidence
            );
            assert!(
                result.is_reliable(),
                "source {source_bpm}: conf {}",
                result.confidence
            );
        }
    }

    #[test]
    fn drifting_tempo_is_tracked_by_head_window_and_local_tail_window() {
        // 45 秒内从 116 线性漂到 124 BPM（约 +6.9%）：整段分析应落在平均速度附近，
        // 曲尾 16 秒局部窗口应独立贴近尾段速度，证明局部拍点网格能跟随速度漂移。
        let rate = ENVELOPE_HZ;
        let secs = 45.0;
        let n = (secs * rate) as usize;
        let mut env = vec![0.02f32; n];
        let mut t = 0.15;
        while t < secs {
            let bpm = 116.0 + 8.0 * (t / secs);
            let idx = (t * rate).round() as usize;
            if idx < n {
                env[idx] = 1.0;
                if idx + 1 < n {
                    env[idx + 1] = 0.4;
                }
            }
            t += 60.0 / bpm;
        }
        let head = analyze_envelope(&env, rate).expect("head analyzable");
        assert!(
            (head.bpm - 120.0).abs() < 1.6,
            "head bpm {} (conf {})",
            head.bpm,
            head.confidence
        );
        let tail_start = (secs * rate) as usize - (TAIL_ANALYSIS_SECS * rate) as usize;
        let tail = analyze_envelope(&env[tail_start..], rate).expect("tail analyzable");
        assert!(
            (tail.bpm - 122.6).abs() < 1.2,
            "local tail bpm {} (conf {})",
            tail.bpm,
            tail.confidence
        );
        assert!(
            (tail.bpm - head.bpm).abs() > 1.0,
            "tail grid should differ from whole-window average: head {} tail {}",
            head.bpm,
            tail.bpm
        );
    }

    #[test]
    fn broadband_noise_envelope_is_not_reliable_beat() {
        // 确定性伪随机噪声包络（模拟无稳定鼓点的段落）：允许返回候选，但不得达到可靠拍点门限。
        let mut state = 0x9e37_79b9_7f4a_7c15u64;
        let mut env = Vec::with_capacity(3000);
        for _ in 0..3000 {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
            let unit = ((state >> 33) as f32) / ((1u64 << 31) as f32);
            env.push(0.02 + 0.7 * unit * unit);
        }
        if let Some(result) = analyze_envelope(&env, ENVELOPE_HZ) {
            assert!(
                !result.is_reliable(),
                "noise must not be reliable: bpm {} conf {}",
                result.bpm,
                result.confidence
            );
        }
        // 持续无起音的长音/氛围铺底没有周期自相关，直接拒绝。
        assert!(analyze_envelope(&vec![0.4f32; 3000], ENVELOPE_HZ).is_none());
    }

    #[test]
    fn skips_leading_silence_for_audible_and_beat_entry() {
        let mut env = vec![0.0f32; 200];
        env.extend(click_track(120.0, 0.5, 12.0, ENVELOPE_HZ));
        let result = analyze_envelope(&env, ENVELOPE_HZ).expect("analyzed");
        assert!(
            (result.first_audible - 2.0).abs() < 0.1,
            "first {}",
            result.first_audible
        );
        let entry = result.beat_entry_offset();
        assert!(entry >= result.first_audible - 1e-6, "entry {entry}");
        assert!((entry - result.first_audible) <= result.beat_period() + 1e-6);
    }

    #[test]
    fn quiet_intro_is_not_skipped_by_beat_entry() {
        // 0.5s 纯静音后接 0.5s 弱起前奏（约为峰值 1.25%），再接正常鼓点；
        // 0.2% 静音门限下首可听点应为 0.5s，而不是等 2% 门限到鼓点才生效。
        let mut env = vec![0.0f32; 50];
        env.extend(vec![0.01f32; 50]);
        env.extend(click_track(120.0, 0.8, 12.0, ENVELOPE_HZ));
        let result = analyze_envelope(&env, ENVELOPE_HZ).expect("analyzed");
        assert!(
            (result.first_audible - 0.5).abs() < 0.06,
            "first {}",
            result.first_audible
        );
        let entry = result.beat_entry_offset();
        assert!(entry >= 0.5 - 1e-6 && entry <= 0.5 + result.beat_period() + 1e-6);
    }

    #[test]
    fn tempo_compatibility_caps_overlap_by_phase_drift() {
        // 同速：完整保留目标时长。
        assert_eq!(
            tempo_compatible_overlap_secs(128.0, 128.0, 8.0, 4.0),
            Some(8.0)
        );
        // 128 vs 125（约 2.4%）：8 秒目标按 1/4 拍漂移上限收紧，但仍高于 4 秒下限。
        let capped = tempo_compatible_overlap_secs(128.0, 125.0, 8.0, 4.0).expect("compatible");
        assert!(capped > 4.0 && capped < 8.0, "capped {capped}");
        // 128 vs 120（约 6.7%）：8 秒和 3 秒叠合都会超拍点漂移上限，应回退连续兜底。
        assert_eq!(tempo_compatible_overlap_secs(128.0, 120.0, 8.0, 4.0), None);
        assert_eq!(tempo_compatible_overlap_secs(128.0, 120.0, 3.0, 2.0), None);
        // 八度等价速度按同一拍速处理，不做半速/双倍速。
        assert_eq!(
            tempo_compatible_overlap_secs(80.0, 160.0, 12.0, 4.0),
            Some(12.0)
        );
        assert!(tempo_relative_mismatch(80.2, 159.9).is_some_and(|v| v < 0.01));
        assert!(tempo_compatible_overlap_secs(80.0, 100.0, 8.0, 4.0).is_none());
    }

    #[test]
    fn multiband_onset_prioritizes_clear_low_band_beat() {
        let n = (30.0 * ENVELOPE_HZ) as usize;
        let mut low = vec![0.02f32; n];
        let mut high = vec![0.02f32; n];
        for (band, bpm, amp) in [(&mut low, 120.0, 0.9f32), (&mut high, 90.0, 0.45f32)] {
            let mut t = 0.15;
            let period = 60.0 / bpm;
            while t < 30.0 {
                let idx = (t * ENVELOPE_HZ).round() as usize;
                if idx < n {
                    band[idx] = amp;
                }
                t += period;
            }
        }
        let full: Vec<f32> = low
            .iter()
            .zip(high.iter())
            .map(|(l, h)| (l * l + h * h).sqrt())
            .collect();
        let result = analyze_multiband_envelope(&full, &low, &high, ENVELOPE_HZ)
            .expect("multiband analyzable");
        assert!(
            (result.bpm - 120.0).abs() < 0.6,
            "expected 120 BPM, got {} conf {}",
            result.bpm,
            result.confidence
        );
        assert!(result.confidence >= MIN_BEAT_CONFIDENCE);
    }

    #[test]
    fn silent_or_short_envelope_is_rejected() {
        assert!(analyze_envelope(&vec![0.0; 2000], ENVELOPE_HZ).is_none());
        assert!(
            analyze_envelope(&click_track(120.0, 0.0, 2.0, ENVELOPE_HZ), ENVELOPE_HZ).is_none()
        );
    }

    #[test]
    fn detects_downbeat_and_phrase_boundaries_from_accented_first_beat() {
        let bpm = 120.0;
        let rate = ENVELOPE_HZ;
        let secs = 30.0;
        let n = (secs * rate) as usize;
        let period = 60.0 / bpm;
        let mut env = vec![0.02f32; n];
        let mut t = 0.25;
        let mut beat = 0usize;
        while t < secs {
            let idx = (t * rate).round() as usize;
            if idx < n {
                let accent = if beat.is_multiple_of(4) { 1.0 } else { 0.35 };
                env[idx] = accent;
                if idx + 1 < n {
                    env[idx + 1] = accent * 0.4;
                }
            }
            beat += 1;
            t += period;
        }
        let result = analyze_envelope(&env, rate).expect("accented track analyzable");
        assert!(result.is_reliable(), "conf {}", result.confidence);
        assert!(
            result.downbeat_confidence >= MIN_DOWNBEAT_CONFIDENCE,
            "downbeat conf {} index {}",
            result.downbeat_confidence,
            result.downbeat_index
        );
        let grid = result.beat_grid();
        let downbeat = grid.downbeat_at_or_after(0.0).expect("downbeat");
        let period4 = period * 4.0;
        let delta = (downbeat - 0.25).rem_euclid(period4);
        assert!(
            delta < 0.08 || delta > period4 - 0.08,
            "downbeat {downbeat} not on 0.25 + 4-beat grid"
        );
        let next = grid.downbeat_at_or_after(downbeat + 0.01).expect("next");
        assert!((next - downbeat - period4).abs() < 0.08);
        let phrase = grid.phrase_start_at_or_after(0.0).expect("phrase");
        let phrase2 = grid
            .phrase_start_at_or_after(phrase + 0.01)
            .expect("next phrase");
        assert!((phrase2 - phrase - period4 * 4.0).abs() < 0.08);
        let before = grid.downbeat_at_or_before(downbeat + 0.01).expect("before");
        assert!((before - downbeat).abs() < 0.08);
        assert!(grid.phrase_start_at_or_before(phrase - 0.01).is_none());
    }

    #[test]
    fn detects_three_four_waltz_meter_and_bar_alignment() {
        let result = analyze_groove(120.0, &[1.0, 0.15, 0.15], &[0.35, 0.35, 0.35], &[1.0]);
        println!(
            "WALTZ bpm={:.2} meter={} downbeat={} conf={:.3} phrase_bars={}",
            result.bpm,
            result.beats_per_bar,
            result.downbeat_index,
            result.downbeat_confidence,
            result.phrase_bars
        );
        assert!((result.bpm - 120.0).abs() < 0.5, "bpm {}", result.bpm);
        assert_eq!(result.beats_per_bar, 3);
        assert_eq!(result.downbeat_index, 0);
        assert!(result.downbeat_confidence >= MIN_DOWNBEAT_CONFIDENCE);
        assert_eq!(result.phrase_bars, 4);
        let grid = result.beat_grid();
        assert!(grid.has_reliable_downbeat());
        let downbeat = grid.downbeat_at_or_after(0.0).expect("downbeat");
        let bar_period = grid.beat_period() * 3.0;
        let delta = (downbeat - 0.25).rem_euclid(bar_period);
        assert!(
            delta < 0.08 || delta > bar_period - 0.08,
            "downbeat {downbeat} not on waltz bar grid"
        );
        let phrase = grid.phrase_start_at_or_after(0.0).expect("phrase");
        let next = grid
            .phrase_start_at_or_after(phrase + 0.01)
            .expect("next phrase");
        assert!((next - phrase - bar_period * 4.0).abs() < 0.08);
    }

    #[test]
    fn detects_six_eight_in_two_and_six_pulse_forms() {
        let six_pulse = analyze_groove(
            120.0,
            &[1.0, 0.12, 0.12, 0.45, 0.12, 0.12],
            &[0.35; 6],
            &[1.0],
        );
        println!(
            "SIX_EIGHT_PULSE bpm={:.2} meter={} downbeat={} conf={:.3} phrase_bars={}",
            six_pulse.bpm,
            six_pulse.beats_per_bar,
            six_pulse.downbeat_index,
            six_pulse.downbeat_confidence,
            six_pulse.phrase_bars
        );
        assert!((six_pulse.bpm - 120.0).abs() < 0.5, "bpm {}", six_pulse.bpm);
        assert_eq!(six_pulse.beats_per_bar, 6);
        assert_eq!(six_pulse.downbeat_index, 0);
        assert!(six_pulse.downbeat_confidence >= MIN_DOWNBEAT_CONFIDENCE);
        let grid = six_pulse.beat_grid();
        let bar_period = grid.beat_period() * 6.0;
        let downbeat = grid.downbeat_at_or_after(0.0).expect("downbeat");
        let delta = (downbeat - 0.25).rem_euclid(bar_period);
        assert!(
            delta < 0.08 || delta > bar_period - 0.08,
            "6-pulse downbeat {downbeat} off bar grid"
        );

        let compound = analyze_groove(90.0, &[1.0, 0.15], &[0.35, 0.35], &[1.0]);
        println!(
            "SIX_EIGHT_COMPOUND bpm={:.2} meter={} downbeat={} conf={:.3} phrase_bars={}",
            compound.bpm,
            compound.beats_per_bar,
            compound.downbeat_index,
            compound.downbeat_confidence,
            compound.phrase_bars
        );
        assert!((compound.bpm - 90.0).abs() < 0.5, "bpm {}", compound.bpm);
        assert_eq!(compound.beats_per_bar, 2);
        assert_eq!(compound.downbeat_index, 0);
        let grid = compound.beat_grid();
        assert!(grid.has_reliable_downbeat());
        let bar_period = grid.beat_period() * 2.0;
        let downbeat = grid.downbeat_at_or_after(0.0).expect("downbeat");
        let delta = (downbeat - 0.25).rem_euclid(bar_period);
        assert!(
            delta < 0.08 || delta > bar_period - 0.08,
            "compound downbeat {downbeat} off bar grid"
        );
        assert_eq!(grid.phrase_beats(), 2 * grid.phrase_bars());
    }

    #[test]
    fn adaptive_phrase_length_detects_two_four_and_eight_bars() {
        let make = |bar_levels: &[f64]| {
            let (full, low, high) = synthetic_groove(
                120.0,
                0.25,
                46.0,
                &[1.0, 0.15, 0.15, 0.15],
                &[0.35, 0.35, 0.35, 0.35],
                bar_levels,
            );
            analyze_multiband_envelope(&full, &low, &high, ENVELOPE_HZ).expect("analyzable")
        };
        let two = make(&[0.2, 0.2, 0.9, 0.9, 0.2, 0.2, 0.9, 0.9]);
        assert_eq!(two.beats_per_bar, 4);
        assert_eq!(two.phrase_bars, 2, "2-bar pattern got {}", two.phrase_bars);
        let four = make(&[0.2, 0.2, 0.2, 0.2, 0.9, 0.9, 0.9, 0.9]);
        assert_eq!(
            four.phrase_bars, 4,
            "4-bar pattern got {}",
            four.phrase_bars
        );
        let eight = make(&[
            0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9,
        ]);
        assert_eq!(
            eight.phrase_bars, 8,
            "8-bar pattern got {}",
            eight.phrase_bars
        );
        let grid = eight.beat_grid();
        let phrase = grid.phrase_start_at_or_after(0.0).expect("phrase");
        let next = grid.phrase_start_at_or_after(phrase + 0.01).expect("next");
        assert!((next - phrase - grid.beat_period() * 4.0 * 8.0).abs() < 0.08);
    }

    #[test]
    fn labeled_meter_phrase_suite_quantifies_hit_wrong_and_fallback_rates() {
        struct Case {
            name: &'static str,
            bpm: f64,
            low: &'static [f64],
            high: &'static [f64],
            bar_levels: &'static [f64],
            expected_meter: Option<u8>,
            expected_phrase: Option<u8>,
        }
        let cases = [
            Case {
                name: "pop_100_4_4_4bar",
                bpm: 100.0,
                low: &[1.0, 0.15, 0.15, 0.15],
                high: &[0.35; 4],
                bar_levels: &[1.0],
                expected_meter: Some(4),
                expected_phrase: Some(4),
            },
            Case {
                name: "pop_120_4_4_4bar",
                bpm: 120.0,
                low: &[1.0, 0.2, 0.2, 0.2],
                high: &[0.35; 4],
                bar_levels: &[1.0],
                expected_meter: Some(4),
                expected_phrase: Some(4),
            },
            Case {
                name: "dance_132_4_4_kick13_4bar",
                bpm: 132.0,
                low: &[1.0, 0.18, 0.65, 0.18],
                high: &[0.35; 4],
                bar_levels: &[1.0],
                expected_meter: Some(4),
                expected_phrase: Some(4),
            },
            Case {
                name: "rock_112_4_4_kick13_4bar",
                bpm: 112.0,
                low: &[1.0, 0.18, 0.55, 0.18],
                high: &[0.35; 4],
                bar_levels: &[1.0],
                expected_meter: Some(4),
                expected_phrase: Some(4),
            },
            Case {
                name: "fast_150_4_4_4bar",
                bpm: 150.0,
                low: &[1.0, 0.15, 0.15, 0.15],
                high: &[0.35; 4],
                bar_levels: &[1.0],
                expected_meter: Some(4),
                expected_phrase: Some(4),
            },
            Case {
                name: "waltz_90_3_4_4bar",
                bpm: 90.0,
                low: &[1.0, 0.15, 0.15],
                high: &[0.35; 3],
                bar_levels: &[1.0],
                expected_meter: Some(3),
                expected_phrase: Some(4),
            },
            Case {
                name: "waltz_108_3_4_4bar",
                bpm: 108.0,
                low: &[1.0, 0.12, 0.12],
                high: &[0.35; 3],
                bar_levels: &[1.0],
                expected_meter: Some(3),
                expected_phrase: Some(4),
            },
            Case {
                name: "waltz_124_3_4_4bar",
                bpm: 124.0,
                low: &[1.0, 0.15, 0.15],
                high: &[0.35; 3],
                bar_levels: &[1.0],
                expected_meter: Some(3),
                expected_phrase: Some(4),
            },
            Case {
                name: "six8_compound_84_2beat_4bar",
                bpm: 84.0,
                low: &[1.0, 0.15],
                high: &[0.35; 2],
                bar_levels: &[1.0],
                expected_meter: Some(2),
                expected_phrase: Some(4),
            },
            Case {
                name: "six8_compound_92_2beat_4bar",
                bpm: 92.0,
                low: &[1.0, 0.15],
                high: &[0.35; 2],
                bar_levels: &[1.0],
                expected_meter: Some(2),
                expected_phrase: Some(4),
            },
            Case {
                name: "six8_pulse_116_6beat_4bar",
                bpm: 116.0,
                low: &[1.0, 0.12, 0.12, 0.45, 0.12, 0.12],
                high: &[0.35; 6],
                bar_levels: &[1.0],
                expected_meter: Some(6),
                expected_phrase: Some(4),
            },
            Case {
                name: "six8_pulse_132_6beat_4bar",
                bpm: 132.0,
                low: &[1.0, 0.12, 0.12, 0.45, 0.12, 0.12],
                high: &[0.35; 6],
                bar_levels: &[1.0],
                expected_meter: Some(6),
                expected_phrase: Some(4),
            },
            Case {
                name: "pop_118_4_4_2bar",
                bpm: 118.0,
                low: &[1.0, 0.15, 0.15, 0.15],
                high: &[0.35; 4],
                bar_levels: &[0.2, 0.2, 0.9, 0.9, 0.2, 0.2, 0.9, 0.9],
                expected_meter: Some(4),
                expected_phrase: Some(2),
            },
            Case {
                name: "pop_120_4_4_8bar",
                bpm: 120.0,
                low: &[1.0, 0.15, 0.15, 0.15],
                high: &[0.35; 4],
                bar_levels: &[
                    0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9,
                ],
                expected_meter: Some(4),
                expected_phrase: Some(8),
            },
            Case {
                name: "flat_4_4_ambiguous_fallback",
                bpm: 120.0,
                low: &[0.5, 0.5, 0.5, 0.5],
                high: &[0.35; 4],
                bar_levels: &[1.0],
                expected_meter: None,
                expected_phrase: None,
            },
        ];
        let mut hits = 0usize;
        let mut wrong = 0usize;
        let mut fallback = 0usize;
        let mut expected_fallback_fallback = 0usize;
        for case in &cases {
            let (full, low, high) =
                synthetic_groove(case.bpm, 0.25, 46.0, case.low, case.high, case.bar_levels);
            let result = analyze_multiband_envelope(&full, &low, &high, ENVELOPE_HZ)
                .unwrap_or_else(|| panic!("{} not analyzable", case.name));
            let grid = result.beat_grid();
            let reliable = grid.has_reliable_downbeat();
            let aligned_downbeat = grid
                .downbeat_at_or_after(0.0)
                .map(|t| {
                    let bar_period = grid.beat_period() * case.expected_meter.unwrap_or(4) as f64;
                    let delta = (t - 0.25).rem_euclid(bar_period);
                    delta < 0.08 || delta > bar_period - 0.08
                })
                .unwrap_or(false);
            let is_hit = reliable
                && case.expected_meter == Some(result.beats_per_bar)
                && case.expected_phrase == Some(result.phrase_bars)
                && aligned_downbeat;
            if case.expected_meter.is_none() {
                if !reliable {
                    fallback += 1;
                    expected_fallback_fallback += 1;
                } else {
                    wrong += 1;
                }
                println!(
                    "LABELED meter_phrase {} bpm={:.1} meter={} phrase={} reliable_downbeat={} expected=fallback",
                    case.name, result.bpm, result.beats_per_bar, result.phrase_bars, reliable
                );
                continue;
            }
            if !reliable {
                fallback += 1;
            } else if is_hit {
                hits += 1;
            } else {
                wrong += 1;
            }
            println!(
                "LABELED meter_phrase {} bpm={:.1} meter={} downbeat={} conf={:.2} phrase={} reliable_downbeat={} hit={}",
                case.name,
                result.bpm,
                result.beats_per_bar,
                result.downbeat_index,
                result.downbeat_confidence,
                result.phrase_bars,
                reliable,
                is_hit
            );
        }
        let total = cases.len() as f64;
        let hit_rate = hits as f64 / total;
        let wrong_rate = wrong as f64 / total;
        let fallback_rate = fallback as f64 / total;
        println!(
            "LABELED_SUMMARY total={} hits={} wrong={} fallback={} hit_rate={:.3} wrong_rate={:.3} fallback_rate={:.3}",
            cases.len(),
            hits,
            wrong,
            fallback,
            hit_rate,
            wrong_rate,
            fallback_rate
        );
        assert!(hit_rate >= 0.85, "hit_rate {hit_rate}");
        assert!(wrong_rate <= 0.15, "wrong_rate {wrong_rate}");
        assert!(
            fallback_rate <= 0.15,
            "fallback_rate {fallback_rate} expected_fallback_fallback={expected_fallback_fallback}"
        );
    }

    #[test]
    fn tail_grid_records_downbeat_slot_in_absolute_grid() {
        let local = TrackAnalysis {
            phrase_bars: 4,
            beats_per_bar: 4,
            bpm: 120.0,
            confidence: 0.5,
            beat_phase: 0.25,
            first_audible: 0.0,
            strong_entry: 0.1,
            downbeat_index: 0,
            downbeat_confidence: 0.4,
            key: None,
            structure: None,
        };
        // 段起点 10.6s + 局部首拍 0.25s = 全局 10.85s；全局拍号 21，强拍序号应换算为 1 mod 4。
        let grid = tail_grid_from_local(&local, 10.6).expect("tail grid");
        assert_eq!(grid.downbeat_index, 1);
        assert!(grid.has_reliable_downbeat());
        let downbeat = grid.downbeat_at_or_after(10.0).expect("downbeat");
        assert!((downbeat - 10.85).abs() < 1e-6, "downbeat {downbeat}");
        // 四小节乐句锚点与强拍同相位（0.85 + 8n），10.85 之后的下一个乐句起点是 16.85。
        let phrase = grid.phrase_start_at_or_after(10.0).expect("phrase");
        assert!((phrase - 16.85).abs() < 1e-6, "phrase {phrase}");
        let prev_phrase = grid.phrase_start_at_or_before(17.0).expect("prev phrase");
        assert!(
            (prev_phrase - 16.85).abs() < 1e-6,
            "prev phrase {prev_phrase}"
        );
        assert!((phrase - downbeat - 6.0).abs() < 1e-6);
    }

    #[test]
    fn tail_grid_converts_local_phase_to_absolute_time() {
        let local = TrackAnalysis {
            phrase_bars: 4,
            beats_per_bar: 4,
            bpm: 120.0,
            confidence: 0.5,
            beat_phase: 0.25,
            first_audible: 0.0,
            strong_entry: 0.1,
            downbeat_index: 0,
            downbeat_confidence: 0.0,
            key: None,
            structure: None,
        };
        let grid = tail_grid_from_local(&local, 10.0).expect("tail grid");
        assert!((grid.beat_phase - 0.25).abs() < 1e-9);
        assert!((grid.time_to_next_beat(10.2) - 0.05).abs() < 1e-9);
        assert!((grid.time_to_next_beat(10.3) - 0.45).abs() < 1e-9);
        assert!((grid.time_to_next_beat(10.0) - 0.25).abs() < 1e-9);
        assert!(tail_grid_from_local(&local, -1.0).is_none());
        let unreliable = TrackAnalysis {
            phrase_bars: 4,
            beats_per_bar: 4,
            confidence: 0.0,
            ..local
        };
        assert!(tail_grid_from_local(&unreliable, 10.0).is_none());
    }

    #[test]
    fn beat_grid_helpers_work() {
        let analysis = TrackAnalysis {
            phrase_bars: 4,
            beats_per_bar: 4,
            bpm: 120.0,
            confidence: 0.5,
            beat_phase: 0.25,
            first_audible: 0.0,
            strong_entry: 0.3,
            downbeat_index: 0,
            downbeat_confidence: 0.0,
            key: None,
            structure: None,
        };
        let grid = analysis.beat_grid();
        assert!((grid.time_to_next_beat(0.25)).abs() < 1e-6);
        assert!((grid.time_to_next_beat(0.6) - 0.15).abs() < 1e-6);
        assert!((analysis.beat_at_or_after(0.0) - 0.25).abs() < 1e-6);
        assert!((analysis.beat_at_or_after(0.26) - 0.75).abs() < 1e-6);
        assert!(grid.beat_at_or_before(0.24).is_none());
        assert!((grid.beat_at_or_before(0.25).unwrap() - 0.25).abs() < 1e-6);
        assert!((grid.beat_at_or_before(0.74).unwrap() - 0.25).abs() < 1e-6);
        assert!((grid.beat_at_or_before(0.75).unwrap() - 0.75).abs() < 1e-6);
    }
}
