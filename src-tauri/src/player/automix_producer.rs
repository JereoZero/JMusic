//! 制作人模式（Pro 版随机热播）选曲核心。
//!
//! 只改写「随机热播」的下一首选择，不新增播放档位/按钮：
//! 1. 以当前曲 BPM 为锚点，先按归一化拍速差从紧到宽分档筛选候选；
//! 2. 在最先命中的最紧档位候选池内，按随机热播权重（播放次数分档）加权随机；
//! 3. 当前曲或所有候选都缺少可靠拍速分析时，回退为普通随机热播加权选曲，绝不卡住；
//! 4. 拍速匹配优先级高于热度：较宽档位里热播 3 倍权重的歌，不会压过较紧档位里的歌。
use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::automix_analysis::{tempo_relative_mismatch, TrackAnalysis};
use super::automix_key::{key_compatibility, TrackKey, HARMONIC_COMPATIBLE_THRESHOLD};

/// 一次选曲最多顺手补分析多少首尚未索引的候选，避免阻塞下一次预解码/播放。
pub(crate) const PRODUCER_ANALYZE_BATCH: usize = 6;

/// 拍速差档位：归一化相对差（已做 2× / 0.5× 八度等价）由紧到宽。
/// - tight：约 ±2%（128 BPM 约 ±2.5 BPM）
/// - close：约 ±4%（128 BPM 约 ±5 BPM）
/// - wide：约 ±7%（128 BPM 约 ±9 BPM）
pub(crate) const PRODUCER_TEMPO_TIERS: [(&str, f64); 3] =
    [("tight", 0.02), ("close", 0.04), ("wide", 0.07)];

/// 前端传入的候选歌曲；`play_count` 来自播放次数真源（缺失按 0 处理）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProducerCandidate {
    pub path: String,
    #[serde(default)]
    pub play_count: i64,
}

/// 选曲结果：`path = None` 仅表示候选为空。
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProducerPick {
    pub path: Option<String>,
    /// 选曲层级/回退原因，用于日志观测。
    pub reason: String,
    /// 命中的档位名（tight / close / wide）或 none。
    pub tier: String,
    pub bpm_a: Option<f64>,
    pub bpm_b: Option<f64>,
    pub mismatch: Option<f64>,
    /// 当前曲与选中候选的和声兼容分；任一方调性缺失/低置信度时为 None。
    pub key_compatibility: Option<f32>,
    pub candidate_count: usize,
    pub analyzed_count: usize,
}

/// 与前端 `getHotPlayWeight` 完全一致的播放热度权重：
/// 基础 1 份；>50 次 2 份；>200 次 3 份（封顶）。
pub(crate) fn hot_play_weight(play_count: i64) -> u32 {
    if play_count <= 50 {
        1
    } else if play_count <= 200 {
        2
    } else {
        3
    }
}

#[derive(Clone, Copy)]
struct WeightedCandidate<'a> {
    candidate: &'a ProducerCandidate,
    bpm_b: f64,
    mismatch: f64,
    weight: u32,
    key_compat: Option<f32>,
}

fn pick_weighted(entries: &[WeightedCandidate<'_>], roll: f64) -> usize {
    let total: u64 = entries.iter().map(|entry| entry.weight as u64).sum();
    let normalized_roll = if roll.is_finite() {
        roll.clamp(0.0, 0.999_999_999)
    } else {
        0.0
    };
    let target = normalized_roll * total as f64;
    let mut accumulated = 0.0f64;
    for (index, entry) in entries.iter().enumerate() {
        accumulated += entry.weight as f64;
        if target < accumulated {
            return index;
        }
    }
    entries.len().saturating_sub(1)
}

/// 纯函数选曲：`reliable_bpm_of(path)` 只对分析可靠（置信度达标）的候选返回 BPM。
/// `roll` 为 [0, 1) 随机数，用于加权随机；相同输入与 roll 可复现。
#[cfg(test)]
pub(crate) fn select_producer_next<F>(
    current_path: &str,
    current_bpm: Option<f64>,
    candidates: &[ProducerCandidate],
    reliable_bpm_of: F,
    roll: f64,
) -> ProducerPick
where
    F: Fn(&str) -> Option<f64>,
{
    select_producer_next_with_key(
        current_path,
        current_bpm,
        None,
        candidates,
        reliable_bpm_of,
        |_| None,
        roll,
    )
}

/// 带和声兼容评分的制作人选曲：拍速档位优先级不变，只在最先命中的同一档位内
/// 优先选择和声兼容达到阈值的候选（再按热度权重随机）；同档没有兼容候选时
/// 退回该档全部候选，低置信度/缺失调性一律视为中性，不会阻断选曲。
pub(crate) fn select_producer_next_with_key<F, K>(
    current_path: &str,
    current_bpm: Option<f64>,
    current_key: Option<TrackKey>,
    candidates: &[ProducerCandidate],
    reliable_bpm_of: F,
    reliable_key_of: K,
    roll: f64,
) -> ProducerPick
where
    F: Fn(&str) -> Option<f64>,
    K: Fn(&str) -> Option<TrackKey>,
{
    let pool: Vec<&ProducerCandidate> = candidates
        .iter()
        .filter(|candidate| candidate.path != current_path)
        .collect();
    let candidate_count = pool.len();
    if candidate_count == 0 {
        return ProducerPick {
            path: None,
            reason: "no_candidates".to_string(),
            tier: "none".to_string(),
            bpm_a: current_bpm,
            bpm_b: None,
            mismatch: None,
            key_compatibility: None,
            candidate_count,
            analyzed_count: 0,
        };
    }

    let analyzed: Vec<(&ProducerCandidate, f64, Option<TrackKey>)> = pool
        .iter()
        .filter_map(|&candidate| {
            let bpm = reliable_bpm_of(&candidate.path)?;
            let key = reliable_key_of(&candidate.path);
            (bpm.is_finite() && bpm > 0.0).then_some((candidate, bpm, key))
        })
        .collect();
    let analyzed_count = analyzed.len();

    let Some(bpm_a) = current_bpm.filter(|bpm| bpm.is_finite() && *bpm > 0.0) else {
        let entries: Vec<WeightedCandidate<'_>> = pool
            .iter()
            .map(|candidate| WeightedCandidate {
                candidate,
                bpm_b: 0.0,
                mismatch: f64::NAN,
                weight: hot_play_weight(candidate.play_count),
                key_compat: None,
            })
            .collect();
        let chosen = &entries[pick_weighted(&entries, roll)];
        return ProducerPick {
            path: Some(chosen.candidate.path.clone()),
            reason: "fallback_current_unanalyzed".to_string(),
            tier: "none".to_string(),
            bpm_a: None,
            bpm_b: None,
            mismatch: None,
            key_compatibility: None,
            candidate_count,
            analyzed_count,
        };
    };

    for (tier_name, limit) in PRODUCER_TEMPO_TIERS {
        let tier_entries: Vec<WeightedCandidate<'_>> = analyzed
            .iter()
            .filter_map(|&(candidate, bpm_b, candidate_key)| {
                let mismatch = tempo_relative_mismatch(bpm_a, bpm_b)?;
                let key_compat = current_key
                    .zip(candidate_key)
                    .and_then(|(a, b)| key_compatibility(&a, &b));
                (mismatch <= limit + 1e-9).then_some(WeightedCandidate {
                    candidate,
                    bpm_b,
                    mismatch,
                    weight: hot_play_weight(candidate.play_count),
                    key_compat,
                })
            })
            .collect();
        if tier_entries.is_empty() {
            continue;
        }
        let key_preferred: Vec<WeightedCandidate<'_>> = tier_entries
            .iter()
            .copied()
            .filter(|entry| {
                entry
                    .key_compat
                    .is_some_and(|score| score >= HARMONIC_COMPATIBLE_THRESHOLD)
            })
            .collect();
        let chosen_pool = if key_preferred.is_empty() {
            &tier_entries
        } else {
            &key_preferred
        };
        let chosen = &chosen_pool[pick_weighted(chosen_pool, roll)];
        return ProducerPick {
            path: Some(chosen.candidate.path.clone()),
            reason: format!("tempo_{tier_name}"),
            tier: tier_name.to_string(),
            bpm_a: Some(bpm_a),
            bpm_b: Some(chosen.bpm_b),
            mismatch: Some(chosen.mismatch),
            key_compatibility: chosen.key_compat,
            candidate_count,
            analyzed_count,
        };
    }

    // 有分析但没有落入任何可混拍速档位：回退普通随机热播，仍按热度权重加权。
    let entries: Vec<WeightedCandidate<'_>> = pool
        .iter()
        .map(|candidate| WeightedCandidate {
            candidate,
            bpm_b: 0.0,
            mismatch: f64::NAN,
            weight: hot_play_weight(candidate.play_count),
            key_compat: None,
        })
        .collect();
    let chosen = &entries[pick_weighted(&entries, roll)];
    ProducerPick {
        path: Some(chosen.candidate.path.clone()),
        reason: "fallback_no_tempo_match".to_string(),
        tier: "none".to_string(),
        bpm_a: Some(bpm_a),
        bpm_b: None,
        mismatch: None,
        key_compatibility: None,
        candidate_count,
        analyzed_count,
    }
}

/// 从尚未分析的候选里挑最多 `budget` 首补做分析：按热度权重从高到低，同权重按路径稳定排序。
pub(crate) fn select_analysis_batch(
    current_path: &str,
    candidates: &[ProducerCandidate],
    analyzed: &HashSet<String>,
    budget: usize,
) -> Vec<String> {
    if budget == 0 {
        return Vec::new();
    }
    let mut missing: Vec<&ProducerCandidate> = candidates
        .iter()
        .filter(|candidate| candidate.path != current_path && !analyzed.contains(&candidate.path))
        .collect();
    missing.sort_by(|a, b| {
        hot_play_weight(b.play_count)
            .cmp(&hot_play_weight(a.play_count))
            .then_with(|| a.path.cmp(&b.path))
    });
    missing
        .into_iter()
        .take(budget)
        .map(|candidate| candidate.path.clone())
        .collect()
}

/// 转换可靠 BPM：仅置信度达标且数值合法时返回。
pub(crate) fn reliable_bpm(analysis: &TrackAnalysis) -> Option<f64> {
    analysis.is_reliable().then_some(analysis.bpm)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidate(path: &str, play_count: i64) -> ProducerCandidate {
        ProducerCandidate {
            path: path.to_string(),
            play_count,
        }
    }

    fn bpm_map(entries: &[(&str, f64)]) -> impl Fn(&str) -> Option<f64> {
        let map: std::collections::HashMap<String, f64> = entries
            .iter()
            .map(|(path, bpm)| (path.to_string(), *bpm))
            .collect();
        move |path: &str| map.get(path).copied()
    }

    fn key_map(entries: &[(&str, TrackKey)]) -> impl Fn(&str) -> Option<TrackKey> {
        let map: std::collections::HashMap<String, TrackKey> = entries
            .iter()
            .map(|(path, key)| (path.to_string(), *key))
            .collect();
        move |path: &str| map.get(path).copied()
    }

    fn key(tonic: u8, mode: super::super::automix_key::KeyMode, confidence: f32) -> TrackKey {
        TrackKey {
            tonic,
            mode,
            confidence,
        }
    }

    #[test]
    fn hot_play_weight_matches_frontend_tiers() {
        assert_eq!(hot_play_weight(-1), 1);
        assert_eq!(hot_play_weight(0), 1);
        assert_eq!(hot_play_weight(50), 1);
        assert_eq!(hot_play_weight(51), 2);
        assert_eq!(hot_play_weight(200), 2);
        assert_eq!(hot_play_weight(201), 3);
        assert_eq!(hot_play_weight(10_000), 3);
    }

    #[test]
    fn tempo_tier_priority_beats_hot_play_weight() {
        // 127 BPM（差 0.79%）落在 tight；120 BPM（差 6.25%）只在 wide，即使播放次数最高也不能压过 tight。
        let candidates = [candidate("/hot-wide.mp3", 500), candidate("/tight.mp3", 0)];
        let bpm = bpm_map(&[("/hot-wide.mp3", 120.0), ("/tight.mp3", 127.0)]);
        let pick = select_producer_next("/current.mp3", Some(128.0), &candidates, &bpm, 0.0);
        assert_eq!(pick.path.as_deref(), Some("/tight.mp3"));
        assert_eq!(pick.tier, "tight");
        assert_eq!(pick.reason, "tempo_tight");
        assert!((pick.mismatch.expect("mismatch") - 1.0 / 128.0).abs() < 1e-9);
        assert_eq!(pick.bpm_a, Some(128.0));
        assert_eq!(pick.bpm_b, Some(127.0));
    }

    #[test]
    fn closest_non_empty_tier_wins_before_close_and_wide() {
        let candidates = [
            candidate("/wide.mp3", 500),
            candidate("/close.mp3", 500),
            candidate("/tight-a.mp3", 0),
            candidate("/tight-b.mp3", 0),
        ];
        let bpm = bpm_map(&[
            ("/wide.mp3", 120.0),
            ("/close.mp3", 124.0),
            ("/tight-a.mp3", 127.5),
            ("/tight-b.mp3", 128.5),
        ]);
        // roll=0 选 tight 池中第一首；tight 池存在时 close/wide 即使热度更高也不参与。
        let pick = select_producer_next("/current.mp3", Some(128.0), &candidates, &bpm, 0.0);
        assert_eq!(pick.path.as_deref(), Some("/tight-a.mp3"));
        assert_eq!(pick.tier, "tight");

        // 去掉 tight 后命中 close，而不是 wide 或热度更高的 wide。
        let candidates = [
            candidate("/wide.mp3", 500),
            candidate("/close-a.mp3", 0),
            candidate("/close-b.mp3", 60),
        ];
        let bpm = bpm_map(&[
            ("/wide.mp3", 120.0),
            ("/close-a.mp3", 124.0),
            ("/close-b.mp3", 124.0),
        ]);
        let pick = select_producer_next("/current.mp3", Some(128.0), &candidates, &bpm, 0.0);
        assert_eq!(pick.tier, "close");
        assert!(pick.path.is_some());
    }

    #[test]
    fn weighted_random_uses_hot_weights_only_inside_selected_tier() {
        let candidates = [
            candidate("/light.mp3", 0),   // 权重 1
            candidate("/heavy.mp3", 300), // 权重 3
        ];
        let bpm = bpm_map(&[("/light.mp3", 128.0), ("/heavy.mp3", 127.0)]);
        // 总权重 4：roll=0.2 → target=0.8 < 1 选轻量；roll=0.3 → target=1.2 落入 heavy。
        let light = select_producer_next("/current.mp3", Some(128.0), &candidates, &bpm, 0.2);
        assert_eq!(light.path.as_deref(), Some("/light.mp3"));
        let heavy = select_producer_next("/current.mp3", Some(128.0), &candidates, &bpm, 0.3);
        assert_eq!(heavy.path.as_deref(), Some("/heavy.mp3"));
        // 边界：roll 接近 1 必落最后一首，roll 0 必落第一首。
        assert_eq!(
            select_producer_next("/current.mp3", Some(128.0), &candidates, &bpm, 0.0)
                .path
                .as_deref(),
            Some("/light.mp3")
        );
        assert_eq!(
            select_producer_next("/current.mp3", Some(128.0), &candidates, &bpm, 0.999)
                .path
                .as_deref(),
            Some("/heavy.mp3")
        );
    }

    #[test]
    fn normalized_tempo_keeps_octave_equivalents_in_tight_tier() {
        // 64 BPM 与 128 BPM 八度等价，应视为 tight 而不是 50% 失配。
        let candidates = [candidate("/half.mp3", 0), candidate("/unrelated.mp3", 500)];
        let bpm = bpm_map(&[("/half.mp3", 64.0), ("/unrelated.mp3", 100.0)]);
        let pick = select_producer_next("/current.mp3", Some(128.0), &candidates, &bpm, 0.999);
        assert_eq!(pick.path.as_deref(), Some("/half.mp3"));
        assert_eq!(pick.tier, "tight");
        assert_eq!(pick.mismatch, Some(0.0));
    }

    #[test]
    fn fallback_is_weighted_hot_pick_when_current_or_candidates_are_unanalyzed() {
        let candidates = [
            candidate("/light.mp3", 10),
            candidate("/heavy.mp3", 300),
            candidate("/current.mp3", 999), // 当前曲即使传入也必须排除
        ];
        let bpm = bpm_map(&[("/light.mp3", 128.0), ("/heavy.mp3", 90.0)]);

        let no_current_bpm = select_producer_next("/current.mp3", None, &candidates, &bpm, 0.3);
        assert_eq!(no_current_bpm.path.as_deref(), Some("/heavy.mp3"));
        assert_eq!(no_current_bpm.reason, "fallback_current_unanalyzed");
        assert_eq!(no_current_bpm.tier, "none");
        assert_eq!(no_current_bpm.candidate_count, 2);

        // 两首候选都已分析但都与当前曲不兼容：回退普通随机热播，仍按热度加权。
        let unmatched = [candidate("/light.mp3", 10), candidate("/heavy.mp3", 300)];
        let unmatched_bpm = bpm_map(&[("/light.mp3", 100.0), ("/heavy.mp3", 90.0)]);
        let no_match =
            select_producer_next("/current.mp3", Some(128.0), &unmatched, &unmatched_bpm, 0.3);
        assert_eq!(no_match.path.as_deref(), Some("/heavy.mp3"));
        assert_eq!(no_match.reason, "fallback_no_tempo_match");
        assert_eq!(no_match.analyzed_count, 2);
    }

    #[test]
    fn excludes_current_and_returns_none_only_for_empty_pool() {
        let empty: [ProducerCandidate; 0] = [];
        let pick = select_producer_next("/current.mp3", Some(128.0), &empty, |_| Some(128.0), 0.5);
        assert_eq!(pick.path, None);
        assert_eq!(pick.reason, "no_candidates");

        let only_current = [candidate("/current.mp3", 100)];
        let pick = select_producer_next(
            "/current.mp3",
            Some(128.0),
            &only_current,
            |_| Some(128.0),
            0.5,
        );
        assert_eq!(pick.path, None);
        assert_eq!(pick.reason, "no_candidates");
    }

    #[test]
    fn key_compatible_candidate_beats_hotter_clashing_candidate_in_same_tempo_tier() {
        use super::super::automix_key::KeyMode;
        let candidates = [
            candidate("/clash-hot.mp3", 500),
            candidate("/compat.mp3", 0),
        ];
        let bpm = bpm_map(&[("/clash-hot.mp3", 128.0), ("/compat.mp3", 127.0)]);
        let keys = key_map(&[
            ("/clash-hot.mp3", key(6, KeyMode::Major, 0.9)), // F# 大调，与 C 大调冲突
            ("/compat.mp3", key(7, KeyMode::Major, 0.9)),    // G 大调，相邻五度兼容
        ]);
        let pick = select_producer_next_with_key(
            "/current.mp3",
            Some(128.0),
            Some(key(0, KeyMode::Major, 0.9)),
            &candidates,
            &bpm,
            &keys,
            0.999,
        );
        assert_eq!(pick.path.as_deref(), Some("/compat.mp3"));
        assert_eq!(pick.tier, "tight");
        assert_eq!(pick.key_compatibility, Some(0.8));
    }

    #[test]
    fn same_tier_falls_back_to_hot_weight_when_no_key_compatible_candidate() {
        use super::super::automix_key::KeyMode;
        let candidates = [candidate("/light.mp3", 0), candidate("/clash-hot.mp3", 500)];
        let bpm = bpm_map(&[("/light.mp3", 128.0), ("/clash-hot.mp3", 127.0)]);
        let keys = key_map(&[
            ("/light.mp3", key(6, KeyMode::Major, 0.9)),
            ("/clash-hot.mp3", key(6, KeyMode::Major, 0.9)),
        ]);
        let pick = select_producer_next_with_key(
            "/current.mp3",
            Some(128.0),
            Some(key(0, KeyMode::Major, 0.9)),
            &candidates,
            &bpm,
            &keys,
            0.999,
        );
        // 同档没有和声兼容候选：退回该档全量热度加权，不阻断选曲。
        assert_eq!(pick.path.as_deref(), Some("/clash-hot.mp3"));
        assert_eq!(pick.tier, "tight");
        assert_eq!(pick.key_compatibility, Some(0.15));
    }

    #[test]
    fn tempo_tier_priority_still_beats_key_compatibility() {
        use super::super::automix_key::KeyMode;
        let candidates = [
            candidate("/tight-clash.mp3", 0),
            candidate("/wide-compat.mp3", 0),
        ];
        let bpm = bpm_map(&[("/tight-clash.mp3", 128.0), ("/wide-compat.mp3", 120.0)]);
        let keys = key_map(&[
            ("/tight-clash.mp3", key(6, KeyMode::Major, 0.9)),
            ("/wide-compat.mp3", key(7, KeyMode::Major, 0.9)),
        ]);
        let pick = select_producer_next_with_key(
            "/current.mp3",
            Some(128.0),
            Some(key(0, KeyMode::Major, 0.9)),
            &candidates,
            &bpm,
            &keys,
            0.0,
        );
        // 和声兼容只用于同拍速档位内排序，不能让 wide 档压过 tight 档。
        assert_eq!(pick.path.as_deref(), Some("/tight-clash.mp3"));
        assert_eq!(pick.tier, "tight");
        assert_eq!(pick.key_compatibility, Some(0.15));
    }

    #[test]
    fn low_confidence_or_missing_key_is_neutral_in_producer_pick() {
        use super::super::automix_key::KeyMode;
        let candidates = [
            candidate("/unknown.mp3", 0),
            candidate("/low-conf.mp3", 500),
        ];
        let bpm = bpm_map(&[("/unknown.mp3", 128.0), ("/low-conf.mp3", 127.0)]);
        let keys = key_map(&[("/low-conf.mp3", key(6, KeyMode::Major, 0.1))]);
        let pick = select_producer_next_with_key(
            "/current.mp3",
            Some(128.0),
            Some(key(0, KeyMode::Major, 0.9)),
            &candidates,
            &bpm,
            &keys,
            0.999,
        );
        assert_eq!(pick.path.as_deref(), Some("/low-conf.mp3"));
        assert_eq!(pick.key_compatibility, None);
    }

    #[test]
    fn analysis_batch_prefers_hot_candidates_and_skips_known_paths() {
        let candidates = [
            candidate("/a.mp3", 0),
            candidate("/b.mp3", 60),
            candidate("/c.mp3", 300),
            candidate("/d.mp3", 300),
            candidate("/current.mp3", 1000),
        ];
        let analyzed: HashSet<String> = ["/d.mp3".to_string()].into_iter().collect();
        let batch = select_analysis_batch("/current.mp3", &candidates, &analyzed, 2);
        assert_eq!(batch, vec!["/c.mp3".to_string(), "/b.mp3".to_string()]);
        assert!(select_analysis_batch("/current.mp3", &candidates, &analyzed, 0).is_empty());
    }
}
