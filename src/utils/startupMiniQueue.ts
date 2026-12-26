export interface StartupMiniQueueLike<T> {
  queue: T[]
  lastSongPath: string | null
  currentIndex: number
}

/**
 * 启动即 Mini 时直接从持久化队列快照里选出当前歌曲下标：
 * 1. 优先匹配 lastSongPath（与正常 restoreLastSong 的当前曲口径一致）；
 * 2. 没有匹配时退回持久化 currentIndex；
 * 3. 两者都非法时退回第一首；队列为空返回 -1。
 *
 * 这样启动首屏不需要等待完整曲库 fetch，只依赖 localStorage 里同步恢复的队列快照。
 */
export function pickStartupMiniQueueIndex<T extends { path: string }>(
  state: StartupMiniQueueLike<T>
): number {
  const { queue, lastSongPath, currentIndex } = state
  if (!Array.isArray(queue) || queue.length === 0) return -1
  if (lastSongPath) {
    const byPath = queue.findIndex((song) => song.path === lastSongPath)
    if (byPath >= 0) return byPath
  }
  if (Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < queue.length) {
    return currentIndex
  }
  return 0
}
