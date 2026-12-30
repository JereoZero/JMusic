use std::sync::atomic::{AtomicU64, AtomicU8, Ordering};

use tokio::sync::{Mutex, RwLock};

use crate::replay_gain::ReplayGainMode;

use super::gapless::GaplessState;
use super::state::{PlaybackState, PlayerState};

/// 读取当前曲目的 ReplayGain 并在锁外计算；只清空 gapless 与回写结果时短暂持锁（S6-13）。
///
/// 返回 true 表示结果已回写；若读取期间曲目路径或 ReplayGain 模式已变化则丢弃结果。
#[allow(clippy::too_many_arguments)]
pub(super) async fn refresh_current_gain_outside_locks<H, SetGain, ReadGain>(
    play_lock: &Mutex<()>,
    handle_lock: &Mutex<Option<H>>,
    gapless: &Mutex<GaplessState>,
    state: &RwLock<PlayerState>,
    gapless_epoch: &AtomicU64,
    replay_gain_mode: &AtomicU8,
    gain_mode: ReplayGainMode,
    mut set_handle_gain: SetGain,
    read_gain: ReadGain,
) -> bool
where
    SetGain: FnMut(&mut H, f32, f64),
    ReadGain: FnOnce(String, ReplayGainMode) -> f64 + Send + 'static,
{
    let snapshot_path = {
        let _play_guard = play_lock.lock().await;
        let _handle_guard = handle_lock.lock().await;
        let mut g = gapless.lock().await;
        g.clear_pending(gapless_epoch);
        g.current_playback_path.clone()
    };

    let new_gain = match snapshot_path.clone() {
        Some(path) if gain_mode != ReplayGainMode::Off => {
            tokio::task::spawn_blocking(move || read_gain(path, gain_mode))
                .await
                .unwrap_or(0.0)
        }
        _ => 0.0,
    };

    let _play_guard = play_lock.lock().await;
    let mut handle_guard = handle_lock.lock().await;
    let mut g = gapless.lock().await;
    if g.current_playback_path != snapshot_path
        || ReplayGainMode::from_u8(replay_gain_mode.load(Ordering::Acquire)) != gain_mode
    {
        return false;
    }
    g.current_gain_db = new_gain;
    let volume = state.read().await.volume;
    if let Some(h) = handle_guard.as_mut() {
        set_handle_gain(h, volume, new_gain);
    }
    true
}

/// 切换输出设备前的快照与源曲目解码：记录目标路径后释放全部播放锁，在锁外执行
/// decode（S6-13）。此阶段**不修改** gapless 槽位与 epoch；只有解码成功且提交
/// 目标仍一致时才在提交锁内清理，避免解码失败提前返回时把原 gapless 预排作废
/// （S6-10）。
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub(super) async fn prepare_device_switch_playback<H, T, D, Fut>(
    play_lock: &Mutex<()>,
    handle_lock: &Mutex<Option<H>>,
    gapless: &Mutex<GaplessState>,
    state: &RwLock<PlayerState>,
    decode: D,
) -> Result<Option<(String, T)>, String>
where
    D: FnOnce(String) -> Fut,
    Fut: std::future::Future<Output = Result<T, String>>,
{
    let target_path = {
        let _play_guard = play_lock.lock().await;
        let _handle_guard = handle_lock.lock().await;
        let g = gapless.lock().await;
        let playback_state = state.read().await.state;
        if playback_state == PlaybackState::Stopped {
            None
        } else {
            g.current_playback_path.clone()
        }
    };

    match target_path {
        Some(path) => {
            let decoded = decode(path.clone()).await?;
            Ok(Some((path, decoded)))
        }
        None => Ok(None),
    }
}

/// seek 的统一加锁入口：固定 `play_lock → handle` 顺序（与 play/stop/选项刷新/
/// 切设备一致），确保解码新曲期间到达的 seek 会等提交完成后再作用于新 handle，
/// 而不是落到底层旧 handle 后被覆盖（S6-10）。
pub(super) async fn lock_play_and_handle<'a, H>(
    play_lock: &'a Mutex<()>,
    handle_lock: &'a Mutex<Option<H>>,
) -> (
    tokio::sync::MutexGuard<'a, ()>,
    tokio::sync::MutexGuard<'a, Option<H>>,
) {
    let play_guard = play_lock.lock().await;
    let handle_guard = handle_lock.lock().await;
    (play_guard, handle_guard)
}

#[cfg_attr(feature = "aura-beta", allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum DeviceSwitchCommitDecision {
    Commit,
    Retry,
}

/// 切换输出设备解码完成后复核目标是否仍是当前曲目（纯判定，便于无音频设备单测）。
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub(super) fn decide_device_switch_commit(
    snapshot_path: Option<&str>,
    current_state: PlaybackState,
    current_path: Option<&str>,
) -> DeviceSwitchCommitDecision {
    let current = if current_state == PlaybackState::Stopped {
        None
    } else {
        current_path
    };
    if snapshot_path == current {
        DeviceSwitchCommitDecision::Commit
    } else {
        DeviceSwitchCommitDecision::Retry
    }
}
