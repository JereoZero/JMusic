use kira::{
    backend::cpal::CpalBackendSettings, AudioManager, AudioManagerSettings, DefaultBackend,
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

pub(super) fn build_audio_manager(
    device: Option<cpal::Device>,
) -> Result<AudioManager<DefaultBackend>, String> {
    let settings = AudioManagerSettings::<DefaultBackend> {
        backend_settings: CpalBackendSettings {
            device,
            config: None,
        },
        ..Default::default()
    };
    AudioManager::<DefaultBackend>::new(settings).map_err(|e| format!("初始化音频输出失败: {e}"))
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
