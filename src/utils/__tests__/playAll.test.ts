// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { pickPlayAllStartSong } from '../playAll'
import type { Song } from '../../types'

function makeSong(id: string): Song {
  return {
    id,
    title: id,
    artist: '歌手',
    album: '专辑',
    duration: 180,
    path: `/music/${id}.mp3`,
    created_at: '2026-01-01T00:00:00Z',
  }
}

const S1 = makeSong('1')
const S2 = makeSong('2')
const S3 = makeSong('3')

describe('pickPlayAllStartSong', () => {
  it('顺序播放且当前歌曲在当前列表时，从第一首开始', () => {
    const start = pickPlayAllStartSong([S1, S2, S3], 'list', S2.path, () => 0.9)
    expect(start).toBe(S1)
  })

  it('顺序播放但当前歌曲不在当前列表时，随机选一首', () => {
    const start = pickPlayAllStartSong([S1, S2, S3], 'list', '/music/other.mp3', () => 0.9)
    expect(start).toBe(S3)
  })

  it('顺序播放且当前没有歌曲时，随机选一首', () => {
    const start = pickPlayAllStartSong([S1, S2, S3], 'list', null, () => 0)
    expect(start).toBe(S1)
  })

  it.each(['shuffle', 'hot', 'loop'] as const)(
    '%s 模式下即使当前歌曲在当前列表，也随机选一首',
    (mode) => {
      const start = pickPlayAllStartSong([S1, S2, S3], mode, S2.path, () => 0.9)
      expect(start).toBe(S3)
    }
  )

  it('空列表返回 null', () => {
    expect(pickPlayAllStartSong([], 'list', S1.path)).toBeNull()
  })
})
