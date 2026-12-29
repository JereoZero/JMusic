//! AutoMix 真实曲库批量评测入口（仅测试构建，不进入安装包）。
//!
//! 用法：
//! `AUTOMIX_EVAL_LIST=/path/to/list.txt cargo test --features pro-formats --bin jlocal eval_automix_library -- --ignored --nocapture`
//! 列表文件每行一个音频绝对路径；输出以 `EVAL\t` 开头的 TSV，便于长期对比不同版本。

use std::path::Path;
use std::time::Instant;

use rayon::prelude::*;

use super::automix_analysis::{analyze_file, analyze_tail_beat};

type PairDecodedSegments = (Vec<(f32, f32)>, Vec<(f32, f32)>, u32, u32, f64);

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
            format!(
                "EVAL\t{}\t{:.2}\t{:.3}\t{:.3}\t{:.3}\t{:.3}\t{}\t{}\t{}\t{}\t{:.3}\t{}\t{}\t{}\t{}",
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
                head.downbeat_confidence,
                tail_downbeat,
                tail_downbeat_conf,
                head_ms,
                tail_ms
            )
        }
        Err(error) => format!("EVAL\t{name}\tERROR\t{error}\t\t\t\t\t\t{head_ms}\t{tail_ms}"),
    }
}

/// AutoMix 过渡期响度评测：输出每首曲目的曲首/曲尾有效 RMS 与真实峰值，
/// 用于检查响度匹配修正在真实曲库上的分布。
/// 用法同上：`AUTOMIX_EVAL_LIST=/path/to/list.txt cargo test --features pro-formats --bin jlocal eval_automix_loudness -- --ignored --nocapture`
#[test]
#[ignore]
fn eval_automix_loudness() {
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
    let rows: Vec<String> = pool.install(|| {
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
                match (head, tail) {
                    (Ok(head), Ok(tail)) => format!(
                        "LOUD\t{}\t{:.4}\t{:.4}\t{:.4}\t{:.4}\t{}\t{}\t{:.3}\t{:.3}\t{:.3}",
                        name,
                        head.rms,
                        head.peak,
                        tail.rms,
                        tail.peak,
                        head_ms,
                        tail_ms,
                        head.first_audible,
                        tail.first_audible,
                        tail.trailing_silence
                    ),
                    (head, tail) => format!(
                        "LOUD\t{}\tERROR\thead={:?}\ttail={:?}\t\t\t{}\t{}\t\t\t",
                        name,
                        head.err(),
                        tail.err(),
                        head_ms,
                        tail_ms
                    ),
                }
            })
            .collect()
    });
    for row in rows {
        println!("{row}");
    }
}

/// AutoMix 过渡期信号级离线仿真：从真实曲库抽取 10–20 组相邻曲对，按实际过渡增益
/// 曲线（等功率 + 响度匹配）在样本级混音，统计削波、峰值、中点双轨响度差
/// 与每 16ms 控制步的最大增益变化。只评估 Smooth 的 8s 等功率核心曲线（三档共用）。
#[test]
#[ignore]
fn eval_automix_transition_simulation() {
    use super::automix::loudness_match_db;
    use super::automix::{equal_power_gains, transition_extra_db, TransitionMix};
    use super::automix_analysis::{analyze_head_loudness, analyze_tail_loudness};
    use super::automix_limiter::simulate_transition_limiter;
    use crate::audio_decoder::AudioDecoder;
    use kira::sound::streaming::Decoder as KiraDecoder;
    use kira::Frame;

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

    struct PairSim {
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
        base_failed: bool,
    }

    let results: Vec<PairSim> = pool.install(|| {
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
                let tail = analyze_tail_loudness(a_path).expect("tail profile");
                let head = analyze_head_loudness(b_path).expect("head profile");
                let run = || -> Result<PairDecodedSegments, String> {
                    let dec_a = AudioDecoder::open(a_path).map_err(|e| e.to_string())?;
                    let sr_a = dec_a.sample_rate();
                    let total_a = dec_a.num_frames();
                    let dec_b = AudioDecoder::open(b_path).map_err(|e| e.to_string())?;
                    let sr_b = dec_b.sample_rate();
                    let total_b = dec_b.num_frames();
                    if sr_a == 0 || sr_b == 0 || total_a == 0 || total_b == 0 {
                        return Err("metadata unavailable".into());
                    }
                    drop(dec_a);
                    drop(dec_b);
                    // 与新调度一致：A 的过渡终点对齐到可听曲尾（扣除尾静音），
                    // B 从首个可听点进入（跳过前导静音），重叠不超过 B 的剩余时长。
                    let trailing_frames =
                        (tail.trailing_silence * sr_a as f64).round() as usize;
                    let audible_a = total_a.saturating_sub(trailing_frames);
                    let lead_frames = (head.first_audible * sr_b as f64).round() as usize;
                    let start_b = lead_frames.min(total_b.saturating_sub(1));
                    let available_b = total_b.saturating_sub(start_b);
                    let overlap_secs = 8.0f64
                        .min(audible_a as f64 / sr_a as f64)
                        .min(available_b as f64 / sr_b as f64);
                    if overlap_secs < 2.0 {
                        return Err("too short".into());
                    }
                    let frames_a = (overlap_secs * sr_a as f64).floor() as usize;
                    let frames_b = (overlap_secs * sr_b as f64).ceil() as usize;
                    let start_a = audible_a.saturating_sub(frames_a);
                    let a = decode_segment(a_path, start_a, frames_a)?;
                    let b = decode_segment(b_path, start_b, frames_b)?;
                    Ok((a, b, sr_a, sr_b, overlap_secs))
                };
                let Ok((a, b, sr_a, sr_b, overlap_secs)) = run() else {
                    return PairSim {
                        row: format!("SIM\t{name_a} -> {name_b}\tERROR\t"),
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
                        base_failed: true,
                    };
                };
                let match_db = loudness_match_db(tail, head, 0.0, 0.0);
                let mix = Some(TransitionMix {
                    match_db,
                    vocal_duck_db: super::automix::VOCAL_DUCK_MAX_DB,
                });
                let sample_at = |frames: &[(f32, f32)], sr: u32, secs: f64, ch: usize| -> f64 {
                    let pos = secs * sr as f64;
                    let idx = (pos.floor() as usize).min(frames.len().saturating_sub(1));
                    let frac = (pos - idx as f64).clamp(0.0, 1.0) as f32;
                    let next = (idx + 1).min(frames.len().saturating_sub(1));
                    let pick = |frame: (f32, f32)| if ch == 0 { frame.0 } else { frame.1 } as f64;
                    pick(frames[idx]) * (1.0 - frac as f64) + pick(frames[next]) * frac as f64
                };
                // 统一到两者较高的采样率做线性重采样，保证不同采样率曲目也按同一时间轴叠加。
                let sim_rate = sr_a.max(sr_b);
                let len = (overlap_secs * sim_rate as f64).floor() as usize;
                let mut base_peak = 0.0f32;
                let mut new_peak = 0.0f32;
                let mut base_clips = 0usize;
                let mut new_clips = 0usize;
                let mut mixed = vec![Frame::ZERO; len];
                for (i, slot) in mixed.iter_mut().enumerate() {
                    let secs = i as f64 / sim_rate as f64;
                    let progress = secs / overlap_secs;
                    let (fa, fb) = equal_power_gains(progress);
                    let (ea, eb) = transition_extra_db(progress, 0.0, 0.0, mix, 1.0);
                    let ga_new = fa as f64 * 10f64.powf(ea / 20.0);
                    let gb_new = fb as f64 * 10f64.powf(eb / 20.0);
                    let mut mixed_frame = Frame::ZERO;
                    for ch in 0..2 {
                        let sa = sample_at(&a, sr_a, secs, ch);
                        let sb = sample_at(&b, sr_b, secs, ch);
                        let base = sa * fa as f64 + sb * fb as f64;
                        let mix_new = (sa * ga_new + sb * gb_new) as f32;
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
                    *slot = mixed_frame;
                }
                // 按音频线程真实路径过一遍主轨前瞻限幅器，统计限幅后的峰值、削波与中点窗口衰减。
                let mut limited = mixed.clone();
                let (limiter_min_gain, limiter_active_frames) =
                    simulate_transition_limiter(sim_rate as f64, &mut limited);
                let mut post_peak = 0.0f32;
                let mut post_clips = 0usize;
                for frame in &limited {
                    post_peak = post_peak.max(frame.left.abs().max(frame.right.abs()));
                    if frame.left.abs() > 1.0 || frame.right.abs() > 1.0 {
                        post_clips += 1;
                    }
                }
                let rms_window = |frames: &[Frame], range: std::ops::Range<usize>| -> f64 {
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
                let half_window = ((0.25 * sim_rate as f64).round() as usize).min(len / 2);
                let mid_range = mid.saturating_sub(half_window)..(mid + half_window).min(len);
                let mid_reduction_db = db(
                    rms_window(&limited, mid_range.clone())
                        / rms_window(&mixed, mid_range).max(1e-12),
                );
                let (fa, fb) = equal_power_gains(0.5);
                let (ea, eb) = transition_extra_db(0.5, 0.0, 0.0, mix, 1.0);
                let before = db(
                    (tail.rms as f64 * fa as f64) / (head.rms as f64 * fb as f64).max(1e-12),
                );
                let after = db(
                    (tail.rms as f64 * fa as f64 * 10f64.powf(ea / 20.0))
                        / (head.rms as f64 * fb as f64 * 10f64.powf(eb / 20.0)).max(1e-12),
                );
                // 每 16ms 控制步的最大增益变化（dB），检查过渡增益曲线没有台阶/跳变。
                let tick = 0.016f64;
                let steps = ((overlap_secs / tick).ceil() as usize).max(1);
                let mut max_tick_step = 0.0f64;
                let mut prev_ga = 0.0f64;
                let mut prev_gb = f64::NEG_INFINITY;
                for step in 0..=steps {
                    let progress = (step as f64 * tick / overlap_secs).clamp(0.0, 1.0);
                    let (fa, fb) = equal_power_gains(progress);
                    let (ea, eb) = transition_extra_db(progress, 0.0, 0.0, mix, 1.0);
                    let ga = db(fa as f64) + ea;
                    let gb = db(fb as f64) + eb;
                    // 只统计可听电平（高于 -30 dB）的相邻控制步变化；从静音淡入的起始几毫秒
                    // 在 dB 上必然变化很快，但绝对幅度可忽略，不代表可闻的音量台阶。
                    if step > 0 {
                        if ga > -30.0 && prev_ga > -30.0 {
                            max_tick_step = max_tick_step.max((ga - prev_ga).abs());
                        }
                        if gb > -30.0 && prev_gb > -30.0 {
                            max_tick_step = max_tick_step.max((gb - prev_gb).abs());
                        }
                    }
                    prev_ga = ga;
                    prev_gb = gb;
                }
                PairSim {
                    row: format!(
                        "SIM\t{name_a} -> {name_b}\tbase_peak={base_peak:.3}\tnew_peak={new_peak:.3}\tpost_peak={post_peak:.3}\tbase_clips={base_clips}\tnew_clips={new_clips}\tpost_clips={post_clips}\tlimiter_min_gain={limiter_min_gain:.3}\tlimiter_active={:.2}%\tmid_reduction={mid_reduction_db:+.2}dB\timb_before={before:+.2}dB\timb_after={after:+.2}dB\tmax_tick_step={max_tick_step:.3}dB\tmatch={match_db:+.2}dB\ta_tail={:.2}s\tb_lead={:.2}s",
                        limiter_active_frames as f64 / len.max(1) as f64 * 100.0,
                        tail.trailing_silence, head.first_audible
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
                    base_failed: false,
                }
            })
            .collect()
    });

    let mut ok = 0usize;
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
    let mut before_abs = Vec::new();
    let mut after_abs = Vec::new();
    for sim in &results {
        println!("{}", sim.row);
        if sim.base_failed {
            continue;
        }
        ok += 1;
        base_clips += sim.base_clips;
        new_clips += sim.new_clips;
        base_peak_max = base_peak_max.max(sim.base_peak);
        new_peak_max = new_peak_max.max(sim.new_peak);
        post_peak_max = post_peak_max.max(sim.post_peak);
        post_clips += sim.post_clips;
        limiter_min_gain = limiter_min_gain.min(sim.limiter_min_gain);
        limiter_active_frames += sim.limiter_active_frames;
        total_frames += sim.total_frames;
        mid_reductions.push(sim.mid_reduction_db);
        max_step = max_step.max(sim.max_tick_step);
        before_abs.push(sim.imbalance_before.abs());
        after_abs.push(sim.imbalance_after.abs());
    }
    before_abs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    after_abs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    mid_reductions.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let median = |v: &[f64]| v.get(v.len() / 2).copied().unwrap_or(0.0);
    let worst_mid = mid_reductions
        .first()
        .copied()
        .unwrap_or(0.0)
        .min(mid_reductions.last().copied().unwrap_or(0.0));
    println!(
        "SIM_SUMMARY\tok={ok}/{}\tbase_clipped_samples={base_clips}\tnew_clipped_samples={new_clips}\tpost_limiter_clipped_samples={post_clips}\tbase_peak_max={base_peak_max:.3}\tnew_peak_max={new_peak_max:.3}\tpost_limiter_peak_max={post_peak_max:.3}\tlimiter_min_gain={limiter_min_gain:.3}\tlimiter_active={:.2}%\tmedian_mid_window_reduction={:+.2}dB\tworst_mid_window_reduction={worst_mid:+.2}dB\tmedian_abs_mid_imbalance_before={:.2}dB\tmedian_abs_mid_imbalance_after={:.2}dB\tmax_tick_step={max_step:.3}dB",
        results.len(),
        limiter_active_frames as f64 / total_frames.max(1) as f64 * 100.0,
        median(&mid_reductions),
        median(&before_abs),
        median(&after_abs)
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
        // 2-1 现已改为仅拍点对齐、不变速（rate_b = 1.0），rate 仅作为两首速度接近度的诊断信息。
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
