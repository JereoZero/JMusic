//! AutoMix 档位定义、声明式 ModeSpec、时长常量与滤波家族参数表。

use std::time::Duration;

use super::dsp::{cut_sweep_phases, filter_fast_phases, filter_light_phases, filter_phases};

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

    pub(crate) fn to_u8(self) -> u8 {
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

    pub(crate) fn from_u8(value: u8) -> Self {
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
    pub(crate) fn smooth_handoff_fade_secs(self) -> Option<f64> {
        self.spec().sequential_fade_secs
    }

    /// 是否必须对下一首做节拍/强起音分析。
    pub(crate) fn needs_next_beat_analysis(self) -> bool {
        self.spec().alignment != TransitionAlignment::Tail
    }

    /// 进度循环提前启动控制器的可听剩余窗口（秒）。
    pub(crate) fn arm_window_secs(self) -> f64 {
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
pub(crate) const SMOOTH_LONG_ARM_WINDOW_SECS: f64 = 16.0;
/// 1-4 长融在曲速差导致相位漂移超限时，仍保留为长融的最小相位安全重叠；
/// 低于该窗口则降级到 2-2 强拍快接，而不是把 1-4 无声地变成 1 秒短叠。
pub(crate) const SMOOTH_LONG_MIN_COMPAT_OVERLAP_SECS: f64 = 3.0;
/// 1-1/1-2/1-3 采用“先收束、后进入”的顺序交接：旧曲先平滑淡出到静音，下一首再从曲首进入，
/// 不再做长时间全频等功率重叠，避免两首歌人声与前奏互叠并保留原曲结束感。
pub(crate) const SMOOTH_STANDARD_HANDOFF_SECS: f64 = 2.4;
pub(crate) const SMOOTH_SHORT_HANDOFF_SECS: f64 = 1.4;
pub(crate) const SMOOTH_NATURAL_HANDOFF_SECS: f64 = 0.7;
/// 顺序交接极晚启动时的最小淡出时长（秒）。
pub(crate) const MIN_SMOOTH_HANDOFF_SECS: f64 = 0.2;
/// 2-2 强拍快接的目标重叠时长（秒）。
pub const BEAT_QUICK_OVERLAP_SECS: f64 = 3.0;
/// 2-3 乐句长混的目标重叠时长（秒）。
pub const PHRASE_OVERLAP_SECS: f64 = 8.0;
/// 2-4 乐句快接的目标重叠时长（秒）。
pub const PHRASE_QUICK_OVERLAP_SECS: f64 = 3.0;
/// 乐句/小节档位等待最后边界时至少保留的可听重叠（秒），避免边界太贴曲尾。
pub(crate) const PHRASE_MIN_OVERLAP_SECS: f64 = 1.0;
pub(crate) const PHRASE_QUICK_MIN_OVERLAP_SECS: f64 = 2.0;
/// 提前启动控制器的窗口：需覆盖四小节乐句周期（70 BPM 约 13.7s）加分析余量。
pub(crate) const PHRASE_ARM_WINDOW_SECS: f64 = 24.0;
pub(crate) const PHRASE_QUICK_ARM_WINDOW_SECS: f64 = 8.0;
/// 4-1 强拍直切的目标交叉时长（秒）。
pub const CUT_BEAT_OVERLAP_SECS: f64 = 0.3;
/// 4-2 短扫切：曲尾拍点前低通扫频 + 淡出总时长约 1.5 秒（扫频 1.2s + 淡出 0.3s）。
pub const CUT_SWEEP_TOTAL_SECS: f64 = 1.5;
pub(crate) const CUT_SWEEP_FLOOR_HZ: f64 = 720.0;
pub(crate) const CUT_SWEEP_RES_START: f64 = 0.08;
pub(crate) const CUT_SWEEP_RES_END: f64 = 0.32;
pub(crate) const CUT_SWEEP_MIN_OVERLAP_SECS: f64 = 0.6;
pub(crate) const CUT_SWEEP_ARM_WINDOW_SECS: f64 = 3.0;
/// 普通柔滑/回退路径的最小重叠时长（秒）。
pub(crate) const MIN_SMOOTH_OVERLAP_SECS: f64 = 1.0;
/// 自然收尾档位在极短剩余下的最小微叠时长（秒）。
pub(crate) const MIN_SMOOTH_NATURAL_OVERLAP_SECS: f64 = 0.25;
/// 强拍直切允许压缩到的最小交叉时长（秒），极晚启动时仍可完成微淡入。
pub(crate) const MIN_CUT_OVERLAP_SECS: f64 = 0.08;
/// 进度循环提前启动控制器的余量（秒）。
pub(crate) const ARM_LEAD_MARGIN_SECS: f64 = 0.35;
pub(crate) const TICK: Duration = Duration::from_millis(16);
/// 2-1 贴拍融合：剩余不足 4 秒时不再等待下一个拍点，避免过渡过短。
pub(crate) const MIN_BEAT_OVERLAP_SECS: f64 = 4.0;
/// 2-2 强拍快接：剩余不足 2 秒时不再等待下一个拍点。
pub(crate) const MIN_BEAT_QUICK_OVERLAP_SECS: f64 = 2.0;
/// 节拍融合：过渡结束后恢复原速的渐变时长（毫秒）。
/// 约一小节（120 BPM 下 4 拍 = 2s），采用缓入缓出，避免 600ms 线性变速产生明显的“拉回原速”音高滑移。
pub(crate) const RATE_RESTORE_MS: u64 = 2400;
/// 分析缓存上限，按最近最少使用淘汰（覆盖当前曲、下一首与最近切歌历史）。
pub(crate) const ANALYSIS_CACHE_CAP: usize = 24;
/// 同时进行的后台解码分析任务上限，避免用户连续切歌时多个 45s 音频分析争抢 CPU 影响播放。
pub(crate) const ANALYSIS_MAX_CONCURRENCY: usize = 2;
/// 整库后台预热进度事件名（Pro 构建；前端据此更新后台预热门控状态）。
pub const AUTOMIX_PREWARM_PROGRESS_EVENT: &str = "automix_prewarm_progress";

/// 滤波冲切：打开状态截止频率与 3-1 扫频终点频率（Hz）。
pub const FILTER_OPEN_HZ: f64 = 20_000.0;
/// 3-1 标准滤波截止下限提高到 520Hz，避免扫到过低频段产生电话音/闷堵。
pub const FILTER_CLOSED_HZ: f64 = 520.0;
/// 3-1 标准滤波：曲尾先做低通扫频，再在低通中把旧曲淡出到静音，扫频 1.2–6 秒、交接 0.4–1.4 秒。
pub(crate) const FILTER_DROP_REMAINING_SECS: f64 = 2.0;
pub(crate) const FILTER_SWEEP_MIN_SECS: f64 = 1.2;
pub(crate) const FILTER_SWEEP_MAX_SECS: f64 = 6.0;
pub(crate) const FILTER_HANDOFF_MIN_SECS: f64 = 0.4;
pub(crate) const FILTER_HANDOFF_MAX_SECS: f64 = 1.4;
pub(crate) const FILTER_RES_START: f64 = 0.08;
/// 共振上限从 0.72 降到 0.32，去掉电吉他/电话音式的音色染色。
pub(crate) const FILTER_RES_END: f64 = 0.32;
/// 3-2 快速滤波：总交接约 2.4 秒，扫频更短、截止频率与共振更克制，减少过度闷堵。
pub(crate) const FILTER_FAST_TOTAL_SECS: f64 = 2.4;
pub(crate) const FILTER_FAST_CUTOFF_FLOOR_HZ: f64 = 700.0;
pub(crate) const FILTER_FAST_RES_START: f64 = 0.08;
pub(crate) const FILTER_FAST_RES_END: f64 = 0.36;
pub(crate) const FILTER_FAST_HANDOFF_MIN_SECS: f64 = 0.4;
pub(crate) const FILTER_FAST_HANDOFF_MAX_SECS: f64 = 0.8;
/// 3-3 轻量长扫：总交接约 12 秒，更早开始浅低通缓慢收紧，降低共振并保持更长交接。
pub(crate) const FILTER_LIGHT_TOTAL_SECS: f64 = 12.0;
pub(crate) const FILTER_LIGHT_CUTOFF_FLOOR_HZ: f64 = 560.0;
pub(crate) const FILTER_LIGHT_RES_START: f64 = 0.06;
pub(crate) const FILTER_LIGHT_RES_END: f64 = 0.30;
pub(crate) const FILTER_LIGHT_HANDOFF_MIN_SECS: f64 = 1.8;
pub(crate) const FILTER_LIGHT_HANDOFF_MAX_SECS: f64 = 2.4;
/// 滤波交接阶段的最小淡入时长（秒）；交接本身 0.4–1.4 秒，极短下一首时仍保留 0.25 秒。
pub(crate) const MIN_FILTER_HANDOFF_SECS: f64 = 0.25;

/// 滤波家族各档位的扫频/交接与音色参数。
#[derive(Debug, Clone, Copy)]
pub(crate) struct FilterTuning {
    pub(crate) mode: AutoMixMode,
    /// 等待与总重叠上限（秒）。
    pub(crate) total_secs: f64,
    /// 极晚启动时至少保留的扫频 + 交接总时长（秒）。
    pub(crate) min_overlap_secs: f64,
    /// 扫频终点截止频率（Hz）。
    pub(crate) cutoff_floor_hz: f64,
    pub(crate) resonance_start: f64,
    pub(crate) resonance_end: f64,
}

impl FilterTuning {
    #[cfg(test)]
    pub(crate) fn cutoff_floor_hz(&self) -> f64 {
        self.cutoff_floor_hz
    }

    pub(crate) fn for_mode(mode: AutoMixMode) -> Option<Self> {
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
