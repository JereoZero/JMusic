#[cfg(feature = "pro-formats")]
use std::{
    sync::{Arc, Mutex as StdMutex},
    time::Duration,
};

#[cfg(feature = "pro-formats")]
use super::automix_limiter::{AutoMixLimiterBuilder, AutoMixLimiterHandle};
use kira::{
    backend::cpal::CpalBackendSettings, AudioManager, AudioManagerSettings, DefaultBackend,
};
#[cfg(feature = "pro-formats")]
use kira::{
    effect::{
        eq_filter::{EqFilterBuilder, EqFilterHandle, EqFilterKind},
        filter::{FilterBuilder, FilterHandle, FilterMode},
    },
    sound::SoundData,
    track::{MainTrackBuilder, TrackBuilder, TrackHandle},
    Decibels, Mix, PlaySoundError, Tween,
};

/// 旧曲人声频段做轻量衰减的均衡器中心频率（Hz）与带宽 Q：覆盖约 1–4 kHz，
/// 对 200 Hz 以下的鼓/贝斯基本无影响。
#[cfg(feature = "pro-formats")]
const VOCAL_DUCK_CENTER_HZ: f64 = 2_200.0;
#[cfg(feature = "pro-formats")]
const VOCAL_DUCK_Q: f64 = 0.8;
/// 低频所有权交换（bass swap）使用 120 Hz 低架均衡：扫掉旧曲/新曲的底鼓与贝斯低频，
/// 避免双轨叠合时两套低频互撞；不影响 1–4 kHz 人声衰减与中高频清晰度。
#[cfg(feature = "pro-formats")]
const BASS_SWAP_CENTER_HZ: f64 = 120.0;
#[cfg(feature = "pro-formats")]
const BASS_SWAP_Q: f64 = 0.707;

/// 可共享的 Deck 混音均衡句柄：AudioEngine 与 AutoMix 控制器共同持有，
/// 前者在复用 Deck 时复位，后者只自动化旧曲/新曲所在 Deck 的人声钟形与低频低架均衡。
#[cfg(feature = "pro-formats")]
#[derive(Clone)]
pub(super) struct DeckEqHandle {
    vocal: Arc<StdMutex<EqFilterHandle>>,
    bass: Arc<StdMutex<EqFilterHandle>>,
}

#[cfg(feature = "pro-formats")]
impl DeckEqHandle {
    pub(super) fn set_gain_db(&self, gain_db: f64, tween: Tween) {
        if let Ok(mut handle) = self.vocal.lock() {
            handle.set_gain(Decibels(gain_db as f32), tween);
        }
    }

    pub(super) fn set_bass_gain_db(&self, gain_db: f64, tween: Tween) {
        if let Ok(mut handle) = self.bass.lock() {
            handle.set_gain(Decibels(gain_db as f32), tween);
        }
    }

    pub(super) fn reset_dry(&self) {
        let instant = Tween {
            duration: Duration::ZERO,
            ..Default::default()
        };
        if let Ok(mut handle) = self.vocal.lock() {
            handle.set_gain(Decibels(0.0), instant);
        }
        if let Ok(mut handle) = self.bass.lock() {
            handle.set_gain(Decibels(0.0), instant);
        }
    }
}

#[cfg(feature = "pro-formats")]
struct DeckRoute {
    track: TrackHandle,
    /// 每条 Deck 独立低通：短重叠交接时旧曲 Deck 保持低通淡出，新曲 Deck 干声淡入，
    /// 互不串扰；常规播放时保持纯干声（Mix::DRY）。
    filter: DeckFilterHandle,
    /// 每条 Deck 独立的人声钟形均衡与低频低架均衡；常规播放保持 0 dB 干声。
    eq: DeckEqHandle,
}

/// 单条 Deck 的低通滤波句柄：AutoMix 只自动化旧曲所在 Deck，新曲 Deck 始终干声。
#[cfg(feature = "pro-formats")]
#[derive(Clone)]
pub(super) struct DeckFilterHandle {
    inner: Arc<StdMutex<FilterHandle>>,
}

#[cfg(feature = "pro-formats")]
impl DeckFilterHandle {
    pub(super) fn with<R>(&self, f: impl FnOnce(&mut FilterHandle) -> R) -> Option<R> {
        let mut handle = self.inner.lock().ok()?;
        Some(f(&mut handle))
    }

    pub(super) fn reset_dry(&self) {
        self.with(|fh| {
            fh.set_mode(FilterMode::LowPass);
            fh.set_cutoff(20_000.0, Tween::default());
            fh.set_resonance(0.0, Tween::default());
            fh.set_mix(Mix::DRY, Tween::default());
        });
    }
}

/// Pro 版播放引擎：所有曲目走两条独立 Deck 子轨，主轨只保留过渡期限幅器。
/// 每条 Deck 自带独立低通与人声频段均衡；AutoMix 叠合时旧曲与新曲分处不同 Deck，
/// 因此低通扫频/淡出只作用于旧曲 Deck，新曲 Deck 始终干声进入。
#[cfg(feature = "pro-formats")]
pub(super) struct AudioEngine {
    /// 仅用于维持 Kira AudioManager 生命周期；所有曲目通过下方 Deck 子轨播放。
    _manager: AudioManager<DefaultBackend>,
    decks: [DeckRoute; 2],
    active_deck: u8,
}

#[cfg(feature = "pro-formats")]
impl AudioEngine {
    #[must_use]
    pub(super) fn deck_eq_handles(&self) -> [DeckEqHandle; 2] {
        [self.decks[0].eq.clone(), self.decks[1].eq.clone()]
    }

    #[must_use]
    pub(super) fn active_deck(&self) -> u8 {
        self.active_deck
    }

    /// 常规播放（新曲与旧曲不重叠）：在当前 Deck 上起播，并把该 Deck 的滤波与均衡器复位为干声。
    pub(super) fn play<D: SoundData>(
        &mut self,
        sound_data: D,
    ) -> Result<D::Handle, PlaySoundError<D::Error>> {
        let deck = &mut self.decks[self.active_deck as usize];
        deck.filter.reset_dry();
        deck.eq.reset_dry();
        deck.track.play(sound_data)
    }

    /// AutoMix 交接：在另一条空闲 Deck 上起播下一首，返回新句柄与 (新 Deck, 旧 Deck) 索引。
    /// 旧曲仍在原 Deck 发声，随后可独立处理其滤波/人声频段衰减；目标 Deck 起播前复位为干声。
    pub(super) fn play_on_other_deck<D: SoundData>(
        &mut self,
        sound_data: D,
    ) -> Result<(D::Handle, u8, u8), PlaySoundError<D::Error>> {
        let previous = self.active_deck;
        let next = 1 - previous;
        let deck = &mut self.decks[next as usize];
        deck.filter.reset_dry();
        deck.eq.reset_dry();
        let handle = deck.track.play(sound_data)?;
        self.active_deck = next;
        Ok((handle, next, previous))
    }
}

#[cfg_attr(feature = "aura-beta", allow(dead_code))]
#[derive(Debug, Clone, serde::Serialize)]
pub struct OutputDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

pub(super) fn resolve_output_device(
    device_id: Option<&str>,
) -> Result<Option<cpal::Device>, String> {
    use cpal::traits::{DeviceTrait, HostTrait};
    let Some(id_str) = device_id.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let host = cpal::default_host();
    let parsed: cpal::DeviceId = id_str
        .parse()
        .map_err(|e| format!("音频输出设备 ID 无效: {e}"))?;
    let device = host
        .device_by_id(&parsed)
        .ok_or_else(|| "找不到所选音频输出设备（可能已拔出）".to_string())?;
    // 提前确认该设备能作为输出打开
    device
        .default_output_config()
        .map_err(|e| format!("音频输出设备不可用: {e}"))?;
    Ok(Some(device))
}

/// 音频管理器与（Pro 版）两条 Deck 的独立低通、过渡期峰值限幅句柄。
pub(super) struct BuiltAudioManager {
    manager: AudioManager<DefaultBackend>,
    #[cfg(feature = "pro-formats")]
    limiter: AutoMixLimiterHandle,
    #[cfg(feature = "pro-formats")]
    decks: [DeckRoute; 2],
}

impl BuiltAudioManager {
    #[cfg(feature = "pro-formats")]
    pub(super) fn into_parts(self) -> (AudioEngine, [DeckFilterHandle; 2], AutoMixLimiterHandle) {
        let Self {
            manager,
            limiter,
            decks,
        } = self;
        let filters = [decks[0].filter.clone(), decks[1].filter.clone()];
        (
            AudioEngine {
                _manager: manager,
                decks,
                active_deck: 0,
            },
            filters,
            limiter,
        )
    }

    #[cfg(not(feature = "pro-formats"))]
    pub(super) fn into_parts(self) -> AudioManager<DefaultBackend> {
        self.manager
    }
}

#[cfg(feature = "pro-formats")]
fn build_deck(manager: &mut AudioManager<DefaultBackend>) -> Result<DeckRoute, String> {
    let mut builder = TrackBuilder::new();
    let filter = builder.add_effect(
        FilterBuilder::new()
            .mode(FilterMode::LowPass)
            .cutoff(20_000.0)
            .resonance(0.0)
            .mix(Mix::DRY),
    );
    let vocal = builder.add_effect(EqFilterBuilder::new(
        EqFilterKind::Bell,
        VOCAL_DUCK_CENTER_HZ,
        Decibels(0.0),
        VOCAL_DUCK_Q,
    ));
    let bass = builder.add_effect(EqFilterBuilder::new(
        EqFilterKind::LowShelf,
        BASS_SWAP_CENTER_HZ,
        Decibels(0.0),
        BASS_SWAP_Q,
    ));
    let track = manager
        .add_sub_track(builder)
        .map_err(|e| format!("创建 AutoMix 分轨失败: {e}"))?;
    Ok(DeckRoute {
        track,
        filter: DeckFilterHandle {
            inner: Arc::new(StdMutex::new(filter)),
        },
        eq: DeckEqHandle {
            vocal: Arc::new(StdMutex::new(vocal)),
            bass: Arc::new(StdMutex::new(bass)),
        },
    })
}

pub(super) fn build_audio_manager(
    device: Option<cpal::Device>,
) -> Result<BuiltAudioManager, String> {
    let backend_settings = CpalBackendSettings {
        device,
        config: None,
    };
    #[cfg(feature = "pro-formats")]
    {
        // Pro 版主轨只预挂过渡期启用的样本级前瞻峰值限幅器，限制双 Deck 混合输出峰值；
        // 低通滤波下放到每条 Deck，短重叠交接时旧曲低通淡出与新曲干声淡入互不串扰。
        let mut main_track_builder = MainTrackBuilder::new();
        let limiter = main_track_builder.add_effect(AutoMixLimiterBuilder::new());
        let settings = AudioManagerSettings::<DefaultBackend> {
            backend_settings,
            main_track_builder,
            ..Default::default()
        };
        let mut manager = AudioManager::<DefaultBackend>::new(settings)
            .map_err(|e| format!("初始化音频输出失败: {e}"))?;
        let decks = [build_deck(&mut manager)?, build_deck(&mut manager)?];
        Ok(BuiltAudioManager {
            manager,
            limiter,
            decks,
        })
    }
    #[cfg(not(feature = "pro-formats"))]
    {
        let settings = AudioManagerSettings::<DefaultBackend> {
            backend_settings,
            ..Default::default()
        };
        let manager = AudioManager::<DefaultBackend>::new(settings)
            .map_err(|e| format!("初始化音频输出失败: {e}"))?;
        Ok(BuiltAudioManager { manager })
    }
}

/// 列出当前系统可用的音频输出设备。
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
pub fn list_output_devices() -> Result<Vec<OutputDeviceInfo>, String> {
    use cpal::traits::{DeviceTrait, HostTrait};
    let host = cpal::default_host();
    let default_id = host
        .default_output_device()
        .and_then(|d| d.id().ok())
        .map(|id| id.to_string());
    let devices = host
        .output_devices()
        .map_err(|e| format!("枚举音频输出设备失败: {e}"))?;
    let mut result = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for device in devices {
        let Ok(id) = device.id() else {
            continue;
        };
        let id = id.to_string();
        if !seen.insert(id.clone()) {
            continue;
        }
        let name = device
            .description()
            .map(|d| d.name().to_string())
            .unwrap_or_else(|_| "未知音频设备".to_string());
        let is_default = default_id.as_deref() == Some(id.as_str());
        result.push(OutputDeviceInfo {
            id,
            name,
            is_default,
        });
    }
    Ok(result)
}
