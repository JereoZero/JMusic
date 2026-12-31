//! AutoMix 过渡候选与入场 cue 评分：把拍速、和声、人声重叠、能量连续和结构对齐
//! 汇总成可解释的分项得分。评分只负责在同样安全可行的候选之间排序；硬约束
//! （拍速安全窗口、和声冲突、无效/缺失分析回退）仍由规划器把关。

use super::automix::{loudness_match_level, TransitionLoudness};
use super::automix_analysis::LoudnessProfile;
use super::automix_structure::{CueKind, TrackStructure};

/// 缺失/不可靠信号统一按中性 0.7 参与评分，避免未知信息把候选推向极端。
pub(crate) const NEUTRAL_SIGNAL: f32 = 0.7;
/// 快接只暴露较短叠合窗口，对人声重叠风险按 80% 计（保守：只削减 20%）。
pub(crate) const QUICK_VOCAL_EXPOSURE_FACTOR: f32 = 0.8;
/// 长融候选的乐句/强拍对齐分。
const LONG_STRUCTURE_ALIGNMENT: f32 = 1.0;
/// 快接候选的拍点对齐分（仍安全，但结构对齐不如乐句长融）。
const QUICK_STRUCTURE_ALIGNMENT: f32 = 0.8;

const W_TEMPO: f32 = 0.25;
const W_HARMONIC: f32 = 0.25;
const W_VOCAL: f32 = 0.20;
const W_ENERGY: f32 = 0.15;
const W_STRUCTURE: f32 = 0.15;

const VOCAL_RATIO_FLOOR: f32 = 0.06;
const VOCAL_RATIO_SPAN: f32 = 0.30;
/// 响度差达到 12 dB 时能量连续分记 0。
const ENERGY_CONTINUITY_DB_SPAN: f32 = 12.0;
/// 进入 cue 的最低“可听”能量门限：低于 0.25 线性扣分，避免切进近静音。
const CUE_ENERGY_ENTRY_FLOOR: f32 = 0.25;
/// 入场 cue 搜索区间：从最早对齐入场点向后最多看 16 秒。
pub(crate) const ENTRY_CUE_LOOKAHEAD_SECS: f64 = 16.0;
/// 入场 cue 各分项权重。
const W_CUE_VOCAL_COMPAT: f32 = 0.35;
const W_CUE_KIND: f32 = 0.25;
const W_CUE_ENERGY: f32 = 0.20;
const W_CUE_EARLINESS: f32 = 0.20;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct PlanningSignals {
    pub(crate) harmonic_compatibility: Option<f32>,
    pub(crate) tail_vocal_activity: f32,
    pub(crate) vocal_overlap_risk: f32,
    pub(crate) energy_continuity: f32,
}

impl Default for PlanningSignals {
    fn default() -> Self {
        Self {
            harmonic_compatibility: None,
            tail_vocal_activity: 0.0,
            vocal_overlap_risk: 0.0,
            energy_continuity: NEUTRAL_SIGNAL,
        }
    }
}

impl PlanningSignals {
    pub(crate) fn from_loudness(
        harmonic_compatibility: Option<f32>,
        loudness: Option<TransitionLoudness>,
    ) -> Self {
        match loudness {
            Some(loudness) => Self {
                harmonic_compatibility,
                tail_vocal_activity: profile_vocal_activity(&loudness.tail),
                vocal_overlap_risk: transition_vocal_risk(Some(loudness)),
                energy_continuity: loudness_energy_continuity(Some(loudness)),
            },
            None => Self {
                harmonic_compatibility,
                ..Self::default()
            },
        }
    }
}

/// 一次候选过渡的原始信号（均归一化 0..1）。
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct CandidateSignals {
    pub(crate) tempo: f32,
    pub(crate) harmonic: f32,
    pub(crate) vocal_risk: f32,
    pub(crate) energy_continuity: f32,
    pub(crate) structure_alignment: f32,
}

/// 候选过渡分项得分；`total` 为加权总分。
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub(crate) struct CandidateScore {
    pub(crate) total: f32,
    pub(crate) tempo: f32,
    pub(crate) harmonic: f32,
    pub(crate) vocal: f32,
    pub(crate) energy: f32,
    pub(crate) structure: f32,
}

/// 单曲响度窗口中 1–4 kHz 人声频段的活动度代理（0..1）；不是独立 VAD。
pub(crate) fn profile_vocal_activity(profile: &LoudnessProfile) -> f32 {
    if !profile.is_valid() || profile.rms <= 1e-6 || !profile.vocal_rms.is_finite() {
        return 0.0;
    }
    let ratio = profile.vocal_rms / profile.rms;
    ((ratio - VOCAL_RATIO_FLOOR) / VOCAL_RATIO_SPAN).clamp(0.0, 1.0)
}

/// 旧曲尾与下一首曲首同时有人声时的重叠风险（两者活动度乘积，0..1）。
pub(crate) fn transition_vocal_risk(loudness: Option<TransitionLoudness>) -> f32 {
    let Some(loudness) = loudness else {
        return 0.0;
    };
    (profile_vocal_activity(&loudness.tail) * profile_vocal_activity(&loudness.head))
        .clamp(0.0, 1.0)
}

/// 两首曲目 K 加权/回退 RMS 的接近程度；差 12 dB 记 0，缺失时返回中性 0.7。
pub(crate) fn loudness_energy_continuity(loudness: Option<TransitionLoudness>) -> f32 {
    let Some(loudness) = loudness else {
        return NEUTRAL_SIGNAL;
    };
    let a = loudness_match_level(&loudness.tail);
    let b = loudness_match_level(&loudness.head);
    if a <= 1e-6 || b <= 1e-6 || !a.is_finite() || !b.is_finite() {
        return NEUTRAL_SIGNAL;
    }
    let diff_db = (20.0f64 * (a / b).log10()).abs() as f32;
    (1.0f32 - diff_db / ENERGY_CONTINUITY_DB_SPAN).clamp(0.0, 1.0)
}

pub(crate) fn harmonic_signal(compatibility: Option<f32>) -> f32 {
    compatibility
        .filter(|value| value.is_finite())
        .map(|value| value.clamp(0.0, 1.0))
        .unwrap_or(NEUTRAL_SIGNAL)
}

/// 计算候选过渡的总分与分项（输入先夹到 0..1）。
pub(crate) fn score_transition_candidate(signals: CandidateSignals) -> CandidateScore {
    let clamp = |value: f32| {
        if value.is_finite() {
            value.clamp(0.0, 1.0)
        } else {
            NEUTRAL_SIGNAL
        }
    };
    let tempo = clamp(signals.tempo);
    let harmonic = clamp(signals.harmonic);
    let vocal = 1.0 - clamp(signals.vocal_risk);
    let energy = clamp(signals.energy_continuity);
    let structure = clamp(signals.structure_alignment);
    CandidateScore {
        total: tempo * W_TEMPO
            + harmonic * W_HARMONIC
            + vocal * W_VOCAL
            + energy * W_ENERGY
            + structure * W_STRUCTURE,
        tempo,
        harmonic,
        vocal,
        energy,
        structure,
    }
}

/// 在拍速与和声都允许长融的前提下，比较长叠合与快接候选：
/// 只有双方人声重叠风险很高（约 >= 0.75）时快接才会在总分上胜出。
pub(crate) fn long_blend_preferred(signals: PlanningSignals) -> bool {
    let harmonic = harmonic_signal(signals.harmonic_compatibility);
    let long_score = score_transition_candidate(CandidateSignals {
        tempo: 1.0,
        harmonic,
        vocal_risk: signals.vocal_overlap_risk,
        energy_continuity: signals.energy_continuity,
        structure_alignment: LONG_STRUCTURE_ALIGNMENT,
    });
    let quick_score = score_transition_candidate(CandidateSignals {
        tempo: 1.0,
        harmonic,
        vocal_risk: signals.vocal_overlap_risk * QUICK_VOCAL_EXPOSURE_FACTOR,
        energy_continuity: signals.energy_continuity,
        structure_alignment: QUICK_STRUCTURE_ALIGNMENT,
    });
    long_score.total + 1e-6 >= quick_score.total
}

fn cue_kind_quality(kind: CueKind) -> f32 {
    match kind {
        CueKind::Entry => 0.85,
        CueKind::SectionChange => 0.90,
        CueKind::Breakdown => 0.95,
        CueKind::Peak => 0.65,
    }
}

/// 最优入场 cue 选择结果。
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct EntryCueChoice {
    pub(crate) time_secs: f64,
    pub(crate) kind: Option<CueKind>,
}

/// 在最早可靠入场点与随后 16 秒内的乐句 cue 之间评分：
/// 旧曲尾人声越强，越偏向下一首低人声活动度的段落切换点；否则小幅偏向最早入场。
pub(crate) fn select_entry_cue(
    structure: Option<&TrackStructure>,
    earliest_offset: f64,
    tail_vocal_activity: f32,
) -> EntryCueChoice {
    let base = EntryCueChoice {
        time_secs: earliest_offset,
        kind: None,
    };
    let Some(structure) = structure else {
        return base;
    };
    if !earliest_offset.is_finite() {
        return base;
    }
    let tail_vocal = if tail_vocal_activity.is_finite() {
        tail_vocal_activity.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let eval = |time_secs: f64, kind: Option<CueKind>, energy: f32, vocal: f32| -> f32 {
        let vocal_compat = 1.0 - tail_vocal * vocal.clamp(0.0, 1.0);
        let kind_quality = kind.map(cue_kind_quality).unwrap_or(0.80);
        let energy_quality = (energy.clamp(0.0, 1.0) / CUE_ENERGY_ENTRY_FLOOR).clamp(0.0, 1.0);
        let earliness: f32 = 1.0
            - (((time_secs - earliest_offset).max(0.0) / ENTRY_CUE_LOOKAHEAD_SECS) as f32)
                .clamp(0.0, 1.0);
        vocal_compat * W_CUE_VOCAL_COMPAT
            + kind_quality * W_CUE_KIND
            + energy_quality * W_CUE_ENERGY
            + earliness * W_CUE_EARLINESS
    };
    let window_end = earliest_offset + ENTRY_CUE_LOOKAHEAD_SECS;
    let base_energy = structure.energy_at(earliest_offset).unwrap_or(0.25);
    let base_vocal = structure.vocal_at(earliest_offset).unwrap_or(0.0);
    let base_score = eval(earliest_offset, None, base_energy, base_vocal);
    let mut best = base;
    let mut best_score = base_score;

    for cue in &structure.cue_points {
        if cue.time_secs < earliest_offset - 0.05 || cue.time_secs > window_end {
            continue;
        }
        // 与最早入场点重合的 cue 只提升 kind 信息，不改变时间。
        let time_secs = cue.time_secs.max(earliest_offset);
        let score = eval(time_secs, Some(cue.kind), cue.energy, cue.vocal_activity);
        if score > best_score + 1e-6 {
            best = EntryCueChoice {
                time_secs,
                kind: Some(cue.kind),
            };
            best_score = score;
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::player::automix_analysis::LoudnessProfile;
    use crate::player::automix_structure::CuePoint;

    fn test_cue(time_secs: f64, kind: CueKind, energy: f32, vocal_activity: f32) -> CuePoint {
        CuePoint {
            time_secs,
            kind,
            energy,
            vocal_activity,
        }
    }

    fn profile(rms: f32, vocal_rms: f32) -> LoudnessProfile {
        LoudnessProfile {
            rms,
            vocal_rms,
            perceptual_rms: rms,
            peak: rms * 2.0,
            first_audible: 0.0,
            trailing_silence: 0.0,
        }
    }

    fn loudness(tail: LoudnessProfile, head: LoudnessProfile) -> TransitionLoudness {
        TransitionLoudness { tail, head }
    }

    #[test]
    fn neutral_long_blend_scores_above_quick_but_strong_vocal_overlap_prefers_quick() {
        assert!(long_blend_preferred(PlanningSignals::default()));
        let high_vocal = loudness(profile(0.2, 0.12), profile(0.2, 0.12));
        let risk = transition_vocal_risk(Some(high_vocal));
        assert!(risk > 0.8, "risk={risk}");
        let signals = PlanningSignals::from_loudness(Some(0.8), Some(high_vocal));
        assert!(!long_blend_preferred(signals));
        // 和声很强也不能抵消满人声重叠（只影响硬约束之外的排序）。
        let strong_key = PlanningSignals::from_loudness(Some(1.0), Some(high_vocal));
        assert!(!long_blend_preferred(strong_key));
    }

    #[test]
    fn candidate_score_is_weighted_sum_of_components() {
        let score = score_transition_candidate(CandidateSignals {
            tempo: 1.0,
            harmonic: 0.8,
            vocal_risk: 0.2,
            energy_continuity: 0.9,
            structure_alignment: 1.0,
        });
        let expected = 0.25 * 1.0 + 0.25 * 0.8 + 0.20 * 0.8 + 0.15 * 0.9 + 0.15 * 1.0;
        assert!((score.total - expected).abs() < 1e-6);
        assert_eq!(score.vocal, 0.8);
    }

    #[test]
    fn loudness_signals_handle_missing_and_invalid_profiles() {
        assert_eq!(transition_vocal_risk(None), 0.0);
        assert!((loudness_energy_continuity(None) - NEUTRAL_SIGNAL).abs() < 1e-6);
        assert_eq!(profile_vocal_activity(&profile(0.0, 0.0)), 0.0);

        let same = loudness(profile(0.2, 0.0), profile(0.2, 0.0));
        assert!((loudness_energy_continuity(Some(same)) - 1.0).abs() < 1e-6);
        let far = loudness(profile(0.4, 0.0), profile(0.1, 0.0));
        assert!(loudness_energy_continuity(Some(far)) < 0.15);
    }

    #[test]
    fn entry_cue_moves_to_low_vocal_section_only_when_tail_has_vocals() {
        let structure = TrackStructure {
            origin_secs: 0.0,
            energy_per_sec: vec![0.7; 24],
            vocal_per_sec: {
                let mut vocal = vec![0.9f32; 8];
                vocal.extend(vec![0.0f32; 16]);
                vocal
            },
            sections: Vec::new(),
            cue_points: vec![
                test_cue(0.0, CueKind::Entry, 0.7, 0.9),
                test_cue(8.0, CueKind::Breakdown, 0.5, 0.0),
            ],
        };
        let instrumental_tail = select_entry_cue(Some(&structure), 0.0, 0.0);
        assert_eq!(instrumental_tail.time_secs, 0.0);

        let vocal_tail = select_entry_cue(Some(&structure), 0.0, 0.9);
        assert_eq!(vocal_tail.time_secs, 8.0);
        assert_eq!(vocal_tail.kind, Some(CueKind::Breakdown));

        // 没有结构或 cue 超出 16 秒前瞻窗口时保持最早入场点。
        let no_structure = select_entry_cue(None, 0.25, 0.9);
        assert_eq!(no_structure.time_secs, 0.25);
        let late_only = TrackStructure {
            origin_secs: 0.0,
            energy_per_sec: vec![0.7; 32],
            vocal_per_sec: vec![0.0; 32],
            sections: Vec::new(),
            cue_points: vec![test_cue(20.0, CueKind::Breakdown, 0.5, 0.0)],
        };
        assert_eq!(select_entry_cue(Some(&late_only), 0.0, 0.9).time_secs, 0.0);
    }
}
