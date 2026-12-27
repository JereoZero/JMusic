import api from '../api'
import type { LyricSource } from '../api/modules/types'

/**
 * 歌词原文的模块级共享缓存：底栏歌词 hook、歌词页和启动后台预热共用同一份数据，
 * 避免打开歌词页时重复走 IPC 才拿到内容、从而出现首次「加载歌词中...」转圈。
 *
 * 命中缓存时返回 LyricSource（无歌词为 null）；未命中返回 undefined。
 */
const MAX_CACHED_LYRICS = 100
const rawCache = new Map<string, LyricSource | null>()

interface InFlightEntry {
  /** 该在途请求发起时的代际；用于判断刷新/重置后旧结果是否仍可回写 */
  epoch: number
  task: Promise<LyricSource | null>
}

const inflight = new Map<string, InFlightEntry>()

/** 缓存代际：每次整体刷新 / 测试重置递增；旧代际的在途结果不回写缓存、不误删新条目 */
let epoch = 0

function cacheLyricSource(path: string, source: LyricSource | null) {
  rawCache.delete(path)
  rawCache.set(path, source)
  if (rawCache.size > MAX_CACHED_LYRICS) {
    const oldest = rawCache.keys().next().value
    if (oldest !== undefined) rawCache.delete(oldest)
  }
}

/** 把歌词实际来源转成可读标签，供操作日志 / 诊断排查（明确区分 JlocalData 权威源与同目录外挂） */
export function describeLyricSource(
  source: Pick<LyricSource, 'type' | 'origin' | 'source_path'>
): string {
  if (source.origin === 'library') {
    return source.source_path
      ? `资料目录歌词（JlocalData，${source.source_path}）`
      : '资料目录歌词（JlocalData/lyrics）'
  }
  if (source.origin === 'sidecar') {
    return source.source_path ? `同目录外挂歌词（${source.source_path}）` : '同目录外挂歌词'
  }
  if (source.origin === 'embedded' || source.type === 'embedded') return '内嵌歌词'
  if (source.type === 'external') return '外挂歌词'
  return '未知来源'
}

export function getCachedLyricSource(path: string): LyricSource | null | undefined {
  return rawCache.has(path) ? rawCache.get(path) : undefined
}

export function loadLyricSource(path: string): Promise<LyricSource | null> {
  if (rawCache.has(path)) return Promise.resolve(rawCache.get(path) ?? null)
  const existing = inflight.get(path)
  if (existing) return existing.task

  const requestEpoch = epoch
  const task = api
    .getLyrics(path)
    .then((source) => {
      // 有内容才是歌词；仅有 notice 时保留提示对象，供界面/日志显示跳过原因
      const normalized = source && (source.content || source.notice) ? source : null
      // 代际已变（缓存被整体刷新 / 重置）：旧在途结果既不回写缓存，也不能留在缓存里
      // 无歌词（null）不写入负缓存：外部新增 .lrc 或 JfixMusic 写回歌词后，无需先手动刷新即可重新读到
      if (epoch === requestEpoch && normalized !== null) {
        cacheLyricSource(path, normalized)
      }
      return normalized
    })
    .finally(() => {
      // 仅当当前 inflight 条目仍是本请求时才清理；代际已变则保留刷新后新建的条目
      if (inflight.get(path)?.epoch === requestEpoch) {
        inflight.delete(path)
      }
    })
  inflight.set(path, { epoch: requestEpoch, task })
  return task
}

/** 启动后在空闲阶段预热当前歌曲歌词；失败不抛出、不影响首屏。 */
export function prefetchLyrics(path: string | undefined): void {
  if (!path || rawCache.has(path)) return
  void loadLyricSource(path).catch(() => {})
}

let lyricsRevision = 0
const refreshListeners = new Set<() => void>()

/** 订阅「歌词缓存被整体刷新」事件（供歌词页 / 底栏歌词重新加载当前歌曲） */
export function subscribeLyricsRefresh(listener: () => void): () => void {
  refreshListeners.add(listener)
  return () => {
    refreshListeners.delete(listener)
  }
}

export function getLyricsRefreshRevision(): number {
  return lyricsRevision
}

/** 手动刷新后清空歌词缓存并通知所有歌词消费方重新读取（.lrc / 内嵌歌词变更后生效） */
export function refreshLyricsCache(): void {
  epoch += 1
  rawCache.clear()
  inflight.clear()
  lyricsRevision += 1
  refreshListeners.forEach((listener) => listener())
}

/** 仅供测试重置缓存状态 */
export function resetLyricsCacheForTests(): void {
  epoch = 0
  rawCache.clear()
  inflight.clear()
  lyricsRevision = 0
}
