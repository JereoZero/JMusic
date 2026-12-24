import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import api from '../../api'
import {
  useSongCover,
  useRetainedSongCover,
  getCachedCover,
  clearCoverCache,
  prefetchCovers,
} from '../useSongCover'

vi.mock('../../api', () => ({
  default: {
    getSongCover: vi.fn(),
    getSongCoverLarge: vi.fn(),
    getSongCoverRail: vi.fn(),
    getSongCoverXLarge: vi.fn(),
    getSongCoversBatch: vi.fn(),
  },
}))

describe('useSongCover', () => {
  beforeEach(() => {
    clearCoverCache()
    vi.clearAllMocks()
  })

  it('加载后写入缓存，卸载重挂不再重复请求', async () => {
    vi.mocked(api.getSongCoverXLarge).mockResolvedValue('cover-a')

    const first = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(first.result.current.cover).toBe('cover-a'))
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
    first.unmount()

    const second = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    expect(second.result.current.cover).toBe('cover-a')
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
  })

  it('缓存中的封面被淘汰 / 清空后，已挂载卡片仍保留当前封面且不重复请求', async () => {
    vi.mocked(api.getSongCoverXLarge).mockResolvedValue('cover-a')

    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    // 模拟 LRU 淘汰（遍历大量专辑时全局缓存会丢掉更早的条目）
    act(() => {
      clearCoverCache()
    })

    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()
    expect(result.current.cover).toBe('cover-a')
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
  })

  it('切换歌曲时立即切换为新歌封面，不沿用上一首', async () => {
    vi.mocked(api.getSongCoverXLarge).mockImplementation(async (path: string) =>
      path.endsWith('a.mp3') ? 'cover-a' : 'cover-b'
    )

    const { result, rerender } = renderHook(({ path }) => useSongCover(path, 'xlarge'), {
      initialProps: { path: '/music/a.mp3' },
    })
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    rerender({ path: '/music/b.mp3' })
    await waitFor(() => expect(result.current.cover).toBe('cover-b'))
  })
  it('useRetainedSongCover 切歌加载期间保留上一张，新封面到达后切换', async () => {
    let resolveB: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverXLarge).mockImplementation((path: string) => {
      if (path.endsWith('a.mp3')) return Promise.resolve('cover-a')
      return new Promise<string | null>((resolve) => {
        resolveB = resolve
      })
    })

    const { result, rerender } = renderHook(({ path }) => useRetainedSongCover(path, 'xlarge'), {
      initialProps: { path: '/music/a.mp3' },
    })
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    rerender({ path: '/music/b.mp3' })
    expect(result.current.cover).toBe('cover-a')
    expect(result.current.isSettled).toBe(false)

    await waitFor(() => expect(resolveB).not.toBeNull())
    act(() => resolveB?.('cover-b'))
    await waitFor(() => expect(result.current.cover).toBe('cover-b'))
    expect(result.current.isSettled).toBe(true)
  })

  it('useRetainedSongCover 在新歌确认无封面后才清空，不长期保留旧图', async () => {
    vi.mocked(api.getSongCoverXLarge).mockImplementation(async (path: string) =>
      path.endsWith('a.mp3') ? 'cover-a' : null
    )

    const { result, rerender } = renderHook(({ path }) => useRetainedSongCover(path, 'xlarge'), {
      initialProps: { path: '/music/a.mp3' },
    })
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    rerender({ path: '/music/b.mp3' })
    expect(result.current.cover).toBe('cover-a')
    await waitFor(() => expect(result.current.cover).toBeNull())
    expect(result.current.isSettled).toBe(true)
  })

  it('滚动预取入队即占位：可见行合并为一次批量请求，不再逐行发单张 IPC', async () => {
    vi.mocked(api.getSongCoversBatch).mockResolvedValue({
      '/music/a.mp3': 'cover-a',
      '/music/b.mp3': 'cover-b',
    } as never)
    prefetchCovers(['/music/a.mp3', '/music/b.mp3'])
    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'small'))

    await waitFor(() => expect(result.current.cover).toBe('cover-a'))
    expect(api.getSongCoversBatch).toHaveBeenCalledTimes(1)
    expect(api.getSongCoversBatch).toHaveBeenCalledWith(['/music/a.mp3', '/music/b.mp3'])
    expect(api.getSongCover).not.toHaveBeenCalled()
    expect(getCachedCover('/music/b.mp3', 'small')).toBe('cover-b')
  })
})
