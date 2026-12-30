//! AutoMix 真实曲库批量评测入口（仅测试构建，不进入安装包）。
//!
//! 用法：
//! `AUTOMIX_EVAL_LIST=/path/to/list.txt cargo test --features pro-formats --bin jlocal eval_automix_library -- --ignored --nocapture`
//! 列表文件每行一个音频绝对路径；输出以 `EVAL\t` 开头的 TSV，便于长期对比不同版本。

use std::path::Path;
use std::time::Instant;

use rayon::prelude::*;

use super::automix_analysis::{analyze_file, analyze_tail_beat};

#[test]
#[ignore]
fn eval_automix_library() {
    let list_path =
        std::env::var("AUTOMIX_EVAL_LIST").expect("AUTOMIX_EVAL_LIST must point to a track list");
    let list = std::fs::read_to_string(&list_path).expect("track list readable");
    let paths: Vec<String> = list
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(ToOwned::to_owned)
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
    let rows: Vec<String> =
        pool.install(|| paths.par_iter().map(|path| evaluate_one(path)).collect());
    for row in rows {
        println!("{row}");
    }
}

fn evaluate_one(path: &str) -> String {
    let name = Path::new(path)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string());
    let head_start = Instant::now();
    let head = analyze_file(path);
    let head_ms = head_start.elapsed().as_millis();
    let tail_start = Instant::now();
    let tail = analyze_tail_beat(path);
    let tail_ms = tail_start.elapsed().as_millis();
    match head {
        Ok(head) => {
            let (tail_bpm, tail_confidence, tail_phase, tail_downbeat, tail_downbeat_conf) =
                match tail {
                    Ok(Some(grid)) => (
                        format!("{:.2}", grid.bpm),
                        format!("{:.3}", grid.confidence),
                        format!("{:.3}", grid.beat_phase),
                        grid.downbeat_index.to_string(),
                        format!("{:.3}", grid.downbeat_confidence),
                    ),
                    Ok(None) => (
                        "none".into(),
                        "none".into(),
                        "none".into(),
                        "none".into(),
                        "none".into(),
                    ),
                    Err(error) => (
                        format!("ERR:{error}"),
                        "err".into(),
                        "err".into(),
                        "err".into(),
                        "err".into(),
                    ),
                };
            let head_downbeat_conf = format!("{:.3}", head.downbeat_confidence);
            format!(
                "EVAL\t{}\t{:.2}\t{:.3}\t{:.3}\t{:.3}\t{:.3}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
                name,
                head.bpm,
                head.confidence,
                head.beat_phase,
                head.first_audible,
                head.strong_entry,
                tail_bpm,
                tail_confidence,
                tail_phase,
                head.downbeat_index,
                head_downbeat_conf,
                tail_downbeat,
                tail_downbeat_conf,
                head_ms,
                tail_ms,
                head.beats_per_bar,
                head.phrase_bars
            )
        }
        Err(error) => format!("EVAL\t{name}\tERROR\t{error}\t\t\t\t\t\t{head_ms}\t{tail_ms}"),
    }
}

/// AutoMix 过渡期响度评测：输出每首曲目的曲首/曲尾有效 RMS、K 加权感知 RMS 与真实峰值，
/// 并逐对输出 RMS 匹配 vs K 加权匹配的 dB 差值，用于检查是否值得切换感知响度匹配。
/// 用法同上：`AUTOMIX_EVAL_LIST=/path/to/list.txt cargo test --features pro-formats --bin jlocal eval_automix_loudness -- --ignored --nocapture`
#[test]
#[ignore]
fn eval_automix_loudness() {
    use super::automix::loudness_match_db;
    use super::automix_analysis::{analyze_head_loudness, analyze_tail_loudness};

    let list_path =
        std::env::var("AUTOMIX_EVAL_LIST").expect("AUTOMIX_EVAL_LIST must point to a track list");
    let list = std::fs::read_to_string(&list_path).expect("track list readable");
    let paths: Vec<String> = list
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(ToOwned::to_owned)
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
    type LoudnessRow = (
        String,
        Result<super::automix_analysis::LoudnessProfile, String>,
        Result<super::automix_analysis::LoudnessProfile, String>,
        u128,
        u128,
    );
    let rows: Vec<LoudnessRow> = pool.install(|| {
        paths
            .par_iter()
            .map(|path| {
                let name = Path::new(path)
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| path.clone());
                let head_start = Instant::now();
                let head = analyze_head_loudness(path);
                let head_ms = head_start.elapsed().as_millis();
                let tail_start = Instant::now();
                let tail = analyze_tail_loudness(path);
                let tail_ms = tail_start.elapsed().as_millis();
                (name, head, tail, head_ms, tail_ms)
            })
            .collect()
    });
    for (name, head, tail, head_ms, tail_ms) in &rows {
        match (head, tail) {
            (Ok(head), Ok(tail)) => println!(
                "LOUD\t{}\t{:.4}\t{:.4}\t{:.4}\t{:.4}\t{}\t{}\t{:.3}\t{:.3}\t{:.3}\t{:.4}\t{:.4}",
                name,
                head.rms,
                head.peak,
                tail.rms,
                tail.peak,
                head_ms,
                tail_ms,
                head.first_audible,
                tail.first_audible,
                tail.trailing_silence,
                head.perceptual_rms,
                tail.perceptual_rms
            ),
            (head, tail) => println!(
                "LOUD\t{}\tERROR\thead={:?}\ttail={:?}\t\t\t{}\t{}\t\t\t\t\t",
                name,
                head.as_ref().err(),
                tail.as_ref().err(),
                head_ms,
                tail_ms
            ),
        }
    }
    let db = |value: f32| 20.0 * (value.max(1e-6) as f64).log10();
    for pair in rows.windows(2) {
        let (Ok(tail_a), Ok(head_b)) = (&pair[0].2, &pair[1].1) else {
            continue;
        };
        let rms_match = loudness_match_db(*tail_a, *head_b, 0.0, 0.0);
        let k_tail = if tail_a.perceptual_rms > 1e-4 {
            tail_a.perceptual_rms
        } else {
            tail_a.rms
        };
        let k_head = if head_b.perceptual_rms > 1e-4 {
            head_b.perceptual_rms
        } else {
            head_b.rms
        };
        let k_match = (db(k_tail) - db(k_head)).clamp(-6.0, 6.0);
        println!(
            "LOUD_PAIR\t{} -> {}\trms={:+.2}dB\tk_weighted={:+.2}dB\tdelta={:+.2}dB\tA_rms_k_delta={:+.2}dB\tB_rms_k_delta={:+.2}dB",
            pair[0].0,
            pair[1].0,
            rms_match,
            k_match,
            k_match - rms_match,
            db(k_tail) - db(tail_a.rms),
            db(k_head) - db(head_b.rms),
        );
    }
}

/// AutoMix 新框架离线评测：
/// 1. 对每个相邻曲对运行与控制器共用的 `plan_mode_summary`，覆盖全部 12 个档位的
///    方向/执行形状/重叠/入场点/回退原因与拍速相位漂移诊断；
/// 2. 等功率双轨模型使用自适应人声衰减（按曲尾/曲首 1–4 kHz 分析）+ 旧曲 Deck 分轨人声衰减，
///    并经过与音频线程相同的限幅器；
/// 3. 顺序交接模型使用全频 raised-cosine 淡出曲线并检查淡出末残余与顺序进入；
/// 4. 滤波交接按调谐阶段输出包络与时间跨度（不模拟低通音色）；
/// 5. 制作人模式按真实曲库 BPM 与模拟热度分布统计选曲档位与回退原因。
///
/// 用法：`AUTOMIX_EVAL_LIST=/path/to/list.txt cargo test --features pro-formats --bin jlocal eval_automix_transition_simulation -- --ignored --nocapture`
#[test]
#[ignore]
fn eval_automix_transition_simulation() {
    use std::collections::{BTreeMap, HashMap};

    use super::automix::{
        adaptive_vocal_duck_db, effective_overlap_secs_min, effective_overlap_with_next_min,
        equal_power_gains, filter_handoff_gain, loudness_match_db, loudness_match_level,
        plan_mode_summary, transition_extra_db, vocal_duck_gain_db_with_max, AutoMixMode,
        ModePlanSummary, TransitionDirection, TransitionLoudness, TransitionMix, TransitionShape,
    };
    use super::automix_analysis::{
        analyze_file, analyze_head_loudness, analyze_tail_beat, analyze_tail_loudness,
        tempo_relative_mismatch, BeatGrid, LoudnessProfile, TrackAnalysis, VocalBandFilter,
    };
    use super::automix_limiter::simulate_transition_limiter;
    use super::automix_producer::{reliable_bpm, select_producer_next, ProducerCandidate};
    use crate::audio_decoder::AudioDecoder;
    use kira::sound::streaming::Decoder as KiraDecoder;
    use kira::Frame;

    #[derive(Clone)]
    struct TrackProfile {
        head_analysis: Option<TrackAnalysis>,
        tail_grid: Option<BeatGrid>,
        head_loudness: Option<LoudnessProfile>,
        tail_loudness: Option<LoudnessProfile>,
        sample_rate: u32,
        total_frames: usize,
    }

    struct CrossStats {
        row: String,
        base_peak: f32,
        new_peak: f32,
        base_clips: usize,
        new_clips: usize,
        post_peak: f32,
        post_clips: usize,
        limiter_min_gain: f32,
        limiter_active_frames: usize,
        total_frames: usize,
        mid_reduction_db: f64,
        imbalance_before: f64,
        imbalance_after: f64,
        max_tick_step: f64,
        vocal_tick_step: f64,
        vocal_duck_db: f64,
        overlap_secs: f64,
        failed: bool,
    }

    struct HandoffStats {
        row: String,
        max_tick_step: f64,
        residual_db: f64,
        peak: f32,
        clips: usize,
        failed: bool,
    }

    struct FilterStats {
        row: String,
        max_tick_step: f64,
        sweep_secs: f64,
        handoff_secs: f64,
    }

    struct PairResult {
        plan_lines: Vec<String>,
        fallbacks: Vec<String>,
        invariant_violations: usize,
        cross: Option<CrossStats>,
        handoff: Option<HandoffStats>,
        filter: Option<FilterStats>,
    }

    fn decode_segment(
        path: &str,
        start_frame: usize,
        want_frames: usize,
    ) -> Result<Vec<(f32, f32)>, String> {
        let mut decoder = AudioDecoder::open(path).map_err(|e| e.to_string())?;
        decoder.seek(start_frame).map_err(|e| e.to_string())?;
        let mut out = Vec::with_capacity(want_frames);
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
                        out.push((frame.left, frame.right));
                        if out.len() >= want_frames {
                            break;
                        }
                    }
                }
                Err(error) if crate::audio_decoder::is_end_of_stream_error(&error) => break,
                Err(error) => return Err(error.to_string()),
            }
        }
        Ok(out)
    }

    fn db(amplitude: f64) -> f64 {
        20.0 * amplitude.max(1e-12).log10()
    }

    let list_path =
        std::env::var("AUTOMIX_EVAL_LIST").expect("AUTOMIX_EVAL_LIST must point to a track list");
    let list = std::fs::read_to_string(&list_path).expect("track list readable");
    let paths: Vec<String> = list
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(ToOwned::to_owned)
        .collect();
    let requested_pairs = std::env::var("AUTOMIX_EVAL_PAIRS")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(20)
        .clamp(1, 20);
    let pair_count = requested_pairs.min(paths.len().saturating_sub(1));
    let pairs: Vec<(String, String)> = (0..pair_count)
        .map(|k| {
            let idx = (k * (paths.len() - 1)) / pair_count;
            (paths[idx].clone(), paths[idx + 1].clone())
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

    let profiles: HashMap<String, TrackProfile> = pool.install(|| {
        paths
            .par_iter()
            .map(|path| {
                let (sample_rate, total_frames) = match AudioDecoder::open(path) {
                    Ok(decoder) => (decoder.sample_rate(), decoder.num_frames()),
                    Err(_) => (0, 0),
                };
                (
                    path.clone(),
                    TrackProfile {
                        head_analysis: analyze_file(path).ok(),
                        tail_grid: analyze_tail_beat(path).ok().flatten(),
                        head_loudness: analyze_head_loudness(path).ok(),
                        tail_loudness: analyze_tail_loudness(path).ok(),
                        sample_rate,
                        total_frames,
                    },
                )
            })
            .collect()
    });

    const ALL_MODES: [AutoMixMode; 13] = [
        AutoMixMode::Smooth,
        AutoMixMode::SmoothShort,
        AutoMixMode::SmoothNatural,
        AutoMixMode::SmoothLong,
        AutoMixMode::Beat,
        AutoMixMode::BeatQuick,
        AutoMixMode::BeatPhrase,
        AutoMixMode::BeatPhraseQuick,
        AutoMixMode::Filter,
        AutoMixMode::FilterFast,
        AutoMixMode::FilterLight,
        AutoMixMode::CutBeat,
        AutoMixMode::CutSweep,
    ];

    let results: Vec<PairResult> = pool.install(|| {
        pairs
            .par_iter()
            .map(|(a_path, b_path)| {
                let name_a = Path::new(a_path)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let name_b = Path::new(b_path)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let pair_label = format!("{name_a} -> {name_b}");
                let (Some(a), Some(b)) = (profiles.get(a_path), profiles.get(b_path)) else {
                    return PairResult {
                        plan_lines: vec![format!(
                            "MODEPLAN\t{pair_label}\tERROR\tmissing profile"
                        )],
                        fallbacks: Vec::new(),
                        invariant_violations: 0,
                        cross: None,
                        handoff: None,
                        filter: None,
                    };
                };
                let trailing_silence = a
                    .tail_loudness
                    .map(|profile| profile.trailing_silence)
                    .unwrap_or(0.0);
                let head_entry_offset = b
                    .head_loudness
                    .map(|profile| profile.first_audible)
                    .unwrap_or(0.0);
                let loudness = a
                    .tail_loudness
                    .zip(b.head_loudness)
                    .and_then(|(tail, head)| TransitionLoudness::new(tail, head));
                let sr_a = a.sample_rate;
                let sr_b = b.sample_rate;
                let total_a = a.total_frames;
                let total_b = b.total_frames;
                let audible_a_frames = if sr_a > 0 {
                    let trailing_frames =
                        (trailing_silence * sr_a as f64).round() as usize;
                    total_a.saturating_sub(trailing_frames)
                } else {
                    0
                };
                let audible_a_secs = if sr_a > 0 {
                    audible_a_frames as f64 / sr_a as f64
                } else {
                    0.0
                };
                let total_b_secs = if sr_b > 0 {
                    total_b as f64 / sr_b as f64
                } else {
                    0.0
                };
                let a_bpm = a
                    .tail_grid
                    .filter(|grid| grid.is_reliable())
                    .map(|grid| grid.bpm)
                    .or_else(|| {
                        a.head_analysis
                            .as_ref()
                            .filter(|analysis| analysis.is_reliable())
                            .map(|analysis| analysis.bpm)
                    });
                let b_bpm = b
                    .head_analysis
                    .as_ref()
                    .filter(|analysis| analysis.is_reliable())
                    .map(|analysis| analysis.bpm);
                let mismatch = a_bpm
                    .zip(b_bpm)
                    .and_then(|(ab, bb)| tempo_relative_mismatch(ab, bb));
                let envelope_tick_step = |duration: f64| -> f64 {
                    let tick = 0.016f64;
                    let steps = ((duration / tick).ceil() as usize).max(1);
                    let mut max_step = 0.0f64;
                    let mut prev_gain = 0.0f64;
                    let mut prev_db = 0.0f64;
                    let audible = 10f64.powf(-30.0 / 20.0);
                    for step in 0..=steps {
                        let progress =
                            (step as f64 * tick / duration.max(0.001)).clamp(0.0, 1.0);
                        let gain = filter_handoff_gain(progress);
                        let gain_db = db(gain);
                        if step > 0 && gain > audible && prev_gain > audible {
                            max_step = max_step.max((gain_db - prev_db).abs());
                        }
                        prev_gain = gain;
                        prev_db = gain_db;
                    }
                    max_step
                };

                let mut plan_lines = Vec::new();
                let mut fallbacks = Vec::new();
                let mut invariant_violations = 0usize;
                let mut summaries: Vec<ModePlanSummary> = Vec::with_capacity(ALL_MODES.len());
                for mode in ALL_MODES {
                    let summary = plan_mode_summary(
                        mode,
                        a.head_analysis.as_ref(),
                        a.tail_grid,
                        b.head_analysis.as_ref(),
                        loudness,
                        trailing_silence,
                        head_entry_offset,
                    );
                    if summary.direction == TransitionDirection::Continuous
                        && summary.shape == TransitionShape::SequentialHandoff
                    {
                        invariant_violations += 1;
                    }
                    let fallback = summary.fallback_reason.unwrap_or("none");
                    if fallback != "none" {
                        fallbacks.push(format!("{}:{}", mode.as_str(), fallback));
                    }
                    let drift_beats = match (mismatch, a_bpm) {
                        (Some(relative), Some(ab))
                            if summary.shape == TransitionShape::EqualPowerCrossfade =>
                        {
                            format!(
                                "{:.3}",
                                relative * summary.overlap_secs * ab / 60.0
                            )
                        }
                        _ => "n/a".to_string(),
                    };
                    let filter_phases = summary
                        .filter_tuning
                        .map(|tuning| {
                            let total = effective_overlap_secs_min(
                                audible_a_secs,
                                tuning.total_secs,
                                tuning.min_overlap_secs,
                            );
                            let (sweep, handoff) = tuning.phases(total);
                            format!("{sweep:.2}/{handoff:.2}")
                        })
                        .unwrap_or_else(|| "n/a".to_string());
                    plan_lines.push(format!(
                        "MODEPLAN\t{pair_label}\trequested={}\texec={}\tshape={}\tdir={}\toverlap={:.2}s\tmin={:.2}s\tstart_b={:.2}s\tfallback={}\tdrift_a_beats={}\tA_bpm={}\tB_bpm={}\tmismatch={}\tfilter_sweep/fade={}",
                        mode.as_str(),
                        summary.mode.as_str(),
                        summary.shape.as_str(),
                        summary.direction.as_str(),
                        summary.overlap_secs,
                        summary.min_overlap_secs,
                        summary.start_offset_b,
                        fallback,
                        drift_beats,
                        a_bpm
                            .map(|bpm| format!("{bpm:.1}"))
                            .unwrap_or_else(|| "n/a".into()),
                        b_bpm
                            .map(|bpm| format!("{bpm:.1}"))
                            .unwrap_or_else(|| "n/a".into()),
                        mismatch
                            .map(|value| format!("{value:.4}"))
                            .unwrap_or_else(|| "n/a".into()),
                        filter_phases
                    ));
                    summaries.push(summary);
                }
                let summary_for = |target: AutoMixMode| {
                    summaries
                        .iter()
                        .find(|summary| summary.requested_mode == target)
                        .cloned()
                };

                // 等功率双轨：在全部等功率档位计划里选重叠窗口最长的一条作为形状代表
                // （长融优先，其次贴拍/短切），覆盖自适应人声衰减 + 旧曲分轨人声增益 + 前瞻限幅器。
                let cross_plan = summaries
                    .iter()
                    .filter(|summary| summary.shape == TransitionShape::EqualPowerCrossfade)
                    .max_by(|left, right| left.overlap_secs.total_cmp(&right.overlap_secs))
                    .cloned();
                let cross = if let Some(plan) = cross_plan {
                    let run = || -> Result<CrossStats, String> {
                            let (Some(tail_profile), Some(head_profile)) =
                                (a.tail_loudness, b.head_loudness)
                            else {
                                return Err("loudness profile unavailable".into());
                            };
                            if sr_a == 0 || sr_b == 0 || audible_a_frames == 0 || total_b == 0 {
                                return Err("metadata unavailable".into());
                            }
                            let start_b_secs = if plan.start_offset_b < 0.02
                                || plan.start_offset_b >= (total_b_secs - 2.0).max(0.0)
                            {
                                0.0
                            } else {
                                plan.start_offset_b
                            };
                            let available_b = (total_b_secs - start_b_secs).max(0.0);
                            let overlap_secs = effective_overlap_with_next_min(
                                audible_a_secs,
                                plan.overlap_secs,
                                Some(available_b),
                                plan.min_overlap_secs,
                            );
                            if overlap_secs < 0.05 {
                                return Err("overlap too short".into());
                            }
                            let frames_a = (overlap_secs * sr_a as f64).floor() as usize;
                            let frames_b = (overlap_secs * sr_b as f64).ceil() as usize;
                            if frames_a == 0 || frames_a > audible_a_frames {
                                return Err("invalid A window".into());
                            }
                            let start_a = audible_a_frames.saturating_sub(frames_a);
                            let start_b = (start_b_secs * sr_b as f64).round() as usize;
                            let a_seg = decode_segment(a_path, start_a, frames_a)?;
                            let b_seg = decode_segment(b_path, start_b, frames_b)?;
                            if a_seg.is_empty() || b_seg.is_empty() {
                                return Err("empty decoded segment".into());
                            }
                            let match_db = loudness_match_db(
                                tail_profile,
                                head_profile,
                                0.0,
                                0.0,
                            );
                            let vocal_duck_db = adaptive_vocal_duck_db(
                                tail_profile,
                                head_profile,
                                0.0,
                                0.0,
                            );
                            let mix = Some(TransitionMix {
                                match_db,
                                vocal_duck_db,
                            });
                            let sample_at =
                                |frames: &[(f32, f32)], sr: u32, secs: f64, ch: usize| -> f64 {
                                    let pos = secs * sr as f64;
                                    let idx = (pos.floor() as usize)
                                        .min(frames.len().saturating_sub(1));
                                    let frac = (pos - idx as f64).clamp(0.0, 1.0) as f32;
                                    let next = (idx + 1).min(frames.len().saturating_sub(1));
                                    let pick = |frame: (f32, f32)| {
                                        (if ch == 0 { frame.0 } else { frame.1 }) as f64
                                    };
                                    pick(frames[idx]) * (1.0 - frac as f64)
                                        + pick(frames[next]) * frac as f64
                                };
                            let sim_rate = sr_a.max(sr_b);
                            let len = (overlap_secs * sim_rate as f64).floor() as usize;
                            let mut base_peak = 0.0f32;
                            let mut new_peak = 0.0f32;
                            let mut base_clips = 0usize;
                            let mut new_clips = 0usize;
                            let mut mixed = vec![Frame::ZERO; len];
                            let mut vocal_filter_l =
                                VocalBandFilter::new(sim_rate as f64);
                            let mut vocal_filter_r =
                                VocalBandFilter::new(sim_rate as f64);
                            for (i, mixed_slot) in mixed.iter_mut().enumerate() {
                                let secs = i as f64 / sim_rate as f64;
                                let progress = secs / overlap_secs;
                                let (fa, fb) = equal_power_gains(progress);
                                let (ea, eb) = transition_extra_db(
                                    progress, 0.0, 0.0, mix, 1.0,
                                );
                                let ga_new = fa as f64 * 10f64.powf(ea / 20.0);
                                let gb_new = fb as f64 * 10f64.powf(eb / 20.0);
                                let duck_db =
                                    vocal_duck_gain_db_with_max(progress, vocal_duck_db);
                                let duck_linear = 10f64.powf(duck_db / 20.0);
                                let mut mixed_frame = Frame::ZERO;
                                for ch in 0..2 {
                                    let sa = sample_at(&a_seg, sr_a, secs, ch);
                                    let sb = sample_at(&b_seg, sr_b, secs, ch);
                                    let base = sa * fa as f64 + sb * fb as f64;
                                    let vocal = if ch == 0 {
                                        vocal_filter_l
                                            .as_mut()
                                            .map(|filter| filter.process(sa))
                                    } else {
                                        vocal_filter_r
                                            .as_mut()
                                            .map(|filter| filter.process(sa))
                                    };
                                    let sa_ducked = match vocal {
                                        Some(vocal_band) => {
                                            sa - vocal_band
                                                + vocal_band * duck_linear
                                        }
                                        None => sa,
                                    };
                                    let mix_new =
                                        (sa_ducked * ga_new + sb * gb_new) as f32;
                                    if ch == 0 {
                                        mixed_frame.left = mix_new;
                                    } else {
                                        mixed_frame.right = mix_new;
                                    }
                                    base_peak = base_peak.max(base.abs() as f32);
                                    new_peak = new_peak.max(mix_new.abs());
                                    if base.abs() > 1.0 {
                                        base_clips += 1;
                                    }
                                    if mix_new.abs() > 1.0 {
                                        new_clips += 1;
                                    }
                                }
                                *mixed_slot = mixed_frame;
                            }
                            let mut limited = mixed.clone();
                            let (limiter_min_gain, limiter_active_frames) =
                                simulate_transition_limiter(sim_rate as f64, &mut limited);
                            let mut post_peak = 0.0f32;
                            let mut post_clips = 0usize;
                            for frame in &limited {
                                post_peak = post_peak.max(
                                    frame.left.abs().max(frame.right.abs()),
                                );
                                if frame.left.abs() > 1.0 || frame.right.abs() > 1.0 {
                                    post_clips += 1;
                                }
                            }
                            let rms_window =
                                |frames: &[Frame], range: std::ops::Range<usize>| -> f64 {
                                    let mut sum = 0.0f64;
                                    let mut count = 0usize;
                                    for frame in &frames[range] {
                                        sum += frame.left as f64 * frame.left as f64
                                            + frame.right as f64 * frame.right as f64;
                                        count += 2;
                                    }
                                    if count == 0 {
                                        0.0
                                    } else {
                                        (sum / count as f64).sqrt()
                                    }
                                };
                            let mid = len / 2;
                            let half_window = ((0.25 * sim_rate as f64).round() as usize)
                                .min(len / 2);
                            let mid_range = mid.saturating_sub(half_window)
                                ..(mid + half_window).min(len);
                            let mid_reduction_db = db(
                                rms_window(&limited, mid_range.clone())
                                    / rms_window(&mixed, mid_range).max(1e-12),
                            );
                            let (fa, fb) = equal_power_gains(0.5);
                            let (ea, eb) = transition_extra_db(
                                0.5, 0.0, 0.0, mix, 1.0,
                            );
                            let tail_level = loudness_match_level(&tail_profile);
                            let head_level = loudness_match_level(&head_profile);
                            let before = db(
                                (tail_level * fa as f64)
                                    / (head_level * fb as f64).max(1e-12),
                            );
                            let after = db(
                                (tail_level * fa as f64 * 10f64.powf(ea / 20.0))
                                    / (head_level * fb as f64 * 10f64.powf(eb / 20.0))
                                        .max(1e-12),
                            );
                            let tick = 0.016f64;
                            let steps =
                                ((overlap_secs / tick).ceil() as usize).max(1);
                            let mut max_tick_step = 0.0f64;
                            let mut vocal_tick_step = 0.0f64;
                            let mut prev_ga = 0.0f64;
                            let mut prev_gb = f64::NEG_INFINITY;
                            let mut prev_duck = 0.0f64;
                            for step in 0..=steps {
                                let progress =
                                    (step as f64 * tick / overlap_secs).clamp(0.0, 1.0);
                                let (fa, fb) = equal_power_gains(progress);
                                let (ea, eb) = transition_extra_db(
                                    progress, 0.0, 0.0, mix, 1.0,
                                );
                                let ga = db(fa as f64) + ea;
                                let gb = db(fb as f64) + eb;
                                let duck = vocal_duck_gain_db_with_max(
                                    progress,
                                    vocal_duck_db,
                                );
                                if step > 0 {
                                    if ga > -30.0 && prev_ga > -30.0 {
                                        max_tick_step =
                                            max_tick_step.max((ga - prev_ga).abs());
                                    }
                                    if gb > -30.0 && prev_gb > -30.0 {
                                        max_tick_step =
                                            max_tick_step.max((gb - prev_gb).abs());
                                    }
                                    vocal_tick_step =
                                        vocal_tick_step.max((duck - prev_duck).abs());
                                }
                                prev_ga = ga;
                                prev_gb = gb;
                                prev_duck = duck;
                            }
                            Ok(CrossStats {
                                row: format!(
                                    "SIM\t{pair_label}\tshape=equal_power\trequested={}\texec={}\toverlap={overlap_secs:.2}s\tstart_b={start_b_secs:.2}s\tfallback={}\tbase_peak={base_peak:.3}\tnew_peak={new_peak:.3}\tpost_peak={post_peak:.3}\tbase_clips={base_clips}\tnew_clips={new_clips}\tpost_clips={post_clips}\tlimiter_min_gain={limiter_min_gain:.3}\tlimiter_active={:.2}%\tmid_reduction={mid_reduction_db:+.2}dB\timb_before={before:+.2}dB\timb_after={after:+.2}dB\tmax_tick_step={max_tick_step:.3}dB\tduck_max={vocal_duck_db:+.2}dB\tduck_mid={:.2}dB\tvocal_tick_step={vocal_tick_step:.3}dB\tmatch={match_db:+.2}dB\tA_vocal={:.4}\tB_vocal={:.4}\tA_tail={:.2}s\tB_lead={:.2}s",
                                    plan.requested_mode.as_str(),
                                    plan.mode.as_str(),
                                    plan.fallback_reason.unwrap_or("none"),
                                    limiter_active_frames as f64 / len.max(1) as f64 * 100.0,
                                    vocal_duck_gain_db_with_max(0.5, vocal_duck_db),
                                    tail_profile.vocal_rms,
                                    head_profile.vocal_rms,
                                    tail_profile.trailing_silence,
                                    head_profile.first_audible,
                                ),
                                base_peak,
                                new_peak,
                                base_clips,
                                new_clips,
                                post_peak,
                                post_clips,
                                limiter_min_gain,
                                limiter_active_frames,
                                total_frames: len,
                                mid_reduction_db,
                                imbalance_before: before,
                                imbalance_after: after,
                                max_tick_step,
                                vocal_tick_step,
                                vocal_duck_db,
                                overlap_secs,
                                failed: false,
                            })
                        };
                        match run() {
                            Ok(stats) => Some(stats),
                            Err(error) => Some(CrossStats {
                                row: format!("SIM\t{pair_label}\tERROR\t{error}"),
                                base_peak: 0.0,
                                new_peak: 0.0,
                                base_clips: 0,
                                new_clips: 0,
                                post_peak: 0.0,
                                post_clips: 0,
                                limiter_min_gain: 1.0,
                                limiter_active_frames: 0,
                                total_frames: 0,
                                mid_reduction_db: 0.0,
                                imbalance_before: 0.0,
                                imbalance_after: 0.0,
                                max_tick_step: 0.0,
                                vocal_tick_step: 0.0,
                                vocal_duck_db: 0.0,
                                overlap_secs: 0.0,
                                failed: true,
                            }),
                        }
                } else {
                    None
                };

                // 顺序交接：1-1 标准柔滑作为代表，检查全频淡出末残余、淡出平滑度与无重叠。
                let handoff = if let Some(plan) = summary_for(AutoMixMode::Smooth) {
                    if plan.shape != TransitionShape::SequentialHandoff {
                        None
                    } else {
                        let run = || -> Result<HandoffStats, String> {
                            if sr_a == 0 || audible_a_frames == 0 {
                                return Err("metadata unavailable".into());
                            }
                            let target_fade = plan
                                .handoff_fade_secs
                                .unwrap_or(plan.overlap_secs);
                            let fade_secs = effective_overlap_secs_min(
                                audible_a_secs,
                                target_fade,
                                0.2,
                            );
                            let max_tick_step = envelope_tick_step(fade_secs);
                            let frames = (fade_secs * sr_a as f64).floor() as usize;
                            if frames == 0 || frames > audible_a_frames {
                                return Err("invalid handoff window".into());
                            }
                            let start_a = audible_a_frames - frames;
                            let seg = decode_segment(a_path, start_a, frames)?;
                            if seg.is_empty() {
                                return Err("empty handoff segment".into());
                            }
                            let mut peak = 0.0f32;
                            let mut clips = 0usize;
                            let mut residual_peak = 0.0f32;
                            let residual_span = (sr_a as usize / 1000).max(1);
                            for (idx, frame) in seg.iter().enumerate() {
                                let progress =
                                    (idx as f64 / sr_a as f64 / fade_secs.max(0.001))
                                        .clamp(0.0, 1.0);
                                let gain = filter_handoff_gain(progress) as f32;
                                let left = frame.0 * gain;
                                let right = frame.1 * gain;
                                peak = peak.max(left.abs().max(right.abs()));
                                if left.abs() > 1.0 || right.abs() > 1.0 {
                                    clips += 1;
                                }
                                if idx + residual_span >= seg.len() {
                                    residual_peak =
                                        residual_peak.max(left.abs().max(right.abs()));
                                }
                            }
                            let residual_db = db(residual_peak as f64);
                            Ok(HandoffStats {
                                row: format!(
                                    "HANDOFF\t{pair_label}\tshape=sequential_handoff\tmode=smooth\tfade={fade_secs:.2}s\tmax_tick_step={max_tick_step:.3}dB\tresidual_db={residual_db:.1}dB\tpeak={peak:.3}\tclips={clips}\tentry_micro_fade_ms=20\tfallback={}",
                                    plan.fallback_reason.unwrap_or("none"),
                                ),
                                max_tick_step,
                                residual_db,
                                peak,
                                clips,
                                failed: false,
                            })
                        };
                        match run() {
                            Ok(stats) => Some(stats),
                            Err(error) => Some(HandoffStats {
                                row: format!("HANDOFF\t{pair_label}\tERROR\t{error}"),
                                max_tick_step: 0.0,
                                residual_db: 0.0,
                                peak: 0.0,
                                clips: 0,
                                failed: true,
                            }),
                        }
                    }
                } else {
                    None
                };

                // 滤波交接：只模拟调谐阶段与淡出包络（低通音色不在离线增益模型中）。
                let filter = summary_for(AutoMixMode::Filter).and_then(|plan| {
                    let tuning = plan.filter_tuning?;
                    if plan.shape != TransitionShape::FilterHandoff {
                        return None;
                    }
                    let total = effective_overlap_secs_min(
                        audible_a_secs,
                        tuning.total_secs,
                        tuning.min_overlap_secs,
                    );
                    let (sweep_secs, handoff_secs) = tuning.phases(total);
                    let max_tick_step = envelope_tick_step(handoff_secs);
                    Some(FilterStats {
                        row: format!(
                            "FILTER_ENV\t{pair_label}\tshape=filter_handoff\tmode=filter\tsweep={sweep_secs:.2}s\thandoff={handoff_secs:.2}s\tmax_tick_step={max_tick_step:.3}dB\tresidual_db={:.1}dB\tfallback={}",
                            db(filter_handoff_gain(1.0)),
                            plan.fallback_reason.unwrap_or("none"),
                        ),
                        max_tick_step,
                        sweep_secs,
                        handoff_secs,
                    })
                });

                PairResult {
                    plan_lines,
                    fallbacks,
                    invariant_violations,
                    cross,
                    handoff,
                    filter,
                }
            })
            .collect()
    });

    let mut fallback_counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut invariant_violations = 0usize;
    let mut total_plans = 0usize;
    let mut cross_ok = 0usize;
    let mut base_clips = 0usize;
    let mut new_clips = 0usize;
    let mut base_peak_max = 0.0f32;
    let mut new_peak_max = 0.0f32;
    let mut post_peak_max = 0.0f32;
    let mut post_clips = 0usize;
    let mut limiter_min_gain = 1.0f32;
    let mut limiter_active_frames = 0usize;
    let mut total_frames = 0usize;
    let mut mid_reductions = Vec::new();
    let mut max_step = 0.0f64;
    let mut max_step_long = 0.0f64;
    let mut max_step_short = 0.0f64;
    let mut short_cross_pairs = 0usize;
    let mut vocal_tick_step_max = 0.0f64;
    let mut before_abs = Vec::new();
    let mut after_abs = Vec::new();
    let mut vocal_ducks = Vec::new();
    let mut handoff_ok = 0usize;
    let mut handoff_max_step = 0.0f64;
    let mut handoff_worst_residual = f64::NEG_INFINITY;
    let mut handoff_peak_max = 0.0f32;
    let mut handoff_clips = 0usize;
    let mut filter_rows = 0usize;
    let mut filter_max_step = 0.0f64;

    for result in &results {
        for line in &result.plan_lines {
            println!("{line}");
        }
        for line in &result.fallbacks {
            *fallback_counts.entry(line.clone()).or_default() += 1;
        }
        invariant_violations += result.invariant_violations;
        total_plans += result.plan_lines.len();
        if let Some(cross) = &result.cross {
            println!("{}", cross.row);
            if !cross.failed {
                cross_ok += 1;
                base_clips += cross.base_clips;
                new_clips += cross.new_clips;
                base_peak_max = base_peak_max.max(cross.base_peak);
                new_peak_max = new_peak_max.max(cross.new_peak);
                post_peak_max = post_peak_max.max(cross.post_peak);
                post_clips += cross.post_clips;
                limiter_min_gain = limiter_min_gain.min(cross.limiter_min_gain);
                limiter_active_frames += cross.limiter_active_frames;
                total_frames += cross.total_frames;
                mid_reductions.push(cross.mid_reduction_db);
                max_step = max_step.max(cross.max_tick_step);
                if cross.overlap_secs < 1.0 {
                    short_cross_pairs += 1;
                    max_step_short = max_step_short.max(cross.max_tick_step);
                } else {
                    max_step_long = max_step_long.max(cross.max_tick_step);
                }
                vocal_tick_step_max = vocal_tick_step_max.max(cross.vocal_tick_step);
                before_abs.push(cross.imbalance_before.abs());
                after_abs.push(cross.imbalance_after.abs());
                vocal_ducks.push(cross.vocal_duck_db);
            }
        }
        if let Some(handoff) = &result.handoff {
            println!("{}", handoff.row);
            if !handoff.failed {
                handoff_ok += 1;
                handoff_max_step = handoff_max_step.max(handoff.max_tick_step);
                handoff_worst_residual = handoff_worst_residual.max(handoff.residual_db);
                handoff_peak_max = handoff_peak_max.max(handoff.peak);
                handoff_clips += handoff.clips;
            }
        }
        if let Some(filter) = &result.filter {
            println!("{}", filter.row);
            filter_rows += 1;
            filter_max_step = filter_max_step.max(filter.max_tick_step);
            let _ = (filter.sweep_secs, filter.handoff_secs);
        }
    }

    before_abs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    after_abs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    mid_reductions.sort_by(|a, b| a.partial_cmp(b).unwrap());
    vocal_ducks.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let median = |values: &[f64]| values.get(values.len() / 2).copied().unwrap_or(0.0);
    let worst_mid = mid_reductions
        .first()
        .copied()
        .unwrap_or(0.0)
        .min(mid_reductions.last().copied().unwrap_or(0.0));
    let vocal_dual = (
        vocal_ducks.first().copied().unwrap_or(0.0),
        vocal_ducks.last().copied().unwrap_or(0.0),
    );
    println!(
        "MODEPLAN_SUMMARY\tpairs={}\tplans={total_plans}\tinvariant_violations={invariant_violations}\tfallback_total={}\tfallbacks={fallback_counts:?}",
        results.len(),
        fallback_counts.values().sum::<usize>()
    );
    println!(
        "SIM_SUMMARY\tok={cross_ok}/{}\tshort_cut_pairs={short_cross_pairs}\tbase_clipped_samples={base_clips}\tnew_clipped_samples={new_clips}\tpost_limiter_clipped_samples={post_clips}\tbase_peak_max={base_peak_max:.3}\tnew_peak_max={new_peak_max:.3}\tpost_limiter_peak_max={post_peak_max:.3}\tlimiter_min_gain={limiter_min_gain:.3}\tlimiter_active={:.2}%\tmedian_mid_window_reduction={:+.2}dB\tworst_mid_window_reduction={worst_mid:+.2}dB\tmedian_abs_mid_imbalance_before={:.2}dB\tmedian_abs_mid_imbalance_after={:.2}dB\tmax_tick_step={max_step:.3}dB\tmax_tick_step_ge1s={max_step_long:.3}dB\tmax_tick_step_lt1s={max_step_short:.3}dB\tvocal_tick_step={vocal_tick_step_max:.3}dB\tvocal_duck_min={:+.2}dB\tvocal_duck_max={:+.2}dB",
        results.len(),
        limiter_active_frames as f64 / total_frames.max(1) as f64 * 100.0,
        median(&mid_reductions),
        median(&before_abs),
        median(&after_abs),
        vocal_dual.0,
        vocal_dual.1
    );
    println!(
        "HANDOFF_SUMMARY\tok={handoff_ok}/{}\tmax_tick_step={handoff_max_step:.3}dB\tworst_residual_db={handoff_worst_residual:.1}dB\tpeak_max={handoff_peak_max:.3}\tclips={handoff_clips}\tfilter_rows={filter_rows}\tfilter_max_tick_step={filter_max_step:.3}dB",
        results.len()
    );

    // 制作人模式选曲：用同一批真实分析结果与固定热度分布跑一遍选曲分布与回退探针。
    let candidate_list: Vec<ProducerCandidate> = paths
        .iter()
        .enumerate()
        .map(|(idx, path)| ProducerCandidate {
            path: path.clone(),
            play_count: ((idx * 53) % 450) as i64,
        })
        .collect();
    let bpm_of = |path: &str| -> Option<f64> {
        profiles
            .get(path)
            .and_then(|profile| profile.head_analysis.as_ref())
            .and_then(reliable_bpm)
    };
    let mut reason_counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut tier_counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut analyzed_counts = Vec::new();
    for path in &paths {
        let name = Path::new(path)
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.clone());
        let current_bpm = bpm_of(path);
        let pick = select_producer_next(
            path,
            current_bpm,
            &candidate_list,
            |candidate| bpm_of(candidate),
            0.37,
        );
        *reason_counts.entry(pick.reason.clone()).or_default() += 1;
        *tier_counts.entry(pick.tier.clone()).or_default() += 1;
        analyzed_counts.push(pick.analyzed_count);
        println!(
            "PROD\t{name}\tpath={}\treason={}\ttier={}\tbpm_a={}\tbpm_b={}\tmismatch={}\tanalyzed={}/{}\tcandidates={}",
            pick.path.as_deref().unwrap_or("none"),
            pick.reason,
            pick.tier,
            pick.bpm_a
                .map(|value| format!("{value:.1}"))
                .unwrap_or_else(|| "n/a".into()),
            pick.bpm_b
                .map(|value| format!("{value:.1}"))
                .unwrap_or_else(|| "n/a".into()),
            pick.mismatch
                .map(|value| format!("{value:.4}"))
                .unwrap_or_else(|| "n/a".into()),
            pick.analyzed_count,
            pick.candidate_count,
            pick.candidate_count
        );
    }
    let current_path = paths.first().map(String::as_str).unwrap_or("");
    let probe_pool: Vec<ProducerCandidate> = candidate_list
        .iter()
        .filter(|candidate| candidate.path != current_path)
        .cloned()
        .collect();
    let probe_unanalyzed =
        select_producer_next(current_path, None, &probe_pool, |_| Some(128.0), 0.37);
    let probe_no_match =
        select_producer_next(current_path, Some(128.0), &probe_pool, |_| Some(50.0), 0.37);
    let probe_empty: [ProducerCandidate; 0] = [];
    let probe_no_candidates = select_producer_next(
        current_path,
        Some(128.0),
        &probe_empty,
        |_| Some(128.0),
        0.37,
    );
    println!(
        "PROD_PROBE\tfallback_current_unanalyzed\treason={}\tpath={}\ttier={}",
        probe_unanalyzed.reason,
        probe_unanalyzed.path.is_some(),
        probe_unanalyzed.tier
    );
    println!(
        "PROD_PROBE\tfallback_no_tempo_match\treason={}\tpath={}\ttier={}",
        probe_no_match.reason,
        probe_no_match.path.is_some(),
        probe_no_match.tier
    );
    println!(
        "PROD_PROBE\tno_candidates\treason={}\tpath={}\ttier={}",
        probe_no_candidates.reason,
        probe_no_candidates.path.is_some(),
        probe_no_candidates.tier
    );
    let analyzed_avg = if analyzed_counts.is_empty() {
        0.0
    } else {
        analyzed_counts.iter().sum::<usize>() as f64 / analyzed_counts.len() as f64
    };
    println!(
        "PROD_SUMMARY\ttracks={}\treasons={reason_counts:?}\ttiers={tier_counts:?}\tanalyzed_avg={analyzed_avg:.2}",
        paths.len()
    );
}

/// 新档位真实曲库离线规划评测：按目录/分组给出节拍、强拍/乐句与起音分析，并对同组相邻曲对
/// 计算 2-1/2-2/2-3/2-4、4-1/4-2 的实际命中/回退结果，以及 3-1/3-2 的下一首切入点。
/// 输入列表每行 `group<TAB>path`（无 TAB 时归入 `all`）。
/// 用法：`AUTOMIX_EVAL_LIST=/path/to/list.txt cargo test --features pro-formats --bin jlocal eval_automix_variant_plans -- --ignored --nocapture`
#[test]
#[ignore]
fn eval_automix_variant_plans() {
    use super::automix::{cut_beat_target, plan_beat_aligned_entry, select_wait_grid};
    use super::automix_analysis::{
        analyze_file, analyze_tail_beat, analyze_tail_loudness, tempo_compatible_overlap_secs,
    };
    use std::collections::BTreeMap;

    struct TrackRow {
        group: String,
        name: String,
        head: Option<super::automix_analysis::TrackAnalysis>,
        tail: Option<super::automix_analysis::BeatGrid>,
        trailing_silence: f64,
    }

    let list_path =
        std::env::var("AUTOMIX_EVAL_LIST").expect("AUTOMIX_EVAL_LIST must point to a track list");
    let list = std::fs::read_to_string(&list_path).expect("track list readable");
    let entries: Vec<(String, String)> = list
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|line| match line.split_once('\t') {
            Some((group, path)) => (group.trim().to_string(), path.trim().to_string()),
            None => ("all".to_string(), line.to_string()),
        })
        .collect();
    let threads = std::env::var("AUTOMIX_EVAL_THREADS")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(4)
        .max(1);
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .expect("eval thread pool");
    let rows: Vec<TrackRow> = pool.install(|| {
        entries
            .par_iter()
            .map(|(group, path)| TrackRow {
                group: group.clone(),
                name: Path::new(path)
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| path.clone()),
                head: analyze_file(path).ok(),
                tail: analyze_tail_beat(path).ok().flatten(),
                trailing_silence: analyze_tail_loudness(path)
                    .map(|profile| profile.trailing_silence)
                    .unwrap_or(0.0),
            })
            .collect()
    });

    for (idx, row) in rows.iter().enumerate() {
        let head_bpm = row.head.as_ref().map(|h| h.bpm).unwrap_or(0.0);
        let head_conf = row.head.as_ref().map(|h| h.confidence).unwrap_or(0.0);
        let lead = row.head.as_ref().map(|h| h.first_audible).unwrap_or(0.0);
        let strong = row.head.as_ref().map(|h| h.strong_entry).unwrap_or(0.0);
        let tail_bpm = row.tail.map(|g| g.bpm).unwrap_or(0.0);
        let tail_conf = row.tail.map(|g| g.confidence).unwrap_or(0.0);
        let head_downbeat = row.head.as_ref().map(|h| h.downbeat_index).unwrap_or(0);
        let head_downbeat_conf = row
            .head
            .as_ref()
            .map(|h| h.downbeat_confidence)
            .unwrap_or(0.0);
        let tail_downbeat = row.tail.map(|g| g.downbeat_index).unwrap_or(0);
        let tail_downbeat_conf = row.tail.map(|g| g.downbeat_confidence).unwrap_or(0.0);
        println!(
            "VARIANT\t{}\t{}\t{head_bpm:.2}\t{head_conf:.3}\t{tail_bpm:.2}\t{tail_conf:.3}\t{lead:.2}\t{strong:.2}\t{trail:.2}\thead_db={head_downbeat}:{head_downbeat_conf:.3}\ttail_db={tail_downbeat}:{tail_downbeat_conf:.3}",
            row.group,
            row.name,
            trail = row.trailing_silence
        );
        if idx == 0 || rows[idx - 1].group != row.group {
            continue;
        }
        let prev = &rows[idx - 1];
        let (Some(a), Some(b)) = (prev.head.as_ref(), row.head.as_ref()) else {
            println!(
                "VARPAIR\t{}\t{} -> {}\tERROR",
                row.group, prev.name, row.name
            );
            continue;
        };
        let pair_reliable =
            b.is_reliable() && (a.is_reliable() || prev.tail.is_some_and(|g| g.is_reliable()));
        let wait = if pair_reliable {
            select_wait_grid(a, prev.tail)
        } else {
            None
        };
        // 不变速前提下，按 8s 目标 / 4s 下限检查两首曲目的拍点相位漂移是否可接受。
        let rate = wait
            .map(
                |(grid, _)| match tempo_compatible_overlap_secs(grid.bpm, b.bpm, 8.0, 4.0) {
                    Some(overlap) if overlap >= 7.99 => "matched".to_string(),
                    Some(overlap) => format!("capped={overlap:.2}s"),
                    None => "incompatible".to_string(),
                },
            )
            .unwrap_or_else(|| "none".into());
        let aligned_plan =
            plan_beat_aligned_entry(Some(a), prev.tail, row.head.as_ref(), b.first_audible);
        // 2-1 现已改为仅拍点对齐、不变速，rate 仅作为两首速度接近度的诊断信息。
        let beat_ok = aligned_plan.is_some();
        let beat_quick_ok = aligned_plan.is_some();
        let cut_ok = aligned_plan.is_some();
        let cut_aligned = aligned_plan.as_ref().is_some_and(|plan| plan.beat_aligned);
        let phrase_ready = wait.is_some_and(|(grid, _)| grid.has_reliable_downbeat());
        let phrase_aligned = phrase_ready && b.is_reliable() && b.phrase_entry_offset().1;
        let downbeat_aligned = phrase_ready && b.is_reliable() && b.downbeat_entry_offset().1;
        // 4-1 在进入窗口后选择不晚于可听曲尾前 0.08s 的最晚拍点；用一组典型剩余时间检查目标位置。
        let cut_smoke = wait
            .and_then(|(grid, _)| cut_beat_target(&grid, 100.0, 0.35 + grid.beat_period()))
            .map(|target| format!("{:.2}", target - 100.0))
            .unwrap_or_else(|| "none".into());
        let cut_sweep_entry = aligned_plan
            .as_ref()
            .map(|plan| format!("{:.2}", plan.start_offset))
            .unwrap_or_else(|| "none".into());
        let filter_entry = if b.is_reliable() {
            b.strong_entry
        } else {
            b.first_audible
        };
        println!(
            "VARPAIR\t{}\t{} -> {}\tbeat={}\tbeat_quick={}\tbeat_phrase={}\tphrase_aligned={}\tbeat_phrase_quick={}\tdownbeat_aligned={}\tcut_beat={}\tcut_aligned={}\tcut_offset={}\tcut_sweep={}\tcut_sweep_entry={cut_sweep_entry}\trate={rate}\tfilter_entry={filter_entry:.2}\tA_trail={:.2}\tB_lead={:.2}\tA_bpm={:.1}\tA_tail_bpm={:.1}\tB_bpm={:.1}\tA_conf={:.3}\tA_tail_conf={:.3}\tB_conf={:.3}\tA_db={:.3}\tA_tail_db={:.3}\tB_db={:.3}",
            row.group,
            prev.name,
            row.name,
            if beat_ok { "ok" } else { "fallback_smooth" },
            if beat_quick_ok { "ok" } else { "fallback_short" },
            if phrase_ready { "ok" } else { "fallback_smooth" },
            if phrase_aligned { "yes" } else { "first_audible" },
            if phrase_ready { "ok" } else { "fallback_short" },
            if downbeat_aligned { "yes" } else { "first_audible" },
            if cut_ok { "ok" } else { "fallback_short" },
            if cut_aligned { "yes" } else { "first_audible" },
            cut_smoke,
            if cut_ok { "ok" } else { "fallback_sweep" },
            prev.trailing_silence,
            b.first_audible,
            a.bpm,
            prev.tail.map(|g| g.bpm).unwrap_or(0.0),
            b.bpm,
            a.confidence,
            prev.tail.map(|g| g.confidence).unwrap_or(0.0),
            b.confidence,
            a.downbeat_confidence,
            prev.tail.map(|g| g.downbeat_confidence).unwrap_or(0.0),
            b.downbeat_confidence
        );
    }
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for row in &rows {
        *counts.entry(row.group.clone()).or_default() += 1;
    }
    println!("VARIANT_TOTAL\trows={}\tgroups={counts:?}", rows.len());
}

/// 离线评测模型契约：规划摘要与控制器共用规划核心，顺序交接/相位漂移/回退链口径固定。
#[test]
fn eval_model_plan_summary_contracts() {
    use super::automix::{
        plan_mode_summary, AutoMixMode, TransitionDirection, TransitionLoudness, TransitionShape,
    };
    use super::automix_analysis::{
        tempo_relative_mismatch, BeatGrid, LoudnessProfile, TrackAnalysis,
    };

    fn analysis(bpm: f64) -> TrackAnalysis {
        TrackAnalysis {
            phrase_bars: 4,
            beats_per_bar: 4,
            bpm,
            confidence: 0.95,
            beat_phase: 0.1,
            first_audible: 0.25,
            strong_entry: 0.4,
            downbeat_index: 0,
            downbeat_confidence: 0.9,
            key: None,
            structure: None,
        }
    }

    let grid = BeatGrid {
        phrase_bars: 4,
        beats_per_bar: 4,
        bpm: 128.0,
        beat_phase: 0.12,
        confidence: 0.95,
        downbeat_index: 0,
        downbeat_confidence: 0.9,
    };
    let tail = LoudnessProfile {
        rms: 0.4,
        vocal_rms: 0.12,
        perceptual_rms: 0.0,
        peak: 0.8,
        first_audible: 0.0,
        trailing_silence: 0.5,
    };
    let head = LoudnessProfile {
        rms: 0.3,
        vocal_rms: 0.1,
        perceptual_rms: 0.0,
        peak: 0.7,
        first_audible: 0.25,
        trailing_silence: 0.0,
    };
    let loudness = TransitionLoudness::new(tail, head);
    assert!(loudness.is_some());
    let current = analysis(128.0);

    for (mode, fade_secs, overlap_secs) in [
        (AutoMixMode::Smooth, 2.4, 8.0),
        (AutoMixMode::SmoothShort, 1.4, 4.0),
        (AutoMixMode::SmoothNatural, 0.7, 1.5),
    ] {
        let next = analysis(128.0);
        let summary = plan_mode_summary(
            mode,
            Some(&current),
            Some(grid),
            Some(&next),
            loudness,
            0.5,
            0.25,
        );
        assert_eq!(summary.requested_mode, mode);
        assert_eq!(summary.shape, TransitionShape::SequentialHandoff);
        assert_eq!(summary.direction, TransitionDirection::Finish);
        assert_eq!(summary.fallback_reason, None);
        assert!((summary.overlap_secs - overlap_secs).abs() < 1e-6);
        assert!((summary.handoff_fade_secs.unwrap_or(0.0) - fade_secs).abs() < 1e-6);
    }

    // 轻微拍速差（128→126，约 1.6%）：锁调可把 B 对齐到 A 当前曲速，拍点相位漂移视为零，
    // 规划保留完整 12s 长融并给出下一首倍率。
    let next_126 = analysis(126.0);
    let locked = plan_mode_summary(
        AutoMixMode::SmoothLong,
        Some(&current),
        Some(grid),
        Some(&next_126),
        loudness,
        0.5,
        0.25,
    );
    assert_eq!(locked.mode, AutoMixMode::SmoothLong);
    assert_eq!(locked.shape, TransitionShape::EqualPowerCrossfade);
    assert_eq!(locked.direction, TransitionDirection::Continuous);
    assert_eq!(locked.fallback_reason, None);
    assert!((locked.overlap_secs - 12.0).abs() < 1e-6);
    assert!((locked.next_track_speed.unwrap_or(1.0) - 128.0 / 126.0).abs() < 1e-9);

    // 超出 ±6% 锁调门限但相位漂移不大的曲速差（128→120.6，约 5.8%）：锁调不可用，
    // 长融按 0.25 拍漂移上限无法保留，降级为相位安全收紧的强拍快接（约 2s）。
    let next_edge = analysis(120.6);
    let capped = plan_mode_summary(
        AutoMixMode::SmoothLong,
        Some(&current),
        Some(grid),
        Some(&next_edge),
        loudness,
        0.5,
        0.25,
    );
    assert_eq!(capped.mode, AutoMixMode::BeatQuick);
    assert_eq!(capped.fallback_reason, Some("tempo_fallback_to_beat_quick"));
    assert_eq!(capped.next_track_speed, None);
    assert!(capped.overlap_secs >= 2.0 && capped.overlap_secs < 3.0);
    let mismatch = tempo_relative_mismatch(128.0, 120.6).expect("mismatch");
    let drift_beats = mismatch * capped.overlap_secs * 128.0 / 60.0;
    assert!(
        drift_beats <= 0.25 + 1e-6,
        "phase drift {drift_beats} exceeds cap"
    );

    // 大拍速差：长融无法保持相位时降级为曲尾微叠合，仍属于连续方向。
    let next_100 = analysis(100.0);
    let cut = plan_mode_summary(
        AutoMixMode::SmoothLong,
        Some(&current),
        Some(grid),
        Some(&next_100),
        loudness,
        0.5,
        0.25,
    );
    assert_eq!(cut.mode, AutoMixMode::CutBeat);
    assert_eq!(cut.direction, TransitionDirection::Continuous);
    assert_eq!(cut.shape, TransitionShape::EqualPowerCrossfade);
    assert_eq!(cut.fallback_reason, Some("tempo_incompatible"));

    // 下一首无可靠拍点分析：贴拍档位保留连续等功率形状并标记原因。
    let missing_b = plan_mode_summary(
        AutoMixMode::Beat,
        Some(&current),
        Some(grid),
        None,
        loudness,
        0.5,
        0.25,
    );
    assert_eq!(missing_b.shape, TransitionShape::EqualPowerCrossfade);
    assert_eq!(missing_b.fallback_reason, Some("beat_unavailable"));
}

/// 离线评测模型契约：顺序交接淡出曲线单调、平滑且终点归零。
#[test]
fn eval_model_handoff_envelope_is_smooth_and_silent_at_end() {
    use super::automix::filter_handoff_gain;

    let duration = 2.4f64;
    let tick = 0.016f64;
    let steps = ((duration / tick).ceil() as usize).max(1);
    let mut prev_gain = filter_handoff_gain(0.0);
    assert!((prev_gain - 1.0).abs() < 1e-9);
    let mut max_step = 0.0f64;
    let audible = 10f64.powf(-30.0 / 20.0);
    for step in 1..=steps {
        let progress = (step as f64 * tick / duration).clamp(0.0, 1.0);
        let gain = filter_handoff_gain(progress);
        assert!(gain <= prev_gain + 1e-9);
        if gain > audible && prev_gain > audible {
            let prev_db = 20.0 * prev_gain.log10();
            let gain_db = 20.0 * gain.log10();
            max_step = max_step.max((gain_db - prev_db).abs());
        }
        prev_gain = gain;
    }
    assert_eq!(filter_handoff_gain(1.0), 0.0);
    assert!(max_step < 1.0, "handoff envelope tick step {max_step}dB");
}

/// 离线评测模型契约：双 Deck 自适应人声衰减保持在 -2 ~ -8 dB，缺失分析回退 -5 dB。
#[test]
fn eval_model_adaptive_vocal_duck_contract() {
    use super::automix::{adaptive_vocal_duck_db, vocal_duck_gain_db_with_max, VOCAL_DUCK_MAX_DB};
    use super::automix_analysis::LoudnessProfile;

    let profile = |rms: f32, vocal_rms: f32| LoudnessProfile {
        rms,
        vocal_rms,
        perceptual_rms: 0.0,
        peak: 0.8,
        first_audible: 0.0,
        trailing_silence: 0.0,
    };
    let tail = profile(0.4, 0.12);
    let head = profile(0.3, 0.1);
    let duck = adaptive_vocal_duck_db(tail, head, 0.0, 0.0);
    let expected = -((20.0 * (0.12f64).log10()) - (20.0 * (0.1f64).log10()) + 2.5);
    assert!((duck - expected).abs() < 1e-6);
    assert!((-8.0..=-2.0).contains(&duck));
    assert_eq!(
        adaptive_vocal_duck_db(tail, profile(0.3, 0.0), 0.0, 0.0),
        VOCAL_DUCK_MAX_DB
    );
    assert!((vocal_duck_gain_db_with_max(0.5, duck) - duck).abs() < 1e-6);
    assert!(vocal_duck_gain_db_with_max(0.0, duck).abs() < 1e-9);
    assert!(vocal_duck_gain_db_with_max(1.0, duck).abs() < 1e-9);
}
