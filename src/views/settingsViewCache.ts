import type { CoverCacheStats } from '../api/modules/types'

export type SettingsTab =
  | 'general'
  | 'interface'
  | 'playback'
  | 'updates'
  | 'about'
  | 'agent'
  | 'debug'

export const SETTINGS_DEBUG_CACHE_TTL_MS = 30_000

export interface SettingsViewCache {
  /** 上次停留的设置标签，切回设置页时恢复 */
  activeTab: SettingsTab
  coverCacheStats: CoverCacheStats | null
  coverCacheStatsError: boolean
  coverCacheStatsLoaded: boolean
  coverCacheStatsCachedAt: number | null
}

function createInitialCache(): SettingsViewCache {
  return {
    activeTab: 'general',
    coverCacheStats: null,
    coverCacheStatsError: false,
    coverCacheStatsLoaded: false,
    coverCacheStatsCachedAt: null,
  }
}

let cache = createInitialCache()

export function getSettingsViewCache(): SettingsViewCache {
  return cache
}

export function updateSettingsViewCache(patch: Partial<SettingsViewCache>): void {
  cache = { ...cache, ...patch }
}

/** 判断某条调试页缓存是否过期；没有成功时间戳视为过期 */
export function isSettingsCacheEntryStale(cachedAt: number | null, now = Date.now()): boolean {
  if (cachedAt === null) return true
  return now - cachedAt >= SETTINGS_DEBUG_CACHE_TTL_MS
}

/** 显式失效设置页缓存（测试/需要强制重读时使用） */
export function resetSettingsViewCache(): void {
  cache = createInitialCache()
}
