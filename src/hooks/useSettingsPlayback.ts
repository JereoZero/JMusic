import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import * as api from '../api/modules'
import { normalizeAutoMixMode, type AutoMixMode } from '../config/automix'
import { usePlayerStore } from '../stores/playerStore'
import { useOperationLogStore } from '../stores/operationLogStore'
import { handleError } from '../utils/errorHandler'
import { handleSettingsError } from '../components/settings/settingsError'

export function useSettingsPlayback() {
  const [gaplessEnabled, setGaplessEnabled] = useState(true)
  const [replayGainMode, setReplayGainMode] = useState<'off' | 'track' | 'album'>('off')
  const [automixMode, setAutomixMode] = useState<AutoMixMode>('off')
  const [outputDevice, setOutputDevice] = useState('')
  const [outputDevices, setOutputDevices] = useState<api.OutputDeviceInfo[]>([])
  const [playbackBusy, setPlaybackBusy] = useState(false)

  // 加载播放选项与输出设备
  useEffect(() => {
    let cancelled = false
    const loadDevices = async () => {
      if (typeof api.listOutputDevices !== 'function') return
      try {
        const devices = await api.listOutputDevices()
        if (!cancelled) setOutputDevices(Array.isArray(devices) ? devices : [])
      } catch (error) {
        // 没有可用音频设备 / 查询失败时只保留「系统默认」选项
        if (!cancelled) console.warn('列出输出设备失败:', error)
      }
    }
    const load = async () => {
      if (typeof api.getPlaybackSettings !== 'function') return
      try {
        const playback = await api.getPlaybackSettings()
        if (cancelled || !playback) return
        setGaplessEnabled(Boolean(playback.gapless))
        setReplayGainMode(playback.replay_gain_mode ?? 'off')
        setAutomixMode(normalizeAutoMixMode(playback.automix_mode))
        setOutputDevice(playback.output_device ?? '')
      } catch (error) {
        if (!cancelled) handleError(error, '加载播放设置')
      }
    }
    void load()
    void loadDevices()
    return () => {
      cancelled = true
    }
  }, [])

  const applyPlaybackOptions = async (
    nextGapless: boolean,
    nextMode: 'off' | 'track' | 'album'
  ) => {
    const startedAt = Date.now()
    const previousGapless = gaplessEnabled
    const previousMode = replayGainMode
    setPlaybackBusy(true)
    try {
      await api.setPlaybackOptions(nextGapless, nextMode)
      setGaplessEnabled(nextGapless)
      setReplayGainMode(nextMode)
      useOperationLogStore
        .getState()
        .log(
          '修改播放设置',
          `Gapless ${previousGapless} → ${nextGapless}，ReplayGain ${previousMode} → ${nextMode}`,
          undefined,
          {
            fields: {
              gaplessFrom: previousGapless,
              gaplessTo: nextGapless,
              replayGainFrom: previousMode,
              replayGainTo: nextMode,
            },
            durationMs: Date.now() - startedAt,
          }
        )
      // 让正在播放的 store 立刻同步 Gapless 开关并重新预解码下一首
      void usePlayerStore.getState().refreshPlaybackSettings()
      toast.success('播放设置已保存')
    } catch (error) {
      useOperationLogStore
        .getState()
        .log(
          '保存播放设置失败',
          `Gapless ${nextGapless}，ReplayGain ${nextMode}`,
          error instanceof Error ? error.message : String(error),
          { fields: { gapless: nextGapless, replayGain: nextMode } }
        )
      handleSettingsError(error, '保存播放设置', '保存播放设置失败')
    } finally {
      setPlaybackBusy(false)
    }
  }

  const handleToggleGapless = () => {
    if (playbackBusy) return
    void applyPlaybackOptions(!gaplessEnabled, replayGainMode)
  }

  const handleChangeReplayGain = (mode: 'off' | 'track' | 'album') => {
    if (playbackBusy || mode === replayGainMode) return
    void applyPlaybackOptions(gaplessEnabled, mode)
  }

  const handleChangeAutoMix = async (mode: AutoMixMode) => {
    if (playbackBusy || mode === automixMode) return
    const startedAt = Date.now()
    const previousMode = automixMode
    setPlaybackBusy(true)
    try {
      await api.setAutoMixMode(mode)
      setAutomixMode(mode)
      useOperationLogStore
        .getState()
        .log('修改 AutoMix 设置', `AutoMix ${previousMode} → ${mode}`, undefined, {
          fields: { automixFrom: previousMode, automixTo: mode },
          durationMs: Date.now() - startedAt,
        })
      // 让正在播放的 store 同步 AutoMix 档位并重新预解码下一首
      void usePlayerStore.getState().refreshPlaybackSettings()
      toast.success('AutoMix 设置已保存')
    } catch (error) {
      useOperationLogStore
        .getState()
        .log(
          '保存 AutoMix 设置失败',
          `AutoMix ${previousMode} → ${mode}`,
          error instanceof Error ? error.message : String(error),
          { fields: { automix: mode } }
        )
      handleSettingsError(error, '保存 AutoMix 设置', '保存 AutoMix 设置失败')
    } finally {
      setPlaybackBusy(false)
    }
  }

  const handleChangeOutputDevice = async (value: string) => {
    if (playbackBusy) return
    const prev = outputDevice
    const startedAt = Date.now()
    setOutputDevice(value)
    setPlaybackBusy(true)
    try {
      await api.setOutputDevice(value || null)
      useOperationLogStore
        .getState()
        .log('切换音频输出设备', `${prev || '系统默认'} → ${value || '系统默认'}`, undefined, {
          fields: { from: prev || '系统默认', to: value || '系统默认' },
          durationMs: Date.now() - startedAt,
        })
      // 切换设备会重建后端预解码 / 调度状态，通知 playerStore 重新预解码下一首
      void usePlayerStore.getState().refreshPlaybackSettings()
      toast.success(value ? '已切换音频输出设备' : '已切换为系统默认输出设备')
    } catch (error) {
      setOutputDevice(prev)
      useOperationLogStore
        .getState()
        .log(
          '切换输出设备失败',
          `${prev || '系统默认'} → ${value || '系统默认'}`,
          error instanceof Error ? error.message : String(error),
          { fields: { from: prev || '系统默认', to: value || '系统默认' } }
        )
      handleSettingsError(error, '切换输出设备', '切换输出设备失败')
    } finally {
      setPlaybackBusy(false)
    }
  }

  const handleRefreshOutputDevices = async () => {
    try {
      const devices = await api.listOutputDevices()
      setOutputDevices(devices)
    } catch (error) {
      handleSettingsError(error, '刷新输出设备', '刷新输出设备失败')
    }
  }

  return {
    gaplessEnabled,
    replayGainMode,
    automixMode,
    outputDevice,
    outputDevices,
    playbackBusy,
    handleToggleGapless,
    handleChangeReplayGain,
    handleChangeAutoMix,
    handleChangeOutputDevice,
    handleRefreshOutputDevices,
  }
}
