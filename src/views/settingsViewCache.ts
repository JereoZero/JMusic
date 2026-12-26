import type { AppLog, CoverCacheStats } from '../api/modules/types'

export type SettingsTab = 'general' | 'interface' | 'agent' | 'guide' | 'debug'
export type SettingsLogFilter = 'all' | 'info' | 'warn' | 'error' | 'debug'
export type SettingsLogSourceFilter = 'all' | 'system' | 'operation'

export const SETTINGS_DEBUG_CACHE_TTL_MS = 30_000

export interface SettingsViewCache {
  /** 上次停留的设置标签，切回设置页时恢复 */
  activeTab: SettingsTab
  logFilter: SettingsLogFilter
  logSourceFilter: SettingsLogSourceFilter
  logs: AppLog[]
  /** 当前缓存的 logs 对应的筛选条件；与 logFilter 不一致时重新拉取 */
  logsFilter: SettingsLogFilter | null
  logsCachedAt: number | null
  logFilePath: string
  logFilePathLoaded: boolean
  logFilePathCachedAt: number | null
  coverCacheStats: CoverCacheStats | null
  coverCacheStatsError: boolean
  coverCacheStatsLoaded: boolean
  coverCacheStatsCachedAt: number | null
}

function createInitialCache(): SettingsViewCache {
  return {
    activeTab: 'general',
    logFilter: 'all',
    logSourceFilter: 'all',
    logs: [],
    logsFilter: null,
    logsCachedAt: null,
    logFilePath: '',
    logFilePathLoaded: false,
    logFilePathCachedAt: null,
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

/** 仅失效调试页的日志/路径/缓存统计，保留当前标签与筛选；用于数据重置等需要强制重读的场景 */
export function invalidateSettingsDebugCache(): void {
  cache = {
    ...cache,
    logs: [],
    logsFilter: null,
    logsCachedAt: null,
    logFilePath: '',
    logFilePathLoaded: false,
    logFilePathCachedAt: null,
    coverCacheStats: null,
    coverCacheStatsError: false,
    coverCacheStatsLoaded: false,
    coverCacheStatsCachedAt: null,
  }
}

/** 显式失效设置页缓存（测试/需要强制重读时使用） */
export function resetSettingsViewCache(): void {
  cache = createInitialCache()
}
