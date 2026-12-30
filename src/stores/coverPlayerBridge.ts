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

export function bindCoverPlayerStore(next: CoverPlayerBridge): void {
  bridge = next
}

export function getCoverPlayerCurrentSong(): Song | null {
  return bridge?.getCurrentSong() ?? null
}

export function subscribeCoverPlayerCurrentSongPath(
  listener: (path: string | null) => void
): () => void {
  return bridge?.subscribeCurrentSongPath(listener) ?? (() => {})
}
