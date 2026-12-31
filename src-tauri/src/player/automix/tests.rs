use super::*;

use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::sync::Semaphore;

use super::super::automix_analysis::{BeatGrid, LoudnessProfile, TrackAnalysis};
use super::super::automix_key::{KeyMode, TrackKey};
use super::super::automix_producer::ProducerCandidate;
use super::super::automix_scoring::PlanningSignals;
use super::super::automix_structure::{
    CueKind, CuePoint, EnergySection, SectionKind, TrackStructure,
};

#[test]
fn normalize_prewarm_paths_dedupes_and_keeps_order() {
    let paths = normalize_prewarm_paths(vec![
        String::new(),
        "b.mp3".to_string(),
        "a.mp3".to_string(),
        "b.mp3".to_string(),
        "c.mp3".to_string(),
        "a.mp3".to_string(),
    ]);
    assert_eq!(paths, vec!["b.mp3", "a.mp3", "c.mp3"]);
}

#[test]
fn prewarm_progress_records_outcomes() {
    let mut progress = AutoMixPrewarmProgress::running(4, 7);
    progress.record(PrewarmOutcome::Cached);
    progress.record(PrewarmOutcome::Analyzed);
    progress.record(PrewarmOutcome::Failed);
    progress.record(PrewarmOutcome::Analyzed);
    assert_eq!(progress.run_id, 7);
    assert_eq!(progress.status, PrewarmStatus::Running);
    assert_eq!(progress.total, 4);
    assert_eq!(progress.processed, 4);
    assert_eq!(progress.analyzed, 2);
    assert_eq!(progress.cached, 1);
    assert_eq!(progress.failed, 1);
    let json = serde_json::to_value(&progress).expect("serialize prewarm progress");
    assert_eq!(json["status"], "running");
    assert_eq!(json["runId"], 7);
    assert_eq!(json["processed"], 4);
}

#[tokio::test]
async fn library_prewarm_reports_missing_files_and_completes() {
    let shared = AutoMixShared::new();
    let paths = vec![
        "automix-prewarm-missing-a.flac".to_string(),
        "automix-prewarm-missing-b.flac".to_string(),
    ];
    let run_id = shared.prewarm_epoch.fetch_add(1, Ordering::AcqRel) + 1;
    *shared.prewarm_progress.lock().await = AutoMixPrewarmProgress::running(paths.len(), run_id);
    shared.run_library_prewarm(paths, run_id, None).await;
    let progress = shared.prewarm_status().await;
    assert_eq!(progress.status, PrewarmStatus::Completed);
    assert_eq!(progress.run_id, run_id);
    assert_eq!(progress.total, 2);
    assert_eq!(progress.processed, 2);
    assert_eq!(progress.analyzed, 0);
    assert_eq!(progress.cached, 0);
    assert_eq!(progress.failed, 2);
}

#[tokio::test]
async fn library_prewarm_skips_persisted_index_without_decoding() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("prewarm-cached.wav");
    std::fs::write(&audio_path, b"not-real-audio-bytes").expect("write fixture");
    let path = audio_path.to_string_lossy().to_string();
    let (db, _db_tmp) = crate::database::test_support::setup_db().await;
    let shared = AutoMixShared::with_database(db);
    shared.persist_analysis(&path, &test_analysis(128.0)).await;
    let run_id = shared.prewarm_epoch.fetch_add(1, Ordering::AcqRel) + 1;
    *shared.prewarm_progress.lock().await = AutoMixPrewarmProgress::running(1, run_id);
    shared.run_library_prewarm(vec![path], run_id, None).await;
    let progress = shared.prewarm_status().await;
    assert_eq!(progress.status, PrewarmStatus::Completed);
    assert_eq!(progress.total, 1);
    assert_eq!(progress.processed, 1);
    assert_eq!(progress.cached, 1);
    assert_eq!(progress.analyzed, 0);
    assert_eq!(progress.failed, 0);
}

#[tokio::test]
async fn library_prewarm_ignores_superseded_run() {
    let shared = AutoMixShared::new();
    shared.prewarm_epoch.store(2, Ordering::Release);
    *shared.prewarm_progress.lock().await = AutoMixPrewarmProgress::running(5, 2);
    shared
        .run_library_prewarm(vec!["stale-missing.flac".to_string()], 1, None)
        .await;
    let progress = shared.prewarm_status().await;
    assert_eq!(progress.status, PrewarmStatus::Running);
    assert_eq!(progress.run_id, 2);
    assert_eq!(progress.total, 5);
    assert_eq!(progress.processed, 0);
    assert_eq!(progress.failed, 0);
}

#[test]
fn bounded_cache_evicts_least_recently_used() {
    let mut cache = BoundedCache::new(2);
    cache.insert("a".to_string(), Some(1));
    cache.insert("b".to_string(), Some(2));
    // 访问 a 后，b 成为最久未使用项；插入 c 应淘汰 b。
    assert_eq!(cache.get("a"), Some(Some(1)));
    cache.insert("c".to_string(), Some(3));
    assert!(cache.contains("a"));
    assert!(!cache.contains("b"));
    assert!(cache.contains("c"));
    // 失败负缓存也可命中，避免重复分析同一坏文件。
    cache.insert("bad".to_string(), None);
    assert!(cache.contains("bad"));
    assert_eq!(cache.get("bad"), Some(None));
    assert!(!cache.contains("a"));
    assert!(cache.contains("c"));
}

#[tokio::test]
async fn cached_analysis_deduplicates_and_negatively_caches() {
    let cache: CachedAnalysis<u32> = CachedAnalysis::new(4);
    let permits = Semaphore::new(2);
    let calls = std::sync::atomic::AtomicUsize::new(0);
    let first = cache.get_or_load(
        "same",
        &permits,
        || true,
        |_| async {
            calls.fetch_add(1, Ordering::SeqCst);
            tokio::time::sleep(Duration::from_millis(30)).await;
            Some(7u32)
        },
    );
    let second = cache.get_or_load(
        "same",
        &permits,
        || true,
        |_| async {
            calls.fetch_add(1, Ordering::SeqCst);
            tokio::time::sleep(Duration::from_millis(30)).await;
            Some(7u32)
        },
    );
    let (a, b) = tokio::join!(first, second);
    assert_eq!(a, Some(7));
    assert_eq!(b, Some(7));
    assert_eq!(calls.load(Ordering::SeqCst), 1);

    let failed_calls = std::sync::atomic::AtomicUsize::new(0);
    let miss = cache
        .get_or_load(
            "bad",
            &permits,
            || true,
            |_| async {
                failed_calls.fetch_add(1, Ordering::SeqCst);
                None
            },
        )
        .await;
    let again = cache
        .get_or_load(
            "bad",
            &permits,
            || true,
            |_| async {
                failed_calls.fetch_add(1, Ordering::SeqCst);
                None
            },
        )
        .await;
    assert_eq!(miss, None);
    assert_eq!(again, None);
    assert_eq!(failed_calls.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn cached_analysis_cancels_stale_waiter_before_loading() {
    use std::sync::atomic::AtomicBool;

    let cache = Arc::new(CachedAnalysis::<u32>::new(4));
    let permits = Arc::new(Semaphore::new(1));
    let held = permits.clone().acquire_owned().await.expect("permit");
    let current = Arc::new(AtomicBool::new(true));
    let loads = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let task = {
        let cache = cache.clone();
        let permits = permits.clone();
        let current = current.clone();
        let loads_bg = loads.clone();
        tokio::spawn(async move {
            cache
                .get_or_load(
                    "k",
                    permits.as_ref(),
                    move || current.load(Ordering::SeqCst),
                    move |_| async move {
                        loads_bg.fetch_add(1, Ordering::SeqCst);
                        Some(9u32)
                    },
                )
                .await
        })
    };
    tokio::time::sleep(Duration::from_millis(30)).await;
    assert_eq!(loads.load(Ordering::SeqCst), 0);
    current.store(false, Ordering::SeqCst);
    drop(held);
    assert_eq!(task.await.expect("task"), None);
    assert_eq!(loads.load(Ordering::SeqCst), 0);
    assert!(!cache.contains("k").await);
}

#[test]
fn equal_power_curve_keeps_constant_power() {
    for step in 0..=20 {
        let progress = step as f64 / 20.0;
        let (a, b) = equal_power_gains(progress);
        let power = a * a + b * b;
        assert!(
            (power - 1.0).abs() < 1e-4,
            "progress {progress} power {power}"
        );
    }
    assert_eq!(equal_power_gains(0.0), (1.0, 0.0));
    let (a, b) = equal_power_gains(1.0);
    assert!(a.abs() < 1e-6);
    assert!((b - 1.0).abs() < 1e-6);
}

#[test]
fn filter_handoff_gain_fades_smoothly_to_silence() {
    assert_close(filter_handoff_gain(0.0), 1.0, 1e-9, "start");
    assert_close(filter_handoff_gain(0.5), 0.5, 1e-9, "mid");
    assert_close(filter_handoff_gain(1.0), 0.0, 1e-9, "end");
    let mut prev = f64::INFINITY;
    for step in 0..=20 {
        let gain = filter_handoff_gain(step as f64 / 20.0);
        assert!(gain <= prev + 1e-12, "gain must be monotonic decreasing");
        prev = gain;
    }
}

#[test]
fn filter_short_overlap_is_bounded_and_excludes_cut_sweep() {
    let (_, standard_handoff) = FilterTuning::for_mode(AutoMixMode::Filter)
        .expect("standard tuning")
        .phases(SMOOTH_OVERLAP_SECS);
    let standard_overlap = filter_handoff_overlap_secs(AutoMixMode::Filter, standard_handoff);
    assert_close(standard_overlap, 0.5, 1e-9, "standard overlap cap");

    let (_, light_handoff) = FilterTuning::for_mode(AutoMixMode::FilterLight)
        .expect("light tuning")
        .phases(FILTER_LIGHT_TOTAL_SECS);
    let light_overlap = filter_handoff_overlap_secs(AutoMixMode::FilterLight, light_handoff);
    assert_close(light_overlap, 0.5, 1e-9, "light overlap cap");

    let (_, fast_handoff) = FilterTuning::for_mode(AutoMixMode::FilterFast)
        .expect("fast tuning")
        .phases(FILTER_FAST_TOTAL_SECS);
    let fast_overlap = filter_handoff_overlap_secs(AutoMixMode::FilterFast, fast_handoff);
    assert!(fast_overlap > 0.0);
    assert!(fast_overlap <= fast_handoff * FILTER_HANDOFF_OVERLAP_FRACTION + 1e-12);
    assert!(fast_overlap <= FILTER_HANDOFF_OVERLAP_MAX_SECS);

    assert_close(
        filter_handoff_overlap_secs(AutoMixMode::CutSweep, 0.4),
        0.0,
        1e-12,
        "cut sweep stays beat aligned",
    );
    assert_close(
        filter_handoff_overlap_secs(AutoMixMode::Filter, 0.0),
        0.0,
        1e-12,
        "zero handoff",
    );
}

#[test]
fn filter_overlap_entry_gain_rises_smoothly() {
    assert_close(filter_overlap_entry_gain(0.0), 0.0, 1e-9, "start");
    assert_close(filter_overlap_entry_gain(0.5), 0.5, 1e-9, "mid");
    assert_close(filter_overlap_entry_gain(1.0), 1.0, 1e-9, "end");
    let mut prev = -1.0;
    for step in 0..=20 {
        let gain = filter_overlap_entry_gain(step as f64 / 20.0);
        assert!(gain >= prev - 1e-12, "gain must be monotonic increasing");
        prev = gain;
    }
    for step in 0..=20 {
        let p = step as f64 / 20.0;
        assert_close(
            filter_overlap_entry_gain(p),
            1.0 - filter_handoff_gain(p),
            1e-9,
            "raised cosine pair",
        );
    }
}

#[test]
fn smooth_sequential_handoff_fades_are_bounded_and_distinct() {
    let standard = AutoMixMode::Smooth
        .smooth_handoff_fade_secs()
        .expect("standard smooth handoff");
    let short = AutoMixMode::SmoothShort
        .smooth_handoff_fade_secs()
        .expect("short smooth handoff");
    let natural = AutoMixMode::SmoothNatural
        .smooth_handoff_fade_secs()
        .expect("natural smooth handoff");
    assert_close(standard, SMOOTH_STANDARD_HANDOFF_SECS, 1e-9, "standard");
    assert_close(short, SMOOTH_SHORT_HANDOFF_SECS, 1e-9, "short");
    assert_close(natural, SMOOTH_NATURAL_HANDOFF_SECS, 1e-9, "natural");
    assert!(standard > short && short > natural && natural >= MIN_SMOOTH_HANDOFF_SECS);
    // 顺序交接不再做 8/4/1.5 秒等功率重叠，标准档淡出需明显短于旧 8 秒长交叉。
    assert!(standard < SMOOTH_OVERLAP_SECS * 0.5);
    // 1-4 长融保留等功率长交叉；节拍/滤波/切点不进入顺序交接分支。
    assert!(AutoMixMode::SmoothLong.smooth_handoff_fade_secs().is_none());
    assert!(AutoMixMode::Beat.smooth_handoff_fade_secs().is_none());
    assert!(AutoMixMode::Filter.smooth_handoff_fade_secs().is_none());
    assert!(AutoMixMode::CutBeat.smooth_handoff_fade_secs().is_none());
}

fn profile(rms: f32, peak: f32) -> LoudnessProfile {
    LoudnessProfile {
        rms,
        vocal_rms: rms,
        perceptual_rms: 0.0,
        peak,
        first_audible: 0.0,
        trailing_silence: 0.0,
    }
}

fn profile_with_vocal(rms: f32, vocal_rms: f32, peak: f32) -> LoudnessProfile {
    LoudnessProfile {
        rms,
        vocal_rms,
        perceptual_rms: 0.0,
        peak,
        first_audible: 0.0,
        trailing_silence: 0.0,
    }
}

fn assert_close(actual: f64, expected: f64, tol: f64, label: &str) {
    assert!(
        (actual - expected).abs() <= tol,
        "{label}: actual {actual}, expected {expected}"
    );
}

#[test]
fn loudness_match_accounts_for_gain_and_clamps_to_six_db() {
    // 曲尾比曲首响一倍：下一首提升约 +6 dB。
    assert_close(
        loudness_match_db(profile(0.4, 0.9), profile(0.2, 0.7), 0.0, 0.0),
        6.0,
        1e-9,
        "boost clamp",
    );
    // 曲首反而更响：下一首压低约 -6 dB。
    assert_close(
        loudness_match_db(profile(0.2, 0.7), profile(0.4, 0.9), 0.0, 0.0),
        -6.0,
        1e-9,
        "attenuate clamp",
    );
    // 未触及限幅时按真实 RMS 比例修正：0.4 vs 0.35 = +1.16 dB。
    let expected = 20.0 * (0.4f64 / 0.35).log10();
    assert_close(
        loudness_match_db(profile(0.4, 0.9), profile(0.35, 0.8), 0.0, 0.0),
        expected,
        1e-6,
        "ratio",
    );
    // ReplayGain 已把下一首提升到与当前曲相同响度时，不应再重复提升。
    let exact_double_gain_db = 20.0 * 2.0f64.log10();
    assert_close(
        loudness_match_db(
            profile(0.4, 0.9),
            profile(0.2, 0.7),
            0.0,
            exact_double_gain_db,
        ),
        0.0,
        1e-6,
        "replaygain aware",
    );
    // 无效响度不修正。
    assert_eq!(
        loudness_match_db(profile(0.0, 0.0), profile(0.2, 0.7), 0.0, 0.0),
        0.0
    );
}

#[test]
fn loudness_match_prefers_perceptual_rms_and_falls_back_to_rms() {
    let mut tail = profile(0.4, 0.9);
    tail.perceptual_rms = 0.2;
    let mut head = profile(0.2, 0.7);
    head.perceptual_rms = 0.2;
    assert_close(
        loudness_match_db(tail, head, 0.0, 0.0),
        0.0,
        1e-9,
        "K 加权相同时不修正，即使未加权 RMS 相差 6 dB",
    );
    let mut perceptually_softer = profile(0.2, 0.7);
    perceptually_softer.perceptual_rms = 0.1;
    let expected = 20.0 * 2.0f64.log10();
    assert_close(
        loudness_match_db(tail, perceptually_softer, 0.0, 0.0),
        expected.clamp(-LOUDNESS_MATCH_MAX_DB, LOUDNESS_MATCH_MAX_DB),
        1e-6,
        "按 K 加权比例修正",
    );
    // 旧缓存或 K 加权不可用时回退未加权 RMS。
    let legacy_tail = profile(0.4, 0.9);
    let legacy_head = profile(0.2, 0.7);
    assert_close(
        loudness_match_db(legacy_tail, legacy_head, 0.0, 0.0),
        expected.clamp(-LOUDNESS_MATCH_MAX_DB, LOUDNESS_MATCH_MAX_DB),
        1e-6,
        "回退 RMS",
    );
    assert_close(
        loudness_match_level(&legacy_tail),
        0.4,
        1e-6,
        "fallback level",
    );
    assert_close(loudness_match_level(&tail), 0.2, 1e-6, "perceptual level");
}

#[test]
fn equal_power_midpoint_has_no_common_attenuation() {
    let mix = Some(TransitionMix {
        match_db: 0.0,
        vocal_duck_db: VOCAL_DUCK_MAX_DB,
    });
    for step in 0..=100 {
        let progress = step as f64 / 100.0;
        assert_eq!(
            transition_extra_db(progress, 0.0, 0.0, mix, 1.0),
            (0.0, 0.0),
            "progress {progress}"
        );
    }
    let (fa, fb) = equal_power_gains(0.5);
    // 等功率中点两轨各 -3 dB 叠加后总功率仍为 1，不再追加共同衰减制造响度凹陷。
    assert_close(
        (fa as f64).powi(2) + (fb as f64).powi(2),
        1.0,
        1e-6,
        "mid power",
    );
    assert_eq!(transition_extra_db(0.5, 0.0, 0.0, None, 1.0), (0.0, 0.0));
}

#[test]
fn dry_entry_match_only_attenuates_louder_next_track() {
    assert_close(dry_entry_match_db(3.0), 0.0, 1e-9, "next quieter: no boost");
    assert_close(dry_entry_match_db(-2.5), -2.5, 1e-9, "next louder");
    assert_close(
        dry_entry_match_db(-20.0),
        -LOUDNESS_MATCH_MAX_DB,
        1e-9,
        "clamped to max attenuation",
    );
    assert_close(dry_entry_match_db(f64::NAN), 0.0, 1e-9, "nan");
    assert_close(dry_entry_match_db(f64::INFINITY), 0.0, 1e-9, "inf");
}

#[test]
fn dry_entry_match_release_eases_to_zero_with_small_steps() {
    let entry = -5.0;
    assert_close(
        dry_entry_match_release_db(entry, 0.0, DRY_ENTRY_MATCH_RELEASE_SECS),
        entry,
        1e-9,
        "start holds trim",
    );
    assert_close(
        dry_entry_match_release_db(
            entry,
            DRY_ENTRY_MATCH_RELEASE_SECS * 0.5,
            DRY_ENTRY_MATCH_RELEASE_SECS,
        ),
        entry * 0.5,
        1e-9,
        "midpoint",
    );
    assert_close(
        dry_entry_match_release_db(
            entry,
            DRY_ENTRY_MATCH_RELEASE_SECS,
            DRY_ENTRY_MATCH_RELEASE_SECS,
        ),
        0.0,
        1e-9,
        "released",
    );
    assert_close(
        dry_entry_match_release_db(entry, 99.0, DRY_ENTRY_MATCH_RELEASE_SECS),
        0.0,
        1e-9,
        "past end",
    );
    // 正向匹配值（更安静的一首）不应作为干声入场预增益使用。
    assert_close(
        dry_entry_match_release_db(3.0, 0.0, DRY_ENTRY_MATCH_RELEASE_SECS),
        0.0,
        1e-9,
        "positive ignored",
    );
    // 整个释放过程单调向 0 收敛，10ms 步进足够小，不会产生可闻增益台阶。
    let mut previous = dry_entry_match_release_db(entry, 0.0, DRY_ENTRY_MATCH_RELEASE_SECS);
    let mut max_step = 0.0f64;
    for index in 1..=400 {
        let elapsed = index as f64 * 0.01;
        let value = dry_entry_match_release_db(entry, elapsed, DRY_ENTRY_MATCH_RELEASE_SECS);
        assert!(value >= previous - 1e-9, "non-monotonic at {elapsed}s");
        assert!(value <= 0.0 + 1e-9, "must not exceed 0 dB: {value}");
        max_step = max_step.max((value - previous).abs());
        previous = value;
    }
    assert!(max_step < 0.08, "10ms step too large: {max_step}");
}

#[test]
fn loudness_match_never_boosts_and_decays_next_attenuation_after_sixty_percent() {
    // 当前曲更响（+6 dB）：压低当前曲，前 15% 渐入；下一首不提升。
    let a_louder = Some(TransitionMix {
        match_db: 6.0,
        vocal_duck_db: VOCAL_DUCK_MAX_DB,
    });
    assert_eq!(
        transition_extra_db(0.0, 0.0, 0.0, a_louder, 1.0),
        (0.0, 0.0)
    );
    let (start_a, start_b) = transition_extra_db(0.01, 0.0, 0.0, a_louder, 1.0);
    assert!(start_a > -0.2 && start_a < 0.0, "start ramp {start_a}");
    assert_eq!(start_b, 0.0, "start next {start_b}");
    let (mid_a, mid_b) = transition_extra_db(0.5, 0.0, 0.0, a_louder, 1.0);
    assert_close(mid_a, -6.0, 1e-9, "mid current");
    assert_eq!(mid_b, 0.0, "mid next");

    // 下一首更响（-6 dB）：前 60% 压低下一首，随后平滑归零，当前曲不被额外压低。
    let b_louder = Some(TransitionMix {
        match_db: -6.0,
        vocal_duck_db: VOCAL_DUCK_MAX_DB,
    });
    let (early_a, early_b) = transition_extra_db(0.3, 0.0, 0.0, b_louder, 1.0);
    assert_eq!(early_a, 0.0, "current not attenuated");
    assert_close(early_b, -6.0, 1e-9, "next attenuated");
    // 下一首的 -6 dB 修正保持到 60%，之后平滑回零。
    let (hold_a, hold_b) = transition_extra_db(0.6, 0.0, 0.0, b_louder, 1.0);
    assert_eq!(hold_a, 0.0);
    assert_close(hold_b, -6.0, 1e-9, "held until 60%");
    assert_eq!(loudness_match_weight(0.2), 1.0);
    assert_eq!(loudness_match_weight(0.6), 1.0);
    assert!(loudness_match_weight(0.8) > 0.0 && loudness_match_weight(0.8) < 1.0);
    assert_eq!(loudness_match_weight(1.0), 0.0);

    // 遍历全程：没有任何正向提升，且只对较响的一轨施加不超过 6 dB 的衰减。
    for mix in [a_louder, b_louder] {
        let Some(mix) = mix else { continue };
        for step in 0..=100 {
            let progress = step as f64 / 100.0;
            let (ea, eb) = transition_extra_db(progress, 0.0, 0.0, Some(mix), 1.0);
            assert!(
                ea <= 1e-9 && eb <= 1e-9,
                "progress {progress}: boost {ea}/{eb}"
            );
            assert!(
                ea >= -6.0 - 1e-9 && eb >= -6.0 - 1e-9,
                "progress {progress}: excessive trim {ea}/{eb}"
            );
            if progress >= 1.0 {
                assert_eq!((ea, eb), (0.0, 0.0));
                continue;
            }
            let expected_match_a = if mix.match_db > 0.0 {
                -mix.match_db * current_attenuation_weight(progress)
            } else {
                0.0
            };
            let expected_match_b = if mix.match_db < 0.0 {
                mix.match_db * loudness_match_weight(progress)
            } else {
                0.0
            };
            assert_close(ea, expected_match_a, 1e-9, "current match");
            assert_close(eb, expected_match_b, 1e-9, "next match");
        }
    }
}

#[tokio::test]
async fn failed_source_allows_gapless_fallback() {
    let automix = AutoMixShared::new();
    automix.store_mode(AutoMixMode::Smooth);
    assert!(owns_transition(&automix, Some("/music/next.mp3")));

    let generation = automix.try_arm("/music/next.mp3").await.expect("arm");
    assert!(automix.is_busy());
    automix
        .mark_failed(generation, Some("/music/next.mp3".to_string()))
        .await;

    assert!(!automix.is_busy());
    assert!(!owns_transition(&automix, Some("/music/next.mp3")));
}

#[tokio::test]
async fn preparing_other_source_clears_failed_fallback() {
    let automix = AutoMixShared::new();
    automix.store_mode(AutoMixMode::Smooth);
    let generation = automix.try_arm("/music/next.mp3").await.expect("arm");
    automix
        .mark_failed(generation, Some("/music/next.mp3".to_string()))
        .await;

    // 同一路径重新 prepare 不重试 AutoMix，仍由 Gapless 兜底
    note_prepared(&automix, "/music/next.mp3").await;
    assert!(!owns_transition(&automix, Some("/music/next.mp3")));
    assert!(automix.try_arm("/music/next.mp3").await.is_none());

    // 换成另一首后清除旧失败标记，允许重新尝试 AutoMix
    note_prepared(&automix, "/music/other.mp3").await;
    assert!(owns_transition(&automix, Some("/music/next.mp3")));
    assert!(automix.try_arm("/music/next.mp3").await.is_some());
}

#[test]
fn schedule_report_quantifies_early_wait_and_handoff_latency() {
    let base = Instant::now();
    let probe = transition_schedule_probe(10.0, 9.994, base).expect("probe");
    let report = transition_schedule_report(&probe, 10.001, base + Duration::from_millis(4))
        .expect("report");
    assert!((report.exit_late_ms - (-6.0)).abs() < 1e-6, "{report:?}");
    assert!((report.start_late_ms - 1.0).abs() < 1e-6, "{report:?}");
    assert!((report.handoff_latency_ms - 4.0).abs() < 1e-6, "{report:?}");
    let earlier = base.checked_sub(Duration::from_millis(2)).unwrap_or(base);
    let saturated = transition_schedule_report(&probe, 10.0, earlier).expect("report");
    assert_eq!(saturated.handoff_latency_ms, 0.0);
    assert!(transition_schedule_probe(f64::NAN, 0.0, base).is_none());
    assert!(transition_schedule_probe(1.0, f64::INFINITY, base).is_none());
    assert!(transition_schedule_report(&probe, f64::NAN, base).is_none());
}

#[test]
fn schedule_timing_stats_rolls_percentiles_and_summarizes_every_batch() {
    let mut stats = ScheduleTimingStats::default();
    assert!(stats.record(f64::NAN).is_none());
    for index in 0..15 {
        assert!(stats.record(index as f64 * 0.1).is_none());
    }
    let summary = stats.record(2.0).expect("第 16 次采样应产出汇总");
    assert_eq!(summary.total, 16);
    assert_eq!(summary.window_samples, 16);
    assert!((summary.min_ms - 0.0).abs() < 1e-9, "{summary:?}");
    assert!((summary.p50_ms - 0.8).abs() < 1e-9, "{summary:?}");
    assert!((summary.p95_ms - 1.4).abs() < 1e-9, "{summary:?}");
    assert!((summary.max_ms - 2.0).abs() < 1e-9, "{summary:?}");

    for index in 0..300 {
        let _ = stats.record(index as f64);
    }
    let rolled = stats.summary().expect("summary");
    assert_eq!(rolled.window_samples, SCHEDULE_TIMING_SAMPLE_CAP);
    assert_eq!(rolled.total, 316);
    assert!((rolled.max_ms - 299.0).abs() < 1e-9, "{rolled:?}");
    assert!((rolled.min_ms - 44.0).abs() < 1e-9, "{rolled:?}");
    assert!(schedule_percentile(&[], 0.5).is_none());
    assert!(schedule_percentile(&[1.0], f64::NAN).is_none());
}

#[test]
fn beat_wait_sleep_shrinks_near_target() {
    let tick = Duration::from_millis(16);
    assert_eq!(beat_wait_sleep(10.0, 9.0, tick), tick);
    let near = beat_wait_sleep(10.0, 9.994, tick);
    assert!(near < tick && near >= Duration::from_millis(2));
    let at_target = beat_wait_sleep(10.0, 10.0, tick);
    assert_eq!(at_target, Duration::from_millis(2));
}

#[test]
fn beat_wait_sleep_scaled_converts_remaining_and_early_margin_to_wall_clock() {
    let tick = Duration::from_millis(16);
    // 远未到目标：最多睡一个 tick。
    assert_eq!(beat_wait_sleep_scaled(10.0, 9.0, 128.0 / 126.0, tick), tick);
    // 接近目标：剩余原曲时间与提前量都按倍率换算为真实墙钟秒。
    let sleep = beat_wait_sleep_scaled(10.0, 9.99, 128.0 / 126.0, tick);
    let expected = (10.0 - 9.99 - 0.006 * (128.0 / 126.0)) / (128.0 / 126.0);
    assert!((sleep.as_secs_f64() - expected).abs() < 1e-4);
    // 到达/越过目标时保底 2ms，非法倍率按原速处理。
    assert_eq!(
        beat_wait_sleep_scaled(10.0, 10.0, 0.97, tick),
        Duration::from_millis(2)
    );
    assert_eq!(beat_wait_sleep_scaled(10.0, 9.0, f64::NAN, tick), tick);
}

#[test]
fn select_wait_grid_prefers_reliable_tail() {
    let head = TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 84.0,
        confidence: 0.123,
        beat_phase: 0.2,
        first_audible: 0.0,
        strong_entry: 0.0,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
        key: None,
        structure: None,
    };
    // 曲首低置信、曲尾置信明显更高：即使 BPM 偏差超过 3% 也采用曲尾局部网格。
    let tail = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 87.5,
        beat_phase: 0.4,
        confidence: 0.38,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    let (grid, using_tail) = select_wait_grid(&head, Some(tail)).expect("grid");
    assert!(using_tail);
    assert_eq!(grid.bpm, 87.5);

    // 曲尾置信不足且 BPM 偏差超限：回退曲首网格。
    let weak_tail = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 80.0,
        beat_phase: 0.1,
        confidence: 0.13,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    let (grid, using_tail) = select_wait_grid(&head, Some(weak_tail)).expect("grid");
    assert!(!using_tail);
    assert_eq!(grid.bpm, 84.0);
}

#[test]
fn select_wait_grid_uses_reliable_tail_when_head_is_weak() {
    let weak_head = TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 126.0,
        confidence: 0.11,
        beat_phase: 0.2,
        first_audible: 0.0,
        strong_entry: 0.0,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
        key: None,
        structure: None,
    };
    let tail = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 95.95,
        beat_phase: 0.3,
        confidence: 0.46,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    let (grid, using_tail) = select_wait_grid(&weak_head, Some(tail)).expect("tail grid");
    assert!(using_tail);
    assert_eq!(grid.bpm, 95.95);
}

#[test]
fn select_wait_grid_rejects_octave_split_when_head_is_weak() {
    let weak_head = TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 80.0,
        confidence: 0.06,
        beat_phase: 0.2,
        first_audible: 0.0,
        strong_entry: 0.0,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
        key: None,
        structure: None,
    };
    let double_tail = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 158.7,
        beat_phase: 0.3,
        confidence: 0.25,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    assert!(select_wait_grid(&weak_head, Some(double_tail)).is_none());
}

#[test]
fn select_wait_grid_keeps_reliable_head_on_metrical_alias() {
    // 真实样本映射：烟花易冷 实际约 77 BPM，曲首 152.95≈2×77、曲尾 117.95≈3/2×77。
    let head = TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 152.95,
        confidence: 0.18,
        beat_phase: 0.2,
        first_audible: 0.0,
        strong_entry: 0.0,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
        key: None,
        structure: None,
    };
    let tail = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 117.95,
        beat_phase: 0.4,
        confidence: 0.24,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    let (grid, using_tail) = select_wait_grid(&head, Some(tail)).expect("grid");
    assert!(!using_tail);
    assert_eq!(grid.bpm, 152.95);

    // 3:2 伪峰（伊斯坦堡：曲首 105.95、曲尾 158.75、曲尾置信略高）同样保留曲首。
    let head_3_2 = TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 105.95,
        confidence: 0.24,
        beat_phase: 0.1,
        first_audible: 0.0,
        strong_entry: 0.0,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
        key: None,
        structure: None,
    };
    let tail_3_2 = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 158.75,
        beat_phase: 0.2,
        confidence: 0.30,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    let (grid, using_tail) = select_wait_grid(&head_3_2, Some(tail_3_2)).expect("grid");
    assert!(!using_tail);
    assert_eq!(grid.bpm, 105.95);
}

#[test]
fn tail_bpm_drift_is_bounded() {
    assert!(tail_bpm_compatible(120.0, 123.0));
    assert!(tail_bpm_compatible(120.0, 116.5));
    assert!(!tail_bpm_compatible(120.0, 124.0));
    assert!(!tail_bpm_compatible(120.0, 80.0));
    assert!(!tail_bpm_compatible(0.0, 120.0));
}

#[test]
fn analysis_paths_match_mode_requirements() {
    for mode in [
        AutoMixMode::SmoothLong,
        AutoMixMode::Beat,
        AutoMixMode::BeatQuick,
        AutoMixMode::BeatPhrase,
        AutoMixMode::BeatPhraseQuick,
        AutoMixMode::CutBeat,
        AutoMixMode::CutSweep,
    ] {
        assert_eq!(
            analysis_paths_for_mode(mode, Some("/a.mp3"), "/b.mp3"),
            vec!["/a.mp3".to_string(), "/b.mp3".to_string()]
        );
        assert_eq!(
            analysis_paths_for_mode(mode, None, "/b.mp3"),
            vec!["/b.mp3".to_string()]
        );
    }
    for mode in [
        AutoMixMode::Filter,
        AutoMixMode::FilterFast,
        AutoMixMode::FilterLight,
    ] {
        assert_eq!(
            analysis_paths_for_mode(mode, Some("/a.mp3"), "/b.mp3"),
            vec!["/b.mp3".to_string()]
        );
    }
    for mode in [
        AutoMixMode::Smooth,
        AutoMixMode::SmoothShort,
        AutoMixMode::SmoothNatural,
        AutoMixMode::Off,
    ] {
        assert!(analysis_paths_for_mode(mode, Some("/a.mp3"), "/b.mp3").is_empty());
    }
}

#[test]
fn audible_remaining_discounts_only_valid_trailing_silence() {
    assert_close(
        audible_remaining_secs(14.0, 6.5),
        7.5,
        1e-9,
        "tail silence discounted",
    );
    // 负数/NaN 等异常值不能把过渡窗口提前或破坏。
    assert_close(audible_remaining_secs(10.0, -3.0), 10.0, 1e-9, "negative");
    assert_close(audible_remaining_secs(10.0, f64::NAN), 10.0, 1e-9, "nan");
    assert_close(
        audible_remaining_secs(10.0, f64::INFINITY),
        10.0,
        1e-9,
        "inf",
    );
}

#[test]
fn tail_silence_aligns_smooth_overlap_to_audible_end() {
    // 200s 曲目末尾 6s 静音：可听曲尾在 194s。
    let duration = 200.0;
    let trailing = 6.0;
    let overlap_at = |position: f64| {
        let remaining = duration - position;
        effective_overlap_with_next(
            audible_remaining_secs(remaining, trailing),
            SMOOTH_OVERLAP_SECS,
            Some(180.0),
        )
    };
    // 旧触发点（文件末尾前 8s，192s）只剩 2s 可听音乐，不能继续按 8s 交叉淡化；
    let late_overlap = overlap_at(192.0);
    assert_close(late_overlap, 2.0, 1e-9, "late overlap");
    // 按可听曲尾提前到 186s 启动，可听音乐内仍能获得完整 8s 交叉淡化。
    let aligned_overlap = overlap_at(186.0);
    assert_close(aligned_overlap, 8.0, 1e-9, "aligned overlap");
    // 过渡应在 186s 附近进入启动窗口，而不是等到文件末尾附近。
    let armed_at = |position: f64| {
        let audible_remaining = audible_remaining_secs(duration - position, trailing);
        (-0.2..=SMOOTH_OVERLAP_SECS + ARM_LEAD_MARGIN_SECS).contains(&audible_remaining)
    };
    assert!(!armed_at(185.5));
    assert!(armed_at(185.8));
    // 最后 8s 里有 6s 静音时，未触发窗口以外的位置仍不提前误触发。
    assert!(!armed_at(150.0));
}

#[tokio::test]
async fn cached_analysis_peek_reads_without_triggering_load() {
    let cache: CachedAnalysis<u32> = CachedAnalysis::new(4);
    let permits = Semaphore::new(2);
    assert_eq!(cache.peek("missing").await, None);
    let loaded = cache
        .get_or_load("hit", &permits, || true, |_| async { Some(5u32) })
        .await;
    assert_eq!(loaded, Some(5));
    assert_eq!(cache.peek("hit").await, Some(Some(5)));
    // 负缓存命中同样返回 Some(None)，避免调用方把它当成未分析。
    let miss = cache
        .get_or_load("bad", &permits, || true, |_| async { None })
        .await;
    assert_eq!(miss, None);
    assert_eq!(cache.peek("bad").await, Some(None));
}

#[test]
fn mode_parse_round_trip() {
    for (raw, mode) in [
        ("off", AutoMixMode::Off),
        ("smooth", AutoMixMode::Smooth),
        ("smooth_standard", AutoMixMode::Smooth),
        ("smooth_short", AutoMixMode::SmoothShort),
        ("smooth_natural", AutoMixMode::SmoothNatural),
        ("smooth_long", AutoMixMode::SmoothLong),
        ("beat", AutoMixMode::Beat),
        ("beat_standard", AutoMixMode::Beat),
        ("beat_quick", AutoMixMode::BeatQuick),
        ("beat_phrase", AutoMixMode::BeatPhrase),
        ("beat_phrase_quick", AutoMixMode::BeatPhraseQuick),
        ("filter", AutoMixMode::Filter),
        ("filter_standard", AutoMixMode::Filter),
        ("filter_fast", AutoMixMode::FilterFast),
        ("filter_light", AutoMixMode::FilterLight),
        ("cut_beat", AutoMixMode::CutBeat),
        ("cut_sweep", AutoMixMode::CutSweep),
        (" BEAT_QUICK ", AutoMixMode::BeatQuick),
        ("unknown", AutoMixMode::Off),
        ("", AutoMixMode::Off),
    ] {
        assert_eq!(AutoMixMode::parse(raw), mode, "parse {raw:?}");
        assert_eq!(AutoMixMode::from_u8(mode.to_u8()), mode, "u8 {raw:?}");
        assert_eq!(AutoMixMode::parse(mode.as_str()), mode, "as_str {raw:?}");
    }
    assert_eq!(
        AutoMixMode::parse_setting("cut_beat"),
        Ok(AutoMixMode::CutBeat)
    );
    assert_eq!(AutoMixMode::parse_setting(" OFF "), Ok(AutoMixMode::Off));
    assert!(AutoMixMode::parse_setting("unknown").is_err());
    assert!(AutoMixMode::parse_setting("").is_err());
}

#[test]
fn mode_helpers_classify_families_and_arm_windows() {
    assert!(AutoMixMode::Beat.is_beat());
    assert!(AutoMixMode::BeatQuick.is_beat());
    assert!(AutoMixMode::BeatPhrase.is_beat());
    assert!(AutoMixMode::BeatPhraseQuick.is_beat());
    assert!(!AutoMixMode::CutBeat.is_beat());
    assert!(!AutoMixMode::CutSweep.is_beat());
    assert!(AutoMixMode::CutBeat.uses_current_beat_grid());
    assert!(AutoMixMode::BeatQuick.uses_current_beat_grid());
    assert!(AutoMixMode::BeatPhrase.uses_current_beat_grid());
    assert!(AutoMixMode::CutSweep.uses_current_beat_grid());
    assert!(!AutoMixMode::FilterFast.uses_current_beat_grid());
    assert!(AutoMixMode::Filter.is_filter());
    assert!(AutoMixMode::FilterFast.is_filter());
    assert!(AutoMixMode::FilterLight.is_filter());
    assert!(AutoMixMode::CutSweep.is_filter());
    assert!(!AutoMixMode::BeatQuick.is_filter());
    assert!(AutoMixMode::CutBeat.needs_next_beat_analysis());
    assert!(AutoMixMode::BeatPhrase.needs_next_beat_analysis());
    assert!(AutoMixMode::CutSweep.needs_next_beat_analysis());
    assert!(!AutoMixMode::SmoothShort.needs_next_beat_analysis());
    assert_close(AutoMixMode::Smooth.arm_window_secs(), 8.0, 1e-9, "smooth");
    assert_close(
        AutoMixMode::SmoothShort.arm_window_secs(),
        4.0,
        1e-9,
        "short",
    );
    assert_close(
        AutoMixMode::SmoothNatural.arm_window_secs(),
        1.5,
        1e-9,
        "natural",
    );
    assert_close(
        AutoMixMode::SmoothLong.arm_window_secs(),
        SMOOTH_LONG_ARM_WINDOW_SECS,
        1e-9,
        "long",
    );
    assert!(AutoMixMode::SmoothLong.uses_current_beat_grid());
    assert!(AutoMixMode::SmoothLong.needs_next_beat_analysis());
    assert_close(
        AutoMixMode::FilterFast.arm_window_secs(),
        2.4,
        1e-9,
        "filter fast",
    );
    assert_close(
        AutoMixMode::FilterLight.arm_window_secs(),
        12.0,
        1e-9,
        "filter light",
    );
    assert_close(
        AutoMixMode::CutBeat.arm_window_secs(),
        4.0,
        1e-9,
        "cut fallback window",
    );
    assert_close(
        AutoMixMode::BeatPhrase.arm_window_secs(),
        PHRASE_ARM_WINDOW_SECS,
        1e-9,
        "phrase arm window",
    );
    assert_close(
        AutoMixMode::BeatPhraseQuick.arm_window_secs(),
        PHRASE_QUICK_ARM_WINDOW_SECS,
        1e-9,
        "phrase quick arm window",
    );
    assert_close(
        AutoMixMode::CutSweep.arm_window_secs(),
        CUT_SWEEP_ARM_WINDOW_SECS,
        1e-9,
        "cut sweep arm window",
    );
    assert_close(
        FilterTuning::for_mode(AutoMixMode::CutSweep)
            .expect("cut sweep tuning")
            .total_secs,
        CUT_SWEEP_TOTAL_SECS,
        1e-9,
        "cut sweep total",
    );
}

#[test]
fn variant_overlap_limits_handle_short_and_cut_windows() {
    assert_close(
        effective_overlap_secs_min(2.0, SMOOTH_SHORT_OVERLAP_SECS, 1.0),
        2.0,
        1e-9,
        "late short",
    );
    assert_close(
        effective_overlap_secs_min(0.15, CUT_BEAT_OVERLAP_SECS, MIN_CUT_OVERLAP_SECS),
        0.15,
        1e-9,
        "cut natural",
    );
    assert_close(
        effective_overlap_secs_min(0.01, CUT_BEAT_OVERLAP_SECS, MIN_CUT_OVERLAP_SECS),
        MIN_CUT_OVERLAP_SECS,
        1e-9,
        "cut floor",
    );
    assert_close(
        effective_overlap_secs_min(10.0, SMOOTH_NATURAL_OVERLAP_SECS, 0.25),
        SMOOTH_NATURAL_OVERLAP_SECS,
        1e-9,
        "natural cap",
    );
    assert_close(
        effective_overlap_with_next_min(10.0, CUT_BEAT_OVERLAP_SECS, Some(100.0), 0.08),
        CUT_BEAT_OVERLAP_SECS,
        1e-9,
        "cut full",
    );
    assert_close(
        effective_overlap_with_next_min(10.0, CUT_BEAT_OVERLAP_SECS, Some(0.1), 0.08),
        0.1,
        1e-9,
        "cut next short",
    );
    assert_close(
        effective_overlap_with_next_min(10.0, CUT_BEAT_OVERLAP_SECS, Some(0.01), 0.08),
        0.08,
        1e-9,
        "cut next floor",
    );
    assert_close(
        effective_overlap_with_next_min(10.0, SMOOTH_NATURAL_OVERLAP_SECS, Some(1.0), 0.25),
        1.0,
        1e-9,
        "natural next short",
    );
    // 普通路径行为保持 1 秒下限与下一首 0.25 秒下限。
    assert_close(
        effective_overlap_with_next(0.6, SMOOTH_OVERLAP_SECS, Some(100.0)),
        1.0,
        1e-9,
        "legacy floor",
    );
    assert_close(
        effective_overlap_with_next(8.0, SMOOTH_OVERLAP_SECS, Some(0.1)),
        0.25,
        1e-9,
        "legacy next floor",
    );
}

#[test]
fn filter_variants_have_bounded_phases_and_cutoffs() {
    let standard = FilterTuning::for_mode(AutoMixMode::Filter).expect("standard tuning");
    let fast = FilterTuning::for_mode(AutoMixMode::FilterFast).expect("fast tuning");
    let light = FilterTuning::for_mode(AutoMixMode::FilterLight).expect("light tuning");
    assert!(FilterTuning::for_mode(AutoMixMode::CutBeat).is_none());
    // 3-1 不得再扫到 320Hz/0.72 共振的“电话音/电吉他”区间。
    assert_close(standard.cutoff_floor_hz, 520.0, 1e-9, "standard floor");
    assert_close(standard.resonance_end, 0.32, 1e-9, "standard resonance");
    assert!(
        standard.resonance_end <= 0.35,
        "standard resonance {}",
        standard.resonance_end
    );
    assert!(fast.cutoff_floor_hz > standard.cutoff_floor_hz);
    assert!(light.cutoff_floor_hz > standard.cutoff_floor_hz);
    assert!(light.cutoff_floor_hz < fast.cutoff_floor_hz);
    assert!(light.resonance_end < standard.resonance_end);
    assert!(light.resonance_end < fast.resonance_end);
    assert!(light.resonance_start < fast.resonance_start);
    assert!(light.total_secs > standard.total_secs);
    assert!(fast.total_secs < standard.total_secs);

    let (sweep, handoff) = standard.phases(SMOOTH_OVERLAP_SECS);
    assert_close(sweep, 6.0, 1e-9, "standard sweep");
    assert_close(handoff, 1.4, 1e-9, "standard handoff");
    assert!(sweep + handoff <= SMOOTH_OVERLAP_SECS + 1e-9);

    let (sweep, handoff) = fast.phases(FILTER_FAST_TOTAL_SECS);
    assert!(sweep > 1.2 && sweep < 1.9, "fast sweep {sweep}");
    assert!(
        (FILTER_FAST_HANDOFF_MIN_SECS..=FILTER_FAST_HANDOFF_MAX_SECS).contains(&handoff),
        "fast handoff {handoff}"
    );
    assert_close(sweep + handoff, FILTER_FAST_TOTAL_SECS, 1e-9, "fast total");

    let (sweep, handoff) = light.phases(FILTER_LIGHT_TOTAL_SECS);
    assert_close(sweep, 9.6, 1e-9, "light sweep");
    assert_close(handoff, 2.4, 1e-9, "light handoff");
    assert_close(
        sweep + handoff,
        FILTER_LIGHT_TOTAL_SECS,
        1e-9,
        "light total",
    );
    assert_close(
        filter_sweep_cutoff_to(1.0, light.cutoff_floor_hz),
        FILTER_LIGHT_CUTOFF_FLOOR_HZ,
        1e-9,
        "light cutoff end",
    );

    let (sweep, handoff) = light.phases(4.0);
    assert_close(sweep + handoff, 4.0, 1e-9, "light short total");
    let (sweep, handoff) = fast.phases(0.6);
    assert_close(sweep + handoff, 0.6, 1e-9, "fast late total");
    assert_close(
        filter_sweep_cutoff_to(1.0, FILTER_FAST_CUTOFF_FLOOR_HZ),
        FILTER_FAST_CUTOFF_FLOOR_HZ,
        1e-9,
        "fast floor",
    );
    assert_close(
        filter_sweep_cutoff(1.0),
        FILTER_CLOSED_HZ,
        1e-9,
        "standard floor",
    );
    assert!(
        filter_sweep_cutoff_to(0.5, FILTER_FAST_CUTOFF_FLOOR_HZ) > filter_sweep_cutoff(0.5),
        "fast sweep stays brighter mid-way"
    );
}

#[test]
fn cut_beat_target_waits_for_tail_window_and_picks_last_beat() {
    let grid = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 120.0,
        beat_phase: 0.0,
        confidence: 0.5,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    // 120 BPM 每 0.5s 一拍；窗口 = 0.3 + 0.5 + 0.02 = 0.82s。
    assert!(cut_beat_target(&grid, 98.0, 2.0).is_none());
    assert!(cut_beat_target(&grid, 99.1, 0.9).is_none());
    // 可听曲尾在 100.0s：deadline = 99.2 + 0.8 - 0.08 = 99.92 → 最晚拍点 99.5s。
    let target = cut_beat_target(&grid, 99.2, 0.8).expect("entered window");
    assert_close(target, 99.5, 1e-9, "last beat before deadline");
    // 进入窗口时正好靠近拍点，立即选择当前拍点。
    let target = cut_beat_target(&grid, 99.5, 0.5).expect("at beat");
    assert_close(target, 99.5, 1e-9, "already on beat");
    // 已越过可听曲尾（极晚启动）：不等待未来拍点，立即微切。
    let target = cut_beat_target(&grid, 100.05, -0.05).expect("late");
    assert_close(target, 100.05, 1e-9, "late immediate");
    // 网格不可靠时安全退回当前位置。
    let weak = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 120.0,
        beat_phase: 0.0,
        confidence: 0.0,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    let target = cut_beat_target(&weak, 99.3, 0.7).expect("weak fallback");
    assert_close(target, 99.3, 1e-9, "weak immediate");
    // 可听曲尾早于首拍时同样退回当前位置。
    let delayed = BeatGrid {
        phrase_bars: 4,
        beats_per_bar: 4,
        bpm: 120.0,
        beat_phase: 0.25,
        confidence: 0.5,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    let target = cut_beat_target(&delayed, 0.0, 0.2).expect("before first beat");
    assert_close(target, 0.0, 1e-9, "before first beat");
}

#[test]
fn cut_sweep_phases_split_short_sweep_and_fade() {
    let tuning = FilterTuning::for_mode(AutoMixMode::CutSweep).expect("cut sweep tuning");
    let (sweep, fade) = tuning.phases(CUT_SWEEP_TOTAL_SECS);
    assert_close(sweep, 1.2, 1e-9, "cut sweep");
    assert_close(fade, 0.3, 1e-9, "cut fade");
    assert_close(
        filter_sweep_cutoff_to(1.0, tuning.cutoff_floor_hz),
        CUT_SWEEP_FLOOR_HZ,
        1e-9,
        "cut sweep floor",
    );
    let (sweep, fade) = tuning.phases(0.4);
    assert_close(sweep + fade, 0.4, 1e-9, "late total");
}

#[test]
fn phrase_boundary_target_picks_last_phrase_or_downbeat_near_tail() {
    let grid = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 120.0,
        beat_phase: 0.0,
        confidence: 0.6,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
    };
    // 120 BPM：强拍每 2s，四小节乐句每 8s；曲尾在 114s，min_overlap 1s → deadline 113s。
    let target = phrase_boundary_target(&grid, 90.0, 24.0, 16, 1.0).expect("phrase target");
    assert_close(target, 112.0, 1e-9, "last phrase before deadline");
    let target = phrase_boundary_target(&grid, 112.2, 1.8, 16, 1.0).expect("late phrase");
    assert_close(target, 112.2, 1e-9, "already past boundary");

    let target = phrase_boundary_target(&grid, 110.0, 4.5, 4, 2.0).expect("downbeat target");
    assert_close(target, 112.0, 1e-9, "last downbeat before deadline");

    let weak = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        downbeat_confidence: 0.0,
        ..grid
    };
    assert!(phrase_boundary_target(&weak, 90.0, 24.0, 16, 1.0).is_none());
}

#[test]
fn phrase_boundary_target_adapts_to_waltz_and_six_eight_meters() {
    let waltz = BeatGrid {
        beats_per_bar: 3,
        phrase_bars: 4,
        bpm: 120.0,
        beat_phase: 0.0,
        confidence: 0.6,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
    };
    // 3/4：小节 1.5s，四小节乐句 6s；deadline 113s → 最后乐句 108s、最后强拍 112.5s。
    let phrase = phrase_boundary_target(&waltz, 90.0, 24.0, waltz.phrase_beats(), 1.0)
        .expect("waltz phrase");
    assert_close(phrase, 108.0, 1e-9, "waltz phrase before deadline");
    let downbeat =
        phrase_boundary_target(&waltz, 90.0, 24.0, waltz.bar_beats(), 1.0).expect("waltz bar");
    assert_close(downbeat, 112.5, 1e-9, "waltz downbeat before deadline");

    let six_eight = BeatGrid {
        beats_per_bar: 6,
        phrase_bars: 4,
        bpm: 120.0,
        beat_phase: 0.25,
        confidence: 0.6,
        downbeat_index: 1,
        downbeat_confidence: 0.5,
    };
    // 6/8 六个脉冲一拍 0.5s：小节 3s、四小节 12s；强拍基准 0.25 + 0.5 = 0.75s。
    assert_eq!(six_eight.phrase_beats(), 24);
    let phrase = phrase_boundary_target(&six_eight, 90.0, 24.0, six_eight.phrase_beats(), 1.0)
        .expect("6/8 phrase");
    assert_close(phrase, 108.75, 1e-9, "6/8 phrase before deadline");
    let downbeat = phrase_boundary_target(&six_eight, 90.0, 24.0, six_eight.bar_beats(), 1.0)
        .expect("6/8 bar");
    assert_close(downbeat, 111.75, 1e-9, "6/8 downbeat before deadline");

    // 自适应 2 小节乐句在 4/4 下按 8 拍而不是固定 16 拍。
    let two_bar = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 2,
        bpm: 120.0,
        beat_phase: 0.0,
        confidence: 0.6,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
    };
    let phrase = phrase_boundary_target(&two_bar, 90.0, 24.0, two_bar.phrase_beats(), 1.0)
        .expect("two-bar phrase");
    assert_close(phrase, 112.0, 1e-9, "two-bar phrase before deadline");
}

#[test]
fn beat_phrase_plan_uses_detected_meter_and_phrase_stride() {
    let current = TrackAnalysis {
        beats_per_bar: 3,
        phrase_bars: 4,
        bpm: 120.0,
        confidence: 0.6,
        beat_phase: 0.0,
        first_audible: 0.0,
        strong_entry: 0.0,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
        key: None,
        structure: None,
    };
    let next = TrackAnalysis {
        beats_per_bar: 3,
        phrase_bars: 4,
        bpm: 120.0,
        confidence: 0.6,
        beat_phase: 0.25,
        first_audible: 0.25,
        strong_entry: 0.25,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
        key: None,
        structure: None,
    };
    let planned = plan_mode_transition(
        AutoMixMode::BeatPhrase,
        Some(&current),
        None,
        Some(&next),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::BeatPhrase);
    assert_eq!(planned.plan.fallback_reason, None);
    assert_close(
        planned.plan.start_offset_b,
        next.phrase_entry_offset().0,
        1e-9,
        "next phrase entry",
    );
    match planned.wait_beat {
        Some(BeatWait::Phrase { grid, stride }) => {
            assert_eq!(grid.beats_per_bar, 3);
            assert_eq!(grid.phrase_bars, 4);
            assert_eq!(stride, 12);
        }
        other => panic!("expected waltz phrase wait, got {other:?}"),
    }

    // 和声冲突时 2-3 乐句长混降级到 2-2 强拍快接，并保留兼容分供日志/诊断。
    let mut clashing_current = current.clone();
    clashing_current.key = Some(TrackKey {
        tonic: 0,
        mode: KeyMode::Major,
        confidence: 0.9,
    });
    let mut clashing_next = next.clone();
    clashing_next.key = Some(TrackKey {
        tonic: 6,
        mode: KeyMode::Major,
        confidence: 0.9,
    });
    let planned = plan_mode_transition(
        AutoMixMode::BeatPhrase,
        Some(&clashing_current),
        None,
        Some(&clashing_next),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::BeatQuick);
    assert_eq!(
        planned.plan.fallback_reason,
        Some("harmonic_clash_shortened")
    );
    assert_eq!(planned.harmonic_compatibility, Some(0.15));
    assert!(matches!(planned.wait_beat, Some(BeatWait::Beat { .. })));
    let summary = plan_mode_summary(
        AutoMixMode::BeatPhrase,
        Some(&clashing_current),
        None,
        Some(&clashing_next),
        None,
        0.0,
        0.0,
    );
    assert_eq!(summary.mode, AutoMixMode::BeatQuick);
    assert_eq!(summary.harmonic_compatibility, Some(0.15));

    // 低置信度调性视为中性：不触发和声降级。
    clashing_next.key = Some(TrackKey {
        tonic: 6,
        mode: KeyMode::Major,
        confidence: 0.1,
    });
    let planned = plan_mode_transition(
        AutoMixMode::BeatPhrase,
        Some(&clashing_current),
        None,
        Some(&clashing_next),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::BeatPhrase);
    assert_eq!(planned.harmonic_compatibility, None);

    let six_eight_current = TrackAnalysis {
        beats_per_bar: 6,
        phrase_bars: 4,
        bpm: 120.0,
        confidence: 0.6,
        beat_phase: 0.25,
        first_audible: 0.25,
        strong_entry: 0.25,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
        key: None,
        structure: None,
    };
    let six_eight_next = TrackAnalysis {
        beat_phase: 0.25,
        ..six_eight_current.clone()
    };
    let planned = plan_mode_transition(
        AutoMixMode::BeatPhrase,
        Some(&six_eight_current),
        None,
        Some(&six_eight_next),
        None,
        0.0,
        0.0,
    );
    match planned.wait_beat {
        Some(BeatWait::Phrase { grid, stride }) => {
            assert_eq!(grid.beats_per_bar, 6);
            assert_eq!(stride, 24);
        }
        other => panic!("expected 6/8 phrase wait, got {other:?}"),
    }
}

#[test]
fn tempo_sync_speed_is_planned_for_beat_aligned_crossfades_only() {
    let analysis = |bpm: f64| TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm,
        confidence: 0.8,
        beat_phase: 0.25,
        first_audible: 0.25,
        strong_entry: 0.25,
        downbeat_index: 0,
        downbeat_confidence: 0.8,
        key: None,
        structure: None,
    };
    let current = analysis(128.0);
    let close = analysis(126.0);
    let expected_speed = 128.0 / 126.0;

    // 2-1 强拍叠合：规划器给出下一首锁调倍率，日志摘要同步。
    let planned = plan_mode_transition(
        AutoMixMode::Beat,
        Some(&current),
        None,
        Some(&close),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::Beat);
    assert!(matches!(planned.wait_beat, Some(BeatWait::Beat { .. })));
    let speed = planned.plan.next_track_speed.expect("beat speed");
    assert_close(speed, expected_speed, 1e-9, "beat speed");
    let summary = plan_mode_summary(
        AutoMixMode::Beat,
        Some(&current),
        None,
        Some(&close),
        None,
        0.0,
        0.0,
    );
    assert_eq!(summary.next_track_speed, planned.plan.next_track_speed);

    // 1-4 长融：锁调可把 126 对齐到 128，拍点相位漂移视为零，保留完整 12s 长融。
    let planned = plan_mode_transition(
        AutoMixMode::SmoothLong,
        Some(&current),
        None,
        Some(&close),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::SmoothLong);
    assert_eq!(planned.plan.fallback_reason, None);
    assert_close(
        planned.plan.overlap_target,
        AutoMixMode::SmoothLong.spec().overlap_target,
        1e-9,
        "locked long blend keeps full overlap",
    );
    assert!(matches!(
        planned.wait_beat,
        Some(BeatWait::LongBlend { .. })
    ));
    let speed = planned.plan.next_track_speed.expect("long blend speed");
    assert_close(speed, expected_speed, 1e-9, "long blend speed");

    // 2-3 乐句 8s 长叠合：锁调同步后不再因原 BPM 相位漂移降级，保留完整乐句长叠合。
    let planned = plan_mode_transition(
        AutoMixMode::BeatPhrase,
        Some(&current),
        None,
        Some(&close),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::BeatPhrase);
    assert!(matches!(planned.wait_beat, Some(BeatWait::Phrase { .. })));
    assert_close(
        planned.plan.overlap_target,
        AutoMixMode::BeatPhrase.spec().overlap_target,
        1e-9,
        "locked beat phrase keeps full overlap",
    );
    let speed = planned.plan.next_track_speed.expect("phrase speed");
    assert_close(speed, expected_speed, 1e-9, "phrase speed");

    // 4-1 强拍直切保持原速，不做整曲锁调拉伸。
    let planned = plan_mode_transition(
        AutoMixMode::CutBeat,
        Some(&current),
        None,
        Some(&close),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::CutBeat);
    assert!(matches!(planned.wait_beat, Some(BeatWait::CutBeat(_))));
    assert_eq!(planned.plan.next_track_speed, None);

    // 曲速差超出 ±6% 或退回曲尾微切时不给出倍率。
    let far = analysis(150.0);
    let planned = plan_mode_transition(
        AutoMixMode::SmoothLong,
        Some(&current),
        None,
        Some(&far),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::CutBeat);
    assert!(planned.wait_beat.is_none());
    assert_eq!(planned.plan.next_track_speed, None);

    // 同速/八度兼容等无需变速时保持 None（原速）。
    let same = analysis(128.0);
    let planned = plan_mode_transition(
        AutoMixMode::Beat,
        Some(&current),
        None,
        Some(&same),
        None,
        0.0,
        0.0,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::Beat);
    assert_eq!(planned.plan.next_track_speed, None);
}

#[test]
fn tempo_sync_speed_chain_aligns_to_actual_current_playback_speed() {
    let analysis = |bpm: f64| TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm,
        confidence: 0.8,
        beat_phase: 0.25,
        first_audible: 0.25,
        strong_entry: 0.25,
        downbeat_index: 0,
        downbeat_confidence: 0.8,
        key: None,
        structure: None,
    };

    // 纯规划兼容非 1.0 当前曲倍率：当前曲原速 126、仍按 128/126 倍率播放时实际曲速约 128；
    // 下一首 126 应对齐到 128 倍率，而不是因原 BPM 相同误判为 None。
    let current = analysis(126.0);
    let next = analysis(126.0);
    let current_speed = 128.0 / 126.0;
    let planned = plan_mode_transition_with_speed(
        AutoMixMode::Beat,
        Some(&current),
        None,
        Some(&next),
        None,
        0.0,
        0.0,
        current_speed,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::Beat);
    assert!(matches!(planned.wait_beat, Some(BeatWait::Beat { .. })));
    let speed = planned.plan.next_track_speed.expect("chained speed");
    assert_close(
        speed,
        current_speed,
        1e-9,
        "chained speed must match actual current BPM",
    );

    // 当前曲 128 已拉伸 1.03x → 实际 131.84 BPM；下一首 126 应取 131.84/126。
    let current_128 = analysis(128.0);
    let next_126 = analysis(126.0);
    let planned = plan_mode_transition_with_speed(
        AutoMixMode::SmoothLong,
        Some(&current_128),
        None,
        Some(&next_126),
        None,
        0.0,
        0.0,
        1.03,
    );
    assert_eq!(planned.plan.mode, AutoMixMode::SmoothLong);
    assert_eq!(planned.plan.fallback_reason, None);
    assert_close(
        planned.plan.overlap_target,
        AutoMixMode::SmoothLong.spec().overlap_target,
        1e-9,
        "chained speed keeps full long overlap",
    );
    let expected = 128.0 * 1.03 / 126.0;
    let speed = planned
        .plan
        .next_track_speed
        .expect("long blend chain speed");
    assert_close(speed, expected, 1e-9, "stretched current speed");
    // 旧入口仍按 A 原速（默认 1.0）计算，保持与离线评测契约一致。
    let legacy = plan_mode_transition(
        AutoMixMode::Beat,
        Some(&current),
        None,
        Some(&next),
        None,
        0.0,
        0.0,
    );
    assert_eq!(legacy.plan.next_track_speed, None);

    // 非法当前倍率归一为 1.0，不放大误差；CutBeat 无论当前倍率如何都不拉伸下一首。
    let invalid = plan_mode_transition_with_speed(
        AutoMixMode::Beat,
        Some(&current),
        None,
        Some(&next),
        None,
        0.0,
        0.0,
        f64::NAN,
    );
    assert_eq!(invalid.plan.next_track_speed, None);
    let cut = plan_mode_transition_with_speed(
        AutoMixMode::CutBeat,
        Some(&current_128),
        None,
        Some(&next_126),
        None,
        0.0,
        0.0,
        1.03,
    );
    assert_eq!(cut.plan.mode, AutoMixMode::CutBeat);
    assert_eq!(cut.plan.next_track_speed, None);
}

#[test]
fn cut_sweep_start_target_aligns_cut_on_beat_near_audible_end() {
    let grid = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 120.0,
        beat_phase: 0.25,
        confidence: 0.6,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
    };
    // 拍点 0.25 + k*0.5；曲尾 100.0s，lead=1.5s，deadline=99.92s。
    // position=98.0 时 remaining=2.0 > 1.5+0.5+0.35=2.35? 否，进入窗口。
    let target = cut_sweep_start_target(&grid, 98.0, 2.0, 1.5).expect("start target");
    assert_close(target, 98.25, 1e-9, "sweep starts 1.5s before 99.75 beat");
    // 剩余 2.5s 尚未进入窗口。
    assert!(cut_sweep_start_target(&grid, 97.5, 2.5, 1.5).is_none());
    // 极晚启动：立即开始兜底。
    let late = cut_sweep_start_target(&grid, 99.7, 0.3, 1.5).expect("late start");
    assert_close(late, 99.7, 1e-9, "late immediate");
    let weak = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        confidence: 0.0,
        ..grid
    };
    assert!(cut_sweep_start_target(&weak, 98.0, 2.0, 1.5).is_none());
}

#[test]
fn cut_beat_prefetches_both_current_and_next_beat_analysis() {
    assert_eq!(
        analysis_paths_for_mode(AutoMixMode::CutBeat, Some("a.flac"), "b.flac"),
        vec!["a.flac".to_string(), "b.flac".to_string()]
    );
    assert_eq!(
        analysis_paths_for_mode(AutoMixMode::BeatQuick, Some("a.flac"), "b.flac"),
        vec!["a.flac".to_string(), "b.flac".to_string()]
    );
    assert_eq!(
        analysis_paths_for_mode(AutoMixMode::FilterFast, Some("a.flac"), "b.flac"),
        vec!["b.flac".to_string()]
    );
    assert_eq!(
        analysis_paths_for_mode(AutoMixMode::SmoothLong, Some("a.flac"), "b.flac"),
        vec!["a.flac".to_string(), "b.flac".to_string()]
    );
    assert!(
        analysis_paths_for_mode(AutoMixMode::SmoothNatural, Some("a.flac"), "b.flac").is_empty()
    );
}

#[test]
fn beat_aligned_entry_aligns_reliable_next_or_uses_first_audible() {
    let current = TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 120.0,
        confidence: 0.4,
        beat_phase: 0.1,
        first_audible: 0.0,
        strong_entry: 0.0,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
        key: None,
        structure: None,
    };
    let next = TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 100.0,
        confidence: 0.5,
        beat_phase: 0.25,
        first_audible: 1.2,
        strong_entry: 1.2,
        downbeat_index: 0,
        downbeat_confidence: 0.0,
        key: None,
        structure: None,
    };
    let aligned = plan_beat_aligned_entry(Some(&current), None, Some(&next), 0.0).expect("planned");
    assert!(aligned.beat_aligned);
    assert_close(
        aligned.start_offset,
        next.beat_entry_offset(),
        1e-9,
        "beat entry",
    );
    // 下一首低置信度：仍直切当前曲拍点，但下一首从首个可听点进入。
    let weak_next = TrackAnalysis {
        phrase_bars: 4,
        beats_per_bar: 4,
        confidence: 0.05,
        ..next.clone()
    };
    let unaligned =
        plan_beat_aligned_entry(Some(&current), None, Some(&weak_next), 1.75).expect("planned");
    assert!(!unaligned.beat_aligned);
    assert_close(unaligned.start_offset, 1.75, 1e-9, "first audible");
    // 下一首分析失败：同样退回首个可听点，不阻断当前曲拍点直切。
    let none_next = plan_beat_aligned_entry(Some(&current), None, None, 0.9).expect("planned");
    assert!(!none_next.beat_aligned);
    assert_close(none_next.start_offset, 0.9, 1e-9, "fallback offset");
    // 当前曲曲首不可靠且无可靠曲尾网格：整体回退短叠。
    let weak_current = TrackAnalysis {
        phrase_bars: 4,
        beats_per_bar: 4,
        confidence: 0.05,
        ..current.clone()
    };
    assert!(plan_beat_aligned_entry(Some(&weak_current), None, Some(&next), 0.0).is_none());
}

#[test]
fn long_blend_start_target_prefers_musical_boundary_near_target() {
    let grid = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 120.0,
        beat_phase: 0.0,
        confidence: 0.5,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
    };
    // 120 BPM、强拍每 2s 一次：剩余 20s、目标 12s 时理想起融点为 position+8s；
    // 8.0s 恰为小节强拍（position=0, remaining=20 -> 8s）。
    let target = long_blend_start_target(&grid, 0.0, 20.0, 12.0, 1.0).expect("target");
    assert_close(target, 8.0, 1e-9, "exact bar boundary");
    // 进入 16s 提前窗口后，position=4.5、剩余 15.5s，理想点 8.0s 本身是强拍，
    // 起融后仍保留完整 12s 长融（过渡在可听曲尾前约 1s 完成）。
    let target = long_blend_start_target(&grid, 4.5, 15.5, 12.0, 1.0).expect("window target");
    assert_close(target, 8.0, 1e-9, "ideal in window");
    // 已错过理想点（剩余 9s < 目标 12s）：取截止前下一个强拍（position=13.2 -> 14.0）。
    let target = long_blend_start_target(&grid, 13.2, 9.0, 12.0, 1.0).expect("next bar");
    assert_close(target, 14.0, 1e-9, "late next downbeat");
    // 剩余不足最小重叠：无法形成有效过渡。
    assert!(long_blend_start_target(&grid, 0.0, 0.5, 12.0, 1.0).is_none());
    // 无可靠强拍时退到普通拍点边界（每 0.5s 一拍）。
    let beat_only = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        downbeat_confidence: 0.0,
        ..grid
    };
    let target = long_blend_start_target(&beat_only, 0.0, 20.0, 12.0, 1.0).expect("beat target");
    assert_close(target, 8.0, 1e-9, "beat boundary");
    // 网格不可靠则不等待。
    let weak = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        confidence: 0.0,
        ..grid
    };
    assert!(long_blend_start_target(&weak, 0.0, 20.0, 12.0, 1.0).is_none());
}

#[test]
fn smooth_long_plan_caps_and_falls_back_while_staying_continuous() {
    let spec = AutoMixMode::SmoothLong.spec();
    let grid = BeatGrid {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm: 120.0,
        beat_phase: 0.0,
        confidence: 0.5,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
    };
    let make_next = |bpm: f64| TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm,
        confidence: 0.5,
        beat_phase: 0.25,
        first_audible: 0.5,
        strong_entry: 0.5,
        downbeat_index: 0,
        downbeat_confidence: 0.5,
        key: None,
        structure: None,
    };

    // 同速：完整 12s 乐句对齐长融，不降级。
    let same = make_next(120.0);
    let (plan, wait) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&same),
        PlanningSignals::default(),
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::SmoothLong);
    assert_eq!(plan.direction, TransitionDirection::Continuous);
    assert_eq!(plan.fallback_reason, None);
    assert_close(
        plan.overlap_target,
        SMOOTH_LONG_OVERLAP_SECS,
        1e-9,
        "full long",
    );
    assert_close(
        plan.start_offset_b,
        same.phrase_entry_offset().0,
        1e-9,
        "phrase entry",
    );
    assert!(matches!(wait, Some(BeatWait::LongBlend { .. })));

    // 和声冲突（调性可靠且兼容分低于阈值）：不展开 12s 长融，降级到 2-2 强拍快接。
    let (plan, wait) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&same),
        PlanningSignals {
            harmonic_compatibility: Some(0.15),
            ..Default::default()
        },
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::BeatQuick);
    assert_eq!(plan.direction, TransitionDirection::Continuous);
    assert_eq!(plan.fallback_reason, Some("harmonic_clash_shortened"));
    assert!(
        plan.overlap_target >= 2.0
            && plan.overlap_target <= super::super::automix::spec::BEAT_QUICK_OVERLAP_SECS
    );
    assert!(matches!(wait, Some(BeatWait::Beat { .. })));

    // 旧曲尾与下一首曲首人声都很满时，候选评分倾向 2-2 快接而不是 12s 长叠合。
    let high_vocal = TransitionLoudness {
        tail: profile_with_vocal(0.2, 0.12, 0.4),
        head: profile_with_vocal(0.2, 0.12, 0.4),
    };
    let vocal_signals = PlanningSignals::from_loudness(Some(0.8), Some(high_vocal));
    let (plan, wait) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&same),
        vocal_signals,
        0.5,
        Some(high_vocal),
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::BeatQuick);
    assert_eq!(plan.fallback_reason, Some("vocal_overlap_shortened"));
    assert!(matches!(wait, Some(BeatWait::Beat { .. })));

    // 下一首结构里更靠后的低人声段落 cue 可胜过早入场点，但仅在旧曲尾有人声时。
    let earliest = same.phrase_entry_offset().0;
    let mut vocal_per_sec = vec![0.9f32; 32];
    vocal_per_sec[16..].fill(0.0);
    let structured = TrackAnalysis {
        structure: Some(TrackStructure {
            origin_secs: 0.0,
            energy_per_sec: vec![0.5; 32],
            vocal_per_sec,
            sections: vec![
                EnergySection {
                    start_secs: earliest,
                    end_secs: earliest + 8.0,
                    energy: 0.5,
                    vocal_activity: 0.9,
                    kind: SectionKind::Steady,
                },
                EnergySection {
                    start_secs: earliest + 8.0,
                    end_secs: earliest + 16.0,
                    energy: 0.5,
                    vocal_activity: 0.0,
                    kind: SectionKind::Breakdown,
                },
            ],
            cue_points: vec![
                CuePoint {
                    time_secs: earliest,
                    kind: CueKind::Entry,
                    energy: 0.5,
                    vocal_activity: 0.9,
                },
                CuePoint {
                    time_secs: earliest + 8.0,
                    kind: CueKind::SectionChange,
                    energy: 0.5,
                    vocal_activity: 0.0,
                },
            ],
        }),
        ..same.clone()
    };
    let cue_signals = PlanningSignals {
        harmonic_compatibility: Some(0.8),
        tail_vocal_activity: 0.9,
        vocal_overlap_risk: 0.2,
        energy_continuity: 0.7,
    };
    let (plan, _) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&structured),
        cue_signals,
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::SmoothLong);
    assert_close(plan.start_offset_b, earliest + 8.0, 1e-9, "later cue");
    let (plan, _) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&same),
        cue_signals,
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_close(plan.start_offset_b, earliest, 1e-9, "earliest fallback");

    // 2.5% 曲速差（120→123）：在 ±6% 锁调门限内，可通过把 B 放慢到 120 保持拍点相位，
    // 不再按原BPM相位漂移收紧，保留完整 12s 长融。
    let close = make_next(123.0);
    let (plan, wait) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&close),
        PlanningSignals::default(),
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::SmoothLong);
    assert_eq!(plan.fallback_reason, None);
    assert_close(
        plan.overlap_target,
        SMOOTH_LONG_OVERLAP_SECS,
        1e-9,
        "locked full long",
    );
    assert!(matches!(wait, Some(BeatWait::LongBlend { .. })));

    // 5% 曲速差（120→126）：同样在 ±6% 锁调门限内，保留完整长融而不是降级到强拍快接。
    let quick = make_next(126.0);
    let (plan, wait) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&quick),
        PlanningSignals::default(),
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::SmoothLong);
    assert_eq!(plan.fallback_reason, None);
    assert_close(
        plan.overlap_target,
        SMOOTH_LONG_OVERLAP_SECS,
        1e-9,
        "locked full long 5%",
    );
    assert!(matches!(wait, Some(BeatWait::LongBlend { .. })));

    // 120→113 需要约 6.19% 的 B 加速，超出 ±6% 锁调门限：不能保留完整 12s 长融，
    // 退回相位安全窗口约 2.14s 的 2-2 强拍快接。
    let slow_edge = make_next(113.0);
    let (plan, wait) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&slow_edge),
        PlanningSignals::default(),
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::BeatQuick);
    assert_eq!(plan.direction, TransitionDirection::Continuous);
    assert_eq!(plan.shape, TransitionShape::EqualPowerCrossfade);
    assert_eq!(plan.fallback_reason, Some("tempo_fallback_to_beat_quick"));
    assert!(plan.overlap_target >= 2.0 && plan.overlap_target < 3.0);
    assert!(matches!(wait, Some(BeatWait::Beat { .. })));

    // 20% 以上曲速差：连 2s 拍点叠合都不安全，退到曲尾 0.3s 连续微切，绝不静默断层。
    let far = make_next(150.0);
    let (plan, wait) = plan_smooth_long_transition(
        spec,
        Some(grid),
        Some(&far),
        PlanningSignals::default(),
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::CutBeat);
    assert_eq!(plan.direction, TransitionDirection::Continuous);
    assert_eq!(plan.fallback_reason, Some("tempo_incompatible"));
    assert_close(plan.overlap_target, CUT_BEAT_OVERLAP_SECS, 1e-9, "tail cut");
    assert!(wait.is_none());

    // 无可靠拍点（如慢歌/纯氛围）：保留 12s 连续长融，从首个可听点进入并标记原因。
    let (plan, wait) = plan_smooth_long_transition(
        spec,
        None,
        Some(&same),
        PlanningSignals::default(),
        0.5,
        None,
        0.0,
        1.0,
    );
    assert_eq!(plan.mode, AutoMixMode::SmoothLong);
    assert_eq!(plan.fallback_reason, Some("beat_unavailable"));
    assert_close(
        plan.overlap_target,
        SMOOTH_LONG_OVERLAP_SECS,
        1e-9,
        "blind long",
    );
    assert_close(plan.start_offset_b, 0.5, 1e-9, "first audible");
    assert!(wait.is_none());
}

#[test]
fn mode_specs_declare_two_directions_without_continuous_silence_fallback() {
    let all = [
        AutoMixMode::Smooth,
        AutoMixMode::SmoothShort,
        AutoMixMode::SmoothNatural,
        AutoMixMode::SmoothLong,
        AutoMixMode::Beat,
        AutoMixMode::BeatQuick,
        AutoMixMode::BeatPhrase,
        AutoMixMode::BeatPhraseQuick,
        AutoMixMode::Filter,
        AutoMixMode::FilterFast,
        AutoMixMode::FilterLight,
        AutoMixMode::CutBeat,
        AutoMixMode::CutSweep,
    ];
    let continuous = [
        AutoMixMode::SmoothLong,
        AutoMixMode::Beat,
        AutoMixMode::BeatQuick,
        AutoMixMode::BeatPhrase,
        AutoMixMode::BeatPhraseQuick,
        AutoMixMode::CutBeat,
    ];
    for mode in all {
        let spec = mode.spec();
        assert!(spec.overlap_target >= spec.min_overlap, "{mode:?}");
        assert!(
            spec.arm_window_secs + 1e-6 >= spec.overlap_target,
            "{mode:?} arm window must cover its plan target"
        );
        if continuous.contains(&mode) {
            assert_eq!(spec.direction, TransitionDirection::Continuous, "{mode:?}");
            assert_eq!(
                spec.shape,
                TransitionShape::EqualPowerCrossfade,
                "{mode:?} continuous plans cannot end in silence"
            );
            assert!(spec.sequential_fade_secs.is_none(), "{mode:?}");
        } else {
            assert_eq!(spec.direction, TransitionDirection::Finish, "{mode:?}");
            assert_ne!(spec.shape, TransitionShape::EqualPowerCrossfade, "{mode:?}");
        }
        if spec.shape == TransitionShape::SequentialHandoff {
            assert!(spec.sequential_fade_secs.is_some(), "{mode:?}");
        }
        if spec.shape == TransitionShape::FilterHandoff {
            assert!(mode.is_filter(), "{mode:?}");
        }
    }
}

#[test]
fn continuous_tail_cut_is_a_safe_crossfade_not_silence() {
    let plan = TransitionPlan::continuous_tail_cut(1.25, None, 0.8, "tempo_incompatible");
    assert_eq!(plan.direction, TransitionDirection::Continuous);
    assert_eq!(plan.shape, TransitionShape::EqualPowerCrossfade);
    assert_eq!(plan.mode, AutoMixMode::CutBeat);
    assert_eq!(plan.fallback_reason, Some("tempo_incompatible"));
    assert_close(
        plan.overlap_target,
        CUT_BEAT_OVERLAP_SECS,
        1e-9,
        "tail cut overlap",
    );
    assert!(plan.overlap_target >= plan.min_overlap);
    assert_close(plan.start_offset_b, 1.25, 1e-9, "B first audible");
    assert!(plan.mode.smooth_handoff_fade_secs().is_none());
}

#[test]
fn vocal_duck_curve_is_bounded_and_returns_dry() {
    assert_close(vocal_duck_gain_db(0.0), 0.0, 1e-9, "start dry");
    assert_close(vocal_duck_gain_db(0.5), VOCAL_DUCK_MAX_DB, 1e-9, "mid duck");
    assert_close(vocal_duck_gain_db(1.0), 0.0, 1e-9, "end dry");
    assert_close(
        vocal_duck_gain_db(0.125),
        VOCAL_DUCK_MAX_DB / 2.0,
        1e-9,
        "half ramp",
    );
    let mut previous = 0.0;
    for step in 0..=100 {
        let gain = vocal_duck_gain_db(step as f64 / 100.0);
        assert!(
            (VOCAL_DUCK_MAX_DB..=0.000_001).contains(&gain),
            "step {step}: {gain}"
        );
        if step <= 25 {
            assert!(
                gain <= previous + 1e-9,
                "duck-in must be monotonic at {step}"
            );
        }
        previous = gain;
    }
}

#[test]
fn bass_swap_hands_low_end_from_outgoing_to_incoming_without_gap() {
    // 前 30% 旧曲低频完整、新曲低架收住；后 30% 旧曲退让、新曲完整。
    let (old_start, new_start) = bass_swap_gains_db(0.0, BASS_SWAP_CUT_DB);
    assert_close(old_start, 0.0, 1e-9, "old bass dry at start");
    assert_close(new_start, BASS_SWAP_CUT_DB, 1e-9, "new bass cut at start");
    let (old_hold, new_hold) = bass_swap_gains_db(BASS_SWAP_START, BASS_SWAP_CUT_DB);
    assert_close(old_hold, 0.0, 1e-9, "old owns bass until handover");
    assert_close(new_hold, BASS_SWAP_CUT_DB, 1e-9, "new waits until handover");
    let (old_mid, new_mid) = bass_swap_gains_db(0.5, BASS_SWAP_CUT_DB);
    assert_close(old_mid, BASS_SWAP_CUT_DB / 2.0, 1e-9, "mid old half cut");
    assert_close(new_mid, BASS_SWAP_CUT_DB / 2.0, 1e-9, "mid new half cut");
    let (old_end, new_end) = bass_swap_gains_db(1.0, BASS_SWAP_CUT_DB);
    assert_close(old_end, BASS_SWAP_CUT_DB, 1e-9, "old bass cut at end");
    assert_close(new_end, 0.0, 1e-9, "new bass dry at end");
    // 交接阶段单调平滑；旧曲退让量始终等于新曲收住量的镜像，且任何时刻不会两轨都满低频。
    let mut previous = bass_swap_gains_db(BASS_SWAP_START, BASS_SWAP_CUT_DB).0;
    for step in 0..=100 {
        let p = step as f64 / 100.0;
        let (old_db, new_db) = bass_swap_gains_db(p, BASS_SWAP_CUT_DB);
        assert!(
            (BASS_SWAP_CUT_DB..=0.000_001).contains(&old_db)
                && (BASS_SWAP_CUT_DB..=0.000_001).contains(&new_db),
            "step {step}: old {old_db} new {new_db}"
        );
        assert!(
            old_db + new_db <= BASS_SWAP_CUT_DB + 1e-6,
            "both decks must not hold full low end at {step}: {old_db} / {new_db}"
        );
        if step >= 30 {
            assert!(old_db <= previous + 1e-9, "handover must be monotonic");
            previous = old_db;
        }
    }
    let (old_nan, new_nan) = bass_swap_gains_db(0.5, f64::NAN);
    assert_close(old_nan, BASS_SWAP_CUT_DB / 2.0, 1e-9, "nan cut fallback");
    assert_close(new_nan, BASS_SWAP_CUT_DB / 2.0, 1e-9, "nan cut fallback");
    // 非正/极短重叠不启用低频交换。
    assert!(!bass_swap_enabled_for_overlap(0.3));
    assert!(!bass_swap_enabled_for_overlap(0.79));
    assert!(!bass_swap_enabled_for_overlap(f64::NAN));
    assert!(bass_swap_enabled_for_overlap(0.8));
    assert!(bass_swap_enabled_for_overlap(12.0));
}

#[test]
fn adaptive_vocal_duck_tracks_new_intro_vocal_energy_and_stays_bounded() {
    // 人声频段等响：旧曲只需比新曲低 2.5 dB。
    assert_close(
        adaptive_vocal_duck_db(
            profile_with_vocal(0.2, 0.1, 0.9),
            profile_with_vocal(0.2, 0.1, 0.9),
            0.0,
            0.0,
        ),
        -2.5,
        1e-9,
        "equal vocal energy",
    );
    // 旧曲人声频段比新曲前奏高 10 dB：目标 -12.5 dB，夹到 -8 dB 上限。
    assert_close(
        adaptive_vocal_duck_db(
            profile_with_vocal(0.2, 0.4, 0.95),
            profile_with_vocal(0.2, 0.12, 0.9),
            0.0,
            0.0,
        ),
        VOCAL_DUCK_CEILING_DB,
        1e-9,
        "old much louder",
    );
    // 新曲前奏人声频段反而更强（低 5 dB）：只保留最低让位 -2 dB，不提升新曲。
    assert_close(
        adaptive_vocal_duck_db(
            profile_with_vocal(0.2, 0.05, 0.9),
            profile_with_vocal(0.2, 0.16, 0.9),
            0.0,
            0.0,
        ),
        VOCAL_DUCK_FLOOR_DB,
        1e-9,
        "new intro louder",
    );
    // ReplayGain：下一首被整体提升 2 dB 时，旧曲人声额外压低需求正好下降 2 dB。
    let plain = adaptive_vocal_duck_db(
        profile_with_vocal(0.2, 0.12, 0.9),
        profile_with_vocal(0.2, 0.1, 0.9),
        0.0,
        0.0,
    );
    let boosted_next = adaptive_vocal_duck_db(
        profile_with_vocal(0.2, 0.12, 0.9),
        profile_with_vocal(0.2, 0.1, 0.9),
        0.0,
        2.0,
    );
    assert_close(
        plain,
        -(20.0 * ((0.12f32 as f64) / (0.1f32 as f64)).log10() + 2.5),
        1e-12,
        "plain",
    );
    assert_close(boosted_next, plain + 2.0, 1e-9, "boosted next");
    // 旧曲整体被压低 4 dB 时，旧曲人声也随之更低，所需额外衰减减少 4 dB。
    assert_close(
        adaptive_vocal_duck_db(
            profile_with_vocal(0.2, 0.2, 0.9),
            profile_with_vocal(0.2, 0.2, 0.9),
            -4.0,
            0.0,
        ),
        VOCAL_DUCK_FLOOR_DB,
        1e-9,
        "gain aware",
    );
    // 缺少 1–4 kHz 频段分析（vocal_rms=0）或无效响度：回退默认 -5 dB。
    assert_eq!(
        adaptive_vocal_duck_db(
            profile_with_vocal(0.2, 0.0, 0.9),
            profile_with_vocal(0.2, 0.1, 0.9),
            0.0,
            0.0,
        ),
        VOCAL_DUCK_MAX_DB
    );
    assert_eq!(
        adaptive_vocal_duck_db(
            profile_with_vocal(0.0, 0.0, 0.0),
            profile_with_vocal(0.2, 0.1, 0.9),
            0.0,
            0.0,
        ),
        VOCAL_DUCK_MAX_DB
    );
}

#[test]
fn vocal_duck_curve_respects_adaptive_max() {
    assert_close(
        vocal_duck_gain_db_with_max(0.5, -8.0),
        -8.0,
        1e-9,
        "deep hold",
    );
    assert_close(
        vocal_duck_gain_db_with_max(0.125, -8.0),
        -4.0,
        1e-9,
        "deep half ramp",
    );
    assert_close(
        vocal_duck_gain_db_with_max(0.5, -2.0),
        -2.0,
        1e-9,
        "shallow hold",
    );
    // 传入越界或 NaN 的 max 时保持安全范围。
    assert_close(
        vocal_duck_gain_db_with_max(0.5, 5.0),
        0.0,
        1e-9,
        "never boost",
    );
    assert_close(
        vocal_duck_gain_db_with_max(0.5, -20.0),
        VOCAL_DUCK_CEILING_DB,
        1e-9,
        "ceiling clamp",
    );
    assert_close(
        vocal_duck_gain_db_with_max(0.5, f64::NAN),
        VOCAL_DUCK_MAX_DB,
        1e-9,
        "nan fallback",
    );
}

#[test]
fn transition_mix_combines_loudness_match_and_adaptive_vocal_duck() {
    let mix = TransitionMix::from_profiles(
        TransitionLoudness {
            tail: profile_with_vocal(0.4, 0.3, 0.9),
            head: profile_with_vocal(0.2, 0.08, 0.7),
        },
        0.0,
        0.0,
    );
    // 曲尾 RMS 0.4 vs 曲首 0.2：下一首 +6 dB（限幅）。
    assert_close(mix.match_db, 6.0, 1e-9, "match");
    // 人声频段 0.3 vs 0.08（约 +11.5 dB）→ 目标 -14 dB，夹到 -8 dB。
    assert_close(mix.vocal_duck_db, VOCAL_DUCK_CEILING_DB, 1e-9, "duck");
}

fn test_analysis(bpm: f64) -> TrackAnalysis {
    TrackAnalysis {
        beats_per_bar: 4,
        phrase_bars: 4,
        bpm,
        confidence: 0.9,
        beat_phase: 0.1,
        first_audible: 0.0,
        strong_entry: 0.1,
        downbeat_index: 0,
        downbeat_confidence: 0.8,
        key: None,
        structure: None,
    }
}

fn test_structure() -> TrackStructure {
    TrackStructure {
        origin_secs: 1.5,
        energy_per_sec: vec![0.2, 0.6, 0.9, 0.7, 0.3],
        vocal_per_sec: vec![0.1, 0.2, 0.8, 0.6, 0.2],
        sections: vec![
            EnergySection {
                start_secs: 1.5,
                end_secs: 3.5,
                energy: 0.4,
                vocal_activity: 0.15,
                kind: SectionKind::Intro,
            },
            EnergySection {
                start_secs: 3.5,
                end_secs: 6.5,
                energy: 0.8,
                vocal_activity: 0.7,
                kind: SectionKind::Peak,
            },
        ],
        cue_points: vec![
            CuePoint {
                time_secs: 1.5,
                kind: CueKind::Entry,
                energy: 0.2,
                vocal_activity: 0.1,
            },
            CuePoint {
                time_secs: 3.5,
                kind: CueKind::Peak,
                energy: 0.8,
                vocal_activity: 0.7,
            },
        ],
    }
}

#[tokio::test]
async fn analysis_index_persists_to_sqlite_and_invalidates_on_file_change() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("persist.wav");
    std::fs::write(&audio_path, b"original-audio-bytes").expect("write fixture");
    let path = audio_path.to_string_lossy().to_string();
    let (db, _db_tmp) = crate::database::test_support::setup_db().await;

    let mut analysis = test_analysis(128.0);
    analysis.key = Some(TrackKey {
        tonic: 0,
        mode: KeyMode::Major,
        confidence: 0.9,
    });
    let writer = AutoMixShared::with_database(db.clone());
    writer.persist_analysis(&path, &analysis).await;

    // 全新实例（模拟重启）从 SQLite 懒加载索引，不再重新解码。
    let reader = AutoMixShared::with_database(db.clone());
    let loaded = reader
        .persisted_analysis(&path)
        .await
        .expect("分析结果应从数据库恢复");
    assert_eq!(loaded, analysis);
    let (bpms, keys, analyzed) = reader.producer_analysis_snapshot().await;
    assert_eq!(bpms.get(&path), Some(&128.0));
    assert_eq!(keys.get(&path), analysis.key.as_ref());
    assert!(analyzed.contains(&path));

    // 文件内容/大小变化后指纹失效，不再返回旧分析。
    std::fs::write(&audio_path, b"changed-audio-bytes-longer").expect("rewrite fixture");
    let stale_reader = AutoMixShared::with_database(db);
    assert!(stale_reader.persisted_analysis(&path).await.is_none());
}

#[tokio::test]
async fn analysis_index_roundtrips_key_and_structure_through_sqlite() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("persist-key-structure.wav");
    std::fs::write(&audio_path, b"key-structure-fixture").expect("write fixture");
    let path = audio_path.to_string_lossy().to_string();
    let (db, _db_tmp) = crate::database::test_support::setup_db().await;

    let mut analysis = test_analysis(126.0);
    analysis.key = Some(TrackKey {
        tonic: 9,
        mode: KeyMode::Minor,
        confidence: 0.82,
    });
    analysis.structure = Some(test_structure());
    let writer = AutoMixShared::with_database(db.clone());
    writer.persist_analysis(&path, &analysis).await;

    // 重启后从 SQLite 恢复完整 TrackAnalysis：调性与结构摘要都不能在 JSON 往返中丢失。
    let reader = AutoMixShared::with_database(db);
    let loaded = reader
        .persisted_analysis(&path)
        .await
        .expect("分析结果应从数据库恢复");
    assert_eq!(loaded, analysis);
    let structure = loaded.structure.as_ref().expect("structure survives");
    assert_eq!(structure.origin_secs, 1.5);
    assert_eq!(structure.sections.len(), 2);
    assert_eq!(structure.cue_points[1].kind, CueKind::Peak);
    assert_eq!(structure.energy_at(3.5), Some(0.9));
    assert_eq!(structure.vocal_at(3.5), Some(0.8));
    let (_, keys, _) = reader.producer_analysis_snapshot().await;
    assert_eq!(keys.get(&path), analysis.key.as_ref());
}

#[tokio::test]
async fn analysis_index_ignores_stale_version_and_corrupt_payload() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let stale_path = tmp.path().join("stale-version.wav");
    let corrupt_path = tmp.path().join("corrupt-payload.wav");
    std::fs::write(&stale_path, b"stale-version-fixture").expect("write stale fixture");
    std::fs::write(&corrupt_path, b"corrupt-payload-fixture").expect("write corrupt fixture");
    let stale = stale_path.to_string_lossy().to_string();
    let corrupt = corrupt_path.to_string_lossy().to_string();
    let (db, _db_tmp) = crate::database::test_support::setup_db().await;
    let (stale_size, stale_mtime) = analysis_file_fingerprint(&stale).expect("stale fingerprint");
    let (corrupt_size, corrupt_mtime) =
        analysis_file_fingerprint(&corrupt).expect("corrupt fingerprint");
    let payload = serde_json::to_string(&test_analysis(120.0)).expect("serialize candidate");
    db.upsert_automix_analysis(
        &stale,
        stale_size,
        stale_mtime,
        AUTOMIX_ANALYSIS_VERSION - 1,
        &payload,
    )
    .await
    .unwrap();
    db.upsert_automix_analysis(
        &corrupt,
        corrupt_size,
        corrupt_mtime,
        AUTOMIX_ANALYSIS_VERSION,
        "{not-json",
    )
    .await
    .unwrap();

    let reader = AutoMixShared::with_database(db);
    assert!(
        reader.persisted_analysis(&stale).await.is_none(),
        "旧分析版本必须被忽略并触发重新分析"
    );
    assert!(
        reader.persisted_analysis(&corrupt).await.is_none(),
        "损坏的 JSON 载荷不能阻断索引加载或返回无效分析"
    );
}

#[test]
fn legacy_analysis_payload_without_key_and_structure_deserializes() {
    let payload = r#"{
        "bpm": 128.0,
        "confidence": 0.9,
        "beat_phase": 0.1,
        "first_audible": 0.5,
        "strong_entry": 1.2,
        "downbeat_index": 0,
        "downbeat_confidence": 0.8
    }"#;
    let decoded: TrackAnalysis =
        serde_json::from_str(payload).expect("旧版 TrackAnalysis JSON 应向后兼容");
    assert_eq!(decoded.beats_per_bar, 4);
    assert_eq!(decoded.phrase_bars, 4);
    assert!(decoded.key.is_none());
    assert!(decoded.structure.is_none());
}

#[tokio::test]
async fn producer_pick_uses_persisted_analysis_and_tempo_priority() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let write = |name: &str| {
        let path = tmp.path().join(name);
        std::fs::write(&path, name.as_bytes()).expect("write fixture");
        path.to_string_lossy().to_string()
    };
    let current = write("current.wav");
    let tight = write("tight.wav");
    let hot_unmatched = write("hot-unmatched.wav");
    let (db, _db_tmp) = crate::database::test_support::setup_db().await;

    let writer = AutoMixShared::with_database(db.clone());
    writer
        .persist_analysis(&current, &test_analysis(128.0))
        .await;
    writer.persist_analysis(&tight, &test_analysis(127.0)).await;
    writer
        .persist_analysis(&hot_unmatched, &test_analysis(150.0))
        .await;

    // 新实例只靠持久化索引完成选曲（这些假文件不能解码，证明没有回退到重新分析）。
    let reader = AutoMixShared::with_database(db);
    let pick = reader
        .pick_producer_next(
            &current,
            vec![
                ProducerCandidate {
                    path: current.clone(),
                    play_count: 0,
                },
                ProducerCandidate {
                    path: hot_unmatched,
                    play_count: 10_000,
                },
                ProducerCandidate {
                    path: tight.clone(),
                    play_count: 0,
                },
            ],
        )
        .await;
    assert_eq!(pick.path.as_deref(), Some(tight.as_str()));
    assert_eq!(pick.tier, "tight");
    assert_eq!(pick.bpm_a, Some(128.0));
    assert_eq!(pick.bpm_b, Some(127.0));
}

#[tokio::test]
async fn transition_guard_releases_busy_and_mix_state_when_abandoned() {
    let automix = AutoMixShared::new();
    let generation = automix.try_arm("/music/guard.mp3").await.expect("arm");
    assert!(automix.is_busy());
    automix.set_current_fade(0.2);
    automix.set_current_extra_db(-4.0);
    {
        let mut rt = automix.runtime.lock().await;
        rt.outgoing_deck = Some(1);
    }
    {
        let _guard = TransitionGuard::new(Arc::clone(&automix), generation);
    }
    assert!(!automix.is_busy());
    assert_eq!(automix.current_fade(), 1.0);
    assert_eq!(automix.current_extra_db(), 0.0);
    assert_eq!(automix.runtime.lock().await.outgoing_deck, None);
}

#[tokio::test]
async fn transition_guard_does_not_clobber_newer_transition_or_completed_state() {
    let automix = AutoMixShared::new();
    let first_generation = automix.try_arm("/music/a.mp3").await.expect("arm");
    let first_guard = TransitionGuard::new(Arc::clone(&automix), first_generation);
    automix.cancel_transition_only().await;
    let second_generation = automix.try_arm("/music/b.mp3").await.expect("rearm");
    drop(first_guard);
    assert!(automix.is_busy());
    assert_eq!(automix.generation(), second_generation);

    let second_guard = TransitionGuard::new(Arc::clone(&automix), second_generation);
    automix.set_current_fade(0.4);
    automix.set_current_extra_db(3.0);
    automix.mark_failed(second_generation, None).await;
    assert!(!automix.is_busy());
    assert_eq!(automix.current_fade(), 1.0);
    assert_eq!(automix.current_extra_db(), 0.0);
    drop(second_guard);
    assert!(!automix.is_busy());
}

#[tokio::test]
async fn transition_guard_releases_on_controller_task_panic() {
    let automix = AutoMixShared::new();
    let generation = automix.try_arm("/music/panic.mp3").await.expect("arm");
    let guard_automix = Arc::clone(&automix);
    let task = tokio::spawn(async move {
        let _guard = TransitionGuard::new(guard_automix, generation);
        panic!("simulated controller panic");
    });
    assert!(task.await.is_err());
    for _ in 0..100 {
        if !automix.is_busy() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(1)).await;
    }
    assert!(!automix.is_busy());
    assert_eq!(automix.current_fade(), 1.0);
    assert_eq!(automix.current_extra_db(), 0.0);
    assert_eq!(automix.runtime.lock().await.outgoing_deck, None);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn transition_guard_and_cancel_stress_never_leave_busy_or_mix_residue() {
    let automix = AutoMixShared::new();
    let mut tasks = Vec::new();
    for worker in 0..8 {
        let automix = Arc::clone(&automix);
        tasks.push(tokio::spawn(async move {
            for iter in 0..80 {
                if let Some(generation) = automix
                    .try_arm(&format!("/music/{worker}-{iter}.mp3"))
                    .await
                {
                    let guard = TransitionGuard::new(Arc::clone(&automix), generation);
                    automix.set_current_fade(0.3);
                    automix.set_current_extra_db(2.5);
                    match (worker + iter) % 4 {
                        0 => drop(guard),
                        1 => {
                            automix.cancel_transition_only().await;
                            drop(guard);
                        }
                        2 => {
                            automix.mark_failed(generation, None).await;
                            drop(guard);
                        }
                        _ => {
                            tokio::task::yield_now().await;
                            drop(guard);
                        }
                    }
                }
                tokio::task::yield_now().await;
            }
        }));
    }
    for _ in 0..2 {
        let automix = Arc::clone(&automix);
        tasks.push(tokio::spawn(async move {
            for _ in 0..120 {
                automix.cancel_transition_only().await;
                tokio::task::yield_now().await;
            }
        }));
    }
    for task in tasks {
        task.await.expect("stress task");
    }
    for _ in 0..100 {
        if !automix.is_busy() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(1)).await;
    }
    assert!(!automix.is_busy());
    assert_eq!(automix.current_fade(), 1.0);
    assert_eq!(automix.current_extra_db(), 0.0);
    let generation = automix
        .try_arm("/music/final.mp3")
        .await
        .expect("final arm");
    automix.mark_failed(generation, None).await;
    assert!(!automix.is_busy());
}

#[test]
fn transition_effective_speed_only_stretches_during_mixed_transition() {
    use super::controller::transition_effective_speed;

    assert_eq!(
        transition_effective_speed(true, Some(0.9658), false),
        0.9658
    );
    assert_eq!(transition_effective_speed(true, Some(1.022), false), 1.022);
    // 干声入场没有双轨叠合：即使规划阶段算出倍率，也不使用拉伸流。
    assert_eq!(transition_effective_speed(true, Some(0.9658), true), 1.0);
    // 没有拉伸流或规划为原速时保持 1.0×。
    assert_eq!(transition_effective_speed(false, Some(0.9658), false), 1.0);
    assert_eq!(transition_effective_speed(true, Some(1.0), false), 1.0);
    assert_eq!(transition_effective_speed(true, None, false), 1.0);
    assert_eq!(transition_effective_speed(true, Some(f64::NAN), false), 1.0);
}

#[test]
fn original_speed_restore_requires_same_stretched_track_identity_and_speed() {
    use super::controller::should_restore_original_speed;

    let speed = 0.9658;
    let path = "song-b.flac";
    assert!(should_restore_original_speed(
        7,
        7,
        path,
        Some(path),
        speed,
        speed
    ));
    // 曲目身份序号变化（已换曲/提升新曲）→ 不能覆盖新当前句柄。
    assert!(!should_restore_original_speed(
        7,
        8,
        path,
        Some(path),
        speed,
        speed
    ));
    // 播放路径变化 → 不恢复。
    assert!(!should_restore_original_speed(
        7,
        7,
        path,
        Some("other.flac"),
        speed,
        speed
    ));
    // 当前倍率已被重置为原速（例如新曲已按 1.0× 提升）→ 不需要恢复。
    assert!(!should_restore_original_speed(
        7,
        7,
        path,
        Some(path),
        speed,
        1.0
    ));
    // 原速或异常规划值不需要恢复。
    assert!(!should_restore_original_speed(
        7,
        7,
        path,
        Some(path),
        1.0,
        1.0
    ));
    assert!(!should_restore_original_speed(
        7,
        7,
        path,
        Some(path),
        f64::NAN,
        f64::NAN
    ));
}
