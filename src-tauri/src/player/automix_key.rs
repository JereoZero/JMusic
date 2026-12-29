//! AutoMix 调性与和声兼容分析（Pro 版 AutoMix 编译）。
//!
//! 这条链路刻意保持轻量：把解码阶段降采样后的单声道样本按短窗做 Goertzel 音高类能量统计，
//! 再与 Krumhansl-Schmuckler 大/小调模板相关得到主调和置信度。置信度不足时调用方应把
//! 调性视为中性，不能拦截播放或选曲；跨曲调性影响只作为软评分。
//!
//! 仅用于 Pro 版 AutoMix 分析/规划/制作人选曲，标准版不编译。

use serde::{Deserialize, Serialize};

/// 可进入规划/选曲评分的调性最低置信度；低于此值时一律当“未知调性”处理。
pub const MIN_KEY_CONFIDENCE: f32 = 0.30;
/// 和声兼容达到该阈值可视为“较和谐”，用于制作人模式同拍速档内优先候选。
pub const HARMONIC_COMPATIBLE_THRESHOLD: f32 = 0.5;
/// 和声兼容低于该阈值视为“明显冲突”，长过渡应主动缩短以降低不协和暴露。
pub const HARMONIC_CLASH_THRESHOLD: f32 = 0.35;
/// 有效调性相关的最低模板相关系数；低于此值认为样本没有足够调性信息。
const MIN_KEY_CORRELATION: f64 = 0.45;
/// 调性估计至少需要的非静音分析帧数。
const MIN_KEY_ACTIVE_FRAMES: usize = 6;
/// 轻量调性估计的帧长/帧移（样本数，输入已降采样到约 11–12 kHz）。
const KEY_FRAME_LEN: usize = 4096;
const KEY_FRAME_HOP: usize = 2048;
/// 参与音高类统计的 MIDI 音高范围：C2(36)..B5(83)，覆盖低音根音到常见流行旋律区。
const KEY_MIDI_START: u8 = 36;
const KEY_MIDI_END: u8 = 83;

/// 调式。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KeyMode {
    Major,
    Minor,
}

/// 单曲调性估计结果。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TrackKey {
    /// 主音音高类：0=C, 1=C#, ... 11=B。
    pub tonic: u8,
    pub mode: KeyMode,
    /// 估计置信度（0..1）；低置信度调用方应当视为未知调性。
    pub confidence: f32,
}

impl TrackKey {
    pub fn new(tonic: u8, mode: KeyMode, confidence: f32) -> Option<Self> {
        (tonic < 12 && confidence.is_finite()).then_some(Self {
            tonic,
            mode,
            confidence: confidence.clamp(0.0, 1.0),
        })
    }

    pub fn is_reliable(&self) -> bool {
        self.tonic < 12 && self.confidence.is_finite() && self.confidence >= MIN_KEY_CONFIDENCE
    }

    /// Camelot 轮盘编号（1..12）。
    pub fn camelot_number(&self) -> Option<u8> {
        if self.tonic >= 12 {
            return None;
        }
        let table = match self.mode {
            KeyMode::Major => &MAJOR_CAMELOT_NUMBERS,
            KeyMode::Minor => &MINOR_CAMELOT_NUMBERS,
        };
        Some(table[self.tonic as usize])
    }

    /// Camelot 字母（大调 B、小调 A）。
    pub fn camelot_letter(&self) -> char {
        match self.mode {
            KeyMode::Major => 'B',
            KeyMode::Minor => 'A',
        }
    }

    /// 形如 `8B` / `8A` 的 Camelot 标签；非法主音返回 `None`。
    pub fn camelot_label(&self) -> Option<String> {
        Some(format!(
            "{}{}",
            self.camelot_number()?,
            self.camelot_letter()
        ))
    }
}

/// 大调主音 0=C..11=B 对应的 Camelot 编号（1B..12B）。
const MAJOR_CAMELOT_NUMBERS: [u8; 12] = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
/// 小调主音 0=C..11=B 对应的 Camelot 编号（1A..12A）。
const MINOR_CAMELOT_NUMBERS: [u8; 12] = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];

/// 两首曲目之间的和声兼容分（0..1）；任一方调性缺失/低置信度时返回 `None`（中性）。
///
/// 评分基于 Camelot 轮盘：同调 1.0、同编号关系大小调 0.85、相邻五度 0.8、
/// 对角一步 0.5、同字母隔两格 0.45，其余 0.15。数值是用于软排序的经验权重，
/// 不是对听感的绝对预测。
pub fn key_compatibility(a: &TrackKey, b: &TrackKey) -> Option<f32> {
    if !a.is_reliable() || !b.is_reliable() {
        return None;
    }
    camelot_compatibility(
        a.camelot_number()?,
        a.camelot_letter(),
        b.camelot_number()?,
        b.camelot_letter(),
    )
}

fn camelot_compatibility(
    a_number: u8,
    a_letter: char,
    b_number: u8,
    b_letter: char,
) -> Option<f32> {
    if !(1..=12).contains(&a_number) || !(1..=12).contains(&b_number) {
        return None;
    }
    if a_number == b_number && a_letter == b_letter {
        return Some(1.0);
    }
    if a_number == b_number {
        return Some(0.85);
    }
    let direct = a_number.abs_diff(b_number);
    let wheel_distance = direct.min(12 - direct);
    let same_letter = a_letter == b_letter;
    Some(match (wheel_distance, same_letter) {
        (1, true) => 0.8,
        (1, false) => 0.5,
        (2, true) => 0.45,
        _ => 0.15,
    })
}

/// 从降采样后的单声道样本（约 11–12 kHz）估计调性；样本不足或无明显调性时返回 `None`。
pub fn estimate_key_from_mono(samples: &[f32], sample_rate: f64) -> Option<TrackKey> {
    if !sample_rate.is_finite()
        || sample_rate < 6_000.0
        || samples.len() < KEY_FRAME_LEN
        || samples.iter().any(|s| !s.is_finite())
    {
        return None;
    }
    let window: Vec<f64> = (0..KEY_FRAME_LEN)
        .map(|i| {
            let phase = 2.0 * std::f64::consts::PI * i as f64 / (KEY_FRAME_LEN - 1) as f64;
            0.5 - 0.5 * phase.cos()
        })
        .collect();
    let coefficients: Vec<f64> = (KEY_MIDI_START..=KEY_MIDI_END)
        .map(|midi| {
            let freq = 440.0 * 2.0_f64.powf((midi as f64 - 69.0) / 12.0);
            (2.0 * std::f64::consts::PI * freq / sample_rate).cos() * 2.0
        })
        .collect();
    let mut frame = vec![0.0f64; KEY_FRAME_LEN];
    let mut aggregate = [0.0f64; 12];
    let mut active_frames = 0usize;
    let mut start = 0usize;
    while start + KEY_FRAME_LEN <= samples.len() {
        let raw = &samples[start..start + KEY_FRAME_LEN];
        let rms = (raw.iter().map(|s| (*s as f64) * (*s as f64)).sum::<f64>()
            / KEY_FRAME_LEN as f64)
            .sqrt();
        if rms >= 1e-4 {
            for (dst, (src, win)) in frame.iter_mut().zip(raw.iter().zip(&window)) {
                *dst = *src as f64 * win;
            }
            let mut chroma = [0.0f64; 12];
            for (bin, &coeff) in coefficients.iter().enumerate() {
                let power = goertzel_power(&frame, coeff).max(0.0);
                let midi = KEY_MIDI_START as usize + bin;
                chroma[midi % 12] += power.sqrt();
            }
            let norm = chroma.iter().map(|v| v * v).sum::<f64>().sqrt();
            if norm > 1e-9 {
                let weight = rms.sqrt();
                for (pc, value) in chroma.iter().enumerate() {
                    aggregate[pc] += *value / norm * weight;
                }
                active_frames += 1;
            }
        }
        start += KEY_FRAME_HOP;
    }
    if active_frames < MIN_KEY_ACTIVE_FRAMES {
        return None;
    }
    let (best_tonic, best_mode, best_corr, second_corr) = best_key_template(&aggregate);
    if !best_corr.is_finite() || best_corr < MIN_KEY_CORRELATION {
        return None;
    }
    let corr_strength =
        ((best_corr - MIN_KEY_CORRELATION) / (1.0 - MIN_KEY_CORRELATION)).clamp(0.0, 1.0);
    let margin_strength = ((best_corr - second_corr).max(0.0) / 0.12).clamp(0.0, 1.0);
    let confidence = (0.55 * margin_strength + 0.45 * corr_strength) as f32;
    TrackKey::new(best_tonic, best_mode, confidence)
}

fn goertzel_power(frame: &[f64], coeff: f64) -> f64 {
    let mut s1 = 0.0f64;
    let mut s2 = 0.0f64;
    for &sample in frame {
        let s0 = sample + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
    }
    s1 * s1 + s2 * s2 - coeff * s1 * s2
}

fn best_key_template(chroma: &[f64; 12]) -> (u8, KeyMode, f64, f64) {
    let mut best = (0u8, KeyMode::Major, f64::MIN, f64::MIN);
    let mut second = f64::MIN;
    for tonic in 0..12u8 {
        for mode in [KeyMode::Major, KeyMode::Minor] {
            let template = match mode {
                KeyMode::Major => &KRUMHANSL_MAJOR,
                KeyMode::Minor => &KRUMHANSL_MINOR,
            };
            let mut aligned = [0.0f64; 12];
            for pc in 0..12u8 {
                aligned[pc as usize] = template[(pc + 12 - tonic) as usize % 12];
            }
            let corr = pearson(chroma, &aligned);
            if corr > best.2 {
                second = best.2;
                best = (tonic, mode, corr, best.2);
            } else if corr > second {
                second = corr;
            }
        }
    }
    (best.0, best.1, best.2, second.max(best.2))
}

fn pearson(a: &[f64; 12], b: &[f64; 12]) -> f64 {
    let mean_a = a.iter().sum::<f64>() / 12.0;
    let mean_b = b.iter().sum::<f64>() / 12.0;
    let mut cov = 0.0f64;
    let mut var_a = 0.0f64;
    let mut var_b = 0.0f64;
    for (x, y) in a.iter().zip(b) {
        let dx = x - mean_a;
        let dy = y - mean_b;
        cov += dx * dy;
        var_a += dx * dx;
        var_b += dy * dy;
    }
    if var_a <= 1e-12 || var_b <= 1e-12 {
        0.0
    } else {
        cov / (var_a * var_b).sqrt()
    }
}

/// Krumhansl-Schmuckler 调性模板，索引 0 对应主音 C。
const KRUMHANSL_MAJOR: [f64; 12] = [
    6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const KRUMHANSL_MINOR: [f64; 12] = [
    6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

#[cfg(test)]
mod tests {
    use super::*;

    fn mix_tones(freqs: &[f64], secs: f64, sample_rate: f64) -> Vec<f32> {
        let n = (secs * sample_rate) as usize;
        (0..n)
            .map(|i| {
                let t = i as f64 / sample_rate;
                let sample = freqs
                    .iter()
                    .map(|f| (2.0 * std::f64::consts::PI * f * t).sin())
                    .sum::<f64>()
                    / freqs.len() as f64;
                (sample * 0.25) as f32
            })
            .collect()
    }

    fn midi_hz(midi: u8) -> f64 {
        440.0 * 2.0_f64.powf((midi as f64 - 69.0) / 12.0)
    }

    fn chord(chord_midis: &[u8], secs: f64, sample_rate: f64) -> Vec<f32> {
        let freqs: Vec<f64> = chord_midis.iter().map(|m| midi_hz(*m)).collect();
        mix_tones(&freqs, secs, sample_rate)
    }

    #[test]
    fn camelot_mapping_matches_standard_wheel() {
        assert_eq!(
            TrackKey::new(0, KeyMode::Major, 1.0)
                .unwrap()
                .camelot_label(),
            Some("8B".to_string())
        );
        assert_eq!(
            TrackKey::new(9, KeyMode::Minor, 1.0)
                .unwrap()
                .camelot_label(),
            Some("8A".to_string())
        );
        assert_eq!(
            TrackKey::new(11, KeyMode::Major, 1.0)
                .unwrap()
                .camelot_label(),
            Some("1B".to_string())
        );
        assert_eq!(
            TrackKey::new(1, KeyMode::Minor, 1.0)
                .unwrap()
                .camelot_label(),
            Some("12A".to_string())
        );
    }

    #[test]
    fn compatibility_scores_same_relative_and_clashing_keys() {
        let c_major = TrackKey::new(0, KeyMode::Major, 0.9).unwrap();
        let a_minor = TrackKey::new(9, KeyMode::Minor, 0.9).unwrap();
        let g_major = TrackKey::new(7, KeyMode::Major, 0.9).unwrap();
        let f_sharp_major = TrackKey::new(6, KeyMode::Major, 0.9).unwrap();
        assert_eq!(key_compatibility(&c_major, &c_major), Some(1.0));
        assert_eq!(key_compatibility(&c_major, &a_minor), Some(0.85));
        assert_eq!(key_compatibility(&c_major, &g_major), Some(0.8));
        assert_eq!(key_compatibility(&c_major, &f_sharp_major), Some(0.15));
        let low = TrackKey::new(0, KeyMode::Major, 0.1).unwrap();
        assert_eq!(key_compatibility(&c_major, &low), None);
    }

    #[test]
    fn estimates_c_major_and_a_minor_progressions() {
        let sr = 11_025.0;
        let mut c_major = Vec::new();
        for chord_notes in [
            &[60u8, 64, 67][..],
            &[65, 69, 72],
            &[67, 71, 74],
            &[60, 64, 67],
        ] {
            c_major.extend(chord(chord_notes, 1.2, sr));
        }
        let c_key = estimate_key_from_mono(&c_major, sr).expect("C major key");
        assert_eq!(c_key.tonic, 0, "got {c_key:?}");
        assert_eq!(c_key.mode, KeyMode::Major, "got {c_key:?}");
        assert!(c_key.is_reliable(), "confidence {}", c_key.confidence);

        let mut a_minor = Vec::new();
        for chord_notes in [
            &[57u8, 60, 64][..],
            &[62, 65, 69],
            &[64, 68, 71],
            &[57, 60, 64],
        ] {
            a_minor.extend(chord(chord_notes, 1.2, sr));
        }
        let a_key = estimate_key_from_mono(&a_minor, sr).expect("A minor key");
        assert_eq!(a_key.tonic, 9, "got {a_key:?}");
        assert_eq!(a_key.mode, KeyMode::Minor, "got {a_key:?}");
        assert!(a_key.is_reliable(), "confidence {}", a_key.confidence);
    }

    #[test]
    fn silence_or_noise_does_not_produce_a_reliable_key() {
        assert!(estimate_key_from_mono(&[0.0f32; 11_025 * 3], 11_025.0).is_none());
        let noise: Vec<f32> = (0..11_025 * 3)
            .map(|i| {
                let x = ((i * 1_103_515_245usize + 12_345) % 65_536) as f32 / 65_536.0 - 0.5;
                x * 0.1
            })
            .collect();
        let key = estimate_key_from_mono(&noise, 11_025.0);
        assert!(key.map_or(true, |k| !k.is_reliable()), "noise key {key:?}");
    }
}
