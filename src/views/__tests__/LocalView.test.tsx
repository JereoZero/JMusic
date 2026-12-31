import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Activity } from 'react'
import { render, screen, fireEvent } from '../../test/utils'
import LocalView from '../LocalView'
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
  useSongCover: () => ({ cover: null, isLoading: false, isSettled: true }),
  useRetainedSongCover: () => ({ cover: null, isLoading: false, isSettled: true }),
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

describe('LocalView 播放全部', () => {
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
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      playCounts: new Map(),
      isLoading: false,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
  })

  it('本地音乐头部有播放全部按钮，随机起点并带上全部本地歌曲', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)

    render(<LocalView />)
    fireEvent.click(screen.getByRole('button', { name: '播放本地音乐全部歌曲' }))

    expect(playSongSpy).toHaveBeenCalledTimes(1)
    const [startSong, queue, source] = playSongSpy.mock.calls[0] ?? []
    const queueSongs = (queue ?? []) as Song[]
    expect(queueSongs.map((song) => song.path).sort()).toEqual([S1.path, S2.path].sort())
    expect((startSong as Song).path).toBe(S2.path)
    expect(source).toBe('local')
    randomSpy.mockRestore()
    playSongSpy.mockRestore()
  })

  it('顺序播放且当前歌曲在本地列表内时，播放全部从第一首开始', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    usePlayerStore.setState({ currentSong: S2, isPlaying: true })
    render(<LocalView />)
    fireEvent.click(screen.getByRole('button', { name: '播放本地音乐全部歌曲' }))
    const [startSong] = playSongSpy.mock.calls[0] ?? []
    expect((startSong as Song).path).toBe(S1.path)
    playSongSpy.mockRestore()
  })

  it('Shift + 点击不再特殊处理，仍按当前播放模式随机选起点', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)
    render(<LocalView />)
    fireEvent.click(screen.getByRole('button', { name: '播放本地音乐全部歌曲' }), {
      shiftKey: true,
    })
    const [startSong] = playSongSpy.mock.calls[0] ?? []
    expect((startSong as Song).path).toBe(S2.path)
    randomSpy.mockRestore()
    playSongSpy.mockRestore()
  })

  it('Activity 隐藏再恢复时保留本地排序选择，不重置回默认播放次数排序', () => {
    function LocalHost({ visible }: { visible: boolean }) {
      return (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <LocalView />
        </Activity>
      )
    }

    const { rerender } = render(<LocalHost visible />)
    const titleButton = screen.getByRole('button', { name: /标题/ })
    fireEvent.click(titleButton)
    expect(titleButton).toHaveTextContent('↑')

    rerender(<LocalHost visible={false} />)
    rerender(<LocalHost visible />)

    expect(screen.getByRole('button', { name: /标题/ })).toHaveTextContent('↑')
  })

  it('播放全部位于顶栏右侧工具组，不再放在标题左侧', () => {
    const { container } = render(<LocalView />)
    const playAll = screen.getByRole('button', { name: '播放本地音乐全部歌曲' })
    const header = container.querySelector('.view-header') as HTMLElement
    const [, right] = Array.from(header.children) as HTMLElement[]
    expect(screen.queryByTestId('view-header-leading-actions')).toBeNull()
    expect(right).toContainElement(playAll)
  })
})
