//! AutoMix 结构分析：把前 45 秒频谱包络压缩成逐秒能量/人声活动度、乐句级段落与可用 cue 点。
//! 这是轻量结构估计（不是独立声源分离或完整曲式识别），用于过渡规划与选曲评分；
//! 分析缺失时调用方必须保持原有兜底行为。

use serde::{Deserialize, Serialize};

use super::automix_analysis::TrackAnalysis;

/// 归一化到 0..1 的能量动态下限（相对窗口内最响秒约 -36 dB）。
const ENERGY_FLOOR_DB: f32 = -36.0;
/// 1–4 kHz 人声频段占全频 RMS 的最低比例；低于此值视为无明显人声活动。
const VOCAL_RATIO_FLOOR: f32 = 0.06;
/// 人声频段占比映射到 0..1 的跨度：比例达到 floor + span 时为满活动度。
const VOCAL_RATIO_SPAN: f32 = 0.30;
/// 段落判定阈值：低能量前奏、尾奏、间奏，以及高能量峰值段。
const INTRO_MAX_ENERGY: f32 = 0.45;
const OUTRO_MAX_ENERGY: f32 = 0.40;
const BREAKDOWN_MAX_ENERGY: f32 = 0.28;
const PEAK_MIN_ENERGY: f32 = 0.60;
const BUILD_ENERGY_DELTA: f32 = 0.10;
/// 结构分析至少需要 4 秒才具备段落上下文。
const MIN_STRUCTURE_SECS: usize = 4;

/// 乐句级段落类型。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SectionKind {
    Intro,
    Build,
    Peak,
    Steady,
    Breakdown,
    Outro,
}

/// 段落区间（秒）及其平均能量/人声活动度（0..1）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EnergySection {
    pub start_secs: f64,
    pub end_secs: f64,
    pub energy: f32,
    pub vocal_activity: f32,
    pub kind: SectionKind,
}

/// cue 点用途：首可听/乐句入场、段落切换、进入高能段、进入低能间奏。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CueKind {
    Entry,
    SectionChange,
    Peak,
    Breakdown,
}

/// 乐句边界的可用 cue 点；时间已换算为曲目绝对秒。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CuePoint {
    pub time_secs: f64,
    pub kind: CueKind,
    pub energy: f32,
    pub vocal_activity: f32,
}

/// 单曲结构摘要；`energy_per_sec[i]` 对应 `[origin_secs + i, origin_secs + i + 1)`。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct TrackStructure {
    #[serde(default)]
    pub origin_secs: f64,
    #[serde(default)]
    pub energy_per_sec: Vec<f32>,
    #[serde(default)]
    pub vocal_per_sec: Vec<f32>,
    #[serde(default)]
    pub sections: Vec<EnergySection>,
    #[serde(default)]
    pub cue_points: Vec<CuePoint>,
}

impl TrackStructure {
    /// 当分析窗口因长前导静音被后移时，把绝对时间字段平移到曲目时间轴。
    pub(crate) fn shifted(&self, offset_secs: f64) -> Self {
        if !offset_secs.is_finite() || offset_secs <= 0.0 {
            return self.clone();
        }
        let mut out = self.clone();
        out.origin_secs += offset_secs;
        for section in &mut out.sections {
            section.start_secs += offset_secs;
            section.end_secs += offset_secs;
        }
        for cue in &mut out.cue_points {
            cue.time_secs += offset_secs;
        }
        out
    }

    pub fn energy_at(&self, secs: f64) -> Option<f32> {
        self.per_sec_at(&self.energy_per_sec, secs)
    }

    pub fn vocal_at(&self, secs: f64) -> Option<f32> {
        self.per_sec_at(&self.vocal_per_sec, secs)
    }

    fn per_sec_at(&self, values: &[f32], secs: f64) -> Option<f32> {
        if values.is_empty() || !secs.is_finite() {
            return None;
        }
        let index = (secs - self.origin_secs).floor();
        if index < 0.0 {
            return None;
        }
        values.get(index as usize).copied()
    }
}

/// 把分析窗口逐秒 RMS 归一化为能量 0..1（对数动态，窗口内最响秒为 1）。
pub fn normalize_energy_per_sec(full_rms: &[f32]) -> Option<Vec<f32>> {
    let peak = full_rms
        .iter()
        .copied()
        .filter(|value| value.is_finite())
        .fold(0.0f32, f32::max);
    if !peak.is_finite() || peak <= 1e-6 {
        return None;
    }
    Some(
        full_rms
            .iter()
            .map(|&rms| {
                let ratio = if rms.is_finite() && rms > 0.0 {
                    (rms / peak).max(1e-4)
                } else {
                    1e-4
                };
                ((20.0 * ratio.log10() - ENERGY_FLOOR_DB) / -ENERGY_FLOOR_DB).clamp(0.0, 1.0)
            })
            .collect(),
    )
}

/// 把逐秒人声频段占比（vocal_rms / full_rms）映射为 0..1 活动度。
pub fn vocal_activity_per_sec(full_rms: &[f32], vocal_rms: &[f32]) -> Vec<f32> {
    full_rms
        .iter()
        .zip(vocal_rms.iter())
        .map(|(&full, &vocal)| {
            if !full.is_finite() || !vocal.is_finite() || full <= 1e-6 || vocal <= 0.0 {
                return 0.0;
            }
            let ratio = vocal / full;
            ((ratio - VOCAL_RATIO_FLOOR) / VOCAL_RATIO_SPAN).clamp(0.0, 1.0)
        })
        .collect()
}

fn smooth3(values: &[f32]) -> Vec<f32> {
    let n = values.len();
    if n == 0 {
        return Vec::new();
    }
    (0..n)
        .map(|i| {
            let start = i.saturating_sub(1);
            let end = (i + 1).min(n - 1);
            let sum: f32 = values[start..=end].iter().copied().sum();
            sum / (end - start + 1) as f32
        })
        .collect()
}

fn per_second_rms(envelope: &[f32], hop: usize, bins: usize) -> Vec<f32> {
    (0..bins)
        .map(|bin| {
            let start = bin * hop;
            let frames = &envelope[start..start + hop];
            let mean_sq =
                frames.iter().map(|&v| (v as f64) * (v as f64)).sum::<f64>() / frames.len() as f64;
            mean_sq.sqrt() as f32
        })
        .collect()
}

fn phrase_boundaries(analysis: &TrackAnalysis, origin_secs: f64, end_secs: f64) -> Vec<f64> {
    let first = analysis.first_audible.max(origin_secs);
    let grid = analysis.beat_grid();
    let have_downbeat = analysis.is_reliable() && grid.has_reliable_downbeat();
    let phrase_secs = if analysis.is_reliable() && analysis.bpm > 0.0 {
        (60.0 / analysis.bpm * grid.phrase_beats() as f64).clamp(4.0, 16.0)
    } else {
        8.0
    };
    let start = if have_downbeat {
        grid.phrase_start_at_or_after(first).unwrap_or(first)
    } else {
        first
    };
    let mut boundaries = Vec::new();
    if start >= end_secs {
        return boundaries;
    }
    boundaries.push(start);
    let mut cursor = start + if have_downbeat { phrase_secs } else { 16.0 };
    while cursor < end_secs - 0.5 {
        boundaries.push(cursor);
        cursor += phrase_secs;
    }
    boundaries.push(end_secs);
    boundaries
}

fn mean_range(values: &[f32], origin_secs: f64, start_secs: f64, end_secs: f64) -> f32 {
    if values.is_empty() {
        return 0.0;
    }
    let first = ((start_secs - origin_secs).floor() as i64).max(0) as usize;
    let last = (((end_secs - origin_secs).ceil() as i64) - 1).min(values.len() as i64 - 1);
    if last < first as i64 {
        return 0.0;
    }
    let slice = &values[first..=last as usize];
    slice.iter().copied().sum::<f32>() / slice.len() as f32
}

fn classify_section(
    index: usize,
    last_index: usize,
    energy: f32,
    prev_energy: Option<f32>,
) -> SectionKind {
    if index == 0 && energy < INTRO_MAX_ENERGY {
        return SectionKind::Intro;
    }
    if index == last_index && energy < OUTRO_MAX_ENERGY {
        return SectionKind::Outro;
    }
    if energy < BREAKDOWN_MAX_ENERGY {
        return SectionKind::Breakdown;
    }
    if energy >= PEAK_MIN_ENERGY {
        return SectionKind::Peak;
    }
    if prev_energy.is_some_and(|prev| energy >= prev + BUILD_ENERGY_DELTA) {
        return SectionKind::Build;
    }
    SectionKind::Steady
}

/// 从逐秒能量/人声活动度与节拍网格构造段落和 cue 点；纯函数，便于离线单测。
pub fn build_track_structure(
    origin_secs: f64,
    energy_per_sec: Vec<f32>,
    vocal_per_sec: Vec<f32>,
    analysis: &TrackAnalysis,
) -> Option<TrackStructure> {
    if energy_per_sec.len() < MIN_STRUCTURE_SECS || vocal_per_sec.len() != energy_per_sec.len() {
        return None;
    }
    let end_secs = origin_secs + energy_per_sec.len() as f64;
    let boundaries = phrase_boundaries(analysis, origin_secs, end_secs);
    if boundaries.len() < 2 {
        return None;
    }

    let mut sections: Vec<EnergySection> = Vec::new();
    for pair in boundaries.windows(2) {
        let start_secs = pair[0];
        let end_secs = pair[1];
        if end_secs - start_secs <= 0.25 {
            continue;
        }
        let energy = mean_range(&energy_per_sec, origin_secs, start_secs, end_secs);
        let vocal_activity = mean_range(&vocal_per_sec, origin_secs, start_secs, end_secs);
        let index = sections.len();
        let prev_energy = sections.last().map(|section| section.energy);
        let kind = classify_section(index, boundaries.len() - 2, energy, prev_energy);
        if let Some(last) = sections.last_mut().filter(|last| last.kind == kind) {
            let old_len = last.end_secs - last.start_secs;
            let new_len = end_secs - start_secs;
            let total = old_len + new_len;
            if total > 0.0 {
                last.energy =
                    (last.energy * old_len as f32 + energy * new_len as f32) / total as f32;
                last.vocal_activity = (last.vocal_activity * old_len as f32
                    + vocal_activity * new_len as f32)
                    / total as f32;
            }
            last.end_secs = end_secs;
        } else {
            sections.push(EnergySection {
                start_secs,
                end_secs,
                energy,
                vocal_activity,
                kind,
            });
        }
    }
    let last_index = sections.len().saturating_sub(1);
    // 合并后最后一段才确定是尾段：对单段/尾段再校正一次 Intro/Outro/Steady 判定。
    if let Some(last) = sections.last_mut() {
        if last.kind == SectionKind::Steady && last.energy < OUTRO_MAX_ENERGY && last_index > 0 {
            last.kind = SectionKind::Outro;
        }
    }
    if sections.is_empty() {
        return None;
    }

    let mut cue_points = Vec::new();
    for (index, section) in sections.iter().enumerate() {
        let kind = if index == 0 {
            CueKind::Entry
        } else if section.kind != sections[index - 1].kind {
            match section.kind {
                SectionKind::Peak => CueKind::Peak,
                SectionKind::Breakdown => CueKind::Breakdown,
                _ => CueKind::SectionChange,
            }
        } else {
            continue;
        };
        cue_points.push(CuePoint {
            time_secs: section.start_secs,
            kind,
            energy: section.energy,
            vocal_activity: section.vocal_activity,
        });
    }
    Some(TrackStructure {
        origin_secs,
        energy_per_sec,
        vocal_per_sec,
        sections,
        cue_points,
    })
}

/// 从完整分析窗口的逐段 RMS 包络构造结构摘要；窗口不足/全静音时返回 None。
pub fn analyze_track_structure(
    full_envelope: &[f32],
    vocal_envelope: &[f32],
    envelope_rate: f64,
    analysis: &TrackAnalysis,
) -> Option<TrackStructure> {
    if !envelope_rate.is_finite() || envelope_rate <= 0.0 {
        return None;
    }
    let hop = (envelope_rate.round() as usize).max(1);
    let bins = full_envelope.len() / hop;
    if bins < MIN_STRUCTURE_SECS || vocal_envelope.len() < bins * hop {
        return None;
    }
    let full_rms = per_second_rms(full_envelope, hop, bins);
    let vocal_rms = per_second_rms(vocal_envelope, hop, bins);
    let energy = normalize_energy_per_sec(&full_rms)?;
    let vocal = vocal_activity_per_sec(&full_rms, &vocal_rms);
    build_track_structure(0.0, smooth3(&energy), smooth3(&vocal), analysis)
}

#[cfg(test)]
use super::automix_analysis::BeatGrid;

#[cfg(test)]
fn is_phrase_aligned(grid: &BeatGrid, secs: f64) -> bool {
    if !grid.is_reliable() || !grid.has_reliable_downbeat() || !secs.is_finite() {
        return false;
    }
    let Some(boundary) = grid.phrase_start_at_or_before(secs) else {
        return false;
    };
    (boundary - secs).abs() <= 0.06
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::player::automix_analysis::{BeatGrid, TrackAnalysis};

    fn grid_analysis() -> TrackAnalysis {
        TrackAnalysis {
            bpm: 120.0,
            confidence: 0.9,
            beat_phase: 0.0,
            first_audible: 0.0,
            strong_entry: 0.0,
            beats_per_bar: 4,
            downbeat_index: 0,
            downbeat_confidence: 0.9,
            phrase_bars: 4,
            key: None,
            structure: None,
        }
    }

    #[test]
    fn energy_and_vocal_normalization_stays_bounded_and_handles_silence() {
        assert!(normalize_energy_per_sec(&[0.0, 0.0, 0.0, 0.0]).is_none());
        let energy = normalize_energy_per_sec(&[0.01, 0.1, 0.5, 0.5]).expect("energy");
        assert!(energy.iter().all(|value| (0.0..=1.0).contains(value)));
        assert!((energy[3] - 1.0).abs() < 1e-6);
        assert!((energy[1] - 0.612).abs() < 0.02, "{energy:?}");
        assert!(energy[0] < 0.4);

        let vocal = vocal_activity_per_sec(&[0.5, 0.5, 0.5], &[0.0, 0.15, 0.5]);
        assert_eq!(vocal[0], 0.0);
        assert!((vocal[1] - 0.8).abs() < 1e-5, "{vocal:?}");
        assert_eq!(vocal[2], 1.0);
    }

    #[test]
    fn structure_finds_intro_peak_and_outro_with_phrase_aligned_cues() {
        let analysis = grid_analysis();
        // 120 BPM / 4/4 / 4 小节：乐句 8 秒。24 秒结构：8 秒前奏、8 秒高能峰值、8 秒尾奏。
        let mut energy = vec![0.18; 8];
        energy.extend(vec![0.92; 8]);
        energy.extend(vec![0.20; 8]);
        let mut vocal = vec![0.05; 8];
        vocal.extend(vec![0.85; 8]);
        vocal.extend(vec![0.10; 8]);
        let structure = build_track_structure(0.0, energy, vocal, &analysis).expect("structure");
        let kinds: Vec<SectionKind> = structure.sections.iter().map(|s| s.kind).collect();
        assert_eq!(
            kinds,
            vec![SectionKind::Intro, SectionKind::Peak, SectionKind::Outro]
        );
        assert_eq!(structure.sections[0].start_secs, 0.0);
        assert!((structure.sections[1].start_secs - 8.0).abs() < 0.01);
        assert!((structure.sections[2].start_secs - 16.0).abs() < 0.01);

        let kinds: Vec<CueKind> = structure.cue_points.iter().map(|cue| cue.kind).collect();
        assert_eq!(
            kinds,
            vec![CueKind::Entry, CueKind::Peak, CueKind::SectionChange]
        );
        assert!(structure
            .cue_points
            .iter()
            .all(|cue| is_phrase_aligned(&analysis.beat_grid(), cue.time_secs)));
        assert!((structure.sections[1].energy - 0.92).abs() < 0.02);
        assert!(structure.sections[1].vocal_activity > 0.8);
    }

    #[test]
    fn structure_shift_and_window_queries_follow_absolute_timeline() {
        let analysis = grid_analysis();
        let energy = vec![0.2; 8].into_iter().chain(vec![0.8; 8]).collect();
        let vocal = vec![0.1; 16];
        let structure = build_track_structure(0.0, energy, vocal, &analysis).expect("structure");
        let shifted = structure.shifted(12.5);
        assert_eq!(shifted.origin_secs, 12.5);
        assert_eq!(shifted.sections[0].start_secs, 12.5);
        assert!((shifted.cue_points[1].time_secs - 20.5).abs() < 0.01);
        assert!(shifted.energy_at(12.0).is_none());
        assert!(shifted.energy_at(13.0).is_some());
        assert!((shifted.vocal_at(13.0).expect("vocal") - 0.1).abs() < 1e-6);
    }

    #[test]
    fn analyze_track_structure_reads_envelopes_and_skips_short_windows() {
        let analysis = grid_analysis();
        let rate = 100.0;
        let mut full = Vec::with_capacity(24 * 100);
        let mut vocal = Vec::with_capacity(24 * 100);
        for sec in 0..24 {
            let level = if (8..16).contains(&sec) { 0.5 } else { 0.05 };
            let vocal_level = if (8..16).contains(&sec) { 0.35 } else { 0.001 };
            full.extend(std::iter::repeat(level).take(100));
            vocal.extend(std::iter::repeat(vocal_level).take(100));
        }
        let structure = analyze_track_structure(&full, &vocal, rate, &analysis).expect("structure");
        assert_eq!(structure.energy_per_sec.len(), 24);
        assert!(structure.energy_per_sec[10] > structure.energy_per_sec[2]);
        assert!(structure.vocal_per_sec[10] > structure.vocal_per_sec[2]);
        assert!(analyze_track_structure(&full[..200], &vocal[..200], rate, &analysis).is_none());
    }
}
