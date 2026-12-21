import { useSyncExternalStore } from 'react'

/** 歌词时间偏移：正值 = 歌词延后显示，负值 = 提前显示；步进 0.5 秒，最多 ±5 秒 */
export const LYRIC_OFFSET_KEY = 'jlocal:lyrics-offset-ms'
export const LYRIC_OFFSET_STEP_MS = 500
export const MIN_LYRIC_OFFSET_MS = -5000
export const MAX_LYRIC_OFFSET_MS = 5000

function readFromStorage(): number {
  try {
    const raw = localStorage.getItem(LYRIC_OFFSET_KEY)
    if (!raw) return 0
    return clampLyricOffset(Number(raw))
  } catch {
    return 0
  }
}

let currentOffset = readFromStorage()
const listeners = new Set<() => void>()

export function clampLyricOffset(ms: number): number {
  if (!Number.isFinite(ms)) return 0
  const stepped = Math.round(ms / LYRIC_OFFSET_STEP_MS) * LYRIC_OFFSET_STEP_MS
  return Math.max(MIN_LYRIC_OFFSET_MS, Math.min(MAX_LYRIC_OFFSET_MS, stepped))
}

export function getLyricOffsetMs(): number {
  return currentOffset
}

export function setLyricOffsetMs(ms: number): void {
  const clamped = clampLyricOffset(ms)
  if (clamped === currentOffset) return
  currentOffset = clamped
  try {
    localStorage.setItem(LYRIC_OFFSET_KEY, String(clamped))
  } catch {
    // localStorage 不可用时静默忽略
  }
  listeners.forEach((listener) => listener())
}

export function formatLyricOffset(ms: number): string {
  if (ms === 0) return '正常'
  const seconds = (Math.abs(ms) / 1000).toFixed(1).replace(/\.0$/, '')
  return ms > 0 ? `延后 ${seconds}s` : `提前 ${seconds}s`
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** 订阅全局歌词偏移：歌词页、底栏单行歌词与 mini 三行歌词共用同一份值 */
export function useLyricOffsetValue(): number {
  return useSyncExternalStore(subscribe, getLyricOffsetMs, getLyricOffsetMs)
}
