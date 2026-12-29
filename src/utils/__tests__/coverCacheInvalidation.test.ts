import { describe, it, expect, beforeEach } from 'vitest'
import type { Song } from '../../types'
import { albumKeyOfSong } from '../albums'
import {
  clearAlbumCoverPathRegistry,
  getAlbumCoverPath,
  syncAlbumCoverPaths,
} from '../albumCoverCache'
import {
  collectScanCoverInvalidationPaths,
  snapshotAlbumCoverPaths,
} from '../coverCacheInvalidation'

function makeSong(id: string, album: string, artist = '歌手'): Song {
  return {
    id,
    title: id,
    artist,
    album,
    duration: 200,
    path: `/music/${album}/${id}.mp3`,
    created_at: '2026-01-01T00:00:00Z',
  }
}

describe('扫描后封面缓存精确失效', () => {
  beforeEach(() => {
    clearAlbumCoverPathRegistry()
  })

  it('扫描无封面变化时返回空集合，保留所有已加载封面', () => {
    const songA = makeSong('a1', '专辑一')
    const songB = makeSong('b1', '专辑二')
    syncAlbumCoverPaths([songA, songB])
    const snapshot = snapshotAlbumCoverPaths([songA, songB])

    const invalidated = collectScanCoverInvalidationPaths(
      [songA, songB],
      [songA, songB],
      [],
      snapshot
    )

    expect(invalidated.size).toBe(0)
  })

  it('专辑非代表曲目封面变化时，同时失效共享代表路径与变化路径', () => {
    const songA1 = makeSong('a1', '共享专辑')
    const songA2 = makeSong('a2', '共享专辑')
    const songB = makeSong('b1', '另一张专辑')
    const previousSongs = [songA1, songA2, songB]
    syncAlbumCoverPaths(previousSongs)
    const snapshot = snapshotAlbumCoverPaths(previousSongs)
    expect(getAlbumCoverPath(albumKeyOfSong(songA1))).toBe(songA1.path)

    const invalidated = collectScanCoverInvalidationPaths(
      previousSongs,
      previousSongs,
      [songA2.path],
      snapshot
    )

    expect(invalidated.has(songA1.path)).toBe(true)
    expect(invalidated.has(songA2.path)).toBe(true)
    expect(invalidated.has(songB.path)).toBe(false)
  })

  it('歌曲增删导致专辑代表路径切换时，新旧代表路径都失效且不影响无关专辑', () => {
    const songA1 = makeSong('a1', '共享专辑')
    const songA2 = makeSong('a2', '共享专辑')
    const songB = makeSong('b1', '另一张专辑')
    const previousSongs = [songA1, songA2, songB]
    syncAlbumCoverPaths(previousSongs)
    const snapshot = snapshotAlbumCoverPaths(previousSongs)

    const nextSongs = [songA2, songB]
    syncAlbumCoverPaths(nextSongs)
    expect(getAlbumCoverPath(albumKeyOfSong(songA2))).toBe(songA2.path)

    const invalidated = collectScanCoverInvalidationPaths(previousSongs, nextSongs, [], snapshot)

    expect(invalidated.has(songA1.path)).toBe(true)
    expect(invalidated.has(songA2.path)).toBe(true)
    expect(invalidated.has(songB.path)).toBe(false)
  })
})
