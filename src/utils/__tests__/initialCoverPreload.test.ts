import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../../types'

const prefetchAlbumCovers = vi.fn()
const syncAlbumCoverPaths = vi.fn()

vi.mock('../albumCoverPrefetch', () => ({
  prefetchAlbumCovers: (...args: unknown[]) => prefetchAlbumCovers(...args),
}))

vi.mock('../albumCoverCache', () => ({
  syncAlbumCoverPaths: (...args: unknown[]) => syncAlbumCoverPaths(...args),
}))

import {
  COLD_REVEAL_GRID_ALBUM_LIMIT,
  COLD_REVEAL_LOCAL_SONG_LIMIT,
  preloadColdRevealCovers,
} from '../initialCoverPreload'

const song = (id: string, album: string): Song => ({
  id,
  title: `Title ${id}`,
  artist: 'Artist',
  album,
  duration: 180,
  path: `/music/${id}.mp3`,
  created_at: '2024-01-01T00:00:00.000Z',
})

describe('preloadColdRevealCovers', () => {
  beforeEach(() => {
    prefetchAlbumCovers.mockReset()
    syncAlbumCoverPaths.mockReset()
    prefetchAlbumCovers.mockResolvedValue(undefined)
  })

  it('先同步专辑代表路径，再并发预取专辑/歌手网格 xlarge 与本地列表 small 封面', async () => {
    const songs = [song('a1', 'Album A'), song('b1', 'Album B'), song('a2', 'Album A')]
    const hiddenPaths = new Set<string>()

    await preloadColdRevealCovers(songs, hiddenPaths)

    expect(syncAlbumCoverPaths).toHaveBeenCalledWith(songs, hiddenPaths)
    expect(prefetchAlbumCovers).toHaveBeenCalledTimes(3)

    const [gridTargets, gridOptions] = prefetchAlbumCovers.mock.calls[0]
    expect(gridOptions).toEqual({ size: 'xlarge', fallback: true })
    // 默认按歌曲数倒序：Album A（2 首）在 Album B 前，代表曲目为专辑第一首
    expect(gridTargets).toEqual([
      { albumKey: expect.any(String), path: '/music/a1.mp3' },
      { albumKey: expect.any(String), path: '/music/b1.mp3' },
    ])

    const [artistTargets, artistOptions] = prefetchAlbumCovers.mock.calls[1]
    expect(artistOptions).toEqual({ size: 'xlarge', fallback: true })
    // 专辑页默认歌手页签：同一位歌手的兜底封面取首曲所属专辑代表路径
    expect(artistTargets).toEqual([{ albumKey: expect.any(String), path: '/music/a1.mp3' }])

    const [localTargets, localOptions] = prefetchAlbumCovers.mock.calls[2]
    expect(localOptions).toEqual({ size: 'small', fallback: true })
    // 本地列表按可见歌曲顺序，同专辑只保留第一首
    expect(localTargets.map((t: { path: string }) => t.path)).toEqual([
      '/music/a1.mp3',
      '/music/b1.mp3',
    ])
  })

  it('已有歌手自定义封面时，冷启动也按 raw 路径覆盖并去重兜底', async () => {
    const songs = [song('a1', 'Album A'), song('b1', 'Album B')]

    await preloadColdRevealCovers(songs, new Set(), { artist: '/music/b1.mp3' })

    const [artistTargets] = prefetchAlbumCovers.mock.calls[1]
    expect(artistTargets).toEqual([
      { albumKey: expect.any(String), path: '/music/a1.mp3' },
      { albumKey: 'custom-artist:artist', path: '/music/b1.mp3', rawPath: true },
    ])
  })

  it('隐藏歌曲不参与首屏预热', async () => {
    const songs = [song('a1', 'Album A'), song('b1', 'Album B'), song('a2', 'Album A')]
    const hiddenPaths = new Set(['/music/a1.mp3'])

    await preloadColdRevealCovers(songs, hiddenPaths)

    expect(syncAlbumCoverPaths).toHaveBeenCalledWith([songs[1], songs[2]], hiddenPaths)
    const [gridTargets] = prefetchAlbumCovers.mock.calls[0]
    expect(gridTargets.map((t: { path: string }) => t.path)).toEqual([
      '/music/a2.mp3',
      '/music/b1.mp3',
    ])
    const [artistTargets] = prefetchAlbumCovers.mock.calls[1]
    expect(artistTargets.map((t: { path: string }) => t.path)).toEqual(['/music/b1.mp3'])
    const [localTargets] = prefetchAlbumCovers.mock.calls[2]
    expect(localTargets.map((t: { path: string }) => t.path)).toEqual([
      '/music/b1.mp3',
      '/music/a2.mp3',
    ])
  })

  it('空曲库不触发预热，预取失败也不阻塞首屏显示', async () => {
    await preloadColdRevealCovers([], new Set())
    expect(syncAlbumCoverPaths).not.toHaveBeenCalled()
    expect(prefetchAlbumCovers).not.toHaveBeenCalled()

    prefetchAlbumCovers.mockRejectedValueOnce(new Error('network'))
    await expect(
      preloadColdRevealCovers([song('a1', 'Album A')], new Set())
    ).resolves.toBeUndefined()
  })

  it('首屏预热数量有上限，不把超大曲库全部塞进冷启动等待路径', async () => {
    const manySongs = Array.from({ length: COLD_REVEAL_LOCAL_SONG_LIMIT + 30 }, (_, i) =>
      song(`s${i}`, `Album ${i}`)
    )
    await preloadColdRevealCovers(manySongs, new Set())

    const [gridTargets] = prefetchAlbumCovers.mock.calls[0]
    const [artistTargets] = prefetchAlbumCovers.mock.calls[1]
    const [localTargets] = prefetchAlbumCovers.mock.calls[2]
    expect(gridTargets).toHaveLength(COLD_REVEAL_GRID_ALBUM_LIMIT)
    expect(artistTargets).toHaveLength(1)
    expect(localTargets).toHaveLength(COLD_REVEAL_LOCAL_SONG_LIMIT)
  })
})
