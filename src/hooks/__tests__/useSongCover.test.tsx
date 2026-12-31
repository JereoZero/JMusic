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
    // 当前可见窗口 b 先于旧挂载项 a 返回；a 仍留在同一批量请求中，不打散成单张 IPC
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(
      ['/music/b.mp3', '/music/a.mp3'],
      'xlarge'
    )
    expect(api.getSongCoverXLarge).not.toHaveBeenCalled()
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBe('cover-/music/a.mp3')
    expect(result.current.cover).toBe('cover-/music/a.mp3')
  })

  it('replacePending 不取消后台全库预热，前台与后台分槽并发且不混批', async () => {
    vi.useFakeTimers()
    vi.mocked(api.getSongCoversBatchAtSize).mockImplementation(
      async (paths: string[]) =>
        Object.fromEntries(paths.map((path) => [path, `cover-${path}`])) as never
    )
    const backgroundPaths = Array.from({ length: 12 }, (_, i) => `/music/bg-${i}.mp3`)
    prefetchCovers(backgroundPaths, { size: 'xlarge', background: true })
    prefetchCovers(['/music/visible.mp3'], { size: 'xlarge', replacePending: true })
    prefetchCovers(['/music/visible-2.mp3'], { size: 'xlarge', replacePending: true })

    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    let batchCalls = vi
      .mocked(api.getSongCoversBatchAtSize)
      .mock.calls.map(([paths]) => paths as string[])
    // 前景批次先发且只含当前可见窗口；后台批次走独立槽位并发，不与前台混批
    expect(batchCalls).toHaveLength(2)
    expect(batchCalls[0]).toEqual(['/music/visible-2.mp3'])
    expect(vi.mocked(api.getSongCoversBatchAtSize).mock.calls[0][2]).toBeUndefined()
    expect(batchCalls[1]).toEqual(backgroundPaths)
    expect(vi.mocked(api.getSongCoversBatchAtSize).mock.calls[1][2]).toEqual({
      background: true,
    })

    await act(async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve()
      await vi.advanceTimersByTimeAsync(20)
      for (let i = 0; i < 4; i += 1) await Promise.resolve()
    })
    batchCalls = vi
      .mocked(api.getSongCoversBatchAtSize)
      .mock.calls.map(([paths]) => paths as string[])
    expect(batchCalls).toHaveLength(2)
    expect(getCachedCover('/music/visible.mp3', 'xlarge')).toBeUndefined()
    expect(getCachedCover('/music/visible-2.mp3', 'xlarge')).toBe('cover-/music/visible-2.mp3')
    expect(getCachedCover(backgroundPaths[0], 'xlarge')).toBe(`cover-${backgroundPaths[0]}`)
    expect(getCachedCover(backgroundPaths[11], 'xlarge')).toBe(`cover-${backgroundPaths[11]}`)
  })

  it('同尺寸在途批量请求最多两批，剩余条目不丢失并在一批返回后补发', async () => {
    vi.useFakeTimers()
    const resolveCalls: Array<(value: Record<string, string>) => void> = []
    vi.mocked(api.getSongCoversBatchAtSize).mockImplementation(
      () =>
        new Promise<Record<string, string>>((resolve) => {
          resolveCalls.push(resolve)
        }) as never
    )
    const paths = Array.from({ length: 30 }, (_, i) => `/music/limit-${i}.mp3`)
    prefetchCovers(paths, { size: 'xlarge' })

    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(2)

    // 两批仍在途时即使补位定时器到点也不会再发第三批
    await act(async () => {
      vi.advanceTimersByTime(40)
      await Promise.resolve()
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(2)

    const firstPaths = vi.mocked(api.getSongCoversBatchAtSize).mock.calls[0][0]
    await act(async () => {
      resolveCalls[0](Object.fromEntries(firstPaths.map((path) => [path, `cover-${path}`])))
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(20)
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(3)
    expect(api.getSongCoversBatchAtSize).toHaveBeenLastCalledWith(paths.slice(24), 'xlarge')

    await act(async () => {
      for (const resolve of resolveCalls.slice(1)) resolve({})
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
  })

  it('冷启动 bulk 预取按批量接口上限合批，不把 xlarge 拆成滚动窗口小批', async () => {
    vi.useFakeTimers()
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({} as never)
    const paths = Array.from({ length: 72 }, (_, i) => `/music/cold-bulk-${i}.mp3`)
    prefetchCovers(paths, { size: 'xlarge', fallback: true, bulk: true })
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(1)
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(paths, 'xlarge', {
      includeFallback: true,
    })
  })

  it('后台预热开启 fallback 时向批量接口透传 includeFallback，普通预取保持两参数轻量调用', async () => {
    vi.useFakeTimers()
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({} as never)
    prefetchCovers(['/music/fallback.mp3'], {
      size: 'xlarge',
      background: true,
      fallback: true,
    })
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(['/music/fallback.mp3'], 'xlarge', {
      includeFallback: true,
      background: true,
    })

    vi.mocked(api.getSongCoversBatchAtSize).mockClear()
    prefetchCovers(['/music/plain.mp3'], { size: 'xlarge' })
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledWith(['/music/plain.mp3'], 'xlarge')
  })

  it('前景轻量预取不与开启 fallback 的后台预热批次混发', async () => {
    vi.useFakeTimers()
    vi.mocked(api.getSongCoversBatchAtSize).mockResolvedValue({} as never)
    prefetchCovers(['/music/bg-a.mp3', '/music/bg-b.mp3'], {
      size: 'xlarge',
      background: true,
      fallback: true,
    })
    prefetchCovers(['/music/now.mp3'], { size: 'xlarge', replacePending: true })
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(2)
    // 前景轻量批次先发且不带 fallback；后台 fallback 批次走独立槽位、单独成批
    expect(api.getSongCoversBatchAtSize).toHaveBeenNthCalledWith(1, ['/music/now.mp3'], 'xlarge')
    expect(api.getSongCoversBatchAtSize).toHaveBeenNthCalledWith(
      2,
      ['/music/bg-a.mp3', '/music/bg-b.mp3'],
      'xlarge',
      { includeFallback: true, background: true }
    )
  })

  it('可见项命中在途后台批次时另发前景请求抢跑，不等整批后台返回', async () => {
    vi.useFakeTimers()
    let resolveBackground!: (value: Record<string, string>) => void
    vi.mocked(api.getSongCoversBatchAtSize)
      .mockImplementationOnce(
        () =>
          new Promise<Record<string, string>>((resolve) => {
            resolveBackground = resolve
          }) as never
      )
      .mockImplementation(
        async (paths: string[]) =>
          Object.fromEntries(paths.map((path) => [path, `fg-${path}`])) as never
      )

    prefetchCovers(['/music/shared.mp3', '/music/bg-only.mp3'], {
      size: 'xlarge',
      background: true,
      fallback: true,
    })
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(1)

    prefetchCovers(['/music/shared.mp3'], { size: 'xlarge', replacePending: true })
    // 同一路径在前景批次发出前再次请求：应复用已接管的前景任务，不重复绕过后台批次
    prefetchCovers(['/music/shared.mp3'], { size: 'xlarge', replacePending: true })
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(2)
    expect(api.getSongCoversBatchAtSize).toHaveBeenLastCalledWith(['/music/shared.mp3'], 'xlarge')
    expect(getCachedCover('/music/shared.mp3', 'xlarge')).toBe('fg-/music/shared.mp3')

    await act(async () => {
      resolveBackground({ '/music/shared.mp3': 'bg-shared', '/music/bg-only.mp3': 'bg-only' })
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
  })

  it('可见卡片命中在途后台批次时另发单张前景请求，不等待整批返回', async () => {
    vi.useFakeTimers()
    let resolveBackground!: (value: Record<string, string>) => void
    vi.mocked(api.getSongCoversBatchAtSize).mockImplementationOnce(
      () =>
        new Promise<Record<string, string>>((resolve) => {
          resolveBackground = resolve
        }) as never
    )
    vi.mocked(api.getSongCoverXLarge).mockResolvedValue('single-fg')

    prefetchCovers(['/music/shared.mp3', '/music/bg-only.mp3'], {
      size: 'xlarge',
      background: true,
      fallback: true,
    })
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(api.getSongCoversBatchAtSize).toHaveBeenCalledTimes(1)

    const { result, unmount } = renderHook(() => useSongCover('/music/shared.mp3', 'xlarge'))
    await act(async () => {
      vi.advanceTimersByTime(20)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
    expect(result.current.cover).toBe('single-fg')

    await act(async () => {
      resolveBackground({ '/music/shared.mp3': 'bg-shared', '/music/bg-only.mp3': 'bg-only' })
      await Promise.resolve()
      await Promise.resolve()
    })
    unmount()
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
