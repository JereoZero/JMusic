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
const inflight = new Map<string, Promise<LyricSource | null>>()

function cacheLyricSource(path: string, source: LyricSource | null) {
  rawCache.delete(path)
  rawCache.set(path, source)
  if (rawCache.size > MAX_CACHED_LYRICS) {
    const oldest = rawCache.keys().next().value
    if (oldest !== undefined) rawCache.delete(oldest)
  }
}

export function getCachedLyricSource(path: string): LyricSource | null | undefined {
  return rawCache.has(path) ? rawCache.get(path) : undefined
}

export function loadLyricSource(path: string): Promise<LyricSource | null> {
  if (rawCache.has(path)) return Promise.resolve(rawCache.get(path) ?? null)
  const existing = inflight.get(path)
  if (existing) return existing

  const task = api
    .getLyrics(path)
    .then((source) => {
      const normalized = source?.content ? source : null
      cacheLyricSource(path, normalized)
      return normalized
    })
    .finally(() => {
      inflight.delete(path)
    })
  inflight.set(path, task)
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
  rawCache.clear()
  inflight.clear()
  lyricsRevision += 1
  refreshListeners.forEach((listener) => listener())
}

/** 仅供测试重置缓存状态 */
export function resetLyricsCacheForTests(): void {
  rawCache.clear()
  inflight.clear()
  lyricsRevision = 0
}
