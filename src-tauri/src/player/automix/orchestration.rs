//! AutoMix 预取与启动编排：按档位选择分析/预取路径、节拍等待网格选择与进度循环触发入口。

use std::sync::Arc;

use super::super::automix_analysis::{BeatGrid, TrackAnalysis};
use super::super::gapless::PreparedNextIdentity;
use super::controller::run_controller;
use super::dsp::audible_remaining_secs;
use super::shared::{AutoMixControllerContext, AutoMixShared, TransitionGuard};
use super::spec::*;

/// 按当前 AutoMix 档位列出需要预分析的曲目：
/// - 节拍融合需要当前曲（拍点等待）与下一首（BPM/拍点）；
/// - 滤波冲切只需要下一首的强起音点，不浪费当前曲分析；
/// - 柔滑渐变不做 BPM 分析，但所有档位都会另行预取曲首/曲尾响度做过渡期响度匹配。
pub fn analysis_paths_for_mode(
    mode: AutoMixMode,
    current_playback_path: Option<&str>,
    next_playback_path: &str,
) -> Vec<String> {
    let mut paths = Vec::new();
    if mode.uses_current_beat_grid() {
        if let Some(current) = current_playback_path.filter(|path| !path.is_empty()) {
            paths.push(current.to_string());
        }
    }
    if mode.needs_next_beat_analysis() && !next_playback_path.is_empty() {
        paths.push(next_playback_path.to_string());
    }
    paths
}

/// 曲尾局部 BPM 与曲首分析 BPM 偏差不超过 3% 时才视为同一速度，避免局部误判。
pub(crate) const MAX_TAIL_BPM_DRIFT: f64 = 0.03;

pub(crate) fn tail_bpm_compatible(head_bpm: f64, tail_bpm: f64) -> bool {
    if !head_bpm.is_finite() || !tail_bpm.is_finite() || head_bpm <= 0.0 || tail_bpm <= 0.0 {
        return false;
    }
    ((tail_bpm - head_bpm) / head_bpm).abs() <= MAX_TAIL_BPM_DRIFT
}

pub(crate) fn octave_related_bpm(a: f64, b: f64) -> bool {
    if !a.is_finite() || !b.is_finite() || a <= 0.0 || b <= 0.0 {
        return false;
    }
    let ratio = if a >= b { a / b } else { b / a };
    (ratio - 2.0).abs() <= 0.06
}

/// 3:2 / 4:3 / 2:1 等节拍层级伪峰值关系：两个窗口都可能抓到真实脉冲的
/// 不同分频，但通常应以曲首可靠网格为准，避免曲尾置信度略高就切到错误速度。
pub(crate) fn metrical_alias_bpm(a: f64, b: f64) -> bool {
    if !a.is_finite() || !b.is_finite() || a <= 0.0 || b <= 0.0 {
        return false;
    }
    let ratio = if a >= b { a / b } else { b / a };
    [1.5, 4.0 / 3.0, 2.0]
        .iter()
        .any(|multiple| (ratio - multiple).abs() <= multiple * 0.035)
}

/// 选择节拍等待网格：默认曲尾局部网格（更贴近实际交接拍点）；
/// 当局部 BPM 与曲首偏差超过 3% 时，只有局部置信度明显更高才采用局部网格，
/// 否则回退曲首网格，避免尾段安静/变奏造成局部误判。
/// 曲首不可靠时允许直接采用可靠的曲尾网格；但若二者是八度关系，宁可回退柔滑，
/// 避免把半速/双速网格当作真实拍点去切入下一首。
pub(crate) fn select_wait_grid(
    head: &TrackAnalysis,
    tail: Option<BeatGrid>,
) -> Option<(BeatGrid, bool)> {
    let head_grid = head.beat_grid();
    let tail = tail.filter(|grid| grid.is_reliable());
    if !head.is_reliable() {
        let tail = tail?;
        if octave_related_bpm(head.bpm, tail.bpm) {
            return None;
        }
        return Some((tail, true));
    }
    let Some(tail) = tail else {
        return Some((head_grid, false));
    };
    // 曲首可靠却与曲尾呈 3:2 / 4:3 / 八度关系时，曲尾多半抓到了分频伪峰值
    // （如《烟花易冷》曲首 153≈2×77 正确、曲尾 118≈3/2×77 错误）。此时即使
    // 曲尾置信度略高，也保留曲首网格；若曲首本身不可靠，上方逻辑仍允许用曲尾。
    if metrical_alias_bpm(head.bpm, tail.bpm) {
        return Some((head_grid, false));
    }
    if tail_bpm_compatible(head.bpm, tail.bpm) || tail.confidence >= head.confidence + 0.05 {
        Some((tail, true))
    } else {
        Some((head_grid, false))
    }
}

/// 在后台预分析需要节拍/起音信息的曲目，不阻塞预解码与播放控制。
pub fn prefetch_analysis(automix: Arc<AutoMixShared>, paths: Vec<String>, epoch: u64) {
    tauri::async_runtime::spawn(async move {
        for path in paths {
            if path.is_empty() {
                continue;
            }
            if !automix.prefetch_is_current(epoch) {
                break;
            }
            if !automix.analysis_cache.contains(&path).await {
                let _ = automix.ensure_analysis(&path, Some(epoch)).await;
            }
        }
    });
}

/// 在后台预分析当前曲尾段节拍网格，避免临近曲尾才开始解码 Hi-Res 曲目造成等待延迟。
pub fn prefetch_tail_beat(automix: Arc<AutoMixShared>, path: String, epoch: u64) {
    if path.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if automix.prefetch_is_current(epoch) {
            let _ = automix.ensure_tail_beat(&path, Some(epoch)).await;
        }
    });
}

/// 在后台预分析下一首曲首响度，避免临近过渡才开始解码。
pub fn prefetch_head_loudness(automix: Arc<AutoMixShared>, path: String, epoch: u64) {
    if path.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if automix.prefetch_is_current(epoch) {
            let _ = automix.ensure_head_loudness(&path, Some(epoch)).await;
        }
    });
}

/// 在后台预分析当前曲尾响度，避免临近过渡才开始解码。
pub fn prefetch_tail_loudness(automix: Arc<AutoMixShared>, path: String, epoch: u64) {
    if path.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if automix.prefetch_is_current(epoch) {
            let _ = automix.ensure_tail_loudness(&path, Some(epoch)).await;
        }
    });
}

/// 判断是否应启动 AutoMix 控制器（进度循环每 200ms 调用）。
/// 返回 true 表示已占用过渡令牌并已 spawn 控制器。
pub async fn maybe_arm_and_spawn(
    ctx: AutoMixControllerContext,
    position: f64,
    duration: Option<f64>,
    prepared: PreparedNextIdentity,
) -> bool {
    let mode = ctx.automix.mode();
    if mode == AutoMixMode::Off {
        return false;
    }
    let Some(duration) = duration.filter(|d| *d > 0.0) else {
        return false;
    };
    // `position`/`duration` 为原曲时间轴；当前曲若处于锁调拉伸倍率，可听剩余需换算成
    // 真实墙钟秒再与档位启动窗口比较，保证控制器提前量一致。
    let remaining = duration - position;
    // 曲尾响度预取以当前实际播放路径为键（NCM 等加密格式的解密路径与源路径不同）。
    let (current_playback_path, playback_speed) = {
        let g = ctx.gapless.lock().await;
        (g.current_playback_path.clone(), g.playback_speed())
    };
    let trailing_silence = match current_playback_path.as_deref() {
        Some(path) => ctx
            .automix
            .cached_tail_loudness(path)
            .await
            .map(|profile| profile.trailing_silence)
            .unwrap_or(0.0),
        None => 0.0,
    };
    let audible_remaining = audible_remaining_secs(remaining, trailing_silence) / playback_speed;
    let arm_window = mode.arm_window_secs() + ARM_LEAD_MARGIN_SECS;
    if !(-0.2..=arm_window).contains(&audible_remaining) {
        return false;
    }
    let Some(generation) = ctx.automix.try_arm(&prepared.source_path).await else {
        return false;
    };
    let guard = TransitionGuard::new(Arc::clone(&ctx.automix), generation);
    tauri::async_runtime::spawn(async move {
        run_controller(ctx, generation, mode, prepared, guard).await;
    });
    true
}

/// 进度循环是否应跳过传统 Gapless 延迟调度（AutoMix 开启且尚未失败兜底时）。
pub fn owns_transition(automix: &AutoMixShared, prepared_source_path: Option<&str>) -> bool {
    if automix.mode() == AutoMixMode::Off {
        return false;
    }
    if automix.is_busy() {
        return true;
    }
    // 失败标记存在时允许传统 Gapless 兜底
    if let Some(path) = prepared_source_path {
        if let Ok(rt) = automix.runtime.try_lock() {
            return rt.failed_source_path.as_deref() != Some(path);
        }
    }
    true
}
