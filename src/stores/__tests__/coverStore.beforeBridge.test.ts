import { describe, it, expect, vi, beforeEach } from 'vitest'
import { waitFor } from '@testing-library/react'
import type { AlbumColors } from '../../utils/coverColors'
import type { Song } from '../../types'

const apiMocks = vi.hoisted(() => ({
  getSongCover: vi.fn(),
  getSongCoverLarge: vi.fn(),
  getSongCoverRail: vi.fn(),
  getSongCoverXLarge: vi.fn(),
  getSongCoversBatch: vi.fn(),
  getSongCoversBatchAtSize: vi.fn(),
}))
const extractColorsSpy = vi.hoisted(() => vi.fn())
const systemArtworkSpy = vi.hoisted(() => vi.fn())

vi.mock('../../api', () => ({ default: apiMocks }))

vi.mock('../../utils/coverColors', async () => {
  const actual =
    await vi.importActual<typeof import('../../utils/coverColors')>('../../utils/coverColors')
  return { ...actual, extractColors: extractColorsSpy }
})

vi.mock('../playerSystemMedia', async () => {
  const actual =
    await vi.importActual<typeof import('../playerSystemMedia')>('../playerSystemMedia')
  return { ...actual, setSystemMediaArtwork: systemArtworkSpy }
})

import { initCoverStore, useCoverStore } from '../coverStore'
import { bindCoverPlayerStore } from '../coverPlayerBridge'

const SONG: Song = {
  id: 'preloaded',
  title: 'preloaded',
  artist: '歌手',
  album: '专辑',
  duration: 200,
  path: '/music/preloaded.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const COLORS: AlbumColors = {
  lyrics: '#111111',
  playerBar: '#222222',
  main: '#333333',
  sidebar: '#444444',
  accent: '#555555',
}

describe('initCoverStore 无桥初始化防护', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.getSongCoverLarge.mockResolvedValue('cover-preloaded')
    apiMocks.getSongCoverXLarge.mockResolvedValue(null)
    extractColorsSpy.mockResolvedValue(COLORS)
  })

  it('早于 playerStore 调用 initCoverStore，桥注入后仍会订阅并加载已有歌曲封面', async () => {
    // 此文件不导入 playerStore：调用 initCoverStore 时桥仍为空，订阅应先挂起而不是永久锁成 no-op
    initCoverStore()
    expect(apiMocks.getSongCoverLarge).not.toHaveBeenCalled()

    bindCoverPlayerStore({
      getCurrentSong: () => SONG,
      subscribeCurrentSongPath: () => () => {},
    })

    await waitFor(() => expect(useCoverStore.getState().path).toBe(SONG.path))
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-preloaded'))
    expect(apiMocks.getSongCoverLarge).toHaveBeenCalledWith(SONG.path)
    expect(useCoverStore.getState().colors).toEqual(COLORS)
  })
})
