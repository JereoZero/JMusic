// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import {
  getCachedPlayHistory,
  getPlayHistoryCacheRevision,
  resetPlayHistoryCache,
  writePlayHistoryCache,
} from '../playHistoryCache'
import type { PlayHistory } from '../../api'

const HISTORY: PlayHistory[] = [
  {
    id: 1,
    path: '/music/a.mp3',
    played_at: '2026-12-20T00:00:00Z',
    duration: 180,
    completed: 1,
    title: 'A',
    artist: 'Artist',
    album: 'Album',
  },
]

describe('playHistoryCache', () => {
  beforeEach(() => {
    resetPlayHistoryCache()
  })

  it('未写入时返回 null，按当前代际写入后可读取', () => {
    expect(getCachedPlayHistory()).toBeNull()
    const revision = getPlayHistoryCacheRevision()
    expect(writePlayHistoryCache(HISTORY, revision)).toBe(true)
    expect(getCachedPlayHistory()).toEqual(HISTORY)
  })

  it('重置后清空缓存并递增代际，旧代际的写入会被拒绝', () => {
    const staleRevision = getPlayHistoryCacheRevision()
    writePlayHistoryCache(HISTORY, staleRevision)

    resetPlayHistoryCache()

    expect(getCachedPlayHistory()).toBeNull()
    expect(getPlayHistoryCacheRevision()).toBe(staleRevision + 1)
    expect(writePlayHistoryCache(HISTORY, staleRevision)).toBe(false)
    expect(getCachedPlayHistory()).toBeNull()
  })

  it('重置后的新代际允许正常写入', () => {
    const staleRevision = getPlayHistoryCacheRevision()
    resetPlayHistoryCache()
    const freshRevision = getPlayHistoryCacheRevision()

    expect(freshRevision).toBeGreaterThan(staleRevision)
    expect(writePlayHistoryCache([], freshRevision)).toBe(true)
    expect(getCachedPlayHistory()).toEqual([])
  })
})
