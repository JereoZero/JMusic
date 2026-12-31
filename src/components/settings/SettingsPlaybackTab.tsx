import SettingsAutoMixCard from '@automix-settings'
import type * as api from '../../api/modules'
import SettingsPlaybackCard from './SettingsPlaybackCard'

interface SettingsPlaybackTabProps {
  primaryColor: string
  playbackBusy?: boolean
  replayGainMode: 'off' | 'track' | 'album'
  outputDevice: string
  outputDevices: api.OutputDeviceInfo[]
  handleChangeReplayGain: (mode: 'off' | 'track' | 'album') => void
  handleChangeOutputDevice: (value: string) => void
  handleRefreshOutputDevices: () => void
}

/** 设置 → 播放：听歌相关的播放方式、输出设备与 AutoMix */
export default function SettingsPlaybackTab({
  primaryColor,
  playbackBusy = false,
  replayGainMode,
  outputDevice,
  outputDevices,
  handleChangeReplayGain,
  handleChangeOutputDevice,
  handleRefreshOutputDevices,
}: SettingsPlaybackTabProps) {
  return (
    <>
      <SettingsAutoMixCard primaryColor={primaryColor} disabled={playbackBusy} />

      <SettingsPlaybackCard
        primaryColor={primaryColor}
        playbackBusy={playbackBusy}
        replayGainMode={replayGainMode}
        outputDevice={outputDevice}
        outputDevices={outputDevices}
        handleChangeReplayGain={handleChangeReplayGain}
        handleChangeOutputDevice={handleChangeOutputDevice}
        handleRefreshOutputDevices={handleRefreshOutputDevices}
      />
    </>
  )
}
