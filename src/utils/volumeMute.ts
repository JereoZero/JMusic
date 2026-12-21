import { usePlayerStore } from '../stores/playerStore'
import { useUiStore } from '../stores/uiStore'

export interface VolumeMuteResult {
  muted: boolean
  volume_percent: number
}

function currentVolumePercent(): number {
  return Math.round(usePlayerStore.getState().volume * 100)
}

/**
 * 静音 / 取消静音的唯一实现：音量条按钮与 Agent 白名单共用，
 * 保证两边看到的静音状态与静音前音量一致。
 */
export async function muteVolume(): Promise<VolumeMuteResult> {
  const player = usePlayerStore.getState()
  const ui = useUiStore.getState()
  if (!ui.volumeMuted) {
    ui.setPreMuteVolume(player.volume)
    await player.setVolume(0)
    useUiStore.getState().setVolumeMuted(true)
  }
  return { muted: true, volume_percent: currentVolumePercent() }
}

export async function unmuteVolume(): Promise<VolumeMuteResult> {
  const player = usePlayerStore.getState()
  const ui = useUiStore.getState()
  if (ui.volumeMuted) {
    await player.setVolume(ui.preMuteVolume)
    useUiStore.getState().setVolumeMuted(false)
  }
  return { muted: false, volume_percent: currentVolumePercent() }
}

export async function toggleVolumeMute(): Promise<VolumeMuteResult> {
  return useUiStore.getState().volumeMuted ? unmuteVolume() : muteVolume()
}
