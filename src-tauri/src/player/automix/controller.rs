//! AutoMix 控制器与执行器：拍点等待、顺序/滤波/等功率过渡执行、旧曲淡出与兜底恢复。

use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

use kira::sound::streaming::StreamingSoundData;
use kira::sound::PlaybackPosition;
use kira::{Decibels, Tween};
use tauri::Emitter;
use tracing::{info, warn};

use super::super::automix_stretch::WsolaStreamDecoder;
use super::super::gapless::{PreparedNext, PreparedNextIdentity, TakePreparedError};
use super::super::state::{effective_decibels, PlaybackState};
use super::*;
use crate::audio_decoder::{AudioDecoder, AudioDecoderError};

/// 控制器执行阶段的失败分类：下一首身份变化不是曲目失败，只释放旧控制器，
/// 保留新 prepared 供下一轮重新规划，不写入 failed_source_path。
#[derive(Debug, Clone, PartialEq, Eq)]
enum TransitionAbort {
    StalePrepared {
        expected: PreparedNextIdentity,
        actual: Option<PreparedNextIdentity>,
    },
    Failed(String),
}

impl TransitionAbort {
    fn from_take_error(expected: &PreparedNextIdentity, err: TakePreparedError) -> Self {
        match err {
            TakePreparedError::Missing => Self::StalePrepared {
                expected: expected.clone(),
                actual: None,
            },
            TakePreparedError::IdentityMismatch { actual, .. } => Self::StalePrepared {
                expected: expected.clone(),
                actual: Some(actual),
            },
        }
    }
}

impl std::fmt::Display for TransitionAbort {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::StalePrepared { expected, actual } => write!(
                f,
                "prepared next track changed (expected {}, actual {})",
                describe_prepared_identity(Some(expected)),
                describe_prepared_identity(actual.as_ref())
            ),
            Self::Failed(message) => f.write_str(message),
        }
    }
}

impl From<String> for TransitionAbort {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}

impl From<&str> for TransitionAbort {
    fn from(message: &str) -> Self {
        Self::Failed(message.to_string())
    }
}

fn describe_prepared_identity(identity: Option<&PreparedNextIdentity>) -> String {
    match identity {
        Some(identity) => format!("{} => {}", identity.source_path, identity.playback_path),
        None => "none".to_string(),
    }
}

async fn validate_prepared_identity(
    ctx: &AutoMixControllerContext,
    expected: &PreparedNextIdentity,
) -> Result<(), TransitionAbort> {
    let g = ctx.gapless.lock().await;
    if g.prepared_matches(expected) {
        Ok(())
    } else {
        Err(TransitionAbort::StalePrepared {
            expected: expected.clone(),
            actual: g.prepared.as_ref().map(PreparedNext::identity),
        })
    }
}

/// 为 AutoMix 下一首按规划倍率构建流式锁调拉伸音源（独立打开路径，不改动
/// `PreparedNext` 保留的原速 sound，便于异常回滚/重试）。必须闭包外异步执行：
/// 解码器打开与 WSOLA 预处理是阻塞文件/CPU 工作，不得在持锁期间调用。
async fn build_stretched_next_sound(
    playback_path: &str,
    speed: f64,
) -> Option<StreamingSoundData<AudioDecoderError>> {
    let path = playback_path.to_string();
    match tokio::task::spawn_blocking(move || -> Result<_, String> {
        let decoder = AudioDecoder::open(&path).map_err(|err| err.to_string())?;
        let stretched =
            WsolaStreamDecoder::new(decoder, speed).map_err(|err| format!("{err:?}"))?;
        Ok(StreamingSoundData::from_decoder(stretched))
    })
    .await
    {
        Ok(Ok(sound)) => Some(sound),
        Ok(Err(err)) => {
            warn!(
                    "AutoMix 锁调拉伸准备失败，下一首回退原速 (speed={speed:.4}, path={playback_path}): {err}"
                );
            None
        }
        Err(err) => {
            warn!(
                    "AutoMix 锁调拉伸构建任务失败，下一首回退原速 (speed={speed:.4}, path={playback_path}): {err}"
                );
            None
        }
    }
}

/// 顺序交接/滤波淡出被下一首身份变化打断时，把旧曲音量恢复到正常基础值，
/// 避免旧曲停在淡出中途的静音/低音量位置；随后由调用方复位过渡混音状态。
async fn restore_current_track_volume(
    ctx: &AutoMixControllerContext,
    gain_a: f64,
    duration: Duration,
) {
    let volume = ctx.state.read().await.volume;
    let mut handle = ctx.handle.lock().await;
    if let Some(h) = handle.as_mut() {
        h.set_volume(
            effective_decibels(volume, gain_a),
            Tween {
                duration,
                ..Default::default()
            },
        );
    }
    ctx.automix.set_current_fade(1.0);
    ctx.automix.set_current_extra_db(0.0);
}

pub(super) async fn run_controller(
    ctx: AutoMixControllerContext,
    generation: u64,
    mode: AutoMixMode,
    next_track: PreparedNextIdentity,
    _guard: TransitionGuard,
) {
    let (current_playback_path, actual_prepared, next_playback_path) = {
        let g = ctx.gapless.lock().await;
        (
            g.current_playback_path.clone(),
            g.prepared.as_ref().map(PreparedNext::identity),
            Some(next_track.playback_path.clone()),
        )
    };
    if actual_prepared.as_ref() != Some(&next_track) {
        info!(
            "AutoMix {} release controller before planning: prepared next track changed (expected {}, actual {})",
            mode.as_str(),
            describe_prepared_identity(Some(&next_track)),
            describe_prepared_identity(actual_prepared.as_ref())
        );
        ctx.automix.mark_failed(generation, None).await;
        return;
    }

    // 所有档位（含柔滑渐变）都先用轻量曲首/曲尾分析取得响度，供过渡期响度匹配。
    let (tail_loudness, head_loudness) = tokio::join!(
        async {
            match current_playback_path.as_deref() {
                Some(path) => ctx.automix.ensure_tail_loudness(path, None).await,
                None => None,
            }
        },
        async {
            match next_playback_path.as_deref() {
                Some(path) => ctx.automix.ensure_head_loudness(path, None).await,
                None => None,
            }
        }
    );
    if ctx.automix.generation() != generation {
        return;
    }
    if ctx.automix.mode() != mode {
        ctx.automix.mark_failed(generation, None).await;
        return;
    }
    let loudness = match (tail_loudness, head_loudness) {
        (Some(tail), Some(head)) => TransitionLoudness::new(tail, head),
        _ => None,
    };
    if loudness.is_none() {
        warn!("AutoMix loudness profiles unavailable; skip loudness match");
    }
    let trailing_silence = tail_loudness
        .filter(|profile| profile.is_valid())
        .map(|profile| profile.trailing_silence.max(0.0))
        .unwrap_or(0.0);
    // 柔滑、节拍/切点回退短叠与无可靠分析的回退路径都从下一首首个可听点进入，
    // 避免前导静音让交叉淡化前半段只有旧曲在淡出；节拍/强起音档位随后覆盖为各自入场点。
    let head_entry_offset = head_loudness
        .filter(|head| head.is_valid())
        .map(|head| head.first_audible)
        .unwrap_or(0.0);

    let (next_analysis, current_analysis, tail_grid) = if mode.needs_next_beat_analysis() {
        let next_analysis = match next_playback_path.as_deref() {
            Some(path) => ctx.automix.ensure_analysis(path, None).await,
            None => None,
        };
        let (current_analysis, tail_grid) = if mode.uses_current_beat_grid() {
            let current_fut = async {
                match current_playback_path.as_deref() {
                    Some(path) => ctx.automix.ensure_analysis(path, None).await,
                    None => None,
                }
            };
            let tail_fut = async {
                match current_playback_path.as_deref() {
                    Some(path) => ctx.automix.ensure_tail_beat(path, None).await,
                    None => None,
                }
            };
            tokio::join!(current_fut, tail_fut)
        } else {
            (None, None)
        };
        if ctx.automix.generation() != generation {
            return;
        }
        if ctx.automix.mode() != mode {
            ctx.automix.mark_failed(generation, None).await;
            return;
        }
        (next_analysis, current_analysis, tail_grid)
    } else {
        (None, None, None)
    };
    // AutoMix 过渡收尾会把当前曲恢复为 1.0×；这里仍读取 gapless 倍率作为规划基准，
    // 兼容过渡中/设备切换等仍处于非原速倍率的规划场景。
    let current_speed = ctx.gapless.lock().await.playback_speed();
    let PlannedModeTransition {
        plan,
        wait_beat,
        filter_entry_offset,
        filter_tuning,
        current_bpm,
        next_bpm,
        harmonic_compatibility,
    } = plan_mode_transition_with_speed(
        mode,
        current_analysis.as_deref(),
        tail_grid,
        next_analysis.as_deref(),
        loudness,
        trailing_silence,
        head_entry_offset,
        current_speed,
    );

    // 框架不变量：连续混音方向的任何规划结果都不得退化为顺序静默交接；
    // 若未来新增规划分支破坏该约束，测试构建会立即暴露。
    debug_assert!(
        plan.direction != TransitionDirection::Continuous
            || plan.shape != TransitionShape::SequentialHandoff,
        "continuous AutoMix plan must never fall back to sequential handoff"
    );
    log_transition_plan(
        mode,
        &plan,
        wait_beat,
        current_bpm,
        next_bpm,
        harmonic_compatibility,
        current_speed,
    );

    // 锁调拉伸音源必须在进入拍点等待前预构建完成：若等到等待结束（拍点前数毫秒）
    // 再打开文件/初始化 WSOLA 解码器，会把下一首起播推迟到拍点之后。
    let prepared_stretched = match plan.next_track_speed {
        Some(speed) if (speed - 1.0).abs() > 1e-6 => {
            build_stretched_next_sound(&next_track.playback_path, speed).await
        }
        _ => None,
    };

    finish_controller_wait(
        ctx,
        generation,
        mode,
        next_track,
        plan,
        wait_beat,
        filter_entry_offset,
        filter_tuning,
        loudness,
        trailing_silence,
        prepared_stretched,
    )
    .await;
}

/// 输出一次规划的统一结构化日志：方向、执行形状、有效重叠窗口、对齐等待与兜底原因。
fn log_transition_plan(
    requested_mode: AutoMixMode,
    plan: &TransitionPlan,
    wait_beat: Option<BeatWait>,
    a_bpm: Option<f64>,
    b_bpm: Option<f64>,
    harmonic_compatibility: Option<f32>,
    current_speed: f64,
) {
    let direction = plan.direction.as_str();
    let shape = plan.shape.as_str();
    let alignment = match wait_beat {
        Some(BeatWait::Beat { grid, .. }) => {
            format!("beat grid {:.1}BPM conf {:.2}", grid.bpm, grid.confidence)
        }
        Some(BeatWait::Phrase { grid, stride }) => format!(
            "phrase meter {}/{} downbeat {} conf {:.2} phrase {}bars stride={stride} grid {:.1}BPM",
            grid.beats_per_bar,
            if grid.beats_per_bar == 6 || grid.beats_per_bar == 2 {
                8
            } else {
                4
            },
            grid.downbeat_index,
            grid.downbeat_confidence,
            grid.phrase_bars,
            grid.bpm
        ),
        Some(BeatWait::LongBlend { grid }) => {
            let boundary = if grid.has_reliable_downbeat() {
                "downbeat"
            } else {
                "beat"
            };
            format!(
                "long_blend {boundary} grid {:.1}BPM downbeat {} conf {:.2}",
                grid.bpm, grid.downbeat_index, grid.downbeat_confidence
            )
        }
        Some(BeatWait::CutBeat(grid)) => format!(
            "cut_beat grid {:.1}BPM conf {:.2}",
            grid.bpm, grid.confidence
        ),
        Some(BeatWait::CutSweep(grid)) => format!(
            "cut_sweep grid {:.1}BPM conf {:.2}",
            grid.bpm, grid.confidence
        ),
        None => "tail".to_string(),
    };
    let a_effective_bpm = a_bpm
        .map(|bpm| format!("{:.1}", bpm * current_speed))
        .unwrap_or_else(|| "n/a".to_string());
    let b_bpm = b_bpm
        .map(|bpm| format!("{bpm:.1}"))
        .unwrap_or_else(|| "n/a".to_string());
    let a_bpm = a_bpm
        .map(|bpm| format!("{bpm:.1}"))
        .unwrap_or_else(|| "n/a".to_string());
    let fallback = plan
        .fallback_reason
        .map(|reason| format!(" fallback={reason}"))
        .unwrap_or_default();
    let key_compat = harmonic_compatibility
        .map(|score| format!("{score:.2}"))
        .unwrap_or_else(|| "n/a".to_string());
    let sync_speed = plan
        .next_track_speed
        .map(|speed| format!("{speed:.4}"))
        .unwrap_or_else(|| "1.0000".to_string());
    info!(
        "AutoMix plan{}: requested={} exec={} direction={} shape={} overlap={:.2}s min={:.2}s B entry={:.2}s B_speed={} align=({}) A_speed={:.4} A_bpm={} A_eff_bpm={} B_bpm={} key_compat={}",
        fallback,
        requested_mode.as_str(),
        plan.mode.as_str(),
        direction,
        shape,
        plan.overlap_target,
        plan.min_overlap,
        plan.start_offset_b,
        sync_speed,
        alignment,
        current_speed,
        a_bpm,
        a_effective_bpm,
        b_bpm,
        key_compat
    );
}

/// 控制器后半段：等待过渡起点（柔滑/滤波按剩余时长；节拍类等到拍点；直切等到曲尾附近拍点），
/// 再执行滤波交接或通用交叉淡化。
#[allow(clippy::too_many_arguments)]
async fn finish_controller_wait(
    ctx: AutoMixControllerContext,
    generation: u64,
    mode: AutoMixMode,
    next_track: PreparedNextIdentity,
    plan: TransitionPlan,
    wait_beat: Option<BeatWait>,
    filter_entry_offset: f64,
    filter_tuning: Option<FilterTuning>,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    prepared_stretched: Option<StreamingSoundData<AudioDecoderError>>,
) {
    let source_path = next_track.source_path.clone();
    let mut beat_target: Option<f64> = None;
    loop {
        if ctx.automix.generation() != generation {
            return;
        }
        if ctx.automix.mode() != mode {
            ctx.automix.mark_failed(generation, None).await;
            return;
        }
        if let Err(err) = validate_prepared_identity(&ctx, &next_track).await {
            info!(
                "AutoMix {} release controller while waiting: {err}",
                mode.as_str()
            );
            ctx.automix.mark_failed(generation, None).await;
            return;
        }
        let app_state = ctx.state.read().await.state;
        if app_state == PlaybackState::Stopped {
            ctx.automix.mark_failed(generation, Some(source_path)).await;
            return;
        }
        if app_state == PlaybackState::Paused {
            tokio::time::sleep(TICK).await;
            continue;
        }
        // 兼容当前曲处于锁调倍率的状态：handle 读数在输出=墙钟秒时间轴，
        // 等待/拍点目标与状态统一在 A 原曲时间轴，剩余可听时长换算成真实秒。
        let raw_position = {
            let handle = ctx.handle.lock().await;
            handle.as_ref().map(|h| h.position()).unwrap_or(0.0)
        };
        let speed_a = ctx.gapless.lock().await.playback_speed();
        let position = raw_position * speed_a;
        let duration = ctx.state.read().await.duration;
        let remaining = duration.map(|d| d - position).unwrap_or(0.0);
        let audible_remaining = audible_remaining_secs(remaining, trailing_silence) / speed_a;
        let early_source = BEAT_WAIT_EARLY_SECS * speed_a;

        match wait_beat.as_ref() {
            Some(BeatWait::Beat { grid, min_overlap }) => {
                if beat_target.is_none() && audible_remaining <= plan.overlap_target + 0.01 {
                    let delay = grid.time_to_next_beat(position);
                    let delay_real = delay / speed_a;
                    if delay_real > 0.03 && audible_remaining - delay_real >= *min_overlap {
                        beat_target = Some(position + delay);
                    } else {
                        break;
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - early_source {
                        break;
                    }
                }
            }
            Some(BeatWait::Phrase { grid, stride }) => {
                if beat_target.is_none() {
                    beat_target = phrase_boundary_target(
                        grid,
                        position,
                        audible_remaining * speed_a,
                        *stride,
                        plan.min_overlap * speed_a,
                    );
                    if beat_target.is_none() && audible_remaining <= plan.overlap_target {
                        break;
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - early_source {
                        break;
                    }
                }
            }
            Some(BeatWait::LongBlend { grid }) => {
                if beat_target.is_none() {
                    beat_target = long_blend_start_target(
                        grid,
                        position,
                        audible_remaining * speed_a,
                        plan.overlap_target * speed_a,
                        plan.min_overlap * speed_a,
                    );
                    if beat_target.is_none() && audible_remaining <= plan.overlap_target + 0.01 {
                        break;
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - early_source {
                        break;
                    }
                }
            }
            Some(BeatWait::CutSweep(grid)) => {
                let lead = filter_tuning
                    .map(|tuning| tuning.total_secs)
                    .unwrap_or(CUT_SWEEP_TOTAL_SECS);
                if beat_target.is_none() {
                    beat_target = cut_sweep_start_target(
                        grid,
                        position,
                        audible_remaining * speed_a,
                        lead * speed_a,
                    );
                    if beat_target.is_none() && audible_remaining <= lead {
                        break;
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - early_source {
                        break;
                    }
                }
            }
            Some(BeatWait::CutBeat(a)) => {
                if beat_target.is_none() {
                    if let Some(target) = cut_beat_target(a, position, audible_remaining * speed_a)
                    {
                        beat_target = Some(target);
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - early_source {
                        break;
                    }
                }
            }
            None => {
                let wait_target = if plan.shape == TransitionShape::SequentialHandoff {
                    plan.mode
                        .smooth_handoff_fade_secs()
                        .unwrap_or(plan.overlap_target)
                } else {
                    plan.overlap_target
                };
                if audible_remaining <= wait_target {
                    break;
                }
            }
        }
        let sleep_for = match beat_target {
            Some(target) => beat_wait_sleep_scaled(target, position, speed_a, TICK),
            None => TICK,
        };
        tokio::time::sleep(sleep_for).await;
    }

    // 只在本次确实等待某个拍点目标时采样，供 P0-3 调度精度日志量化拍点偏差。
    let schedule_probe = if let Some(target) = beat_target {
        let speed_a = ctx.gapless.lock().await.playback_speed();
        let exit_position = {
            let handle = ctx.handle.lock().await;
            handle.as_ref().map(|h| h.position()).unwrap_or(0.0)
        };
        // probe 统一使用真实/输出秒：目标在 A 原曲时间轴，需除以当前倍率。
        let probe = transition_schedule_probe(target / speed_a, exit_position, Instant::now());
        if let Some(probe) = probe {
            info!(
                "AutoMix {} beat wait exit timing: target {:.3}s, exit {:.3}s, exit_late {:+.1}ms",
                plan.mode.as_str(),
                probe.target_position,
                probe.exit_position,
                (probe.exit_position - probe.target_position) * 1000.0
            );
        }
        probe
    } else {
        None
    };

    if plan.shape == TransitionShape::FilterHandoff {
        let Some(tuning) = filter_tuning else {
            warn!("AutoMix filter plan missing tuning; skip transition");
            ctx.automix
                .mark_failed(generation, Some(next_track.source_path))
                .await;
            return;
        };
        match run_filter_transition(
            &ctx,
            generation,
            &next_track,
            filter_entry_offset,
            loudness,
            trailing_silence,
            tuning,
        )
        .await
        {
            Ok(()) => {}
            Err(err @ TransitionAbort::StalePrepared { .. }) => {
                info!("AutoMix {} filter handoff released: {err}", mode.as_str());
                ctx.automix.mark_failed(generation, None).await;
            }
            Err(TransitionAbort::Failed(err)) => {
                warn!("AutoMix 滤波冲切启动失败（{err}）；交回普通播放兜底");
                if ctx.automix.generation() == generation {
                    ctx.automix.reset_filter();
                }
                ctx.automix
                    .mark_failed(generation, Some(next_track.source_path))
                    .await;
            }
        }
        return;
    }

    if plan.shape == TransitionShape::SequentialHandoff {
        match run_smooth_handoff_transition(&ctx, generation, &next_track, plan).await {
            Ok(()) => {}
            Err(err @ TransitionAbort::StalePrepared { .. }) => {
                info!("AutoMix {} smooth handoff released: {err}", mode.as_str());
                ctx.automix.mark_failed(generation, None).await;
            }
            Err(TransitionAbort::Failed(err)) => {
                warn!("AutoMix 顺序交接启动失败（{err}）；交回普通播放兜底");
                ctx.automix
                    .mark_failed(generation, Some(next_track.source_path))
                    .await;
            }
        }
        return;
    }

    match start_transition(
        &ctx,
        generation,
        &next_track,
        plan,
        false,
        schedule_probe,
        prepared_stretched,
    )
    .await
    {
        Ok(()) => {}
        Err(err @ TransitionAbort::StalePrepared { .. }) => {
            info!("AutoMix {} transition released: {err}", mode.as_str());
            ctx.automix.mark_failed(generation, None).await;
        }
        Err(TransitionAbort::Failed(err)) => {
            warn!("AutoMix 启动失败（{err}）；交回普通播放兜底");
            if ctx.automix.generation() == generation {
                ctx.automix.reset_filter();
            }
            ctx.automix
                .mark_failed(generation, Some(next_track.source_path))
                .await;
        }
    }
}

/// 短重叠入场成功后返回给 `run_filter_transition` 的运行时信息。
struct FilterOverlapEntry {
    gain_b: f64,
    trim_db: f64,
    start_offset: f64,
    old_deck: u8,
}

/// 在滤波交接尾段提前把下一首放到另一条 Deck 上静音起播并提升为当前句柄：
/// 旧曲移入 `runtime.outgoing` 继续在旧 Deck 低通淡出，新曲在自身 Deck 保持干声并按
/// 重叠期 raised-cosine 淡入。这里只负责起播与状态提升，逐帧音量由外层交接循环驱动。
#[allow(clippy::too_many_arguments)]
async fn start_filter_overlap_entry(
    ctx: &AutoMixControllerContext,
    generation: u64,
    source_path: &str,
    next_track: &PreparedNextIdentity,
    mode: AutoMixMode,
    entry_offset: f64,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
) -> Result<FilterOverlapEntry, TransitionAbort> {
    let _play_guard = ctx.play_lock.lock().await;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".into());
    }
    let plan =
        TransitionPlan::from_spec(mode, mode.spec(), entry_offset, loudness, trailing_silence)
            .with_overlap(
                MIN_FILTER_HANDOFF_SECS,
                MIN_FILTER_HANDOFF_SECS,
                entry_offset,
            );
    let mut handle_guard = ctx.handle.lock().await;
    let mut g = ctx.gapless.lock().await;
    let (app_state, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.duration)
    };
    if app_state != PlaybackState::Playing {
        return Err("player not playing".into());
    }
    let prepared = g
        .take_prepared_matching(next_track)
        .map_err(|err| TransitionAbort::from_take_error(next_track, err))?;
    let speed_a = g.playback_speed();
    let raw_position = handle_guard.as_ref().map(|h| h.position()).unwrap_or(0.0);
    let position = raw_position * speed_a;
    let gain_a = g.current_gain_db;
    let PreparedNext {
        source_path: next_source_path,
        playback_path: next_playback_path,
        sound: next_sound,
        duration: next_duration,
        gain_db: gain_b,
    } = prepared;
    let start_offset = if plan.start_offset_b < 0.02
        || next_duration
            .map(|d| plan.start_offset_b >= (d - 2.0).max(0.0))
            .unwrap_or(false)
    {
        0.0
    } else {
        plan.start_offset_b
    };
    let mix = plan
        .loudness
        .map(|loudness| TransitionMix::from_profiles(loudness, gain_a, gain_b));
    let trim_db = mix
        .map(|mix| dry_entry_match_db(mix.match_db))
        .unwrap_or(0.0);
    let mut manager_guard = ctx.manager.lock().await;
    let Some(manager) = manager_guard.as_mut() else {
        g.prepared = Some(PreparedNext {
            source_path: next_source_path,
            playback_path: next_playback_path,
            sound: next_sound,
            duration: next_duration,
            gain_db: gain_b,
        });
        return Err("no audio output manager".into());
    };
    let play_result = manager.play_on_other_deck(
        next_sound
            .volume(Decibels::SILENCE)
            .start_position(PlaybackPosition::Seconds(start_offset)),
    );
    let (mut next_handle, new_deck, old_deck) = match play_result {
        Ok((handle, new_deck, old_deck)) => (handle, new_deck, old_deck),
        Err(e) => {
            drop(manager_guard);
            notify_prepare_failed(ctx, &next_source_path);
            return Err(format!("play next failed: {e}").into());
        }
    };
    drop(manager_guard);
    let Some(outgoing_handle) = handle_guard.take() else {
        next_handle.stop(Tween::default());
        notify_prepare_failed(ctx, &next_source_path);
        return Err("no current sound handle".into());
    };
    *handle_guard = Some(next_handle);
    g.apply_promoted_track(next_playback_path, gain_b, 1.0);
    g.stop_scheduled();
    ctx.settlement
        .advance_session(duration.unwrap_or(position), &next_source_path);
    ctx.gapless_epoch.fetch_add(1, Ordering::AcqRel);
    {
        let mut st = ctx.state.write().await;
        st.state = PlaybackState::Playing;
        st.position = start_offset;
        st.duration = next_duration;
    }
    drop(handle_guard);
    drop(g);
    let _ = ctx.app_handle.emit(
        "automix_advanced",
        serde_json::json!({
            "path": next_source_path,
            "duration": next_duration.unwrap_or(0.0),
            "position": start_offset,
            "mode": plan.mode.as_str(),
            "direction": plan.direction.as_str(),
            "shape": plan.shape.as_str(),
            "fallback": plan.fallback_reason
        }),
    );
    let _ = ctx.app_handle.emit(
        "playback_progress",
        serde_json::json!({
            "position": start_offset,
            "duration": next_duration.unwrap_or(0.0)
        }),
    );
    {
        let mut rt = ctx.automix.runtime.lock().await;
        rt.outgoing = Some(OutgoingTrack {
            handle: outgoing_handle,
            gain_db: gain_a,
            fade: 1.0,
            extra_db: 0.0,
            generation,
        });
        rt.outgoing_deck = Some(old_deck);
    }
    ctx.automix.reset_deck_eq();
    ctx.automix.set_current_fade(0.0);
    ctx.automix.set_current_extra_db(trim_db);
    ctx.automix.set_active();
    info!(
        "AutoMix {} filter overlap entry started (new deck {}, old deck {}, offset {:.2}s, loudness trim {:.2}dB, src {})",
        mode.as_str(),
        new_deck,
        old_deck,
        start_offset,
        trim_db,
        source_path
    );
    Ok(FilterOverlapEntry {
        gain_b,
        trim_db,
        start_offset,
        old_deck,
    })
}

/// 3-1/3-2/3-3/4-2 滤波交接：先自动收紧当前曲的低通截止频率，在低通中把旧曲淡出到静音，
/// 再恢复干声起播下一首（4-2 会在拍点前倒推短扫，并把下一首对齐到拍点）。
async fn run_filter_transition(
    ctx: &AutoMixControllerContext,
    generation: u64,
    next_track: &PreparedNextIdentity,
    entry_offset: f64,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    tuning: FilterTuning,
) -> Result<(), TransitionAbort> {
    let source_path = next_track.source_path.as_str();
    let mode = tuning.mode;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".into());
    }
    validate_prepared_identity(ctx, next_track).await?;
    let (app_state, position, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.position, st.duration)
    };
    if app_state != PlaybackState::Playing {
        return Err("player not playing".into());
    }
    let raw_position = {
        let handle = ctx.handle.lock().await;
        handle.as_ref().map(|h| h.position())
    };
    let speed_a = ctx.gapless.lock().await.playback_speed();
    let actual_position = raw_position.map(|raw| raw * speed_a).unwrap_or(position);
    let remaining = duration
        .map(|d| d - actual_position)
        .unwrap_or(tuning.total_secs * speed_a);
    let audible_remaining = audible_remaining_secs(remaining, trailing_silence) / speed_a;
    let total_overlap = effective_overlap_secs_min(
        audible_remaining,
        tuning.total_secs,
        tuning.min_overlap_secs,
    );
    let (sweep_secs, handoff_secs) = tuning.phases(total_overlap);
    let overlap_secs = filter_handoff_overlap_secs(mode, handoff_secs);
    let overlap_start_progress =
        if overlap_secs >= FILTER_HANDOFF_OVERLAP_MIN_SECS && handoff_secs > 0.001 {
            (1.0 - overlap_secs / handoff_secs).clamp(0.0, 1.0)
        } else {
            2.0
        };
    let old_deck = {
        let manager_guard = ctx.manager.lock().await;
        manager_guard
            .as_ref()
            .map(|manager| manager.active_deck())
            .unwrap_or(0)
    };

    ctx.automix.begin_filter_sweep(old_deck, tuning);
    let gain_a = ctx.gapless.lock().await.current_gain_db;
    info!(
        "AutoMix {} filter sweep started (sweep {:.2}s, filtered fade-out {:.2}s, floor {:.0}Hz, short overlap {:.2}s, old deck {}, B entry {:.2}s)",
        mode.as_str(),
        sweep_secs,
        handoff_secs,
        tuning.cutoff_floor_hz,
        overlap_secs,
        old_deck,
        entry_offset
    );

    // 扫频阶段：不持有 play_lock，保证用户暂停/seek/切歌时可立即响应。
    let mut elapsed = 0.0f64;
    let mut last = Instant::now();
    loop {
        if ctx.automix.generation() != generation {
            return Err("transition superseded".into());
        }
        if ctx.automix.mode() != mode {
            return Err("mode changed".into());
        }
        validate_prepared_identity(ctx, next_track).await?;
        let state = ctx.state.read().await.state;
        if state == PlaybackState::Stopped {
            return Err("player stopped".into());
        }
        if state == PlaybackState::Paused {
            last = Instant::now();
            tokio::time::sleep(TICK).await;
            continue;
        }
        let now = Instant::now();
        elapsed += now.duration_since(last).as_secs_f64();
        last = now;
        let progress = (elapsed / sweep_secs.max(0.001)).clamp(0.0, 1.0);
        ctx.automix.update_filter_sweep(old_deck, progress, tuning);
        if progress >= 1.0 {
            break;
        }
        tokio::time::sleep(TICK).await;
    }

    if ctx.automix.generation() != generation {
        return Err("transition superseded".into());
    }
    if ctx.automix.mode() != mode {
        return Err("mode changed".into());
    }
    if ctx.state.read().await.state != PlaybackState::Playing {
        return Err("player not playing".into());
    }
    validate_prepared_identity(ctx, next_track).await?;

    // 滤波交接：旧曲在低通湿声中淡出；短重叠可用时，新曲在淡出结束前 overlap 秒
    // 保持原入场偏移不变提前进入，自身 Deck 干声 raised-cosine 淡入，旧曲 Deck 继续
    // 低通淡出，从而填平“旧曲淡完 → 新曲起播”之间的能量谷。4-2 或极短交接无重叠时
    //（或短重叠入场失败时）仍回退为旧曲完全淡出后新曲干声进入。
    info!(
        "AutoMix {} filtered fade-out: closing old deck in low-pass (handoff {:.2}s, overlap {:.2}s, offset {:.2}s, old deck {})",
        mode.as_str(),
        handoff_secs,
        overlap_secs,
        entry_offset,
        old_deck
    );
    let mut elapsed = 0.0f64;
    let mut last = Instant::now();
    let mut overlap_entry: Option<FilterOverlapEntry> = None;
    let mut overlap_attempted = false;
    let mut overlap_error: Option<String> = None;
    loop {
        if ctx.automix.generation() != generation {
            return Err("transition superseded".into());
        }
        if ctx.automix.mode() != mode {
            return Err("mode changed".into());
        }
        if overlap_entry.is_none() && !overlap_attempted {
            if let Err(err) = validate_prepared_identity(ctx, next_track).await {
                restore_current_track_volume(ctx, gain_a, TICK).await;
                return Err(err);
            }
        }
        let state = ctx.state.read().await.state;
        if state == PlaybackState::Stopped {
            return Err("player stopped".into());
        }
        if state == PlaybackState::Paused {
            last = Instant::now();
            tokio::time::sleep(TICK).await;
            continue;
        }
        let now = Instant::now();
        elapsed += now.duration_since(last).as_secs_f64();
        last = now;
        let progress = (elapsed / handoff_secs.max(0.001)).clamp(0.0, 1.0);
        let gain = filter_handoff_gain(progress);
        let volume = ctx.state.read().await.volume;
        if overlap_entry.is_none() && !overlap_attempted && progress >= overlap_start_progress {
            overlap_attempted = true;
            match start_filter_overlap_entry(
                ctx,
                generation,
                source_path,
                next_track,
                mode,
                entry_offset,
                loudness,
                trailing_silence,
            )
            .await
            {
                Ok(entry) => overlap_entry = Some(entry),
                Err(err @ TransitionAbort::StalePrepared { .. }) => {
                    restore_current_track_volume(ctx, gain_a, TICK).await;
                    return Err(err);
                }
                Err(TransitionAbort::Failed(err)) => {
                    warn!(
                        "AutoMix {} filter short overlap entry failed ({err}); keep filtered fade-out and fall back to dry entry",
                        mode.as_str()
                    );
                    overlap_error = Some(err);
                }
            }
            // 起播准备耗时不计入交接时间轴：旧曲在起播调用期间保持上一拍音量，新曲从 0 开始淡入。
            last = Instant::now();
        }
        let fade_tween = Tween {
            duration: TICK,
            ..Default::default()
        };
        if let Some(entry) = overlap_entry.as_ref() {
            let entry_elapsed = (elapsed - (handoff_secs - overlap_secs).max(0.0)).max(0.0);
            let b_progress = (entry_elapsed / overlap_secs.max(0.001)).clamp(0.0, 1.0);
            let b_gain = filter_overlap_entry_gain(b_progress);
            ctx.automix.set_current_fade(b_gain as f32);
            {
                let mut handle = ctx.handle.lock().await;
                if let Some(h) = handle.as_mut() {
                    h.set_volume(
                        effective_decibels(volume * b_gain as f32, entry.gain_b + entry.trim_db),
                        fade_tween,
                    );
                }
            }
            {
                let mut rt = ctx.automix.runtime.lock().await;
                if let Some(outgoing) = rt.outgoing.as_mut() {
                    if outgoing.generation == generation {
                        outgoing.fade = gain as f32;
                        outgoing.extra_db = 0.0;
                        outgoing.handle.set_volume(
                            effective_decibels(volume * gain as f32, outgoing.gain_db),
                            fade_tween,
                        );
                    }
                }
            }
        } else {
            ctx.automix.set_current_fade(gain as f32);
            {
                let mut handle = ctx.handle.lock().await;
                if let Some(h) = handle.as_mut() {
                    h.set_volume(effective_decibels(volume * gain as f32, gain_a), fade_tween);
                }
            }
        }
        if progress >= 1.0 {
            break;
        }
        tokio::time::sleep(TICK).await;
    }

    if ctx.automix.generation() != generation {
        return Err("transition superseded".into());
    }
    if ctx.automix.mode() != mode {
        return Err("mode changed".into());
    }
    if ctx.state.read().await.state != PlaybackState::Playing {
        return Err("player not playing".into());
    }

    if let Some(entry) = overlap_entry {
        let volume = ctx.state.read().await.volume;
        {
            let mut handle = ctx.handle.lock().await;
            if let Some(h) = handle.as_mut() {
                h.set_volume(
                    effective_decibels(volume, entry.gain_b + entry.trim_db),
                    Tween::default(),
                );
            }
        }
        {
            let mut rt = ctx.automix.runtime.lock().await;
            if let Some(mut outgoing) = rt.outgoing.take() {
                if outgoing.generation == generation {
                    outgoing.handle.stop(Tween::default());
                } else {
                    rt.outgoing = Some(outgoing);
                }
            }
            rt.outgoing_deck = None;
        }
        // 旧曲 Deck 的低通复位为干声（新曲 Deck 自起播前已由 play_on_other_deck 复位）。
        ctx.automix.reset_filter();
        ctx.automix.reset_deck_eq();
        ctx.automix.set_current_fade(1.0);
        ctx.automix.set_current_extra_db(0.0);
        ctx.automix.set_idle();
        ctx.automix.set_limiter_enabled(false);
        if entry.trim_db <= -0.05 {
            spawn_dry_entry_match_release(ctx, generation, entry.gain_b, entry.trim_db);
        }
        info!(
            "AutoMix {} filter short overlap finished (overlap {:.2}s, offset {:.2}s, old deck {}, loudness trim {:.2}dB, src {})",
            mode.as_str(),
            overlap_secs,
            entry.start_offset,
            entry.old_deck,
            entry.trim_db,
            source_path
        );
        return Ok(());
    }

    // 无短重叠（4-2 拍点对齐 / 交接过短 / 短重叠入场失败）：旧曲已在低通中淡出到静音，
    // 恢复两条 Deck 干声后再启动下一首（约 20ms 微淡入防止爆音）。
    info!(
        "AutoMix {} filter dry entry fallback (overlap {:.2}s, reason {}, offset {:.2}s)",
        mode.as_str(),
        overlap_secs,
        overlap_error.as_deref().unwrap_or("overlap_disabled"),
        entry_offset
    );
    ctx.automix.reset_filter();
    let plan =
        TransitionPlan::from_spec(mode, mode.spec(), entry_offset, loudness, trailing_silence)
            .with_overlap(
                MIN_FILTER_HANDOFF_SECS,
                MIN_FILTER_HANDOFF_SECS,
                entry_offset,
            );
    match start_transition(ctx, generation, next_track, plan, true, None, None).await {
        Err(err @ TransitionAbort::StalePrepared { .. }) => {
            restore_current_track_volume(ctx, gain_a, TICK).await;
            Err(err)
        }
        other => other,
    }
}

/// 1-1/1-2/1-3 平滑顺序交接：先让当前曲在全频下平滑收束到静音，再让下一首
/// 从首个可听点以约 20ms 微淡入干声起播；两轨不重叠，保留原曲尾音与结束感，
/// 也避免两首歌的人声/前奏长时间互叠。
async fn run_smooth_handoff_transition(
    ctx: &AutoMixControllerContext,
    generation: u64,
    next_track: &PreparedNextIdentity,
    plan: TransitionPlan,
) -> Result<(), TransitionAbort> {
    let source_path = next_track.source_path.as_str();
    let mode = plan.mode;
    let target_fade = mode
        .smooth_handoff_fade_secs()
        .ok_or("not a sequential smooth mode")?;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".into());
    }
    validate_prepared_identity(ctx, next_track).await?;
    let (app_state, position, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.position, st.duration)
    };
    if app_state != PlaybackState::Playing {
        return Err("player not playing".into());
    }
    let raw_position = {
        let handle = ctx.handle.lock().await;
        handle.as_ref().map(|h| h.position())
    };
    let speed_a = ctx.gapless.lock().await.playback_speed();
    let actual_position = raw_position.map(|raw| raw * speed_a).unwrap_or(position);
    let remaining = duration
        .map(|d| d - actual_position)
        .unwrap_or(target_fade * speed_a);
    let audible_remaining = audible_remaining_secs(remaining, plan.trailing_silence) / speed_a;
    let fade_secs =
        effective_overlap_secs_min(audible_remaining, target_fade, MIN_SMOOTH_HANDOFF_SECS);
    let gain_a = ctx.gapless.lock().await.current_gain_db;
    info!(
        "AutoMix {} smooth handoff started (old track fade-out {:.2}s, no overlap, B entry {:.2}s)",
        mode.as_str(),
        fade_secs,
        plan.start_offset_b
    );

    let mut elapsed = 0.0f64;
    let mut last = Instant::now();
    loop {
        if ctx.automix.generation() != generation {
            return Err("transition superseded".into());
        }
        if ctx.automix.mode() != mode {
            return Err("mode changed".into());
        }
        if let Err(err) = validate_prepared_identity(ctx, next_track).await {
            restore_current_track_volume(ctx, gain_a, TICK).await;
            return Err(err);
        }
        let state = ctx.state.read().await.state;
        if state == PlaybackState::Stopped {
            return Err("player stopped".into());
        }
        if state == PlaybackState::Paused {
            last = Instant::now();
            tokio::time::sleep(TICK).await;
            continue;
        }
        let now = Instant::now();
        elapsed += now.duration_since(last).as_secs_f64();
        last = now;
        let progress = (elapsed / fade_secs.max(0.001)).clamp(0.0, 1.0);
        let gain = filter_handoff_gain(progress);
        let volume = ctx.state.read().await.volume;
        ctx.automix.set_current_fade(gain as f32);
        let fade_tween = Tween {
            duration: TICK,
            ..Default::default()
        };
        {
            let mut handle = ctx.handle.lock().await;
            if let Some(h) = handle.as_mut() {
                h.set_volume(effective_decibels(volume * gain as f32, gain_a), fade_tween);
            }
        }
        if progress >= 1.0 {
            break;
        }
        tokio::time::sleep(TICK).await;
    }

    if ctx.automix.generation() != generation {
        return Err("transition superseded".into());
    }
    if ctx.automix.mode() != mode {
        return Err("mode changed".into());
    }
    if ctx.state.read().await.state != PlaybackState::Playing {
        return Err("player not playing".into());
    }

    let entry_plan = TransitionPlan::from_spec(
        mode,
        mode.spec(),
        plan.start_offset_b,
        plan.loudness,
        plan.trailing_silence,
    )
    .with_overlap(
        MIN_SMOOTH_HANDOFF_SECS,
        MIN_SMOOTH_HANDOFF_SECS,
        plan.start_offset_b,
    );
    info!(
        "AutoMix {} smooth entry: next track starts dry after old track faded (offset {:.2}s, src {})",
        mode.as_str(),
        plan.start_offset_b,
        source_path
    );
    match start_transition(ctx, generation, next_track, entry_plan, true, None, None).await {
        Err(err @ TransitionAbort::StalePrepared { .. }) => {
            restore_current_track_volume(ctx, gain_a, TICK).await;
            Err(err)
        }
        other => other,
    }
}

/// 下一首预解码已被 AutoMix 消费但无法起播时，通知前端重置 gapless 准备 key，
/// 与 Gapless 调度失败路径（C-18）保持一致，便于重新预解码下一首。
fn notify_prepare_failed(ctx: &AutoMixControllerContext, source_path: &str) {
    let _ = ctx.app_handle.emit(
        "gapless_schedule_failed",
        serde_json::json!({ "path": source_path }),
    );
}

/// 交接完成后从锁调拉伸流换回原速流的短暂交叉淡入时长（毫秒）。
/// 两条流是同一首歌、位置对齐，只需极短淡入淡出避免硬切爆音。
const ORIGINAL_SPEED_RESTORE_FADE_MS: u64 = 80;
const LOCKED_SPEED_EPSILON: f64 = 1e-6;

/// 过渡期拉伸流对应的原速音源与身份信息；过渡结束后据此把当前曲目换回 1.0× 原速。
struct OriginalSpeedRestore {
    sound: StreamingSoundData<AudioDecoderError>,
    stretched_speed: f64,
    playback_path: String,
    track_seq: u64,
}

/// 计算本次过渡实际采用的下一首播放倍率：
/// 干声入场没有双轨叠合，不需要变速；未构建拉伸流或规划为原速时保持 1.0×。
pub(super) fn transition_effective_speed(
    has_stretched_sound: bool,
    planned_speed: Option<f64>,
    old_already_silent: bool,
) -> f64 {
    if old_already_silent || !has_stretched_sound {
        return 1.0;
    }
    match planned_speed {
        Some(speed) if speed.is_finite() && (speed - 1.0).abs() > LOCKED_SPEED_EPSILON => speed,
        _ => 1.0,
    }
}

/// 仅当当前句柄仍是本次过渡提升的拉伸曲目、且曲目身份/倍率都未变化时才允许换回原速。
/// 这里使用曲目身份序号而不是 gapless_epoch：过渡中暂停会清下一首计划并推进 epoch，
/// 但当前曲目和拉伸流并未换掉，过渡收尾时仍必须恢复原速。
pub(super) fn should_restore_original_speed(
    expected_track_seq: u64,
    current_track_seq: u64,
    expected_path: &str,
    current_path: Option<&str>,
    expected_speed: f64,
    current_speed: f64,
) -> bool {
    (expected_speed - 1.0).abs() > LOCKED_SPEED_EPSILON
        && expected_track_seq == current_track_seq
        && current_path == Some(expected_path)
        && (current_speed - expected_speed).abs() <= LOCKED_SPEED_EPSILON
}

/// 在当前曲目仍为过渡期拉伸流时，把它换回保留的原速音源（1.0×）并在另一条空闲 Deck 上短淡入。
/// 需要调用方已持有 play_lock；内部持有 handle/gapless 锁完成切换，避免 pause/seek 穿插到半交换状态。
async fn restore_original_speed(
    ctx: &AutoMixControllerContext,
    restore: OriginalSpeedRestore,
) -> bool {
    let OriginalSpeedRestore {
        sound,
        stretched_speed,
        playback_path,
        track_seq,
    } = restore;
    if (stretched_speed - 1.0).abs() <= LOCKED_SPEED_EPSILON {
        return false;
    }
    let mut handle_guard = ctx.handle.lock().await;
    let mut g = ctx.gapless.lock().await;
    if !should_restore_original_speed(
        track_seq,
        g.current_track_seq,
        &playback_path,
        g.current_playback_path.as_deref(),
        stretched_speed,
        g.playback_speed(),
    ) {
        return false;
    }
    let Some(mut stretched_handle) = handle_guard.take() else {
        return false;
    };
    let raw_position = stretched_handle.position() * stretched_speed;
    let (app_state, volume, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.volume, st.duration)
    };
    let position = raw_position
        .max(0.0)
        .min(duration.unwrap_or(raw_position.max(0.0)));
    if app_state == PlaybackState::Stopped {
        *handle_guard = Some(stretched_handle);
        return false;
    }
    // 先释放旧 Deck 上可能残留的 outgoing，给原速流让出另一条 Deck。
    {
        let mut rt = ctx.automix.runtime.lock().await;
        if let Some(mut outgoing) = rt.outgoing.take() {
            outgoing.handle.stop(Tween::default());
        }
        rt.outgoing_deck = None;
    }
    let gain_db = g.current_gain_db;
    let target_volume = effective_decibels(volume, gain_db);
    let mut manager_guard = ctx.manager.lock().await;
    let Some(manager) = manager_guard.as_mut() else {
        drop(manager_guard);
        *handle_guard = Some(stretched_handle);
        return false;
    };
    let play_result = manager.play_on_other_deck(
        sound
            .volume(Decibels::SILENCE)
            .start_position(PlaybackPosition::Seconds(position.max(0.0))),
    );
    let mut original_handle = match play_result {
        Ok((handle, _, _)) => handle,
        Err(error) => {
            warn!("AutoMix 原速恢复失败：无法起播原速流（{error}）");
            drop(manager_guard);
            *handle_guard = Some(stretched_handle);
            return false;
        }
    };
    let playing = app_state == PlaybackState::Playing;
    if playing {
        let fade_tween = Tween {
            duration: Duration::from_millis(ORIGINAL_SPEED_RESTORE_FADE_MS),
            ..Default::default()
        };
        original_handle.set_volume(target_volume, fade_tween);
        stretched_handle.set_volume(Decibels::SILENCE, fade_tween);
    } else {
        original_handle.pause(Tween::default());
        original_handle.set_volume(target_volume, Tween::default());
    }
    drop(manager_guard);
    if playing {
        tokio::time::sleep(Duration::from_millis(ORIGINAL_SPEED_RESTORE_FADE_MS)).await;
    }
    stretched_handle.stop(Tween::default());
    *handle_guard = Some(original_handle);
    g.set_current_playback_speed(1.0);
    let restored_position = if playing {
        handle_guard
            .as_ref()
            .map(|handle| handle.position())
            .unwrap_or(position)
    } else {
        position
    };
    {
        let mut st = ctx.state.write().await;
        st.position = restored_position;
    }
    let _ = ctx.app_handle.emit(
        "playback_progress",
        serde_json::json!({
            "position": restored_position,
            "duration": duration.unwrap_or(0.0)
        }),
    );
    info!(
        "AutoMix restored original speed at {:.2}s ({:.4}x -> 1.0000x, src {})",
        restored_position, stretched_speed, playback_path
    );
    true
}

/// 启动一次双 deck 过渡：把下一首以静音起播并提升为当前句柄，旧曲移入 outgoing 后按等功率曲线淡化。
async fn start_transition(
    ctx: &AutoMixControllerContext,
    generation: u64,
    next_track: &PreparedNextIdentity,
    plan: TransitionPlan,
    old_already_silent: bool,
    schedule_probe: Option<TransitionScheduleProbe>,
    stretched_sound: Option<StreamingSoundData<AudioDecoderError>>,
) -> Result<(), TransitionAbort> {
    let source_path = next_track.source_path.as_str();
    let effective_speed = transition_effective_speed(
        stretched_sound.is_some(),
        plan.next_track_speed,
        old_already_silent,
    );
    let _play_guard = ctx.play_lock.lock().await;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".into());
    }
    let mut handle_guard = ctx.handle.lock().await;
    let mut g = ctx.gapless.lock().await;
    let (app_state, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.duration)
    };
    if app_state != PlaybackState::Playing {
        return Err("player not playing".into());
    }
    let prepared = g
        .take_prepared_matching(next_track)
        .map_err(|err| TransitionAbort::from_take_error(next_track, err))?;
    let speed_a = g.playback_speed();
    let raw_position = handle_guard.as_ref().map(|h| h.position()).unwrap_or(0.0);
    let position = raw_position * speed_a;
    let remaining = duration
        .map(|d| d - position)
        .unwrap_or(plan.overlap_target * speed_a);
    let audible_remaining = audible_remaining_secs(remaining, plan.trailing_silence) / speed_a;
    let gain_a = g.current_gain_db;
    let PreparedNext {
        source_path: next_source_path,
        playback_path: next_playback_path,
        sound: next_sound,
        duration: next_duration,
        gain_db: gain_b,
    } = prepared;
    let mut original_next_sound = Some(next_sound);

    // 下一首入场位置不合法（接近结尾）时回到曲首，避免一入场就结束。
    let start_offset = if plan.start_offset_b < 0.02
        || next_duration
            .map(|d| plan.start_offset_b >= (d - 2.0).max(0.0))
            .unwrap_or(false)
    {
        0.0
    } else {
        plan.start_offset_b
    };
    let overlap = effective_overlap_with_next_min(
        audible_remaining,
        plan.overlap_target,
        next_duration.map(|duration| (duration - start_offset) / effective_speed),
        plan.min_overlap,
    );
    let mix = plan
        .loudness
        .map(|loudness| TransitionMix::from_profiles(loudness, gain_a, gain_b));
    let dry_entry_trim_db = if old_already_silent {
        mix.map(|mix| dry_entry_match_db(mix.match_db))
            .unwrap_or(0.0)
    } else {
        0.0
    };
    let dry_entry_volume = if old_already_silent {
        Some(ctx.state.read().await.volume)
    } else {
        None
    };

    let previous_deck: u8;
    let mut manager_guard = ctx.manager.lock().await;
    let Some(manager) = manager_guard.as_mut() else {
        g.prepared = Some(PreparedNext {
            source_path: next_source_path,
            playback_path: next_playback_path,
            sound: original_next_sound
                .take()
                .expect("original next sound must be preserved before playback starts"),
            duration: next_duration,
            gain_db: gain_b,
        });
        return Err("no audio output manager".into());
    };
    // 起播参数随 StreamingSoundData 一次性下发：从静音与目标位置/倍率开始，
    // 避免先以默认音量起播再补 set_volume/seek 造成的首帧漏音或时序抖动。
    // 下一首放到另一条空闲 Deck，旧曲留在原 Deck，便于独立处理旧曲人声频段。
    let schedule_capture = schedule_probe.map(|probe| {
        let start_at = Instant::now();
        let start_position = handle_guard
            .as_ref()
            .map(|h| h.position())
            .unwrap_or(raw_position);
        (probe, start_position, start_at)
    });
    let use_stretched = !old_already_silent && (effective_speed - 1.0).abs() > LOCKED_SPEED_EPSILON;
    let (play_sound, original_restore_sound) = if use_stretched {
        (
            stretched_sound.expect("effective stretched speed implies stretched sound"),
            Some(
                original_next_sound
                    .take()
                    .expect("original next sound must be preserved for speed restore"),
            ),
        )
    } else {
        (
            original_next_sound
                .take()
                .expect("original next sound must be available when not stretched"),
            None,
        )
    };
    let play_result = manager.play_on_other_deck(
        play_sound
            .volume(Decibels::SILENCE)
            .start_position(PlaybackPosition::Seconds(start_offset / effective_speed)),
    );
    if let Some((probe, start_position, start_at)) = schedule_capture {
        let play_call_ms = start_at.elapsed().as_secs_f64() * 1000.0;
        if let Some(report) = transition_schedule_report(&probe, start_position, start_at) {
            info!(
                "AutoMix {} schedule timing: target {:.3}s, exit_late {:+.1}ms, start_late {:+.1}ms, handoff {:.1}ms, play_call {:.2}ms",
                plan.mode.as_str(),
                probe.target_position,
                report.exit_late_ms,
                report.start_late_ms,
                report.handoff_latency_ms,
                play_call_ms
            );
            ctx.automix.record_schedule_timing(report);
        }
    }
    let mut next_handle = match play_result {
        Ok((handle, _new_deck, old_deck)) => {
            previous_deck = old_deck;
            handle
        }
        Err(e) => {
            drop(manager_guard);
            notify_prepare_failed(ctx, &next_source_path);
            return Err(format!("play next failed: {e}").into());
        }
    };
    drop(manager_guard);
    if let Some(volume) = dry_entry_volume {
        next_handle.set_volume(
            effective_decibels(volume, gain_b + dry_entry_trim_db),
            Tween {
                duration: Duration::from_millis(20),
                ..Default::default()
            },
        );
    }

    let Some(mut outgoing_handle) = handle_guard.take() else {
        next_handle.stop(Tween::default());
        notify_prepare_failed(ctx, &next_source_path);
        return Err("no current sound handle".into());
    };

    // 提升下一首为当前曲目
    let restore_playback_path = next_playback_path.clone();
    *handle_guard = Some(next_handle);
    g.apply_promoted_track(next_playback_path, gain_b, effective_speed);
    g.stop_scheduled();
    let transition_track_seq = g.current_track_seq;
    ctx.settlement
        .advance_session(duration.unwrap_or(position), &next_source_path);
    ctx.gapless_epoch.fetch_add(1, Ordering::AcqRel);
    let original_restore = original_restore_sound.map(|sound| OriginalSpeedRestore {
        sound,
        stretched_speed: effective_speed,
        playback_path: restore_playback_path,
        track_seq: transition_track_seq,
    });
    {
        let mut st = ctx.state.write().await;
        st.state = PlaybackState::Playing;
        st.position = start_offset;
        st.duration = next_duration;
    }
    drop(handle_guard);
    drop(g);

    let _ = ctx.app_handle.emit(
        "automix_advanced",
        serde_json::json!({
            "path": next_source_path,
            "duration": next_duration.unwrap_or(0.0),
            "position": start_offset,
            "mode": plan.mode.as_str(),
            "direction": plan.direction.as_str(),
            "shape": plan.shape.as_str(),
            "fallback": plan.fallback_reason
        }),
    );
    let _ = ctx.app_handle.emit(
        "playback_progress",
        serde_json::json!({
            "position": start_offset,
            "duration": next_duration.unwrap_or(0.0)
        }),
    );

    {
        let mut rt = ctx.automix.runtime.lock().await;
        if old_already_silent {
            outgoing_handle.stop(Tween::default());
            rt.outgoing_deck = None;
        } else {
            rt.outgoing = Some(OutgoingTrack {
                handle: outgoing_handle,
                gain_db: gain_a,
                fade: 1.0,
                extra_db: 0.0,
                generation,
            });
            rt.outgoing_deck = Some(previous_deck);
        }
    }
    ctx.automix.reset_deck_eq();
    ctx.automix.set_current_fade(0.0);
    ctx.automix.set_current_extra_db(0.0);
    ctx.automix.set_active();
    if old_already_silent {
        // 旧曲已完全淡出：下一首干声微淡入后即完成交接，不进入双轨等功率/限幅阶段。
        ctx.automix.set_current_fade(1.0);
        ctx.automix.set_idle();
        ctx.automix.set_limiter_enabled(false);
        if dry_entry_trim_db <= -0.05 {
            spawn_dry_entry_match_release(ctx, generation, gain_b, dry_entry_trim_db);
        }
        info!(
            "AutoMix {} transition started (dry entry after silent outgoing, offset {:.2}s, speed {:.4}x, loudness trim {:.2}dB, src {})",
            plan.mode.as_str(),
            start_offset,
            effective_speed,
            dry_entry_trim_db,
            source_path
        );
        return Ok(());
    }
    let bass_swap = bass_swap_enabled_for_overlap(overlap);
    info!(
        "AutoMix {} transition started (overlap {:.2}s, offset {:.2}s, speed {:.4}x, vocal_duck {:.2}dB, bass_swap {:.2}dB, src {})",
        plan.mode.as_str(),
        overlap,
        start_offset,
        effective_speed,
        mix.map(|m| m.vocal_duck_db).unwrap_or(VOCAL_DUCK_MAX_DB),
        if bass_swap { BASS_SWAP_CUT_DB } else { 0.0 },
        source_path
    );

    // 双轨等功率交叉期间启用主轨前瞻峰值限幅；顺序交接与滤波交接时旧曲已单独淡出、
    // 或仅短交叉，不会出现长时间双轨叠加，不启用限幅，避免对单轨正常峰值做无意义压低。
    ctx.automix
        .set_limiter_enabled(plan.shape == TransitionShape::EqualPowerCrossfade);

    run_equal_power_fade(
        ctx,
        generation,
        overlap,
        gain_a,
        gain_b,
        plan.mode,
        mix,
        previous_deck,
        original_restore,
    )
    .await;
    Ok(())
}

/// 干声入场响度预增益释放任务：只在当前过渡代际仍有效、未停止时逐帧把入场预增益
/// 平滑释放回 0 dB；暂停时冻结进度，切歌/新过渡/取消使代数失效后立即退出。
fn spawn_dry_entry_match_release(
    ctx: &AutoMixControllerContext,
    generation: u64,
    gain_b: f64,
    entry_trim_db: f64,
) {
    if !entry_trim_db.is_finite() || entry_trim_db > -0.05 {
        return;
    }
    let handle = Arc::clone(&ctx.handle);
    let state = Arc::clone(&ctx.state);
    let automix = Arc::clone(&ctx.automix);
    tokio::spawn(async move {
        // 先等 20ms 起播微淡入完成，再从入场预增益平滑释放回正常增益。
        tokio::time::sleep(Duration::from_millis(30)).await;
        if automix.generation() != generation {
            return;
        }
        let mut elapsed = 0.0f64;
        let mut last = Instant::now();
        loop {
            if automix.generation() != generation {
                break;
            }
            let (app_state, volume) = {
                let st = state.read().await;
                (st.state, st.volume)
            };
            if app_state == PlaybackState::Stopped {
                break;
            }
            if app_state == PlaybackState::Paused {
                last = Instant::now();
                tokio::time::sleep(TICK).await;
                continue;
            }
            let now = Instant::now();
            elapsed += now.duration_since(last).as_secs_f64();
            last = now;
            let trim_db =
                dry_entry_match_release_db(entry_trim_db, elapsed, DRY_ENTRY_MATCH_RELEASE_SECS);
            let tween = Tween {
                duration: TICK,
                ..Default::default()
            };
            {
                let mut handle_guard = handle.lock().await;
                if automix.generation() != generation {
                    break;
                }
                let Some(h) = handle_guard.as_mut() else {
                    break;
                };
                h.set_volume(effective_decibels(volume, gain_b + trim_db), tween);
            }
            if elapsed >= DRY_ENTRY_MATCH_RELEASE_SECS || trim_db.abs() < 0.01 {
                break;
            }
            tokio::time::sleep(TICK).await;
        }
    });
}

#[allow(clippy::too_many_arguments)]
async fn run_equal_power_fade(
    ctx: &AutoMixControllerContext,
    generation: u64,
    overlap: f64,
    gain_a: f64,
    gain_b: f64,
    mode: AutoMixMode,
    mix: Option<TransitionMix>,
    outgoing_deck: u8,
    original_restore: Option<OriginalSpeedRestore>,
) {
    let mut elapsed = 0.0f64;
    let mut last = Instant::now();
    let vocal_duck_max_db = mix.map(|m| m.vocal_duck_db).unwrap_or(VOCAL_DUCK_MAX_DB);
    let incoming_deck = 1 - outgoing_deck;
    let bass_swap = bass_swap_enabled_for_overlap(overlap);
    if bass_swap {
        // 新曲从静音起播时先挂上低架衰减；此后的交接曲线只移动低频所有权，不再突然切换。
        let (bass_a, bass_b) = bass_swap_gains_db(0.0, BASS_SWAP_CUT_DB);
        ctx.automix
            .set_deck_bass_gain(outgoing_deck, bass_a, Tween::default());
        ctx.automix
            .set_deck_bass_gain(incoming_deck, bass_b, Tween::default());
    }
    loop {
        if ctx.automix.generation() != generation {
            break;
        }
        let app_state = ctx.state.read().await.state;
        if app_state == PlaybackState::Stopped {
            break;
        }
        if app_state == PlaybackState::Paused {
            last = Instant::now();
            tokio::time::sleep(TICK).await;
            continue;
        }
        let now = Instant::now();
        elapsed += now.duration_since(last).as_secs_f64();
        last = now;
        let progress = (elapsed / overlap.max(0.001)).clamp(0.0, 1.0);
        let (fade_a, fade_b) = equal_power_gains(progress);
        let volume = ctx.state.read().await.volume;
        let (extra_a_db, extra_b_db) = transition_extra_db(progress, gain_a, gain_b, mix, volume);
        ctx.automix.set_current_fade(fade_b);
        ctx.automix.set_current_extra_db(extra_b_db);

        let fade_tween = Tween {
            duration: TICK,
            ..Default::default()
        };
        // 只压低旧曲 Deck 的 1–4 kHz 人声频段，避免双轨叠合时两个人声互抢；
        // 衰减深度按新曲前奏的频段能量自适应，新曲 Deck 保持干声不变，200 Hz 以下不受该钟形均衡影响。
        ctx.automix.set_deck_vocal_gain(
            outgoing_deck,
            vocal_duck_gain_db_with_max(progress, vocal_duck_max_db),
            fade_tween,
        );
        // 频率控制：旧曲人声钟形让位给新曲；同时用低架均衡做低频所有权交换，
        // 前段新曲低架收住、后段旧曲低架退让，避免两套底鼓/贝斯在叠合期互相打架。
        if bass_swap {
            let (bass_a_db, bass_b_db) = bass_swap_gains_db(progress, BASS_SWAP_CUT_DB);
            ctx.automix
                .set_deck_bass_gain(outgoing_deck, bass_a_db, fade_tween);
            ctx.automix
                .set_deck_bass_gain(incoming_deck, bass_b_db, fade_tween);
        }
        {
            let mut handle = ctx.handle.lock().await;
            if let Some(h) = handle.as_mut() {
                h.set_volume(
                    effective_decibels(volume * fade_b, gain_b + extra_b_db),
                    fade_tween,
                );
            }
        }
        {
            let mut rt = ctx.automix.runtime.lock().await;
            if let Some(outgoing) = rt.outgoing.as_mut() {
                if outgoing.generation == generation {
                    outgoing.fade = fade_a;
                    outgoing.extra_db = extra_a_db;
                    outgoing.handle.set_volume(
                        effective_decibels(volume * fade_a, outgoing.gain_db + extra_a_db),
                        fade_tween,
                    );
                }
            }
        }
        if progress >= 1.0 {
            break;
        }
        tokio::time::sleep(TICK).await;
    }

    if ctx.automix.generation() == generation {
        // 正常收尾：主句柄恢复目标音量，停止并释放 outgoing。
        let volume = ctx.state.read().await.volume;
        ctx.automix.set_current_extra_db(0.0);
        {
            let mut handle = ctx.handle.lock().await;
            if let Some(h) = handle.as_mut() {
                h.set_volume(effective_decibels(volume, gain_b), Tween::default());
            }
        }
        let mut rt = ctx.automix.runtime.lock().await;
        if let Some(mut outgoing) = rt.outgoing.take() {
            if outgoing.generation == generation {
                outgoing.handle.stop(Tween::default());
            } else {
                rt.outgoing = Some(outgoing);
            }
        }
        rt.outgoing_deck = None;
        drop(rt);
        ctx.automix.set_current_fade(1.0);
        // 过渡结束：当前曲目若仍在锁调拉伸倍率上播放，换回保留的原速流（1.0×）。
        // 保留限幅器到原速流短交叉完成后再关闭，避免换流瞬间削波。
        if let Some(restore) = original_restore {
            restore_original_speed(ctx, restore).await;
        }
        ctx.automix.reset_deck_eq();
        ctx.automix.set_idle();
        ctx.automix.set_limiter_enabled(false);
        info!("AutoMix {} transition finished", mode.as_str());
    } else if let Some(restore) = original_restore {
        // 取消/切歌让过渡提前中止：只要当前句柄仍是本次提升的拉伸曲目，也必须换回原速流。
        restore_original_speed(ctx, restore).await;
    }
}

/// 准备下一首时维护失败兜底标记：同一首曲目上次 AutoMix 失败后保持兜底，
/// 不反复重试；准备其他下一首时清除旧标记，允许再次尝试 AutoMix。
pub async fn note_prepared(automix: &AutoMixShared, source_path: &str) {
    automix.clear_failed_for_other_source(source_path).await;
}
