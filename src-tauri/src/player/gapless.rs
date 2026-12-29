use std::sync::atomic::{AtomicU64, Ordering};

use kira::sound::streaming::{StreamingSoundData, StreamingSoundHandle};
use kira::Tween;

use crate::audio_decoder::AudioDecoderError;

/// 预解码完成、等待排入队列的下一首。
pub(super) struct PreparedNext {
    pub(super) source_path: String,
    pub(super) playback_path: String,
    pub(super) sound: StreamingSoundData<AudioDecoderError>,
    pub(super) duration: Option<f64>,
    pub(super) gain_db: f64,
}

/// 预取下一首的稳定身份：源路径与实际播放路径。
/// AutoMix 控制器在规划阶段记录该身份，提升前与当前 prepared 比对，避免等待/淡出期间
/// 下一首被新请求替换后，把旧曲的过渡计划套用到新曲上。
#[cfg(any(feature = "pro-formats", test))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct PreparedNextIdentity {
    pub(super) source_path: String,
    pub(super) playback_path: String,
}

#[cfg(any(feature = "pro-formats", test))]
impl PreparedNextIdentity {
    pub(super) fn new(source_path: impl Into<String>, playback_path: impl Into<String>) -> Self {
        Self {
            source_path: source_path.into(),
            playback_path: playback_path.into(),
        }
    }
}

#[cfg(any(feature = "pro-formats", test))]
impl PreparedNext {
    pub(super) fn identity(&self) -> PreparedNextIdentity {
        PreparedNextIdentity::new(self.source_path.clone(), self.playback_path.clone())
    }
}

/// 按预期身份取走 prepared 时的结果；身份不符时原 prepared 保持不变。
#[cfg(any(feature = "pro-formats", test))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum TakePreparedError {
    Missing,
    IdentityMismatch {
        expected: PreparedNextIdentity,
        actual: PreparedNextIdentity,
    },
}

/// 已按剩余时长延迟启动的下一首（已交给 kira，当前曲目结束后会无缝接上）。
pub(super) struct ScheduledNext {
    pub(super) source_path: String,
    pub(super) playback_path: String,
    pub(super) handle: StreamingSoundHandle<AudioDecoderError>,
    pub(super) duration: Option<f64>,
    pub(super) gain_db: f64,
}

#[derive(Default)]
pub(super) struct GaplessState {
    /// 前端最近一次 prepare 的序号（单调递增；旧请求丢弃）
    pub(super) request_seq: u64,
    pub(super) prepared: Option<PreparedNext>,
    pub(super) scheduled: Option<ScheduledNext>,
    /// 当前曲目的 ReplayGain（dB）
    pub(super) current_gain_db: f64,
    /// 当前曲目实际播放路径（用于切换 ReplayGain 模式时重读标签）
    pub(super) current_playback_path: Option<String>,
}

impl GaplessState {
    pub(super) fn stop_scheduled_with_tween(&mut self, tween: Tween) {
        if let Some(mut scheduled) = self.scheduled.take() {
            scheduled.handle.stop(tween);
        }
    }

    pub(super) fn stop_scheduled(&mut self) {
        self.stop_scheduled_with_tween(Tween::default());
    }

    /// 作废预解码/已调度下一首并推进 epoch；保留当前曲目的增益与播放路径。
    ///
    /// 用于 seek/ReplayGain 选项刷新/切设备提交等「当前曲目不变、只清下一首计划」
    /// 的场景（S6-08/S6-13）：这些路径不能在清计划时把 current_gain_db 重置为 0，
    /// 否则后续 set_volume 会用错误增益计算当前曲目音量。
    pub(super) fn clear_pending(&mut self, gapless_epoch: &AtomicU64) {
        gapless_epoch.fetch_add(1, Ordering::AcqRel);
        self.stop_scheduled();
        self.prepared = None;
        self.request_seq = 0;
    }

    /// 普通播放切到新曲 / stop 清理全部衔接状态并重置当前曲目增益与路径（S6-08）。
    pub(super) fn reset_for_track(
        &mut self,
        gapless_epoch: &AtomicU64,
        playback_path: Option<String>,
        gain_db: f64,
    ) {
        self.clear_pending(gapless_epoch);
        self.current_gain_db = gain_db;
        self.current_playback_path = playback_path;
    }

    /// 当前 prepared 是否仍与控制器启动时记录的身份一致。
    #[cfg(any(feature = "pro-formats", test))]
    pub(super) fn prepared_matches(&self, expected: &PreparedNextIdentity) -> bool {
        self.prepared.as_ref().map(PreparedNext::identity).as_ref() == Some(expected)
    }

    /// 仅当 prepared 身份仍匹配时取走；不匹配时保留新 prepared 供后续重新规划。
    #[cfg(any(feature = "pro-formats", test))]
    pub(super) fn take_prepared_matching(
        &mut self,
        expected: &PreparedNextIdentity,
    ) -> Result<PreparedNext, TakePreparedError> {
        let actual = self.prepared.as_ref().map(PreparedNext::identity);
        match actual {
            None => Err(TakePreparedError::Missing),
            Some(actual) if actual != *expected => Err(TakePreparedError::IdentityMismatch {
                expected: expected.clone(),
                actual,
            }),
            Some(_) => Ok(self.prepared.take().expect("checked prepared exists")),
        }
    }

    /// gapless 已调度下一首提升为当前曲目：继承下一首自己的增益与路径，
    /// 不能沿用上一首的 ReplayGain（S6-08）。
    pub(super) fn apply_promoted_track(&mut self, playback_path: String, gain_db: f64) {
        self.current_gain_db = gain_db;
        self.current_playback_path = Some(playback_path);
        self.prepared = None;
    }
}

/// prepare_next_track 的判定结果（纯判定，便于单测；不含 kira 句柄）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GaplessPrepareAction {
    /// 登记新 prepared；登记前撤销旧 scheduled（#214）。
    RegisterNew,
    /// 队列无下一首：清空 prepared 与 scheduled。
    ClearAll,
    /// 过期 epoch/seq、gapless 关闭或缺少播放路径：忽略，不动现有 scheduled/prepared。
    Ignore,
}

/// 纯函数判定：与 `prepare_next_track` 的过期忽略/清空/登记规则保持一致。
pub(super) fn decide_gapless_prepare(
    epoch: u64,
    current_epoch: u64,
    request_seq: u64,
    current_seq: u64,
    gapless_enabled: bool,
    has_next: bool,
) -> GaplessPrepareAction {
    if epoch != current_epoch {
        return GaplessPrepareAction::Ignore;
    }
    if !has_next {
        return GaplessPrepareAction::ClearAll;
    }
    if !gapless_enabled || request_seq < current_seq {
        return GaplessPrepareAction::Ignore;
    }
    GaplessPrepareAction::RegisterNew
}
