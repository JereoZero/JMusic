import { describe, expect, it } from 'vitest'
import { pickStartupMiniQueueIndex } from '../startupMiniQueue'

const songs = [{ path: '/a.mp3' }, { path: '/b.mp3' }, { path: '/c.mp3' }]

describe('pickStartupMiniQueueIndex', () => {
  it('优先按 lastSongPath 匹配当前歌曲', () => {
    expect(
      pickStartupMiniQueueIndex({ queue: songs, lastSongPath: '/b.mp3', currentIndex: 2 })
    ).toBe(1)
  })

  it('lastSongPath 缺失或不在队列时退回 currentIndex', () => {
    expect(pickStartupMiniQueueIndex({ queue: songs, lastSongPath: null, currentIndex: 2 })).toBe(
      2
    )
    expect(
      pickStartupMiniQueueIndex({ queue: songs, lastSongPath: '/missing.mp3', currentIndex: 1 })
    ).toBe(1)
  })

  it('下标非法时退回第一首，空队列返回 -1', () => {
    expect(
      pickStartupMiniQueueIndex({ queue: songs, lastSongPath: null, currentIndex: 99 })
    ).toBe(0)
    expect(
      pickStartupMiniQueueIndex({ queue: songs, lastSongPath: null, currentIndex: -1 })
    ).toBe(0)
    expect(pickStartupMiniQueueIndex({ queue: [], lastSongPath: '/a.mp3', currentIndex: 0 })).toBe(
      -1
    )
  })
})