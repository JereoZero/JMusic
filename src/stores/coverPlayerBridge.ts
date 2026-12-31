import type { Song } from '../types'

/**
 * 播放器状态到封面 store 的只读桥。
 *
 * 参照 playerSystemMedia / playerSession 的依赖注入方式：由 playerStore 在模块初始化后
 * 注册实现，coverStore 只依赖本叶子模块，避免 coverStore ↔ playerStore 的模块级循环依赖。
 */
export interface CoverPlayerBridge {
  getCurrentSong: () => Song | null
  subscribeCurrentSongPath: (listener: (path: string | null) => void) => () => void
}

let bridge: CoverPlayerBridge | null = null

interface BridgeSubscription {
  listener: (path: string | null) => void
  unsubscribe: (() => void) | null
  /** 订阅发生在桥注入之前：首次注入后需补发一次已有歌曲路径，避免早于 playerStore 初始化时漏载首屏封面 */
  pendingInitialSync: boolean
}

const subscriptions = new Set<BridgeSubscription>()

export function bindCoverPlayerStore(next: CoverPlayerBridge): void {
  const hadBridge = bridge !== null
  bridge = next
  const pendingListeners: Array<(path: string | null) => void> = []
  for (const entry of subscriptions) {
    if (!hadBridge && entry.pendingInitialSync) {
      entry.pendingInitialSync = false
      pendingListeners.push(entry.listener)
    }
    entry.unsubscribe?.()
    entry.unsubscribe = next.subscribeCurrentSongPath(entry.listener)
  }
  if (pendingListeners.length > 0) {
    const currentPath = next.getCurrentSong()?.path ?? null
    if (currentPath !== null) {
      for (const listener of pendingListeners) listener(currentPath)
    }
  }
}

export function getCoverPlayerCurrentSong(): Song | null {
  return bridge?.getCurrentSong() ?? null
}

/**
 * 订阅当前歌曲路径变化。桥尚未注入时先挂起，注入后自动接管；
 * 若注入时已经有当前歌曲，会补发一次路径，避免 initCoverStore 先于 playerStore 调用时订阅永久失效。
 */
export function subscribeCoverPlayerCurrentSongPath(
  listener: (path: string | null) => void
): () => void {
  const entry: BridgeSubscription = {
    listener,
    unsubscribe: bridge ? bridge.subscribeCurrentSongPath(listener) : null,
    pendingInitialSync: bridge === null,
  }
  subscriptions.add(entry)
  return () => {
    if (!subscriptions.delete(entry)) return
    entry.unsubscribe?.()
    entry.unsubscribe = null
  }
}
