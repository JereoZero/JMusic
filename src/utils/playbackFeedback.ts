import { toast } from 'sonner'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../stores/playQueueStore'
import type { PlayMode, Song } from '../types'

/** 四档播放模式的统一中文名称（提示文案使用，确保不出现缩写或不完整叫法） */
export const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  list: '顺序播放',
  loop: '单曲循环',
  shuffle: '随机播放',
  hot: '随机热播',
}

/** 单曲反馈文案统一格式：「歌名 - 歌手」，没有歌手时只显示歌名 */
export function formatTrackLabel(song: Song): string {
  const artist = song.artist?.trim()
  return artist ? `${song.title} - ${artist}` : song.title
}

/** 专辑 / 歌手「播放全部」的统一右下角提示 */
export function notifyEntityPlayAll(
  source: 'album' | 'artist',
  name: string,
  count: number,
  playMode: PlayMode
): void {
  const modeLabel = PLAY_MODE_LABELS[playMode]
  if (source === 'album') {
    toast(`正在播放专辑《${name}》（${modeLabel}，共 ${count} 首）`)
    return
  }
  toast(`正在播放${name}的曲子（${modeLabel}，共 ${count} 首）`)
}

/** 歌单「播放全部」的统一右下角提示 */
export function notifyPlaylistPlayAll(name: string, count: number, playMode: PlayMode): void {
  toast(`正在播放歌单《${name}》（${PLAY_MODE_LABELS[playMode]}，共 ${count} 首）`)
}

/** 我喜欢 / 本地音乐等集合「播放全部」的统一右下角提示 */
export function notifyCollectionPlayAll(
  kind: 'liked' | 'local',
  count: number,
  playMode: PlayMode
): void {
  const name = kind === 'liked' ? '我喜欢的音乐' : '本地音乐'
  toast(`正在播放${name}（${PLAY_MODE_LABELS[playMode]}，共 ${count} 首）`)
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
