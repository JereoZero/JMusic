import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import * as api from '../api/modules'
import { usePlayerStore } from '../stores/playerStore'
import { useOperationLogStore } from '../stores/operationLogStore'
import { handleError } from '../utils/errorHandler'
import { handleSettingsError } from '../components/settings/settingsError'

export function useSettingsPlayback() {
  const [replayGainMode, setReplayGainMode] = useState<'off' | 'track' | 'album'>('off')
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
        setReplayGainMode(playback.replay_gain_mode ?? 'off')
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

  const applyPlaybackOptions = async (nextMode: 'off' | 'track' | 'album') => {
    const startedAt = Date.now()
    const previousMode = replayGainMode
    setPlaybackBusy(true)
    try {
      // 无缝播放固定开启，仅 ReplayGain 可调
      await api.setPlaybackOptions(true, nextMode)
      setReplayGainMode(nextMode)
      useOperationLogStore
        .getState()
        .log(
          '修改播放设置',
          `ReplayGain ${previousMode} → ${nextMode}`,
          undefined,
          {
            fields: {
              gaplessTo: true,
              replayGainFrom: previousMode,
              replayGainTo: nextMode,
            },
            durationMs: Date.now() - startedAt,
          }
        )
      // 让正在播放的 store 立刻同步设置并重新预解码下一首
      void usePlayerStore.getState().refreshPlaybackSettings()
      toast.success('播放设置已保存')
    } catch (error) {
      useOperationLogStore
        .getState()
        .log(
          '保存播放设置失败',
          `ReplayGain ${nextMode}`,
          error instanceof Error ? error.message : String(error),
          { fields: { gapless: true, replayGain: nextMode } }
        )
      handleSettingsError(error, '保存播放设置', '保存播放设置失败')
    } finally {
      setPlaybackBusy(false)
    }
  }

  const handleChangeReplayGain = (mode: 'off' | 'track' | 'album') => {
    if (playbackBusy || mode === replayGainMode) return
    void applyPlaybackOptions(mode)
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
    replayGainMode,
    outputDevice,
    outputDevices,
    playbackBusy,
    handleChangeReplayGain,
    handleChangeOutputDevice,
    handleRefreshOutputDevices,
  }
}
