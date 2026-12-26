import { describe, expect, it, beforeEach } from 'vitest'
import {
  SETTINGS_DEBUG_CACHE_TTL_MS,
  getSettingsViewCache,
  invalidateSettingsDebugCache,
  isSettingsCacheEntryStale,
  resetSettingsViewCache,
  updateSettingsViewCache,
} from '../settingsViewCache'

describe('settingsViewCache 调试缓存 TTL', () => {
  beforeEach(() => {
    resetSettingsViewCache()
  })

  it('treats missing timestamp as stale and expires after TTL', () => {
    expect(isSettingsCacheEntryStale(null, 1000)).toBe(true)
    expect(isSettingsCacheEntryStale(1000, 1000 + SETTINGS_DEBUG_CACHE_TTL_MS - 1)).toBe(false)
    expect(isSettingsCacheEntryStale(1000, 1000 + SETTINGS_DEBUG_CACHE_TTL_MS)).toBe(true)
  })

  it('invalidates debug caches while keeping active tab and filters', () => {
    updateSettingsViewCache({
      activeTab: 'debug',
      logFilter: 'error',
      logSourceFilter: 'operation',
      logs: [
        {
          id: 1,
          level: 'ERROR',
          message: 'x',
          target: null,
          created_at: '2026-12-26 12:00:00',
        },
      ],
      logsFilter: 'error',
      logsCachedAt: Date.now(),
      logFilePath: '/tmp/a.log',
      logFilePathLoaded: true,
      logFilePathCachedAt: Date.now(),
    })
    invalidateSettingsDebugCache()
    const cache = getSettingsViewCache()
    expect(cache.activeTab).toBe('debug')
    expect(cache.logFilter).toBe('error')
    expect(cache.logSourceFilter).toBe('operation')
    expect(cache.logs).toEqual([])
    expect(cache.logsFilter).toBeNull()
    expect(cache.logsCachedAt).toBeNull()
    expect(cache.logFilePathLoaded).toBe(false)
  })
})
