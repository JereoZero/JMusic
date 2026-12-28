import { describe, expect, it, beforeEach } from 'vitest'
import {
  SETTINGS_DEBUG_CACHE_TTL_MS,
  getSettingsViewCache,
  isSettingsCacheEntryStale,
  resetSettingsViewCache,
  updateSettingsViewCache,
} from '../settingsViewCache'

describe('settingsViewCache 调试缓存 TTL', () => {
  beforeEach(() => {
    resetSettingsViewCache()
  })

  it('初始状态为通用标签，封面缓存未加载且未记录时间戳', () => {
    expect(getSettingsViewCache()).toEqual({
      activeTab: 'general',
      coverCacheStats: null,
      coverCacheStatsError: false,
      coverCacheStatsLoaded: false,
      coverCacheStatsCachedAt: null,
    })
  })

  it('treats missing timestamp as stale and expires after TTL', () => {
    expect(isSettingsCacheEntryStale(null, 1000)).toBe(true)
    expect(isSettingsCacheEntryStale(1000, 1000 + SETTINGS_DEBUG_CACHE_TTL_MS - 1)).toBe(false)
    expect(isSettingsCacheEntryStale(1000, 1000 + SETTINGS_DEBUG_CACHE_TTL_MS)).toBe(true)
  })

  it('updateSettingsViewCache patches fields and reset restores initial state', () => {
    const stats = {
      fileCount: 2,
      totalBytes: 1024,
    }
    updateSettingsViewCache({
      activeTab: 'debug',
      coverCacheStats: stats,
      coverCacheStatsError: false,
      coverCacheStatsLoaded: true,
      coverCacheStatsCachedAt: 1000,
    })

    const cache = getSettingsViewCache()
    expect(cache.activeTab).toBe('debug')
    expect(cache.coverCacheStats).toEqual(stats)
    expect(cache.coverCacheStatsLoaded).toBe(true)
    expect(cache.coverCacheStatsCachedAt).toBe(1000)

    updateSettingsViewCache({ coverCacheStatsCachedAt: 0 })
    expect(getSettingsViewCache().activeTab).toBe('debug')
    expect(getSettingsViewCache().coverCacheStatsCachedAt).toBe(0)

    resetSettingsViewCache()
    expect(getSettingsViewCache().activeTab).toBe('general')
    expect(getSettingsViewCache().coverCacheStats).toBeNull()
    expect(getSettingsViewCache().coverCacheStatsLoaded).toBe(false)
  })
})
