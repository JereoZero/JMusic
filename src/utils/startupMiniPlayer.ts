import type { Song } from '../types'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { usePlayerStore } from '../stores/playerStore'
import api from '../api'
import { pickStartupMiniQueueIndex } from './startupMiniQueue'

/**
 * 启动即 Mini 的同步首屏恢复：只读 localStorage 中同步水合的播放队列快照，
 * 不请求完整曲库 / 喜欢 / 播放次数 / 歌手封面，也不加载任何主界面视图。
 * 取消收藏等喜欢状态与曲库信息在退出 Mini、完整主界面挂载后再补齐。
 */
export function restoreStartupMiniPlayer(): Song | null {
  const queueState = usePlayQueueStore.getState()
  const index = pickStartupMiniQueueIndex(queueState)
  if (index < 0) return null
  const song = queueState.queue[index]
  if (queueState.currentIndex !== index) {
    usePlayQueueStore.setState({ currentIndex: index })
  }
  if (queueState.lastSongPath !== song.path) {
    usePlayQueueStore.setState({ lastSongPath: song.path })
  }
  usePlayerStore.setState({
    currentSong: song,
    currentTime: 0,
    duration: Number.isFinite(song.duration) && song.duration > 0 ? song.duration : 0,
    isPlaying: false,
  })
  usePlayerStore.getState().updateMediaSession(song)
  return song
}

/**
 * 持久化队列为空时的轻量兜底：只查后端「上次播放」单曲（单条 SQL），
 * 不拉整库；拿到后仍可立即显示封面并播放。
 */
export async function restoreStartupMiniFromBackend(): Promise<Song | null> {
  if (usePlayerStore.getState().currentSong) return null
  try {
    const hasLastPlayed = typeof api.getLastPlayedSong === 'function'
    if (!hasLastPlayed) return null
    const lastSong = await api.getLastPlayedSong()
    if (!lastSong || usePlayerStore.getState().currentSong) return null
    usePlayerStore.setState({
      currentSong: lastSong,
      currentTime: 0,
      duration: Number.isFinite(lastSong.duration) && lastSong.duration > 0 ? lastSong.duration : 0,
      isPlaying: false,
    })
    usePlayerStore.getState().updateMediaSession(lastSong)
    return lastSong
  } catch {
    return null
  }
}
