import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import LikedView from '../LikedView'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import type { Song } from '../../types'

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
})
