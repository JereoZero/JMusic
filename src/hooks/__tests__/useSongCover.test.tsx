import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import api from '../../api'
import {
  useSongCover,
  useRetainedSongCover,
  getCachedCover,
  clearCoverCache,
  evictCoverForTests,
  prefetchCovers,
  invalidateCachedCovers,
} from '../useSongCover'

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

describe('useSongCover', () => {
  beforeEach(() => {
    clearCoverCache()
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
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

  it('LRU 单条淘汰后，已挂载卡片仍保留当前封面且不重复请求', async () => {
    vi.mocked(api.getSongCoverXLarge).mockResolvedValue('cover-a')

    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    // 模拟 LRU 容量淘汰（单条移除，不走整体清缓存代际）
    act(() => {
      evictCoverForTests('/music/a.mp3', 'xlarge')
    })

    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()
    expect(result.current.cover).toBe('cover-a')
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
  })

  it('整体清缓存后挂载项丢弃旧图并重新请求，新封面到达后更新', async () => {
    let resolveFirst: ((value: string | null) => void) | null = null
    let resolveSecond: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverXLarge)
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveFirst = r
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveSecond = r
          })
      )

    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(resolveFirst).not.toBeNull())
    act(() => resolveFirst?.('cover-a'))
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    act(() => {
      clearCoverCache()
    })
    // 清缓存后旧图不再保留，新图到达前为占位 / 空
    expect(result.current.cover).toBeNull()
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()
    // 已重新发起当前 key 请求
    await waitFor(() => expect(resolveSecond).not.toBeNull())

    act(() => resolveSecond?.('cover-new'))
    await waitFor(() => expect(result.current.cover).toBe('cover-new'))
  })

  it('清缓存时在途旧请求返回旧图：不写缓存、不更新新代际订阅', async () => {
    let resolveFirst: ((value: string | null) => void) | null = null
    let resolveSecond: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverXLarge)
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveFirst = r
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveSecond = r
          })
      )

    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(resolveFirst).not.toBeNull())

    act(() => {
      clearCoverCache()
    })
    // 旧代际晚到旧图
    act(() => resolveFirst?.('cover-old'))
    await waitFor(() => expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(2))
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()
    expect(result.current.cover).toBeNull()

    act(() => resolveSecond?.('cover-new'))
    await waitFor(() => expect(result.current.cover).toBe('cover-new'))
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBe('cover-new')
  })

  it('清缓存清空预取队列与定时器，不再触发旧路径批量请求', () => {
    vi.useFakeTimers()
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({} as never)

    prefetchCovers(['/music/a.mp3', '/music/b.mp3'])
    act(() => {
      clearCoverCache()
    })
    vi.advanceTimersByTime(200)
    expect(api.getSongCoversBatchAtSize).not.toHaveBeenCalled()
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

  it('useRetainedSongCover 清缓存后不卡旧图，重新请求并切换为新封面', async () => {
    let resolveFirst: ((value: string | null) => void) | null = null
    let resolveSecond: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverXLarge)
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveFirst = r
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveSecond = r
          })
      )

    const { result } = renderHook(() => useRetainedSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(resolveFirst).not.toBeNull())
    act(() => resolveFirst?.('cover-a'))
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    act(() => {
      clearCoverCache()
    })
    // 清缓存后 retained 旧图一并丢弃
    expect(result.current.cover).toBeNull()

    await waitFor(() => expect(resolveSecond).not.toBeNull())
    act(() => resolveSecond?.('cover-new'))
    await waitFor(() => expect(result.current.cover).toBe('cover-new'))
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

  it('网格尺寸预取走按尺寸批量接口并写入对应尺寸缓存', async () => {
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({
      '/music/a.mp3': 'cover-x-a',
      '/music/b.mp3': 'cover-x-b',
    } as never)
    prefetchCovers(['/music/a.mp3', '/music/b.mp3'], {
      replacePending: true,
      size: 'xlarge',
    })

    await waitFor(
      () =>
        expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(
          ['/music/a.mp3', '/music/b.mp3'],
          'xlarge'
        ),
      { timeout: 500 }
    )
    await waitFor(() => expect(getCachedCover('/music/a.mp3', 'xlarge')).toBe('cover-x-a'))
    expect(getCachedCover('/music/b.mp3', 'small')).toBeUndefined()
    expect(api.getSongCoversBatch).not.toHaveBeenCalled()
  })

  it('滚动预取入队即占位：可见行合并为一次按尺寸批量请求，不再逐行发单张 IPC', async () => {
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({
      '/music/a.mp3': 'cover-a',
      '/music/b.mp3': 'cover-b',
    } as never)
    prefetchCovers(['/music/a.mp3', '/music/b.mp3'])
    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'small'))

    await waitFor(() => expect(result.current.cover).toBe('cover-a'))
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(1)
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(
      ['/music/a.mp3', '/music/b.mp3'],
      'small'
    )
    expect(api.getSongCover).not.toHaveBeenCalled()
    expect(getCachedCover('/music/b.mp3', 'small')).toBe('cover-b')
  })

  it('滚动窗口切换保留已挂载项采用的批量预取，不打散成单张请求', async () => {
    vi.useFakeTimers()
    vi.mocked(api.getSongCoversBatchAtSize).mockImplementation(
      async (paths: string[]) =>
        Object.fromEntries(paths.map((path) => [path, `cover-${path}`])) as never
    )

    prefetchCovers(['/music/a.mp3'], { size: 'xlarge' })
    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    act(() => {})
    prefetchCovers(['/music/b.mp3'], { size: 'xlarge', replacePending: true })

    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(1)
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(
      ['/music/a.mp3', '/music/b.mp3'],
      'xlarge'
    )
    expect(api.getSongCoverXLarge).not.toHaveBeenCalled()
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBe('cover-/music/a.mp3')
    expect(result.current.cover).toBe('cover-/music/a.mp3')
  })

  it('未被可见项采用的过期预取仍会被 replacePending 裁剪，避免滚动扫过的路径堆积', async () => {
    vi.useFakeTimers()
    vi.mocked(api.getSongCoversBatchAtSize).mockImplementation(
      async (paths: string[]) =>
        Object.fromEntries(paths.map((path) => [path, `cover-${path}`])) as never
    )

    prefetchCovers(['/music/a.mp3'], { size: 'xlarge' })
    prefetchCovers(['/music/b.mp3'], { size: 'xlarge', replacePending: true })
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(1)
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(['/music/b.mp3'], 'xlarge')
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()
    expect(getCachedCover('/music/b.mp3', 'xlarge')).toBe('cover-/music/b.mp3')
  })

  it('按路径精确失效只清理目标路径，其他路径缓存保留且不重复请求', async () => {
    let aCalls = 0
    vi.mocked(api.getSongCoverXLarge).mockImplementation(async (path: string) => {
      if (path.endsWith('a.mp3')) {
        aCalls += 1
        return aCalls === 1 ? 'cover-a-old' : 'cover-a-new'
      }
      return 'cover-b'
    })

    const a = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    const b = renderHook(() => useSongCover('/music/b.mp3', 'xlarge'))
    await waitFor(() => expect(a.result.current.cover).toBe('cover-a-old'))
    await waitFor(() => expect(b.result.current.cover).toBe('cover-b'))

    act(() => {
      invalidateCachedCovers(['/music/a.mp3'])
    })

    await waitFor(() => expect(a.result.current.cover).toBe('cover-a-new'))
    expect(aCalls).toBe(2)
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(3)
    expect(getCachedCover('/music/b.mp3', 'xlarge')).toBe('cover-b')
    expect(b.result.current.cover).toBe('cover-b')
  })

  it('按路径精确失效时，在途旧请求晚到不写缓存，当前 hook 重新请求新封面', async () => {
    let resolveFirst: ((value: string | null) => void) | null = null
    let resolveSecond: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverXLarge)
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveFirst = r
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveSecond = r
          })
      )

    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(resolveFirst).not.toBeNull())
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()

    act(() => {
      invalidateCachedCovers(['/music/a.mp3'])
    })
    await waitFor(() => expect(resolveSecond).not.toBeNull())

    act(() => resolveFirst?.('cover-old'))
    await Promise.resolve()
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()

    act(() => resolveSecond?.('cover-new'))
    await waitFor(() => expect(result.current.cover).toBe('cover-new'))
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBe('cover-new')
  })

  it('按路径精确失效只移除目标路径的预取任务，其他路径仍正常发起批量请求', async () => {
    vi.useFakeTimers()
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({
      '/music/b.mp3': 'cover-b',
    } as never)

    prefetchCovers(['/music/a.mp3', '/music/b.mp3'])
    act(() => {
      invalidateCachedCovers(['/music/a.mp3'])
    })
    await act(async () => {
      vi.advanceTimersByTime(200)
      await Promise.resolve()
    })

    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(1)
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(['/music/b.mp3'], 'small')
    expect(getCachedCover('/music/a.mp3', 'small')).toBeUndefined()
    expect(getCachedCover('/music/b.mp3', 'small')).toBe('cover-b')
  })

  it('批量预取在途时精确失效某路径，旧批次只回写未失效路径', async () => {
    let resolveBatch: ((value: Record<string, string>) => void) | null = null
    vi.mocked(api.getSongCoversBatchAtSize).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveBatch = resolve
        }) as never
    )

    prefetchCovers(['/music/a.mp3', '/music/b.mp3'])
    await waitFor(() => expect(resolveBatch).not.toBeNull())

    act(() => {
      invalidateCachedCovers(['/music/a.mp3'])
    })
    act(() => {
      resolveBatch?.({
        '/music/a.mp3': 'cover-a-old',
        '/music/b.mp3': 'cover-b',
      })
    })

    await waitFor(() => expect(getCachedCover('/music/b.mp3', 'small')).toBe('cover-b'))
    expect(getCachedCover('/music/a.mp3', 'small')).toBeUndefined()
  })
})
