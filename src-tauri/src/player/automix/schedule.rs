//! 拍点等待节拍间隔与过渡调度偏差采样（p50/p95 诊断）。

use std::time::{Duration, Instant};

/// 节拍融合等待 A 拍点时提前进入交接的窗口与最小轮询间隔。
pub(crate) const BEAT_WAIT_EARLY_SECS: f64 = 0.006;
pub(crate) const BEAT_WAIT_MIN_SLEEP_SECS: f64 = 0.002;

/// 节拍融合临近目标拍点时按剩余时间缩短轮询间隔，避免固定 16ms 轮询造成拍点抖动。
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn beat_wait_sleep(target_secs: f64, position_secs: f64, tick: Duration) -> Duration {
    beat_wait_sleep_scaled(target_secs, position_secs, 1.0, tick)
}

/// 当前曲 A 以 `playback_speed` 锁调播放时，目标拍点（A 原曲时间轴）到实际墙钟 poll 间隔：
/// 先把提前量与剩余原曲时间换算成输出/实时秒，避免 A 变速后拍点等待提前或滞后。
pub(crate) fn beat_wait_sleep_scaled(
    target_secs: f64,
    position_secs: f64,
    playback_speed: f64,
    tick: Duration,
) -> Duration {
    let speed = if playback_speed.is_finite() && playback_speed > 0.0 {
        playback_speed
    } else {
        1.0
    };
    let remaining_source = (target_secs - position_secs - BEAT_WAIT_EARLY_SECS * speed).max(0.0);
    let secs = (remaining_source / speed).min(tick.as_secs_f64());
    Duration::from_secs_f64(secs.max(BEAT_WAIT_MIN_SLEEP_SECS))
}

/// 拍点等待阶段退出时的调度采样：目标拍点、退出瞬间旧曲位置与单调时钟时刻。
#[derive(Debug, Clone, Copy)]
pub(crate) struct TransitionScheduleProbe {
    pub(crate) target_position: f64,
    pub(crate) exit_position: f64,
    pub(crate) exit_at: Instant,
}

/// 拍点等待退出到实际发起下一首起播调用的偏差报告（毫秒；负值表示提前）。
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct TransitionScheduleReport {
    pub(crate) exit_late_ms: f64,
    pub(crate) start_late_ms: f64,
    pub(crate) handoff_latency_ms: f64,
}

pub(crate) fn transition_schedule_probe(
    target_position: f64,
    exit_position: f64,
    exit_at: Instant,
) -> Option<TransitionScheduleProbe> {
    (target_position.is_finite() && exit_position.is_finite() && target_position >= 0.0).then_some(
        TransitionScheduleProbe {
            target_position,
            exit_position,
            exit_at,
        },
    )
}

pub(crate) fn transition_schedule_report(
    probe: &TransitionScheduleProbe,
    start_position: f64,
    start_at: Instant,
) -> Option<TransitionScheduleReport> {
    if !start_position.is_finite() {
        return None;
    }
    Some(TransitionScheduleReport {
        exit_late_ms: (probe.exit_position - probe.target_position) * 1000.0,
        start_late_ms: (start_position - probe.target_position) * 1000.0,
        handoff_latency_ms: start_at
            .saturating_duration_since(probe.exit_at)
            .as_secs_f64()
            * 1000.0,
    })
}

/// 拍点调度采样滚动窗口容量与汇总打印间隔（每 N 次有拍点目标的过渡打印一次 p50/p95）。
pub(crate) const SCHEDULE_TIMING_SAMPLE_CAP: usize = 256;
pub(crate) const SCHEDULE_TIMING_SUMMARY_EVERY: u64 = 16;

#[derive(Debug, Default)]
pub(crate) struct ScheduleTimingStats {
    pub(crate) samples: Vec<f64>,
    pub(crate) total: u64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct ScheduleTimingSummary {
    pub(crate) window_samples: usize,
    pub(crate) total: u64,
    pub(crate) p50_ms: f64,
    pub(crate) p95_ms: f64,
    pub(crate) min_ms: f64,
    pub(crate) max_ms: f64,
}

impl ScheduleTimingStats {
    pub(crate) fn record(&mut self, start_late_ms: f64) -> Option<ScheduleTimingSummary> {
        if !start_late_ms.is_finite() {
            return None;
        }
        self.total += 1;
        self.samples.push(start_late_ms);
        if self.samples.len() > SCHEDULE_TIMING_SAMPLE_CAP {
            let excess = self.samples.len() - SCHEDULE_TIMING_SAMPLE_CAP;
            self.samples.drain(0..excess);
        }
        if !self.total.is_multiple_of(SCHEDULE_TIMING_SUMMARY_EVERY) {
            return None;
        }
        self.summary()
    }

    pub(crate) fn summary(&self) -> Option<ScheduleTimingSummary> {
        if self.samples.is_empty() {
            return None;
        }
        let mut sorted = self.samples.clone();
        sorted.sort_by(|a, b| a.total_cmp(b));
        let len = sorted.len();
        let p50 = schedule_percentile(&sorted, 0.50)?;
        let p95 = schedule_percentile(&sorted, 0.95)?;
        Some(ScheduleTimingSummary {
            window_samples: len,
            total: self.total,
            p50_ms: p50,
            p95_ms: p95,
            min_ms: sorted[0],
            max_ms: sorted[len - 1],
        })
    }
}

pub(crate) fn schedule_percentile(sorted: &[f64], p: f64) -> Option<f64> {
    if sorted.is_empty() || !p.is_finite() || !(0.0..=1.0).contains(&p) {
        return None;
    }
    let rank = (p * (sorted.len() - 1) as f64).round() as usize;
    sorted.get(rank).copied()
}
