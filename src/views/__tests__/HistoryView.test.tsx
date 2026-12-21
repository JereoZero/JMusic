import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '../../test/utils'
import HistoryView from '../HistoryView'
import { usePlayerStore } from '../../stores/playerStore'
import { useLibraryStore } from '../../stores/libraryStore'
import type { PlayHistory } from '../../api/modules/types'
import type { Song } from '../../types'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getPlayHistory: vi.fn(),
  },
}))

vi.mock('../../api', () => ({ default: mockApi }))

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

const CURRENT: Song = {
  id: 'cur',
  title: '正在播放的歌',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 240,
  path: '/music/current.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const HISTORY: PlayHistory[] = [
  {
    id: 2,
    path: '/music/old.mp3',
    played_at: '2026-12-20T01:00:00Z',
    duration: 180,
    completed: 1,
    title: '旧歌',
    artist: '歌手甲',
    album: '专辑甲',
  },
  {
    id: 1,
    path: '/music/current.mp3',
    played_at: '2026-12-20T00:00:00Z',
    duration: 240,
    completed: 1,
    title: '正在播放的歌',
    artist: '周杰伦',
    album: '叶惠美',
  },
]

describe('HistoryView 正在播放置顶', () => {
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
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      lastPlayedAt: new Map(),
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    mockApi.getPlayHistory.mockResolvedValue(HISTORY)
  })

  it('正在播放的歌曲显示在播放历史第一行且不重复', async () => {
    usePlayerStore.setState({ currentSong: CURRENT, isPlaying: true })
    const { container } = render(<HistoryView />)
    await waitFor(() => expect(screen.getByText('旧歌')).toBeInTheDocument())
    const rows = container.querySelectorAll('.song-item')
    expect(rows[0]).toHaveTextContent('正在播放的歌')
    expect(rows[1]).toHaveTextContent('旧歌')
    // 历史里同路径旧记录被合并，当前歌曲只出现一次
    expect(screen.getAllByText('正在播放的歌')).toHaveLength(1)
  })

  it('没有正在播放歌曲时按原历史顺序显示', async () => {
    const { container } = render(<HistoryView />)
    await waitFor(() => expect(screen.getByText('旧歌')).toBeInTheDocument())
    const rows = container.querySelectorAll('.song-item')
    expect(rows[0]).toHaveTextContent('旧歌')
    expect(rows[1]).toHaveTextContent('正在播放的歌')
  })
})
