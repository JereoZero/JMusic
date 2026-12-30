import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, waitFor } from '@testing-library/react'
import api from '../../api'
import { usePlayerStore } from '../playerStore'
import {
  useCoverStore,
  initCoverStore,
  clearCoverStoreCache,
  invalidateCoverStoreCacheForPaths,
  reloadCurrentCover,
  NULL_COLORS,
} from '../coverStore'
import { clearCoverCache, getCachedCover } from '../../hooks/useSongCover'
import { clearAlbumCoverPathRegistry, syncAlbumCoverPaths } from '../../utils/albumCoverCache'
import type { AlbumColors } from '../../utils/coverColors'
import type { Song } from '../../types'

const systemArtworkSpy = vi.hoisted(() => vi.fn())
const extractColorsSpy = vi.hoisted(() => vi.fn())

vi.mock('../playerSystemMedia', async () => {
  const actual =
    await vi.importActual<typeof import('../playerSystemMedia')>('../playerSystemMedia')
  return { ...actual, setSystemMediaArtwork: systemArtworkSpy }
})

vi.mock('../../utils/coverColors', async () => {
  const actual =
    await vi.importActual<typeof import('../../utils/coverColors')>('../../utils/coverColors')
  return { ...actual, extractColors: extractColorsSpy }
})

vi.mock('../../api', () => ({
  default: {
    getSongCover: vi.fn(),
    getSongCoverLarge: vi.fn(),
    getSongCoverRail: vi.fn(),
    getSongCoverXLarge: vi.fn(),
    getSongCoversBatch: vi.fn(),
  },
}))

const makeSong = (id: string, album = `专辑-${id}`): Song => ({
  id,
  title: id,
  artist: '歌手',
  album,
  duration: 200,
  path: `/music/${id}.mp3`,
  created_at: '2026-01-01T00:00:00Z',
})

const COLOR_OLD: AlbumColors = {
  lyrics: '#111111',
  playerBar: '#222222',
  main: '#333333',
  sidebar: '#444444',
  accent: '#555555',
}
const COLOR_NEW: AlbumColors = {
  lyrics: '#666666',
  playerBar: '#777777',
  main: '#888888',
  sidebar: '#999999',
  accent: '#aaaaaa',
}

describe('coverStore 切歌封面过渡', () => {
  beforeEach(() => {
    usePlayerStore.setState({ currentSong: null })
    clearCoverStoreCache()
    clearCoverCache()
    clearAlbumCoverPathRegistry()
    vi.clearAllMocks()
    extractColorsSpy.mockResolvedValue(COLOR_NEW)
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

  it('clear 时在途的 large/xlarge 旧封面晚到：不写 state、缓存或系统封面', async () => {
    let resolveLarge: ((value: string | null) => void) | null = null
    let resolveXlarge: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverLarge).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          resolveLarge = resolve
        })
    )
    vi.mocked(api.getSongCoverXLarge).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          resolveXlarge = resolve
        })
    )

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(resolveLarge).not.toBeNull())

    act(() => clearCoverStoreCache())

    act(() => resolveLarge?.('cover-old-large'))
    act(() => resolveXlarge?.('cover-old-xl'))
    await waitFor(() => expect(api.getSongCoverLarge).toHaveBeenCalledTimes(1))

    expect(useCoverStore.getState().cover).toBeNull()
    expect(useCoverStore.getState().xlargeCover).toBeNull()
    expect(getCachedCover('/music/a.mp3', 'large')).toBeUndefined()
    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()
    expect(systemArtworkSpy).not.toHaveBeenCalledWith('/music/a.mp3', 'cover-old-large')
    expect(systemArtworkSpy).not.toHaveBeenCalledWith('/music/a.mp3', 'cover-old-xl')
  })

  it('clear 时在途的取色旧结果晚到：不写 colors/colorsPath/colorCache', async () => {
    let resolveColors: ((value: AlbumColors) => void) | null = null
    vi.mocked(api.getSongCoverLarge).mockResolvedValue('cover-a')
    extractColorsSpy.mockImplementationOnce(
      () =>
        new Promise<AlbumColors>((resolve) => {
          resolveColors = resolve
        })
    )

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-a'))
    await waitFor(() => expect(resolveColors).not.toBeNull())

    act(() => clearCoverStoreCache())
    act(() => resolveColors?.(COLOR_OLD))
    await waitFor(() => expect(extractColorsSpy).toHaveBeenCalledTimes(1))

    expect(useCoverStore.getState().colorsPath).toBeNull()
    expect(useCoverStore.getState().colors).toEqual(NULL_COLORS)
  })

  it('clear → reload 同 path：旧代际晚到结果不覆盖新代际结果', async () => {
    let resolveOld: ((value: string | null) => void) | null = null
    let resolveNew: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverLarge)
      .mockImplementationOnce(
        () =>
          new Promise<string | null>((resolve) => {
            resolveOld = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<string | null>((resolve) => {
            resolveNew = resolve
          })
      )

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(resolveOld).not.toBeNull())

    act(() => clearCoverStoreCache())
    reloadCurrentCover()
    await waitFor(() => expect(resolveNew).not.toBeNull())

    act(() => resolveOld?.('cover-old'))
    act(() => resolveNew?.('cover-new'))
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-new'))
  })

  it('旧代际取色不污染新代际 colorCache：reload 后重新取色', async () => {
    vi.mocked(api.getSongCoverLarge).mockResolvedValue('cover-a')
    extractColorsSpy.mockResolvedValueOnce(COLOR_OLD)

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(useCoverStore.getState().colorsPath).toBe('/music/a.mp3'))

    act(() => clearCoverStoreCache())
    reloadCurrentCover()
    // 旧色未入缓存：新代际重新走了一次 extractColors
    await waitFor(() => expect(extractColorsSpy).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(useCoverStore.getState().colors).toEqual(COLOR_NEW))
  })

  it('同一首歌重复进入订阅不重复请求；缓存命中不再发 IPC', async () => {
    vi.mocked(api.getSongCoverLarge).mockResolvedValue('cover-a')

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-a'))

    const calls = vi.mocked(api.getSongCoverLarge).mock.calls.length
    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    expect(vi.mocked(api.getSongCoverLarge)).toHaveBeenCalledTimes(calls)
  })

  it('同专辑不同歌曲共用代表路径的封面与取色缓存', async () => {
    vi.mocked(api.getSongCoverLarge).mockResolvedValue('cover-album')
    vi.mocked(api.getSongCoverXLarge).mockResolvedValue('cover-album-xl')
    extractColorsSpy.mockResolvedValue(COLOR_NEW)
    const songA = makeSong('a', '共享专辑')
    const songB = makeSong('b', '共享专辑')
    syncAlbumCoverPaths([songA, songB])

    act(() => {
      usePlayerStore.setState({ currentSong: songA })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-album'))
    await waitFor(() => expect(useCoverStore.getState().colorsPath).toBe('/music/a.mp3'))

    act(() => {
      usePlayerStore.setState({ currentSong: songB })
    })
    await waitFor(() => expect(useCoverStore.getState().path).toBe('/music/b.mp3'))
    expect(useCoverStore.getState().cover).toBe('cover-album')
    expect(useCoverStore.getState().xlargeCover).toBe('cover-album-xl')
    expect(useCoverStore.getState().colorsPath).toBe('/music/b.mp3')
    await waitFor(() => expect(getCachedCover('/music/a.mp3', 'xlarge')).toBe('cover-album-xl'))
    expect(api.getSongCoverLarge).toHaveBeenCalledTimes(1)
    expect(api.getSongCoverLarge).toHaveBeenCalledWith('/music/a.mp3')
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
    expect(api.getSongCoverXLarge).toHaveBeenCalledWith('/music/a.mp3')
    expect(extractColorsSpy).toHaveBeenCalledTimes(1)
  })

  it('同专辑共享封面的当前歌曲：失效代表路径也会重置并重载当前封面', async () => {
    let largeCall = 0
    vi.mocked(api.getSongCoverLarge).mockImplementation(async () => {
      largeCall += 1
      return `cover-album-${largeCall}`
    })
    extractColorsSpy.mockResolvedValue(COLOR_NEW)
    const songA = makeSong('a', '共享专辑')
    const songB = makeSong('b', '共享专辑')
    syncAlbumCoverPaths([songA, songB])

    act(() => {
      usePlayerStore.setState({ currentSong: songA })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-album-1'))

    act(() => {
      usePlayerStore.setState({ currentSong: songB })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-album-1'))
    expect(useCoverStore.getState().path).toBe('/music/b.mp3')

    act(() => invalidateCoverStoreCacheForPaths(['/music/a.mp3']))
    expect(useCoverStore.getState().path).toBeNull()
    expect(useCoverStore.getState().cover).toBeNull()

    reloadCurrentCover()
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-album-2'))
    expect(useCoverStore.getState().path).toBe('/music/b.mp3')
    expect(api.getSongCoverLarge).toHaveBeenCalledTimes(2)
    // 仍复用专辑代表路径，只重新请求这一张专辑封面
    expect(api.getSongCoverLarge).toHaveBeenLastCalledWith('/music/a.mp3')
  })

  it('按路径精确失效只重取受影响歌曲，未受影响的封面与取色缓存保留', async () => {
    const coverCalls: Record<string, number> = { a: 0, b: 0 }
    vi.mocked(api.getSongCoverLarge).mockImplementation(async (path: string) => {
      if (path.endsWith('a.mp3')) {
        coverCalls.a += 1
        return `cover-a-${coverCalls.a}`
      }
      coverCalls.b += 1
      return `cover-b-${coverCalls.b}`
    })
    extractColorsSpy.mockImplementation(async (cover: string) =>
      cover.startsWith('cover-a') ? COLOR_OLD : COLOR_NEW
    )

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-a-1'))
    await waitFor(() => expect(useCoverStore.getState().colorsPath).toBe('/music/a.mp3'))

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('b') })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-b-1'))
    await waitFor(() => expect(useCoverStore.getState().colorsPath).toBe('/music/b.mp3'))
    expect(extractColorsSpy).toHaveBeenCalledTimes(2)

    // 当前是 b，失效 a 不应影响 b 的封面/颜色状态，也不应重发 b 的请求
    act(() => invalidateCoverStoreCacheForPaths(['/music/a.mp3']))
    expect(useCoverStore.getState().path).toBe('/music/b.mp3')
    expect(useCoverStore.getState().cover).toBe('cover-b-1')
    expect(coverCalls.b).toBe(1)

    // 切回 a：重新请求封面并重新取色
    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-a-2'))
    await waitFor(() => expect(useCoverStore.getState().colorsPath).toBe('/music/a.mp3'))
    expect(extractColorsSpy).toHaveBeenCalledTimes(3)

    // 再切回 b：b 的封面与颜色缓存仍有效，不新增请求/取色
    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('b') })
    })
    await waitFor(() => expect(useCoverStore.getState().colorsPath).toBe('/music/b.mp3'))
    expect(useCoverStore.getState().cover).toBe('cover-b-1')
    expect(coverCalls.b).toBe(1)
    expect(extractColorsSpy).toHaveBeenCalledTimes(3)
  })

  it('精确失效当前歌曲时，在途旧封面晚到不覆盖重新加载的新封面', async () => {
    let resolveOld: ((value: string | null) => void) | null = null
    let resolveNew: ((value: string | null) => void) | null = null
    vi.mocked(api.getSongCoverLarge)
      .mockImplementationOnce(
        () =>
          new Promise<string | null>((resolve) => {
            resolveOld = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<string | null>((resolve) => {
            resolveNew = resolve
          })
      )

    act(() => {
      usePlayerStore.setState({ currentSong: makeSong('a') })
    })
    await waitFor(() => expect(resolveOld).not.toBeNull())

    act(() => invalidateCoverStoreCacheForPaths(['/music/a.mp3']))
    expect(useCoverStore.getState().path).toBeNull()
    expect(useCoverStore.getState().cover).toBeNull()

    reloadCurrentCover()
    await waitFor(() => expect(resolveNew).not.toBeNull())

    act(() => resolveOld?.('cover-old'))
    await Promise.resolve()
    expect(useCoverStore.getState().cover).toBeNull()
    expect(getCachedCover('/music/a.mp3', 'large')).toBeUndefined()

    act(() => resolveNew?.('cover-new'))
    await waitFor(() => expect(useCoverStore.getState().cover).toBe('cover-new'))
  })
})
