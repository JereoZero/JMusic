use kira::Decibels;

use super::coordination::{decide_device_switch_commit, DeviceSwitchCommitDecision};
use super::gapless::{
    decide_gapless_prepare, GaplessPrepareAction, GaplessState, PreparedNext, PreparedNextIdentity,
    TakePreparedError,
};
use super::intent::{decide_play_commit, PlayCommit, PlayIntent};
use super::state::{
    amplitude_to_decibels, effective_volume, file_name_for_log, PlaybackState, PlayerState,
};
use super::*;

// ===== AutoMix/Gapless 结束兜底 =====

#[test]
fn finished_promotion_prefers_scheduled_then_prepared_fallback() {
    use super::{decide_finished_promotion, FinishedPromotion};
    assert_eq!(
        decide_finished_promotion(true, true, true, true),
        FinishedPromotion::Scheduled
    );
    assert_eq!(
        decide_finished_promotion(false, true, false, true),
        FinishedPromotion::PreparedFallback
    );
    assert_eq!(
        decide_finished_promotion(false, true, true, false),
        FinishedPromotion::PreparedFallback
    );
    assert_eq!(
        decide_finished_promotion(false, true, false, false),
        FinishedPromotion::None
    );
    assert_eq!(
        decide_finished_promotion(false, false, true, true),
        FinishedPromotion::None
    );
}

// ===== playback_error 事件载荷 =====

#[test]
fn playback_error_payload_includes_operation_id_only_when_present() {
    assert_eq!(
        playback_error_payload("boom", Some(7)),
        serde_json::json!({ "error": "boom", "operationId": 7 })
    );
    assert_eq!(
        playback_error_payload("boom", None),
        serde_json::json!({ "error": "boom" })
    );
}

// ===== amplitude_to_decibels =====

#[test]
fn amplitude_to_decibels_matches_log_curve() {
    // 0 与负数 → 静音；1.0 → 0dB；其余按 20*log10(amplitude) 换算
    assert_eq!(amplitude_to_decibels(0.0), Decibels::SILENCE);
    assert_eq!(amplitude_to_decibels(-1.0), Decibels::SILENCE);
    assert_eq!(amplitude_to_decibels(1.0), Decibels::IDENTITY);

    for (amplitude, expected_db) in [(0.5, -6.0206), (0.8, -1.9382)] {
        let db = amplitude_to_decibels(amplitude);
        assert!(
            (db.0 - expected_db).abs() < 0.001,
            "amplitude {amplitude} should map to {expected_db}dB, got {}",
            db.0
        );
    }
}

#[test]
fn amplitude_to_decibels_is_monotonic() {
    // 音量越大，dB 越高（在 0~1 区间内单调递增）
    let db_low = amplitude_to_decibels(0.1).0;
    let db_mid = amplitude_to_decibels(0.5).0;
    let db_high = amplitude_to_decibels(1.0).0;
    assert!(db_low < db_mid);
    assert!(db_mid < db_high);
}

#[test]
fn effective_volume_applies_db_gain_and_clamps() {
    // 0.5 × 10^(-6/20) ≈ 0.2506
    let half_minus_6 = effective_volume(0.5, -6.0206);
    assert!((half_minus_6 - 0.25).abs() < 0.001);
    // 静音始终为 0，不受正增益影响
    assert_eq!(effective_volume(0.0, 12.0), 0.0);
    // 增益被限制在 [-24, +12] dB：+12 dB ≈ 3.981，不会无限放大
    let max_gain = 10f64.powf(12.0 / 20.0) as f32;
    assert!((effective_volume(1.0, 100.0) - max_gain).abs() < 1e-4);
    assert!((effective_volume(1.0, 12.0) - max_gain).abs() < 1e-4);
    assert!((effective_volume(1.0, -100.0) - 10f64.powf(-24.0 / 20.0) as f32).abs() < 1e-4);
}

// ===== PlayIntent 状态机（#213：加载中 pause → 最终暂停，不开始播放） =====

#[test]
fn play_without_pause_intent_commits_play() {
    let intent = PlayIntent::default();
    let gen = intent.begin_play();
    assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
}

#[test]
fn pause_during_load_commits_paused_instead_of_playing() {
    // 复现 #213：play 解码期间收到 pause，提交点必须落定为 Paused，
    // 而不是被在途 play 覆盖回 Playing。
    let intent = PlayIntent::default();
    let gen = intent.begin_play();
    intent.request_pause();
    assert_eq!(intent.commit_decision(gen), PlayCommit::Paused);
    // 暂停意图被消费后清除，后续提交恢复正常 Play 判定
    intent.clear_pause();
    assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
}

#[test]
fn later_play_supersedes_pending_pause_and_old_request() {
    // 快速连续 play(A) → pause → play(B)：新的主动播放覆盖暂停意图，
    // 旧请求 A 过期 Abort，B 正常 Play。
    let intent = PlayIntent::default();
    let gen_a = intent.begin_play();
    intent.request_pause();
    let gen_b = intent.begin_play();
    assert_ne!(gen_a, gen_b);
    assert_eq!(intent.commit_decision(gen_a), PlayCommit::Abort);
    assert_eq!(intent.commit_decision(gen_b), PlayCommit::Play);
}

#[test]
fn stop_supersedes_inflight_play() {
    let intent = PlayIntent::default();
    let gen = intent.begin_play();
    intent.supersede();
    assert_eq!(intent.commit_decision(gen), PlayCommit::Abort);
}

#[test]
fn pause_pending_is_cleared_by_new_play() {
    let intent = PlayIntent::default();
    intent.request_pause();
    let gen = intent.begin_play();
    assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
}

#[test]
fn decide_play_commit_pure_function_cases() {
    // 纯函数判定：代数一致 → 按暂停意图；代数不符 → Abort（暂停意图也不生效）
    assert_eq!(decide_play_commit(1, 1, false), PlayCommit::Play);
    assert_eq!(decide_play_commit(1, 1, true), PlayCommit::Paused);
    assert_eq!(decide_play_commit(2, 1, false), PlayCommit::Abort);
    assert_eq!(decide_play_commit(2, 1, true), PlayCommit::Abort);
}

#[test]
fn abort_inflight_consumes_pause_pending_for_same_generation() {
    // 解码/设备初始化失败发生在提交判定前：本请求的暂停意图必须被消费，
    // 不能残留到后续（S6-05）。
    let intent = PlayIntent::default();
    let gen = intent.begin_play();
    intent.request_pause();
    intent.abort_inflight(gen);
    assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
    // 重复清理幂等
    intent.abort_inflight(gen);
    assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
}

#[test]
fn abort_inflight_does_not_touch_newer_generation_pause_intent() {
    // 旧请求迟到失败时，新 play 已领取新代数并登记了自己的暂停意图；
    // 旧请求的清理必须不碰新代数的暂停意图（S6-05 并发边界）。
    let intent = PlayIntent::default();
    let gen_old = intent.begin_play();
    let gen_new = intent.begin_play();
    assert_ne!(gen_old, gen_new);
    intent.request_pause();
    intent.abort_inflight(gen_old);
    assert_eq!(intent.commit_decision(gen_new), PlayCommit::Paused);
    assert_eq!(intent.commit_decision(gen_old), PlayCommit::Abort);
}

// ===== S6-07：在途标记与 seek/stop/输出设备切换一致性 =====

#[test]
fn play_in_flight_bit_tracks_commit_and_generation() {
    let intent = PlayIntent::default();
    assert!(!intent.is_in_flight());
    let gen = intent.begin_play();
    assert!(intent.is_in_flight());
    assert!(intent.finish_play(gen));
    assert!(!intent.is_in_flight());
    // 旧代数迟到调用 finish_play 不能动当前代数
    let gen_next = intent.begin_play();
    assert!(!intent.finish_play(gen));
    assert!(intent.is_in_flight());
    assert!(intent.finish_play(gen_next));
}

#[test]
fn first_load_pause_is_deferred_by_in_flight_marker() {
    // 首次播放时 handle=None、state=Stopped，pause 需要靠 in_flight 判定
    // 并登记暂停意图；提交为 Paused 后与在途标记一起被原子消费。
    let intent = PlayIntent::default();
    let gen = intent.begin_play();
    assert!(intent.is_in_flight());
    intent.request_pause();
    assert_eq!(intent.commit_decision(gen), PlayCommit::Paused);
    assert!(intent.consume_paused(gen));
    assert!(!intent.is_in_flight());
}

#[test]
fn resume_during_inflight_play_clears_deferred_pause() {
    let intent = PlayIntent::default();
    let gen = intent.begin_play();
    intent.request_pause();
    assert!(intent.resume_inflight());
    assert!(intent.is_in_flight());
    assert_eq!(intent.commit_decision(gen), PlayCommit::Play);
    assert!(intent.finish_play(gen));
    assert!(!intent.is_in_flight());
    // 稳定态下没有在途 play，resume_inflight 必须返回 false
    assert!(!intent.resume_inflight());
}

#[test]
fn device_switch_clears_only_idle_stale_pause() {
    // 稳定态遗留暂停位：无在途 play 时由切设备清除
    let intent = PlayIntent::default();
    intent.request_pause();
    intent.clear_pause_if_idle();
    assert_eq!(intent.commit_decision(0), PlayCommit::Play);

    // 新 play 已在途并登记了暂停意图：切设备不得误清
    let gen = intent.begin_play();
    intent.request_pause();
    intent.clear_pause_if_idle();
    assert_eq!(intent.commit_decision(gen), PlayCommit::Paused);
}

#[test]
fn stop_then_queued_play_survives_old_request_late_abort() {
    // stop 先 supersede 再等 play_lock；排队的新 play 领取代数后，
    // 旧请求迟到失败调用 abort_inflight 不能清新请求的在途/暂停状态。
    let intent = PlayIntent::default();
    let gen_old = intent.begin_play();
    intent.supersede();
    assert!(!intent.is_in_flight());
    let gen_new = intent.begin_play();
    intent.request_pause();
    intent.abort_inflight(gen_old);
    assert!(intent.is_in_flight());
    assert_eq!(intent.commit_decision(gen_new), PlayCommit::Paused);
    assert_eq!(intent.commit_decision(gen_old), PlayCommit::Abort);
}

#[test]
fn newer_play_before_paused_commit_keeps_its_pause_intent() {
    // 旧请求已判定 Paused，但新 play 抢先领取代数并登记自己的暂停意图：
    // 旧请求迟到的 consume_paused / finish_play 都不得误清或误判。
    let intent = PlayIntent::default();
    let gen_old = intent.begin_play();
    intent.request_pause();
    let gen_new = intent.begin_play();
    intent.request_pause();
    assert!(!intent.consume_paused(gen_old));
    assert!(!intent.finish_play(gen_old));
    assert!(intent.is_in_flight());
    assert_eq!(intent.commit_decision(gen_new), PlayCommit::Paused);
    assert_eq!(intent.commit_decision(gen_old), PlayCommit::Abort);
}

// ===== Gapless scheduled 替换（#214） =====

/// 纯逻辑镜像 GaplessState 的槽位（用身份字符串代表曲目，不含 kira 句柄），
/// 转换规则与 `prepare_next_track` 生产路径一致。
#[derive(Default, Debug, PartialEq)]
struct GaplessSlotPlan {
    request_seq: u64,
    prepared: Option<&'static str>,
    scheduled: Option<&'static str>,
}

fn plan_register(plan: &mut GaplessSlotPlan, seq: u64, identity: &'static str) {
    plan.request_seq = seq;
    plan.scheduled = None; // 撤销旧 scheduled（对应 stop_scheduled）
    plan.prepared = Some(identity);
}

fn plan_clear(plan: &mut GaplessSlotPlan, seq: u64) {
    plan.request_seq = seq;
    plan.prepared = None;
    plan.scheduled = None;
}

#[test]
fn gapless_decision_rules() {
    // 有效请求 → 登记新 prepared
    assert_eq!(
        decide_gapless_prepare(1, 1, 2, 1, true, true),
        GaplessPrepareAction::RegisterNew
    );
    // 无下一首 → 清空
    assert_eq!(
        decide_gapless_prepare(1, 1, 1, 1, true, false),
        GaplessPrepareAction::ClearAll
    );
    // epoch 过期 / gapless 关闭 / 过期 seq → 忽略
    assert_eq!(
        decide_gapless_prepare(2, 1, 2, 1, true, true),
        GaplessPrepareAction::Ignore
    );
    assert_eq!(
        decide_gapless_prepare(1, 1, 2, 1, false, true),
        GaplessPrepareAction::Ignore
    );
    assert_eq!(
        decide_gapless_prepare(1, 1, 0, 1, true, true),
        GaplessPrepareAction::Ignore
    );
}

#[test]
fn replacing_prepared_stops_old_scheduled_and_keeps_new() {
    // ① scheduled Some + 新 prepared → 旧被 stop、新 prepared 生效
    let mut plan = GaplessSlotPlan {
        request_seq: 1,
        prepared: Some("old-prep"),
        scheduled: Some("old-next"),
    };
    plan_register(&mut plan, 2, "new-next");
    assert_eq!(plan.scheduled, None);
    assert_eq!(plan.prepared, Some("new-next"));
    assert_eq!(plan.request_seq, 2);
}

#[test]
fn clear_branch_clears_scheduled_and_prepared() {
    // ② None 分支仍清空 scheduled 与 prepared（回归）
    let mut plan = GaplessSlotPlan {
        request_seq: 2,
        prepared: Some("p"),
        scheduled: Some("s"),
    };
    plan_clear(&mut plan, 3);
    assert_eq!(plan.prepared, None);
    assert_eq!(plan.scheduled, None);
}

#[test]
fn stale_request_leaves_existing_slots_untouched() {
    // ③ 过期 epoch/seq 判定为 Ignore，现有 scheduled/prepared 不动
    let plan = GaplessSlotPlan {
        request_seq: 5,
        prepared: Some("p"),
        scheduled: Some("s"),
    };
    let action = decide_gapless_prepare(9, 1, 4, 5, true, true);
    assert_eq!(action, GaplessPrepareAction::Ignore);
    assert_eq!(plan.prepared, Some("p"));
    assert_eq!(plan.scheduled, Some("s"));
}

#[test]
fn repeat_prepare_after_scheduled_has_no_residual_scheduled() {
    // ④ 同曲重复 prepare：旧 scheduled 不残留，新 prepared 正常登记
    let mut plan = GaplessSlotPlan::default();
    plan_register(&mut plan, 1, "song-a");
    // progress loop 调度：prepared 提升为 scheduled，prepared 清空
    plan.scheduled = plan.prepared.take();
    assert_eq!(plan.scheduled, Some("song-a"));
    plan_register(&mut plan, 2, "song-a");
    assert_eq!(plan.scheduled, None);
    assert_eq!(plan.prepared, Some("song-a"));
}

#[test]
fn gapless_decision_precondition_priority_is_stable() {
    // S6-06：把已折叠进锁内的前置条件优先级用测试钉死，后续新增条件时先看这里。
    // 判定顺序：epoch → has_next → gapless_enabled/seq。
    // 1) epoch 不符优先级最高：即使没有下一首也不清空，避免旧 epoch 损坏新状态。
    assert_eq!(
        decide_gapless_prepare(9, 1, 1, 5, true, false),
        GaplessPrepareAction::Ignore
    );
    assert_eq!(
        decide_gapless_prepare(9, 1, 99, 1, false, false),
        GaplessPrepareAction::Ignore
    );
    // 2) 无下一首：即使 gapless 关闭或 seq 过期也清空（队列确实已空）。
    assert_eq!(
        decide_gapless_prepare(1, 1, 1, 5, false, false),
        GaplessPrepareAction::ClearAll
    );
    assert_eq!(
        decide_gapless_prepare(1, 1, 0, 5, false, false),
        GaplessPrepareAction::ClearAll
    );
    // 3) 有下一首但 gapless 关闭：忽略且不清现有槽位。
    assert_eq!(
        decide_gapless_prepare(1, 1, 99, 1, false, true),
        GaplessPrepareAction::Ignore
    );
    // 4) seq 单调：等于或大于当前 seq 都允许登记；小于当前 seq 忽略。
    assert_eq!(
        decide_gapless_prepare(1, 1, 1, 1, true, true),
        GaplessPrepareAction::RegisterNew
    );
    assert_eq!(
        decide_gapless_prepare(1, 1, 7, 4, true, true),
        GaplessPrepareAction::RegisterNew
    );
    assert_eq!(
        decide_gapless_prepare(1, 1, 3, 4, true, true),
        GaplessPrepareAction::Ignore
    );
}
// ===== S6-13：锁外读取/解码与并发回写保护 =====

#[test]
fn device_switch_commit_decision_requires_same_target() {
    assert_eq!(
        decide_device_switch_commit(Some("a.flac"), PlaybackState::Playing, Some("a.flac")),
        DeviceSwitchCommitDecision::Commit
    );
    assert_eq!(
        decide_device_switch_commit(Some("a.flac"), PlaybackState::Paused, Some("a.flac")),
        DeviceSwitchCommitDecision::Commit
    );
    // 解码期间切歌：旧路径不能覆盖新播放
    assert_eq!(
        decide_device_switch_commit(Some("a.flac"), PlaybackState::Playing, Some("b.flac")),
        DeviceSwitchCommitDecision::Retry
    );
    // 解码期间停止：不能复活已停止的旧曲目
    assert_eq!(
        decide_device_switch_commit(Some("a.flac"), PlaybackState::Stopped, Some("a.flac")),
        DeviceSwitchCommitDecision::Retry
    );
    // 解码期间从停止态开始新播放：需要重新解码新路径
    assert_eq!(
        decide_device_switch_commit(None, PlaybackState::Playing, Some("b.flac")),
        DeviceSwitchCommitDecision::Retry
    );
    // 无曲目可恢复：只要仍处于停止态就允许只切换设备
    assert_eq!(
        decide_device_switch_commit(None, PlaybackState::Stopped, Some("stale.flac")),
        DeviceSwitchCommitDecision::Commit
    );
    assert_eq!(
        decide_device_switch_commit(None, PlaybackState::Stopped, None),
        DeviceSwitchCommitDecision::Commit
    );
}

fn test_player_state(state: PlaybackState, volume: f32) -> PlayerState {
    PlayerState {
        state,
        volume,
        position: 0.0,
        duration: Some(10.0),
        current_path: None,
        client_operation_id: None,
    }
}

fn test_gapless_with_path(path: Option<&str>) -> GaplessState {
    GaplessState {
        current_playback_path: path.map(str::to_string),
        ..GaplessState::default()
    }
}

#[tokio::test]
async fn gain_refresh_releases_locks_during_tag_read() {
    let play_lock = Arc::new(Mutex::new(()));
    let handle = Arc::new(Mutex::new(Some(0.0f32)));
    let gapless = Arc::new(Mutex::new(test_gapless_with_path(Some("song.flac"))));
    let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.5)));
    let epoch = Arc::new(AtomicU64::new(0));
    let mode = Arc::new(AtomicU8::new(ReplayGainMode::Track.to_u8()));
    let (started_tx, started_rx) = tokio::sync::oneshot::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

    let play_lock_t = play_lock.clone();
    let handle_t = handle.clone();
    let gapless_t = gapless.clone();
    let state_t = state.clone();
    let epoch_t = epoch.clone();
    let mode_t = mode.clone();
    let task = tokio::spawn(async move {
        refresh_current_gain_outside_locks(
            &play_lock_t,
            &handle_t,
            &gapless_t,
            &state_t,
            &epoch_t,
            &mode_t,
            ReplayGainMode::Track,
            |h: &mut f32, volume, gain| {
                *h = effective_volume(volume, gain);
            },
            move |path, gain_mode| {
                assert_eq!(path, "song.flac");
                assert_eq!(gain_mode, ReplayGainMode::Track);
                let _ = started_tx.send(());
                let _ = release_rx.recv();
                -6.5
            },
        )
        .await
    });

    started_rx.await.unwrap();
    // 标签读取阻塞期间，pause/seek/resume 与进度轮询所需的三把锁都必须可获取。
    assert!(
        play_lock.try_lock().is_ok(),
        "play_lock must not be held during ReplayGain read"
    );
    assert!(
        handle.try_lock().is_ok(),
        "handle lock must not be held during ReplayGain read"
    );
    assert!(
        gapless.try_lock().is_ok(),
        "gapless lock must not be held during ReplayGain read"
    );

    release_tx.send(()).unwrap();
    assert!(task.await.unwrap());
    assert_eq!(epoch.load(Ordering::Acquire), 1);
    let g = gapless.lock().await;
    assert_eq!(g.current_gain_db, -6.5);
    assert_eq!(g.current_playback_path.as_deref(), Some("song.flac"));
    drop(g);
    let expected = effective_volume(0.5, -6.5);
    assert!((handle.lock().await.unwrap() - expected).abs() < 1e-6);
}

#[tokio::test]
async fn gain_refresh_discards_stale_track_result() {
    let play_lock = Arc::new(Mutex::new(()));
    let handle = Arc::new(Mutex::new(Some(0.25f32)));
    let mut initial_gapless = test_gapless_with_path(Some("song.flac"));
    initial_gapless.current_gain_db = 1.5;
    let gapless = Arc::new(Mutex::new(initial_gapless));
    let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.8)));
    let epoch = Arc::new(AtomicU64::new(0));
    let mode = Arc::new(AtomicU8::new(ReplayGainMode::Track.to_u8()));
    let (started_tx, started_rx) = tokio::sync::oneshot::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

    let play_lock_t = play_lock.clone();
    let handle_t = handle.clone();
    let gapless_t = gapless.clone();
    let state_t = state.clone();
    let epoch_t = epoch.clone();
    let mode_t = mode.clone();
    let task = tokio::spawn(async move {
        refresh_current_gain_outside_locks(
            &play_lock_t,
            &handle_t,
            &gapless_t,
            &state_t,
            &epoch_t,
            &mode_t,
            ReplayGainMode::Track,
            |h: &mut f32, volume, gain| {
                *h = effective_volume(volume, gain);
            },
            move |_path, _gain_mode| {
                let _ = started_tx.send(());
                let _ = release_rx.recv();
                -9.0
            },
        )
        .await
    });

    started_rx.await.unwrap();
    // 模拟读取期间切歌：旧曲目的增益结果必须丢弃。
    gapless.lock().await.current_playback_path = Some("other.flac".to_string());
    release_tx.send(()).unwrap();
    assert!(!task.await.unwrap());
    let g = gapless.lock().await;
    assert_eq!(g.current_gain_db, 1.5);
    assert_eq!(g.current_playback_path.as_deref(), Some("other.flac"));
    drop(g);
    assert_eq!(handle.lock().await.unwrap(), 0.25);
}

#[tokio::test]
async fn gain_refresh_discards_result_when_mode_changes() {
    let play_lock = Arc::new(Mutex::new(()));
    let handle = Arc::new(Mutex::new(Some(0.25f32)));
    let gapless = Arc::new(Mutex::new(test_gapless_with_path(Some("song.flac"))));
    let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.8)));
    let epoch = Arc::new(AtomicU64::new(0));
    let mode = Arc::new(AtomicU8::new(ReplayGainMode::Track.to_u8()));
    let (started_tx, started_rx) = tokio::sync::oneshot::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

    let play_lock_t = play_lock.clone();
    let handle_t = handle.clone();
    let gapless_t = gapless.clone();
    let state_t = state.clone();
    let epoch_t = epoch.clone();
    let mode_t = mode.clone();
    let task = tokio::spawn(async move {
        refresh_current_gain_outside_locks(
            &play_lock_t,
            &handle_t,
            &gapless_t,
            &state_t,
            &epoch_t,
            &mode_t,
            ReplayGainMode::Track,
            |h: &mut f32, volume, gain| {
                *h = effective_volume(volume, gain);
            },
            move |_path, _gain_mode| {
                let _ = started_tx.send(());
                let _ = release_rx.recv();
                -9.0
            },
        )
        .await
    });

    started_rx.await.unwrap();
    // 读取期间用户切到 Album：旧的 Track 结果不得覆盖当前模式。
    mode.store(ReplayGainMode::Album.to_u8(), Ordering::SeqCst);
    release_tx.send(()).unwrap();
    assert!(!task.await.unwrap());
    assert_eq!(gapless.lock().await.current_gain_db, 0.0);
    assert_eq!(handle.lock().await.unwrap(), 0.25);
}

#[tokio::test]
async fn device_switch_decode_runs_outside_playback_locks() {
    let play_lock = Arc::new(Mutex::new(()));
    let handle = Arc::new(Mutex::new(Some(7u32)));
    let mut initial_gapless = test_gapless_with_path(Some("current.flac"));
    initial_gapless.request_seq = 7;
    let gapless = Arc::new(Mutex::new(initial_gapless));
    let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.6)));
    let epoch = Arc::new(AtomicU64::new(3));
    let (started_tx, started_rx) = tokio::sync::oneshot::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();

    let play_lock_t = play_lock.clone();
    let handle_t = handle.clone();
    let gapless_t = gapless.clone();
    let state_t = state.clone();
    let task = tokio::spawn(async move {
        prepare_device_switch_playback(
            &play_lock_t,
            &handle_t,
            &gapless_t,
            &state_t,
            move |path| async move {
                assert_eq!(path, "current.flac");
                let _ = started_tx.send(());
                tokio::task::spawn_blocking(move || {
                    let _ = release_rx.recv();
                })
                .await
                .unwrap();
                Ok::<u32, String>(42)
            },
        )
        .await
    });

    started_rx.await.unwrap();
    // 解码阻塞期间，play_lock/handle/gapless 都必须可获取。
    assert!(
        play_lock.try_lock().is_ok(),
        "play_lock must not be held during device-switch decode"
    );
    assert!(
        handle.try_lock().is_ok(),
        "handle lock must not be held during device-switch decode"
    );
    assert!(
        gapless.try_lock().is_ok(),
        "gapless lock must not be held during device-switch decode"
    );
    // S6-10：准备阶段不改 gapless；只有提交且目标未变时才清理/推进 epoch。
    let g = gapless.lock().await;
    assert_eq!(g.request_seq, 7);
    assert_eq!(g.current_playback_path.as_deref(), Some("current.flac"));
    drop(g);
    assert_eq!(epoch.load(Ordering::Acquire), 3);

    release_tx.send(()).unwrap();
    let prepared = task.await.unwrap().unwrap();
    assert_eq!(prepared, Some(("current.flac".to_string(), 42u32)));
    let g = gapless.lock().await;
    assert_eq!(g.request_seq, 7);
    drop(g);
    assert_eq!(epoch.load(Ordering::Acquire), 3);
}

#[tokio::test]
async fn device_switch_stopped_state_skips_decode() {
    let play_lock = Mutex::new(());
    let handle = Mutex::new(Some(7u32));
    let gapless = Mutex::new(test_gapless_with_path(Some("stale.flac")));
    let state = RwLock::new(test_player_state(PlaybackState::Stopped, 0.6));
    // 解码闭包不会被调用（调用即报错）；gapless 留到提交阶段再清理。
    let prepared =
        prepare_device_switch_playback(&play_lock, &handle, &gapless, &state, |_path| async move {
            Err::<u32, String>("must not decode".to_string())
        })
        .await
        .unwrap();
    assert_eq!(prepared, None);
}

/// 生成一个极小的有效 PCM WAV（8kHz/8-bit/mono，0.01s），用于构造
/// StreamingSoundData 以测试切设备解码失败时 gapless 预排不被破坏。
fn create_tiny_wav() -> tempfile::NamedTempFile {
    use std::io::Write;
    const SAMPLE_RATE: u32 = 8_000;
    const DATA_LEN: u32 = 80; // 10ms
    let mut buf = Vec::new();
    buf.extend_from_slice(b"RIFF");
    buf.extend_from_slice(&(36 + DATA_LEN).to_le_bytes());
    buf.extend_from_slice(b"WAVE");
    buf.extend_from_slice(b"fmt ");
    buf.extend_from_slice(&16u32.to_le_bytes());
    buf.extend_from_slice(&1u16.to_le_bytes()); // PCM
    buf.extend_from_slice(&1u16.to_le_bytes()); // mono
    buf.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    buf.extend_from_slice(&SAMPLE_RATE.to_le_bytes()); // byte rate (8-bit mono)
    buf.extend_from_slice(&1u16.to_le_bytes()); // block align
    buf.extend_from_slice(&8u16.to_le_bytes()); // bits per sample
    buf.extend_from_slice(b"data");
    buf.extend_from_slice(&DATA_LEN.to_le_bytes());
    buf.resize(buf.len() + DATA_LEN as usize, 0x80);
    let mut tmp = tempfile::NamedTempFile::new().expect("create temp wav");
    tmp.write_all(&buf).expect("write wav");
    tmp.flush().expect("flush wav");
    tmp
}

#[tokio::test]
async fn seek_lock_waits_for_inflight_play_without_holding_handle() {
    // S6-10：seek 先等 play_lock；等待期间不能抢先用 handle 锁，
    // 否则 pause/resume/进度轮询会被 seek 堵住，且 seek 会落到底层旧 handle。
    let play_lock = Arc::new(Mutex::new(()));
    let handle = Arc::new(Mutex::new(Some(5u32)));
    let play_lock_t = play_lock.clone();
    let handle_t = handle.clone();

    let held_play = play_lock.lock().await; // 模拟 play 解码持有 play_lock
    let task = tokio::spawn(async move {
        let (_play_guard, handle_guard) = lock_play_and_handle(&play_lock_t, &handle_t).await;
        let value = *handle_guard;
        drop(handle_guard);
        drop(_play_guard);
        value
    });
    tokio::task::yield_now().await;

    assert!(
        handle.try_lock().is_ok(),
        "seek must wait on play_lock before touching the handle lock"
    );
    assert!(!task.is_finished());
    drop(held_play);
    assert_eq!(task.await.unwrap(), Some(5));
}

#[tokio::test]
async fn device_switch_decode_failure_preserves_gapless_plan() {
    // S6-10：切设备在锁外解码失败时，原曲目的 gapless 预解码、请求序号、
    // epoch 与当前增益/路径都必须原样保留。
    let wav = create_tiny_wav();
    let decoder =
        AudioDecoder::open(wav.path().to_str().expect("utf8 path")).expect("tiny wav decodes");
    let sound = StreamingSoundData::from_decoder(decoder);
    let mut initial = test_gapless_with_path(Some("current.flac"));
    initial.request_seq = 7;
    initial.current_gain_db = -2.5;
    initial.prepared = Some(PreparedNext {
        source_path: "next.flac".to_string(),
        playback_path: "next.wav".to_string(),
        sound,
        duration: Some(0.01),
        gain_db: -5.0,
    });
    let play_lock = Mutex::new(());
    let handle = Mutex::new(Some(7u32));
    let gapless = Mutex::new(initial);
    let state = RwLock::new(test_player_state(PlaybackState::Playing, 0.6));
    let epoch = AtomicU64::new(3);

    let result =
        prepare_device_switch_playback(&play_lock, &handle, &gapless, &state, |_path| async move {
            Err::<u32, String>("decode failed".to_string())
        })
        .await;
    assert_eq!(result, Err("decode failed".to_string()));
    let g = gapless.lock().await;
    assert_eq!(g.request_seq, 7);
    assert!(g.prepared.is_some());
    assert_eq!(g.current_gain_db, -2.5);
    assert_eq!(g.current_playback_path.as_deref(), Some("current.flac"));
    assert_eq!(epoch.load(Ordering::Acquire), 3);
}

fn prepared_next_with_identity(
    wav_path: &std::path::Path,
    source_path: &str,
    playback_path: &str,
) -> PreparedNext {
    let decoder =
        AudioDecoder::open(wav_path.to_str().expect("utf8 path")).expect("tiny wav decodes");
    PreparedNext {
        source_path: source_path.to_string(),
        playback_path: playback_path.to_string(),
        sound: StreamingSoundData::from_decoder(decoder),
        duration: Some(0.01),
        gain_db: 0.0,
    }
}

#[test]
fn prepared_identity_distinguishes_playback_path_for_same_source() {
    let expected = PreparedNextIdentity::new("song.flac", "song.play.wav");
    assert_ne!(
        expected,
        PreparedNextIdentity::new("song.flac", "song-old.play.wav")
    );
    assert_ne!(
        expected,
        PreparedNextIdentity::new("other.flac", "song.play.wav")
    );
}

#[tokio::test]
async fn prepared_identity_mismatch_keeps_replacement_for_replan() {
    let wav = create_tiny_wav();
    let mut g = test_gapless_with_path(Some("current.flac"));
    let old = prepared_next_with_identity(wav.path(), "old-next.flac", "old-next.play.wav");
    let old_identity = old.identity();
    g.prepared = Some(old);
    assert!(g.prepared_matches(&old_identity));

    let replacement = prepared_next_with_identity(wav.path(), "new-next.flac", "new-next.play.wav");
    let replacement_identity = replacement.identity();
    g.prepared = Some(replacement);

    assert!(!g.prepared_matches(&old_identity));
    let err = g
        .take_prepared_matching(&old_identity)
        .err()
        .expect("stale identity must not take");
    assert_eq!(
        err,
        TakePreparedError::IdentityMismatch {
            expected: old_identity,
            actual: replacement_identity.clone(),
        }
    );
    assert!(
        g.prepared_matches(&replacement_identity),
        "replacement must remain intact for next controller"
    );
    assert!(g.take_prepared_matching(&replacement_identity).is_ok());
    assert!(g.prepared.is_none());
    let err = g
        .take_prepared_matching(&replacement_identity)
        .err()
        .expect("missing prepared");
    assert_eq!(err, TakePreparedError::Missing);
}

// ===== S6-08：ReplayGain / gapless / 普播衔接与切换边界 =====

#[test]
fn ordinary_play_clears_pending_gapless_and_sets_new_track_gain() {
    let epoch = AtomicU64::new(4);
    let mut g = test_gapless_with_path(Some("old.flac"));
    g.current_gain_db = -9.0;
    g.request_seq = 7;

    g.reset_for_track(&epoch, Some("new.flac".to_string()), -6.5);

    assert_eq!(g.request_seq, 0);
    assert!(g.prepared.is_none());
    assert_eq!(g.current_gain_db, -6.5);
    assert_eq!(g.current_playback_path.as_deref(), Some("new.flac"));
    assert_eq!(epoch.load(Ordering::Acquire), 5);
}

#[test]
fn stop_resets_current_gain_and_playback_path() {
    let epoch = AtomicU64::new(2);
    let mut g = test_gapless_with_path(Some("song.flac"));
    g.current_gain_db = -7.25;
    g.request_seq = 3;

    g.reset_for_track(&epoch, None, 0.0);

    assert_eq!(g.request_seq, 0);
    assert!(g.prepared.is_none());
    assert_eq!(g.current_gain_db, 0.0);
    assert_eq!(g.current_playback_path, None);
    assert_eq!(epoch.load(Ordering::Acquire), 3);
}

#[test]
fn seek_invalidation_keeps_current_gain_and_path() {
    // seek/选项刷新只清下一首计划，不得把当前曲目 ReplayGain 清零，
    // 否则 set_volume 会按 0 dB 错误计算当前曲目音量。
    let epoch = AtomicU64::new(3);
    let mut g = test_gapless_with_path(Some("song.flac"));
    g.current_gain_db = -7.25;
    g.request_seq = 5;

    g.clear_pending(&epoch);

    assert_eq!(g.request_seq, 0);
    assert!(g.prepared.is_none());
    assert_eq!(g.current_gain_db, -7.25);
    assert_eq!(g.current_playback_path.as_deref(), Some("song.flac"));
    assert_eq!(epoch.load(Ordering::Acquire), 4);
}

#[test]
fn gapless_promotion_inherits_scheduled_track_gain() {
    let mut g = test_gapless_with_path(Some("song-a.flac"));
    g.current_gain_db = -9.0;

    g.apply_promoted_track("song-b.flac".to_string(), -2.5, 1.0);

    assert_eq!(g.current_gain_db, -2.5);
    assert_eq!(g.current_playback_path.as_deref(), Some("song-b.flac"));
    assert_eq!(g.playback_speed(), 1.0);
    assert!(g.prepared.is_none());
}

#[test]
fn gapless_promotion_tracks_locked_tempo_speed_and_reset_boundaries() {
    let epoch = AtomicU64::new(10);
    let mut g = GaplessState::default();
    assert_eq!(g.playback_speed(), 1.0);

    // AutoMix 锁调提升：随后 seek/暂停/切设备清计划时必须保留当前倍率。
    g.apply_promoted_track("song-b.flac".to_string(), -3.0, 128.0 / 126.0);
    let expected = 128.0 / 126.0;
    assert!((g.playback_speed() - expected).abs() < 1e-12);
    g.clear_pending(&epoch);
    assert!((g.playback_speed() - expected).abs() < 1e-12);

    // 连续下一首重新继承新的规划倍率，而不是保留上一首倍率。
    g.apply_promoted_track("song-c.flac".to_string(), -1.5, 0.97);
    assert!((g.playback_speed() - 0.97).abs() < 1e-12);

    // 普通播放/停止重置为原速。
    g.reset_for_track(&epoch, Some("manual.flac".to_string()), -4.0);
    assert_eq!(g.playback_speed(), 1.0);

    // 异常倍率统一回退原速，避免除零/越界破坏时间轴换算。
    for invalid in [0.0, -0.5, 0.49, 2.01, f64::NAN, f64::INFINITY] {
        g.apply_promoted_track("song-d.flac".to_string(), 0.0, invalid);
        assert_eq!(g.playback_speed(), 1.0, "invalid speed {invalid}");
    }
}

#[test]
fn gapless_original_speed_restore_preserves_track_identity_across_pause() {
    let epoch = AtomicU64::new(20);
    let mut g = GaplessState::default();
    let speed = 128.0 / 126.0;
    g.apply_promoted_track("song-b.flac".to_string(), -3.0, speed);
    let track_seq = g.current_track_seq;

    // 暂停会清下一首计划并推进 gapless epoch，但不换当前曲目：身份序号必须保持不变，
    // 否则过渡收尾换回原速流时会被误判成「曲目已变化」而拒绝恢复。
    g.clear_pending(&epoch);
    assert_eq!(g.current_track_seq, track_seq);
    assert!((g.playback_speed() - speed).abs() < 1e-12);

    // 过渡收尾换回原速流：只降倍率，不改变当前曲目身份/路径/增益。
    g.set_current_playback_speed(1.0);
    assert_eq!(g.playback_speed(), 1.0);
    assert_eq!(g.current_track_seq, track_seq);
    assert_eq!(g.current_playback_path.as_deref(), Some("song-b.flac"));
    assert_eq!(g.current_gain_db, -3.0);

    // 真正换曲/提升曲目才推进身份序号，让旧过渡的恢复任务失效。
    g.apply_promoted_track("song-c.flac".to_string(), -2.0, 1.0);
    assert_ne!(g.current_track_seq, track_seq);
}

// ===== S6-02：拆出 player.rs 时补齐的纯逻辑边界 =====

#[test]
fn file_name_for_log_strips_directories_and_handles_missing_name() {
    assert_eq!(
        file_name_for_log("/Users/alice/Music/song.flac"),
        "song.flac"
    );
    assert_eq!(file_name_for_log("song.flac"), "song.flac");
    assert_eq!(file_name_for_log("/"), "<unknown>");
}

#[test]
fn effective_decibels_mutes_zero_volume_and_matches_gain() {
    assert_eq!(effective_decibels(0.0, 12.0), Decibels::SILENCE);
    let db = effective_decibels(0.5, -6.0206);
    let expected = amplitude_to_decibels(effective_volume(0.5, -6.0206));
    assert!((db.0 - expected.0).abs() < 1e-5);
    assert!((db.0 - (-12.0412)).abs() < 0.001);
}

#[test]
fn abort_inflight_clears_inflight_marker_only_for_current_generation() {
    let intent = PlayIntent::default();
    let gen = intent.begin_play();
    intent.request_pause();
    intent.abort_inflight(gen);
    assert!(!intent.is_in_flight());
    assert_eq!(intent.commit_decision(gen), PlayCommit::Play);

    let gen_new = intent.begin_play();
    intent.abort_inflight(gen);
    assert!(
        intent.is_in_flight(),
        "迟到的旧代数 abort 不得清新请求在途标记"
    );
    intent.abort_inflight(gen_new);
    assert!(!intent.is_in_flight());
}

// ===== S6-14：进度循环事件驱动 + 暂停态无周期 emit =====

#[test]
fn paused_state_never_emits_periodic_progress() {
    // 模拟暂停期间连续 25 个 tick（约 5 秒）：即使 250ms emit 节流早已到期，
    // 状态机也必须全部返回 WaitForWake，不能进入 Tick/emit。
    for kira_state in [
        KiraPlaybackState::Playing,
        KiraPlaybackState::Pausing,
        KiraPlaybackState::Paused,
        KiraPlaybackState::WaitingToResume,
        KiraPlaybackState::Resuming,
        KiraPlaybackState::Stopping,
    ] {
        for _ in 0..25 {
            assert_eq!(
                progress_loop_step(PlaybackState::Paused, kira_state, true),
                ProgressLoopStep::WaitForWake,
                "app paused + kira {kira_state:?} must not emit periodic progress"
            );
        }
    }
    // 仅应用层 Playing 才按 250ms 节流周期 tick；kira 过渡态不能卡死进度循环。
    for kira_state in [
        KiraPlaybackState::Playing,
        KiraPlaybackState::Pausing,
        KiraPlaybackState::Paused,
        KiraPlaybackState::WaitingToResume,
        KiraPlaybackState::Resuming,
    ] {
        assert_eq!(
            progress_loop_step(PlaybackState::Playing, kira_state, true),
            ProgressLoopStep::Tick { emit: true },
            "app playing + kira {kira_state:?} must keep progress loop alive"
        );
        assert_eq!(
            progress_loop_step(PlaybackState::Playing, kira_state, false),
            ProgressLoopStep::Tick { emit: false }
        );
    }
    // kira 句柄停止时优先进入收尾/gapless 衔接。
    assert_eq!(
        progress_loop_step(PlaybackState::Playing, KiraPlaybackState::Stopped, true),
        ProgressLoopStep::HandleFinished
    );
    assert_eq!(
        progress_loop_step(PlaybackState::Paused, KiraPlaybackState::Stopped, false),
        ProgressLoopStep::HandleFinished
    );
}

// ===== S6-15：过期 play 提前放弃与跳过解码/标签读 =====

#[test]
fn stale_play_preparation_skips_decode_and_gain_read_without_touching_newer_request() {
    let intent = PlayIntent::default();
    let gen_a = intent.begin_play();
    let gen_b = intent.begin_play();

    let mut decoded = false;
    let mut gain_read = false;
    let stale = prepare_play_track(
        &intent,
        gen_a,
        ReplayGainMode::Track,
        || {
            decoded = true;
            Ok::<u32, String>(1)
        },
        || {
            gain_read = true;
            -6.0
        },
    );
    assert!(matches!(stale, Ok(PlayPreparation::Superseded)));
    assert!(!decoded, "过期请求不得开始解码");
    assert!(!gain_read, "过期请求不得读取 ReplayGain 标签");
    // 旧请求的放弃不能破坏新请求的有效性。
    assert_eq!(intent.commit_decision(gen_a), PlayCommit::Abort);
    assert_eq!(intent.commit_decision(gen_b), PlayCommit::Play);

    let current = prepare_play_track(
        &intent,
        gen_b,
        ReplayGainMode::Track,
        || Ok::<u32, String>(2),
        || -3.5,
    );
    assert!(matches!(
        current,
        Ok(PlayPreparation::Ready { decoder: 2, gain_db }) if (gain_db + 3.5).abs() < 1e-9
    ));
}

#[test]
fn play_superseded_after_decode_skips_replay_gain_read() {
    let intent = PlayIntent::default();
    let gen_a = intent.begin_play();
    let mut gain_read = false;

    let result = prepare_play_track(
        &intent,
        gen_a,
        ReplayGainMode::Track,
        || {
            // 模拟解码较慢期间用户又点了一首：新 play 领取代数。
            let _gen_b = intent.begin_play();
            Ok::<u32, String>(7)
        },
        || {
            gain_read = true;
            -6.0
        },
    );
    assert!(matches!(result, Ok(PlayPreparation::Superseded)));
    assert!(
        !gain_read,
        "解码完成后发现请求过期，应跳过 ReplayGain 标签读"
    );
}

#[test]
fn play_superseded_during_gain_read_is_discarded() {
    let intent = PlayIntent::default();
    let gen_a = intent.begin_play();

    let result = prepare_play_track(
        &intent,
        gen_a,
        ReplayGainMode::Track,
        || Ok::<u32, String>(7),
        || {
            // 模拟读标签期间 stop/新 play 推进代数。
            intent.supersede();
            -6.0
        },
    );
    assert!(matches!(result, Ok(PlayPreparation::Superseded)));
    assert_eq!(intent.commit_decision(gen_a), PlayCommit::Abort);
}

#[test]
fn play_preparation_skips_gain_read_when_off_and_propagates_decode_error() {
    let intent = PlayIntent::default();
    let gen = intent.begin_play();

    let ready = prepare_play_track(
        &intent,
        gen,
        ReplayGainMode::Off,
        || Ok::<u32, String>(3),
        || panic!("ReplayGain Off 不应读取标签"),
    );
    assert!(matches!(
        ready,
        Ok(PlayPreparation::Ready { decoder: 3, gain_db }) if gain_db == 0.0
    ));

    let error = prepare_play_track::<u32, _, _>(
        &intent,
        gen,
        ReplayGainMode::Track,
        || Err("bad audio".to_string()),
        || panic!("解码失败不应读取标签"),
    );
    assert!(matches!(error, Err(ref msg) if msg == "bad audio"));
}

// ===== S6-19：seek 上界校验必须使用切歌/解码提交后的当前曲目时长 =====

#[test]
fn seek_time_validation_rejects_invalid_and_out_of_range_values() {
    assert!(validate_seek_time(f64::NAN, Some(100.0)).is_err());
    assert!(validate_seek_time(f64::INFINITY, Some(100.0)).is_err());
    assert!(validate_seek_time(-0.1, Some(100.0)).is_err());
    assert!(validate_seek_time(100.1, Some(100.0)).is_err());
    assert!(validate_seek_time(100.0, Some(100.0)).is_ok());
    assert!(validate_seek_time(0.0, Some(100.0)).is_ok());
    // 无有效时长（None/0）不设上界，交由后续 seek 处理
    assert!(validate_seek_time(500.0, None).is_ok());
    assert!(validate_seek_time(500.0, Some(0.0)).is_ok());
}

#[tokio::test]
async fn seek_waits_for_play_commit_before_using_current_duration() {
    // 模拟切歌解码持有 play_lock：旧曲 duration=300 时 seek 150 本会被误判合法/非法，
    // seek 必须等新曲提交后按新曲 duration=120 校验（150 应被拒绝）。
    let play_lock = Arc::new(Mutex::new(()));
    let handle = Arc::new(Mutex::new(Some(1u32)));
    let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.8)));
    state.write().await.duration = Some(300.0);

    let held_play = play_lock.lock().await;
    let play_lock_t = play_lock.clone();
    let handle_t = handle.clone();
    let state_t = state.clone();
    let task = tokio::spawn(async move {
        let (_play_guard, _handle_guard) = lock_play_and_handle(&play_lock_t, &handle_t).await;
        let current_duration = state_t.read().await.duration;
        validate_seek_time(150.0, current_duration)
    });
    tokio::task::yield_now().await;
    assert!(
        !task.is_finished(),
        "seek 应等待正在提交的 play 释放 play_lock"
    );

    // 新曲提交：duration 变为 120 后释放 play_lock
    state.write().await.duration = Some(120.0);
    drop(held_play);
    assert_eq!(
        task.await.unwrap(),
        Err("Seek time exceeds duration".to_string())
    );
}

#[tokio::test]
async fn seek_after_switch_uses_new_longer_duration() {
    // 反向场景：旧曲 duration=120 时 seek 150 应被拒，但切到新曲 duration=300 后应允许。
    let play_lock = Arc::new(Mutex::new(()));
    let handle = Arc::new(Mutex::new(Some(1u32)));
    let state = Arc::new(RwLock::new(test_player_state(PlaybackState::Playing, 0.8)));
    state.write().await.duration = Some(120.0);

    let held_play = play_lock.lock().await;
    let play_lock_t = play_lock.clone();
    let handle_t = handle.clone();
    let state_t = state.clone();
    let task = tokio::spawn(async move {
        let (_play_guard, _handle_guard) = lock_play_and_handle(&play_lock_t, &handle_t).await;
        let current_duration = state_t.read().await.duration;
        validate_seek_time(150.0, current_duration)
    });
    tokio::task::yield_now().await;
    assert!(!task.is_finished());

    state.write().await.duration = Some(300.0);
    drop(held_play);
    assert_eq!(task.await.unwrap(), Ok(()));
}
