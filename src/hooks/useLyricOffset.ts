import { useSyncExternalStore } from 'react'

/** 歌词时间偏移：正值 = 歌词延后显示，负值 = 提前显示；步进 0.5 秒，最多 ±5 秒 */
export const LYRIC_OFFSET_KEY = 'jlocal:lyrics-offset-ms'
/** 新版按歌曲路径分别记忆偏移：{ [songPath]: ms } */
export const LYRIC_OFFSETS_KEY = 'jlocal:lyrics-offset-by-song'
export const LYRIC_OFFSET_STEP_MS = 500
export const MIN_LYRIC_OFFSET_MS = -5000
export const MAX_LYRIC_OFFSET_MS = 5000

export function clampLyricOffset(ms: number): number {
  if (!Number.isFinite(ms)) return 0
  const stepped = Math.round(ms / LYRIC_OFFSET_STEP_MS) * LYRIC_OFFSET_STEP_MS
  return Math.max(MIN_LYRIC_OFFSET_MS, Math.min(MAX_LYRIC_OFFSET_MS, stepped))
}

function readOffsetMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LYRIC_OFFSETS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const next: Record<string, number> = {}
    for (const [path, value] of Object.entries(parsed)) {
      if (!path) continue
      const numeric = Number(value)
      if (!Number.isFinite(numeric)) continue
      const clamped = clampLyricOffset(numeric)
      if (clamped !== 0) next[path] = clamped
    }
    return next
  } catch {
    return {}
  }
}

function readLegacyOffset(): number | null {
  try {
    const raw = localStorage.getItem(LYRIC_OFFSET_KEY)
    if (!raw) return null
    const numeric = Number(raw)
    return Number.isFinite(numeric) ? clampLyricOffset(numeric) : null
  } catch {
    return null
  }
}

let offsets: Record<string, number> = readOffsetMap()
// 旧版全局偏移：首次绑定到某首歌曲时迁移成该曲的单曲偏移，之后不再影响其他歌
let legacyPending: number | null = readLegacyOffset()
const listeners = new Set<() => void>()

function persistOffsets(): void {
  try {
    localStorage.setItem(LYRIC_OFFSETS_KEY, JSON.stringify(offsets))
  } catch {
    // localStorage 不可用时静默忽略
  }
}

function migrateLegacyForPath(path: string): void {
  if (legacyPending === null) return
  const legacy = legacyPending
  legacyPending = null
  try {
    localStorage.removeItem(LYRIC_OFFSET_KEY)
  } catch {
    // ignore
  }
  if (legacy !== 0 && !(path in offsets)) {
    offsets = { ...offsets, [path]: legacy }
    persistOffsets()
  }
}

export function getLyricOffsetMs(path?: string | null): number {
  if (!path) return 0
  migrateLegacyForPath(path)
  return offsets[path] ?? 0
}

export function setLyricOffsetMs(path: string | null | undefined, ms: number): void {
  if (!path) return
  migrateLegacyForPath(path)
  const clamped = clampLyricOffset(ms)
  if ((offsets[path] ?? 0) === clamped) return
  const next = { ...offsets }
  if (clamped === 0) delete next[path]
  else next[path] = clamped
  offsets = next
  persistOffsets()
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

/** 订阅某一首歌的歌词偏移：每首歌独立记忆，互不影响 */
export function useLyricOffsetValue(path?: string | null): number {
  const getSnapshot = () => getLyricOffsetMs(path)
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
