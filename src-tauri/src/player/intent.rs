use std::sync::atomic::{AtomicU64, Ordering};

/// play 提交点的去向判定（纯结果，便于在无音频设备的单测中驱动状态机）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PlayCommit {
    /// 正常提交为播放中。
    Play,
    /// 暂停意图胜出：句柄已创建但立即暂停，最终落定为 Paused，可 resume。
    Paused,
    /// 请求已被后续 play / stop 取代，丢弃本次提交（不保留新句柄）。
    Abort,
}

/// play 与 pause 之间的竞态判定状态机：
///
/// - `generation`：play / stop 递增，用于作废 decoder 创建期间过期的 play 请求；
/// - `pause_pending`：play 加载 / 解码期间收到 pause 时登记暂停意图，commit 时按
///   Paused 落定，避免在途 play 完成后把状态覆盖回 Playing（#213）；
/// - `play_in_flight`：当前代数是否仍有 play 请求未完成提交/失败回滚。pause 在
///   handle 为 None 且 state 已是 Stopped（首次播放）时，靠它判断是否需要登记
///   暂停意图；输出设备切换也只清除 idle 时的遗留暂停位（S6-07）。
///
/// 三个字段打包在同一个 `AtomicU64` 里（高 62 位代数、bit1 在途标记、bit0 暂停
/// 意图），这样「作废当前代数的等待中 play 并清暂停/在途位」可以由一次 CAS
/// 原子完成，不会误清后来新 play / pause 登记的状态（#213 遗留，S6-05/S6-07）。
const PAUSE_PENDING_BIT: u64 = 1;
const PLAY_IN_FLIGHT_BIT: u64 = 2;
const GENERATION_STEP: u64 = 4;
const GENERATION_SHIFT: u32 = 2;

#[derive(Default)]
pub(super) struct PlayIntent {
    packed: AtomicU64,
}

impl PlayIntent {
    /// 新的主动播放请求：领取新代数，标记在途，并清除上一轮遗留的暂停意图
    /// （用户明确选择播放，覆盖此前的暂停意图）。
    #[allow(deprecated)] // Rust 1.101 将 fetch_update 更名为 try_update；保留旧名以兼容当前 1.94 构建
    pub(super) fn begin_play(&self) -> u64 {
        let previous = self
            .packed
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |value| {
                Some(
                    ((value & !PAUSE_PENDING_BIT) | PLAY_IN_FLIGHT_BIT)
                        .wrapping_add(GENERATION_STEP),
                )
            })
            .expect("update closure always returns Some");
        (previous >> GENERATION_SHIFT) + 1
    }

    /// 在加载/旧 handle 仍在时收到 pause：登记暂停意图，等待在途 play 提交时按
    /// Paused 落定。
    pub(super) fn request_pause(&self) {
        self.packed.fetch_or(PAUSE_PENDING_BIT, Ordering::Release);
    }

    /// 暂停意图已被消费或被明确操作清除。
    pub(super) fn clear_pause(&self) {
        self.packed.fetch_and(!PAUSE_PENDING_BIT, Ordering::Release);
    }

    /// 仅在无在途 play 时清除遗留暂停意图。输出设备切换用：在途 play 的暂停意图
    /// 属于新曲，不能被切设备流程误清（S6-07）。
    #[cfg_attr(feature = "aura-beta", allow(dead_code))]
    pub(super) fn clear_pause_if_idle(&self) {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if current & PLAY_IN_FLIGHT_BIT != 0 {
                return;
            }
            let next = current & !PAUSE_PENDING_BIT;
            if next == current {
                return;
            }
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return,
                Err(actual) => current = actual,
            }
        }
    }

    pub(super) fn is_in_flight(&self) -> bool {
        self.packed.load(Ordering::Acquire) & PLAY_IN_FLIGHT_BIT != 0
    }

    /// stop / 终态操作：作废所有在途 play 并清除暂停意图与在途标记。
    #[allow(deprecated)] // 同上：等待工具链升级到支持 try_update 后再切换
    pub(super) fn supersede(&self) {
        let _ = self
            .packed
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |value| {
                Some(
                    (value & !(PAUSE_PENDING_BIT | PLAY_IN_FLIGHT_BIT))
                        .wrapping_add(GENERATION_STEP),
                )
            });
    }

    /// 提交前失败（解码失败 / join 失败 / 输出设备不可用等）时清理本请求的暂停
    /// 意图与在途标记。
    ///
    /// 只清理**仍然属于该代数**的状态：若期间已有新 play 或 stop 推进代数，
    /// 必须不碰新代数的状态，避免旧请求迟到返回时把新请求刚登记的状态抹掉。
    pub(super) fn abort_inflight(&self, generation: u64) {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if (current >> GENERATION_SHIFT) != generation {
                return;
            }
            let next = current & !(PAUSE_PENDING_BIT | PLAY_IN_FLIGHT_BIT);
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return,
                Err(actual) => current = actual,
            }
        }
    }

    /// Play 提交：原子确认代数未过期并清除在途标记；代数已过期返回 false。
    pub(super) fn finish_play(&self, generation: u64) -> bool {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if (current >> GENERATION_SHIFT) != generation {
                return false;
            }
            let next = current & !PLAY_IN_FLIGHT_BIT;
            if next == current {
                return true;
            }
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return true,
                Err(actual) => current = actual,
            }
        }
    }

    /// Paused 提交：原子确认代数未过期，并同时消费暂停意图与在途标记；
    /// 代数已过期返回 false。不能拆成 superseded + clear_pause 两步，
    /// 否则新 play 在这两步之间登记的暂停意图会被旧请求误清（S6-07）。
    pub(super) fn consume_paused(&self, generation: u64) -> bool {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if (current >> GENERATION_SHIFT) != generation {
                return false;
            }
            let next = current & !(PAUSE_PENDING_BIT | PLAY_IN_FLIGHT_BIT);
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return true,
                Err(actual) => current = actual,
            }
        }
    }

    /// 在途 play 期间收到 resume：原子清除暂停意图（不结束在途标记），让 play
    /// 继续按 Play 提交。没有在途 play 时返回 false，交由稳定态逻辑处理。
    pub(super) fn resume_inflight(&self) -> bool {
        let mut current = self.packed.load(Ordering::Acquire);
        loop {
            if current & PLAY_IN_FLIGHT_BIT == 0 {
                return false;
            }
            let next = current & !PAUSE_PENDING_BIT;
            if next == current {
                return true;
            }
            match self.packed.compare_exchange_weak(
                current,
                next,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => return true,
                Err(actual) => current = actual,
            }
        }
    }

    /// 提交点判定：代数不符 → Abort；否则按暂停意图决定 Play / Paused。
    pub(super) fn commit_decision(&self, generation: u64) -> PlayCommit {
        let value = self.packed.load(Ordering::Acquire);
        decide_play_commit(
            value >> GENERATION_SHIFT,
            generation,
            value & PAUSE_PENDING_BIT != 0,
        )
    }
}

/// 纯函数判定：代数不符时暂停意图也不生效（请求已被取代）。
pub(super) fn decide_play_commit(
    generation: u64,
    request_generation: u64,
    pause_pending: bool,
) -> PlayCommit {
    if generation != request_generation {
        PlayCommit::Abort
    } else if pause_pending {
        PlayCommit::Paused
    } else {
        PlayCommit::Play
    }
}
