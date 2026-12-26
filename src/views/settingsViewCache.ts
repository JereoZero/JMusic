import type { AppLog, CoverCacheStats } from '../api/modules/types'

export type SettingsTab = 'general' | 'interface' | 'agent' | 'guide' | 'debug'
export type SettingsLogFilter = 'all' | 'info' | 'warn' | 'error'
export type SettingsLogSourceFilter = 'all' | 'system' | 'operation'

export interface SettingsViewCache {
  /** 上次停留的设置标签，切回设置页时恢复 */
  activeTab: SettingsTab
  logFilter: SettingsLogFilter
  logSourceFilter: SettingsLogSourceFilter
  logs: AppLog[]
  /** 当前缓存的 logs 对应的筛选条件；与 logFilter 不一致时重新拉取 */
  logsFilter: SettingsLogFilter | null
  logFilePath: string
  logFilePathLoaded: boolean
  coverCacheStats: CoverCacheStats | null
  coverCacheStatsError: boolean
  coverCacheStatsLoaded: boolean
}

function createInitialCache(): SettingsViewCache {
  return {
    activeTab: 'general',
    logFilter: 'all',
    logSourceFilter: 'all',
    logs: [],
    logsFilter: null,
    logFilePath: '',
    logFilePathLoaded: false,
    coverCacheStats: null,
    coverCacheStatsError: false,
    coverCacheStatsLoaded: false,
  }
}

let cache = createInitialCache()

export function getSettingsViewCache(): SettingsViewCache {
  return cache
}

export function updateSettingsViewCache(patch: Partial<SettingsViewCache>): void {
  cache = { ...cache, ...patch }
}

/** 显式失效设置页缓存（测试/需要强制重读时使用） */
export function resetSettingsViewCache(): void {
  cache = createInitialCache()
}
