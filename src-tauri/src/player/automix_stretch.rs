//! AutoMix 锁调时间拉伸（WSOLA）独立 DSP 与离线质量评测基础。
//!
//! 目标：在不改变音高（锁调）的前提下按倍率 `speed` 拉伸/压缩时长：
//! - `speed = 1.0`：原样返回；
//! - `speed > 1.0`：输出更短（播放更快，BPM 提升为 `原 BPM * speed`）；
//! - `speed < 1.0`：输出更长（播放更慢，BPM 降低为 `原 BPM * speed`）。
//!
//! 算法采用波形相似重叠相加（WSOLA）：
//! 1. 固定约 40 ms 汉宁窗、50% 重叠输出跳距；
//! 2. 每个输出块按 `output_start * speed` 得到名义输入位置，在 ±10 ms 内用立体声
//!    归一化互相关搜索与上一块自然延续最相似的输入片段（粗搜 + 局部细搜）；
//! 3. 首块前半段直通、之后双窗权重和恒为 1，避免开头淡入；尾部做 10 ms 余弦收尾。
//!
//! 当前为第 1 阶段独立模块：只在测试构建下参与离线质量评测，尚未接入 Kira 播放解码器；
//! 真正的实时播放还需在阶段 2 增加流式 `Decoder` 包装与播放时间轴/seek/切换映射。
#![cfg_attr(not(test), allow(dead_code))]

use kira::Frame;

/// WSOLA 分析/合成窗长（秒）。40 ms 在 44.1/48 kHz 下约 1764/1920 帧，
/// 足以容纳 60 Hz 以上的低频周期，同时把瞬态涂抹控制在可接受范围。
pub(crate) const WSOLA_WINDOW_SECS: f64 = 0.040;
/// 每块在名义输入位置两侧的最大相似片段搜索范围（秒）。
pub(crate) const WSOLA_SEARCH_SECS: f64 = 0.010;
/// WSOLA 搜索粗步长（帧）：先按 4 帧步进粗搜，再在最优附近逐帧细化。
const WSOLA_COARSE_STEP: usize = 4;
/// 可接受的拉伸速度范围（覆盖后续规划器 ±6% 乃至更宽的实验档位）。
pub(crate) const MIN_STRETCH_SPEED: f64 = 0.5;
pub(crate) const MAX_STRETCH_SPEED: f64 = 2.0;
/// 锁调变速用于节拍对齐时默认允许的最大速度偏差（±6%）。
pub(crate) const MAX_LOCKED_TEMPO_SYNC_DEVIATION: f64 = 0.06;
/// 尾部淡出长度（秒），防止压缩/拉伸尾部截断产生爆音。
const TAIL_FADE_SECS: f64 = 0.010;
const ENERGY_EPSILON: f64 = 1e-12;
const MIN_ANALYSIS_SAMPLE_RATE: u32 = 8_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TimeStretchError {
    /// 采样率过低（< 8 kHz）或为 0，无法建立有效 WSOLA 窗。
    InvalidSampleRate,
    /// 速度为 NaN/无穷/非正，或超出 `[MIN_STRETCH_SPEED, MAX_STRETCH_SPEED]`。
    InvalidSpeed,
    /// 输入短于一个 WSOLA 窗，无法执行非原速拉伸（原速直通不受影响）。
    BufferTooShort,
}

/// 给定输入帧数与速度倍率，计算锁调拉伸后的输出帧数（四舍五入，至少 1 帧）。
pub(crate) fn stretched_frame_count(input_frames: usize, speed: f64) -> usize {
    if input_frames == 0 || !speed.is_finite() || speed <= 0.0 {
        return 0;
    }
    ((input_frames as f64) / speed)
        .round()
        .max(1.0)
        .min(usize::MAX as f64) as usize
}

/// 输出帧位置映射回顾始输入帧位置（浮点）：`source = output * speed`。
/// 阶段 2 的播放器适配层将用同一映射换算进度、seek 与曲目时长。
pub(crate) fn source_frame_for_output(output_frame: usize, speed: f64) -> f64 {
    output_frame as f64 * speed
}

/// 首块前半段直通（权重 1）、首块后半段与后续块使用周期性汉宁窗（半窗跳距下
/// 相邻两块权重和恒为 1），从而避免开头淡入与交叉点幅度凹陷。
fn hann_window(window: usize) -> Vec<f32> {
    let mut hann = Vec::with_capacity(window);
    for n in 0..window {
        let phase = 2.0 * std::f64::consts::PI * (n as f64) / (window as f64);
        hann.push((0.5 - 0.5 * phase.cos()) as f32);
    }
    hann
}

/// 在 `[nominal - search, nominal + search]` 内以粗到细两级搜索与模板最相似的输入块起始位置。
/// 相关度按候选块能量归一化，使用双声道点积，保证左右声道共享同一偏移、不破坏声像。
fn search_best_block(
    input: &[Frame],
    template_start: usize,
    available: usize,
    nominal_clamped: usize,
    max_start: usize,
    search: isize,
    search_step: usize,
) -> usize {
    let template_energy: f64 = input[template_start..template_start + available]
        .iter()
        .map(|frame| {
            f64::from(frame.left) * f64::from(frame.left)
                + f64::from(frame.right) * f64::from(frame.right)
        })
        .sum();
    let tie_epsilon = 1e-9 * (template_energy + ENERGY_EPSILON);
    let evaluate = |delta: isize| -> f64 {
        let candidate = (nominal_clamped as isize + delta).clamp(0, max_start as isize) as usize;
        let mut dot = 0.0f64;
        let mut energy = 0.0f64;
        for offset in 0..available {
            let target = input[template_start + offset];
            let sample = input[candidate + offset];
            let tl = f64::from(target.left);
            let tr = f64::from(target.right);
            let cl = f64::from(sample.left);
            let cr = f64::from(sample.right);
            dot += tl * cl + tr * cr;
            energy += cl * cl + cr * cr;
        }
        dot / (energy + ENERGY_EPSILON).sqrt()
    };

    let mut best_delta = 0isize;
    let mut best_score = evaluate(0);
    let coarse_step = search_step.max(1) as isize;
    let mut delta = -search;
    while delta <= search {
        // 0 已作为初始候选评估过，避免重复计算。
        if delta != 0 {
            let score = evaluate(delta);
            if score > best_score + tie_epsilon {
                best_score = score;
                best_delta = delta;
            }
        }
        delta += coarse_step;
    }
    // 在粗搜最优附近 ±(步长-1) 逐帧细化。
    let refine_radius = coarse_step - 1;
    let mut refine = (best_delta - refine_radius).max(-search);
    let refine_end = (best_delta + refine_radius).min(search);
    while refine <= refine_end {
        if refine != best_delta {
            let score = evaluate(refine);
            if score > best_score + tie_epsilon {
                best_score = score;
                best_delta = refine;
            }
        }
        refine += 1;
    }
    (nominal_clamped as isize + best_delta).clamp(0, max_start as isize) as usize
}

/// 立体声 WSOLA 锁调时间拉伸（离线整段实现）。
///
/// - `speed = 1.0`：直接返回输入副本（零处理、零延迟）；
/// - `speed > 1.0`：加速并缩短输出；`speed < 1.0`：减速并延长输出；音高保持不变；
/// - 输出长度由 `stretched_frame_count(input.len(), speed)` 决定，尾部 10 ms 淡出；
/// - 对空输入返回空；非原速拉伸输入短于一个 WSOLA 窗时返回 `BufferTooShort`。
pub(crate) fn wsola_stretch_stereo(
    input: &[Frame],
    sample_rate: u32,
    speed: f64,
) -> Result<Vec<Frame>, TimeStretchError> {
    if sample_rate < MIN_ANALYSIS_SAMPLE_RATE {
        return Err(TimeStretchError::InvalidSampleRate);
    }
    if !speed.is_finite() || !(MIN_STRETCH_SPEED..=MAX_STRETCH_SPEED).contains(&speed) {
        return Err(TimeStretchError::InvalidSpeed);
    }
    if (speed - 1.0).abs() <= 1e-9 {
        return Ok(input.to_vec());
    }
    if input.is_empty() {
        return Ok(Vec::new());
    }
    let mut window = ((sample_rate as f64) * WSOLA_WINDOW_SECS).round() as usize;
    window = window.max(128);
    if !window.is_multiple_of(2) {
        window += 1;
    }
    let hop = window / 2;
    let input_len = input.len();
    if input_len < window {
        return Err(TimeStretchError::BufferTooShort);
    }
    let search = ((sample_rate as f64) * WSOLA_SEARCH_SECS).round().max(2.0) as isize;
    let output_len = stretched_frame_count(input_len, speed);
    let hann = hann_window(window);
    let mut output = vec![Frame::ZERO; output_len];

    let mut out_start = 0usize;
    let mut previous_input = 0isize;
    let mut block_index = 0usize;
    while out_start < output_len {
        let nominal = (out_start as f64 * speed).round() as isize;
        if nominal >= input_len as isize {
            break;
        }
        let nominal_clamped = nominal.clamp(0, input_len.saturating_sub(1) as isize) as usize;
        let chosen = if block_index == 0 {
            0
        } else {
            let template_start = previous_input + hop as isize;
            if template_start < 0 || template_start as usize + hop > input_len {
                // 靠近输入尾部，自然延续模板已不足半个窗，直接按名义位置合成，
                // 尾部由窗函数与末尾淡出收束。
                nominal_clamped.min(input_len.saturating_sub(1))
            } else {
                let template_start = template_start as usize;
                let available = window.min(input_len - template_start);
                let max_start = input_len.saturating_sub(available);
                search_best_block(
                    input,
                    template_start,
                    available,
                    nominal_clamped.min(max_start),
                    max_start,
                    search,
                    WSOLA_COARSE_STEP,
                )
            }
        };

        for (offset, window_weight) in hann.iter().copied().enumerate() {
            let out_index = out_start + offset;
            if out_index >= output_len {
                break;
            }
            let source_index = chosen as isize + offset as isize;
            let source = if source_index >= 0 && (source_index as usize) < input_len {
                input[source_index as usize]
            } else {
                Frame::ZERO
            };
            // 首块前半段直通（避免开头淡入）；其余所有位置使用周期性汉宁窗，
            // 50% 跳距下相邻两块权重和恒为 1。
            let weight = if block_index == 0 && offset < hop {
                1.0
            } else {
                window_weight
            };
            if weight > 0.0 {
                let target = &mut output[out_index];
                target.left += source.left * weight;
                target.right += source.right * weight;
            }
        }
        previous_input = chosen as isize;
        block_index = block_index.saturating_add(1);
        out_start = out_start.saturating_add(hop);
    }

    // 末尾 10 ms 余弦淡出：当压缩比 < 1 时最后输出可能截在窗中段，避免突然截断爆音。
    let fade = ((sample_rate as f64 * TAIL_FADE_SECS).round() as usize)
        .min(hop)
        .min(output_len);
    if fade > 0 {
        for step in 0..fade {
            let index = output_len - fade + step;
            let phase = std::f64::consts::PI * (step as f64 + 1.0) / (fade as f64 + 1.0);
            let gain = (0.5 + 0.5 * phase.cos()) as f32;
            output[index].left *= gain;
            output[index].right *= gain;
        }
    }
    Ok(output)
}

/// 锁调节拍对齐规划：给定锚点曲目 A 与待接曲目 B 的 BPM，计算 B 需要采用的
/// 播放速度倍率（B 变为 A 的速度族；>1 加速、<1 减速），速度保持在 `1 ± max_deviation` 内；
/// 八度/半速关系（如 80 与 160）返回 `Some(1.0)`，不通过变速硬拉八度。
///
/// 该函数为阶段 2 规划器/解码器接入准备的纯函数：本阶段尚未改变实际播放速度。
pub(crate) fn locked_tempo_sync_speed(a_bpm: f64, b_bpm: f64, max_deviation: f64) -> Option<f64> {
    if !a_bpm.is_finite()
        || !b_bpm.is_finite()
        || a_bpm <= 0.0
        || b_bpm <= 0.0
        || !max_deviation.is_finite()
        || max_deviation < 0.0
    {
        return None;
    }
    let mut best: Option<f64> = None;
    for octave_shift in [-1i32, 0, 1] {
        let target_bpm = a_bpm * 2.0f64.powi(octave_shift);
        let speed = target_bpm / b_bpm;
        if !speed.is_finite() || speed <= 0.0 {
            continue;
        }
        let deviation = (speed - 1.0).abs();
        if deviation > max_deviation + 1e-12 {
            continue;
        }
        if best.is_none_or(|current: f64| deviation < (current - 1.0).abs() - 1e-12) {
            best = Some(speed);
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    const RATE: u32 = 44_100;

    fn stereo_sines(left_hz: f64, right_hz: f64, secs: f64, rate: u32) -> Vec<Frame> {
        let len = (secs * rate as f64) as usize;
        (0..len)
            .map(|index| {
                let t = index as f64 / rate as f64;
                Frame::new(
                    (0.35 * (2.0 * PI * left_hz * t).sin()) as f32,
                    (0.35 * (2.0 * PI * right_hz * t).sin()) as f32,
                )
            })
            .collect()
    }

    fn interior(samples: &[Frame], skip_secs: f64, rate: u32) -> &[Frame] {
        let skip = ((skip_secs * rate as f64) as usize).min(samples.len());
        let end = samples.len().saturating_sub(skip).max(skip);
        &samples[skip..end]
    }

    fn channel_goertzel_power(samples: &[Frame], rate: u32, frequency: f64, left: bool) -> f64 {
        let len = samples.len();
        if len == 0 {
            return 0.0;
        }
        let omega = 2.0 * PI * frequency / rate as f64;
        let coeff = 2.0 * omega.cos();
        let (mut s1, mut s2) = (0.0f64, 0.0f64);
        for (index, frame) in samples.iter().enumerate() {
            let raw = if left {
                f64::from(frame.left)
            } else {
                f64::from(frame.right)
            };
            // 周期性汉宁窗抑制频谱泄漏，便于比较“原音高”与“重采样后的错误音高”能量。
            let phase = 2.0 * PI * index as f64 / len as f64;
            let window = 0.5 - 0.5 * phase.cos();
            let s0 = raw * window + coeff * s1 - s2;
            s2 = s1;
            s1 = s0;
        }
        s1 * s1 + s2 * s2 - coeff * s1 * s2
    }

    fn dominant_frequency_near(
        samples: &[Frame],
        rate: u32,
        center_hz: f64,
        range_hz: f64,
        step_hz: f64,
        left: bool,
    ) -> f64 {
        let mut best_hz = center_hz;
        let mut best_power = f64::NEG_INFINITY;
        let mut offset = -range_hz;
        while offset <= range_hz + 1e-9 {
            let hz = center_hz + offset;
            let power = channel_goertzel_power(samples, rate, hz, left);
            if power > best_power {
                best_power = power;
                best_hz = hz;
            }
            offset += step_hz;
        }
        best_hz
    }

    fn stereo_rms(samples: &[Frame]) -> f64 {
        if samples.is_empty() {
            return 0.0;
        }
        let energy: f64 = samples
            .iter()
            .map(|frame| 0.5 * (f64::from(frame.left).powi(2) + f64::from(frame.right).powi(2)))
            .sum();
        (energy / samples.len() as f64).sqrt()
    }

    fn assert_clean(samples: &[Frame]) {
        for (index, frame) in samples.iter().enumerate() {
            assert!(
                frame.left.is_finite() && frame.right.is_finite(),
                "non-finite sample at {index}: {frame:?}"
            );
        }
    }

    fn click_track(secs: f64, rate: u32) -> (Vec<Frame>, Vec<f64>) {
        let len = (secs * rate as f64) as usize;
        let mut samples = vec![Frame::ZERO; len];
        let mut click_times = Vec::new();
        // 低音量正弦铺底，避免把与静音的互相关当成有效匹配。
        for (index, frame) in samples.iter_mut().enumerate() {
            let t = index as f64 / rate as f64;
            let bed = (0.03 * (2.0 * PI * 110.0 * t).sin()) as f32;
            frame.left = bed;
            frame.right = bed;
        }
        let click_len = (0.010 * rate as f64) as usize;
        let mut click_time = 0.35;
        while click_time + 0.02 < secs {
            click_times.push(click_time);
            let start = (click_time * rate as f64).round() as usize;
            for offset in 0..click_len {
                let index = start + offset;
                if index >= len {
                    break;
                }
                let elapsed = offset as f64 / rate as f64;
                let envelope = (-elapsed * 420.0).exp();
                let burst = (0.8 * envelope * (2.0 * PI * 1_800.0 * elapsed).sin()) as f32;
                samples[index].left += burst;
                samples[index].right += burst;
            }
            click_time += 0.5;
        }
        (samples, click_times)
    }

    /// 包络峰值检测：整流后做 4 ms 滑动平均，返回高于阈值且相互间隔 >0.2s 的峰值时刻。
    fn detect_onsets(samples: &[Frame], rate: u32) -> Vec<f64> {
        let window = ((0.004 * rate as f64) as usize).max(1);
        let mut envelope = Vec::with_capacity(samples.len());
        let mut sum = 0.0f64;
        let mut ring = vec![0.0f64; window];
        for (index, frame) in samples.iter().enumerate() {
            let level = f64::from(frame.left.abs().max(frame.right.abs()));
            sum += level - ring[index % window];
            ring[index % window] = level;
            envelope.push(sum / window as f64);
        }
        let peak = envelope.iter().copied().fold(0.0f64, f64::max);
        let threshold = peak * 0.18;
        let min_gap = (0.2 * rate as f64) as usize;
        let mut onsets = Vec::new();
        let mut last_onset: Option<usize> = None;
        let mut index = 1usize;
        while index + 1 < envelope.len() {
            if envelope[index] >= threshold
                && envelope[index] >= envelope[index - 1]
                && envelope[index] > envelope[index + 1]
                && last_onset.is_none_or(|last| index >= last + min_gap)
            {
                onsets.push(index as f64 / rate as f64);
                last_onset = Some(index);
            }
            index += 1;
        }
        onsets
    }

    #[test]
    fn identity_speed_returns_input_unchanged() {
        let input = stereo_sines(440.0, 660.0, 0.2, RATE);
        let output = wsola_stretch_stereo(&input, RATE, 1.0).expect("identity");
        assert_eq!(output, input);
        assert_eq!(
            wsola_stretch_stereo(&[], RATE, 1.0).expect("identity empty"),
            Vec::<Frame>::new()
        );
    }

    #[test]
    fn rejects_invalid_rate_speed_and_short_buffers() {
        let input = stereo_sines(440.0, 440.0, 0.2, RATE);
        assert_eq!(
            wsola_stretch_stereo(&input, 0, 1.05),
            Err(TimeStretchError::InvalidSampleRate)
        );
        assert_eq!(
            wsola_stretch_stereo(&input, 4_000, 1.05),
            Err(TimeStretchError::InvalidSampleRate)
        );
        for speed in [f64::NAN, f64::INFINITY, 0.0, -1.0, 0.49, 2.01] {
            assert_eq!(
                wsola_stretch_stereo(&input, RATE, speed),
                Err(TimeStretchError::InvalidSpeed),
                "speed {speed}"
            );
        }
        let short = vec![Frame::ZERO; 256];
        assert_eq!(
            wsola_stretch_stereo(&short, RATE, 1.03),
            Err(TimeStretchError::BufferTooShort)
        );
        // 原速直通不受“短缓冲”限制；空输入在非原速下返回空。
        assert_eq!(
            wsola_stretch_stereo(&short, RATE, 1.0).expect("identity short"),
            short
        );
        assert_eq!(
            wsola_stretch_stereo(&[], RATE, 1.03).expect("empty"),
            Vec::<Frame>::new()
        );
    }

    #[test]
    fn preserves_pitch_stereo_image_duration_and_level() {
        let input = stereo_sines(440.0, 660.0, 3.0, RATE);
        let input_rms = stereo_rms(interior(&input, 0.1, RATE));
        // 输出→输入时间映射与帧数换算（阶段 2 播放器时间轴使用同一公式）。
        assert!((source_frame_for_output(1_000, 1.06) - 1_060.0).abs() < 1e-9);
        assert_eq!(stretched_frame_count(0, 1.01), 0);
        assert_eq!(stretched_frame_count(100, 1.0), 100);
        assert_eq!(stretched_frame_count(100, 1.06), 94);
        assert_eq!(stretched_frame_count(100, 0.94), 106);
        let mut worst_level_db = 0.0f64;
        let mut worst_peak_error = 0.0f64;
        for speed in [1.06, 1.03, 0.97, 0.94] {
            let output = wsola_stretch_stereo(&input, RATE, speed).expect("stretched");
            assert_clean(&output);
            let expected_len = ((input.len() as f64) / speed).round() as usize;
            assert!(
                output.len().abs_diff(expected_len) <= 1,
                "speed {speed}: len {} expected {expected_len}",
                output.len()
            );
            let body = interior(&output, 0.1, RATE);
            // 锁调：左右声道各自峰值仍在原音高附近（不会像重采样那样变成 440*speed）。
            let left_peak = dominant_frequency_near(body, RATE, 440.0, 6.0, 0.25, true);
            let right_peak = dominant_frequency_near(body, RATE, 660.0, 6.0, 0.25, false);
            assert!(
                (left_peak - 440.0).abs() <= 1.0,
                "speed {speed}: left peak {left_peak}Hz"
            );
            assert!(
                (right_peak - 660.0).abs() <= 1.0,
                "speed {speed}: right peak {right_peak}Hz"
            );
            // 原音高处能量显著高于“重采样错误音高”处（>15 dB），确认不是变调变速。
            let wrong_left = 440.0 * speed;
            let expected_power = channel_goertzel_power(body, RATE, 440.0, true);
            let wrong_power = channel_goertzel_power(body, RATE, wrong_left, true);
            assert!(
                expected_power > wrong_power * 30.0,
                "speed {speed}: expected {expected_power:.2e} wrong {wrong_power:.2e}"
            );
            // 音量不塌陷/不膨胀（±1.5 dB），左右声道均无中途丢失。
            let output_rms = stereo_rms(body);
            let level_db = 20.0 * (output_rms / input_rms).log10();
            assert!(
                level_db.abs() <= 1.5,
                "speed {speed}: level delta {level_db:.2}dB (in {input_rms:.4} out {output_rms:.4})"
            );
            worst_level_db = worst_level_db.max(level_db.abs());
            worst_peak_error = worst_peak_error
                .max((left_peak - 440.0).abs())
                .max((right_peak - 660.0).abs());
            eprintln!(
                "stretch speed={speed:.2} len={} left_peak={left_peak:.2}Hz right_peak={right_peak:.2}Hz level={level_db:+.2}dB",
                output.len()
            );
            let right_energy: f64 = body
                .iter()
                .map(|frame| f64::from(frame.right).powi(2))
                .sum();
            assert!(right_energy > 0.0, "speed {speed}: right channel lost");
        }
        eprintln!(
            "stretch summary worst_peak_error={worst_peak_error:.3}Hz worst_level_delta={worst_level_db:.3}dB"
        );
        // 48 kHz 同样成立（不同窗长/搜索半径）。
        let input_48k = stereo_sines(440.0, 660.0, 1.5, 48_000);
        let output_48k = wsola_stretch_stereo(&input_48k, 48_000, 1.04).expect("48k");
        let body_48k = interior(&output_48k, 0.1, 48_000);
        let peak_48k = dominant_frequency_near(body_48k, 48_000, 440.0, 6.0, 0.25, true);
        assert!((peak_48k - 440.0).abs() <= 1.0, "48k peak {peak_48k}");
    }

    #[test]
    fn preserves_transient_timing_for_faster_and_slower_playback() {
        for speed in [1.03, 0.97] {
            let (input, click_times) = click_track(6.0, RATE);
            let output = wsola_stretch_stereo(&input, RATE, speed).expect("click stretch");
            assert_clean(&output);
            let onsets = detect_onsets(&output, RATE);
            assert_eq!(
                onsets.len(),
                click_times.len(),
                "speed {speed}: detected {} onsets vs {} clicks: {onsets:?}",
                onsets.len(),
                click_times.len()
            );
            let mut abs_errors = Vec::new();
            for (click_time, onset) in click_times.iter().zip(onsets.iter()) {
                let expected = click_time / speed;
                let error = onset - expected;
                assert!(
                    error.abs() < 0.040,
                    "speed {speed}: click at {click_time:.3}s -> {onset:.3}s expected {expected:.3}s"
                );
                abs_errors.push(error.abs());
            }
            let mean_error = abs_errors.iter().sum::<f64>() / abs_errors.len() as f64;
            let max_error = abs_errors.iter().copied().fold(0.0f64, f64::max);
            let input_peak = input
                .iter()
                .map(|frame| f64::from(frame.left.abs().max(frame.right.abs())))
                .fold(0.0f64, f64::max);
            let output_peak = output
                .iter()
                .map(|frame| f64::from(frame.left.abs().max(frame.right.abs())))
                .fold(0.0f64, f64::max);
            let peak_ratio = output_peak / input_peak;
            eprintln!(
                "transient speed={speed:.2} clicks={} mean_error={:.2}ms max_error={:.2}ms peak_ratio={peak_ratio:.3}",
                onsets.len(),
                mean_error * 1000.0,
                max_error * 1000.0
            );
            // 瞬态不被抹平/削顶：主峰幅度保持在输入的 ±1.5 dB 左右。
            assert!(
                (0.75..=1.20).contains(&peak_ratio),
                "speed {speed}: peak ratio {peak_ratio:.3}"
            );
            assert!(
                mean_error < 0.016,
                "speed {speed}: mean onset error {mean_error:.4}s"
            );
        }
    }

    #[test]
    fn preserves_stereo_interchannel_phase_relation() {
        // 左右声道同频但固定相差 60°：WSOLA 必须让两声道共享同一时间偏移，
        // 拉伸后左右互相关应仍接近 cos(60°)=0.5，声像不被拉宽/收缩。
        let phase = PI / 3.0;
        let input: Vec<Frame> = (0..(2.0 * RATE as f64) as usize)
            .map(|index| {
                let t = index as f64 / RATE as f64;
                let left = 0.35 * (2.0 * PI * 440.0 * t).sin();
                let right = 0.35 * (2.0 * PI * 440.0 * t + phase).sin();
                Frame::new(left as f32, right as f32)
            })
            .collect();
        let output = wsola_stretch_stereo(&input, RATE, 1.05).expect("stretch");
        let body = interior(&output, 0.1, RATE);
        let mut dot = 0.0f64;
        let mut ll = 0.0f64;
        let mut rr = 0.0f64;
        for frame in body {
            let left = f64::from(frame.left);
            let right = f64::from(frame.right);
            dot += left * right;
            ll += left * left;
            rr += right * right;
        }
        let correlation = dot / (ll * rr).sqrt();
        let expected = phase.cos();
        eprintln!("stereo correlation={correlation:.4} expected={expected:.4}");
        assert!(
            (correlation - expected).abs() < 0.06,
            "correlation {correlation:.4} expected {expected:.4}"
        );
        assert_clean(&output);
    }

    #[test]
    fn locked_tempo_sync_speed_matches_gate_and_rejects_wide_pairs() {
        let close = locked_tempo_sync_speed(128.0, 126.0, MAX_LOCKED_TEMPO_SYNC_DEVIATION)
            .expect("inside 6%");
        assert!((close - 128.0 / 126.0).abs() < 1e-12);
        let reverse = locked_tempo_sync_speed(126.0, 128.0, MAX_LOCKED_TEMPO_SYNC_DEVIATION)
            .expect("reverse");
        assert!((reverse - 126.0 / 128.0).abs() < 1e-12);
        // 80 与 160 为八度/半速关系：拍点本就可对齐，不通过 0.5×/2× 变速硬拉。
        assert_eq!(
            locked_tempo_sync_speed(80.0, 160.0, MAX_LOCKED_TEMPO_SYNC_DEVIATION),
            Some(1.0)
        );
        assert_eq!(
            locked_tempo_sync_speed(160.0, 80.0, MAX_LOCKED_TEMPO_SYNC_DEVIATION),
            Some(1.0)
        );
        // 128 与 140：需要 +9.375% 或 -8.57%，均超出 ±6% 安全门限。
        assert_eq!(
            locked_tempo_sync_speed(128.0, 140.0, MAX_LOCKED_TEMPO_SYNC_DEVIATION),
            None
        );
        // 门限边界：正好 6% 允许，略超 6% 拒绝。
        assert!(locked_tempo_sync_speed(106.0, 100.0, 0.06).is_some());
        assert!(locked_tempo_sync_speed(106.1, 100.0, 0.06).is_none());
        // 非法输入一律拒绝。
        for (a, b, max) in [
            (0.0, 120.0, 0.06),
            (120.0, -1.0, 0.06),
            (f64::NAN, 120.0, 0.06),
            (120.0, 120.0, f64::NAN),
            (120.0, 120.0, -0.01),
        ] {
            assert_eq!(locked_tempo_sync_speed(a, b, max), None, "{a}/{b}/{max}");
        }
    }
}
