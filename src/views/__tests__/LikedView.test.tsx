import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent } from '../../test/utils'
import LikedView from '../LikedView'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayerSettingsStore } from '../../stores/playQueueStore'
import type { Song } from '../../types'

vi.mock('../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api')>()
  const { withMockCoverApi } = await import('../../test/coverMocks')
  return withMockCoverApi(actual)
})
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

const S1: Song = {
  id: '1',
  title: 'Alpha',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 240,
  path: '/music/alpha.mp3',
  created_at: '2026-01-01T00:00:00Z',
}
const S2: Song = {
  id: '2',
  title: 'Beta',
  artist: '周杰伦',
  album: '七里香',
  duration: 220,
  path: '/music/beta.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('LikedView 播放全部', () => {
  beforeEach(() => {
    sessionStorage.clear()
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    useLibraryStore.setState({
      songs: [S1, S2],
      likedPaths: new Set([S1.path, S2.path]),
      hiddenPaths: new Set(),
      isLoading: false,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
  })

  it('随机挑选一首作为起点，队列仍为全部喜欢的歌曲', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)

    render(<LikedView />)
    fireEvent.click(screen.getByRole('button', { name: '播放全部' }))

    expect(playSongSpy).toHaveBeenCalledTimes(1)
    const call = playSongSpy.mock.calls[0]
    expect(call).toBeDefined()
    const [startSong, queue, source] = call ?? []
    const queueSongs: Song[] = queue ?? []
    expect(queueSongs.map((song) => song.path).sort()).toEqual([S1.path, S2.path].sort())
    expect(startSong).toBe(queueSongs[1])
    expect(source).toBe('liked')
    randomSpy.mockRestore()
    playSongSpy.mockRestore()
  })

  it('顺序播放且当前歌曲在喜欢列表内时，从第一首开始', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    usePlayerStore.setState({ currentSong: S2, isPlaying: true })

    render(<LikedView />)
    fireEvent.click(screen.getByRole('button', { name: '播放全部' }))

    const [startSong, queue, source] = playSongSpy.mock.calls[0] ?? []
    expect((startSong as Song).path).toBe(S1.path)
    expect(((queue ?? []) as Song[]).map((song) => song.path)).toEqual([S1.path, S2.path])
    expect(source).toBe('liked')
    playSongSpy.mockRestore()
  })

  it('随机播放模式下即使当前歌曲在列表内，也随机选起点', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)
    usePlayerStore.setState({ currentSong: S2, isPlaying: true })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'shuffle' } })

    render(<LikedView />)
    fireEvent.click(screen.getByRole('button', { name: '播放全部' }))

    const [startSong] = playSongSpy.mock.calls[0] ?? []
    expect((startSong as Song).path).toBe(S2.path)
    randomSpy.mockRestore()
    playSongSpy.mockRestore()
  })

  it('播放全部位于顶栏右侧工具组，不再放在标题左侧', () => {
    const { container } = render(<LikedView />)
    const playAll = screen.getByRole('button', { name: '播放全部' })
    const header = container.querySelector('.view-header') as HTMLElement
    const [, right] = Array.from(header.children) as HTMLElement[]
    expect(screen.queryByTestId('view-header-leading-actions')).toBeNull()
    expect(right).toContainElement(playAll)
  })

  it('点击刷新只刷新喜欢列表里的歌曲路径', () => {
    const original = useLibraryStore.getState().refreshSongPaths
    const refreshSpy = vi.fn().mockResolvedValue(undefined)
    useLibraryStore.setState({ refreshSongPaths: refreshSpy })

    render(<LikedView />)
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))

    expect(refreshSpy).toHaveBeenCalledWith([S1.path, S2.path], {
      zh: '「我喜欢」',
      en: 'Liked Songs',
    })
    act(() => {
      useLibraryStore.setState({ refreshSongPaths: original })
    })
  })
})
