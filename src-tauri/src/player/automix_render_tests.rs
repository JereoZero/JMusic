//! 端到端离线渲染 harness（P3-1）与滤波交接能量谷量化（P1-2）。
//!
//! 与 `automix_eval_tests` 的过渡仿真不同，这里直接按采样点渲染一段真实音频：
//! 旧曲经过随时间变化的二阶低通滤波 + 交接 raised-cosine 淡出，新曲按干声入场
//! （20ms 淡入）在旧曲静音的瞬间或提前 `overlap` 秒进入。输出可复用的
//! `RenderedTransition`，用于量化交接口能量谷深度/时长、削波与相邻采样跳变。

use std::path::{Path, PathBuf};
use std::time::Instant;

use rayon::prelude::*;

use super::automix::{
    effective_overlap_secs_min, filter_handoff_gain, filter_handoff_overlap_secs,
    filter_sweep_cutoff_to, plan_mode_summary, AutoMixMode, TransitionLoudness,
};
use super::automix_analysis::{
    analyze_file, analyze_head_loudness, analyze_tail_beat, analyze_tail_loudness,
};
use crate::audio_decoder::AudioDecoder;
use kira::sound::streaming::Decoder as KiraDecoder;
use kira::Frame;

const WINDOW_SECS: f64 = 0.020;
const HOP_SECS: f64 = 0.005;
const LOW_ENERGY_DROP_DB: f64 = 12.0;
const DEFAULT_ENTRY_FADE_SECS: f64 = 0.020;

#[derive(Debug, Clone, Copy)]
struct RenderConfig {
    sample_rate: f64,
    sweep_secs: f64,
    handoff_secs: f64,
    cutoff_floor_hz: f64,
    /// 新曲提前进入的时长（秒）；0 表示旧曲完全淡出后再干声进入。
    overlap_secs: f64,
    b_gain_db: f64,
    entry_fade_secs: f64,
}

#[derive(Debug, Clone, Copy, Default)]
struct RenderMetrics {
    peak: f32,
    clipped_samples: usize,
    reference_db: f64,
    valley_db: f64,
    low_energy_ms: usize,
    max_sample_step: f32,
}

#[derive(Debug, Clone)]
struct RenderedTransition {
    samples: Vec<Frame>,
    metrics: RenderMetrics,
}

#[derive(Debug, Clone, Copy, Default)]
struct BiquadState {
    z1: f64,
    z2: f64,
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

impl BiquadState {
    fn set_lowpass(&mut self, sample_rate: f64, cutoff_hz: f64, q: f64) {
        let cutoff = cutoff_hz.clamp(20.0, sample_rate * 0.45);
        let w0 = 2.0 * std::f64::consts::PI * cutoff / sample_rate;
        let cos = w0.cos();
        let sin = w0.sin();
        let alpha = sin / (2.0 * q.max(1e-4));
        let a0 = 1.0 + alpha;
        self.b0 = (1.0 - cos) * 0.5 / a0;
        self.b1 = (1.0 - cos) / a0;
        self.b2 = self.b0;
        self.a1 = -2.0 * cos / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    fn process(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

struct StereoLowpass {
    left: BiquadState,
    right: BiquadState,
    sample_rate: f64,
}

impl StereoLowpass {
    fn new(sample_rate: f64, cutoff_hz: f64) -> Self {
        let mut left = BiquadState::default();
        let mut right = BiquadState::default();
        left.set_lowpass(sample_rate, cutoff_hz, std::f64::consts::FRAC_1_SQRT_2);
        right.set_lowpass(sample_rate, cutoff_hz, std::f64::consts::FRAC_1_SQRT_2);
        Self {
            left,
            right,
            sample_rate,
        }
    }

    fn set_cutoff(&mut self, cutoff_hz: f64) {
        self.left
            .set_lowpass(self.sample_rate, cutoff_hz, std::f64::consts::FRAC_1_SQRT_2);
        self.right
            .set_lowpass(self.sample_rate, cutoff_hz, std::f64::consts::FRAC_1_SQRT_2);
    }

    fn process(&mut self, frame: Frame) -> Frame {
        Frame {
            left: self.left.process(frame.left as f64) as f32,
            right: self.right.process(frame.right as f64) as f32,
        }
    }
}

fn raised_cosine_fade(p: f64) -> f64 {
    let x = p.clamp(0.0, 1.0);
    0.5 * (1.0 - (std::f64::consts::PI * x).cos())
}

fn db(linear: f64) -> f64 {
    20.0 * linear.max(1e-9).log10()
}

/// 线性重采样到目标采样率，最多输出 `wanted_frames` 帧。
fn resample_frames(frames: &[Frame], from_sr: u32, to_sr: u32, wanted_frames: usize) -> Vec<Frame> {
    if frames.is_empty() || from_sr == 0 || to_sr == 0 {
        return Vec::new();
    }
    let available = frames.len() as f64 * to_sr as f64 / from_sr as f64;
    let out_len = wanted_frames.min(available.floor() as usize);
    let ratio = from_sr as f64 / to_sr as f64;
    let sample_at = |position: f64| -> Frame {
        let index = (position.floor() as usize).min(frames.len().saturating_sub(1));
        let frac = (position - index as f64).clamp(0.0, 1.0) as f32;
        let next = (index + 1).min(frames.len().saturating_sub(1));
        let pick = |value: f32, other: f32| value * (1.0 - frac) + other * frac;
        Frame {
            left: pick(frames[index].left, frames[next].left),
            right: pick(frames[index].right, frames[next].right),
        }
    };
    (0..out_len)
        .map(|index| sample_at(index as f64 * ratio))
        .collect()
}

fn analyze_samples(
    samples: &[Frame],
    sample_rate: f64,
    join_frame: usize,
    fade_start_frame: usize,
) -> RenderMetrics {
    let mut peak = 0.0_f32;
    let mut clipped_samples = 0usize;
    let mut max_sample_step = 0.0_f32;
    let mut prev_left = 0.0_f32;
    let mut prev_right = 0.0_f32;
    for (index, frame) in samples.iter().enumerate() {
        let l = frame.left;
        let r = frame.right;
        peak = peak.max(l.abs()).max(r.abs());
        if l.abs() > 1.0 || r.abs() > 1.0 {
            clipped_samples += 1;
        }
        if index > 0 {
            max_sample_step = max_sample_step
                .max((l - prev_left).abs())
                .max((r - prev_right).abs());
        }
        prev_left = l;
        prev_right = r;
    }

    let window_frames = ((WINDOW_SECS * sample_rate).round() as usize).max(1);
    let hop_frames = ((HOP_SECS * sample_rate).round() as usize).max(1);
    let mut windows: Vec<(usize, f64)> = Vec::new();
    let mut start = 0usize;
    while start + window_frames <= samples.len() {
        let mut energy = 0.0_f64;
        for frame in &samples[start..start + window_frames] {
            energy += frame.left as f64 * frame.left as f64;
            energy += frame.right as f64 * frame.right as f64;
        }
        let rms = (energy / (2.0 * window_frames as f64)).sqrt();
        windows.push((start + window_frames / 2, db(rms)));
        start += hop_frames;
    }
    // 参考电平取“旧曲交接淡出开始前 0.30s~0.05s”的窗口：能量谷是相对交接前旧曲自身
    // 电平的跌幅，不能拿新曲后续副歌电平当基准，否则安静前奏会被误判成交接静音。
    let reference_from = fade_start_frame.saturating_sub((0.30 * sample_rate) as usize);
    let reference_to = fade_start_frame.saturating_sub((0.05 * sample_rate) as usize);
    let mut reference_levels: Vec<f64> = windows
        .iter()
        .filter(|(center, _)| *center >= reference_from && *center <= reference_to)
        .map(|(_, level)| *level)
        .collect();
    if reference_levels.is_empty() {
        reference_levels = windows.iter().map(|(_, level)| *level).collect();
    }
    reference_levels.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let reference_db = reference_levels
        .get(reference_levels.len().saturating_sub(1) / 2)
        .copied()
        .unwrap_or(-120.0);
    let zone_start = join_frame.saturating_sub((0.20 * sample_rate) as usize);
    let zone_end = join_frame
        .saturating_add((0.50 * sample_rate) as usize)
        .min(samples.len());
    let mut min_db = f64::INFINITY;
    let mut low_energy_windows = 0usize;
    for (center, level) in &windows {
        if *center >= zone_start && *center <= zone_end {
            min_db = min_db.min(*level);
            if *level < reference_db - LOW_ENERGY_DROP_DB {
                low_energy_windows += 1;
            }
        }
    }
    if !min_db.is_finite() {
        min_db = reference_db;
    }
    let hop_ms = (hop_frames as f64 * 1000.0 / sample_rate).round() as usize;
    let window_ms = (window_frames as f64 * 1000.0 / sample_rate).round() as usize;
    let low_energy_ms = if low_energy_windows == 0 {
        0
    } else {
        low_energy_windows * hop_ms + window_ms.saturating_sub(hop_ms)
    };
    RenderMetrics {
        peak,
        clipped_samples,
        reference_db,
        valley_db: min_db - reference_db,
        low_energy_ms,
        max_sample_step,
    }
}

/// 按采样点渲染一次滤波交接。
///
/// `a_tail` 是旧曲“可听尾部”的末端（已重采样到 `config.sample_rate`），长度覆盖
/// `sweep_secs + handoff_secs`；`b_head` 是新曲从 `start_offset_b` 开始的头部。`overlap_secs > 0`
/// 时新曲保持入场偏移不变，在旧曲淡出结束前 `overlap_secs` 进入，并以相同长度的
/// raised-cosine 淡入（对应“入场点不变的短重叠”：强起音提前 overlap 秒，不依赖入场点
/// 之前还有可用音频）。渲染不做削波 clamp，指标直接反映真实峰值。
fn render_filter_handoff(
    a_tail: &[Frame],
    b_head: &[Frame],
    config: RenderConfig,
) -> RenderedTransition {
    let sr = config.sample_rate;
    let sweep_frames = ((config.sweep_secs * sr).round() as usize).max(1);
    let handoff_frames = ((config.handoff_secs * sr).round() as usize).max(1);
    let a_frames = sweep_frames + handoff_frames;
    assert!(
        a_tail.len() >= a_frames,
        "a_tail needs at least {} frames, got {}",
        a_frames,
        a_tail.len()
    );
    let entry_fade_frames = ((config.entry_fade_secs * sr).round() as usize).max(1);
    let overlap_frames = ((config.overlap_secs * sr).round() as usize).min(a_frames);
    let b_start = a_frames - overlap_frames;
    let total_frames = (b_start + b_head.len()).max(a_frames);
    let mut samples = vec![Frame::ZERO; total_frames];
    let mut lowpass = StereoLowpass::new(sr, 20_000.0);
    let cutoff_update_hop = ((0.010 * sr).round() as usize).max(1);
    let b_gain = 10.0_f64.powf(config.b_gain_db / 20.0);
    let b_fade_frames = if overlap_frames > 0 {
        overlap_frames.max(entry_fade_frames)
    } else {
        entry_fade_frames
    };

    for (index, output) in samples.iter_mut().enumerate() {
        let mut left = 0.0_f64;
        let mut right = 0.0_f64;
        if index < a_frames {
            if index % cutoff_update_hop == 0 {
                let cutoff = if index < sweep_frames {
                    filter_sweep_cutoff_to(
                        index as f64 / sweep_frames as f64,
                        config.cutoff_floor_hz,
                    )
                } else {
                    config.cutoff_floor_hz
                };
                lowpass.set_cutoff(cutoff);
            }
            let filtered = lowpass.process(a_tail[index]);
            let gain = if index < sweep_frames {
                1.0
            } else {
                filter_handoff_gain((index - sweep_frames) as f64 / handoff_frames as f64)
            };
            left += filtered.left as f64 * gain;
            right += filtered.right as f64 * gain;
        }
        if index >= b_start {
            let b_index = index - b_start;
            if b_index < b_head.len() {
                let fade = raised_cosine_fade(b_index as f64 / b_fade_frames as f64) * b_gain;
                left += b_head[b_index].left as f64 * fade;
                right += b_head[b_index].right as f64 * fade;
            }
        }
        *output = Frame {
            left: left as f32,
            right: right as f32,
        };
    }
    let metrics = analyze_samples(&samples, sr, a_frames, sweep_frames);
    RenderedTransition { samples, metrics }
}

#[cfg(test)]
fn stereo_sine(frequency_hz: f64, amplitude: f64, sample_rate: f64, frames: usize) -> Vec<Frame> {
    (0..frames)
        .map(|index| {
            let value = (2.0 * std::f64::consts::PI * frequency_hz * index as f64 / sample_rate)
                .sin()
                * amplitude;
            Frame {
                left: value as f32,
                right: value as f32,
            }
        })
        .collect()
}

#[test]
fn render_harness_detects_sequential_valley_and_overlap_closes_it() {
    let sr = 48_000.0;
    let sweep = 0.5;
    let handoff = 0.4;
    let a_len = ((sweep + handoff) * sr) as usize;
    let a = stereo_sine(440.0, 0.4, sr, a_len);
    let b = stereo_sine(660.0, 0.3, sr, (1.2 * sr) as usize);
    let base = RenderConfig {
        sample_rate: sr,
        sweep_secs: sweep,
        handoff_secs: handoff,
        cutoff_floor_hz: 600.0,
        overlap_secs: 0.0,
        b_gain_db: 0.0,
        entry_fade_secs: DEFAULT_ENTRY_FADE_SECS,
    };
    let sequential = render_filter_handoff(&a, &b, base);
    let overlap = render_filter_handoff(
        &a,
        &b,
        RenderConfig {
            overlap_secs: 0.25,
            ..base
        },
    );
    println!("sequential: {:?}", sequential.metrics);
    println!("overlap: {:?}", overlap.metrics);
    assert_eq!(sequential.samples.len(), a_len + b.len());
    assert_eq!(
        overlap.samples.len(),
        a_len + b.len() - (0.25 * sr) as usize
    );
    assert_eq!(sequential.metrics.clipped_samples, 0);
    assert_eq!(overlap.metrics.clipped_samples, 0);
    assert!(sequential.metrics.peak <= 1.0);
    assert!(sequential.metrics.peak > 0.1);
    assert!(
        sequential.metrics.valley_db < -12.0,
        "sequential handoff should expose a deep energy valley: {:?}",
        sequential.metrics
    );
    assert!(
        overlap.metrics.valley_db > sequential.metrics.valley_db + 6.0,
        "short overlap should lift the valley: seq={:?} overlap={:?}",
        sequential.metrics,
        overlap.metrics
    );
    assert!(
        overlap.metrics.low_energy_ms < sequential.metrics.low_energy_ms,
        "short overlap should shorten low-energy time: seq={:?} overlap={:?}",
        sequential.metrics,
        overlap.metrics
    );
    assert!(overlap.metrics.max_sample_step < 0.2);
}

fn decode_segment(path: &Path, start_frame: usize, want_frames: usize) -> Option<Vec<Frame>> {
    let path_str = path.to_string_lossy();
    let mut decoder = AudioDecoder::open(&path_str).ok()?;
    decoder.seek(start_frame).ok()?;
    let mut out = Vec::with_capacity(want_frames.min(48_000 * 10));
    let mut empty_reads = 0usize;
    while out.len() < want_frames {
        match decoder.decode() {
            Ok(frames) if frames.is_empty() => {
                empty_reads += 1;
                if empty_reads >= 8 {
                    break;
                }
            }
            Ok(frames) => {
                empty_reads = 0;
                for frame in frames {
                    out.push(Frame {
                        left: frame.left,
                        right: frame.right,
                    });
                    if out.len() >= want_frames {
                        break;
                    }
                }
            }
            Err(error) if crate::audio_decoder::is_end_of_stream_error(&error) => break,
            Err(_) => return None,
        }
    }
    Some(out)
}

#[derive(Clone, Copy)]
struct TrackInfo {
    sample_rate: u32,
    total_frames: usize,
    head_first_audible: f64,
    trailing_silence: f64,
}

fn probe_track(path: &Path) -> Option<TrackInfo> {
    let path_str = path.to_string_lossy();
    let decoder = AudioDecoder::open(&path_str).ok()?;
    let head_loudness = analyze_head_loudness(&path_str).ok()?;
    let tail_loudness = analyze_tail_loudness(&path_str).ok()?;
    Some(TrackInfo {
        sample_rate: decoder.sample_rate(),
        total_frames: decoder.num_frames(),
        head_first_audible: head_loudness.first_audible,
        trailing_silence: tail_loudness.trailing_silence,
    })
}

#[test]
#[ignore]
fn eval_automix_render_filter_handoff() {
    let list_path = std::env::var("AUTOMIX_EVAL_LIST").unwrap_or_else(|_| {
        r"E:\AI-dev-app\JLocal\logs\6-automix-eval-20261228\library-list.txt".into()
    });
    let pair_limit = std::env::var("AUTOMIX_EVAL_PAIRS")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(20)
        .max(1);
    let mode = std::env::var("AUTOMIX_RENDER_MODE")
        .ok()
        .map(|value| AutoMixMode::parse(&value))
        .filter(|mode| {
            matches!(
                mode,
                AutoMixMode::Filter
                    | AutoMixMode::FilterFast
                    | AutoMixMode::FilterLight
                    | AutoMixMode::CutSweep
            )
        })
        .unwrap_or(AutoMixMode::Filter);
    let overlap_override = std::env::var("AUTOMIX_RENDER_OVERLAP_SECS")
        .ok()
        .and_then(|value| value.parse::<f64>().ok());
    let text = std::fs::read_to_string(&list_path).expect("read library list");
    let files: Vec<PathBuf> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(PathBuf::from)
        .filter(|path| path.exists())
        .collect();
    assert!(
        files.len() >= 2,
        "library list needs at least 2 existing files: {}",
        Path::new(&list_path).display()
    );
    let pair_count = pair_limit.min(files.len() - 1);
    let pairs: Vec<(usize, usize)> = (0..pair_count)
        .map(|k| {
            let idx = (k * (files.len() - 1)) / pair_count;
            (idx, idx + 1)
        })
        .collect();
    let threads = std::env::var("AUTOMIX_EVAL_THREADS")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(6)
        .max(1);
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .expect("eval thread pool");
    let started = Instant::now();
    let results: Vec<String> = pool.install(|| {
        pairs
            .par_iter()
            .filter_map(|&(a_index, b_index)| {
                let a_path = &files[a_index];
                let b_path = &files[b_index];
                let a_str = a_path.to_string_lossy();
                let b_str = b_path.to_string_lossy();
                let a_info = probe_track(a_path)?;
                let b_info = probe_track(b_path)?;
                let a_analysis = analyze_file(&a_str).ok()?;
                let b_analysis = analyze_file(&b_str).ok()?;
                let a_tail = analyze_tail_loudness(&a_str).ok()?;
                let b_head = analyze_head_loudness(&b_str).ok()?;
                let tail_grid = analyze_tail_beat(&a_str).ok().flatten();
                let loudness = TransitionLoudness::new(a_tail, b_head)?;
                let summary = plan_mode_summary(
                    mode,
                    Some(&a_analysis),
                    tail_grid,
                    Some(&b_analysis),
                    Some(loudness),
                    a_info.trailing_silence,
                    b_info.head_first_audible,
                );
                let tuning = summary.filter_tuning?;
                if summary.fallback_reason.is_some() && tuning.total_secs <= 0.0 {
                    return None;
                }
                let sr_a = a_info.sample_rate as f64;
                let sr_b = b_info.sample_rate as f64;
                let audible_end_secs =
                    (a_info.total_frames as f64 / sr_a - a_info.trailing_silence).max(0.0);
                let total_overlap = effective_overlap_secs_min(
                    audible_end_secs,
                    tuning.total_secs,
                    tuning.min_overlap_secs,
                );
                let (sweep_secs, handoff_secs) = tuning.phases(total_overlap);
                let overlap_secs = overlap_override
                    .unwrap_or_else(|| filter_handoff_overlap_secs(mode, handoff_secs));
                let sim_rate = a_info.sample_rate.max(b_info.sample_rate) as f64;
                let tail_frames_native = ((sweep_secs + handoff_secs) * sr_a).ceil() as usize;
                let audible_end_frame = ((audible_end_secs * sr_a).round() as usize)
                    .min(a_info.total_frames);
                let tail_start = audible_end_frame.saturating_sub(tail_frames_native);
                let a_tail_native =
                    decode_segment(a_path, tail_start, audible_end_frame - tail_start)?;
                let a_tail = resample_frames(
                    &a_tail_native,
                    a_info.sample_rate,
                    sim_rate as u32,
                    ((sweep_secs + handoff_secs) * sim_rate).ceil() as usize,
                );
                let b_total_secs = b_info.total_frames as f64 / sr_b;
                let start_offset_b = summary.start_offset_b;
                let start_b_secs = if start_offset_b < 0.02 || start_offset_b >= b_total_secs - 2.0 {
                    0.0
                } else {
                    start_offset_b
                };
                let b_start_frame = (start_b_secs * sr_b).round() as usize;
                let b_native_want = ((handoff_secs + 0.8) * sr_b).ceil() as usize;
                let b_seq_native = decode_segment(b_path, b_start_frame, b_native_want)?;
                let b_seq = resample_frames(
                    &b_seq_native,
                    b_info.sample_rate,
                    sim_rate as u32,
                    ((handoff_secs + 0.8) * sim_rate).ceil() as usize,
                );
                let config = RenderConfig {
                    sample_rate: sim_rate,
                    sweep_secs,
                    handoff_secs,
                    cutoff_floor_hz: tuning.cutoff_floor_hz(),
                    overlap_secs: 0.0,
                    b_gain_db: 0.0,
                    entry_fade_secs: DEFAULT_ENTRY_FADE_SECS,
                };
                if a_tail.len() < ((sweep_secs + handoff_secs) * sim_rate).ceil() as usize {
                    return None;
                }
                let sequential = render_filter_handoff(&a_tail, &b_seq, config);
                // 短重叠方案：新曲保持 `start_offset_b` 不变，但在旧曲淡出结束前 O 秒开始
                // （强起音/首可听点相应提前 O 秒进入旧曲淡出尾段，并以 O 秒 raised-cosine 淡入）。
                // 与“预卷 O 秒并保持强起音对齐”不同，它不依赖入场点前仍有 O 秒可用音频。
                let overlap = render_filter_handoff(
                    &a_tail,
                    &b_seq,
                    RenderConfig {
                        overlap_secs,
                        ..config
                    },
                );
                Some(format!(
                    "RENDER_FILTER mode={} {} -> {} sweep={:.2} handoff={:.2} floor={:.0} overlap={:.2} seq_ref={:.1}dB seq_valley={:.2}dB seq_low={}ms ov_valley={:.2}dB ov_low={}ms delta_valley={:+.2}dB seq_peak={:.3} ov_peak={:.3} seq_clips={} ov_clips={} seq_step={:.4} ov_step={:.4} release={:?}",
                    mode.as_str(),
                    a_path.file_name().and_then(|value| value.to_str()).unwrap_or("?"),
                    b_path.file_name().and_then(|value| value.to_str()).unwrap_or("?"),
                    sweep_secs,
                    handoff_secs,
                    tuning.cutoff_floor_hz(),
                    overlap_secs,
                    sequential.metrics.reference_db,
                    sequential.metrics.valley_db,
                    sequential.metrics.low_energy_ms,
                    overlap.metrics.valley_db,
                    overlap.metrics.low_energy_ms,
                    overlap.metrics.valley_db - sequential.metrics.valley_db,
                    sequential.metrics.peak,
                    overlap.metrics.peak,
                    sequential.metrics.clipped_samples,
                    overlap.metrics.clipped_samples,
                    sequential.metrics.max_sample_step,
                    overlap.metrics.max_sample_step,
                    summary.fallback_reason,
                ))
            })
            .collect()
    });
    let mut seq_valleys = Vec::new();
    let mut ov_valleys = Vec::new();
    let mut seq_low = Vec::new();
    let mut ov_low = Vec::new();
    for line in &results {
        println!("{line}");
        if let Some(value) = line
            .split("seq_valley=")
            .nth(1)
            .and_then(|rest| rest.split("dB").next())
            .and_then(|value| value.parse::<f64>().ok())
        {
            seq_valleys.push(value);
        }
        if let Some(value) = line
            .split("ov_valley=")
            .nth(1)
            .and_then(|rest| rest.split("dB").next())
            .and_then(|value| value.parse::<f64>().ok())
        {
            ov_valleys.push(value);
        }
        if let Some(value) = line
            .split("seq_low=")
            .nth(1)
            .and_then(|rest| rest.split("ms").next())
            .and_then(|value| value.parse::<f64>().ok())
        {
            seq_low.push(value);
        }
        if let Some(value) = line
            .split("ov_low=")
            .nth(1)
            .and_then(|rest| rest.split("ms").next())
            .and_then(|value| value.parse::<f64>().ok())
        {
            ov_low.push(value);
        }
    }
    let median = |values: &mut Vec<f64>| -> f64 {
        if values.is_empty() {
            return f64::NAN;
        }
        values.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        values[values.len() / 2]
    };
    println!(
        "RENDER_FILTER_SUMMARY mode={} pairs={} overlap={} seq_valley_median={:.2}dB ov_valley_median={:.2}dB seq_low_median={:.0}ms ov_low_median={:.0}ms elapsed={:.1}s",
        mode.as_str(),
        results.len(),
        overlap_override
            .map(|value| format!("{value:.2}s"))
            .unwrap_or_else(|| "auto".to_string()),
        median(&mut seq_valleys),
        median(&mut ov_valleys),
        median(&mut seq_low),
        median(&mut ov_low),
        started.elapsed().as_secs_f64()
    );
}
