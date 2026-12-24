import { shuffle } from 'es-toolkit'
import type { PlayMode } from '../types'
import { weightedShuffle } from './hotShuffle'

export interface PlayQueueTrack {
  path: string
}

/** 随机打乱队列，并把当前歌曲固定在第一位（越界时直接打乱全部） */
export function shuffleTracksKeepCurrent<T extends PlayQueueTrack>(
  tracks: T[],
  currentIndex: number
): T[] {
  if (tracks.length === 0) return tracks
  if (currentIndex < 0 || currentIndex >= tracks.length) {
    return shuffle(tracks)
  }
  const current = tracks[currentIndex]
  const rest = tracks.filter((_, i) => i !== currentIndex)
  return [current, ...shuffle(rest)]
}

/** 加权随机排序并保持当前歌曲在第一位（随机热播的队列排序） */
export function weightedShuffleTracksKeepCurrent<T extends PlayQueueTrack>(
  tracks: T[],
  currentIndex: number,
  weightOf: (track: T) => number
): T[] {
  if (tracks.length === 0) return tracks
  if (currentIndex < 0 || currentIndex >= tracks.length) {
    return weightedShuffle(tracks, weightOf)
  }
  const current = tracks[currentIndex]
  const rest = tracks.filter((_, i) => i !== currentIndex)
  return [current, ...weightedShuffle(rest, weightOf)]
}

/**
 * 两组歌曲是否为同一批（忽略顺序，按 path 做多重集合比较，重复歌曲也计入数量）。
 */
export function isSameTrackSet(a: PlayQueueTrack[], b: PlayQueueTrack[]): boolean {
  if (a.length !== b.length) return false
  if (a.length === 0) return true
  const counts = new Map<string, number>()
  for (const song of a) {
    counts.set(song.path, (counts.get(song.path) ?? 0) + 1)
  }
  for (const song of b) {
    const left = counts.get(song.path) ?? 0
    if (left <= 0) return false
    if (left === 1) counts.delete(song.path)
    else counts.set(song.path, left - 1)
  }
  return counts.size === 0
}

/** 两组歌曲路径是否逐位完全一致 */
export function isSameTrackOrder(a: PlayQueueTrack[], b: PlayQueueTrack[]): boolean {
  if (a.length !== b.length) return false
  return a.every((song, index) => song.path === b[index].path)
}

/** 预取下一首（单曲循环保持在当前曲，其余模式按当前队列顺序取下一首） */
export function getNextSongInQueue<T>(queue: T[], currentIndex: number, mode: PlayMode): T | null {
  if (queue.length === 0) return null
  if (mode === 'loop') {
    return queue[currentIndex] || null
  }
  const nextIndex = (currentIndex + 1) % queue.length
  return queue[nextIndex]
}

/** 预取上一首（单曲循环保持在当前曲，其余模式按当前队列顺序取上一首） */
export function getPrevSongInQueue<T>(queue: T[], currentIndex: number, mode: PlayMode): T | null {
  if (queue.length === 0) return null
  if (mode === 'loop') {
    return queue[currentIndex] || null
  }
  const prevIndex = (currentIndex - 1 + queue.length) % queue.length
  return queue[prevIndex]
}

/** 下一首应移动到的队列索引；队列为空时返回 -1 */
export function resolveNextQueueIndex(
  currentIndex: number,
  queueLength: number,
  mode: PlayMode
): number {
  if (queueLength === 0) return -1
  if (mode === 'loop') return currentIndex
  // 尚无当前歌曲（currentIndex=-1）：从第一首开始
  if (currentIndex < 0) return 0
  return (currentIndex + 1) % queueLength
}

/** 上一首应移动到的队列索引；队列为空时返回 -1 */
export function resolvePrevQueueIndex(
  currentIndex: number,
  queueLength: number,
  mode: PlayMode
): number {
  if (queueLength === 0) return -1
  if (mode === 'loop') return currentIndex
  // 尚无当前歌曲：回退应落到最后一首
  if (currentIndex < 0) return queueLength - 1
  return (currentIndex - 1 + queueLength) % queueLength
}

/** 退出随机模式恢复原始队列时，当前歌曲在原始队列中的索引（未开始播放保持 -1） */
export function resolveUnshuffleIndex<T extends PlayQueueTrack>(
  originalQueue: T[],
  currentQueue: T[],
  currentIndex: number
): number {
  if (currentIndex < 0) return -1
  const currentSong = currentQueue[currentIndex]
  const newIndex = originalQueue.findIndex((song) => song.path === currentSong?.path)
  return newIndex >= 0 ? newIndex : 0
}

/** 播放模式循环顺序：list → loop → shuffle → hot → list */
const PLAY_MODE_ORDER: PlayMode[] = ['list', 'loop', 'shuffle', 'hot']

export function getNextPlayMode(mode: PlayMode): PlayMode {
  const currentOrderIndex = PLAY_MODE_ORDER.indexOf(mode)
  return PLAY_MODE_ORDER[(currentOrderIndex + 1) % PLAY_MODE_ORDER.length]
}

/** 在 [0, length) 中随机取一个索引；空列表返回 -1 */
export function pickRandomIndex(length: number, random: () => number = Math.random): number {
  if (length <= 0) return -1
  return Math.floor(random() * length)
}

/**
 * Gapless 后端自动切歌后，在队列中定位新歌的索引：
 * 从当前索引的下一位开始环形查找，找不到再全局查找；目标不在队列中返回 -1。
 */
export function findGaplessNextIndex<T extends PlayQueueTrack>(
  queue: T[],
  startIndex: number,
  targetPath: string
): number {
  for (let offset = 1; offset <= queue.length; offset++) {
    const idx = (startIndex + offset) % queue.length
    if (queue[idx]?.path === targetPath) return idx
  }
  return queue.findIndex((song) => song.path === targetPath)
}
