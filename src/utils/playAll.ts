import type { PlayMode, Song } from '../types'

/**
 * 决定「播放全部」的起始歌曲：
 * - 顺序播放（list）且当前正在播放的歌曲属于当前列表：从第一首开始；
 * - 其余情况（随机播放 / 随机热播 / 单曲循环，或顺序播放但当前歌曲不在当前列表）：随机选一首作为起点。
 *
 * 随机模式下的队列打乱 / 随机热播加权由 playSong -> playQueueStore.setQueue 按当前模式处理，
 * 这里只负责决定起始歌曲。
 */
export function pickPlayAllStartSong(
  songs: readonly Song[],
  playMode: PlayMode,
  currentSongPath: string | null,
  random: () => number = Math.random
): Song | null {
  if (songs.length === 0) return null

  if (
    playMode === 'list' &&
    currentSongPath !== null &&
    songs.some((song) => song.path === currentSongPath)
  ) {
    return songs[0] ?? null
  }

  const index = Math.min(songs.length - 1, Math.floor(random() * songs.length))
  return songs[index] ?? null
}
