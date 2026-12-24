import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, waitFor } from '@testing-library/react'
import api from '../../api'
import { usePlayerStore } from '../playerStore'
import {
  useCoverStore,
  initCoverStore,
  clearCoverStoreCache,
  reloadCurrentCover,
} from '../coverStore'
import { clearCoverCache } from '../../hooks/useSongCover'
import type { Song } from '../../types'

vi.mock('../../api', () => ({
  default: {
    getSongCover: vi.fn(),
    getSongCoverLarge: vi.fn(),
    getSongCoverRail: vi.fn(),
    getSongCoverXLarge: vi.fn(),
    getSongCoversBatch: vi.fn(),
  },
}))

const makeSong = (id: string): Song => ({
  id,
  title: id,
  artist: '歌手',
  album: '专辑',
  duration: 200,
  path: `/music/${id}.mp3`,
  created_at: '2026-01-01T00:00:00Z',
})

describe('coverStore 切歌封面过渡', () => {
  beforeEach(() => {
    usePlayerStore.setState({ currentSong: null })
    clearCoverStoreCache()
    clearCoverCache()
    vi.clearAllMocks()
    initCoverStore()
  })

  it('切歌时新封面尚未缓存则保留上一张，加载完成后再替换', async () => {
    let resolveB: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverLarge).mockImplementation((path: string) => {
      if (path.endsWith('a.mp3')) return Promise.resolve('cover-a')
      return new Promise<string | null>((resolve) => {
        resolveB = resolve
      })
    })

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-a'))

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('b') })
    })
    await waitFor(() => expect(useCoverStore.getState().path).toBe('/music/b.mp3'))
    // 新封面加载期间旧封面仍显示，不出现无图占位
    expect(useCoverStore.getState().cover).toBe('cover-a')
    expect(useCoverStore.getState().isLoading).toBe(true)

    await waitFor(() => expect(resolveB).not.toBeNull())
    act(() => resolveB?.('cover-b'))
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-b'))
    expect(useCoverStore.getState().isLoading).toBe(false)
  })

  it('新歌确认没有封面后才清空旧封面', async () => {
    let resolveB: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverLarge).mockImplementation((path: string) => {
      if (path.endsWith('a.mp3')) return Promise.resolve('cover-a')
      return new Promise<string | null>((resolve) => {
        resolveB = resolve
      })
    })

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-a'))

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('b') })
    })
    await waitFor(() => expect(useCoverStore.getState().path).toBe('/music/b.mp3'))
    expect(useCoverStore.getState().cover).toBe('cover-a')
    expect(useCoverStore.getState().isLoading).toBe(true)

    await waitFor(() => expect(resolveB).not.toBeNull())
    act(() => resolveB?.(null))
    await waitFor(() => expect(useCoverStore.getState().cover).toBeNull())
    expect(useCoverStore.getState().isLoading).toBe(false)
  })

  it('清空曲库缓存后重载当前歌曲会重新加载封面', async () => {
    vi.mocked(api.getSongCoverLarge).mockResolvedValue('cover-a')

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-a'))

    clearCoverStoreCache()
    expect(useCoverStore.getState().cover).toBeNull()
    reloadCurrentCover()
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-a'))
  })
})
