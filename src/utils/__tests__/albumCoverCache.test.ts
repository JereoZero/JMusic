import { describe, it, expect, vi, beforeEach } from 'vitest'
import api from '../../api'
import type { Song } from '../../types'
import { albumKeyOfSong } from '../albums'
import {
  resolveAlbumCoverPath,
  resolveSongAlbumCoverPath,
  getAlbumCoverPath,
  syncAlbumCoverPaths,
  clearAlbumCoverPathRegistry,
} from '../albumCoverCache'
import { artistCoverPrefetchTargets, prefetchAlbumCovers } from '../albumCoverPrefetch'
import { artistKeyOfName, type Artist } from '../artists'
import {
  clearCoverCache,
  getCachedCover,
  invalidateCachedCovers,
  setCachedCover,
} from '../../hooks/useSongCover'

vi.mock('../../api', () => ({
  default: {
    getSongCover: vi.fn(),
    getSongCoverLarge: vi.fn(),
    getSongCoverRail: vi.fn(),
    getSongCoverXLarge: vi.fn(),
    getSongCoversBatch: vi.fn(),
    getSongCoversBatchAtSize: vi.fn(),
  },
}))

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

describe('专辑封面共享缓存路径', () => {
  beforeEach(() => {
    clearCoverCache()
    clearAlbumCoverPathRegistry()
    vi.clearAllMocks()
  })

  it('代表路径由曲库顺序决定，与首次查询/渲染的是哪首歌无关', () => {
    const songA = makeSong('a1', '共享专辑')
    const songB = makeSong('a2', '共享专辑')
    const songOther = makeSong('b1', '另一张专辑')
    syncAlbumCoverPaths([songA, songB, songOther])

    const albumKey = albumKeyOfSong(songA)
    // 先查第二首，也必须拿到曲库顺序第一首作为统一代表路径
    expect(resolveAlbumCoverPath(albumKey, songB.path)).toBe(songA.path)
    expect(resolveAlbumCoverPath(albumKey, songA.path)).toBe(songA.path)
    expect(getAlbumCoverPath(albumKey)).toBe(songA.path)
    expect(resolveAlbumCoverPath(albumKeyOfSong(songOther), songOther.path)).toBe(songOther.path)
  })

  it('隐藏列表变化后重建代表路径：优先第一首可见歌曲，全隐藏专辑仍保持稳定', () => {
    const songA = makeSong('a1', '共享专辑')
    const songB = makeSong('a2', '共享专辑')
    const songHiddenOnly = makeSong('h1', '隐藏专辑')
    const albumKey = albumKeyOfSong(songA)

    syncAlbumCoverPaths([songA, songB, songHiddenOnly], new Set([songA.path]))
    expect(getAlbumCoverPath(albumKey)).toBe(songB.path)

    syncAlbumCoverPaths([songA, songB, songHiddenOnly], new Set())
    expect(getAlbumCoverPath(albumKey)).toBe(songA.path)

    syncAlbumCoverPaths([songHiddenOnly], new Set([songHiddenOnly.path]))
    expect(getAlbumCoverPath(albumKeyOfSong(songHiddenOnly))).toBe(songHiddenOnly.path)
  })

  it('歌曲路径解析统一指向专辑代表路径', () => {
    const songA = makeSong('a1', '共享专辑')
    const songB = makeSong('a2', '共享专辑')
    syncAlbumCoverPaths([songA, songB])

    expect(resolveSongAlbumCoverPath(songA)).toBe(songA.path)
    expect(resolveSongAlbumCoverPath(songB)).toBe(songA.path)
  })

  it('曲库外专辑只回退到自身路径，不在读取时登记全局映射', () => {
    const albumKey = 'unknown\u0000unknown'
    expect(resolveAlbumCoverPath(albumKey, '/music/external/a.mp3')).toBe('/music/external/a.mp3')
    expect(getAlbumCoverPath(albumKey)).toBeUndefined()
  })

  it('预取同专辑多首歌只把代表路径送入一次批量请求', async () => {
    const songA = makeSong('a1', '共享专辑')
    const songB = makeSong('a2', '共享专辑')
    const songC = makeSong('a3', '共享专辑')
    syncAlbumCoverPaths([songA, songB, songC])
    const albumKey = albumKeyOfSong(songA)
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({
      [songA.path]: 'cover-a',
    })

    prefetchAlbumCovers([
      { albumKey, path: songA.path },
      { albumKey, path: songB.path },
      { albumKey, path: songC.path },
    ])

    await vi.waitFor(() => {
      expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(1)
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith([songA.path], 'small')
    await vi.waitFor(() => {
      expect(getCachedCover(songA.path, 'small')).toBe('cover-a')
    })
  })

  it('rawPath 目标按原始歌曲路径预取，不被专辑代表路径表改写', async () => {
    const songA = makeSong('a1', '共享专辑')
    const songB = makeSong('a2', '共享专辑')
    syncAlbumCoverPaths([songA, songB])
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({
      [songB.path]: 'cover-b',
    })

    prefetchAlbumCovers([{ albumKey: albumKeyOfSong(songB), path: songB.path, rawPath: true }], {
      size: 'xlarge',
    })

    await vi.waitFor(() => {
      expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith([songB.path], 'xlarge')
    })
    await vi.waitFor(() => {
      expect(getCachedCover(songB.path, 'xlarge')).toBe('cover-b')
    })
  })

  it('歌手窗口预取同时带上默认专辑封面和有效的自定义头像封面', () => {
    const songA = makeSong('a1', '专辑 A', '歌手 A')
    const songA2 = makeSong('a2', '专辑 A2', '歌手 A')
    const songB = makeSong('b1', '专辑 B', '歌手 B')
    const artistA: Artist = {
      key: artistKeyOfName('歌手 A'),
      name: '歌手 A',
      songs: [songA, songA2],
      totalDuration: 400,
      coverSong: songA,
      albumCount: 2,
    }
    const artistB: Artist = {
      key: artistKeyOfName('歌手 B'),
      name: '歌手 B',
      songs: [songB],
      totalDuration: 200,
      coverSong: songB,
      albumCount: 1,
    }
    const targets = artistCoverPrefetchTargets([artistA, artistB], (artist) =>
      artist.key === artistA.key ? songA2.path : undefined
    )
    expect(targets).toEqual([
      { albumKey: albumKeyOfSong(songA), path: songA.path },
      {
        albumKey: `custom-artist:${artistA.key}`,
        path: songA2.path,
        rawPath: true,
      },
      { albumKey: albumKeyOfSong(songB), path: songB.path },
    ])
  })

  it('精确失效只清代表路径的缓存，不破坏稳定的专辑映射', () => {
    const songA = makeSong('a1', '共享专辑')
    const songB = makeSong('a2', '共享专辑')
    syncAlbumCoverPaths([songA, songB])
    const albumKey = albumKeyOfSong(songA)
    const canonical = resolveAlbumCoverPath(albumKey, songB.path)
    expect(canonical).toBe(songA.path)
    setCachedCover(canonical, 'small', 'cover-a')

    invalidateCachedCovers([songA.path])

    expect(getAlbumCoverPath(albumKey)).toBe(songA.path)
    expect(getCachedCover(songA.path, 'small')).toBeUndefined()
    // 其余歌曲仍指向同一代表路径，下一次请求会重新写回同一缓存键
    expect(resolveAlbumCoverPath(albumKey, songB.path)).toBe(songA.path)
  })
})
