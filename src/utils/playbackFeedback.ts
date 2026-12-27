import { toast } from 'sonner'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../stores/playQueueStore'
import type { Song } from '../types'

/** 单曲反馈文案统一格式：「歌名 - 歌手」，没有歌手时只显示歌名 */
export function formatTrackLabel(song: Song): string {
  const artist = song.artist?.trim()
  return artist ? `${song.title} - ${artist}` : song.title
}

async function runTrackStepWithFeedback(direction: 'prev' | 'next'): Promise<void> {
  const before = usePlayerStore.getState()
  const beforeSong = before.currentSong
  const beforePath = beforeSong?.path ?? null
  const beforeTime = before.currentTime
  const playMode = usePlayerSettingsStore.getState().settings.playMode

  await (direction === 'prev' ? before.playPrev() : before.playNext())

  const after = usePlayerStore.getState()
  const afterSong = after.currentSong
  if (!afterSong) {
    toast(direction === 'prev' ? '没有上一首' : '没有下一首')
    return
  }

  const label = formatTrackLabel(afterSong)
  const sameSong = beforePath !== null && afterSong.path === beforePath
  const queueLength = usePlayQueueStore.getState().queue.length

  if (direction === 'prev') {
    // 播放超过 3 秒时，上一首沿用「先回到本曲开头」的行为
    if (sameSong && beforeTime > 3 && after.currentTime < beforeTime) {
      toast(`已回到开头：${label}`)
      return
    }
    if (!sameSong || playMode === 'loop' || queueLength === 1) {
      toast(`上一首：${label}`)
      return
    }
    if (queueLength === 0) toast('没有上一首')
    return
  }

  if (!sameSong || playMode === 'loop' || queueLength === 1) {
    toast(`下一首：${label}`)
    return
  }
  if (queueLength === 0) toast('没有下一首')
}

/** 底栏 / 沉浸歌词「上一首」按键：切歌完成后在右下角给出当前曲目提示 */
export function playPrevWithFeedback(): Promise<void> {
  return runTrackStepWithFeedback('prev')
}

/** 底栏 / 沉浸歌词「下一首」按键：切歌完成后在右下角给出当前曲目提示 */
export function playNextWithFeedback(): Promise<void> {
  return runTrackStepWithFeedback('next')
}
