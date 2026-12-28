//! AutoMix 过渡期主轨样本级前瞻峰值限幅器。
//!
//! 挂在 Kira 主轨效果链末端，仅在 AutoMix 双轨交叉过渡期间启用：
//! - 输入是主轨已混合好的最终信号（含用户音量、淡入淡出、ReplayGain 与低通滤波）；
//! - 音频固定延迟 5 ms，用这段前瞻窗口提前看到峰值并平滑压低增益，避免满刻度削波；
//! - 左右声道联动，避免单声道峰值导致声像偏移；
//! - 过渡结束或取消时缓慢释放回 1.0，不产生瞬时音量跳变；
//! - 正常单曲播放时禁用，仅保留固定 5 ms 延迟，不改变原始动态。
//!
//! 固定延迟始终存在于效果链中，因此启用/禁用限幅不会造成时间轴跳变。

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

use kira::effect::{Effect, EffectBuilder};
use kira::info::Info;
use kira::Frame;

/// 限幅输出上限（线性幅度），约 -0.18 dBFS，避让采样转换时的满刻度削波。
pub(crate) const LIMITER_CEILING: f32 = 0.98;
/// 前瞻延迟/窗口（毫秒）：峰值到达输出前留出的平滑压低时间。
const LOOKAHEAD_MS: f64 = 5.0;
/// 压低方向的时间常数（毫秒）：搭配 5 ms 前瞻可在峰值输出前基本完成压低。
const ATTACK_MS: f64 = 1.0;
/// 释放方向的时间常数（毫秒）：避免瞬态后音量快速回弹产生抽吸感。
const RELEASE_MS: f64 = 120.0;
/// 释放到距 1.0 不足该幅度时直接归位（约 0.009 dB），避免 f32 在 1.0 附近舍入停滞。
const GAIN_SNAP_EPSILON: f32 = 1e-3;

/// 控制限幅器启停的轻量句柄；可在任意线程调用，音频线程在下一个处理块读取。
#[derive(Debug, Clone)]
pub(crate) struct AutoMixLimiterHandle {
    enabled: Arc<AtomicBool>,
}

impl AutoMixLimiterHandle {
    pub(crate) fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Release);
    }
}

/// Kira 主轨效果构建器。
#[derive(Debug, Clone)]
pub(crate) struct AutoMixLimiterBuilder {
    ceiling: f32,
    lookahead_ms: f64,
    attack_ms: f64,
    release_ms: f64,
}

impl Default for AutoMixLimiterBuilder {
    fn default() -> Self {
        Self::new()
    }
}

impl AutoMixLimiterBuilder {
    pub(crate) fn new() -> Self {
        Self {
            ceiling: LIMITER_CEILING,
            lookahead_ms: LOOKAHEAD_MS,
            attack_ms: ATTACK_MS,
            release_ms: RELEASE_MS,
        }
    }

    #[cfg(test)]
    fn with_timing(ceiling: f32, lookahead_ms: f64, attack_ms: f64, release_ms: f64) -> Self {
        Self {
            ceiling,
            lookahead_ms,
            attack_ms,
            release_ms,
        }
    }
}

impl EffectBuilder for AutoMixLimiterBuilder {
    type Handle = AutoMixLimiterHandle;

    fn build(self) -> (Box<dyn Effect>, Self::Handle) {
        let enabled = Arc::new(AtomicBool::new(false));
        let effect = AutoMixLimiter::new(self, Arc::clone(&enabled));
        (Box::new(effect), AutoMixLimiterHandle { enabled })
    }
}

struct AutoMixLimiter {
    enabled: Arc<AtomicBool>,
    enabled_now: bool,
    ceiling: f32,
    lookahead_ms: f64,
    attack_ms: f64,
    release_ms: f64,
    sample_rate: f64,
    lookahead_frames: usize,
    /// 固定延迟线：保存最近 `lookahead_frames` 帧待输出音频。
    delay: Vec<Frame>,
    /// 与延迟线对齐的逐帧所需增益（`ceiling / peak`，无需限幅时为 1.0）。
    required_gain: Vec<f32>,
    write_pos: usize,
    gain: f32,
    attack_coeff: f32,
    release_coeff: f32,
    #[cfg(test)]
    min_gain_seen: f32,
    #[cfg(test)]
    active_frames: usize,
}

impl AutoMixLimiter {
    fn new(builder: AutoMixLimiterBuilder, enabled: Arc<AtomicBool>) -> Self {
        Self {
            enabled_now: enabled.load(Ordering::Acquire),
            enabled,
            ceiling: builder.ceiling.max(1e-4),
            lookahead_ms: builder.lookahead_ms.max(0.0),
            attack_ms: builder.attack_ms.max(0.01),
            release_ms: builder.release_ms.max(0.01),
            sample_rate: 0.0,
            lookahead_frames: 0,
            delay: Vec::new(),
            required_gain: Vec::new(),
            write_pos: 0,
            gain: 1.0,
            attack_coeff: 1.0,
            release_coeff: 1.0,
            #[cfg(test)]
            min_gain_seen: 1.0,
            #[cfg(test)]
            active_frames: 0,
        }
    }

    fn configure(&mut self, sample_rate: f64) {
        let sample_rate = if sample_rate.is_finite() && sample_rate > 0.0 {
            sample_rate
        } else {
            48_000.0
        };
        self.sample_rate = sample_rate;
        let frames = ((sample_rate * self.lookahead_ms / 1000.0).round() as usize).max(1);
        self.lookahead_frames = frames;
        self.delay = vec![Frame::ZERO; frames];
        self.required_gain = vec![1.0; frames];
        self.write_pos = 0;
        self.gain = 1.0;
        self.attack_coeff = smoothing_coeff(sample_rate, self.attack_ms);
        self.release_coeff = smoothing_coeff(sample_rate, self.release_ms);
        self.enabled_now = self.enabled.load(Ordering::Acquire);
    }

    fn ensure_configured(&mut self, dt: f64) {
        if self.sample_rate <= 0.0 {
            // 正常情况下 Kira 会先调用 init；兜底按每帧时长推算采样率。
            let rate = if dt.is_finite() && dt > 0.0 {
                1.0 / dt
            } else {
                48_000.0
            };
            self.configure(rate);
        }
    }

    /// 处理一个连续音频块（不分配内存；可被 Kira 音频线程反复调用）。
    fn process_samples(&mut self, input: &mut [Frame]) {
        if self.delay.is_empty() || self.delay.len() != self.required_gain.len() {
            return;
        }
        let delay_len = self.delay.len();
        for frame in input.iter_mut() {
            let incoming = *frame;
            let peak = incoming.left.abs().max(incoming.right.abs());
            let incoming_need = if peak.is_finite() && peak > self.ceiling {
                (self.ceiling / peak).clamp(0.0, 1.0)
            } else {
                1.0
            };

            // 当前槽位保存的是即将输出的旧帧（延迟 `delay_len` 帧）及其所需增益。
            let old_frame = self.delay[self.write_pos];
            let current_need = self.required_gain[self.write_pos];
            self.delay[self.write_pos] = incoming;
            self.required_gain[self.write_pos] = incoming_need;
            self.write_pos += 1;
            if self.write_pos == delay_len {
                self.write_pos = 0;
            }

            if self.enabled_now {
                // 前瞻窗口包含当前输出帧与此后将输出的 `delay_len` 帧。
                let mut window_min = current_need.min(incoming_need);
                for &need in &self.required_gain {
                    if need < window_min {
                        window_min = need;
                    }
                }
                if window_min < self.gain {
                    self.gain += (window_min - self.gain) * self.attack_coeff;
                } else {
                    self.gain += (window_min - self.gain) * self.release_coeff;
                }
                // 兜底钳制：无论平滑进度如何，当前输出帧都不得超过 ceiling。
                if self.gain > current_need {
                    self.gain = current_need;
                }
                self.gain = self.gain.clamp(0.0, 1.0);
            } else if self.gain < 1.0 {
                // 过渡结束后平滑释放；到位后精确回到 1.0，保证旁路透明。
                self.gain += (1.0 - self.gain) * self.release_coeff;
                if 1.0 - self.gain <= GAIN_SNAP_EPSILON {
                    self.gain = 1.0;
                }
            }

            #[cfg(test)]
            {
                self.min_gain_seen = self.min_gain_seen.min(self.gain);
                if self.gain < 0.999 {
                    self.active_frames += 1;
                }
            }

            *frame = Frame {
                left: old_frame.left * self.gain,
                right: old_frame.right * self.gain,
            };
        }
    }
}

#[cfg(test)]
pub(crate) fn simulate_transition_limiter(sample_rate: f64, samples: &mut [Frame]) -> (f32, usize) {
    let mut limiter = AutoMixLimiter::new(
        AutoMixLimiterBuilder::new(),
        Arc::new(AtomicBool::new(true)),
    );
    limiter.configure(sample_rate);
    limiter.enabled_now = true;
    limiter.process_samples(samples);
    (limiter.min_gain_seen, limiter.active_frames)
}

fn smoothing_coeff(sample_rate: f64, time_ms: f64) -> f32 {
    let time_samples = (sample_rate * time_ms / 1000.0).max(1.0);
    (1.0 - (-1.0 / time_samples).exp()) as f32
}

impl Effect for AutoMixLimiter {
    fn init(&mut self, sample_rate: u32, _internal_buffer_size: usize) {
        self.configure(sample_rate as f64);
    }

    fn on_change_sample_rate(&mut self, sample_rate: u32) {
        self.configure(sample_rate as f64);
    }

    fn on_start_processing(&mut self) {
        self.enabled_now = self.enabled.load(Ordering::Acquire);
    }

    fn process(&mut self, input: &mut [Frame], dt: f64, _info: &Info) {
        self.ensure_configured(dt);
        self.process_samples(input);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_limiter(sample_rate: u32) -> AutoMixLimiter {
        let mut limiter = AutoMixLimiter::new(
            AutoMixLimiterBuilder::new(),
            Arc::new(AtomicBool::new(false)),
        );
        limiter.configure(sample_rate as f64);
        limiter
    }

    fn process_in_blocks(limiter: &mut AutoMixLimiter, frames: &mut [Frame], block: usize) {
        for chunk in frames.chunks_mut(block) {
            limiter.process_samples(chunk);
        }
    }

    #[test]
    fn disabled_limiter_is_a_constant_delay_bypass() {
        let mut limiter = make_limiter(48_000);
        let input = vec![
            Frame {
                left: 0.25,
                right: -0.5,
            },
            Frame {
                left: 0.75,
                right: 0.125,
            },
            Frame {
                left: -0.9,
                right: 0.9,
            },
        ];
        let delay = limiter.lookahead_frames;
        let mut frames = vec![Frame::ZERO; delay + input.len()];
        frames[..input.len()].copy_from_slice(&input);
        limiter.process_samples(&mut frames);
        assert!(frames[..delay].iter().all(|frame| *frame == Frame::ZERO));
        assert_eq!(&frames[delay..delay + input.len()], input.as_slice());
    }

    #[test]
    fn enabled_limiter_caps_full_scale_peak_after_lookahead() {
        let mut limiter = make_limiter(48_000);
        limiter.enabled_now = true;
        let mut frames = vec![
            Frame {
                left: 1.2,
                right: -1.2
            };
            4096
        ];
        let delay = limiter.lookahead_frames;
        limiter.process_samples(&mut frames);

        assert!(
            frames[..delay].iter().all(|frame| *frame == Frame::ZERO),
            "延迟线预填充应为静音"
        );
        let peak = frames
            .iter()
            .flat_map(|frame| [frame.left.abs(), frame.right.abs()])
            .fold(0.0f32, f32::max);
        assert!(
            peak <= LIMITER_CEILING + 1e-6,
            "输出峰值 {peak} 应不超过上限 {LIMITER_CEILING}"
        );
        // 稳态增益应接近上限/输入峰值，且左右声道完全联动。
        let last = frames[frames.len() - 1];
        assert!(
            (last.left - LIMITER_CEILING).abs() < 1e-3,
            "left {}",
            last.left
        );
        assert!(
            (last.right + LIMITER_CEILING).abs() < 1e-3,
            "right {}",
            last.right
        );
    }

    #[test]
    fn short_transient_peak_is_smoothed_without_overshoot() {
        let mut limiter = make_limiter(48_000);
        limiter.enabled_now = true;
        let sr = 48_000usize;
        let mut frames = vec![Frame::ZERO; sr / 2];
        // 在第 100ms 处放一个 1ms 的单声道满刻度突发峰值（1.25）。
        let start = sr / 10;
        for frame in &mut frames[start..start + sr / 1000] {
            frame.left = 1.25;
            frame.right = 0.2;
        }
        process_in_blocks(&mut limiter, &mut frames, 256);

        let output_peak = frames
            .iter()
            .flat_map(|frame| [frame.left.abs(), frame.right.abs()])
            .fold(0.0f32, f32::max);
        assert!(
            output_peak <= LIMITER_CEILING + 1e-6,
            "峰值突发后输出峰值 {output_peak} 应不超过上限"
        );
        // 增益应已提前压低：峰值到达输出端前，前 ~5ms 已开始下降而非在峰值处突变。
        let delay = limiter.lookahead_frames;
        let peak_out_idx = start + delay;
        let during = frames[peak_out_idx].left.abs();
        assert!(during <= LIMITER_CEILING + 1e-6);
        // 左右声道共用同一增益：右声道输出应保持在低水平且保持比例。
        let ratio_ok = frames[peak_out_idx..peak_out_idx + sr / 1000]
            .iter()
            .all(|frame| {
                frame.left.abs() <= LIMITER_CEILING + 1e-6
                    && frame.right.abs() < 0.2
                    && frame.right.abs() <= frame.left.abs() * 0.17
            });
        assert!(ratio_ok, "联动增益后左右声道应按同一增益缩放");
        // 峰值进入前瞻窗口前，音频不应被提前压低太远：前 50ms 峰值仍为 0。
        let pre_peak = frames[..start]
            .iter()
            .map(|f| f.left.abs())
            .fold(0.0, f32::max);
        assert!(pre_peak <= 1e-6, "峰值进入前瞻窗口前不应有信号");
    }

    #[test]
    fn release_is_gradual_and_returns_to_unity() {
        let mut limiter = make_limiter(48_000);
        limiter.enabled_now = true;
        let mut burst = vec![
            Frame {
                left: 1.2,
                right: 1.2
            };
            48_000
        ];
        limiter.process_samples(&mut burst);
        assert!(
            limiter.gain < 0.9,
            "突发峰值后应处于压低状态: {}",
            limiter.gain
        );

        // 关闭限幅器后，先冲掉延迟线中的旧帧，再检查新音频的增益是否平滑释放。
        limiter.enabled_now = false;
        let delay = limiter.lookahead_frames;
        let mut flush = vec![Frame::ZERO; delay];
        limiter.process_samples(&mut flush);
        let mut tail = vec![
            Frame {
                left: 0.1,
                right: 0.1
            };
            96_000
        ];
        limiter.process_samples(&mut tail);
        let first = tail[0].left;
        assert!(first <= 0.1 * 0.9, "释放首帧不应突变: {first}");
        let last = tail[tail.len() - 1].left;
        assert!((last - 0.1).abs() < 1e-3, "释放后应回到原增益: {last}");
        assert!((limiter.gain - 1.0).abs() < 1e-4);
    }

    #[test]
    fn quiet_material_is_untouched_and_block_partition_does_not_matter() {
        let mut whole = make_limiter(44_100);
        let mut split = make_limiter(44_100);
        whole.enabled_now = true;
        split.enabled_now = true;
        let input: Vec<Frame> = (0..44_100)
            .map(|i| {
                let value = 0.4 * (i as f32 * 0.05).sin();
                Frame {
                    left: value,
                    right: -value,
                }
            })
            .collect();
        let mut a = input.clone();
        let mut b = input.clone();
        whole.process_samples(&mut a);
        process_in_blocks(&mut split, &mut b, 127);
        assert_eq!(a, b, "不同音频块切分必须得到完全一致的结果");
        let delay = whole.lookahead_frames;
        assert!(a[..delay].iter().all(|frame| *frame == Frame::ZERO));
        assert_eq!(
            &a[delay..],
            &input[..input.len() - delay],
            "禁用/未超限时应只产生固定延迟"
        );
        assert!((whole.gain - 1.0).abs() < 1e-6);
    }

    #[test]
    fn linked_stereo_gain_prevents_single_channel_overshoot() {
        let mut limiter = AutoMixLimiter::new(
            AutoMixLimiterBuilder::with_timing(0.9, 5.0, 1.0, 120.0),
            Arc::new(AtomicBool::new(false)),
        );
        limiter.configure(48_000.0);
        limiter.enabled_now = true;
        let mut frames = vec![
            Frame {
                left: 1.5,
                right: 0.3
            };
            2048
        ];
        limiter.process_samples(&mut frames);
        let last = frames[frames.len() - 1];
        assert!(last.left.abs() <= 0.9 + 1e-6, "left {}", last.left);
        assert!(last.right.abs() <= 0.9 + 1e-6, "right {}", last.right);
        // 左右声道按同一增益缩放，比例应保持一致（0.3 / 1.5 = 0.2）。
        let ratio = last.right / last.left;
        assert!((ratio - 0.2).abs() < 1e-4, "stereo ratio {ratio}");
    }
}
