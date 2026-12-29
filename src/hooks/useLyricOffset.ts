import { useSyncExternalStore } from 'react'
import api from '../api'
import { readStorageJSON, writeStorageJSON } from '../utils/storage'

/** 歌词时间偏移：正值 = 歌词延后显示，负值 = 提前显示；范围 ±5 秒，按 1ms 精度保存 */
/** 按歌曲路径分别记忆偏移：{ [songPath]: ms } */
export const LYRIC_OFFSETS_KEY = 'jlocal:lyrics-offset-by-song'
/** 右键菜单步进档位：粗调 0.5 秒 / 细调 50 毫秒 / 微调 1 毫秒 */
export const LYRIC_OFFSET_STEP_OPTIONS_MS = [500, 50, 1] as const
export type LyricOffsetStepMs = (typeof LYRIC_OFFSET_STEP_OPTIONS_MS)[number]
/** 保留旧导出名供既有模块引用，默认粗调仍为 0.5 秒 */
export const LYRIC_OFFSET_STEP_MS = 500
export const MIN_LYRIC_OFFSET_MS = -5000
export const MAX_LYRIC_OFFSET_MS = 5000
/** localStorage 缓存容量上限：只限制离线缓存体积，不再淘汰内存/资料目录侧车中的有效偏移 */
export const MAX_LYRIC_OFFSET_ENTRIES = 200
/** 资料目录偏移侧车首次迁移完成标记（之后以侧车为唯一真源） */
const LIBRARY_OFFSET_SYNC_FLAG_KEY = 'jlocal:lyrics-offset-library-sync-v1'

let libraryOffsetSyncInFlight: Promise<void> | null = null
/** 按歌曲串行写入侧车，避免首同步迁移 / 连续调整时旧值后落盘覆盖新值 */
const libraryWriteChains = new Map<string, Promise<boolean>>()
/** 最近一次写入失败的值：同步时不能用旧侧车覆盖用户的新选择，等待下次重试 */
const failedLibraryWrites = new Map<string, number>()

function hasTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function isLibraryOffsetSyncDone(): boolean {
  try {
    return (
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(LIBRARY_OFFSET_SYNC_FLAG_KEY) === '1'
    )
  } catch {
    return false
  }
}

function markLibraryOffsetSyncDone(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LIBRARY_OFFSET_SYNC_FLAG_KEY, '1')
  } catch {
    // 忽略存储失败
  }
}

/** 把单曲偏移写入资料目录侧车（Tauri 环境异步落盘，非 Tauri 测试环境跳过）；返回是否写入成功 */
function persistLyricOffsetToLibrary(path: string, ms: number): Promise<boolean> {
  if (!hasTauriRuntime() || typeof api.setLyricOffset !== 'function') {
    return Promise.resolve(true)
  }
  const previous = libraryWriteChains.get(path) ?? Promise.resolve(true)
  const next = previous.then(async () => {
    try {
      await api.setLyricOffset(path, ms)
      failedLibraryWrites.delete(path)
      return true
    } catch (error) {
      console.warn('写入资料目录歌词偏移失败:', error)
      failedLibraryWrites.set(path, ms)
      return false
    }
  })
  libraryWriteChains.set(path, next)
  void next.finally(() => {
    if (libraryWriteChains.get(path) === next) libraryWriteChains.delete(path)
  })
  return next
}

/** 等待所有进行中的侧车写入队列落盘（写入失败会在内部记录，不会 reject） */
async function flushLibraryWrites(): Promise<void> {
  while (libraryWriteChains.size > 0) {
    await Promise.all(Array.from(libraryWriteChains.values()))
  }
}

export function clampLyricOffset(ms: number): number {
  if (!Number.isFinite(ms)) return 0
  // 按 1ms 精度取整（半值远离 0）并限制在 ±5 秒
  const rounded = Math.sign(ms) * Math.round(Math.abs(ms))
  const clamped = Math.max(MIN_LYRIC_OFFSET_MS, Math.min(MAX_LYRIC_OFFSET_MS, rounded))
  return clamped === 0 ? 0 : clamped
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

let offsets: Record<string, number> = readOffsetMap()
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
  // 内存保留曲库全部有效偏移（资料目录侧车为权威源）；localStorage 仅作为有上限的启动缓存
  writeStorageJSON('local', LYRIC_OFFSETS_KEY, trimOffsets(offsets))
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
  offsets = next
  persistOffsets()
  // 后端重定位时已迁移侧车；这里再写一次确保没有旧侧车的本地偏移也能立即落到资料目录
  for (const { new_path: newPath } of relocations) {
    const ms = offsets[newPath]
    if (ms !== undefined && ms !== 0) persistLyricOffsetToLibrary(newPath, ms)
  }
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

export function getLyricOffsetMs(path?: string | null): number {
  if (!path) return 0
  return offsets[path] ?? 0
}

export function setLyricOffsetMs(path: string | null | undefined, ms: number): void {
  if (!path) return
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
  offsets = next
  persistOffsets()
  persistLyricOffsetToLibrary(path, clamped)
  listeners.forEach((listener) => listener())
}

/**
 * 与主音乐文件夹资料目录里的歌词偏移侧车同步。
 *
 * - 资料目录有侧车 → 以侧车为准覆盖本地缓存（外部工具 JfixMusic / 手动修改会生效）；
 * - 侧车缺失且为首次迁移 → 把旧 localStorage 偏移补写进侧车；
 * - 首次迁移完成后以侧车为唯一真源，外部删除侧车不会被旧本地缓存复活。
 */
export async function syncLyricOffsetsWithLibrary(
  songs: ReadonlyArray<{ path: string }>
): Promise<void> {
  if (songs.length === 0 || !hasTauriRuntime() || typeof api.syncLyricOffsets !== 'function') {
    return
  }
  if (libraryOffsetSyncInFlight) {
    await libraryOffsetSyncInFlight
  }
  const validPaths = new Set(songs.map((song) => song.path))
  const allowImport = !isLibraryOffsetSyncDone()
  const startSnapshot = { ...offsets }
  libraryOffsetSyncInFlight = (async () => {
    try {
      // 先等待进行中的用户写入落盘，再读取侧车；同步本身不再由后端写旧本地偏移
      await flushLibraryWrites()
      const libraryOffsets = await api.syncLyricOffsets({}, false)
      const next = { ...offsets }
      const importCandidates = new Set<string>()
      for (const path of validPaths) {
        // 同步请求期间用户若刚调整过该曲偏移，保留用户最新操作，避免被旧响应覆盖
        if ((offsets[path] ?? 0) !== (startSnapshot[path] ?? 0)) continue
        const hasLibraryValue = Object.prototype.hasOwnProperty.call(libraryOffsets, path)
        const localValue = startSnapshot[path] ?? 0
        if (allowImport && localValue !== 0 && !hasLibraryValue) {
          // 首次迁移且侧车缺失：保留本地值，改用失败的 setLyricOffset 可感知并重试，
          // 避免旧同步接口在只读曲库 / 权限 / 磁盘错误时静默清空本地偏移
          importCandidates.add(path)
          continue
        }
        if (failedLibraryWrites.has(path)) continue
        const raw = Number(libraryOffsets[path])
        const clamped = Number.isFinite(raw) ? clampLyricOffset(raw) : 0
        if (clamped === 0) delete next[path]
        else next[path] = clamped
      }
      offsets = next
      persistOffsets()
      listeners.forEach((listener) => listener())

      if (allowImport) {
        let migrationOk = true
        for (const path of importCandidates) {
          const latest = offsets[path] ?? 0
          if (latest === 0) continue
          if (!(await persistLyricOffsetToLibrary(path, latest))) migrationOk = false
        }
        await flushLibraryWrites()
        for (const path of validPaths) {
          if (failedLibraryWrites.has(path)) migrationOk = false
        }
        if (migrationOk) markLibraryOffsetSyncDone()
      }
      // 之前失败的写入（例如曲库只读 / 临时磁盘错误）用当前本地值重试，不覆盖用户新选择
      for (const path of validPaths) {
        if (importCandidates.has(path) || !failedLibraryWrites.has(path)) continue
        await persistLyricOffsetToLibrary(path, offsets[path] ?? 0)
      }
    } catch (error) {
      console.warn('同步资料目录歌词偏移失败:', error)
    } finally {
      libraryOffsetSyncInFlight = null
    }
  })()
  await libraryOffsetSyncInFlight
}

export function formatLyricOffset(ms: number): string {
  if (ms === 0) return '正常'
  const text = (Math.abs(ms) / 1000).toFixed(3).replace(/\.?0+$/, '')
  return ms > 0 ? `+${text}s` : `-${text}s`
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
