//! AutoMix 过渡期响度匹配、等功率增益、滤波扫频/交接、人声频段衰减与重叠窗口计算。

use super::super::automix_analysis::LoudnessProfile;
use super::spec::*;

/// 过渡期响度匹配的最大修正幅度（dB），避免把过轻/过响的曲首拉得失真。
pub(crate) const LOUDNESS_MATCH_MAX_DB: f64 = 6.0;
/// 响度匹配修正保持到过渡进度 60%，随后在余下 40% 平滑归零，收尾时下一首回到正常增益。
pub(crate) const MATCH_HOLD_UNTIL: f64 = 0.6;
/// 顺序交接/滤波交接干声入场时的响度对齐预增益释放时长（秒）：
/// 只在下一首明显更响时于入场瞬间压低，再平滑恢复到正常增益，避免干声进入时突然跳响。
pub(crate) const DRY_ENTRY_MATCH_RELEASE_SECS: f64 = 2.5;

/// 两首曲目过渡时的响度与峰值材料（曲尾 A + 曲首 B）。
#[derive(Debug, Clone, Copy)]
pub(crate) struct TransitionLoudness {
    pub(crate) tail: LoudnessProfile,
    pub(crate) head: LoudnessProfile,
}

impl TransitionLoudness {
    pub(crate) fn new(tail: LoudnessProfile, head: LoudnessProfile) -> Option<Self> {
        (tail.is_valid() && head.is_valid()).then_some(Self { tail, head })
    }
}

/// 一次过渡实际采用的响度匹配和人声频段衰减参数。
#[derive(Debug, Clone, Copy)]
pub(crate) struct TransitionMix {
    pub(crate) match_db: f64,
    /// 旧曲人声频段（约 1–4 kHz）自适应最大衰减，dB（≤0）。
    pub(crate) vocal_duck_db: f64,
}

impl TransitionMix {
    pub(crate) fn from_profiles(
        loudness: TransitionLoudness,
        gain_a_db: f64,
        gain_b_db: f64,
    ) -> Self {
        Self {
            match_db: loudness_match_db(loudness.tail, loudness.head, gain_a_db, gain_b_db),
            vocal_duck_db: adaptive_vocal_duck_db(
                loudness.tail,
                loudness.head,
                gain_a_db,
                gain_b_db,
            ),
        }
    }
}

/// 过渡匹配采用的响度电平（线性幅度）：优先 ITU-R BS.1770 K 加权感知 RMS，
/// 旧分析或 K 加权不可用时回退到未加权 RMS，保证缓存/测试数据兼容。
pub(crate) fn loudness_match_level(profile: &LoudnessProfile) -> f64 {
    if profile.perceptual_rms.is_finite() && profile.perceptual_rms > 0.0 {
        profile.perceptual_rms as f64
    } else {
        profile.rms as f64
    }
}

/// 计算当前曲尾与下一首曲首的响度差（dB，已计入两首曲目的 ReplayGain，限制在 ±6 dB）：
/// 正值表示当前曲更响、过渡时压低当前曲；负值表示下一首更响、过渡时压低下一首。
/// 只做衰减不做提升，避免把安静但峰值高的曲目推过满刻度。
pub(crate) fn loudness_match_db(
    tail: LoudnessProfile,
    head: LoudnessProfile,
    gain_a_db: f64,
    gain_b_db: f64,
) -> f64 {
    if !tail.is_valid() || !head.is_valid() {
        return 0.0;
    }
    let gain_a = crate::replay_gain::clamp_gain_db(gain_a_db);
    let gain_b = crate::replay_gain::clamp_gain_db(gain_b_db);
    let a_db = 20.0 * loudness_match_level(&tail).log10() + gain_a;
    let b_db = 20.0 * loudness_match_level(&head).log10() + gain_b;
    (a_db - b_db).clamp(-LOUDNESS_MATCH_MAX_DB, LOUDNESS_MATCH_MAX_DB)
}

/// 干声交接（旧曲已淡出到静音或低通收尾后再进入下一首）的入场响度预增益：
/// 只有下一首更响（`loudness_match_db` 为负）时才在入场瞬间压到旧曲尾响度，
/// 旧曲更响时不反向提升下一首，继续遵守“只衰减较响一轨、不做提升”的响度匹配口径。
pub(crate) fn dry_entry_match_db(match_db: f64) -> f64 {
    if !match_db.is_finite() {
        return 0.0;
    }
    match_db.clamp(-LOUDNESS_MATCH_MAX_DB, 0.0)
}

/// 干声入场响度预增益的平滑释放曲线：t=0 保持完整预增益，t>=release_secs 线性归零，
/// 用 smoothstep 保证起点和终点斜率为 0，避免入场或回到正常增益时出现台阶。
pub(crate) fn dry_entry_match_release_db(
    entry_db: f64,
    elapsed_secs: f64,
    release_secs: f64,
) -> f64 {
    if !entry_db.is_finite() || entry_db >= 0.0 {
        return 0.0;
    }
    if !elapsed_secs.is_finite() || elapsed_secs <= 0.0 {
        return entry_db;
    }
    if !release_secs.is_finite() || release_secs <= 0.0 {
        return 0.0;
    }
    let t = (elapsed_secs / release_secs).clamp(0.0, 1.0);
    let eased = t * t * (3.0 - 2.0 * t);
    entry_db * (1.0 - eased)
}

/// 响度匹配权重：前 60% 保持完整修正，后 40% 用 smoothstep 平滑归零。
pub(crate) fn loudness_match_weight(progress: f64) -> f64 {
    let p = progress.clamp(0.0, 1.0);
    if p <= MATCH_HOLD_UNTIL {
        return 1.0;
    }
    let t = ((p - MATCH_HOLD_UNTIL) / (1.0 - MATCH_HOLD_UNTIL)).clamp(0.0, 1.0);
    1.0 - t * t * (3.0 - 2.0 * t)
}

/// 当前曲被压低时的渐入权重：前 15% 过渡用 smoothstep 从 0 拉到 1，避免过渡起点突然降音量。
pub(crate) fn current_attenuation_weight(progress: f64) -> f64 {
    let t = (progress.clamp(0.0, 1.0) / 0.15).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// 过渡期两轨的额外增益（dB）：
/// - 响度匹配只衰减较响的一轨：当前曲更响时随过渡起点渐入压低当前曲；下一首更响时
///   在前 60% 压低下一首，再用 smoothstep 归零，收尾回到正常增益；
/// - 不再按两轨峰值之和做静态共同衰减（会在等功率交叉中点制造约 3 dB 响度凹陷）；
///   过渡期的峰值余量由 Kira 主轨样本级前瞻限幅器处理，只在混合峰值超过上限时平滑压低。
pub(crate) fn transition_extra_db(
    progress: f64,
    _gain_a_db: f64,
    _gain_b_db: f64,
    mix: Option<TransitionMix>,
    _volume: f32,
) -> (f64, f64) {
    let Some(mix) = mix else {
        return (0.0, 0.0);
    };
    let p = progress.clamp(0.0, 1.0);
    if p >= 1.0 {
        return (0.0, 0.0);
    }
    let (match_a_db, match_b_db) = if mix.match_db > 0.0 {
        (-mix.match_db * current_attenuation_weight(p), 0.0)
    } else {
        (0.0, mix.match_db * loudness_match_weight(p))
    };
    (match_a_db, match_b_db)
}

/// 等功率交叉淡化曲线：A 出、B 入，满足 gain_a² + gain_b² = 1。
pub(crate) fn equal_power_gains(progress: f64) -> (f32, f32) {
    let x = progress.clamp(0.0, 1.0);
    let angle = x * std::f64::consts::FRAC_PI_2;
    (angle.cos() as f32, angle.sin() as f32)
}

/// 过渡的实际重叠时长：目标时长与当前剩余时长取较小值，并至少保留 `min_secs`。
pub(crate) fn effective_overlap_secs_min(
    remaining_secs: f64,
    desired_secs: f64,
    min_secs: f64,
) -> f64 {
    let min = min_secs.max(0.02);
    remaining_secs.clamp(min, desired_secs.max(min))
}

/// 过渡实际重叠还需不超过下一首入场后的剩余时长，避免短曲在交叉淡化尚未完成时结束；
/// 下限按 `min_secs`（普通路径 0.25 秒）保留淡入。
pub(crate) fn effective_overlap_with_next_min(
    remaining_secs: f64,
    desired_secs: f64,
    next_remaining_secs: Option<f64>,
    min_secs: f64,
) -> f64 {
    let overlap = effective_overlap_secs_min(remaining_secs, desired_secs, min_secs);
    let min = min_secs.max(0.02);
    // 下一首剩余时长下限沿用 0.25 秒；直切/微叠等更短档位按自身最小重叠收紧，避免淡入超过下一首长度。
    let next_floor = min.min(0.25);
    match next_remaining_secs.filter(|secs| secs.is_finite()) {
        Some(next_remaining) => {
            let upper = SMOOTH_OVERLAP_SECS.max(desired_secs.max(min));
            overlap.min(next_remaining.clamp(next_floor, upper))
        }
        None => overlap,
    }
}

#[cfg_attr(not(test), allow(dead_code))]
/// 普通柔滑/回退路径的下一首剩余时长限制（保持原有 1 秒下限）。
pub(crate) fn effective_overlap_with_next(
    remaining_secs: f64,
    desired_secs: f64,
    next_remaining_secs: Option<f64>,
) -> f64 {
    effective_overlap_with_next_min(
        remaining_secs,
        desired_secs,
        next_remaining_secs,
        MIN_SMOOTH_OVERLAP_SECS,
    )
}

/// 扣除文件末尾静音后的可听剩余时长（秒）；尾静音数据缺失或非法时退回按文件末尾计算。
pub(crate) fn audible_remaining_secs(remaining_secs: f64, trailing_silence_secs: f64) -> f64 {
    let trailing = if trailing_silence_secs.is_finite() {
        trailing_silence_secs.max(0.0)
    } else {
        0.0
    };
    remaining_secs - trailing
}

/// 滤波冲切扫频曲线：从 20kHz 指数下降到指定终点频率。
pub(crate) fn filter_sweep_cutoff_to(progress: f64, floor_hz: f64) -> f64 {
    let x = progress.clamp(0.0, 1.0);
    let floor = if floor_hz.is_finite() {
        floor_hz.clamp(20.0, FILTER_OPEN_HZ)
    } else {
        FILTER_CLOSED_HZ
    };
    FILTER_OPEN_HZ * (floor / FILTER_OPEN_HZ).powf(x)
}

#[cfg_attr(not(test), allow(dead_code))]
/// 3-1 标准滤波扫频曲线：从 20kHz 指数下降到 520Hz。
pub(crate) fn filter_sweep_cutoff(progress: f64) -> f64 {
    filter_sweep_cutoff_to(progress, FILTER_CLOSED_HZ)
}

/// 3-1 标准滤波的两个阶段时长（秒）：先扫频收紧，再快速交接。
/// 返回值满足 `sweep + handoff <= total_overlap`。
pub(crate) fn filter_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.4);
    if total <= 1.6 {
        return (total * 0.5, total * 0.5);
    }
    let sweep =
        (total - FILTER_DROP_REMAINING_SECS).clamp(FILTER_SWEEP_MIN_SECS, FILTER_SWEEP_MAX_SECS);
    let handoff = (total - sweep).clamp(FILTER_HANDOFF_MIN_SECS, FILTER_HANDOFF_MAX_SECS);
    (sweep, handoff)
}

/// 3-2 快速滤波的两个阶段时长（秒）：短扫频 + 短交接，总时长基本等于 `total_overlap`。
pub(crate) fn filter_fast_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.4);
    if total <= 0.8 {
        return (total * 0.5, total * 0.5);
    }
    let handoff = (total * 0.32).clamp(FILTER_FAST_HANDOFF_MIN_SECS, FILTER_FAST_HANDOFF_MAX_SECS);
    let sweep = (total - handoff).max(0.05);
    (sweep, (total - sweep).max(0.0))
}

/// 4-2 短扫切的两个阶段时长（秒）：大部分时间做短低通扫频，末段短淡出收掉旧曲。
pub(crate) fn cut_sweep_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.3);
    if total <= 0.6 {
        return (total * 0.5, total * 0.5);
    }
    let fade = (total * 0.2).clamp(0.15, 0.4);
    let sweep = (total - fade).max(0.05);
    (sweep, (total - sweep).max(0.0))
}

/// 滤波交接阶段的旧曲淡出增益：raised-cosine 从 1 平滑降到 0，保持低通湿声直至完全静音。
pub(crate) fn filter_handoff_gain(progress: f64) -> f64 {
    let p = progress.clamp(0.0, 1.0);
    0.5 * (1.0 + (std::f64::consts::PI * p).cos())
}

/// 滤波交接短重叠上限（秒）：离线渲染 harness 实测 0.5s 可把 Filter 3-1 能量谷中位从
/// -89.9dB 抬到 +0.9dB，16/19 对达到 ≥ -12dB。
pub(crate) const FILTER_HANDOFF_OVERLAP_MAX_SECS: f64 = 0.5;
/// 短重叠最多占交接淡出时长的比例，避免快速档 3-2 的 0.4–0.8s 交接被重叠占满。
pub(crate) const FILTER_HANDOFF_OVERLAP_FRACTION: f64 = 0.5;
/// 小于该值的重叠视为无意义，直接走原顺序交接。
pub(crate) const FILTER_HANDOFF_OVERLAP_MIN_SECS: f64 = 0.05;

/// 滤波交接的短重叠时长（秒）：新曲保持 `start_offset_b` 不变，在旧曲淡出结束前提前进入
/// 并以同长 raised-cosine 淡入（强起音相应提前）。4-2 短扫切仍需严格对齐拍点，不参与短重叠。
pub(crate) fn filter_handoff_overlap_secs(mode: AutoMixMode, handoff_secs: f64) -> f64 {
    if mode == AutoMixMode::CutSweep || !handoff_secs.is_finite() || handoff_secs <= 0.0 {
        return 0.0;
    }
    (handoff_secs * FILTER_HANDOFF_OVERLAP_FRACTION).clamp(0.0, FILTER_HANDOFF_OVERLAP_MAX_SECS)
}

/// 新曲在短重叠期内的入场增益：从静默按 raised-cosine 平滑升到目标音量。
pub(crate) fn filter_overlap_entry_gain(progress: f64) -> f64 {
    let p = progress.clamp(0.0, 1.0);
    0.5 * (1.0 - (std::f64::consts::PI * p).cos())
}

/// 3-3 轻量长扫的两个阶段时长（秒）：长扫频占大部分窗口，保留 1.8–2.4 秒较长交接。
pub(crate) fn filter_light_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.4);
    if total <= 4.8 {
        return (total * 0.55, total * 0.45);
    }
    let handoff =
        (total * 0.22).clamp(FILTER_LIGHT_HANDOFF_MIN_SECS, FILTER_LIGHT_HANDOFF_MAX_SECS);
    let sweep = (total - handoff).max(0.05);
    (sweep, (total - sweep).max(0.0))
}

/// 连续等功率叠合期间，旧曲人声频段（约 1–4 kHz，中心 2.2 kHz 钟形均衡）的默认最大衰减量：
/// 缺少人声频段分析时退回该值，只让旧曲人声略低，不静音、不做人声分离。
pub(crate) const VOCAL_DUCK_MAX_DB: f64 = -5.0;
/// 自适应人声衰减的幅度范围：无论新曲前奏多强，旧曲人声仍至少让出约 2 dB；
/// 当新曲前奏在 1–4 kHz 明显弱于旧曲时最多压到 -8 dB，避免把旧曲人声压没。
pub(crate) const VOCAL_DUCK_FLOOR_DB: f64 = -2.0;
pub(crate) const VOCAL_DUCK_CEILING_DB: f64 = -8.0;
/// 自适应目标：旧曲衰减后，其人声频段应比新曲曲首人声频段低约 2.5 dB。
pub(crate) const VOCAL_DUCK_TARGET_MARGIN_DB: f64 = 2.5;

/// 根据当前曲尾与下一首曲首的 1–4 kHz 频段能量，计算旧曲人声频段的自适应最大衰减（dB，≤0）。
/// 目标不是固定 -5 dB，而是让旧曲人声频段比新曲前奏低约 2.5 dB：
/// 新曲前奏越弱（人声/中高频越少），旧曲人声压得越深；新曲本身更响时只保留轻微让位。
/// 频段分析缺失或异常时退回默认 -5 dB。
pub(crate) fn adaptive_vocal_duck_db(
    tail: LoudnessProfile,
    head: LoudnessProfile,
    gain_a_db: f64,
    gain_b_db: f64,
) -> f64 {
    const MIN_VOCAL_RMS: f32 = 1e-5;
    if !tail.is_valid()
        || !head.is_valid()
        || !tail.vocal_rms.is_finite()
        || !head.vocal_rms.is_finite()
        || tail.vocal_rms < MIN_VOCAL_RMS
        || head.vocal_rms < MIN_VOCAL_RMS
    {
        return VOCAL_DUCK_MAX_DB;
    }
    let gain_a = crate::replay_gain::clamp_gain_db(gain_a_db);
    let gain_b = crate::replay_gain::clamp_gain_db(gain_b_db);
    let a_vocal_db = 20.0 * (tail.vocal_rms as f64).log10() + gain_a;
    let b_vocal_db = 20.0 * (head.vocal_rms as f64).log10() + gain_b;
    let target = -(a_vocal_db - b_vocal_db + VOCAL_DUCK_TARGET_MARGIN_DB);
    target.clamp(VOCAL_DUCK_CEILING_DB, VOCAL_DUCK_FLOOR_DB)
}

/// 旧曲人声频段衰减包络：进入叠合前 25% 平滑压低，中段保持，最后 25% 平滑释放。
/// `max_db` 为本次过渡自适应得到的最大衰减（≤0）；返回 dB（≤0）。
/// 顺序交接与滤波交接不调用（没有双轨人声互叠）。
pub(crate) fn vocal_duck_gain_db_with_max(progress: f64, max_db: f64) -> f64 {
    pub(crate) fn smoothstep(edge0: f64, edge1: f64, x: f64) -> f64 {
        let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    }
    let p = progress.clamp(0.0, 1.0);
    let max_db = if max_db.is_finite() {
        max_db.clamp(VOCAL_DUCK_CEILING_DB, 0.0)
    } else {
        VOCAL_DUCK_MAX_DB
    };
    let amount = if p < 0.25 {
        smoothstep(0.0, 0.25, p)
    } else if p <= 0.75 {
        1.0
    } else {
        1.0 - smoothstep(0.75, 1.0, p)
    };
    max_db * amount
}

/// 默认幅度的旧曲人声频段衰减包络（兼容既有调用与测试）。
#[cfg(test)]
pub(crate) fn vocal_duck_gain_db(progress: f64) -> f64 {
    vocal_duck_gain_db_with_max(progress, VOCAL_DUCK_MAX_DB)
}

/// 等功率叠合启用低频所有权交换（bass swap）的最短重叠时长：直切/微叠（约 0.3 秒）
/// 只用全频等功率快速交叉，不在此时间尺度内扫低架均衡。
pub(crate) const MIN_BASS_SWAP_OVERLAP_SECS: f64 = 0.8;
/// 低频低架均衡在“让出低频”一侧的最大衰减量（dB）：保留少量低频厚度，
/// 避免 120 Hz 以下被完全切掉后听感发薄。
pub(crate) const BASS_SWAP_CUT_DB: f64 = -10.0;
/// 低频所有权交换区间：前 30% 旧曲独占低频（新曲低架衰减），中间 40% 平滑交接，
/// 后 30% 新曲独占低频（旧曲低架衰减）。
pub(crate) const BASS_SWAP_START: f64 = 0.30;
pub(crate) const BASS_SWAP_END: f64 = 0.70;

/// 当前重叠时长是否足够让低频所有权交换自然完成。
pub(crate) fn bass_swap_enabled_for_overlap(overlap_secs: f64) -> bool {
    overlap_secs.is_finite() && overlap_secs + 1e-9 >= MIN_BASS_SWAP_OVERLAP_SECS
}

/// 等功率双轨叠合期间的低频低架均衡增益（旧曲, 新曲），单位 dB（≤0）：
/// - 0% 时旧曲 0 dB、新曲 `cut_db`（新曲先以中高频进入，不与旧曲低频相撞）；
/// - 中途按 smoothstep 从旧曲独占平滑移交到新曲独占；
/// - 100% 时旧曲 `cut_db`、新曲 0 dB（旧曲已接近静音，新曲恢复完整低频）。
pub(crate) fn bass_swap_gains_db(progress: f64, cut_db: f64) -> (f64, f64) {
    let p = progress.clamp(0.0, 1.0);
    let cut = if cut_db.is_finite() {
        cut_db.clamp(-18.0, 0.0)
    } else {
        BASS_SWAP_CUT_DB
    };
    let t = ((p - BASS_SWAP_START) / (BASS_SWAP_END - BASS_SWAP_START)).clamp(0.0, 1.0);
    let handover = t * t * (3.0 - 2.0 * t);
    (cut * handover, cut * (1.0 - handover))
}
