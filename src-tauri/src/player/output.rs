#[cfg(feature = "pro-formats")]
use super::automix_limiter::{AutoMixLimiterBuilder, AutoMixLimiterHandle};
use kira::{
    backend::cpal::CpalBackendSettings, AudioManager, AudioManagerSettings, DefaultBackend,
};
#[cfg(feature = "pro-formats")]
use kira::{
    effect::filter::{FilterBuilder, FilterHandle, FilterMode},
    track::MainTrackBuilder,
    Mix,
};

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

/// 音频管理器与（Pro 版）主轨 AutoMix 滤波、过渡期峰值限幅句柄。
pub(super) struct BuiltAudioManager {
    manager: AudioManager<DefaultBackend>,
    #[cfg(feature = "pro-formats")]
    filter: FilterHandle,
    #[cfg(feature = "pro-formats")]
    limiter: AutoMixLimiterHandle,
}

impl BuiltAudioManager {
    #[cfg(feature = "pro-formats")]
    pub(super) fn into_parts(
        self,
    ) -> (
        AudioManager<DefaultBackend>,
        FilterHandle,
        AutoMixLimiterHandle,
    ) {
        (self.manager, self.filter, self.limiter)
    }

    #[cfg(not(feature = "pro-formats"))]
    pub(super) fn into_parts(self) -> AudioManager<DefaultBackend> {
        self.manager
    }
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
        // Pro 版在主轨预挂两只效果器：
        // 1. 低通滤波器：初始纯干声（Mix::DRY），供 AutoMix 滤波冲切档位实时自动化；
        // 2. 仅过渡期启用的样本级前瞻峰值限幅器：位于滤波之后，限制最终混合输出峰值。
        let mut main_track_builder = MainTrackBuilder::new();
        let filter = main_track_builder.add_effect(
            FilterBuilder::new()
                .mode(FilterMode::LowPass)
                .cutoff(20_000.0)
                .resonance(0.0)
                .mix(Mix::DRY),
        );
        let limiter = main_track_builder.add_effect(AutoMixLimiterBuilder::new());
        let settings = AudioManagerSettings::<DefaultBackend> {
            backend_settings,
            main_track_builder,
            ..Default::default()
        };
        let manager = AudioManager::<DefaultBackend>::new(settings)
            .map_err(|e| format!("初始化音频输出失败: {e}"))?;
        Ok(BuiltAudioManager {
            manager,
            filter,
            limiter,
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
