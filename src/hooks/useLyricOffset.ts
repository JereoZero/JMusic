import { useSyncExternalStore } from 'react'
import {
  readStorageJSON,
  readStorageString,
  removeStorageItem,
  writeStorageJSON,
} from '../utils/storage'

/** 歌词时间偏移：正值 = 歌词延后显示，负值 = 提前显示；步进 0.5 秒，最多 ±5 秒 */
export const LYRIC_OFFSET_KEY = 'jlocal:lyrics-offset-ms'
/** 新版按歌曲路径分别记忆偏移：{ [songPath]: ms } */
export const LYRIC_OFFSETS_KEY = 'jlocal:lyrics-offset-by-song'
export const LYRIC_OFFSET_STEP_MS = 500
export const MIN_LYRIC_OFFSET_MS = -5000
export const MAX_LYRIC_OFFSET_MS = 5000
/** 单曲偏移表容量上限：超出时淘汰最久未写入的歌曲，避免 localStorage 无上限增长 */
export const MAX_LYRIC_OFFSET_ENTRIES = 200

export function clampLyricOffset(ms: number): number {
  if (!Number.isFinite(ms)) return 0
  const stepped = Math.round(ms / LYRIC_OFFSET_STEP_MS) * LYRIC_OFFSET_STEP_MS
  return Math.max(MIN_LYRIC_OFFSET_MS, Math.min(MAX_LYRIC_OFFSET_MS, stepped))
}

function readOffsetMap(): Record<string, number> {
  const parsed = readStorageJSON<Record<string, unknown> | null>('local', LYRIC_OFFSETS_KEY, null)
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
}

function readLegacyOffset(): number | null {
  const raw = readStorageString('local', LYRIC_OFFSET_KEY)
  if (!raw) return null
  const numeric = Number(raw)
  return Number.isFinite(numeric) ? clampLyricOffset(numeric) : null
}

let offsets: Record<string, number> = readOffsetMap()
// 旧版全局偏移：首次绑定到某首歌曲时迁移成该曲的单曲偏移，之后不再影响其他歌
let legacyPending: number | null = readLegacyOffset()
const listeners = new Set<() => void>()

function trimOffsets(map: Record<string, number>): Record<string, number> {
  const keys = Object.keys(map)
  if (keys.length <= MAX_LYRIC_OFFSET_ENTRIES) return map
  const next: Record<string, number> = {}
  for (const key of keys.slice(keys.length - MAX_LYRIC_OFFSET_ENTRIES)) {
    next[key] = map[key]
  }
  return next
}

function persistOffsets(): void {
  offsets = trimOffsets(offsets)
  writeStorageJSON('local', LYRIC_OFFSETS_KEY, offsets)
}

/** 歌曲路径重定位映射（与后端 `RelocatedSong` 报告字段一致） */
export interface LyricOffsetRelocation {
  old_path: string
  new_path: string
}

/**
 * 歌曲路径重定位后把旧路径的歌词偏移迁移到新路径。
 *
 * 调用时机必须在刷新曲库（App 的 `pruneLyricOffsetsForLibrary`）之前，
 * 否则旧路径条目会先被当作失效记录清理掉。迁移后的偏移移到插入序末尾按最近使用保留，
 * 并沿用 `MAX_LYRIC_OFFSET_ENTRIES` 上限；返回实际迁移的条目数。
 */
export function migrateLyricOffsets(relocations: ReadonlyArray<LyricOffsetRelocation>): number {
  if (relocations.length === 0) return 0
  const next = { ...offsets }
  let migrated = 0
  for (const { old_path: oldPath, new_path: newPath } of relocations) {
    if (!oldPath || !newPath || oldPath === newPath) continue
    const ms = next[oldPath]
    if (ms === undefined) continue
    delete next[oldPath]
    // 先删后加：迁移后的记录视作最近一次写入，避免上限淘汰时被优先清掉
    delete next[newPath]
    next[newPath] = ms
    migrated += 1
  }
  if (migrated === 0) return 0
  offsets = trimOffsets(next)
  persistOffsets()
  listeners.forEach((listener) => listener())
  return migrated
}

/** 按当前曲库路径清理已不存在的歌曲偏移；返回清理的条目数（库为空时调用方应跳过，避免误清） */
export function pruneLyricOffsets(validPaths: Iterable<string>): number {
  const valid = validPaths instanceof Set ? validPaths : new Set(validPaths)
  let removed = 0
  const next: Record<string, number> = {}
  for (const [path, ms] of Object.entries(offsets)) {
    if (valid.has(path)) next[path] = ms
    else removed += 1
  }
  if (removed === 0) return 0
  offsets = next
  persistOffsets()
  listeners.forEach((listener) => listener())
  return removed
}

function migrateLegacyForPath(path: string): void {
  if (legacyPending === null) return
  const legacy = legacyPending
  legacyPending = null
  removeStorageItem('local', LYRIC_OFFSET_KEY)
  if (legacy !== 0 && !(path in offsets)) {
    offsets = trimOffsets({ ...offsets, [path]: legacy })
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
  if (clamped === 0) {
    delete next[path]
  } else {
    // 先删后加：把本次写入的歌曲移到插入序末尾，作为最近使用项保留
    delete next[path]
    next[path] = clamped
  }
  offsets = trimOffsets(next)
  persistOffsets()
  listeners.forEach((listener) => listener())
}

export function formatLyricOffset(ms: number): string {
  if (ms === 0) return '正常'
  const seconds = (Math.abs(ms) / 1000).toFixed(1).replace(/\.0$/, '')
  return ms > 0 ? `+${seconds}s` : `-${seconds}s`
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

/**
 * 曲库加载/变更后按当前曲库路径清理失效偏移。
 * 曲库尚未加载完成或为空时跳过，避免启动首帧空数组误清全部记录。
 */
export function pruneLyricOffsetsForLibrary(songs: ReadonlyArray<{ path: string }>): number {
  if (songs.length === 0) return 0
  return pruneLyricOffsets(songs.map((song) => song.path))
}
