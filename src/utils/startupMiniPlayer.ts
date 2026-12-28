import type { Song } from '../types'
import {
  ensurePlayQueueHydrated,
  getPlayQueueStartupLastSong,
  usePlayQueueStore,
} from '../stores/playQueueStore'
import { usePlayerStore } from '../stores/playerStore'
import api from '../api'
import { pickStartupMiniQueueIndex } from './startupMiniQueue'

/**
 * 启动即 Mini 的同步首屏恢复：优先读取轻量会话快照里的当前曲目，
 * 队列结构快照尚未水合时也不阻塞首帧；不请求完整曲库 / 喜欢 / 播放次数 / 歌手封面，
 * 也不加载任何主界面视图。取消收藏等喜欢状态与曲库信息在退出 Mini、完整主界面挂载后再补齐。
 */
export function restoreStartupMiniPlayer(): Song | null {
  const queueState = usePlayQueueStore.getState()
  let index = -1
  let song: Song
  if (queueState.queue.length > 0) {
    index = pickStartupMiniQueueIndex(queueState)
    if (index < 0) return null
    song = queueState.queue[index]
  } else {
    const startupSong = getPlayQueueStartupLastSong()
    if (!startupSong) return null
    song = startupSong
  }
  if (index >= 0 && queueState.currentIndex !== index) {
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
 * 启动 Mini 首帧渲染后延迟水合队列结构快照：先让当前曲目与封面完成首帧，
 * 再在浏览器空闲时解析紧凑队列；用户若提前操作队列/切歌，动作入口会同步兜底水合。
 */
export function scheduleStartupMiniQueueHydration(): void {
  const run = () => {
    ensurePlayQueueHydrated()
  }
  const scheduleIdle = () => {
    const idleCallback = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, options?: { timeout?: number }) => number
      }
    ).requestIdleCallback
    if (typeof idleCallback === 'function') {
      idleCallback(run, { timeout: 300 })
    } else {
      window.setTimeout(run, 0)
    }
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(scheduleIdle)
  } else {
    window.setTimeout(scheduleIdle, 0)
  }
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
