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

const {
  prefetchCoversMock,
  loadLyricSourceMock,
  parseLrcMock,
  cacheParsedLyricsMock,
  playlistStateMock,
} = vi.hoisted(() => ({
  prefetchCoversMock: vi.fn(),
  loadLyricSourceMock: vi.fn().mockResolvedValue(null),
  parseLrcMock: vi.fn(),
  cacheParsedLyricsMock: vi.fn(),
  playlistStateMock: {
    playlists: [] as unknown[],
    isLoading: false,
    fetchPlaylists: vi.fn(),
  },
}))

vi.mock('../../hooks/useSongCover', () => ({ prefetchCovers: prefetchCoversMock }))
vi.mock('../../utils/lyricsCache', () => ({ loadLyricSource: loadLyricSourceMock }))
vi.mock('../../utils/lyricsParser', () => ({
  parseLrc: parseLrcMock,
  cacheParsedLyrics: cacheParsedLyricsMock,
}))
vi.mock('../../stores/playlistStore', () => ({
  usePlaylistStore: { getState: () => playlistStateMock },
}))

import { useStartupWarmup } from '../useStartupWarmup'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import * as librarySelectors from '../../utils/librarySelectors'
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

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('useStartupWarmup', () => {
  beforeEach(() => {
    prefetchCoversMock.mockClear()
    loadLyricSourceMock.mockReset()
    loadLyricSourceMock.mockResolvedValue(null)
    parseLrcMock.mockReset()
    parseLrcMock.mockReturnValue([])
    cacheParsedLyricsMock.mockClear()
    playlistStateMock.playlists = []
    playlistStateMock.isLoading = false
    playlistStateMock.fetchPlaylists.mockReset().mockResolvedValue(undefined)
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

  it('侧栏重复悬停同一曲库状态时复用预热目标，曲库状态变化后重新计算', () => {
    const prevHiddenPaths = useLibraryStore.getState().hiddenPaths
    const buildIndexSpy = vi.spyOn(librarySelectors, 'buildLibraryIndex')
    const { result, unmount } = renderHook(() => useStartupWarmup())

    act(() => result.current.prefetchView('local'))
    act(() => result.current.prefetchView('local'))
    act(() => result.current.prefetchView('albums'))
    expect(buildIndexSpy).toHaveBeenCalledTimes(1)

    act(() => {
      useLibraryStore.setState({ hiddenPaths: new Set([S1.path]) })
    })
    act(() => result.current.prefetchView('local'))
    expect(buildIndexSpy).toHaveBeenCalledTimes(2)

    useLibraryStore.setState({ hiddenPaths: prevHiddenPaths })
    unmount()
  })

  it('挂载后不等定时器即并行启动预热：歌词解析缓存入队、歌单摘要预取，封面延后到 coverStartDelay', async () => {
    loadLyricSourceMock.mockResolvedValue({
      content: '[00:01.00] 晴天',
      translation: '[00:01.00] Sunny',
    })
    parseLrcMock.mockReturnValue([{ time: 1000, text: '晴天' }])
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())

    // 不再等待旧版 120ms 定时器，挂载 effect 后立即发出预热请求
    await flushMicrotasks()
    expect(loadLyricSourceMock).toHaveBeenCalledWith(S1.path)
    expect(parseLrcMock).toHaveBeenCalledWith('[00:01.00] 晴天', '[00:01.00] Sunny')
    expect(cacheParsedLyricsMock).toHaveBeenCalledWith(S1.path, [{ time: 1000, text: '晴天' }])
    expect(playlistStateMock.fetchPlaylists).toHaveBeenCalledTimes(1)
    expect(prefetchCoversMock).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay - 1)
    })
    expect(prefetchCoversMock).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(prefetchCoversMock).toHaveBeenCalled()
    const fedPaths = prefetchCoversMock.mock.calls.flat().flat()
    expect(fedPaths).toContain(S1.path)
    expect(fedPaths).toContain(S2.path)
    // 网格首屏使用与界面一致的 512px 档
    expect(
      prefetchCoversMock.mock.calls.some(
        ([, options]) => (options as { size?: string } | undefined)?.size === 'xlarge'
      )
    ).toBe(true)

    unmount()
  })

  it('已有歌单数据或正在加载时不重复预取', async () => {
    playlistStateMock.playlists = [{ id: 'p1' }]
    const { unmount } = renderHook(() => useStartupWarmup())
    await flushMicrotasks()
    expect(playlistStateMock.fetchPlaylists).not.toHaveBeenCalled()
    unmount()

    playlistStateMock.playlists = []
    playlistStateMock.isLoading = true
    const second = renderHook(() => useStartupWarmup())
    await flushMicrotasks()
    expect(playlistStateMock.fetchPlaylists).not.toHaveBeenCalled()
    second.unmount()
  })

  it('常用视图 chunk 慢时，歌单预取与封面都等它真正完成（S5-09）', async () => {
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

    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(prefetchCoversMock).not.toHaveBeenCalled()
    expect(playlistStateMock.fetchPlaylists).not.toHaveBeenCalled()

    await act(async () => {
      resolveCommon()
      await Promise.resolve()
    })
    await flushMicrotasks()
    expect(playlistStateMock.fetchPlaylists).toHaveBeenCalledTimes(1)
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

    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })

    expect(prefetchCoversMock).not.toHaveBeenCalled()
    unmount()
  })
})
