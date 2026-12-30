//! Pro 版 AutoMix 自动混音过渡引擎。
//!
//! 仅在 `pro-formats`（Pro 构建）下编译。核心流程：
//! 1. 进度循环在当前曲目接近结尾、下一首已预解码时，生成一次性过渡令牌并启动控制器；
//! 2. 控制器按当前档位启动下一首、把上一首移入 outgoing 并在后台按曲线混合音量；
//! 3. 过渡完成后只保留新曲目，取消/暂停/切歌/seek 通过递增令牌代数使控制器退出。
//!
//! 框架按两条方向组织，由 `ModeSpec` 的声明式规格统一驱动规划、等待与执行：
//! - 平顺收束（Finish）：旧曲先结束，再让下一首进入。
//!   - 顺序交接（1-1 标准 2.4s、1-2 短叠 1.4s、1-3 自然 0.7s）：全频平滑淡出到静音后干声微淡入；
//!   - 滤波交接（3-1 标准、3-2 快切、3-3 轻量长扫、4-2 短扫切）：低通扫频并在低通中淡出后干声进入。
//! - 连续混音（Continuous）：不允许静默断层。
//!   - 1-4 长融（12s 拍点/乐句对齐）、2-1/2-2 拍点叠合、2-3/2-4 乐句/小节叠合、4-1 强拍直切（0.3s）；
//!   - 拍点叠合按相位漂移上限（1/4 拍）自动收紧重叠时长；不可对齐时按
//!     “长融/乐句→短拍点→曲尾极短等功率交叠”逐级兜底，绝不回退为顺序静默交接；
//!     1-4 长融、2-x 拍点/乐句叠合在曲速差 ±6% 内会通过 WSOLA 锁调拉伸下一首
//!     （保持音高）对齐当前曲实际拍速，锁调同步后的拍点漂移视为零并保留完整目标重叠；
//!     变速只用于双轨过渡重叠期，过渡结束后换回保留的原速流以 1.0× 继续播放，
//!     保证歌曲本体不被变速；干声入场没有叠合，不使用拉伸；超出安全门限时仍按 A 实际曲速与
//!     原速漂移上限收紧窗口或降级；
//!   - 等功率双轨叠合期间：旧曲所在 Deck 的 1–4 kHz 人声频段轻量衰减（不静音）；
//!     两条 Deck 的低架均衡在中间交接地带完成低频所有权交换（bass swap），前段新曲
//!     低架收住、后段旧曲低架退让，避免两套底鼓/贝斯互相打架；极短微叠不做低架交接。
//!
//! 所有档位共用尾静音对齐、前导静音跳过、响度匹配、过渡期前瞻限幅与结构化规划日志。

mod cache;
mod controller;
mod dsp;
mod orchestration;
mod planner;
mod schedule;
mod shared;
mod spec;

#[cfg(test)]
mod tests;

pub use controller::note_prepared;
pub use orchestration::{
    analysis_paths_for_mode, maybe_arm_and_spawn, owns_transition, prefetch_analysis,
    prefetch_head_loudness, prefetch_tail_beat, prefetch_tail_loudness,
};
pub use shared::{AutoMixControllerContext, AutoMixPrewarmProgress, AutoMixShared};
pub use spec::AutoMixMode;

#[cfg(test)]
pub(crate) use cache::*;
pub(crate) use dsp::*;
pub(crate) use orchestration::*;
pub(crate) use planner::*;
pub(crate) use schedule::*;
pub(crate) use shared::*;
pub(crate) use spec::*;
