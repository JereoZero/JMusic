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

import { usePlayerStore } from '../playerStore'
import { initCoverStore, useCoverStore } from '../coverStore'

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

describe('initCoverStore 初始化同步', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.getSongCoverLarge.mockResolvedValue('cover-preloaded')
    apiMocks.getSongCoverXLarge.mockResolvedValue(null)
    extractColorsSpy.mockResolvedValue(COLORS)
  })

  it('初始化前已存在的 currentSong 也会立即加载封面与取色', async () => {
    // 模拟启动即 Mini：先恢复播放状态，再调用 initCoverStore()
    usePlayerStore.setState({ currentSong: SONG })
    expect(useCoverStore.getState().path).toBeNull()
    expect(apiMocks.getSongCoverLarge).not.toHaveBeenCalled()

    initCoverStore()

    await waitFor(() => expect(useCoverStore.getState().path).toBe(SONG.path))
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-preloaded'))
    await waitFor(() => expect(useCoverStore.getState().colors).toEqual(COLORS))
    expect(useCoverStore.getState().colorsPath).toBe(SONG.path)
    expect(apiMocks.getSongCoverLarge).toHaveBeenCalledWith(SONG.path)
    expect(extractColorsSpy).toHaveBeenCalledWith('cover-preloaded')
  })
})
