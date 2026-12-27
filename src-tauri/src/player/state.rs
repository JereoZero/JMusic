use kira::Decibels;

use crate::replay_gain;

pub(super) fn file_name_for_log(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "<unknown>".to_string())
}

/// 线性音量 (0.0-1.0) 转换为 kira Decibels。
pub(super) fn amplitude_to_decibels(amplitude: f32) -> Decibels {
    if amplitude <= 0.0 {
        Decibels::SILENCE
    } else {
        Decibels(20.0 * amplitude.log10())
    }
}

/// 用户音量 × ReplayGain 线性增益；限制到 [0, 4]（最多 +12 dB）。
pub(super) fn effective_volume(volume: f32, gain_db: f64) -> f32 {
    let base = volume.clamp(0.0, 1.0) as f64;
    if base <= 0.0 {
        return 0.0;
    }
    let gain = replay_gain::clamp_gain_db(gain_db);
    let linear = base * 10f64.powf(gain / 20.0);
    linear.clamp(0.0, 4.0) as f32
}

pub(super) fn effective_decibels(volume: f32, gain_db: f64) -> Decibels {
    amplitude_to_decibels(effective_volume(volume, gain_db))
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PlaybackState {
    Playing,
    Paused,
    Stopped,
}

#[derive(Debug, Clone)]
pub struct PlayerState {
    pub state: PlaybackState,
    pub volume: f32,
    pub position: f64,
    pub duration: Option<f64>,
    /// 当前曲目的前端标识路径（曲库原始路径；外部文件为文件路径），用于 track_finished 事件关联
    pub current_path: Option<String>,
    /// 最近一次前端播放操作（play/pause/resume/stop）携带的操作代号；
    /// 切设备恢复失败等跨命令事件用它归属到当前 UI 操作，避免旧事件重置新播放。
    pub client_operation_id: Option<u64>,
}
