import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Song } from '../../types'

// 视图 / 弹层 chunk 以桩件替换，避免预热测试拉入完整视图依赖
vi.mock('../../views/LocalView', () => ({ default: () => null }))
vi.mock('../../views/AlbumsView', () => ({ default: () => null }))
vi.mock('../../views/PlaylistsView', () => ({ default: () => null }))
vi.mock('../../views/HiddenView', () => ({ default: () => null }))
vi.mock('../../views/HistoryView', () => ({ default: () => null }))
vi.mock('../../views/SettingsView', () => ({ default: () => null }))
vi.mock('../../views/LyricsView', () => ({ default: () => null }))
vi.mock('../../views/MiniPlayerView', () => ({ default: () => null }))
vi.mock('../../components/AlertDialog', () => ({ default: () => null }))
vi.mock('../../components/PlaylistDialogs', () => ({ default: () => null }))
vi.mock('../../components/ArtistCoverDialog', () => ({ default: () => null }))
vi.mock('../../components/ShortcutsHelp', () => ({ default: () => null }))
vi.mock('../../components/GlobalCommandPalette', () => ({ default: () => null }))

const { prefetchCoversMock, loadLyricSourceMock, parseLrcMock, cacheParsedLyricsMock } = vi.hoisted(
  () => ({
    prefetchCoversMock: vi.fn(),
    loadLyricSourceMock: vi.fn().mockResolvedValue(null),
    parseLrcMock: vi.fn(),
    cacheParsedLyricsMock: vi.fn(),
  })
)

vi.mock('../../hooks/useSongCover', () => ({ prefetchCovers: prefetchCoversMock }))
vi.mock('../../utils/lyricsCache', () => ({ loadLyricSource: loadLyricSourceMock }))
vi.mock('../../utils/lyricsParser', () => ({
  parseLrc: parseLrcMock,
  cacheParsedLyrics: cacheParsedLyricsMock,
}))

import { useStartupWarmup } from '../useStartupWarmup'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import { IDLE_COMMON_PREFETCH_LOADERS, WARMUP_TIMING } from '../../app/viewLoaders'

const ORIGINAL_COMMON_LOADERS = [...IDLE_COMMON_PREFETCH_LOADERS]

const S1: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 240,
  path: '/a/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}
const S2: Song = {
  id: '2',
  title: '七里香',
  artist: '周杰伦',
  album: '七里香',
  duration: 240,
  path: '/a/2.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('useStartupWarmup', () => {
  beforeEach(() => {
    prefetchCoversMock.mockClear()
    loadLyricSourceMock.mockReset()
    loadLyricSourceMock.mockResolvedValue(null)
    parseLrcMock.mockReset()
    parseLrcMock.mockReturnValue([])
    cacheParsedLyricsMock.mockClear()
    useLibraryStore.setState({ songs: [S1, S2] })
    usePlayerStore.setState({ currentSong: S1 })
  })

  afterEach(() => {
    vi.useRealTimers()
    IDLE_COMMON_PREFETCH_LOADERS.splice(
      0,
      IDLE_COMMON_PREFETCH_LOADERS.length,
      ...ORIGINAL_COMMON_LOADERS
    )
  })

  it('返回稳定的 prefetchView 回调，按视图预取 chunk 不抛错', () => {
    const { result, unmount } = renderHook(() => useStartupWarmup())

    expect(typeof result.current.prefetchView).toBe('function')
    act(() => result.current.prefetchView('local'))
    act(() => result.current.prefetchView('albums'))

    unmount()
  })

  it('首批完成后预取当前歌词原文并写入解析缓存，随后分批预取专辑 / 歌手封面', async () => {
    loadLyricSourceMock.mockResolvedValue({ content: '[00:01.00] 晴天' })
    parseLrcMock.mockReturnValue([{ time: 1000, text: '晴天' }])

    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())

    await act(async () => {
      await vi.advanceTimersByTimeAsync(800)
    })

    // 歌词原文预取命中当前歌曲路径
    expect(loadLyricSourceMock).toHaveBeenCalledWith(S1.path)

    await act(async () => {
      await Promise.resolve()
    })
    expect(parseLrcMock).toHaveBeenCalledWith('[00:01.00] 晴天')
    expect(cacheParsedLyricsMock).toHaveBeenCalledWith(S1.path, [{ time: 1000, text: '晴天' }])

    // 推进足够长时间覆盖常用 / 冷门 chunk 与封面分批调度
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })

    expect(prefetchCoversMock).toHaveBeenCalled()
    const fedPaths = prefetchCoversMock.mock.calls.flat().flat()
    expect(fedPaths).toContain(S1.path)
    expect(fedPaths).toContain(S2.path)

    unmount()
  })

  it('首屏后很快完成视图 chunk 预热，封面预取延后到视图预热之后（#258）', async () => {
    loadLyricSourceMock.mockResolvedValue({ content: '[00:01.00] 晴天' })
    parseLrcMock.mockReturnValue([{ time: 1000, text: '晴天' }])
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    // 优先级批次（mini / 歌词）在 120ms 才启动
    expect(loadLyricSourceMock).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(70)
    })
    expect(loadLyricSourceMock).toHaveBeenCalled()

    // 视图 chunk 预热窗口内不应先跑封面预取
    expect(prefetchCoversMock).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    expect(prefetchCoversMock).toHaveBeenCalled()

    unmount()
  })

  it('常用视图 chunk 慢于旧固定延迟时，封面预取等待其真正完成（S5-09）', async () => {
    let resolveCommon!: () => void
    IDLE_COMMON_PREFETCH_LOADERS.splice(
      0,
      IDLE_COMMON_PREFETCH_LOADERS.length,
      () =>
        new Promise<void>((resolve) => {
          resolveCommon = resolve
        })
    )
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())

    // 优先级 120ms + 常用启动 40ms 后 common 已开始，但故意不 resolve
    await act(async () => {
      await vi.advanceTimersByTimeAsync(170)
    })
    // 超过旧版 priority 完成后 700ms 固定延迟 2 秒，也不能抢跑封面预取
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(prefetchCoversMock).not.toHaveBeenCalled()

    await act(async () => {
      resolveCommon()
      await Promise.resolve()
    })
    // 完成后仍按 coverStartDelay 延后，而不是立刻抢占
    expect(prefetchCoversMock).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay - 1)
    })
    expect(prefetchCoversMock).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(prefetchCoversMock).toHaveBeenCalled()

    unmount()
  })

  it('曲库尚未加载时封面预取稍后重试，不抛错', async () => {
    useLibraryStore.setState({ songs: [] })
    usePlayerStore.setState({ currentSong: null })
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())

    await act(async () => {
      await vi.advanceTimersByTimeAsync(800)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })

    expect(prefetchCoversMock).not.toHaveBeenCalled()
    unmount()
  })
})
