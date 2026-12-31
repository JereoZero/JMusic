//! AutoMix 过渡规划：把档位规格、两首曲目分析与响度材料转换为一次确定性过渡计划。

use super::super::automix_analysis::{tempo_compatible_overlap_secs, BeatGrid, TrackAnalysis};
use super::super::automix_key::{key_compatibility, HARMONIC_CLASH_THRESHOLD};
use super::super::automix_scoring::{long_blend_preferred, select_entry_cue, PlanningSignals};
use super::super::automix_stretch::{locked_tempo_sync_speed, MAX_LOCKED_TEMPO_SYNC_DEVIATION};
use super::dsp::*;
use super::select_wait_grid;
use super::spec::*;

#[derive(Debug, Clone, Copy)]
pub(crate) struct TransitionPlan {
    /// 实际执行的档位/兜底形状名（用于日志与事件；用户的原始档位由控制器参数保存）。
    pub(crate) mode: AutoMixMode,
    /// 所属方向：平顺收束或连续混音。
    pub(crate) direction: TransitionDirection,
    /// 执行形状：顺序交接 / 等功率叠合 / 滤波交接。
    pub(crate) shape: TransitionShape,
    /// 目标重叠时长上限（秒），实际按当前剩余时长收紧。
    pub(crate) overlap_target: f64,
    /// 极晚启动时至少保留的重叠时长（秒）。
    pub(crate) min_overlap: f64,
    /// 下一首起播前 seek 到的位置（秒，0 表示从曲目开头播放）。
    pub(crate) start_offset_b: f64,
    /// 锁调节拍对齐时下一首应采用的固定播放倍率（±6% 门限内；None 表示原速）。
    /// 控制器通过 `plan_mode_transition_with_speed` 把当前曲实际播放倍率纳入计算；
    /// 离线评测/默认入口按 A 原速（1.0）计算。
    pub(crate) next_track_speed: Option<f64>,
    /// 曲尾/曲首响度材料；缺失时跳过响度匹配。
    pub(crate) loudness: Option<TransitionLoudness>,
    /// 当前曲文件末尾的静音时长（秒）；过渡终点按可听曲尾提前同样时长。
    pub(crate) trailing_silence: f64,
    /// 进入兜底路径的原因（仅用于结构化日志与测试核对）。
    pub(crate) fallback_reason: Option<&'static str>,
}

impl TransitionPlan {
    pub(crate) fn from_spec(
        mode: AutoMixMode,
        spec: ModeSpec,
        start_offset_b: f64,
        loudness: Option<TransitionLoudness>,
        trailing_silence: f64,
    ) -> Self {
        Self {
            mode,
            direction: spec.direction,
            shape: spec.shape,
            overlap_target: spec.overlap_target,
            min_overlap: spec.min_overlap,
            start_offset_b,
            next_track_speed: None,
            loudness,
            trailing_silence,
            fallback_reason: None,
        }
    }

    /// 同一执行形状下按档位/兜底级别替换重叠窗口与下一首入场点。
    pub(crate) fn with_overlap(
        mut self,
        overlap_target: f64,
        min_overlap: f64,
        start_offset_b: f64,
    ) -> Self {
        self.overlap_target = overlap_target;
        self.min_overlap = min_overlap;
        self.start_offset_b = start_offset_b;
        self
    }

    /// 连续混音方向的安全兜底：在可听曲尾做极短等功率交叠，下一首从首个可听点进入。
    /// 该路径不引入静默断层，也不会退回“先淡出到静音再进入”的顺序交接。
    pub(crate) fn continuous_tail_cut(
        start_offset_b: f64,
        loudness: Option<TransitionLoudness>,
        trailing_silence: f64,
        reason: &'static str,
    ) -> Self {
        Self {
            mode: AutoMixMode::CutBeat,
            direction: TransitionDirection::Continuous,
            shape: TransitionShape::EqualPowerCrossfade,
            overlap_target: CUT_BEAT_OVERLAP_SECS,
            min_overlap: MIN_CUT_OVERLAP_SECS,
            start_offset_b,
            next_track_speed: None,
            loudness,
            trailing_silence,
            fallback_reason: Some(reason),
        }
    }
}

/// 节拍类等待方式：2-1/2-2 等到下一个 A 拍点后按固定重叠切入；
/// 4-1 则选取靠近可听曲尾的最晚拍点，做极短交叉。
#[derive(Debug, Clone, Copy)]
pub(crate) enum BeatWait {
    /// 拍点切入；`min_overlap` 随当前档位或乐句兜底级别携带，避免等待逻辑再反查档位。
    Beat {
        grid: BeatGrid,
        min_overlap: f64,
    },
    /// 乐句/强拍对齐切入：在曲尾最后一个满足最小重叠的乐句（stride=16）或强拍（stride=4）处开始。
    Phrase {
        grid: BeatGrid,
        stride: usize,
    },
    /// 1-4 长融：在可听曲尾前约目标重叠时长处找最近的小节强拍（无可靠强拍时退到普通拍点），
    /// 让长叠合从音乐边界起融，而不是在任意采样点开始。
    LongBlend {
        grid: BeatGrid,
    },
    CutBeat(BeatGrid),
    /// 4-2 短扫切：倒推曲尾拍点，提前总交接时长开始低通短扫。
    CutSweep(BeatGrid),
}

/// 4-1 强拍直切的交接拍点：进入曲尾窗口（直切时长 + 一拍 + 20ms）后，
/// 取不晚于“可听曲尾前 0.08s”的最晚 A 拍点，保证交叉结束后最多只切掉不到一拍的音乐。
/// 未进入窗口返回 None；拍点分析异常/早于首拍时退回当前位置立即微切。
pub(crate) fn cut_beat_target(
    grid: &BeatGrid,
    position: f64,
    audible_remaining: f64,
) -> Option<f64> {
    if audible_remaining > CUT_BEAT_OVERLAP_SECS + grid.beat_period() + 0.02 {
        return None;
    }
    let deadline = position + (audible_remaining - MIN_CUT_OVERLAP_SECS).max(0.0);
    Some(
        grid.beat_at_or_before(deadline)
            .map(|beat| beat.max(position))
            .unwrap_or(position),
    )
}

/// 乐句/小节档位的等待目标：取不晚于“可听曲尾前 `min_overlap`”的最后一个乐句/强拍边界；
/// 若最后边界已经过去则立即在当前位置开始，避免错过边界后一直等到曲目结束。
pub(crate) fn phrase_boundary_target(
    grid: &BeatGrid,
    position: f64,
    audible_remaining: f64,
    stride: usize,
    min_overlap: f64,
) -> Option<f64> {
    if !grid.has_reliable_downbeat() || !position.is_finite() || !audible_remaining.is_finite() {
        return None;
    }
    let deadline = position + audible_remaining - min_overlap.max(0.02);
    let boundary = if stride <= grid.bar_beats() {
        grid.downbeat_at_or_before(deadline)?
    } else {
        grid.phrase_start_at_or_before(deadline)?
    };
    Some(boundary.max(position))
}

/// 1-4 长融的开始时刻：在可听曲尾前 `target_overlap` 附近选择最近的小节强拍
/// （强拍不可靠时退到普通拍点）；优先选不晚于理想起融点的边界，保留完整长融且不切尾。
/// 若理想点已错过，则在最小重叠截止前取下一个可用边界；没有可用边界返回 None。
pub(crate) fn long_blend_start_target(
    grid: &BeatGrid,
    position: f64,
    audible_remaining: f64,
    target_overlap: f64,
    min_overlap: f64,
) -> Option<f64> {
    if !grid.is_reliable()
        || !position.is_finite()
        || !audible_remaining.is_finite()
        || !target_overlap.is_finite()
        || !min_overlap.is_finite()
    {
        return None;
    }
    let deadline = position + audible_remaining - min_overlap.max(0.02);
    if deadline < position - 1e-6 {
        return None;
    }
    let ideal = (position + audible_remaining - target_overlap.max(0.02)).max(position);
    let use_downbeat = grid.has_reliable_downbeat();
    let before = if use_downbeat {
        grid.downbeat_at_or_before(ideal)
    } else {
        grid.beat_at_or_before(ideal)
    };
    if let Some(before) = before {
        if before >= position - 1e-6 && before <= deadline + 1e-6 {
            return Some(before.max(position));
        }
    }
    let after = if use_downbeat {
        grid.downbeat_at_or_after(position.max(ideal))
    } else {
        grid.beat_at_or_after(position.max(ideal))
    };
    after
        .filter(|&target| target <= deadline + 1e-6)
        .map(|target| target.max(position))
}

/// 4-2 短扫切的开始时刻：取第一个不早于“当前位置 + 总交接时长”且不晚于“可听曲尾前 0.08s”的拍点
/// 作为落刀拍，提前总交接时长开始扫频淡出，使低通淡出正好在拍点完成。
/// 未进入曲尾窗口（剩余 > 总时长 + 一拍 + 0.35s）返回 None；窗口内没有再合适的拍点时立即开始兜底。
pub(crate) fn cut_sweep_start_target(
    grid: &BeatGrid,
    position: f64,
    audible_remaining: f64,
    lead_secs: f64,
) -> Option<f64> {
    if !grid.is_reliable() || !position.is_finite() || !audible_remaining.is_finite() {
        return None;
    }
    let lead = lead_secs.max(0.05);
    if audible_remaining > lead + grid.beat_period() + 0.35 {
        return None;
    }
    let audible_end = position + audible_remaining;
    let deadline = (audible_end - MIN_CUT_OVERLAP_SECS).max(position);
    let earliest_cut = position + lead - 0.01;
    if earliest_cut <= deadline {
        if let Some(cut) = grid
            .beat_at_or_after(earliest_cut)
            .filter(|&beat| beat <= deadline + 1e-6)
        {
            return Some((cut - lead).max(position));
        }
    }
    Some(position)
}

/// 2-2 强拍快接 / 4-1 强拍直切共用的拍点对齐入场规划。
pub(crate) struct BeatAlignedEntry {
    /// 当前曲用于等待拍点的网格。
    pub wait_grid: BeatGrid,
    /// 是否使用当前曲的曲尾局部网格（仅测试/诊断读取）。
    #[allow(dead_code)]
    pub using_tail: bool,
    /// 下一首入场位置（秒）。
    pub start_offset: f64,
    /// 下一首是否按可靠节拍网格对齐入场；否则回退到首个可听点。
    pub beat_aligned: bool,
}

/// 规划在当前曲拍点切入的档位（2-2 强拍快接、4-1 强拍直切）：当前曲必须能取得
/// 可靠拍点网格；下一首可靠时对齐其拍点，置信度不足或分析失败时从首个可听点
/// 自然进入。2-2 不变速，因此不要求两首 BPM 兼容。
pub(crate) fn plan_beat_aligned_entry(
    current: Option<&TrackAnalysis>,
    tail_grid: Option<BeatGrid>,
    next: Option<&TrackAnalysis>,
    next_first_audible: f64,
) -> Option<BeatAlignedEntry> {
    let (wait_grid, using_tail) = select_wait_grid(current?, tail_grid)?;
    let (start_offset, beat_aligned) = match next {
        Some(next) if next.is_reliable() => (next.beat_entry_offset(), true),
        _ => (
            if next_first_audible.is_finite() {
                next_first_audible.max(0.0)
            } else {
                0.0
            },
            false,
        ),
    };
    Some(BeatAlignedEntry {
        wait_grid,
        using_tail,
        start_offset,
        beat_aligned,
    })
}

/// 1-4 长融规划：优先执行拍点/乐句对齐的 12 秒长叠合，并按两首曲目的实际有效曲速
/// 与相位漂移上限收紧安全重叠（可锁调同步时保留完整长融）；若只能保留低于长融下限
/// 的安全窗口，则沿连续混音降级链退到 2-2 强拍快接或曲尾极短等功率交叠，始终不出现静默断层。
#[allow(clippy::too_many_arguments)]
pub(crate) fn plan_smooth_long_transition(
    spec: ModeSpec,
    wait_grid: Option<BeatGrid>,
    next_analysis: Option<&TrackAnalysis>,
    signals: PlanningSignals,
    head_entry_offset: f64,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    current_speed: f64,
) -> (TransitionPlan, Option<BeatWait>) {
    let mut plan = TransitionPlan::from_spec(
        AutoMixMode::SmoothLong,
        spec,
        head_entry_offset,
        loudness,
        trailing_silence,
    );
    let Some(grid) = wait_grid.filter(BeatGrid::is_reliable) else {
        plan.fallback_reason = Some("beat_unavailable");
        return (plan, None);
    };
    let Some(next) = next_analysis.filter(|analysis| analysis.is_reliable()) else {
        plan.fallback_reason = Some("beat_unavailable");
        return (plan, None);
    };
    let long_entry = if grid.has_reliable_downbeat() {
        let earliest = next.phrase_entry_offset().0;
        select_entry_cue(
            next.structure.as_ref(),
            earliest,
            signals.tail_vocal_activity,
        )
        .time_secs
    } else {
        next.beat_entry_offset()
    };
    let harmonic_clash = signals
        .harmonic_compatibility
        .is_some_and(|score| score < HARMONIC_CLASH_THRESHOLD);
    let long_overlap = tempo_compatible_overlap_with_sync(
        grid.bpm,
        next.bpm,
        current_speed,
        spec.overlap_target,
        SMOOTH_LONG_MIN_COMPAT_OVERLAP_SECS,
    );
    let vocal_prefers_quick = long_overlap.is_some() && !long_blend_preferred(signals);
    if !harmonic_clash && !vocal_prefers_quick {
        if let Some(overlap) = long_overlap {
            let capped = overlap + 0.05 < spec.overlap_target;
            plan = plan.with_overlap(overlap, spec.min_overlap, long_entry);
            if capped {
                plan.fallback_reason = Some("tempo_capped_long_blend");
            }
            return (plan, Some(BeatWait::LongBlend { grid }));
        }
    }
    let quick_spec = AutoMixMode::BeatQuick.spec();
    if let Some(overlap) = tempo_compatible_overlap_with_sync(
        grid.bpm,
        next.bpm,
        current_speed,
        quick_spec.overlap_target,
        quick_spec.min_overlap,
    ) {
        let quick_entry = next.beat_entry_offset();
        let mut quick_plan = TransitionPlan::from_spec(
            AutoMixMode::BeatQuick,
            quick_spec,
            quick_entry,
            loudness,
            trailing_silence,
        )
        .with_overlap(overlap, quick_spec.min_overlap, quick_entry);
        quick_plan.fallback_reason = Some(if harmonic_clash {
            "harmonic_clash_shortened"
        } else if vocal_prefers_quick {
            "vocal_overlap_shortened"
        } else {
            "tempo_fallback_to_beat_quick"
        });
        return (
            quick_plan,
            Some(BeatWait::Beat {
                grid,
                min_overlap: quick_spec.min_overlap,
            }),
        );
    }
    (
        TransitionPlan::continuous_tail_cut(
            head_entry_offset,
            loudness,
            trailing_silence,
            if harmonic_clash {
                "harmonic_clash_tail_cut"
            } else {
                "tempo_incompatible"
            },
        ),
        None,
    )
}

/// 控制器规划结果：execution path 与 eval / 日志共用同一份规划核心。
pub(crate) struct PlannedModeTransition {
    pub(crate) plan: TransitionPlan,
    pub(crate) wait_beat: Option<BeatWait>,
    pub(crate) filter_entry_offset: f64,
    pub(crate) filter_tuning: Option<FilterTuning>,
    pub(crate) current_bpm: Option<f64>,
    pub(crate) next_bpm: Option<f64>,
    /// 两首曲目调性均可靠时的和声兼容分；未知/低置信度时为 None。
    pub(crate) harmonic_compatibility: Option<f32>,
}

/// 由已取得的分析材料执行纯规划（不触碰播放器状态），控制器与离线评测共用，
/// 保证评测看到的 shape / 重叠 / 入场点 / 回退链与实际执行一致。
pub(crate) fn plan_mode_transition(
    mode: AutoMixMode,
    current_analysis: Option<&TrackAnalysis>,
    tail_grid: Option<BeatGrid>,
    next_analysis: Option<&TrackAnalysis>,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    head_entry_offset: f64,
) -> PlannedModeTransition {
    plan_mode_transition_with_speed(
        mode,
        current_analysis,
        tail_grid,
        next_analysis,
        loudness,
        trailing_silence,
        head_entry_offset,
        1.0,
    )
}

/// 与 `plan_mode_transition` 相同，但把当前曲 A 的实际播放倍率纳入锁调倍率决策：
/// A 可能已被上一轮快接锁调拉伸，此时下一首应对齐的是 A 的当前实际曲速而非原文件 BPM。
#[allow(clippy::too_many_arguments)]
pub(crate) fn plan_mode_transition_with_speed(
    mode: AutoMixMode,
    current_analysis: Option<&TrackAnalysis>,
    tail_grid: Option<BeatGrid>,
    next_analysis: Option<&TrackAnalysis>,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    head_entry_offset: f64,
    current_speed: f64,
) -> PlannedModeTransition {
    let mut wait_beat: Option<BeatWait> = None;
    let mut filter_entry_offset: f64 = 0.0;
    let mut current_bpm: Option<f64> = None;
    let mut next_bpm: Option<f64> = None;
    let harmonic_compatibility = current_analysis
        .zip(next_analysis)
        .and_then(|(current, next)| match (current.key, next.key) {
            (Some(a), Some(b)) => key_compatibility(&a, &b),
            _ => None,
        });
    let signals = PlanningSignals::from_loudness(harmonic_compatibility, loudness);
    let filter_tuning = FilterTuning::for_mode(mode);
    let spec = mode.spec();

    // 初始计划统一来自声明式 ModeSpec：默认从下一首首个可听点进入、按档位目标窗口执行；
    // 后续节拍规划只替换对齐入场点、重叠窗口，或按方向规则切换到安全兜底。
    let mut plan =
        TransitionPlan::from_spec(mode, spec, head_entry_offset, loudness, trailing_silence);

    if mode.needs_next_beat_analysis() {
        current_bpm = current_analysis
            .filter(|analysis| analysis.is_reliable())
            .map(|analysis| analysis.bpm);
        next_bpm = next_analysis.filter(|b| b.is_reliable()).map(|b| b.bpm);
        match mode {
            AutoMixMode::SmoothLong => {
                let wait_grid = current_analysis
                    .and_then(|analysis| select_wait_grid(analysis, tail_grid))
                    .map(|(grid, _)| grid);
                let (long_plan, long_wait) = plan_smooth_long_transition(
                    spec,
                    wait_grid,
                    next_analysis,
                    signals,
                    head_entry_offset,
                    loudness,
                    trailing_silence,
                    current_speed,
                );
                plan = long_plan;
                wait_beat = long_wait;
            }
            AutoMixMode::Beat | AutoMixMode::BeatQuick => {
                let entry = plan_beat_aligned_entry(
                    current_analysis,
                    tail_grid,
                    next_analysis,
                    head_entry_offset,
                )
                .filter(|entry| entry.beat_aligned);
                let bpm_gate = entry.as_ref().zip(next_bpm).and_then(|(entry, bpm)| {
                    tempo_compatible_overlap_with_sync(
                        entry.wait_grid.bpm,
                        bpm,
                        current_speed,
                        spec.overlap_target,
                        spec.min_overlap,
                    )
                });
                let fallback_reason = match (entry, bpm_gate) {
                    (Some(entry), Some(overlap)) => {
                        plan = TransitionPlan::from_spec(
                            mode,
                            spec,
                            entry.start_offset,
                            loudness,
                            trailing_silence,
                        )
                        .with_overlap(
                            overlap,
                            spec.min_overlap,
                            entry.start_offset,
                        );
                        wait_beat = Some(BeatWait::Beat {
                            grid: entry.wait_grid,
                            min_overlap: spec.min_overlap,
                        });
                        None
                    }
                    (Some(_), None) => Some("tempo_incompatible"),
                    (None, _) => Some("beat_unavailable"),
                };
                if let Some(reason) = fallback_reason {
                    plan = TransitionPlan::continuous_tail_cut(
                        head_entry_offset,
                        loudness,
                        trailing_silence,
                        reason,
                    );
                }
            }
            AutoMixMode::BeatPhrase | AutoMixMode::BeatPhraseQuick => {
                let phrase_long = mode == AutoMixMode::BeatPhrase;
                let harmonic_shorten = phrase_long
                    && harmonic_compatibility.is_some_and(|score| score < HARMONIC_CLASH_THRESHOLD);
                let vocal_shorten =
                    phrase_long && !harmonic_shorten && !long_blend_preferred(signals);
                let long_shorten = harmonic_shorten || vocal_shorten;
                let downbeat_wait = current_analysis
                    .and_then(|a| select_wait_grid(a, tail_grid))
                    .filter(|(grid, _)| grid.has_reliable_downbeat());
                let stride = downbeat_wait
                    .map(|(grid, _)| {
                        if phrase_long {
                            grid.phrase_beats()
                        } else {
                            grid.bar_beats()
                        }
                    })
                    .unwrap_or(0);
                let mut aligned = false;
                if let Some((wait_grid, _)) = downbeat_wait {
                    if let (Some(b), Some(b_bpm)) =
                        (next_analysis.filter(|b| b.is_reliable()), next_bpm)
                    {
                        let (base_start_offset, entry_aligned) = if phrase_long {
                            b.phrase_entry_offset()
                        } else {
                            b.downbeat_entry_offset()
                        };
                        let start_offset = if entry_aligned {
                            select_entry_cue(
                                b.structure.as_ref(),
                                base_start_offset,
                                signals.tail_vocal_activity,
                            )
                            .time_secs
                        } else {
                            base_start_offset
                        };
                        if entry_aligned && !long_shorten {
                            // 乐句长叠合要求完整目标窗口都保持在对齐拍内；若曲速差会把
                            // 允许重叠压短，则直接降级到短拍点叠合（2-2），避免实际乐句
                            // 边界把重叠拉回目标长度后拍点漂移超标。
                            if let Some(overlap) = tempo_compatible_overlap_with_sync(
                                wait_grid.bpm,
                                b_bpm,
                                current_speed,
                                spec.overlap_target,
                                spec.min_overlap,
                            )
                            .filter(|overlap| *overlap + 0.05 >= spec.overlap_target)
                            {
                                plan = TransitionPlan::from_spec(
                                    mode,
                                    spec,
                                    start_offset,
                                    loudness,
                                    trailing_silence,
                                )
                                .with_overlap(
                                    overlap,
                                    spec.min_overlap,
                                    start_offset,
                                );
                                wait_beat = Some(BeatWait::Phrase {
                                    grid: wait_grid,
                                    stride,
                                });
                                aligned = true;
                            }
                        }
                    }
                }
                if !aligned {
                    // 乐句/强拍不可靠或长叠合速度漂移超限：先降级到短拍点叠合，
                    // 仍无法保证拍点对齐时再退回连续尾端直切，绝不转成顺序静默交接。
                    let beat_entry = plan_beat_aligned_entry(
                        current_analysis,
                        tail_grid,
                        next_analysis,
                        head_entry_offset,
                    )
                    .filter(|entry| entry.beat_aligned);
                    let quick_spec = AutoMixMode::BeatQuick.spec();
                    let quick_overlap =
                        beat_entry.as_ref().zip(next_bpm).and_then(|(entry, bpm)| {
                            tempo_compatible_overlap_with_sync(
                                entry.wait_grid.bpm,
                                bpm,
                                current_speed,
                                quick_spec.overlap_target,
                                quick_spec.min_overlap,
                            )
                        });
                    match (beat_entry, quick_overlap) {
                        (Some(entry), Some(overlap)) => {
                            plan = TransitionPlan::from_spec(
                                AutoMixMode::BeatQuick,
                                quick_spec,
                                entry.start_offset,
                                loudness,
                                trailing_silence,
                            )
                            .with_overlap(
                                overlap,
                                quick_spec.min_overlap,
                                entry.start_offset,
                            );
                            plan.fallback_reason = Some(if harmonic_shorten {
                                "harmonic_clash_shortened"
                            } else if vocal_shorten {
                                "vocal_overlap_shortened"
                            } else {
                                "phrase_or_tempo_fallback_to_beat_quick"
                            });
                            wait_beat = Some(BeatWait::Beat {
                                grid: entry.wait_grid,
                                min_overlap: quick_spec.min_overlap,
                            });
                        }
                        (Some(_), None) => {
                            plan = TransitionPlan::continuous_tail_cut(
                                head_entry_offset,
                                loudness,
                                trailing_silence,
                                "tempo_incompatible",
                            );
                        }
                        (None, _) => {
                            plan = TransitionPlan::continuous_tail_cut(
                                head_entry_offset,
                                loudness,
                                trailing_silence,
                                "beat_unavailable",
                            );
                        }
                    }
                }
            }
            AutoMixMode::Filter | AutoMixMode::FilterFast | AutoMixMode::FilterLight => {
                filter_entry_offset = next_analysis
                    .filter(|b| b.is_reliable())
                    .map(|b| b.strong_entry)
                    .unwrap_or(head_entry_offset);
                plan.start_offset_b = filter_entry_offset;
                if next_analysis.is_some_and(|b| !b.is_reliable()) {
                    plan.fallback_reason = Some("strong_entry_unavailable");
                }
            }
            AutoMixMode::CutSweep => {
                if let Some(entry) = plan_beat_aligned_entry(
                    current_analysis,
                    tail_grid,
                    next_analysis,
                    head_entry_offset,
                ) {
                    plan = TransitionPlan::from_spec(
                        mode,
                        spec,
                        entry.start_offset,
                        loudness,
                        trailing_silence,
                    )
                    .with_overlap(
                        spec.overlap_target,
                        spec.min_overlap,
                        entry.start_offset,
                    );
                    filter_entry_offset = entry.start_offset;
                    wait_beat = Some(BeatWait::CutSweep(entry.wait_grid));
                } else {
                    // 拍点不可靠时仍执行曲尾短扫切（仍属平顺收束方向），只把下一首入场
                    // 对齐到其强起音或首个可听点。
                    filter_entry_offset = next_analysis
                        .filter(|b| b.is_reliable())
                        .map(|b| b.strong_entry)
                        .unwrap_or(head_entry_offset);
                    plan.start_offset_b = filter_entry_offset;
                    plan.fallback_reason = Some("tail_filter_sweep");
                }
            }
            AutoMixMode::CutBeat => {
                let cut = plan_beat_aligned_entry(
                    current_analysis,
                    tail_grid,
                    next_analysis,
                    head_entry_offset,
                )
                .filter(|entry| entry.beat_aligned);
                let overlap = cut.as_ref().zip(next_bpm).and_then(|(entry, bpm)| {
                    // 强拍直切不做锁调拉伸，只按 A 当前实际曲速与 B 原速估算极短重叠的相位安全窗口。
                    tempo_compatible_overlap_secs(
                        entry.wait_grid.bpm * normalized_current_playback_speed(current_speed),
                        bpm,
                        spec.overlap_target,
                        spec.min_overlap,
                    )
                });
                match (cut, overlap) {
                    (Some(cut), Some(overlap)) => {
                        plan = TransitionPlan::from_spec(
                            mode,
                            spec,
                            cut.start_offset,
                            loudness,
                            trailing_silence,
                        )
                        .with_overlap(
                            overlap,
                            spec.min_overlap,
                            cut.start_offset,
                        );
                        wait_beat = Some(BeatWait::CutBeat(cut.wait_grid));
                    }
                    (Some(_), None) => {
                        plan = TransitionPlan::continuous_tail_cut(
                            head_entry_offset,
                            loudness,
                            trailing_silence,
                            "tempo_incompatible",
                        );
                    }
                    (None, _) => {
                        plan = TransitionPlan::continuous_tail_cut(
                            head_entry_offset,
                            loudness,
                            trailing_silence,
                            "beat_unavailable",
                        );
                    }
                }
            }
            _ => {}
        }
    }

    plan.next_track_speed = next_track_speed_for_wait(wait_beat.as_ref(), next_bpm, current_speed);

    PlannedModeTransition {
        plan,
        wait_beat,
        filter_entry_offset,
        filter_tuning,
        current_bpm,
        next_bpm,
        harmonic_compatibility,
    }
}

/// 当前曲播放倍率非有限/非正时的安全归一值：回退原速，避免把非法值带入后续 BPM 计算。
fn normalized_current_playback_speed(current_speed: f64) -> f64 {
    if current_speed.is_finite() && current_speed > 0.0 {
        current_speed
    } else {
        1.0
    }
}

/// 给定 A 的原曲 BPM、B 的 BPM 和 A 的当前倍率，求 B 为对齐 A 当前实际曲速所需锁调倍率。
fn locked_sync_speed_for(a_bpm: f64, b_bpm: f64, current_speed: f64) -> Option<f64> {
    let actual_a_bpm = a_bpm * normalized_current_playback_speed(current_speed);
    locked_tempo_sync_speed(actual_a_bpm, b_bpm, MAX_LOCKED_TEMPO_SYNC_DEVIATION)
}

/// 判断重叠时长是否满足拍点相位安全：B 能通过锁调拉伸与 A 当前实际曲速同步时，
/// 拍点相位漂移视为零，直接保留完整目标窗口；否则按 A 实际曲速与 B 原速估算漂移上限。
fn tempo_compatible_overlap_with_sync(
    a_bpm: f64,
    b_bpm: f64,
    current_speed: f64,
    target_secs: f64,
    min_secs: f64,
) -> Option<f64> {
    if !target_secs.is_finite() || !min_secs.is_finite() || target_secs <= 0.0 {
        return None;
    }
    if locked_sync_speed_for(a_bpm, b_bpm, current_speed).is_some() {
        return (target_secs + 1e-6 >= min_secs).then_some(target_secs);
    }
    let actual_a_bpm = a_bpm * normalized_current_playback_speed(current_speed);
    tempo_compatible_overlap_secs(actual_a_bpm, b_bpm, target_secs, min_secs)
}

/// 根据最终确定的拍点等待方式推导下一首锁调倍率：
/// 只有拍点/乐句/长融类等功率叠合使用锁调对齐；曲尾直切/短扫切/顺序交接保持原速。
fn next_track_speed_for_wait(
    wait_beat: Option<&BeatWait>,
    next_bpm: Option<f64>,
    current_speed: f64,
) -> Option<f64> {
    let a_bpm = match wait_beat? {
        BeatWait::Beat { grid, .. }
        | BeatWait::Phrase { grid, .. }
        | BeatWait::LongBlend { grid } => grid.bpm,
        BeatWait::CutBeat(_) | BeatWait::CutSweep(_) => return None,
    };
    let b_bpm = next_bpm?;
    locked_sync_speed_for(a_bpm, b_bpm, current_speed).filter(|speed| (speed - 1.0).abs() > 1e-6)
}

/// 离线评测/诊断可见的模式规划摘要；与控制器执行路径共享 `plan_mode_transition`。
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone)]
pub(crate) struct ModePlanSummary {
    pub(crate) requested_mode: AutoMixMode,
    pub(crate) mode: AutoMixMode,
    pub(crate) direction: TransitionDirection,
    pub(crate) shape: TransitionShape,
    pub(crate) overlap_secs: f64,
    pub(crate) min_overlap_secs: f64,
    pub(crate) start_offset_b: f64,
    /// 锁调节拍对齐时下一首的规划倍率（None 表示原速/不适用）。
    pub(crate) next_track_speed: Option<f64>,
    pub(crate) fallback_reason: Option<&'static str>,
    pub(crate) filter_tuning: Option<FilterTuning>,
    /// 两首曲目调性均可靠时的和声兼容分；未知/低置信度时为 None。
    pub(crate) harmonic_compatibility: Option<f32>,
    /// 顺序交接：旧曲全频淡出的目标时长（秒）。
    pub(crate) handoff_fade_secs: Option<f64>,
}

/// 纯规划入口：只使用传入的分析结果，不读文件、不依赖播放器状态。
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn plan_mode_summary(
    mode: AutoMixMode,
    current_analysis: Option<&TrackAnalysis>,
    tail_grid: Option<BeatGrid>,
    next_analysis: Option<&TrackAnalysis>,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    head_entry_offset: f64,
) -> ModePlanSummary {
    let planned = plan_mode_transition(
        mode,
        current_analysis,
        tail_grid,
        next_analysis,
        loudness,
        trailing_silence,
        head_entry_offset,
    );
    ModePlanSummary {
        requested_mode: mode,
        mode: planned.plan.mode,
        direction: planned.plan.direction,
        shape: planned.plan.shape,
        overlap_secs: planned.plan.overlap_target,
        min_overlap_secs: planned.plan.min_overlap,
        start_offset_b: planned.plan.start_offset_b,
        next_track_speed: planned.plan.next_track_speed,
        fallback_reason: planned.plan.fallback_reason,
        filter_tuning: planned.filter_tuning,
        harmonic_compatibility: planned.harmonic_compatibility,
        handoff_fade_secs: (planned.plan.shape == TransitionShape::SequentialHandoff).then(|| {
            planned
                .plan
                .mode
                .smooth_handoff_fade_secs()
                .unwrap_or(planned.plan.overlap_target)
        }),
    }
}
