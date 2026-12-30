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
//!   - 拍点叠合按两首曲目不变速下的相位漂移上限（1/4 拍）自动收紧重叠时长；不可对齐时
//!     按“长融/乐句→短拍点→曲尾极短等功率交叠”逐级兜底，绝不回退为顺序静默交接；
//!   - 等功率双轨叠合期间只对旧曲所在 Deck 的 1–4 kHz 人声频段做轻量衰减（不静音、不动低频）。
//!
//! 所有档位共用尾静音对齐、前导静音跳过、响度匹配、过渡期前瞻限幅与结构化规划日志。

use std::collections::{HashMap, HashSet, VecDeque};
use std::future::Future;
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};

use kira::effect::filter::{FilterHandle, FilterMode};
use kira::sound::streaming::StreamingSoundHandle;
use kira::sound::PlaybackPosition;
use kira::{Decibels, Easing, Mix, PlaybackRate, Tween};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock, Semaphore};
use tracing::{info, warn};

use crate::audio_decoder::AudioDecoderError;
use crate::database::Database;

use super::automix_analysis::{
    analyze_file, analyze_head_loudness, analyze_tail_beat, analyze_tail_loudness,
    tempo_compatible_overlap_secs, BeatGrid, LoudnessProfile, TrackAnalysis,
};
use super::automix_limiter::AutoMixLimiterHandle;
use super::automix_producer::{
    reliable_bpm, select_analysis_batch, select_producer_next, ProducerCandidate, ProducerPick,
    PRODUCER_ANALYZE_BATCH,
};
use super::gapless::{GaplessState, PreparedNext};
use super::output::{AudioEngine, DeckFilterHandle, DeckVocalHandle};
use super::settlement::PlaySettlement;
use super::state::{effective_decibels, PlaybackState, PlayerState};

/// 持久化分析结果的结构版本；TrackAnalysis 语义/字段变化时递增使旧行自然失效。
const AUTOMIX_ANALYSIS_VERSION: i64 = 2;

/// 制作人模式索引里按文件指纹校验过的一首曲目分析。
#[derive(Debug, Clone)]
struct IndexedAnalysis {
    file_size: i64,
    file_mtime: i64,
    analysis: TrackAnalysis,
}

fn analysis_file_fingerprint(path: &str) -> Option<(i64, i64)> {
    let metadata = std::fs::metadata(path).ok()?;
    let file_size = i64::try_from(metadata.len()).unwrap_or(i64::MAX);
    let file_mtime = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0);
    Some((file_size, file_mtime))
}

/// [0, 1) 随机数，用于制作人模式池内加权随机（复用已有 uuid 依赖，不额外引入 rand）。
fn random_roll() -> f64 {
    let bits = (uuid::Uuid::new_v4().as_u128() >> 64) as u64;
    bits as f64 / (u64::MAX as f64 + 1.0)
}

/// AutoMix 档位（过渡家族 + 细分档位）；旧值 `smooth` / `beat` / `filter`
/// 分别对应各家族的 1-1 / 2-1 / 3-1，持久化与前后端协议保持兼容。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutoMixMode {
    Off,
    /// 1-1 标准柔滑：平顺收束方向，2.4 秒全频淡出后下一首干声进入。
    Smooth,
    /// 1-2 短叠柔滑：平顺收束方向，1.4 秒全频淡出后下一首干声进入。
    SmoothShort,
    /// 1-3 自然收尾：平顺收束方向，0.7 秒全频自然收尾后下一首干声进入。
    SmoothNatural,
    /// 1-4 长融：连续混音方向，拍点/乐句对齐的约 12 秒等功率长叠合；
    /// 曲速相位漂移超限时按安全窗口收紧，仍无法对齐则降级到强拍快接或曲尾微切。
    SmoothLong,
    /// 2-1 贴拍融合：拍点对齐切入、约 8 秒重叠，不变速以保持原曲音高。
    Beat,
    /// 2-2 强拍快接：拍点对齐切入，不变速、约 3 秒交接。
    BeatQuick,
    /// 2-3 乐句长混：A 尾四小节乐句边界切入，B 从乐句起点进入，不变速、约 8 秒重叠。
    BeatPhrase,
    /// 2-4 乐句快接：A 尾小节强拍切入，B 从强拍进入，不变速、约 3 秒重叠。
    BeatPhraseQuick,
    /// 3-1 标准滤波冲切：尾段低通扫频收紧，在低通中淡出旧曲后干声交接下一首。
    Filter,
    /// 3-2 快速滤波冲切：约 2.4 秒完成低通扫频与低通淡出后交接。
    FilterFast,
    /// 3-3 轻量长扫：约 12 秒浅低通缓慢收紧，再以低通淡出进入下一首。
    FilterLight,
    /// 4-1 强拍直切：在当前曲拍点以约 0.3 秒极短交叉切入下一首。
    CutBeat,
    /// 4-2 短扫切：在曲尾拍点前约 1.5 秒低通短扫并淡出旧曲，拍点处干声切入下一首。
    CutSweep,
}

impl AutoMixMode {
    pub fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "smooth" | "smooth_standard" => Self::Smooth,
            "smooth_short" => Self::SmoothShort,
            "smooth_natural" => Self::SmoothNatural,
            "smooth_long" => Self::SmoothLong,
            "beat" | "beat_standard" => Self::Beat,
            "beat_quick" => Self::BeatQuick,
            "beat_phrase" => Self::BeatPhrase,
            "beat_phrase_quick" => Self::BeatPhraseQuick,
            "filter" | "filter_standard" => Self::Filter,
            "filter_fast" => Self::FilterFast,
            "filter_light" => Self::FilterLight,
            "cut_beat" => Self::CutBeat,
            "cut_sweep" => Self::CutSweep,
            _ => Self::Off,
        }
    }

    /// 解析用户设置/命令传入的档位值；未知字符串返回错误，避免把拼写错误静默当作关闭。
    pub fn parse_setting(value: &str) -> Result<Self, String> {
        let normalized = value.trim().to_ascii_lowercase();
        let parsed = Self::parse(&normalized);
        if parsed == Self::Off && normalized != "off" {
            return Err("无效的 AutoMix 档位".to_string());
        }
        Ok(parsed)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Smooth => "smooth",
            Self::SmoothShort => "smooth_short",
            Self::SmoothNatural => "smooth_natural",
            Self::SmoothLong => "smooth_long",
            Self::Beat => "beat",
            Self::BeatQuick => "beat_quick",
            Self::BeatPhrase => "beat_phrase",
            Self::BeatPhraseQuick => "beat_phrase_quick",
            Self::Filter => "filter",
            Self::FilterFast => "filter_fast",
            Self::FilterLight => "filter_light",
            Self::CutBeat => "cut_beat",
            Self::CutSweep => "cut_sweep",
        }
    }

    fn to_u8(self) -> u8 {
        match self {
            Self::Off => 0,
            Self::Smooth => 1,
            Self::SmoothShort => 2,
            Self::SmoothNatural => 3,
            Self::SmoothLong => 4,
            Self::Beat => 5,
            Self::BeatQuick => 6,
            Self::Filter => 7,
            Self::FilterFast => 8,
            Self::FilterLight => 9,
            Self::CutBeat => 10,
            Self::BeatPhrase => 11,
            Self::BeatPhraseQuick => 12,
            Self::CutSweep => 13,
        }
    }

    fn from_u8(value: u8) -> Self {
        match value {
            1 => Self::Smooth,
            2 => Self::SmoothShort,
            3 => Self::SmoothNatural,
            4 => Self::SmoothLong,
            5 => Self::Beat,
            6 => Self::BeatQuick,
            7 => Self::Filter,
            8 => Self::FilterFast,
            9 => Self::FilterLight,
            10 => Self::CutBeat,
            11 => Self::BeatPhrase,
            12 => Self::BeatPhraseQuick,
            13 => Self::CutSweep,
            _ => Self::Off,
        }
    }

    /// 是否属于节拍家族（拍点/乐句切入，2-1 至 2-4）；仅测试按家族核对规格。
    #[cfg(test)]
    pub fn is_beat(self) -> bool {
        self.spec().direction == TransitionDirection::Continuous
            && matches!(
                self.spec().alignment,
                TransitionAlignment::Beat
                    | TransitionAlignment::Phrase
                    | TransitionAlignment::Downbeat
            )
    }

    /// 是否需要当前曲的曲首/曲尾节拍网格：节拍家族、4-1/4-2 切点都依赖当前曲拍点。
    pub fn uses_current_beat_grid(self) -> bool {
        self.spec().uses_current_beat_grid()
    }

    /// 是否属于滤波家族（由主轨低通滤波完成扫频与淡出）；仅测试按家族核对规格。
    #[cfg(test)]
    pub fn is_filter(self) -> bool {
        self.spec().shape == TransitionShape::FilterHandoff
    }

    /// 1-1/1-2/1-3 采用顺序交接：旧曲先淡出到静音，下一首再干声进入；
    /// 其余档位按 `TransitionShape` 执行等功率叠合或滤波交接。
    fn smooth_handoff_fade_secs(self) -> Option<f64> {
        self.spec().sequential_fade_secs
    }

    /// 是否必须对下一首做节拍/强起音分析。
    fn needs_next_beat_analysis(self) -> bool {
        self.spec().alignment != TransitionAlignment::Tail
    }

    /// 进度循环提前启动控制器的可听剩余窗口（秒）。
    fn arm_window_secs(self) -> f64 {
        self.spec().arm_window_secs
    }

    /// 档位的统一声明式描述：方向、执行形状、对齐方式、目标时长与提前启动窗口。
    /// 规划、等待、执行器和离线评测都以这里为唯一来源，避免逐处 `match mode` 漂移。
    pub(crate) fn spec(self) -> ModeSpec {
        match self {
            Self::Off => ModeSpec {
                direction: TransitionDirection::Finish,
                shape: TransitionShape::SequentialHandoff,
                alignment: TransitionAlignment::Tail,
                overlap_target: 0.0,
                min_overlap: 0.0,
                sequential_fade_secs: None,
                arm_window_secs: 0.0,
            },
            Self::Smooth => ModeSpec {
                direction: TransitionDirection::Finish,
                shape: TransitionShape::SequentialHandoff,
                alignment: TransitionAlignment::Tail,
                overlap_target: SMOOTH_OVERLAP_SECS,
                min_overlap: MIN_SMOOTH_OVERLAP_SECS,
                sequential_fade_secs: Some(SMOOTH_STANDARD_HANDOFF_SECS),
                arm_window_secs: SMOOTH_OVERLAP_SECS,
            },
            Self::SmoothShort => ModeSpec {
                direction: TransitionDirection::Finish,
                shape: TransitionShape::SequentialHandoff,
                alignment: TransitionAlignment::Tail,
                overlap_target: SMOOTH_SHORT_OVERLAP_SECS,
                min_overlap: MIN_SMOOTH_OVERLAP_SECS,
                sequential_fade_secs: Some(SMOOTH_SHORT_HANDOFF_SECS),
                arm_window_secs: SMOOTH_SHORT_OVERLAP_SECS,
            },
            Self::SmoothNatural => ModeSpec {
                direction: TransitionDirection::Finish,
                shape: TransitionShape::SequentialHandoff,
                alignment: TransitionAlignment::Tail,
                overlap_target: SMOOTH_NATURAL_OVERLAP_SECS,
                min_overlap: MIN_SMOOTH_NATURAL_OVERLAP_SECS,
                sequential_fade_secs: Some(SMOOTH_NATURAL_HANDOFF_SECS),
                arm_window_secs: SMOOTH_NATURAL_OVERLAP_SECS,
            },
            Self::SmoothLong => ModeSpec {
                direction: TransitionDirection::Continuous,
                shape: TransitionShape::EqualPowerCrossfade,
                alignment: TransitionAlignment::LongBlend,
                overlap_target: SMOOTH_LONG_OVERLAP_SECS,
                min_overlap: MIN_SMOOTH_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: SMOOTH_LONG_ARM_WINDOW_SECS,
            },
            Self::Beat => ModeSpec {
                direction: TransitionDirection::Continuous,
                shape: TransitionShape::EqualPowerCrossfade,
                alignment: TransitionAlignment::Beat,
                overlap_target: SMOOTH_OVERLAP_SECS,
                min_overlap: MIN_BEAT_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: SMOOTH_OVERLAP_SECS,
            },
            Self::BeatQuick => ModeSpec {
                direction: TransitionDirection::Continuous,
                shape: TransitionShape::EqualPowerCrossfade,
                alignment: TransitionAlignment::Beat,
                overlap_target: BEAT_QUICK_OVERLAP_SECS,
                min_overlap: MIN_BEAT_QUICK_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: SMOOTH_SHORT_OVERLAP_SECS,
            },
            Self::BeatPhrase => ModeSpec {
                direction: TransitionDirection::Continuous,
                shape: TransitionShape::EqualPowerCrossfade,
                alignment: TransitionAlignment::Phrase,
                overlap_target: PHRASE_OVERLAP_SECS,
                min_overlap: PHRASE_MIN_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: PHRASE_ARM_WINDOW_SECS,
            },
            Self::BeatPhraseQuick => ModeSpec {
                direction: TransitionDirection::Continuous,
                shape: TransitionShape::EqualPowerCrossfade,
                alignment: TransitionAlignment::Downbeat,
                overlap_target: PHRASE_QUICK_OVERLAP_SECS,
                min_overlap: PHRASE_QUICK_MIN_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: PHRASE_QUICK_ARM_WINDOW_SECS,
            },
            Self::Filter => ModeSpec {
                direction: TransitionDirection::Finish,
                shape: TransitionShape::FilterHandoff,
                alignment: TransitionAlignment::StrongEntry,
                overlap_target: SMOOTH_OVERLAP_SECS,
                min_overlap: MIN_SMOOTH_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: SMOOTH_OVERLAP_SECS,
            },
            Self::FilterFast => ModeSpec {
                direction: TransitionDirection::Finish,
                shape: TransitionShape::FilterHandoff,
                alignment: TransitionAlignment::StrongEntry,
                overlap_target: FILTER_FAST_TOTAL_SECS,
                min_overlap: 0.5,
                sequential_fade_secs: None,
                arm_window_secs: FILTER_FAST_TOTAL_SECS,
            },
            Self::FilterLight => ModeSpec {
                direction: TransitionDirection::Finish,
                shape: TransitionShape::FilterHandoff,
                alignment: TransitionAlignment::StrongEntry,
                overlap_target: FILTER_LIGHT_TOTAL_SECS,
                min_overlap: MIN_SMOOTH_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: FILTER_LIGHT_TOTAL_SECS,
            },
            Self::CutBeat => ModeSpec {
                direction: TransitionDirection::Continuous,
                shape: TransitionShape::EqualPowerCrossfade,
                alignment: TransitionAlignment::CutBeat,
                overlap_target: CUT_BEAT_OVERLAP_SECS,
                min_overlap: MIN_CUT_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: SMOOTH_SHORT_OVERLAP_SECS,
            },
            Self::CutSweep => ModeSpec {
                direction: TransitionDirection::Finish,
                shape: TransitionShape::FilterHandoff,
                alignment: TransitionAlignment::CutSweep,
                overlap_target: CUT_SWEEP_TOTAL_SECS,
                min_overlap: CUT_SWEEP_MIN_OVERLAP_SECS,
                sequential_fade_secs: None,
                arm_window_secs: CUT_SWEEP_ARM_WINDOW_SECS,
            },
        }
    }
}

/// 过渡的两条主线：平顺收束（先结束再进入）/ 连续混音（不允许静默断层）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TransitionDirection {
    Finish,
    Continuous,
}

impl TransitionDirection {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Finish => "finish",
            Self::Continuous => "continuous",
        }
    }
}

/// 过渡的执行形状：顺序交接、等功率双轨叠合、低通扫频交接。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TransitionShape {
    SequentialHandoff,
    EqualPowerCrossfade,
    FilterHandoff,
}

impl TransitionShape {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::SequentialHandoff => "sequential_handoff",
            Self::EqualPowerCrossfade => "equal_power_crossfade",
            Self::FilterHandoff => "filter_handoff",
        }
    }
}

/// 过渡起点的对齐方式；决定需要哪首曲目的节拍/强起音分析以及等待目标。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TransitionAlignment {
    Tail,
    /// 1-4 长融：曲尾目标重叠点附近的小节/拍点起融，下一首从乐句/拍点进入。
    LongBlend,
    Beat,
    Phrase,
    Downbeat,
    CutBeat,
    CutSweep,
    StrongEntry,
}

/// 单个档位的声明式规格，统一驱动规划、等待与执行器选择。
#[derive(Debug, Clone, Copy)]
pub(crate) struct ModeSpec {
    pub direction: TransitionDirection,
    pub shape: TransitionShape,
    pub alignment: TransitionAlignment,
    pub overlap_target: f64,
    pub min_overlap: f64,
    pub sequential_fade_secs: Option<f64>,
    pub arm_window_secs: f64,
}

impl ModeSpec {
    pub(crate) fn uses_current_beat_grid(self) -> bool {
        matches!(
            self.alignment,
            TransitionAlignment::LongBlend
                | TransitionAlignment::Beat
                | TransitionAlignment::Phrase
                | TransitionAlignment::Downbeat
                | TransitionAlignment::CutBeat
                | TransitionAlignment::CutSweep
        )
    }
}

/// 1-1 柔滑渐变的目标重叠时长（秒）。
pub const SMOOTH_OVERLAP_SECS: f64 = 8.0;
/// 1-2 短叠柔滑的目标重叠时长（秒）。
pub const SMOOTH_SHORT_OVERLAP_SECS: f64 = 4.0;
/// 1-3 自然收尾的目标重叠时长（秒）。
pub const SMOOTH_NATURAL_OVERLAP_SECS: f64 = 1.5;
/// 1-4 长融的目标重叠时长（秒）。
pub const SMOOTH_LONG_OVERLAP_SECS: f64 = 12.0;
/// 1-4 长融需提前覆盖一个 70 BPM 小节周期（约 3.4s）来找曲尾目标点附近的小节/拍点，
/// 再加少量分析与调度余量，避免临近曲尾才启动而错过最后一个合适边界。
const SMOOTH_LONG_ARM_WINDOW_SECS: f64 = 16.0;
/// 1-4 长融在曲速差导致相位漂移超限时，仍保留为长融的最小相位安全重叠；
/// 低于该窗口则降级到 2-2 强拍快接，而不是把 1-4 无声地变成 1 秒短叠。
const SMOOTH_LONG_MIN_COMPAT_OVERLAP_SECS: f64 = 3.0;
/// 1-1/1-2/1-3 采用“先收束、后进入”的顺序交接：旧曲先平滑淡出到静音，下一首再从曲首进入，
/// 不再做长时间全频等功率重叠，避免两首歌人声与前奏互叠并保留原曲结束感。
const SMOOTH_STANDARD_HANDOFF_SECS: f64 = 2.4;
const SMOOTH_SHORT_HANDOFF_SECS: f64 = 1.4;
const SMOOTH_NATURAL_HANDOFF_SECS: f64 = 0.7;
/// 顺序交接极晚启动时的最小淡出时长（秒）。
const MIN_SMOOTH_HANDOFF_SECS: f64 = 0.2;
/// 2-2 强拍快接的目标重叠时长（秒）。
pub const BEAT_QUICK_OVERLAP_SECS: f64 = 3.0;
/// 2-3 乐句长混的目标重叠时长（秒）。
pub const PHRASE_OVERLAP_SECS: f64 = 8.0;
/// 2-4 乐句快接的目标重叠时长（秒）。
pub const PHRASE_QUICK_OVERLAP_SECS: f64 = 3.0;
/// 乐句/小节档位等待最后边界时至少保留的可听重叠（秒），避免边界太贴曲尾。
const PHRASE_MIN_OVERLAP_SECS: f64 = 1.0;
const PHRASE_QUICK_MIN_OVERLAP_SECS: f64 = 2.0;
/// 提前启动控制器的窗口：需覆盖四小节乐句周期（70 BPM 约 13.7s）加分析余量。
const PHRASE_ARM_WINDOW_SECS: f64 = 24.0;
const PHRASE_QUICK_ARM_WINDOW_SECS: f64 = 8.0;
/// 4-1 强拍直切的目标交叉时长（秒）。
pub const CUT_BEAT_OVERLAP_SECS: f64 = 0.3;
/// 4-2 短扫切：曲尾拍点前低通扫频 + 淡出总时长约 1.5 秒（扫频 1.2s + 淡出 0.3s）。
pub const CUT_SWEEP_TOTAL_SECS: f64 = 1.5;
const CUT_SWEEP_FLOOR_HZ: f64 = 720.0;
const CUT_SWEEP_RES_START: f64 = 0.08;
const CUT_SWEEP_RES_END: f64 = 0.32;
const CUT_SWEEP_MIN_OVERLAP_SECS: f64 = 0.6;
const CUT_SWEEP_ARM_WINDOW_SECS: f64 = 3.0;
/// 普通柔滑/回退路径的最小重叠时长（秒）。
const MIN_SMOOTH_OVERLAP_SECS: f64 = 1.0;
/// 自然收尾档位在极短剩余下的最小微叠时长（秒）。
const MIN_SMOOTH_NATURAL_OVERLAP_SECS: f64 = 0.25;
/// 强拍直切允许压缩到的最小交叉时长（秒），极晚启动时仍可完成微淡入。
const MIN_CUT_OVERLAP_SECS: f64 = 0.08;
/// 进度循环提前启动控制器的余量（秒）。
const ARM_LEAD_MARGIN_SECS: f64 = 0.35;
const TICK: Duration = Duration::from_millis(16);
/// 2-1 贴拍融合：剩余不足 4 秒时不再等待下一个拍点，避免过渡过短。
const MIN_BEAT_OVERLAP_SECS: f64 = 4.0;
/// 2-2 强拍快接：剩余不足 2 秒时不再等待下一个拍点。
const MIN_BEAT_QUICK_OVERLAP_SECS: f64 = 2.0;
/// 节拍融合：过渡结束后恢复原速的渐变时长（毫秒）。
/// 约一小节（120 BPM 下 4 拍 = 2s），采用缓入缓出，避免 600ms 线性变速产生明显的“拉回原速”音高滑移。
const RATE_RESTORE_MS: u64 = 2400;
/// 分析缓存上限，按最近最少使用淘汰（覆盖当前曲、下一首与最近切歌历史）。
const ANALYSIS_CACHE_CAP: usize = 24;
/// 同时进行的后台解码分析任务上限，避免用户连续切歌时多个 45s 音频分析争抢 CPU 影响播放。
const ANALYSIS_MAX_CONCURRENCY: usize = 2;
/// 整库后台预热进度事件名（Pro 构建；前端据此更新后台预热门控状态）。
pub const AUTOMIX_PREWARM_PROGRESS_EVENT: &str = "automix_prewarm_progress";

/// 整库后台预热分析任务状态。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PrewarmStatus {
    Idle,
    Running,
    Completed,
    Cancelled,
}

/// 整库后台预热分析进度快照；事件与状态查询返回同一结构。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoMixPrewarmProgress {
    pub status: PrewarmStatus,
    pub run_id: u64,
    pub total: usize,
    /// 已处理数（含跳过缓存、分析成功与失败），等于 analyzed + cached + failed。
    pub processed: usize,
    /// 本次任务中新完成并写入索引的曲目数。
    pub analyzed: usize,
    /// 已有有效索引、无需重新分析的曲目数。
    pub cached: usize,
    /// 解码/分析失败的曲目数。
    pub failed: usize,
}

impl AutoMixPrewarmProgress {
    fn idle() -> Self {
        Self {
            status: PrewarmStatus::Idle,
            run_id: 0,
            total: 0,
            processed: 0,
            analyzed: 0,
            cached: 0,
            failed: 0,
        }
    }

    fn running(total: usize, run_id: u64) -> Self {
        Self {
            status: PrewarmStatus::Running,
            run_id,
            total,
            ..Self::idle()
        }
    }

    fn record(&mut self, outcome: PrewarmOutcome) {
        self.processed += 1;
        match outcome {
            PrewarmOutcome::Analyzed => self.analyzed += 1,
            PrewarmOutcome::Cached => self.cached += 1,
            PrewarmOutcome::Failed => self.failed += 1,
        }
    }
}

#[derive(Debug, Clone, Copy)]
enum PrewarmOutcome {
    Analyzed,
    Cached,
    Failed,
}

/// 去空、保序去重，避免前端曲库刷新或重复路径导致同一首被并行预热。
fn normalize_prewarm_paths(paths: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::with_capacity(paths.len());
    paths
        .into_iter()
        .filter(|path| !path.is_empty() && seen.insert(path.clone()))
        .collect()
}

fn emit_prewarm_progress(app_handle: Option<&AppHandle>, progress: &AutoMixPrewarmProgress) {
    if let Some(app_handle) = app_handle {
        let _ = app_handle.emit(AUTOMIX_PREWARM_PROGRESS_EVENT, progress);
    }
}

/// 滤波冲切：打开状态截止频率与 3-1 扫频终点频率（Hz）。
pub const FILTER_OPEN_HZ: f64 = 20_000.0;
/// 3-1 标准滤波截止下限提高到 520Hz，避免扫到过低频段产生电话音/闷堵。
pub const FILTER_CLOSED_HZ: f64 = 520.0;
/// 3-1 标准滤波：曲尾先做低通扫频，再在低通中把旧曲淡出到静音，扫频 1.2–6 秒、交接 0.4–1.4 秒。
const FILTER_DROP_REMAINING_SECS: f64 = 2.0;
const FILTER_SWEEP_MIN_SECS: f64 = 1.2;
const FILTER_SWEEP_MAX_SECS: f64 = 6.0;
const FILTER_HANDOFF_MIN_SECS: f64 = 0.4;
const FILTER_HANDOFF_MAX_SECS: f64 = 1.4;
const FILTER_RES_START: f64 = 0.08;
/// 共振上限从 0.72 降到 0.32，去掉电吉他/电话音式的音色染色。
const FILTER_RES_END: f64 = 0.32;
/// 3-2 快速滤波：总交接约 2.4 秒，扫频更短、截止频率与共振更克制，减少过度闷堵。
const FILTER_FAST_TOTAL_SECS: f64 = 2.4;
const FILTER_FAST_CUTOFF_FLOOR_HZ: f64 = 700.0;
const FILTER_FAST_RES_START: f64 = 0.08;
const FILTER_FAST_RES_END: f64 = 0.36;
const FILTER_FAST_HANDOFF_MIN_SECS: f64 = 0.4;
const FILTER_FAST_HANDOFF_MAX_SECS: f64 = 0.8;
/// 3-3 轻量长扫：总交接约 12 秒，更早开始浅低通缓慢收紧，降低共振并保持更长交接。
const FILTER_LIGHT_TOTAL_SECS: f64 = 12.0;
const FILTER_LIGHT_CUTOFF_FLOOR_HZ: f64 = 560.0;
const FILTER_LIGHT_RES_START: f64 = 0.06;
const FILTER_LIGHT_RES_END: f64 = 0.30;
const FILTER_LIGHT_HANDOFF_MIN_SECS: f64 = 1.8;
const FILTER_LIGHT_HANDOFF_MAX_SECS: f64 = 2.4;
/// 滤波交接阶段的最小淡入时长（秒）；交接本身 0.4–1.4 秒，极短下一首时仍保留 0.25 秒。
const MIN_FILTER_HANDOFF_SECS: f64 = 0.25;

/// 滤波家族各档位的扫频/交接与音色参数。
#[derive(Debug, Clone, Copy)]
pub(crate) struct FilterTuning {
    mode: AutoMixMode,
    /// 等待与总重叠上限（秒）。
    pub(crate) total_secs: f64,
    /// 极晚启动时至少保留的扫频 + 交接总时长（秒）。
    pub(crate) min_overlap_secs: f64,
    /// 扫频终点截止频率（Hz）。
    cutoff_floor_hz: f64,
    resonance_start: f64,
    resonance_end: f64,
}

impl FilterTuning {
    #[cfg(test)]
    pub(crate) fn cutoff_floor_hz(&self) -> f64 {
        self.cutoff_floor_hz
    }

    fn for_mode(mode: AutoMixMode) -> Option<Self> {
        match mode {
            AutoMixMode::Filter => Some(Self {
                mode,
                total_secs: SMOOTH_OVERLAP_SECS,
                min_overlap_secs: MIN_SMOOTH_OVERLAP_SECS,
                cutoff_floor_hz: FILTER_CLOSED_HZ,
                resonance_start: FILTER_RES_START,
                resonance_end: FILTER_RES_END,
            }),
            AutoMixMode::FilterFast => Some(Self {
                mode,
                total_secs: FILTER_FAST_TOTAL_SECS,
                min_overlap_secs: 0.5,
                cutoff_floor_hz: FILTER_FAST_CUTOFF_FLOOR_HZ,
                resonance_start: FILTER_FAST_RES_START,
                resonance_end: FILTER_FAST_RES_END,
            }),
            AutoMixMode::FilterLight => Some(Self {
                mode,
                total_secs: FILTER_LIGHT_TOTAL_SECS,
                min_overlap_secs: MIN_SMOOTH_OVERLAP_SECS,
                cutoff_floor_hz: FILTER_LIGHT_CUTOFF_FLOOR_HZ,
                resonance_start: FILTER_LIGHT_RES_START,
                resonance_end: FILTER_LIGHT_RES_END,
            }),
            AutoMixMode::CutSweep => Some(Self {
                mode,
                total_secs: CUT_SWEEP_TOTAL_SECS,
                min_overlap_secs: CUT_SWEEP_MIN_OVERLAP_SECS,
                cutoff_floor_hz: CUT_SWEEP_FLOOR_HZ,
                resonance_start: CUT_SWEEP_RES_START,
                resonance_end: CUT_SWEEP_RES_END,
            }),
            _ => None,
        }
    }

    pub(crate) fn phases(&self, total_overlap: f64) -> (f64, f64) {
        if self.mode == AutoMixMode::FilterFast {
            filter_fast_phases(total_overlap)
        } else if self.mode == AutoMixMode::FilterLight {
            filter_light_phases(total_overlap)
        } else if self.mode == AutoMixMode::CutSweep {
            cut_sweep_phases(total_overlap)
        } else {
            filter_phases(total_overlap)
        }
    }
}

/// 过渡期响度匹配的最大修正幅度（dB），避免把过轻/过响的曲首拉得失真。
const LOUDNESS_MATCH_MAX_DB: f64 = 6.0;
/// 响度匹配修正保持到过渡进度 60%，随后在余下 40% 平滑归零，收尾时下一首回到正常增益。
const MATCH_HOLD_UNTIL: f64 = 0.6;
/// 顺序交接/滤波交接干声入场时的响度对齐预增益释放时长（秒）：
/// 只在下一首明显更响时于入场瞬间压低，再平滑恢复到正常增益，避免干声进入时突然跳响。
const DRY_ENTRY_MATCH_RELEASE_SECS: f64 = 2.5;

/// 两首曲目过渡时的响度与峰值材料（曲尾 A + 曲首 B）。
#[derive(Debug, Clone, Copy)]
pub(crate) struct TransitionLoudness {
    tail: LoudnessProfile,
    head: LoudnessProfile,
}

impl TransitionLoudness {
    pub(crate) fn new(tail: LoudnessProfile, head: LoudnessProfile) -> Option<Self> {
        (tail.is_valid() && head.is_valid()).then_some(Self { tail, head })
    }
}

/// 一次过渡实际采用的响度匹配和人声频段衰减参数。
#[derive(Debug, Clone, Copy)]
pub(crate) struct TransitionMix {
    pub(crate) match_db: f64,
    /// 旧曲人声频段（约 1–4 kHz）自适应最大衰减，dB（≤0）。
    pub(crate) vocal_duck_db: f64,
}

impl TransitionMix {
    fn from_profiles(loudness: TransitionLoudness, gain_a_db: f64, gain_b_db: f64) -> Self {
        Self {
            match_db: loudness_match_db(loudness.tail, loudness.head, gain_a_db, gain_b_db),
            vocal_duck_db: adaptive_vocal_duck_db(
                loudness.tail,
                loudness.head,
                gain_a_db,
                gain_b_db,
            ),
        }
    }
}

/// 过渡匹配采用的响度电平（线性幅度）：优先 ITU-R BS.1770 K 加权感知 RMS，
/// 旧分析或 K 加权不可用时回退到未加权 RMS，保证缓存/测试数据兼容。
pub(crate) fn loudness_match_level(profile: &LoudnessProfile) -> f64 {
    if profile.perceptual_rms.is_finite() && profile.perceptual_rms > 0.0 {
        profile.perceptual_rms as f64
    } else {
        profile.rms as f64
    }
}

/// 计算当前曲尾与下一首曲首的响度差（dB，已计入两首曲目的 ReplayGain，限制在 ±6 dB）：
/// 正值表示当前曲更响、过渡时压低当前曲；负值表示下一首更响、过渡时压低下一首。
/// 只做衰减不做提升，避免把安静但峰值高的曲目推过满刻度。
pub(crate) fn loudness_match_db(
    tail: LoudnessProfile,
    head: LoudnessProfile,
    gain_a_db: f64,
    gain_b_db: f64,
) -> f64 {
    if !tail.is_valid() || !head.is_valid() {
        return 0.0;
    }
    let gain_a = crate::replay_gain::clamp_gain_db(gain_a_db);
    let gain_b = crate::replay_gain::clamp_gain_db(gain_b_db);
    let a_db = 20.0 * loudness_match_level(&tail).log10() + gain_a;
    let b_db = 20.0 * loudness_match_level(&head).log10() + gain_b;
    (a_db - b_db).clamp(-LOUDNESS_MATCH_MAX_DB, LOUDNESS_MATCH_MAX_DB)
}

/// 干声交接（旧曲已淡出到静音或低通收尾后再进入下一首）的入场响度预增益：
/// 只有下一首更响（`loudness_match_db` 为负）时才在入场瞬间压到旧曲尾响度，
/// 旧曲更响时不反向提升下一首，继续遵守“只衰减较响一轨、不做提升”的响度匹配口径。
pub(crate) fn dry_entry_match_db(match_db: f64) -> f64 {
    if !match_db.is_finite() {
        return 0.0;
    }
    match_db.clamp(-LOUDNESS_MATCH_MAX_DB, 0.0)
}

/// 干声入场响度预增益的平滑释放曲线：t=0 保持完整预增益，t>=release_secs 线性归零，
/// 用 smoothstep 保证起点和终点斜率为 0，避免入场或回到正常增益时出现台阶。
pub(crate) fn dry_entry_match_release_db(
    entry_db: f64,
    elapsed_secs: f64,
    release_secs: f64,
) -> f64 {
    if !entry_db.is_finite() || entry_db >= 0.0 {
        return 0.0;
    }
    if !elapsed_secs.is_finite() || elapsed_secs <= 0.0 {
        return entry_db;
    }
    if !release_secs.is_finite() || release_secs <= 0.0 {
        return 0.0;
    }
    let t = (elapsed_secs / release_secs).clamp(0.0, 1.0);
    let eased = t * t * (3.0 - 2.0 * t);
    entry_db * (1.0 - eased)
}

/// 响度匹配权重：前 60% 保持完整修正，后 40% 用 smoothstep 平滑归零。
fn loudness_match_weight(progress: f64) -> f64 {
    let p = progress.clamp(0.0, 1.0);
    if p <= MATCH_HOLD_UNTIL {
        return 1.0;
    }
    let t = ((p - MATCH_HOLD_UNTIL) / (1.0 - MATCH_HOLD_UNTIL)).clamp(0.0, 1.0);
    1.0 - t * t * (3.0 - 2.0 * t)
}

/// 当前曲被压低时的渐入权重：前 15% 过渡用 smoothstep 从 0 拉到 1，避免过渡起点突然降音量。
fn current_attenuation_weight(progress: f64) -> f64 {
    let t = (progress.clamp(0.0, 1.0) / 0.15).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// 过渡期两轨的额外增益（dB）：
/// - 响度匹配只衰减较响的一轨：当前曲更响时随过渡起点渐入压低当前曲；下一首更响时
///   在前 60% 压低下一首，再用 smoothstep 归零，收尾回到正常增益；
/// - 不再按两轨峰值之和做静态共同衰减（会在等功率交叉中点制造约 3 dB 响度凹陷）；
///   过渡期的峰值余量由 Kira 主轨样本级前瞻限幅器处理，只在混合峰值超过上限时平滑压低。
pub(crate) fn transition_extra_db(
    progress: f64,
    _gain_a_db: f64,
    _gain_b_db: f64,
    mix: Option<TransitionMix>,
    _volume: f32,
) -> (f64, f64) {
    let Some(mix) = mix else {
        return (0.0, 0.0);
    };
    let p = progress.clamp(0.0, 1.0);
    if p >= 1.0 {
        return (0.0, 0.0);
    }
    let (match_a_db, match_b_db) = if mix.match_db > 0.0 {
        (-mix.match_db * current_attenuation_weight(p), 0.0)
    } else {
        (0.0, mix.match_db * loudness_match_weight(p))
    };
    (match_a_db, match_b_db)
}

/// 等功率交叉淡化曲线：A 出、B 入，满足 gain_a² + gain_b² = 1。
pub(crate) fn equal_power_gains(progress: f64) -> (f32, f32) {
    let x = progress.clamp(0.0, 1.0);
    let angle = x * std::f64::consts::FRAC_PI_2;
    (angle.cos() as f32, angle.sin() as f32)
}

/// 节拍融合等待 A 拍点时提前进入交接的窗口与最小轮询间隔。
const BEAT_WAIT_EARLY_SECS: f64 = 0.006;
const BEAT_WAIT_MIN_SLEEP_SECS: f64 = 0.002;

/// 节拍融合临近目标拍点时按剩余时间缩短轮询间隔，避免固定 16ms 轮询造成拍点抖动。
pub(crate) fn beat_wait_sleep(target_secs: f64, position_secs: f64, tick: Duration) -> Duration {
    let remaining = (target_secs - position_secs - BEAT_WAIT_EARLY_SECS).max(0.0);
    let secs = remaining.min(tick.as_secs_f64());
    Duration::from_secs_f64(secs.max(BEAT_WAIT_MIN_SLEEP_SECS))
}

/// 拍点等待阶段退出时的调度采样：目标拍点、退出瞬间旧曲位置与单调时钟时刻。
#[derive(Debug, Clone, Copy)]
struct TransitionScheduleProbe {
    target_position: f64,
    exit_position: f64,
    exit_at: Instant,
}

/// 拍点等待退出到实际发起下一首起播调用的偏差报告（毫秒；负值表示提前）。
#[derive(Debug, Clone, Copy, PartialEq)]
struct TransitionScheduleReport {
    exit_late_ms: f64,
    start_late_ms: f64,
    handoff_latency_ms: f64,
}

fn transition_schedule_probe(
    target_position: f64,
    exit_position: f64,
    exit_at: Instant,
) -> Option<TransitionScheduleProbe> {
    (target_position.is_finite() && exit_position.is_finite() && target_position >= 0.0).then_some(
        TransitionScheduleProbe {
            target_position,
            exit_position,
            exit_at,
        },
    )
}

fn transition_schedule_report(
    probe: &TransitionScheduleProbe,
    start_position: f64,
    start_at: Instant,
) -> Option<TransitionScheduleReport> {
    if !start_position.is_finite() {
        return None;
    }
    Some(TransitionScheduleReport {
        exit_late_ms: (probe.exit_position - probe.target_position) * 1000.0,
        start_late_ms: (start_position - probe.target_position) * 1000.0,
        handoff_latency_ms: start_at
            .saturating_duration_since(probe.exit_at)
            .as_secs_f64()
            * 1000.0,
    })
}

/// 拍点调度采样滚动窗口容量与汇总打印间隔（每 N 次有拍点目标的过渡打印一次 p50/p95）。
const SCHEDULE_TIMING_SAMPLE_CAP: usize = 256;
const SCHEDULE_TIMING_SUMMARY_EVERY: u64 = 16;

#[derive(Debug, Default)]
struct ScheduleTimingStats {
    samples: Vec<f64>,
    total: u64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct ScheduleTimingSummary {
    window_samples: usize,
    total: u64,
    p50_ms: f64,
    p95_ms: f64,
    min_ms: f64,
    max_ms: f64,
}

impl ScheduleTimingStats {
    fn record(&mut self, start_late_ms: f64) -> Option<ScheduleTimingSummary> {
        if !start_late_ms.is_finite() {
            return None;
        }
        self.total += 1;
        self.samples.push(start_late_ms);
        if self.samples.len() > SCHEDULE_TIMING_SAMPLE_CAP {
            let excess = self.samples.len() - SCHEDULE_TIMING_SAMPLE_CAP;
            self.samples.drain(0..excess);
        }
        if !self.total.is_multiple_of(SCHEDULE_TIMING_SUMMARY_EVERY) {
            return None;
        }
        self.summary()
    }

    fn summary(&self) -> Option<ScheduleTimingSummary> {
        if self.samples.is_empty() {
            return None;
        }
        let mut sorted = self.samples.clone();
        sorted.sort_by(|a, b| a.total_cmp(b));
        let len = sorted.len();
        let p50 = schedule_percentile(&sorted, 0.50)?;
        let p95 = schedule_percentile(&sorted, 0.95)?;
        Some(ScheduleTimingSummary {
            window_samples: len,
            total: self.total,
            p50_ms: p50,
            p95_ms: p95,
            min_ms: sorted[0],
            max_ms: sorted[len - 1],
        })
    }
}

fn schedule_percentile(sorted: &[f64], p: f64) -> Option<f64> {
    if sorted.is_empty() || !p.is_finite() || !(0.0..=1.0).contains(&p) {
        return None;
    }
    let rank = (p * (sorted.len() - 1) as f64).round() as usize;
    sorted.get(rank).copied()
}

/// 过渡的实际重叠时长：目标时长与当前剩余时长取较小值，并至少保留 `min_secs`。
pub(crate) fn effective_overlap_secs_min(
    remaining_secs: f64,
    desired_secs: f64,
    min_secs: f64,
) -> f64 {
    let min = min_secs.max(0.02);
    remaining_secs.clamp(min, desired_secs.max(min))
}

/// 过渡实际重叠还需不超过下一首入场后的剩余时长，避免短曲在交叉淡化尚未完成时结束；
/// 下限按 `min_secs`（普通路径 0.25 秒）保留淡入。
pub(crate) fn effective_overlap_with_next_min(
    remaining_secs: f64,
    desired_secs: f64,
    next_remaining_secs: Option<f64>,
    min_secs: f64,
) -> f64 {
    let overlap = effective_overlap_secs_min(remaining_secs, desired_secs, min_secs);
    let min = min_secs.max(0.02);
    // 下一首剩余时长下限沿用 0.25 秒；直切/微叠等更短档位按自身最小重叠收紧，避免淡入超过下一首长度。
    let next_floor = min.min(0.25);
    match next_remaining_secs.filter(|secs| secs.is_finite()) {
        Some(next_remaining) => {
            let upper = SMOOTH_OVERLAP_SECS.max(desired_secs.max(min));
            overlap.min(next_remaining.clamp(next_floor, upper))
        }
        None => overlap,
    }
}

#[cfg_attr(not(test), allow(dead_code))]
/// 普通柔滑/回退路径的下一首剩余时长限制（保持原有 1 秒下限）。
pub(crate) fn effective_overlap_with_next(
    remaining_secs: f64,
    desired_secs: f64,
    next_remaining_secs: Option<f64>,
) -> f64 {
    effective_overlap_with_next_min(
        remaining_secs,
        desired_secs,
        next_remaining_secs,
        MIN_SMOOTH_OVERLAP_SECS,
    )
}

/// 扣除文件末尾静音后的可听剩余时长（秒）；尾静音数据缺失或非法时退回按文件末尾计算。
pub(crate) fn audible_remaining_secs(remaining_secs: f64, trailing_silence_secs: f64) -> f64 {
    let trailing = if trailing_silence_secs.is_finite() {
        trailing_silence_secs.max(0.0)
    } else {
        0.0
    };
    remaining_secs - trailing
}

/// 滤波冲切扫频曲线：从 20kHz 指数下降到指定终点频率。
pub(crate) fn filter_sweep_cutoff_to(progress: f64, floor_hz: f64) -> f64 {
    let x = progress.clamp(0.0, 1.0);
    let floor = if floor_hz.is_finite() {
        floor_hz.clamp(20.0, FILTER_OPEN_HZ)
    } else {
        FILTER_CLOSED_HZ
    };
    FILTER_OPEN_HZ * (floor / FILTER_OPEN_HZ).powf(x)
}

#[cfg_attr(not(test), allow(dead_code))]
/// 3-1 标准滤波扫频曲线：从 20kHz 指数下降到 520Hz。
pub(crate) fn filter_sweep_cutoff(progress: f64) -> f64 {
    filter_sweep_cutoff_to(progress, FILTER_CLOSED_HZ)
}

/// 3-1 标准滤波的两个阶段时长（秒）：先扫频收紧，再快速交接。
/// 返回值满足 `sweep + handoff <= total_overlap`。
pub(crate) fn filter_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.4);
    if total <= 1.6 {
        return (total * 0.5, total * 0.5);
    }
    let sweep =
        (total - FILTER_DROP_REMAINING_SECS).clamp(FILTER_SWEEP_MIN_SECS, FILTER_SWEEP_MAX_SECS);
    let handoff = (total - sweep).clamp(FILTER_HANDOFF_MIN_SECS, FILTER_HANDOFF_MAX_SECS);
    (sweep, handoff)
}

/// 3-2 快速滤波的两个阶段时长（秒）：短扫频 + 短交接，总时长基本等于 `total_overlap`。
pub(crate) fn filter_fast_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.4);
    if total <= 0.8 {
        return (total * 0.5, total * 0.5);
    }
    let handoff = (total * 0.32).clamp(FILTER_FAST_HANDOFF_MIN_SECS, FILTER_FAST_HANDOFF_MAX_SECS);
    let sweep = (total - handoff).max(0.05);
    (sweep, (total - sweep).max(0.0))
}

/// 4-2 短扫切的两个阶段时长（秒）：大部分时间做短低通扫频，末段短淡出收掉旧曲。
pub(crate) fn cut_sweep_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.3);
    if total <= 0.6 {
        return (total * 0.5, total * 0.5);
    }
    let fade = (total * 0.2).clamp(0.15, 0.4);
    let sweep = (total - fade).max(0.05);
    (sweep, (total - sweep).max(0.0))
}

/// 滤波交接阶段的旧曲淡出增益：raised-cosine 从 1 平滑降到 0，保持低通湿声直至完全静音。
pub(crate) fn filter_handoff_gain(progress: f64) -> f64 {
    let p = progress.clamp(0.0, 1.0);
    0.5 * (1.0 + (std::f64::consts::PI * p).cos())
}

/// 滤波交接短重叠上限（秒）：离线渲染 harness 实测 0.5s 可把 Filter 3-1 能量谷中位从
/// -89.9dB 抬到 +0.9dB，16/19 对达到 ≥ -12dB。
const FILTER_HANDOFF_OVERLAP_MAX_SECS: f64 = 0.5;
/// 短重叠最多占交接淡出时长的比例，避免快速档 3-2 的 0.4–0.8s 交接被重叠占满。
const FILTER_HANDOFF_OVERLAP_FRACTION: f64 = 0.5;
/// 小于该值的重叠视为无意义，直接走原顺序交接。
const FILTER_HANDOFF_OVERLAP_MIN_SECS: f64 = 0.05;

/// 滤波交接的短重叠时长（秒）：新曲保持 `start_offset_b` 不变，在旧曲淡出结束前提前进入
/// 并以同长 raised-cosine 淡入（强起音相应提前）。4-2 短扫切仍需严格对齐拍点，不参与短重叠。
pub(crate) fn filter_handoff_overlap_secs(mode: AutoMixMode, handoff_secs: f64) -> f64 {
    if mode == AutoMixMode::CutSweep || !handoff_secs.is_finite() || handoff_secs <= 0.0 {
        return 0.0;
    }
    (handoff_secs * FILTER_HANDOFF_OVERLAP_FRACTION).clamp(0.0, FILTER_HANDOFF_OVERLAP_MAX_SECS)
}

/// 新曲在短重叠期内的入场增益：从静默按 raised-cosine 平滑升到目标音量。
pub(crate) fn filter_overlap_entry_gain(progress: f64) -> f64 {
    let p = progress.clamp(0.0, 1.0);
    0.5 * (1.0 - (std::f64::consts::PI * p).cos())
}

/// 3-3 轻量长扫的两个阶段时长（秒）：长扫频占大部分窗口，保留 1.8–2.4 秒较长交接。
pub(crate) fn filter_light_phases(total_overlap: f64) -> (f64, f64) {
    let total = total_overlap.max(0.4);
    if total <= 4.8 {
        return (total * 0.55, total * 0.45);
    }
    let handoff =
        (total * 0.22).clamp(FILTER_LIGHT_HANDOFF_MIN_SECS, FILTER_LIGHT_HANDOFF_MAX_SECS);
    let sweep = (total - handoff).max(0.05);
    (sweep, (total - sweep).max(0.0))
}

/// 连续等功率叠合期间，旧曲人声频段（约 1–4 kHz，中心 2.2 kHz 钟形均衡）的默认最大衰减量：
/// 缺少人声频段分析时退回该值，只让旧曲人声略低，不静音、不做人声分离。
pub(crate) const VOCAL_DUCK_MAX_DB: f64 = -5.0;
/// 自适应人声衰减的幅度范围：无论新曲前奏多强，旧曲人声仍至少让出约 2 dB；
/// 当新曲前奏在 1–4 kHz 明显弱于旧曲时最多压到 -8 dB，避免把旧曲人声压没。
pub(crate) const VOCAL_DUCK_FLOOR_DB: f64 = -2.0;
pub(crate) const VOCAL_DUCK_CEILING_DB: f64 = -8.0;
/// 自适应目标：旧曲衰减后，其人声频段应比新曲曲首人声频段低约 2.5 dB。
pub(crate) const VOCAL_DUCK_TARGET_MARGIN_DB: f64 = 2.5;

/// 根据当前曲尾与下一首曲首的 1–4 kHz 频段能量，计算旧曲人声频段的自适应最大衰减（dB，≤0）。
/// 目标不是固定 -5 dB，而是让旧曲人声频段比新曲前奏低约 2.5 dB：
/// 新曲前奏越弱（人声/中高频越少），旧曲人声压得越深；新曲本身更响时只保留轻微让位。
/// 频段分析缺失或异常时退回默认 -5 dB。
pub(crate) fn adaptive_vocal_duck_db(
    tail: LoudnessProfile,
    head: LoudnessProfile,
    gain_a_db: f64,
    gain_b_db: f64,
) -> f64 {
    const MIN_VOCAL_RMS: f32 = 1e-5;
    if !tail.is_valid()
        || !head.is_valid()
        || !tail.vocal_rms.is_finite()
        || !head.vocal_rms.is_finite()
        || tail.vocal_rms < MIN_VOCAL_RMS
        || head.vocal_rms < MIN_VOCAL_RMS
    {
        return VOCAL_DUCK_MAX_DB;
    }
    let gain_a = crate::replay_gain::clamp_gain_db(gain_a_db);
    let gain_b = crate::replay_gain::clamp_gain_db(gain_b_db);
    let a_vocal_db = 20.0 * (tail.vocal_rms as f64).log10() + gain_a;
    let b_vocal_db = 20.0 * (head.vocal_rms as f64).log10() + gain_b;
    let target = -(a_vocal_db - b_vocal_db + VOCAL_DUCK_TARGET_MARGIN_DB);
    target.clamp(VOCAL_DUCK_CEILING_DB, VOCAL_DUCK_FLOOR_DB)
}

/// 旧曲人声频段衰减包络：进入叠合前 25% 平滑压低，中段保持，最后 25% 平滑释放。
/// `max_db` 为本次过渡自适应得到的最大衰减（≤0）；返回 dB（≤0）。
/// 顺序交接与滤波交接不调用（没有双轨人声互叠）。
pub(crate) fn vocal_duck_gain_db_with_max(progress: f64, max_db: f64) -> f64 {
    fn smoothstep(edge0: f64, edge1: f64, x: f64) -> f64 {
        let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    }
    let p = progress.clamp(0.0, 1.0);
    let max_db = if max_db.is_finite() {
        max_db.clamp(VOCAL_DUCK_CEILING_DB, 0.0)
    } else {
        VOCAL_DUCK_MAX_DB
    };
    let amount = if p < 0.25 {
        smoothstep(0.0, 0.25, p)
    } else if p <= 0.75 {
        1.0
    } else {
        1.0 - smoothstep(0.75, 1.0, p)
    };
    max_db * amount
}

/// 默认幅度的旧曲人声频段衰减包络（兼容既有调用与测试）。
#[cfg(test)]
pub(crate) fn vocal_duck_gain_db(progress: f64) -> f64 {
    vocal_duck_gain_db_with_max(progress, VOCAL_DUCK_MAX_DB)
}

struct OutgoingTrack {
    handle: StreamingSoundHandle<AudioDecoderError>,
    gain_db: f64,
    /// 当前淡出增益系数（0..=1），供过渡中调音量/静音时同步旧曲音量。
    fade: f32,
    /// 过渡期额外增益（响度匹配，dB），供过渡中调音量/静音时同步旧曲音量。
    extra_db: f64,
    generation: u64,
}

struct AutoMixRuntime {
    outgoing: Option<OutgoingTrack>,
    /// 旧曲所在 Deck 索引（0/1）；连续叠合期间只对该 Deck 的人声频段做自动化。
    outgoing_deck: Option<u8>,
    /// 上一次启动失败对应的下一首源路径；同一路径不反复尝试，让 Gapless 兜底。
    failed_source_path: Option<String>,
}

/// 小型 LRU 缓存：读命中会移到队尾，写入超限时淘汰队首（最久未使用）。
struct BoundedCache<V> {
    entries: HashMap<String, V>,
    order: VecDeque<String>,
    cap: usize,
}

impl<V: Clone> BoundedCache<V> {
    fn new(cap: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            cap: cap.max(1),
        }
    }

    fn touch(&mut self, key: &str) {
        if let Some(pos) = self.order.iter().position(|existing| existing == key) {
            if let Some(existing) = self.order.remove(pos) {
                self.order.push_back(existing);
            }
        }
    }

    fn get(&mut self, key: &str) -> Option<V> {
        let value = self.entries.get(key)?.clone();
        self.touch(key);
        Some(value)
    }

    fn contains(&self, key: &str) -> bool {
        self.entries.contains_key(key)
    }

    fn insert(&mut self, key: String, value: V) {
        if self.entries.contains_key(&key) {
            self.touch(&key);
        } else {
            if self.entries.len() >= self.cap {
                if let Some(oldest) = self.order.pop_front() {
                    self.entries.remove(&oldest);
                }
            }
            self.order.push_back(key.clone());
        }
        self.entries.insert(key, value);
    }
}

/// 带 LRU、失败负缓存与同键请求合并的异步分析缓存：
/// - 同键并发请求只有一个真正执行分析，其余等待后直接读缓存；
/// - 失败结果也缓存为 None，避免同一曲目反复触发解码报错；
/// - 通过共享 Semaphore 限制全部分析任务的并发数。
struct CachedAnalysis<V> {
    entries: Mutex<BoundedCache<Option<V>>>,
    inflight: StdMutex<HashMap<String, Arc<Mutex<()>>>>,
}

/// 离开单飞区时移除同键在途标记；用同步锁保证早退/取消路径也能清理。
struct InflightCleanup<'a> {
    inflight: &'a StdMutex<HashMap<String, Arc<Mutex<()>>>>,
    key: &'a str,
    gate: &'a Arc<Mutex<()>>,
}

impl Drop for InflightCleanup<'_> {
    fn drop(&mut self) {
        let mut inflight = self.inflight.lock().unwrap_or_else(|e| e.into_inner());
        if inflight
            .get(self.key)
            .is_some_and(|existing| Arc::ptr_eq(existing, self.gate))
        {
            inflight.remove(self.key);
        }
    }
}

impl<V: Clone> CachedAnalysis<V> {
    fn new(cap: usize) -> Self {
        Self {
            entries: Mutex::new(BoundedCache::new(cap)),
            inflight: StdMutex::new(HashMap::new()),
        }
    }

    async fn contains(&self, key: &str) -> bool {
        self.entries.lock().await.contains(key)
    }

    /// 只读缓存命中（未命中或仍在分析时返回 None，不触发加载）。
    async fn peek(&self, key: &str) -> Option<Option<V>> {
        self.entries.lock().await.get(key)
    }

    async fn get_or_load<F, Fut, C>(
        &self,
        key: &str,
        permits: &Semaphore,
        is_current: C,
        load: F,
    ) -> Option<V>
    where
        F: FnOnce(String) -> Fut,
        Fut: Future<Output = Option<V>>,
        C: Fn() -> bool,
    {
        if key.is_empty() {
            return None;
        }
        if let Some(cached) = self.entries.lock().await.get(key) {
            return cached;
        }
        // 单飞：同键请求共用一把异步锁，后到者拿锁后先复查缓存，避免重复解码同一文件。
        let gate = {
            let mut inflight = self.inflight.lock().unwrap_or_else(|e| e.into_inner());
            inflight
                .entry(key.to_string())
                .or_insert_with(|| Arc::new(Mutex::new(())))
                .clone()
        };
        let _cleanup = InflightCleanup {
            inflight: &self.inflight,
            key,
            gate: &gate,
        };
        let gate_guard = gate.lock().await;
        if let Some(cached) = self.entries.lock().await.get(key) {
            return cached;
        }
        // 预取批次已过期（切歌/切档位）时直接放弃：不占用并发额度，也不写入负缓存。
        if !is_current() {
            return None;
        }
        let _permit = permits.acquire().await.ok()?;
        if !is_current() {
            return None;
        }
        let value = load(key.to_string()).await;
        self.entries
            .lock()
            .await
            .insert(key.to_string(), value.clone());
        drop(gate_guard);
        value
    }
}

/// 跨命令共享的 AutoMix 状态（Arc 内部可变，供进度循环、控制器与播放控制并发访问）。
pub struct AutoMixShared {
    mode: AtomicU8,
    /// 过渡令牌代数：任何取消/切歌/seek/停止都会递增，使旧控制器自行退出。
    generation: AtomicU64,
    /// 0 = idle，1 = armed / running（含过渡期）。
    status: AtomicU8,
    /// 当前主句柄的淡入增益系数（0..=1），供 set_volume 计算实际 dB。
    current_fade_bits: AtomicU32,
    /// 当前主句柄在过渡期的额外增益（dB：响度匹配），供 set_volume 同步。
    current_extra_db_bits: AtomicU64,
    runtime: Mutex<AutoMixRuntime>,
    /// 分析结果持久化数据库；测试/无数据库场景为 None，仅保留进程内索引。
    db: Option<Database>,
    /// 制作人模式 BPM 索引（路径 → 分析 + 文件指纹），首次使用时从 SQLite 懒加载。
    producer_index: Mutex<Option<HashMap<String, IndexedAnalysis>>>,
    analysis_cache: CachedAnalysis<Arc<TrackAnalysis>>,
    /// 当前曲尾段局部节拍网格缓存（含失败缓存，避免反复分析同一曲）。
    tail_beat_cache: CachedAnalysis<BeatGrid>,
    /// 曲首/曲尾响度缓存（含失败缓存）；所有档位都用它做过渡期响度匹配。
    head_loudness_cache: CachedAnalysis<LoudnessProfile>,
    tail_loudness_cache: CachedAnalysis<LoudnessProfile>,
    analysis_permits: Semaphore,
    /// 整库预热任务代数：开始新任务或取消时递增，让旧任务在下一首前自行退出。
    prewarm_epoch: AtomicU64,
    /// 整库预热进度快照；状态查询与事件使用同一份数据。
    prewarm_progress: Mutex<AutoMixPrewarmProgress>,
    /// 预取批次代数：每次准备下一首或切换档位递增，使尚未开始的旧预取任务自动放弃。
    prefetch_epoch: AtomicU64,
    /// Pro 版两条 Deck 的独立低通滤波句柄；常规播放时各自保持纯干声（Mix::DRY），
    /// AutoMix 滤波交接只自动化旧曲所在 Deck。
    deck_filters: StdMutex<Option<[DeckFilterHandle; 2]>>,
    /// Pro 版主轨过渡期峰值限幅器句柄；仅在 AutoMix 双轨等功率交叉期间启用。
    limiter: StdMutex<Option<AutoMixLimiterHandle>>,
    /// Pro 版两条 Deck 的旧曲人声频段均衡句柄；仅对旧曲所在 Deck 自动化。
    deck_vocals: StdMutex<Option<[DeckVocalHandle; 2]>>,
    /// 拍点调度实际起播偏差的滚动采样（毫秒）；用于每 N 次过渡输出 p50/p95 诊断。
    schedule_timing: StdMutex<ScheduleTimingStats>,
}

/// 启动控制器所需的外部句柄（由进度循环提供，全部为 Arc 克隆）。
pub struct AutoMixControllerContext {
    pub automix: Arc<AutoMixShared>,
    pub handle: Arc<Mutex<Option<StreamingSoundHandle<AudioDecoderError>>>>,
    pub manager: Arc<Mutex<Option<AudioEngine>>>,
    pub gapless: Arc<Mutex<GaplessState>>,
    pub state: Arc<RwLock<PlayerState>>,
    pub play_lock: Arc<Mutex<()>>,
    pub gapless_epoch: Arc<AtomicU64>,
    pub settlement: PlaySettlement,
    pub app_handle: AppHandle,
}

impl AutoMixShared {
    #[cfg(test)]
    pub fn new() -> Arc<Self> {
        Self::build(None)
    }

    /// 带持久化分析索引的实例（应用运行时由播放器初始化传入数据库）。
    pub fn with_database(db: Database) -> Arc<Self> {
        Self::build(Some(db))
    }

    fn build(db: Option<Database>) -> Arc<Self> {
        Arc::new(Self {
            mode: AtomicU8::new(AutoMixMode::Off.to_u8()),
            generation: AtomicU64::new(0),
            status: AtomicU8::new(0),
            current_fade_bits: AtomicU32::new(1.0f32.to_bits()),
            current_extra_db_bits: AtomicU64::new(0.0f64.to_bits()),
            runtime: Mutex::new(AutoMixRuntime {
                outgoing: None,
                outgoing_deck: None,
                failed_source_path: None,
            }),
            db,
            producer_index: Mutex::new(None),
            analysis_cache: CachedAnalysis::new(ANALYSIS_CACHE_CAP),
            tail_beat_cache: CachedAnalysis::new(ANALYSIS_CACHE_CAP),
            head_loudness_cache: CachedAnalysis::new(ANALYSIS_CACHE_CAP),
            tail_loudness_cache: CachedAnalysis::new(ANALYSIS_CACHE_CAP),
            analysis_permits: Semaphore::new(ANALYSIS_MAX_CONCURRENCY),
            prewarm_epoch: AtomicU64::new(0),
            prewarm_progress: Mutex::new(AutoMixPrewarmProgress::idle()),
            prefetch_epoch: AtomicU64::new(0),
            deck_filters: StdMutex::new(None),
            limiter: StdMutex::new(None),
            deck_vocals: StdMutex::new(None),
            schedule_timing: StdMutex::new(ScheduleTimingStats::default()),
        })
    }

    /// 记录一次拍点调度的实际起播偏差；每到汇总间隔输出滚动窗口的 p50/p95。
    fn record_schedule_timing(&self, report: TransitionScheduleReport) {
        let summary = {
            let mut stats = self
                .schedule_timing
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            stats.record(report.start_late_ms)
        };
        if let Some(summary) = summary {
            info!(
                "AutoMix schedule timing summary: total {} (window {}), p50 {:+.1}ms, p95 {:+.1}ms, min {:+.1}ms, max {:+.1}ms",
                summary.total,
                summary.window_samples,
                summary.p50_ms,
                summary.p95_ms,
                summary.min_ms,
                summary.max_ms
            );
        }
    }

    /// 安装/替换两条 Deck 的独立低通、过渡期峰值限幅句柄与人声均衡句柄
    /// （音频管理器初始化或切换输出设备时调用）。
    pub(crate) fn replace_output_handles(
        &self,
        filters: [DeckFilterHandle; 2],
        limiter: AutoMixLimiterHandle,
        decks: [DeckVocalHandle; 2],
    ) {
        {
            let mut guard = self.deck_filters.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(filters);
        }
        {
            let mut guard = self.limiter.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(limiter);
        }
        {
            let mut guard = self.deck_vocals.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(decks);
        }
    }

    fn set_deck_vocal_gain(&self, deck: u8, gain_db: f64, tween: Tween) {
        let guard = self.deck_vocals.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handles) = guard.as_ref() {
            if let Some(handle) = handles.get(usize::from(deck)) {
                handle.set_gain_db(gain_db, tween);
            }
        }
    }

    fn reset_deck_vocals(&self) {
        let guard = self.deck_vocals.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handles) = guard.as_ref() {
            for handle in handles {
                handle.reset_dry();
            }
        }
    }

    fn set_limiter_enabled(&self, enabled: bool) {
        let guard = self.limiter.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handle) = guard.as_ref() {
            handle.set_enabled(enabled);
        }
    }

    fn with_filter<R>(&self, deck: u8, f: impl FnOnce(&mut FilterHandle) -> R) -> Option<R> {
        let guard = self.deck_filters.lock().unwrap_or_else(|e| e.into_inner());
        let handles = guard.as_ref()?;
        let handle = handles.get(usize::from(deck))?;
        handle.with(f)
    }

    /// 恢复单条 Deck 为纯干声直通：取消扫频/切歌/seek 后不留下滤波残留。
    fn reset_deck_filter(&self, deck: u8) {
        self.with_filter(deck, |fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(FILTER_OPEN_HZ, Tween::default());
            fh.set_resonance(0.0, Tween::default());
            fh.set_mix(Mix::DRY, Tween::default());
        });
    }

    /// 恢复两条 Deck 为纯干声直通：取消过渡、切歌、seek、停止或滤波交接收尾时调用。
    pub(crate) fn reset_filter(&self) {
        self.reset_deck_filter(0);
        self.reset_deck_filter(1);
    }

    fn begin_filter_sweep(&self, deck: u8, tuning: FilterTuning) {
        self.with_filter(deck, |fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(FILTER_OPEN_HZ, Tween::default());
            fh.set_resonance(tuning.resonance_start, Tween::default());
            fh.set_mix(Mix::WET, Tween::default());
        });
    }

    fn update_filter_sweep(&self, deck: u8, progress: f64, tuning: FilterTuning) {
        let p = progress.clamp(0.0, 1.0);
        let cutoff = filter_sweep_cutoff_to(p, tuning.cutoff_floor_hz);
        let resonance =
            tuning.resonance_start + (tuning.resonance_end - tuning.resonance_start) * p;
        let tween = Tween {
            duration: TICK,
            ..Default::default()
        };
        self.with_filter(deck, |fh| {
            fh.set_cutoff(cutoff, tween);
            fh.set_resonance(resonance, tween);
        });
    }

    pub fn mode(&self) -> AutoMixMode {
        AutoMixMode::from_u8(self.mode.load(Ordering::Acquire))
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    pub fn is_busy(&self) -> bool {
        self.status.load(Ordering::Acquire) != 0
    }

    pub fn current_fade(&self) -> f32 {
        f32::from_bits(self.current_fade_bits.load(Ordering::Acquire))
    }

    pub fn current_extra_db(&self) -> f64 {
        f64::from_bits(self.current_extra_db_bits.load(Ordering::Acquire))
    }

    fn set_current_fade(&self, fade: f32) {
        self.current_fade_bits
            .store(fade.clamp(0.0, 1.0).to_bits(), Ordering::Release);
    }

    fn set_current_extra_db(&self, extra_db: f64) {
        let value = if extra_db.is_finite() {
            extra_db.clamp(-24.0, 12.0)
        } else {
            0.0
        };
        self.current_extra_db_bits
            .store(value.to_bits(), Ordering::Release);
    }

    /// 设置档位本身（不做取消/复位；调用方需先处理正在进行的过渡）。
    pub fn store_mode(&self, mode: AutoMixMode) {
        self.mode.store(mode.to_u8(), Ordering::SeqCst);
        self.prefetch_epoch.fetch_add(1, Ordering::AcqRel);
    }

    /// 开始新的预取批次并返回批次代数；旧的排队预取任务拿到并发额度后会自行放弃。
    pub fn begin_prefetch_batch(&self) -> u64 {
        self.prefetch_epoch.fetch_add(1, Ordering::AcqRel) + 1
    }

    fn prefetch_is_current(&self, epoch: u64) -> bool {
        self.mode() != AutoMixMode::Off && self.prefetch_epoch.load(Ordering::Acquire) == epoch
    }

    /// 恢复普通播放：取消控制器令牌、停掉 outgoing、重置淡入系数。
    pub async fn cancel_transition_only(&self) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        self.status.store(0, Ordering::Release);
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        {
            let mut rt = self.runtime.lock().await;
            if let Some(mut outgoing) = rt.outgoing.take() {
                outgoing.handle.stop(Tween::default());
            }
            rt.outgoing_deck = None;
        }
        self.reset_deck_vocals();
        self.reset_filter();
        self.set_limiter_enabled(false);
    }

    /// 应用退出前按指定淡出曲线停掉仍在发声的 outgoing 旧曲，并作废过渡控制器令牌。
    /// 返回是否存在 outgoing 句柄，供调用方决定是否需要等待输出缓冲刷完。
    pub async fn fade_out_outgoing_for_exit(&self, tween: Tween) -> bool {
        self.generation.fetch_add(1, Ordering::AcqRel);
        self.status.store(0, Ordering::Release);
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        let mut rt = self.runtime.lock().await;
        let had_outgoing = rt.outgoing.is_some();
        if let Some(mut outgoing) = rt.outgoing.take() {
            outgoing.handle.stop(tween);
        }
        rt.outgoing_deck = None;
        had_outgoing
    }

    /// 取消过渡并将当前主句柄恢复为正常音量与 1× 速率（seek / 切档位等场景）。
    pub async fn cancel_with_handle(
        &self,
        handle: Option<&mut StreamingSoundHandle<AudioDecoderError>>,
        base_db: Decibels,
    ) {
        self.cancel_transition_only().await;
        if let Some(handle) = handle {
            handle.set_playback_rate(PlaybackRate(1.0), Tween::default());
            handle.set_volume(base_db, Tween::default());
        }
    }

    pub async fn pause_outgoing(&self) {
        let mut rt = self.runtime.lock().await;
        if let Some(outgoing) = rt.outgoing.as_mut() {
            outgoing.handle.pause(Tween::default());
        }
    }

    /// 过渡期间用户调整音量/静音时，同步更新仍在淡出的旧曲，避免旧曲按旧音量继续发声。
    pub async fn update_outgoing_volume(&self, volume: f32) {
        let mut rt = self.runtime.lock().await;
        if let Some(outgoing) = rt.outgoing.as_mut() {
            outgoing.handle.set_volume(
                effective_decibels(volume * outgoing.fade, outgoing.gain_db + outgoing.extra_db),
                Tween::default(),
            );
        }
    }

    pub async fn resume_outgoing(&self) {
        let mut rt = self.runtime.lock().await;
        if let Some(outgoing) = rt.outgoing.as_mut() {
            outgoing.handle.resume(Tween::default());
        }
    }

    async fn try_arm(&self, source_path: &str) -> Option<u64> {
        let mut rt = self.runtime.lock().await;
        if self.is_busy() {
            return None;
        }
        if rt.failed_source_path.as_deref() == Some(source_path) {
            return None;
        }
        rt.failed_source_path = None;
        let generation = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        self.status.store(1, Ordering::Release);
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        Some(generation)
    }

    async fn mark_failed(&self, generation: u64, source_path: Option<String>) {
        if self.generation.load(Ordering::Acquire) != generation {
            return;
        }
        self.status.store(0, Ordering::Release);
        self.set_current_fade(1.0);
        self.set_current_extra_db(0.0);
        self.set_limiter_enabled(false);
        if let Some(path) = source_path {
            let mut rt = self.runtime.lock().await;
            rt.failed_source_path = Some(path);
        }
    }

    /// 首次访问制作人索引时从 SQLite 一次性加载并校验文件指纹；
    /// 无数据库或读取失败时保持空表，之后仅使用进程内索引。
    async fn ensure_producer_index_loaded(&self) {
        let mut guard = self.producer_index.lock().await;
        if guard.is_some() {
            return;
        }
        let Some(db) = self.db.clone() else {
            *guard = Some(HashMap::new());
            return;
        };
        let rows = match db.load_automix_analysis_index().await {
            Ok(rows) => rows,
            Err(err) => {
                warn!("AutoMix 分析索引读取失败：{err}");
                Vec::new()
            }
        };
        let validated = tokio::task::spawn_blocking(move || {
            let mut index = HashMap::new();
            for row in rows {
                if row.analysis_version != AUTOMIX_ANALYSIS_VERSION {
                    continue;
                }
                let Some((file_size, file_mtime)) = analysis_file_fingerprint(&row.path) else {
                    continue;
                };
                if file_size != row.file_size || file_mtime != row.file_mtime {
                    continue;
                }
                let Ok(analysis) = serde_json::from_str::<TrackAnalysis>(&row.payload) else {
                    continue;
                };
                index.insert(
                    row.path,
                    IndexedAnalysis {
                        file_size,
                        file_mtime,
                        analysis,
                    },
                );
            }
            index
        })
        .await
        .unwrap_or_default();
        *guard = Some(validated);
    }

    /// 检查进程内持久化索引是否命中且文件指纹仍一致。
    async fn persisted_analysis(&self, path: &str) -> Option<TrackAnalysis> {
        self.ensure_producer_index_loaded().await;
        let guard = self.producer_index.lock().await;
        let entry = guard.as_ref()?.get(path)?;
        let (file_size, file_mtime) = analysis_file_fingerprint(path)?;
        (entry.file_size == file_size && entry.file_mtime == file_mtime)
            .then(|| entry.analysis.clone())
    }

    /// 把分析结果写入进程内索引与 SQLite；写库失败只记录日志，不影响当前播放。
    async fn persist_analysis(&self, path: &str, analysis: &TrackAnalysis) {
        self.ensure_producer_index_loaded().await;
        let Some((file_size, file_mtime)) = analysis_file_fingerprint(path) else {
            return;
        };
        {
            let mut guard = self.producer_index.lock().await;
            let index = guard.get_or_insert_with(HashMap::new);
            index.insert(
                path.to_string(),
                IndexedAnalysis {
                    file_size,
                    file_mtime,
                    analysis: analysis.clone(),
                },
            );
        }
        let Some(db) = self.db.clone() else {
            return;
        };
        match serde_json::to_string(analysis) {
            Ok(payload) => {
                if let Err(err) = db
                    .upsert_automix_analysis(
                        path,
                        file_size,
                        file_mtime,
                        AUTOMIX_ANALYSIS_VERSION,
                        &payload,
                    )
                    .await
                {
                    warn!("AutoMix 分析结果写入索引失败（{path}）：{err}");
                }
            }
            Err(err) => warn!("AutoMix 分析结果序列化失败（{path}）：{err}"),
        }
    }

    /// 只检查索引命中与文件指纹，不克隆沉重的分析结果，供整库预热跳过已分析曲目。
    async fn analysis_index_matches(&self, path: &str) -> bool {
        let Some((file_size, file_mtime)) = analysis_file_fingerprint(path) else {
            return false;
        };
        self.ensure_producer_index_loaded().await;
        let guard = self.producer_index.lock().await;
        guard
            .as_ref()
            .and_then(|index| index.get(path))
            .is_some_and(|entry| entry.file_size == file_size && entry.file_mtime == file_mtime)
    }

    /// 当前整库后台预热进度快照（未开始过时为 idle）。
    pub async fn prewarm_status(&self) -> AutoMixPrewarmProgress {
        self.prewarm_progress.lock().await.clone()
    }

    /// 启动整库后台预热分析：保序去重后逐首补全分析索引，并广播进度事件。
    /// 新启动会使旧任务在下一首前退出；预热单任务串行执行，始终给点播/过渡分析留出并发额度。
    pub async fn start_library_prewarm(
        self: &Arc<Self>,
        paths: Vec<String>,
        app_handle: AppHandle,
    ) -> AutoMixPrewarmProgress {
        let paths = normalize_prewarm_paths(paths);
        let run_id = self.prewarm_epoch.fetch_add(1, Ordering::AcqRel) + 1;
        let snapshot = {
            let mut progress = self.prewarm_progress.lock().await;
            *progress = AutoMixPrewarmProgress::running(paths.len(), run_id);
            emit_prewarm_progress(Some(&app_handle), &progress);
            progress.clone()
        };
        let shared = Arc::clone(self);
        tokio::spawn(async move {
            shared
                .run_library_prewarm(paths, run_id, Some(app_handle))
                .await;
        });
        snapshot
    }

    /// 取消进行中的整库预热任务；幂等，未运行时保持原状态。
    pub async fn cancel_library_prewarm(&self, app_handle: &AppHandle) -> AutoMixPrewarmProgress {
        let next_run = self.prewarm_epoch.fetch_add(1, Ordering::AcqRel) + 1;
        let mut progress = self.prewarm_progress.lock().await;
        if progress.status == PrewarmStatus::Running {
            progress.status = PrewarmStatus::Cancelled;
            progress.run_id = next_run;
            emit_prewarm_progress(Some(app_handle), &progress);
        }
        progress.clone()
    }

    async fn run_library_prewarm(
        &self,
        paths: Vec<String>,
        run_id: u64,
        app_handle: Option<AppHandle>,
    ) {
        info!(
            "AutoMix prewarm start: run={} total={}",
            run_id,
            paths.len()
        );
        for path in paths {
            {
                let progress = self.prewarm_progress.lock().await;
                if progress.run_id != run_id || self.prewarm_epoch.load(Ordering::Acquire) != run_id
                {
                    return;
                }
            }
            let outcome = if self.analysis_index_matches(&path).await {
                PrewarmOutcome::Cached
            } else if self.ensure_analysis(&path, None).await.is_some() {
                PrewarmOutcome::Analyzed
            } else {
                PrewarmOutcome::Failed
            };
            {
                let mut progress = self.prewarm_progress.lock().await;
                if progress.run_id != run_id || self.prewarm_epoch.load(Ordering::Acquire) != run_id
                {
                    return;
                }
                progress.record(outcome);
                emit_prewarm_progress(app_handle.as_ref(), &progress);
            }
            // 让出调度权，避免长任务连续占用工作线程。
            tokio::task::yield_now().await;
        }
        let mut progress = self.prewarm_progress.lock().await;
        if progress.run_id != run_id || self.prewarm_epoch.load(Ordering::Acquire) != run_id {
            return;
        }
        progress.status = PrewarmStatus::Completed;
        emit_prewarm_progress(app_handle.as_ref(), &progress);
        info!(
            "AutoMix prewarm completed: run={} analyzed={} cached={} failed={}",
            run_id, progress.analyzed, progress.cached, progress.failed
        );
    }

    /// 制作人模式选曲快照：可靠 BPM 表 + 已有分析结果的全部路径（含不可靠结果，避免反复补分析）。
    async fn producer_analysis_snapshot(&self) -> (HashMap<String, f64>, HashSet<String>) {
        self.ensure_producer_index_loaded().await;
        let guard = self.producer_index.lock().await;
        let mut bpm_by_path = HashMap::new();
        let mut analyzed_paths = HashSet::new();
        if let Some(index) = guard.as_ref() {
            for (path, entry) in index {
                analyzed_paths.insert(path.clone());
                if let Some(bpm) = reliable_bpm(&entry.analysis) {
                    bpm_by_path.insert(path.clone(), bpm);
                }
            }
        }
        (bpm_by_path, analyzed_paths)
    }

    /// 制作人模式下一首选择：当前曲 BPM 锚点 + 候选拍速分档 + 热度加权随机；
    /// 已有锚点时，无命中会同步补分析一小批再重选；即使命中也只在后台补分析，
    /// 持续扩大 BPM 候选池，避免长期只在最早分析的几首歌之间来回切换。
    pub(crate) async fn pick_producer_next(
        self: &Arc<Self>,
        current_path: &str,
        candidates: Vec<ProducerCandidate>,
    ) -> ProducerPick {
        let current_analysis = self.ensure_analysis(current_path, None).await;
        let current_bpm = current_analysis.as_deref().and_then(reliable_bpm);
        let (bpm_by_path, analyzed_paths) = self.producer_analysis_snapshot().await;
        let roll = random_roll();
        let mut pick = select_producer_next(
            current_path,
            current_bpm,
            &candidates,
            |path| bpm_by_path.get(path).copied(),
            roll,
        );
        if current_bpm.is_some() {
            let batch = select_analysis_batch(
                current_path,
                &candidates,
                &analyzed_paths,
                PRODUCER_ANALYZE_BATCH,
            );
            if !batch.is_empty() {
                if pick.tier == "none" {
                    let mut handles = Vec::with_capacity(batch.len());
                    for path in batch {
                        let automix = Arc::clone(self);
                        handles.push(tokio::spawn(async move {
                            let _ = automix.ensure_analysis(&path, None).await;
                        }));
                    }
                    for handle in handles {
                        let _ = handle.await;
                    }
                    let (bpm_by_path, _) = self.producer_analysis_snapshot().await;
                    pick = select_producer_next(
                        current_path,
                        current_bpm,
                        &candidates,
                        |path| bpm_by_path.get(path).copied(),
                        random_roll(),
                    );
                } else {
                    // 已命中档位：不阻塞当前预解码，后台补分析继续充实候选池。
                    for path in batch {
                        let automix = Arc::clone(self);
                        tokio::spawn(async move {
                            let _ = automix.ensure_analysis(&path, None).await;
                        });
                    }
                }
            }
        }
        info!(
            "Producer pick: path={:?} reason={} tier={} bpm_a={:?} bpm_b={:?} mismatch={:?} analyzed={}/{}",
            pick.path,
            pick.reason,
            pick.tier,
            pick.bpm_a,
            pick.bpm_b,
            pick.mismatch,
            pick.analyzed_count,
            pick.candidate_count
        );
        pick
    }

    /// 读取缓存的分析结果；未命中时先查持久化索引，再在阻塞线程池解码分析并写入缓存/索引。
    async fn ensure_analysis(&self, path: &str, epoch: Option<u64>) -> Option<Arc<TrackAnalysis>> {
        let permits = &self.analysis_permits;
        let is_current = || epoch.is_none_or(|value| self.prefetch_is_current(value));
        self.analysis_cache
            .get_or_load(path, permits, is_current, |path_owned| async move {
                if let Some(cached) = self.persisted_analysis(&path_owned).await {
                    return Some(Arc::new(cached));
                }
                let decode_path = path_owned.clone();
                let result = tokio::task::spawn_blocking(move || analyze_file(&decode_path)).await;
                match result {
                    Ok(Ok(analysis)) => {
                        self.persist_analysis(&path_owned, &analysis).await;
                        Some(Arc::new(analysis))
                    }
                    Ok(Err(err)) => {
                        warn!("AutoMix 音频分析失败（{path}）：{err}");
                        None
                    }
                    Err(err) => {
                        warn!("AutoMix 音频分析任务异常（{path}）：{err}");
                        None
                    }
                }
            })
            .await
    }

    /// 读取/分析当前曲尾段的局部节拍网格；失败结果也会缓存，控制器直接回退曲首网格。
    async fn ensure_tail_beat(&self, path: &str, epoch: Option<u64>) -> Option<BeatGrid> {
        let permits = &self.analysis_permits;
        let is_current = || epoch.is_none_or(|value| self.prefetch_is_current(value));
        self.tail_beat_cache
            .get_or_load(path, permits, is_current, |path_owned| async move {
                let result =
                    tokio::task::spawn_blocking(move || analyze_tail_beat(&path_owned)).await;
                match result {
                    Ok(Ok(grid)) => grid,
                    Ok(Err(err)) => {
                        warn!("AutoMix 曲尾节拍分析失败（{path}）：{err}");
                        None
                    }
                    Err(err) => {
                        warn!("AutoMix 曲尾节拍分析任务异常（{path}）：{err}");
                        None
                    }
                }
            })
            .await
    }

    /// 读取/分析下一首曲首约 8 秒的响度；失败结果也会缓存，过渡时跳过响度匹配。
    async fn ensure_head_loudness(
        &self,
        path: &str,
        epoch: Option<u64>,
    ) -> Option<LoudnessProfile> {
        let permits = &self.analysis_permits;
        let is_current = || epoch.is_none_or(|value| self.prefetch_is_current(value));
        self.head_loudness_cache
            .get_or_load(path, permits, is_current, |path_owned| async move {
                let result =
                    tokio::task::spawn_blocking(move || analyze_head_loudness(&path_owned)).await;
                match result {
                    Ok(Ok(profile)) => Some(profile),
                    Ok(Err(err)) => {
                        warn!("AutoMix 曲首响度分析失败（{path}）：{err}");
                        None
                    }
                    Err(err) => {
                        warn!("AutoMix 曲首响度分析任务异常（{path}）：{err}");
                        None
                    }
                }
            })
            .await
    }

    /// 读取/分析当前曲尾约 8 秒的响度；失败结果也会缓存，过渡时跳过响度匹配。
    async fn ensure_tail_loudness(
        &self,
        path: &str,
        epoch: Option<u64>,
    ) -> Option<LoudnessProfile> {
        let permits = &self.analysis_permits;
        let is_current = || epoch.is_none_or(|value| self.prefetch_is_current(value));
        self.tail_loudness_cache
            .get_or_load(path, permits, is_current, |path_owned| async move {
                let result =
                    tokio::task::spawn_blocking(move || analyze_tail_loudness(&path_owned)).await;
                match result {
                    Ok(Ok(profile)) => Some(profile),
                    Ok(Err(err)) => {
                        warn!("AutoMix 曲尾响度分析失败（{path}）：{err}");
                        None
                    }
                    Err(err) => {
                        warn!("AutoMix 曲尾响度分析任务异常（{path}）：{err}");
                        None
                    }
                }
            })
            .await
    }

    /// 读取已缓存的当前曲尾响度与尾静音（不等待后台分析）；未命中返回 None。
    async fn cached_tail_loudness(&self, path: &str) -> Option<LoudnessProfile> {
        self.tail_loudness_cache.peek(path).await.flatten()
    }

    async fn clear_failed_for_other_source(&self, source_path: &str) {
        let mut rt = self.runtime.lock().await;
        if rt.failed_source_path.as_deref() != Some(source_path) {
            rt.failed_source_path = None;
        }
    }
}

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
const MAX_TAIL_BPM_DRIFT: f64 = 0.03;

pub(crate) fn tail_bpm_compatible(head_bpm: f64, tail_bpm: f64) -> bool {
    if !head_bpm.is_finite() || !tail_bpm.is_finite() || head_bpm <= 0.0 || tail_bpm <= 0.0 {
        return false;
    }
    ((tail_bpm - head_bpm) / head_bpm).abs() <= MAX_TAIL_BPM_DRIFT
}

fn octave_related_bpm(a: f64, b: f64) -> bool {
    if !a.is_finite() || !b.is_finite() || a <= 0.0 || b <= 0.0 {
        return false;
    }
    let ratio = if a >= b { a / b } else { b / a };
    (ratio - 2.0).abs() <= 0.06
}

/// 3:2 / 4:3 / 2:1 等节拍层级伪峰值关系：两个窗口都可能抓到真实脉冲的
/// 不同分频，但通常应以曲首可靠网格为准，避免曲尾置信度略高就切到错误速度。
fn metrical_alias_bpm(a: f64, b: f64) -> bool {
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
    prepared_source_path: String,
) -> bool {
    let mode = ctx.automix.mode();
    if mode == AutoMixMode::Off {
        return false;
    }
    let Some(duration) = duration.filter(|d| *d > 0.0) else {
        return false;
    };
    let remaining = duration - position;
    // 曲尾响度预取以当前实际播放路径为键（NCM 等加密格式的解密路径与源路径不同）。
    let current_playback_path = ctx.gapless.lock().await.current_playback_path.clone();
    let trailing_silence = match current_playback_path.as_deref() {
        Some(path) => ctx
            .automix
            .cached_tail_loudness(path)
            .await
            .map(|profile| profile.trailing_silence)
            .unwrap_or(0.0),
        None => 0.0,
    };
    let audible_remaining = audible_remaining_secs(remaining, trailing_silence);
    let arm_window = mode.arm_window_secs() + ARM_LEAD_MARGIN_SECS;
    if !(-0.2..=arm_window).contains(&audible_remaining) {
        return false;
    }
    let Some(generation) = ctx.automix.try_arm(&prepared_source_path).await else {
        return false;
    };
    tauri::async_runtime::spawn(async move {
        run_controller(ctx, generation, mode, prepared_source_path).await;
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

/// 节拍融合结束后的原速恢复缓动：慢起慢收，降低变速率回归 1.0 时的音高滑动感。
fn rate_restore_tween() -> Tween {
    Tween {
        duration: Duration::from_millis(RATE_RESTORE_MS),
        easing: Easing::InOutPowf(2.0),
        ..Default::default()
    }
}

#[derive(Debug, Clone, Copy)]
struct TransitionPlan {
    /// 实际执行的档位/兜底形状名（用于日志与事件；用户的原始档位由控制器参数保存）。
    mode: AutoMixMode,
    /// 所属方向：平顺收束或连续混音。
    direction: TransitionDirection,
    /// 执行形状：顺序交接 / 等功率叠合 / 滤波交接。
    shape: TransitionShape,
    /// 目标重叠时长上限（秒），实际按当前剩余时长收紧。
    overlap_target: f64,
    /// 极晚启动时至少保留的重叠时长（秒）。
    min_overlap: f64,
    /// 下一首过渡期间的播放倍率（柔滑/快接/直切为 1.0）。
    rate_b: f64,
    /// 下一首起播前 seek 到的位置（秒，0 表示从曲目开头播放）。
    start_offset_b: f64,
    /// 曲尾/曲首响度材料；缺失时跳过响度匹配。
    loudness: Option<TransitionLoudness>,
    /// 当前曲文件末尾的静音时长（秒）；过渡终点按可听曲尾提前同样时长。
    trailing_silence: f64,
    /// 进入兜底路径的原因（仅用于结构化日志与测试核对）。
    fallback_reason: Option<&'static str>,
}

impl TransitionPlan {
    fn from_spec(
        mode: AutoMixMode,
        spec: ModeSpec,
        start_offset_b: f64,
        loudness: Option<TransitionLoudness>,
        trailing_silence: f64,
    ) -> Self {
        Self {
            mode,
            direction: spec.direction,
            shape: spec.shape,
            overlap_target: spec.overlap_target,
            min_overlap: spec.min_overlap,
            rate_b: 1.0,
            start_offset_b,
            loudness,
            trailing_silence,
            fallback_reason: None,
        }
    }

    /// 同一执行形状下按档位/兜底级别替换重叠窗口与下一首入场点。
    fn with_overlap(mut self, overlap_target: f64, min_overlap: f64, start_offset_b: f64) -> Self {
        self.overlap_target = overlap_target;
        self.min_overlap = min_overlap;
        self.start_offset_b = start_offset_b;
        self
    }

    /// 连续混音方向的安全兜底：在可听曲尾做极短等功率交叠，下一首从首个可听点进入。
    /// 该路径不引入静默断层，也不会退回“先淡出到静音再进入”的顺序交接。
    fn continuous_tail_cut(
        start_offset_b: f64,
        loudness: Option<TransitionLoudness>,
        trailing_silence: f64,
        reason: &'static str,
    ) -> Self {
        Self {
            mode: AutoMixMode::CutBeat,
            direction: TransitionDirection::Continuous,
            shape: TransitionShape::EqualPowerCrossfade,
            overlap_target: CUT_BEAT_OVERLAP_SECS,
            min_overlap: MIN_CUT_OVERLAP_SECS,
            rate_b: 1.0,
            start_offset_b,
            loudness,
            trailing_silence,
            fallback_reason: Some(reason),
        }
    }

    fn restores_rate(&self) -> bool {
        (self.rate_b - 1.0).abs() > 1e-4
    }
}

/// 节拍类等待方式：2-1/2-2 等到下一个 A 拍点后按固定重叠切入；
/// 4-1 则选取靠近可听曲尾的最晚拍点，做极短交叉。
#[derive(Debug, Clone, Copy)]
enum BeatWait {
    /// 拍点切入；`min_overlap` 随当前档位或乐句兜底级别携带，避免等待逻辑再反查档位。
    Beat {
        grid: BeatGrid,
        min_overlap: f64,
    },
    /// 乐句/强拍对齐切入：在曲尾最后一个满足最小重叠的乐句（stride=16）或强拍（stride=4）处开始。
    Phrase {
        grid: BeatGrid,
        stride: usize,
    },
    /// 1-4 长融：在可听曲尾前约目标重叠时长处找最近的小节强拍（无可靠强拍时退到普通拍点），
    /// 让长叠合从音乐边界起融，而不是在任意采样点开始。
    LongBlend {
        grid: BeatGrid,
    },
    CutBeat(BeatGrid),
    /// 4-2 短扫切：倒推曲尾拍点，提前总交接时长开始低通短扫。
    CutSweep(BeatGrid),
}

/// 4-1 强拍直切的交接拍点：进入曲尾窗口（直切时长 + 一拍 + 20ms）后，
/// 取不晚于“可听曲尾前 0.08s”的最晚 A 拍点，保证交叉结束后最多只切掉不到一拍的音乐。
/// 未进入窗口返回 None；拍点分析异常/早于首拍时退回当前位置立即微切。
pub(crate) fn cut_beat_target(
    grid: &BeatGrid,
    position: f64,
    audible_remaining: f64,
) -> Option<f64> {
    if audible_remaining > CUT_BEAT_OVERLAP_SECS + grid.beat_period() + 0.02 {
        return None;
    }
    let deadline = position + (audible_remaining - MIN_CUT_OVERLAP_SECS).max(0.0);
    Some(
        grid.beat_at_or_before(deadline)
            .map(|beat| beat.max(position))
            .unwrap_or(position),
    )
}

/// 乐句/小节档位的等待目标：取不晚于“可听曲尾前 `min_overlap`”的最后一个乐句/强拍边界；
/// 若最后边界已经过去则立即在当前位置开始，避免错过边界后一直等到曲目结束。
pub(crate) fn phrase_boundary_target(
    grid: &BeatGrid,
    position: f64,
    audible_remaining: f64,
    stride: usize,
    min_overlap: f64,
) -> Option<f64> {
    if !grid.has_reliable_downbeat() || !position.is_finite() || !audible_remaining.is_finite() {
        return None;
    }
    let deadline = position + audible_remaining - min_overlap.max(0.02);
    let boundary = if stride <= grid.bar_beats() {
        grid.downbeat_at_or_before(deadline)?
    } else {
        grid.phrase_start_at_or_before(deadline)?
    };
    Some(boundary.max(position))
}

/// 1-4 长融的开始时刻：在可听曲尾前 `target_overlap` 附近选择最近的小节强拍
/// （强拍不可靠时退到普通拍点）；优先选不晚于理想起融点的边界，保留完整长融且不切尾。
/// 若理想点已错过，则在最小重叠截止前取下一个可用边界；没有可用边界返回 None。
pub(crate) fn long_blend_start_target(
    grid: &BeatGrid,
    position: f64,
    audible_remaining: f64,
    target_overlap: f64,
    min_overlap: f64,
) -> Option<f64> {
    if !grid.is_reliable()
        || !position.is_finite()
        || !audible_remaining.is_finite()
        || !target_overlap.is_finite()
        || !min_overlap.is_finite()
    {
        return None;
    }
    let deadline = position + audible_remaining - min_overlap.max(0.02);
    if deadline < position - 1e-6 {
        return None;
    }
    let ideal = (position + audible_remaining - target_overlap.max(0.02)).max(position);
    let use_downbeat = grid.has_reliable_downbeat();
    let before = if use_downbeat {
        grid.downbeat_at_or_before(ideal)
    } else {
        grid.beat_at_or_before(ideal)
    };
    if let Some(before) = before {
        if before >= position - 1e-6 && before <= deadline + 1e-6 {
            return Some(before.max(position));
        }
    }
    let after = if use_downbeat {
        grid.downbeat_at_or_after(position.max(ideal))
    } else {
        grid.beat_at_or_after(position.max(ideal))
    };
    after
        .filter(|&target| target <= deadline + 1e-6)
        .map(|target| target.max(position))
}

/// 4-2 短扫切的开始时刻：取第一个不早于“当前位置 + 总交接时长”且不晚于“可听曲尾前 0.08s”的拍点
/// 作为落刀拍，提前总交接时长开始扫频淡出，使低通淡出正好在拍点完成。
/// 未进入曲尾窗口（剩余 > 总时长 + 一拍 + 0.35s）返回 None；窗口内没有再合适的拍点时立即开始兜底。
pub(crate) fn cut_sweep_start_target(
    grid: &BeatGrid,
    position: f64,
    audible_remaining: f64,
    lead_secs: f64,
) -> Option<f64> {
    if !grid.is_reliable() || !position.is_finite() || !audible_remaining.is_finite() {
        return None;
    }
    let lead = lead_secs.max(0.05);
    if audible_remaining > lead + grid.beat_period() + 0.35 {
        return None;
    }
    let audible_end = position + audible_remaining;
    let deadline = (audible_end - MIN_CUT_OVERLAP_SECS).max(position);
    let earliest_cut = position + lead - 0.01;
    if earliest_cut <= deadline {
        if let Some(cut) = grid
            .beat_at_or_after(earliest_cut)
            .filter(|&beat| beat <= deadline + 1e-6)
        {
            return Some((cut - lead).max(position));
        }
    }
    Some(position)
}

/// 2-2 强拍快接 / 4-1 强拍直切共用的拍点对齐入场规划。
pub(crate) struct BeatAlignedEntry {
    /// 当前曲用于等待拍点的网格。
    pub wait_grid: BeatGrid,
    /// 是否使用当前曲的曲尾局部网格（仅测试/诊断读取）。
    #[allow(dead_code)]
    pub using_tail: bool,
    /// 下一首入场位置（秒）。
    pub start_offset: f64,
    /// 下一首是否按可靠节拍网格对齐入场；否则回退到首个可听点。
    pub beat_aligned: bool,
}

/// 规划在当前曲拍点切入的档位（2-2 强拍快接、4-1 强拍直切）：当前曲必须能取得
/// 可靠拍点网格；下一首可靠时对齐其拍点，置信度不足或分析失败时从首个可听点
/// 自然进入。2-2 不变速，因此不要求两首 BPM 兼容。
pub(crate) fn plan_beat_aligned_entry(
    current: Option<&TrackAnalysis>,
    tail_grid: Option<BeatGrid>,
    next: Option<&TrackAnalysis>,
    next_first_audible: f64,
) -> Option<BeatAlignedEntry> {
    let (wait_grid, using_tail) = select_wait_grid(current?, tail_grid)?;
    let (start_offset, beat_aligned) = match next {
        Some(next) if next.is_reliable() => (next.beat_entry_offset(), true),
        _ => (
            if next_first_audible.is_finite() {
                next_first_audible.max(0.0)
            } else {
                0.0
            },
            false,
        ),
    };
    Some(BeatAlignedEntry {
        wait_grid,
        using_tail,
        start_offset,
        beat_aligned,
    })
}

/// 1-4 长融规划：优先执行拍点/乐句对齐的 12 秒长叠合，并按两首曲目的相位漂移上限
/// 收紧安全重叠；若只能保留低于长融下限的安全窗口，则沿连续混音降级链退到
/// 2-2 强拍快接或曲尾极短等功率交叠，始终不出现静默断层。
fn plan_smooth_long_transition(
    spec: ModeSpec,
    wait_grid: Option<BeatGrid>,
    next_analysis: Option<&TrackAnalysis>,
    head_entry_offset: f64,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
) -> (TransitionPlan, Option<BeatWait>) {
    let mut plan = TransitionPlan::from_spec(
        AutoMixMode::SmoothLong,
        spec,
        head_entry_offset,
        loudness,
        trailing_silence,
    );
    let Some(grid) = wait_grid.filter(BeatGrid::is_reliable) else {
        plan.fallback_reason = Some("beat_unavailable");
        return (plan, None);
    };
    let Some(next) = next_analysis.filter(|analysis| analysis.is_reliable()) else {
        plan.fallback_reason = Some("beat_unavailable");
        return (plan, None);
    };
    let long_entry = if grid.has_reliable_downbeat() {
        next.phrase_entry_offset().0
    } else {
        next.beat_entry_offset()
    };
    if let Some(overlap) = tempo_compatible_overlap_secs(
        grid.bpm,
        next.bpm,
        spec.overlap_target,
        SMOOTH_LONG_MIN_COMPAT_OVERLAP_SECS,
    ) {
        let capped = overlap + 0.05 < spec.overlap_target;
        plan = plan.with_overlap(overlap, spec.min_overlap, long_entry);
        if capped {
            plan.fallback_reason = Some("tempo_capped_long_blend");
        }
        return (plan, Some(BeatWait::LongBlend { grid }));
    }
    let quick_spec = AutoMixMode::BeatQuick.spec();
    if let Some(overlap) = tempo_compatible_overlap_secs(
        grid.bpm,
        next.bpm,
        quick_spec.overlap_target,
        quick_spec.min_overlap,
    ) {
        let quick_entry = next.beat_entry_offset();
        let mut quick_plan = TransitionPlan::from_spec(
            AutoMixMode::BeatQuick,
            quick_spec,
            quick_entry,
            loudness,
            trailing_silence,
        )
        .with_overlap(overlap, quick_spec.min_overlap, quick_entry);
        quick_plan.fallback_reason = Some("tempo_fallback_to_beat_quick");
        return (
            quick_plan,
            Some(BeatWait::Beat {
                grid,
                min_overlap: quick_spec.min_overlap,
            }),
        );
    }
    (
        TransitionPlan::continuous_tail_cut(
            head_entry_offset,
            loudness,
            trailing_silence,
            "tempo_incompatible",
        ),
        None,
    )
}

/// 控制器规划结果：execution path 与 eval / 日志共用同一份规划核心。
struct PlannedModeTransition {
    plan: TransitionPlan,
    wait_beat: Option<BeatWait>,
    filter_entry_offset: f64,
    filter_tuning: Option<FilterTuning>,
    current_bpm: Option<f64>,
    next_bpm: Option<f64>,
}

/// 由已取得的分析材料执行纯规划（不触碰播放器状态），控制器与离线评测共用，
/// 保证评测看到的 shape / 重叠 / 入场点 / 回退链与实际执行一致。
fn plan_mode_transition(
    mode: AutoMixMode,
    current_analysis: Option<&TrackAnalysis>,
    tail_grid: Option<BeatGrid>,
    next_analysis: Option<&TrackAnalysis>,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    head_entry_offset: f64,
) -> PlannedModeTransition {
    let mut wait_beat: Option<BeatWait> = None;
    let mut filter_entry_offset: f64 = 0.0;
    let mut current_bpm: Option<f64> = None;
    let mut next_bpm: Option<f64> = None;
    let filter_tuning = FilterTuning::for_mode(mode);
    let spec = mode.spec();

    // 初始计划统一来自声明式 ModeSpec：默认从下一首首个可听点进入、按档位目标窗口执行；
    // 后续节拍规划只替换对齐入场点、重叠窗口，或按方向规则切换到安全兜底。
    let mut plan =
        TransitionPlan::from_spec(mode, spec, head_entry_offset, loudness, trailing_silence);

    if mode.needs_next_beat_analysis() {
        current_bpm = current_analysis
            .filter(|analysis| analysis.is_reliable())
            .map(|analysis| analysis.bpm);
        next_bpm = next_analysis.filter(|b| b.is_reliable()).map(|b| b.bpm);
        match mode {
            AutoMixMode::SmoothLong => {
                let wait_grid = current_analysis
                    .and_then(|analysis| select_wait_grid(analysis, tail_grid))
                    .map(|(grid, _)| grid);
                let (long_plan, long_wait) = plan_smooth_long_transition(
                    spec,
                    wait_grid,
                    next_analysis,
                    head_entry_offset,
                    loudness,
                    trailing_silence,
                );
                plan = long_plan;
                wait_beat = long_wait;
            }
            AutoMixMode::Beat | AutoMixMode::BeatQuick => {
                let entry = plan_beat_aligned_entry(
                    current_analysis,
                    tail_grid,
                    next_analysis,
                    head_entry_offset,
                )
                .filter(|entry| entry.beat_aligned);
                let bpm_gate = entry.as_ref().zip(next_bpm).and_then(|(entry, bpm)| {
                    tempo_compatible_overlap_secs(
                        entry.wait_grid.bpm,
                        bpm,
                        spec.overlap_target,
                        spec.min_overlap,
                    )
                });
                let fallback_reason = match (entry, bpm_gate) {
                    (Some(entry), Some(overlap)) => {
                        plan = TransitionPlan::from_spec(
                            mode,
                            spec,
                            entry.start_offset,
                            loudness,
                            trailing_silence,
                        )
                        .with_overlap(
                            overlap,
                            spec.min_overlap,
                            entry.start_offset,
                        );
                        wait_beat = Some(BeatWait::Beat {
                            grid: entry.wait_grid,
                            min_overlap: spec.min_overlap,
                        });
                        None
                    }
                    (Some(_), None) => Some("tempo_incompatible"),
                    (None, _) => Some("beat_unavailable"),
                };
                if let Some(reason) = fallback_reason {
                    plan = TransitionPlan::continuous_tail_cut(
                        head_entry_offset,
                        loudness,
                        trailing_silence,
                        reason,
                    );
                }
            }
            AutoMixMode::BeatPhrase | AutoMixMode::BeatPhraseQuick => {
                let phrase_long = mode == AutoMixMode::BeatPhrase;
                let downbeat_wait = current_analysis
                    .and_then(|a| select_wait_grid(a, tail_grid))
                    .filter(|(grid, _)| grid.has_reliable_downbeat());
                let stride = downbeat_wait
                    .map(|(grid, _)| {
                        if phrase_long {
                            grid.phrase_beats()
                        } else {
                            grid.bar_beats()
                        }
                    })
                    .unwrap_or(0);
                let mut aligned = false;
                if let Some((wait_grid, _)) = downbeat_wait {
                    if let (Some(b), Some(b_bpm)) =
                        (next_analysis.filter(|b| b.is_reliable()), next_bpm)
                    {
                        let (start_offset, entry_aligned) = if phrase_long {
                            b.phrase_entry_offset()
                        } else {
                            b.downbeat_entry_offset()
                        };
                        if entry_aligned {
                            // 乐句长叠合要求完整目标窗口都保持在对齐拍内；若曲速差会把
                            // 允许重叠压短，则直接降级到短拍点叠合（2-2），避免实际乐句
                            // 边界把重叠拉回目标长度后拍点漂移超标。
                            if let Some(overlap) = tempo_compatible_overlap_secs(
                                wait_grid.bpm,
                                b_bpm,
                                spec.overlap_target,
                                spec.min_overlap,
                            )
                            .filter(|overlap| *overlap + 0.05 >= spec.overlap_target)
                            {
                                plan = TransitionPlan::from_spec(
                                    mode,
                                    spec,
                                    start_offset,
                                    loudness,
                                    trailing_silence,
                                )
                                .with_overlap(
                                    overlap,
                                    spec.min_overlap,
                                    start_offset,
                                );
                                wait_beat = Some(BeatWait::Phrase {
                                    grid: wait_grid,
                                    stride,
                                });
                                aligned = true;
                            }
                        }
                    }
                }
                if !aligned {
                    // 乐句/强拍不可靠或长叠合速度漂移超限：先降级到短拍点叠合，
                    // 仍无法保证拍点对齐时再退回连续尾端直切，绝不转成顺序静默交接。
                    let beat_entry = plan_beat_aligned_entry(
                        current_analysis,
                        tail_grid,
                        next_analysis,
                        head_entry_offset,
                    )
                    .filter(|entry| entry.beat_aligned);
                    let quick_spec = AutoMixMode::BeatQuick.spec();
                    let quick_overlap =
                        beat_entry.as_ref().zip(next_bpm).and_then(|(entry, bpm)| {
                            tempo_compatible_overlap_secs(
                                entry.wait_grid.bpm,
                                bpm,
                                quick_spec.overlap_target,
                                quick_spec.min_overlap,
                            )
                        });
                    match (beat_entry, quick_overlap) {
                        (Some(entry), Some(overlap)) => {
                            plan = TransitionPlan::from_spec(
                                AutoMixMode::BeatQuick,
                                quick_spec,
                                entry.start_offset,
                                loudness,
                                trailing_silence,
                            )
                            .with_overlap(
                                overlap,
                                quick_spec.min_overlap,
                                entry.start_offset,
                            );
                            plan.fallback_reason = Some("phrase_or_tempo_fallback_to_beat_quick");
                            wait_beat = Some(BeatWait::Beat {
                                grid: entry.wait_grid,
                                min_overlap: quick_spec.min_overlap,
                            });
                        }
                        (Some(_), None) => {
                            plan = TransitionPlan::continuous_tail_cut(
                                head_entry_offset,
                                loudness,
                                trailing_silence,
                                "tempo_incompatible",
                            );
                        }
                        (None, _) => {
                            plan = TransitionPlan::continuous_tail_cut(
                                head_entry_offset,
                                loudness,
                                trailing_silence,
                                "beat_unavailable",
                            );
                        }
                    }
                }
            }
            AutoMixMode::Filter | AutoMixMode::FilterFast | AutoMixMode::FilterLight => {
                filter_entry_offset = next_analysis
                    .filter(|b| b.is_reliable())
                    .map(|b| b.strong_entry)
                    .unwrap_or(head_entry_offset);
                plan.start_offset_b = filter_entry_offset;
                if next_analysis.is_some_and(|b| !b.is_reliable()) {
                    plan.fallback_reason = Some("strong_entry_unavailable");
                }
            }
            AutoMixMode::CutSweep => {
                if let Some(entry) = plan_beat_aligned_entry(
                    current_analysis,
                    tail_grid,
                    next_analysis,
                    head_entry_offset,
                ) {
                    plan = TransitionPlan::from_spec(
                        mode,
                        spec,
                        entry.start_offset,
                        loudness,
                        trailing_silence,
                    )
                    .with_overlap(
                        spec.overlap_target,
                        spec.min_overlap,
                        entry.start_offset,
                    );
                    filter_entry_offset = entry.start_offset;
                    wait_beat = Some(BeatWait::CutSweep(entry.wait_grid));
                } else {
                    // 拍点不可靠时仍执行曲尾短扫切（仍属平顺收束方向），只把下一首入场
                    // 对齐到其强起音或首个可听点。
                    filter_entry_offset = next_analysis
                        .filter(|b| b.is_reliable())
                        .map(|b| b.strong_entry)
                        .unwrap_or(head_entry_offset);
                    plan.start_offset_b = filter_entry_offset;
                    plan.fallback_reason = Some("tail_filter_sweep");
                }
            }
            AutoMixMode::CutBeat => {
                let cut = plan_beat_aligned_entry(
                    current_analysis,
                    tail_grid,
                    next_analysis,
                    head_entry_offset,
                )
                .filter(|entry| entry.beat_aligned);
                let overlap = cut.as_ref().zip(next_bpm).and_then(|(entry, bpm)| {
                    tempo_compatible_overlap_secs(
                        entry.wait_grid.bpm,
                        bpm,
                        spec.overlap_target,
                        spec.min_overlap,
                    )
                });
                match (cut, overlap) {
                    (Some(cut), Some(overlap)) => {
                        plan = TransitionPlan::from_spec(
                            mode,
                            spec,
                            cut.start_offset,
                            loudness,
                            trailing_silence,
                        )
                        .with_overlap(
                            overlap,
                            spec.min_overlap,
                            cut.start_offset,
                        );
                        wait_beat = Some(BeatWait::CutBeat(cut.wait_grid));
                    }
                    (Some(_), None) => {
                        plan = TransitionPlan::continuous_tail_cut(
                            head_entry_offset,
                            loudness,
                            trailing_silence,
                            "tempo_incompatible",
                        );
                    }
                    (None, _) => {
                        plan = TransitionPlan::continuous_tail_cut(
                            head_entry_offset,
                            loudness,
                            trailing_silence,
                            "beat_unavailable",
                        );
                    }
                }
            }
            _ => {}
        }
    }

    PlannedModeTransition {
        plan,
        wait_beat,
        filter_entry_offset,
        filter_tuning,
        current_bpm,
        next_bpm,
    }
}

/// 离线评测/诊断可见的模式规划摘要；与控制器执行路径共享 `plan_mode_transition`。
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone)]
pub(crate) struct ModePlanSummary {
    pub(crate) requested_mode: AutoMixMode,
    pub(crate) mode: AutoMixMode,
    pub(crate) direction: TransitionDirection,
    pub(crate) shape: TransitionShape,
    pub(crate) overlap_secs: f64,
    pub(crate) min_overlap_secs: f64,
    pub(crate) start_offset_b: f64,
    pub(crate) fallback_reason: Option<&'static str>,
    pub(crate) filter_tuning: Option<FilterTuning>,
    /// 顺序交接：旧曲全频淡出的目标时长（秒）。
    pub(crate) handoff_fade_secs: Option<f64>,
}

/// 纯规划入口：只使用传入的分析结果，不读文件、不依赖播放器状态。
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn plan_mode_summary(
    mode: AutoMixMode,
    current_analysis: Option<&TrackAnalysis>,
    tail_grid: Option<BeatGrid>,
    next_analysis: Option<&TrackAnalysis>,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    head_entry_offset: f64,
) -> ModePlanSummary {
    let planned = plan_mode_transition(
        mode,
        current_analysis,
        tail_grid,
        next_analysis,
        loudness,
        trailing_silence,
        head_entry_offset,
    );
    ModePlanSummary {
        requested_mode: mode,
        mode: planned.plan.mode,
        direction: planned.plan.direction,
        shape: planned.plan.shape,
        overlap_secs: planned.plan.overlap_target,
        min_overlap_secs: planned.plan.min_overlap,
        start_offset_b: planned.plan.start_offset_b,
        fallback_reason: planned.plan.fallback_reason,
        filter_tuning: planned.filter_tuning,
        handoff_fade_secs: (planned.plan.shape == TransitionShape::SequentialHandoff).then(|| {
            planned
                .plan
                .mode
                .smooth_handoff_fade_secs()
                .unwrap_or(planned.plan.overlap_target)
        }),
    }
}

async fn run_controller(
    ctx: AutoMixControllerContext,
    generation: u64,
    mode: AutoMixMode,
    source_path: String,
) {
    let (current_playback_path, next_playback_path) = {
        let g = ctx.gapless.lock().await;
        (
            g.current_playback_path.clone(),
            g.prepared.as_ref().map(|p| p.playback_path.clone()),
        )
    };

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
    let PlannedModeTransition {
        plan,
        wait_beat,
        filter_entry_offset,
        filter_tuning,
        current_bpm,
        next_bpm,
    } = plan_mode_transition(
        mode,
        current_analysis.as_deref(),
        tail_grid,
        next_analysis.as_deref(),
        loudness,
        trailing_silence,
        head_entry_offset,
    );

    // 框架不变量：连续混音方向的任何规划结果都不得退化为顺序静默交接；
    // 若未来新增规划分支破坏该约束，测试构建会立即暴露。
    debug_assert!(
        plan.direction != TransitionDirection::Continuous
            || plan.shape != TransitionShape::SequentialHandoff,
        "continuous AutoMix plan must never fall back to sequential handoff"
    );
    log_transition_plan(mode, &plan, wait_beat, current_bpm, next_bpm);

    finish_controller_wait(
        ctx,
        generation,
        mode,
        source_path,
        plan,
        wait_beat,
        filter_entry_offset,
        filter_tuning,
        loudness,
        trailing_silence,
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
    info!(
        "AutoMix plan{}: requested={} exec={} direction={} shape={} overlap={:.2}s min={:.2}s B entry={:.2}s align=({}) A_bpm={} B_bpm={}",
        fallback,
        requested_mode.as_str(),
        plan.mode.as_str(),
        direction,
        shape,
        plan.overlap_target,
        plan.min_overlap,
        plan.start_offset_b,
        alignment,
        a_bpm,
        b_bpm
    );
}

/// 控制器后半段：等待过渡起点（柔滑/滤波按剩余时长；节拍类等到拍点；直切等到曲尾附近拍点），
/// 再执行滤波交接或通用交叉淡化。
#[allow(clippy::too_many_arguments)]
async fn finish_controller_wait(
    ctx: AutoMixControllerContext,
    generation: u64,
    mode: AutoMixMode,
    source_path: String,
    plan: TransitionPlan,
    wait_beat: Option<BeatWait>,
    filter_entry_offset: f64,
    filter_tuning: Option<FilterTuning>,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
) {
    let mut beat_target: Option<f64> = None;
    loop {
        if ctx.automix.generation() != generation {
            return;
        }
        if ctx.automix.mode() != mode {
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
        let position = {
            let handle = ctx.handle.lock().await;
            handle.as_ref().map(|h| h.position()).unwrap_or(0.0)
        };
        let duration = ctx.state.read().await.duration;
        let remaining = duration.map(|d| d - position).unwrap_or(0.0);
        let audible_remaining = audible_remaining_secs(remaining, trailing_silence);

        match wait_beat.as_ref() {
            Some(BeatWait::Beat { grid, min_overlap }) => {
                if beat_target.is_none() && audible_remaining <= plan.overlap_target + 0.01 {
                    let delay = grid.time_to_next_beat(position);
                    if delay > 0.03 && audible_remaining - delay >= *min_overlap {
                        beat_target = Some(position + delay);
                    } else {
                        break;
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - BEAT_WAIT_EARLY_SECS {
                        break;
                    }
                }
            }
            Some(BeatWait::Phrase { grid, stride }) => {
                if beat_target.is_none() {
                    beat_target = phrase_boundary_target(
                        grid,
                        position,
                        audible_remaining,
                        *stride,
                        plan.min_overlap,
                    );
                    if beat_target.is_none() && audible_remaining <= plan.overlap_target {
                        break;
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - BEAT_WAIT_EARLY_SECS {
                        break;
                    }
                }
            }
            Some(BeatWait::LongBlend { grid }) => {
                if beat_target.is_none() {
                    beat_target = long_blend_start_target(
                        grid,
                        position,
                        audible_remaining,
                        plan.overlap_target,
                        plan.min_overlap,
                    );
                    if beat_target.is_none() && audible_remaining <= plan.overlap_target + 0.01 {
                        break;
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - BEAT_WAIT_EARLY_SECS {
                        break;
                    }
                }
            }
            Some(BeatWait::CutSweep(grid)) => {
                let lead = filter_tuning
                    .map(|tuning| tuning.total_secs)
                    .unwrap_or(CUT_SWEEP_TOTAL_SECS);
                if beat_target.is_none() {
                    beat_target = cut_sweep_start_target(grid, position, audible_remaining, lead);
                    if beat_target.is_none() && audible_remaining <= lead {
                        break;
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - BEAT_WAIT_EARLY_SECS {
                        break;
                    }
                }
            }
            Some(BeatWait::CutBeat(a)) => {
                if beat_target.is_none() {
                    if let Some(target) = cut_beat_target(a, position, audible_remaining) {
                        beat_target = Some(target);
                    }
                }
                if let Some(target) = beat_target {
                    if position >= target - BEAT_WAIT_EARLY_SECS {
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
            Some(target) => beat_wait_sleep(target, position, TICK),
            None => TICK,
        };
        tokio::time::sleep(sleep_for).await;
    }

    // 只在本次确实等待某个拍点目标时采样，供 P0-3 调度精度日志量化拍点偏差。
    let schedule_probe = if let Some(target) = beat_target {
        let exit_position = {
            let handle = ctx.handle.lock().await;
            handle.as_ref().map(|h| h.position()).unwrap_or(0.0)
        };
        let probe = transition_schedule_probe(target, exit_position, Instant::now());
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
            ctx.automix.mark_failed(generation, Some(source_path)).await;
            return;
        };
        if let Err(err) = run_filter_transition(
            &ctx,
            generation,
            &source_path,
            filter_entry_offset,
            loudness,
            trailing_silence,
            tuning,
        )
        .await
        {
            warn!("AutoMix 滤波冲切启动失败（{err}）；交回普通播放兜底");
            if ctx.automix.generation() == generation {
                ctx.automix.reset_filter();
            }
            ctx.automix.mark_failed(generation, Some(source_path)).await;
        }
        return;
    }

    if plan.shape == TransitionShape::SequentialHandoff {
        if let Err(err) = run_smooth_handoff_transition(&ctx, generation, &source_path, plan).await
        {
            warn!("AutoMix 顺序交接启动失败（{err}）；交回普通播放兜底");
            ctx.automix.mark_failed(generation, Some(source_path)).await;
        }
        return;
    }

    if let Err(err) =
        start_transition(&ctx, generation, &source_path, plan, false, schedule_probe).await
    {
        warn!("AutoMix 启动失败（{err}）；交回普通播放兜底");
        if ctx.automix.generation() == generation {
            ctx.automix.reset_filter();
        }
        ctx.automix.mark_failed(generation, Some(source_path)).await;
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
    mode: AutoMixMode,
    entry_offset: f64,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
) -> Result<FilterOverlapEntry, String> {
    let _play_guard = ctx.play_lock.lock().await;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".to_string());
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
    let Some(prepared) = g.prepared.take() else {
        return Err("no prepared next track".to_string());
    };
    let (app_state, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.duration)
    };
    if app_state != PlaybackState::Playing {
        g.prepared = Some(prepared);
        return Err("player not playing".to_string());
    }
    let position = handle_guard.as_ref().map(|h| h.position()).unwrap_or(0.0);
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
        return Err("no audio output manager".to_string());
    };
    let play_result = manager.play_on_other_deck(
        next_sound
            .volume(Decibels::SILENCE)
            .start_position(PlaybackPosition::Seconds(start_offset))
            .playback_rate(PlaybackRate(plan.rate_b)),
    );
    let (mut next_handle, new_deck, old_deck) = match play_result {
        Ok((handle, new_deck, old_deck)) => (handle, new_deck, old_deck),
        Err(e) => {
            drop(manager_guard);
            notify_prepare_failed(ctx, &next_source_path);
            return Err(format!("play next failed: {e}"));
        }
    };
    drop(manager_guard);
    let Some(outgoing_handle) = handle_guard.take() else {
        next_handle.stop(Tween::default());
        notify_prepare_failed(ctx, &next_source_path);
        return Err("no current sound handle".to_string());
    };
    *handle_guard = Some(next_handle);
    g.apply_promoted_track(next_playback_path, gain_b);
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
    ctx.automix.reset_deck_vocals();
    ctx.automix.set_current_fade(0.0);
    ctx.automix.set_current_extra_db(trim_db);
    ctx.automix.status.store(1, Ordering::Release);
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
    source_path: &str,
    entry_offset: f64,
    loudness: Option<TransitionLoudness>,
    trailing_silence: f64,
    tuning: FilterTuning,
) -> Result<(), String> {
    let mode = tuning.mode;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".to_string());
    }
    let (app_state, position, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.position, st.duration)
    };
    if app_state != PlaybackState::Playing {
        return Err("player not playing".to_string());
    }
    let actual_position = {
        let handle = ctx.handle.lock().await;
        handle.as_ref().map(|h| h.position()).unwrap_or(position)
    };
    let remaining = duration
        .map(|d| d - actual_position)
        .unwrap_or(tuning.total_secs);
    let audible_remaining = audible_remaining_secs(remaining, trailing_silence);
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
            return Err("transition superseded".to_string());
        }
        if ctx.automix.mode() != mode {
            return Err("mode changed".to_string());
        }
        let state = ctx.state.read().await.state;
        if state == PlaybackState::Stopped {
            return Err("player stopped".to_string());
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
        return Err("transition superseded".to_string());
    }
    if ctx.automix.mode() != mode {
        return Err("mode changed".to_string());
    }
    if ctx.state.read().await.state != PlaybackState::Playing {
        return Err("player not playing".to_string());
    }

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
            return Err("transition superseded".to_string());
        }
        if ctx.automix.mode() != mode {
            return Err("mode changed".to_string());
        }
        let state = ctx.state.read().await.state;
        if state == PlaybackState::Stopped {
            return Err("player stopped".to_string());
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
                mode,
                entry_offset,
                loudness,
                trailing_silence,
            )
            .await
            {
                Ok(entry) => overlap_entry = Some(entry),
                Err(err) => {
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
        return Err("transition superseded".to_string());
    }
    if ctx.automix.mode() != mode {
        return Err("mode changed".to_string());
    }
    if ctx.state.read().await.state != PlaybackState::Playing {
        return Err("player not playing".to_string());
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
        ctx.automix.reset_deck_vocals();
        ctx.automix.set_current_fade(1.0);
        ctx.automix.set_current_extra_db(0.0);
        ctx.automix.status.store(0, Ordering::Release);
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
    start_transition(ctx, generation, source_path, plan, true, None).await
}

/// 1-1/1-2/1-3 平滑顺序交接：先让当前曲在全频下平滑收束到静音，再让下一首
/// 从首个可听点以约 20ms 微淡入干声起播；两轨不重叠，保留原曲尾音与结束感，
/// 也避免两首歌的人声/前奏长时间互叠。
async fn run_smooth_handoff_transition(
    ctx: &AutoMixControllerContext,
    generation: u64,
    source_path: &str,
    plan: TransitionPlan,
) -> Result<(), String> {
    let mode = plan.mode;
    let target_fade = mode
        .smooth_handoff_fade_secs()
        .ok_or_else(|| "not a sequential smooth mode".to_string())?;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".to_string());
    }
    let (app_state, position, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.position, st.duration)
    };
    if app_state != PlaybackState::Playing {
        return Err("player not playing".to_string());
    }
    let actual_position = {
        let handle = ctx.handle.lock().await;
        handle.as_ref().map(|h| h.position()).unwrap_or(position)
    };
    let remaining = duration.map(|d| d - actual_position).unwrap_or(target_fade);
    let audible_remaining = audible_remaining_secs(remaining, plan.trailing_silence);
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
            return Err("transition superseded".to_string());
        }
        if ctx.automix.mode() != mode {
            return Err("mode changed".to_string());
        }
        let state = ctx.state.read().await.state;
        if state == PlaybackState::Stopped {
            return Err("player stopped".to_string());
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
        return Err("transition superseded".to_string());
    }
    if ctx.automix.mode() != mode {
        return Err("mode changed".to_string());
    }
    if ctx.state.read().await.state != PlaybackState::Playing {
        return Err("player not playing".to_string());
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
        "AutoMix {} smooth entry: next track starts dry after old track faded (offset {:.2}s)",
        mode.as_str(),
        plan.start_offset_b
    );
    start_transition(ctx, generation, source_path, entry_plan, true, None).await
}

/// 下一首预解码已被 AutoMix 消费但无法起播时，通知前端重置 gapless 准备 key，
/// 与 Gapless 调度失败路径（C-18）保持一致，便于重新预解码下一首。
fn notify_prepare_failed(ctx: &AutoMixControllerContext, source_path: &str) {
    let _ = ctx.app_handle.emit(
        "gapless_schedule_failed",
        serde_json::json!({ "path": source_path }),
    );
}

/// 启动一次双 deck 过渡：把下一首以静音起播并提升为当前句柄，旧曲移入 outgoing 后按等功率曲线淡化。
async fn start_transition(
    ctx: &AutoMixControllerContext,
    generation: u64,
    source_path: &str,
    plan: TransitionPlan,
    old_already_silent: bool,
    schedule_probe: Option<TransitionScheduleProbe>,
) -> Result<(), String> {
    let _play_guard = ctx.play_lock.lock().await;
    if ctx.automix.generation() != generation {
        return Err("transition superseded".to_string());
    }
    let mut handle_guard = ctx.handle.lock().await;
    let mut g = ctx.gapless.lock().await;
    let Some(prepared) = g.prepared.take() else {
        return Err("no prepared next track".to_string());
    };
    let (app_state, duration) = {
        let st = ctx.state.read().await;
        (st.state, st.duration)
    };
    if app_state != PlaybackState::Playing {
        g.prepared = Some(prepared);
        return Err("player not playing".to_string());
    }
    let position = handle_guard.as_ref().map(|h| h.position()).unwrap_or(0.0);
    let remaining = duration
        .map(|d| d - position)
        .unwrap_or(plan.overlap_target);
    let audible_remaining = audible_remaining_secs(remaining, plan.trailing_silence);
    let gain_a = g.current_gain_db;
    let PreparedNext {
        source_path: next_source_path,
        playback_path: next_playback_path,
        sound: next_sound,
        duration: next_duration,
        gain_db: gain_b,
    } = prepared;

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
        next_duration.map(|duration| duration - start_offset),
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
            sound: next_sound,
            duration: next_duration,
            gain_db: gain_b,
        });
        return Err("no audio output manager".to_string());
    };
    // 起播参数随 StreamingSoundData 一次性下发：从静音与目标位置/倍率开始，
    // 避免先以默认音量起播再补 set_volume/seek 造成的首帧漏音或时序抖动。
    // 下一首放到另一条空闲 Deck，旧曲留在原 Deck，便于独立处理旧曲人声频段。
    let schedule_capture = schedule_probe.map(|probe| {
        let start_at = Instant::now();
        let start_position = handle_guard
            .as_ref()
            .map(|h| h.position())
            .unwrap_or(position);
        (probe, start_position, start_at)
    });
    let play_result = manager.play_on_other_deck(
        next_sound
            .volume(Decibels::SILENCE)
            .start_position(PlaybackPosition::Seconds(start_offset))
            .playback_rate(PlaybackRate(plan.rate_b)),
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
            return Err(format!("play next failed: {e}"));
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
        return Err("no current sound handle".to_string());
    };

    // 提升下一首为当前曲目
    *handle_guard = Some(next_handle);
    g.apply_promoted_track(next_playback_path, gain_b);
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
    ctx.automix.reset_deck_vocals();
    ctx.automix.set_current_fade(0.0);
    ctx.automix.set_current_extra_db(0.0);
    ctx.automix.status.store(1, Ordering::Release);
    if old_already_silent {
        // 旧曲已完全淡出：下一首干声微淡入后即完成交接，不进入双轨等功率/限幅阶段。
        ctx.automix.set_current_fade(1.0);
        ctx.automix.status.store(0, Ordering::Release);
        ctx.automix.set_limiter_enabled(false);
        if dry_entry_trim_db <= -0.05 {
            spawn_dry_entry_match_release(ctx, generation, gain_b, dry_entry_trim_db);
        }
        info!(
            "AutoMix {} transition started (dry entry after silent outgoing, offset {:.2}s, loudness trim {:.2}dB, src {})",
            plan.mode.as_str(),
            start_offset,
            dry_entry_trim_db,
            source_path
        );
        return Ok(());
    }
    info!(
        "AutoMix {} transition started (overlap {:.2}s, rate {:.3}, offset {:.2}s, vocal_duck {:.2}dB, src {})",
        plan.mode.as_str(),
        overlap,
        plan.rate_b,
        start_offset,
        mix.map(|m| m.vocal_duck_db).unwrap_or(VOCAL_DUCK_MAX_DB),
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
        plan.restores_rate(),
        plan.mode,
        mix,
        previous_deck,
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
    restore_rate: bool,
    mode: AutoMixMode,
    mix: Option<TransitionMix>,
    outgoing_deck: u8,
) {
    let mut elapsed = 0.0f64;
    let mut last = Instant::now();
    let vocal_duck_max_db = mix.map(|m| m.vocal_duck_db).unwrap_or(VOCAL_DUCK_MAX_DB);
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
        // 正常收尾：主句柄恢复目标音量与 1.0× 原速，停止并释放 outgoing。
        let volume = ctx.state.read().await.volume;
        ctx.automix.set_current_extra_db(0.0);
        {
            let mut handle = ctx.handle.lock().await;
            if let Some(h) = handle.as_mut() {
                h.set_volume(effective_decibels(volume, gain_b), Tween::default());
                if restore_rate {
                    h.set_playback_rate(PlaybackRate(1.0), rate_restore_tween());
                } else {
                    h.set_playback_rate(PlaybackRate(1.0), Tween::default());
                }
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
        ctx.automix.reset_deck_vocals();
        ctx.automix.status.store(0, Ordering::Release);
        ctx.automix.set_current_fade(1.0);
        ctx.automix.set_limiter_enabled(false);
        info!("AutoMix {} transition finished", mode.as_str());
    }
}

/// 准备下一首时维护失败兜底标记：同一首曲目上次 AutoMix 失败后保持兜底，
/// 不反复重试；准备其他下一首时清除旧标记，允许再次尝试 AutoMix。
pub async fn note_prepared(automix: &AutoMixShared, source_path: &str) {
    automix.clear_failed_for_other_source(source_path).await;
}

#[cfg(test)]
mod tests {
    use super::*;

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
        *shared.prewarm_progress.lock().await =
            AutoMixPrewarmProgress::running(paths.len(), run_id);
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
    fn rate_restore_uses_long_eased_tween() {
        let tween = rate_restore_tween();
        assert_eq!(tween.duration, Duration::from_millis(2400));
        assert_eq!(tween.easing, Easing::InOutPowf(2.0));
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
            analysis_paths_for_mode(AutoMixMode::SmoothNatural, Some("a.flac"), "b.flac")
                .is_empty()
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
        };
        let aligned =
            plan_beat_aligned_entry(Some(&current), None, Some(&next), 0.0).expect("planned");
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
        let target =
            long_blend_start_target(&beat_only, 0.0, 20.0, 12.0, 1.0).expect("beat target");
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
        };

        // 同速：完整 12s 乐句对齐长融，不降级。
        let same = make_next(120.0);
        let (plan, wait) =
            plan_smooth_long_transition(spec, Some(grid), Some(&same), 0.5, None, 0.0);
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

        // 2.5% 曲速差：12s 超出 1/4 拍漂移上限，自动收紧为相位安全长融（约 5s）。
        let close = make_next(123.0);
        let (plan, wait) =
            plan_smooth_long_transition(spec, Some(grid), Some(&close), 0.5, None, 0.0);
        assert_eq!(plan.mode, AutoMixMode::SmoothLong);
        assert_eq!(plan.fallback_reason, Some("tempo_capped_long_blend"));
        assert!(plan.overlap_target >= SMOOTH_LONG_MIN_COMPAT_OVERLAP_SECS);
        assert!(plan.overlap_target < SMOOTH_LONG_OVERLAP_SECS);
        assert!(matches!(wait, Some(BeatWait::LongBlend { .. })));

        // 5% 曲速差：长融安全窗口不足 3s，降级到 2-2 强拍快接。
        let quick = make_next(126.0);
        let (plan, wait) =
            plan_smooth_long_transition(spec, Some(grid), Some(&quick), 0.5, None, 0.0);
        assert_eq!(plan.mode, AutoMixMode::BeatQuick);
        assert_eq!(plan.direction, TransitionDirection::Continuous);
        assert_eq!(plan.shape, TransitionShape::EqualPowerCrossfade);
        assert_eq!(plan.fallback_reason, Some("tempo_fallback_to_beat_quick"));
        assert!(plan.overlap_target >= 2.0 && plan.overlap_target < 3.0);
        assert!(matches!(wait, Some(BeatWait::Beat { .. })));

        // 20% 曲速差：连 2s 拍点叠合都不安全，退到曲尾 0.3s 连续微切，绝不静默断层。
        let far = make_next(150.0);
        let (plan, wait) =
            plan_smooth_long_transition(spec, Some(grid), Some(&far), 0.5, None, 0.0);
        assert_eq!(plan.mode, AutoMixMode::CutBeat);
        assert_eq!(plan.direction, TransitionDirection::Continuous);
        assert_eq!(plan.fallback_reason, Some("tempo_incompatible"));
        assert_close(plan.overlap_target, CUT_BEAT_OVERLAP_SECS, 1e-9, "tail cut");
        assert!(wait.is_none());

        // 无可靠拍点（如慢歌/纯氛围）：保留 12s 连续长融，从首个可听点进入并标记原因。
        let (plan, wait) = plan_smooth_long_transition(spec, None, Some(&same), 0.5, None, 0.0);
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

    #[test]
    fn only_tempo_matched_plans_restore_rate() {
        let mut matched =
            TransitionPlan::from_spec(AutoMixMode::Beat, AutoMixMode::Beat.spec(), 0.0, None, 0.0);
        matched.rate_b = 1.04;
        assert!(matched.restores_rate());
        for mode in [AutoMixMode::BeatQuick, AutoMixMode::CutBeat] {
            let plan = TransitionPlan::from_spec(mode, mode.spec(), 0.0, None, 0.0);
            assert_eq!(plan.rate_b, 1.0);
            assert!(!plan.restores_rate());
        }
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
        }
    }

    #[tokio::test]
    async fn analysis_index_persists_to_sqlite_and_invalidates_on_file_change() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let audio_path = tmp.path().join("persist.wav");
        std::fs::write(&audio_path, b"original-audio-bytes").expect("write fixture");
        let path = audio_path.to_string_lossy().to_string();
        let (db, _db_tmp) = crate::database::test_support::setup_db().await;

        let analysis = test_analysis(128.0);
        let writer = AutoMixShared::with_database(db.clone());
        writer.persist_analysis(&path, &analysis).await;

        // 全新实例（模拟重启）从 SQLite 懒加载索引，不再重新解码。
        let reader = AutoMixShared::with_database(db.clone());
        let loaded = reader
            .persisted_analysis(&path)
            .await
            .expect("分析结果应从数据库恢复");
        assert_eq!(loaded, analysis);
        let (bpms, analyzed) = reader.producer_analysis_snapshot().await;
        assert_eq!(bpms.get(&path), Some(&128.0));
        assert!(analyzed.contains(&path));

        // 文件内容/大小变化后指纹失效，不再返回旧分析。
        std::fs::write(&audio_path, b"changed-audio-bytes-longer").expect("rewrite fixture");
        let stale_reader = AutoMixShared::with_database(db);
        assert!(stale_reader.persisted_analysis(&path).await.is_none());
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
}
