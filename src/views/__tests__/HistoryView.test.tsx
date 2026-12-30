import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Activity } from 'react'
import { act, fireEvent, render, screen, waitFor } from '../../test/utils'
import HistoryView from '../HistoryView'
import { usePlayerStore } from '../../stores/playerStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { getCachedPlayHistory, resetPlayHistoryCache } from '../../utils/playHistoryCache'
import type { PlayHistory } from '../../api/modules/types'
import type { Song } from '../../types'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getPlayHistory: vi.fn(),
  },
}))

vi.mock('../../api', async () => {
  const { createMockCoverApi } = await import('../../test/coverMocks')
  return { default: { ...createMockCoverApi(), ...mockApi } }
})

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

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('HistoryView 正在播放置顶', () => {
  beforeEach(() => {
    sessionStorage.clear()
    resetPlayHistoryCache()
    mockApi.getPlayHistory.mockReset()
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
      refreshSongPaths: vi.fn().mockResolvedValue(undefined),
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

  it('缓存命中时切回先用旧列表渲染，并在后台静默刷新', async () => {
    const first = render(<HistoryView />)
    await waitFor(() => expect(screen.getByText('旧歌')).toBeInTheDocument())
    first.unmount()

    const deferred = createDeferred<PlayHistory[]>()
    mockApi.getPlayHistory.mockReturnValueOnce(deferred.promise)
    render(<HistoryView />)

    // 请求尚未返回也先显示缓存，不进入空白/骨架态
    expect(screen.getByText('旧歌')).toBeInTheDocument()
    expect(mockApi.getPlayHistory).toHaveBeenCalledTimes(2)

    await act(async () => {
      deferred.resolve([])
    })
    await waitFor(() => expect(screen.queryByText('旧歌')).not.toBeInTheDocument())
  })

  it('缓存重置后重新进入不读取旧历史，并重新拉取空列表', async () => {
    const first = render(<HistoryView />)
    await waitFor(() => expect(screen.getByText('旧歌')).toBeInTheDocument())
    first.unmount()
    expect(getCachedPlayHistory()).toHaveLength(2)

    resetPlayHistoryCache()
    const deferred = createDeferred<PlayHistory[]>()
    mockApi.getPlayHistory.mockReturnValueOnce(deferred.promise)
    const second = render(<HistoryView />)

    expect(screen.queryByText('旧歌')).not.toBeInTheDocument()
    expect(mockApi.getPlayHistory).toHaveBeenCalledTimes(2)

    await act(async () => {
      deferred.resolve([])
    })
    await waitFor(() => expect(second.container.querySelectorAll('.song-item')).toHaveLength(0))
    expect(getCachedPlayHistory()).toEqual([])
  })

  it('请求在途期间缓存被重置：丢弃旧响应并按新代际重新拉取', async () => {
    const firstRequest = createDeferred<PlayHistory[]>()
    mockApi.getPlayHistory.mockReturnValueOnce(firstRequest.promise).mockResolvedValueOnce([])
    const { container } = render(<HistoryView />)
    await waitFor(() => expect(mockApi.getPlayHistory).toHaveBeenCalledTimes(1))

    resetPlayHistoryCache()
    await act(async () => {
      firstRequest.resolve(HISTORY)
    })

    await waitFor(() => expect(mockApi.getPlayHistory).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(container.querySelectorAll('.song-item')).toHaveLength(0))
    expect(screen.queryByText('旧歌')).not.toBeInTheDocument()
    expect(getCachedPlayHistory()).toEqual([])
  })

  it('手动刷新重新拉取历史并更新缓存', async () => {
    const refreshMock = useLibraryStore.getState().refreshSongPaths as ReturnType<typeof vi.fn>
    const FRESH: PlayHistory[] = [
      {
        id: 3,
        path: '/music/new.mp3',
        played_at: '2026-12-21T00:00:00Z',
        duration: 200,
        completed: 1,
        title: '新歌',
        artist: '歌手乙',
        album: '专辑乙',
      },
    ]
    render(<HistoryView />)
    await waitFor(() => expect(screen.getByText('旧歌')).toBeInTheDocument())

    mockApi.getPlayHistory.mockResolvedValueOnce(FRESH)
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))

    await waitFor(() => expect(screen.getByText('新歌')).toBeInTheDocument())
    // 旧行会保留约 220ms 做原位退场浮层，随后从 DOM 清理
    await waitFor(() => expect(screen.queryByText('旧歌')).not.toBeInTheDocument())
    expect(refreshMock).toHaveBeenCalledWith(
      expect.arrayContaining(['/music/old.mp3', '/music/current.mp3']),
      expect.anything()
    )
    expect(getCachedPlayHistory()).toEqual(FRESH)
  })

  it('Activity 隐藏再恢复且当前歌曲未变时不重复拉取历史', async () => {
    usePlayerStore.setState({ currentSong: CURRENT, isPlaying: true })
    function HistoryHost({ visible }: { visible: boolean }) {
      return (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <HistoryView />
        </Activity>
      )
    }

    const { rerender } = render(<HistoryHost visible />)
    await waitFor(() => expect(screen.getByText('旧歌')).toBeInTheDocument())
    expect(mockApi.getPlayHistory).toHaveBeenCalledTimes(1)

    rerender(<HistoryHost visible={false} />)
    rerender(<HistoryHost visible />)
    expect(screen.getByText('旧歌')).toBeInTheDocument()

    await act(async () => {
      await Promise.resolve()
    })
    expect(mockApi.getPlayHistory).toHaveBeenCalledTimes(1)
  })

  it('Activity 隐藏期间历史缓存被重置时，恢复后重新拉取并替换旧列表', async () => {
    function HistoryHost({ visible }: { visible: boolean }) {
      return (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <HistoryView />
        </Activity>
      )
    }

    const { rerender } = render(<HistoryHost visible />)
    await waitFor(() => expect(screen.getByText('旧歌')).toBeInTheDocument())
    expect(mockApi.getPlayHistory).toHaveBeenCalledTimes(1)

    rerender(<HistoryHost visible={false} />)
    resetPlayHistoryCache()
    mockApi.getPlayHistory.mockResolvedValueOnce([])
    rerender(<HistoryHost visible />)

    await waitFor(() => expect(mockApi.getPlayHistory).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText('旧歌')).not.toBeInTheDocument())
  })
})
