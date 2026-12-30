import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Song } from '../../types'

// 视图 / 弹层 chunk 以桩件替换，避免预热测试拉入完整视图依赖
vi.mock('../../views/LocalView', () => ({ default: () => null }))
vi.mock('../../views/AlbumsView', () => ({ default: () => null }))
vi.mock('../../views/ArtistsView', () => ({ default: () => null }))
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
  coverInvalidationMock,
  loadLyricSourceMock,
  parseLrcMock,
  cacheParsedLyricsMock,
  playlistStateMock,
} = vi.hoisted(() => ({
  prefetchCoversMock: vi.fn(),
  coverInvalidationMock: { listener: null as ((paths: readonly string[] | null) => void) | null },
  loadLyricSourceMock: vi.fn().mockResolvedValue(null),
  parseLrcMock: vi.fn(),
  cacheParsedLyricsMock: vi.fn(),
  playlistStateMock: {
    playlists: [] as unknown[],
    isLoading: false,
    fetchPlaylists: vi.fn(),
  },
}))

vi.mock('../../hooks/useSongCover', () => ({
  prefetchCovers: prefetchCoversMock,
  subscribeCoverCacheInvalidation: (listener: (paths: readonly string[] | null) => void) => {
    coverInvalidationMock.listener = listener
    return () => {
      if (coverInvalidationMock.listener === listener) coverInvalidationMock.listener = null
    }
  },
}))
vi.mock('../../utils/songCoverCache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/songCoverCache')>()
  return {
    ...actual,
    prefetchCovers: prefetchCoversMock,
    subscribeCoverCacheInvalidation: (listener: (paths: readonly string[] | null) => void) => {
      coverInvalidationMock.listener = listener
      return () => {
        if (coverInvalidationMock.listener === listener) coverInvalidationMock.listener = null
      }
    },
  }
})
vi.mock('../../utils/lyricsCache', () => ({ loadLyricSource: loadLyricSourceMock }))
vi.mock('../../utils/lyricsParser', () => ({
  parseLrc: parseLrcMock,
  cacheParsedLyrics: cacheParsedLyricsMock,
}))
vi.mock('../../stores/playlistStore', () => ({
  usePlaylistStore: { getState: () => playlistStateMock },
}))

import { buildCoverWarmupTargets, useStartupWarmup } from '../useStartupWarmup'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import * as librarySelectors from '../../utils/librarySelectors'
import { artistKeyOfName } from '../../utils/artists'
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
    coverInvalidationMock.listener = null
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

  it('首屏之后分批补齐全部可见专辑的列表小图与网格大图', async () => {
    const manySongs: Song[] = Array.from({ length: 30 }, (_, i) => ({
      id: String(i + 1),
      title: `歌曲 ${i + 1}`,
      artist: `歌手 ${i % 10}`,
      album: `专辑 ${i}`,
      duration: 200,
      path: `/music/${i + 1}.mp3`,
      created_at: '2026-01-01T00:00:00Z',
    }))
    const built = buildCoverWarmupTargets(manySongs, new Set(), new Map())
    expect(built.localAllTargets).toHaveLength(30)
    expect(built.gridAllTargets).toHaveLength(30)
    expect(built.localPreviewTargets.length).toBeLessThan(30)
    expect(built.albumTargets).toHaveLength(WARMUP_TIMING.coverMaxAlbums)

    prefetchCoversMock.mockClear()
    useLibraryStore.setState({ songs: manySongs })
    usePlayerStore.setState({ currentSong: manySongs[0] })
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())

    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000)
    })

    const calls = prefetchCoversMock.mock.calls as Array<
      [string[], { size?: string; background?: boolean; fallback?: boolean } | undefined]
    >
    const smallPaths = calls
      .filter(([, options]) => (options?.size ?? 'small') === 'small')
      .flatMap(([paths]) => paths)
    const xlargePaths = calls
      .filter(([, options]) => options?.size === 'xlarge')
      .flatMap(([paths]) => paths)
    expect(new Set(smallPaths)).toEqual(new Set(manySongs.map((song) => song.path)))
    expect(new Set(xlargePaths)).toEqual(new Set(manySongs.map((song) => song.path)))
    // 首屏之后的全库补齐批次标记为低优先级后台，不妨碍 replacePending 保留可见窗口
    const xlargeCalls = calls.filter(([, options]) => options?.size === 'xlarge')
    expect(xlargeCalls[0]?.[1]?.background).not.toBe(true)
    expect(xlargeCalls.some(([, options]) => options?.background === true)).toBe(true)
    expect(
      calls.some(
        ([, options]) => (options?.size ?? 'small') === 'small' && options?.background === true
      )
    ).toBe(true)
    expect(calls.every(([, options]) => options?.fallback === true)).toBe(true)
    unmount()
  })

  it('不支持格式占位不进入预热目标，可播但标签失败的歌曲仍保留', () => {
    const placeholderVisible: Song = {
      ...S1,
      id: 'p-visible',
      artist: '无法播放',
      album: '不支持的格式',
      path: '/a/p-visible.mflac',
    }
    const placeholderHidden: Song = {
      ...S1,
      id: 'p-hidden',
      artist: '无法播放',
      album: '不支持的格式',
      path: '/a/p-hidden.mflac',
    }
    const taglessVisible: Song = {
      ...S1,
      id: 'u-visible',
      artist: 'Unknown Artist',
      album: 'Unknown Album',
      path: '/a/u-visible.mp3',
    }
    const taglessHidden: Song = {
      ...S1,
      id: 'u-hidden',
      artist: 'Unknown Artist',
      album: 'Unknown Album Hidden',
      path: '/a/u-hidden.mp3',
    }
    const hiddenPaths = new Set([placeholderHidden.path, taglessHidden.path])
    const built = buildCoverWarmupTargets(
      [S1, placeholderVisible, placeholderHidden, taglessVisible, taglessHidden],
      hiddenPaths,
      new Map()
    )
    const allTargetPaths = [
      built.localPreviewTargets,
      built.localAllTargets,
      built.albumTargets,
      built.artistTargets,
      built.gridAllTargets,
      built.gridPreviewTargets,
    ]
      .flat()
      .map((target) => target.path)
    expect(allTargetPaths).not.toContain(placeholderVisible.path)
    expect(allTargetPaths).not.toContain(placeholderHidden.path)
    expect(built.localAllTargets.map((target) => target.path)).toContain(taglessVisible.path)
    expect(built.localAllTargets.map((target) => target.path)).toContain(taglessHidden.path)
  })

  it('歌手自定义头像封面纳入预热目标，忽略不属于该歌手或与默认封面相同的路径', () => {
    const songs: Song[] = [
      { ...S1, id: 'a1', artist: '歌手 A', album: '专辑 A1', path: '/a/1.mp3' },
      { ...S1, id: 'a2', artist: '歌手 A', album: '专辑 A2', path: '/a/2.mp3' },
      { ...S1, id: 'b1', artist: '歌手 B', album: '专辑 B1', path: '/b/1.mp3' },
    ]
    const built = buildCoverWarmupTargets(songs, new Set(), new Map(), {
      '歌手 a': '/a/2.mp3',
      '歌手 b': '/a/1.mp3',
    })
    expect(built.gridAllTargets).toContainEqual({
      albumKey: 'custom-artist:歌手 a',
      path: '/a/2.mp3',
      rawPath: true,
    })
    expect(built.gridPreviewTargets).toContainEqual({
      albumKey: 'custom-artist:歌手 a',
      path: '/a/2.mp3',
      rawPath: true,
    })
    // /a/1.mp3 不属于歌手 B，不能用它覆盖歌手 B 的默认封面
    expect(
      built.gridAllTargets.some((target) => target.path === '/a/1.mp3' && target.rawPath)
    ).toBe(false)
  })

  it('歌单封面首屏后补齐超过首屏数量的其余 512px 封面', async () => {
    playlistStateMock.playlists = Array.from({ length: 40 }, (_, i) => ({
      id: `p${i}`,
      cover_path: `/playlists/${i}.jpg`,
    }))
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())
    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000)
    })

    const xlargePaths = (
      prefetchCoversMock.mock.calls as Array<[string[], { size?: string } | undefined]>
    )
      .filter(([, options]) => options?.size === 'xlarge')
      .flatMap(([paths]) => paths)
    const playlistCoverPaths = xlargePaths.filter((path) => path.startsWith('/playlists/'))
    expect(new Set(playlistCoverPaths)).toEqual(
      new Set(Array.from({ length: 40 }, (_, i) => `/playlists/${i}.jpg`))
    )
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

  it('曲库超过旧重试上限后异步就绪时，仍自动启动首屏与全库封面预热', async () => {
    useLibraryStore.setState({ songs: [] })
    usePlayerStore.setState({ currentSong: null })
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())

    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000)
    })
    expect(prefetchCoversMock).not.toHaveBeenCalled()

    await act(async () => {
      useLibraryStore.setState({ songs: [S1, S2] })
      await Promise.resolve()
    })
    // 曲库就绪后仍延迟 coverStartDelay 再启动，避开紧随其后的封面精确失效清空首轮队列
    expect(prefetchCoversMock).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay)
    })
    const paths = (prefetchCoversMock.mock.calls as Array<[string[]]>).flatMap(([p]) => p)
    expect(paths).toContain(S1.path)
    expect(paths).toContain(S2.path)
    expect(
      prefetchCoversMock.mock.calls.some(
        ([, options]) => (options as { size?: string } | undefined)?.size === 'xlarge'
      )
    ).toBe(true)
    unmount()
  })

  it('曲库就绪后延迟窗口内发生封面整体清空，正式预热仍完整覆盖当前曲库且不重复', async () => {
    useLibraryStore.setState({ songs: [] })
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())
    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000)
    })
    await act(async () => {
      useLibraryStore.setState({ songs: [S1, S2] })
      await Promise.resolve()
    })
    await act(async () => {
      coverInvalidationMock.listener?.(null)
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay)
      await vi.advanceTimersByTimeAsync(1_000)
    })
    const calls = prefetchCoversMock.mock.calls as Array<[string[], { size?: string } | undefined]>
    const smallPaths = calls
      .filter(([, options]) => (options?.size ?? 'small') === 'small')
      .flatMap(([paths]) => paths)
    const xlargePaths = calls
      .filter(([, options]) => options?.size === 'xlarge')
      .flatMap(([paths]) => paths)
    expect(new Set(smallPaths)).toEqual(new Set([S1.path, S2.path]))
    expect(new Set(xlargePaths)).toEqual(new Set([S1.path, S2.path]))
    unmount()
  })

  it('曲库在 chunk 门禁期间就绪时，仍等 commonTask 与 coverStartDelay 后再预热', async () => {
    useLibraryStore.setState({ songs: [] })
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
      useLibraryStore.setState({ songs: [S1, S2] })
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(prefetchCoversMock).not.toHaveBeenCalled()

    await act(async () => {
      resolveCommon()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(prefetchCoversMock).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay)
    })
    expect(prefetchCoversMock).toHaveBeenCalled()
    unmount()
  })

  it('扫描/导入新增歌曲只增量预热新专辑，同专辑新增曲目与旧专辑不重复预热', async () => {
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())
    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay)
    })
    expect(prefetchCoversMock).toHaveBeenCalled()
    prefetchCoversMock.mockClear()

    // 同专辑新增曲目：该专辑封面已预热，无需重复发批量请求
    const sameAlbumSong: Song = { ...S1, id: '3', title: '新歌', path: '/a/3.mp3' }
    await act(async () => {
      useLibraryStore.setState({ songs: [S1, S2, sameAlbumSong] })
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(prefetchCoversMock).not.toHaveBeenCalled()

    // 新增专辑：只预热新专辑的代表曲目（含 112px 列表图与 512px 网格图）
    const newAlbumSong: Song = {
      ...S1,
      id: '4',
      title: '另一张',
      album: '新专辑',
      path: '/a/4.mp3',
    }
    await act(async () => {
      useLibraryStore.setState({ songs: [S1, S2, sameAlbumSong, newAlbumSong] })
      await vi.advanceTimersByTimeAsync(10)
    })
    const calls = prefetchCoversMock.mock.calls as Array<[string[], { size?: string } | undefined]>
    const warmedPaths = calls.flatMap(([paths]) => paths)
    expect(warmedPaths).toContain(newAlbumSong.path)
    expect(warmedPaths).not.toContain(S1.path)
    expect(warmedPaths).not.toContain(S2.path)
    expect(warmedPaths).not.toContain(sameAlbumSong.path)
    expect(calls.some(([, options]) => (options?.size ?? 'small') === 'small')).toBe(true)
    expect(calls.some(([, options]) => options?.size === 'xlarge')).toBe(true)
    unmount()
  })

  it('封面缓存整体清空后仍按当前曲库重新预热全库', async () => {
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())
    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay)
    })
    expect(prefetchCoversMock).toHaveBeenCalled()
    prefetchCoversMock.mockClear()

    await act(async () => {
      coverInvalidationMock.listener?.(null)
      await vi.advanceTimersByTimeAsync(1_000)
    })
    const calls = prefetchCoversMock.mock.calls as Array<[string[], { size?: string } | undefined]>
    const smallPaths = calls
      .filter(([, options]) => (options?.size ?? 'small') === 'small')
      .flatMap(([paths]) => paths)
    const xlargePaths = calls
      .filter(([, options]) => options?.size === 'xlarge')
      .flatMap(([paths]) => paths)
    expect(new Set(smallPaths)).toEqual(new Set([S1.path, S2.path]))
    expect(new Set(xlargePaths)).toEqual(new Set([S1.path, S2.path]))
    unmount()
  })

  it('精确失效某专辑封面后只重新预热受影响专辑', async () => {
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())
    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay)
    })
    prefetchCoversMock.mockClear()

    await act(async () => {
      coverInvalidationMock.listener?.([S1.path])
      await vi.advanceTimersByTimeAsync(1_000)
    })
    const warmedPaths = (prefetchCoversMock.mock.calls as Array<[string[]]>).flatMap(
      ([paths]) => paths
    )
    expect(warmedPaths).toContain(S1.path)
    expect(warmedPaths).not.toContain(S2.path)
    unmount()
  })

  it('歌手自定义封面晚于首轮预热到达时，补预热自定义 raw 路径与兜底专辑封面', async () => {
    useLibraryStore.setState({ artistCovers: {} })
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useStartupWarmup())
    await flushMicrotasks()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WARMUP_TIMING.coverStartDelay + 100)
    })
    prefetchCoversMock.mockClear()

    await act(async () => {
      useLibraryStore.setState({ artistCovers: { [artistKeyOfName(S1.artist)]: S2.path } })
      await vi.advanceTimersByTimeAsync(10)
    })
    const calls = prefetchCoversMock.mock.calls as Array<
      [string[], { size?: string; fallback?: boolean; background?: boolean } | undefined]
    >
    const lateXlarge = calls.filter(
      ([, options]) =>
        options?.size === 'xlarge' && options?.background === true && options?.fallback === true
    )
    const latePaths = lateXlarge.flatMap(([paths]) => paths)
    expect(latePaths).toContain(S1.path)
    expect(latePaths).toContain(S2.path)
    useLibraryStore.setState({ artistCovers: {} })
    unmount()
  })
})
