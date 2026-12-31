import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { RefObject } from 'react'
import { createSonnerMock } from '../../test/tauriMocks'
import { toast } from 'sonner'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import { LOCATE_CURRENT_EVENT } from '../../hooks'
import type { VirtualCoverGridHandle } from '../../components/VirtualCoverGrid'
import type { PlaylistSummary, Song } from '../../types'
import { usePlaylistsCurrentLocate } from '../usePlaylistsCurrentLocate'

const { mockApi } = vi.hoisted(() => ({
  mockApi: { getPlaylistsForSong: vi.fn() },
}))

vi.mock('../../api', () => ({ default: mockApi }))

vi.mock('sonner', () => createSonnerMock())

function makeSong(id: string, title: string, path: string): Song {
  return {
    id,
    title,
    artist: '周杰伦',
    album: '叶惠美',
    duration: 240,
    path,
    created_at: '2026-01-01T00:00:00Z',
  }
}

const S1 = makeSong('1', '晴天', '/music/1.mp3')

const PLAYLISTS: PlaylistSummary[] = [
  { id: 'p1', name: '通勤', song_count: 2, cover_path: S1.path },
  { id: 'p2', name: '夜跑', song_count: 0, cover_path: null },
]

function makeGridHandle() {
  return {
    scrollToKey: vi.fn(),
    scrollToIndex: vi.fn(),
    getScrollElement: () => null,
    getSlotIndexAtPoint: vi.fn(),
  }
}

interface SetupResult {
  result: { current: ReturnType<typeof usePlaylistsCurrentLocate> }
  gridRef: { current: ReturnType<typeof makeGridHandle> | null }
  onOpenPlaylist: ReturnType<typeof vi.fn>
  unmount: () => void
}

function setup(options?: {
  currentSong?: Song | null
  selectedPlaylistId?: string | null
  playlists?: PlaylistSummary[]
  filtered?: PlaylistSummary[]
}): SetupResult {
  const gridRef = { current: makeGridHandle() }
  const onOpenPlaylist = vi.fn()
  const playlists = options?.playlists ?? PLAYLISTS
  const filtered = options?.filtered ?? playlists
  const currentSong = options?.currentSong ?? null
  const selectedPlaylistId = options?.selectedPlaylistId ?? null

  const { result, unmount } = renderHook(() =>
    usePlaylistsCurrentLocate({
      currentSong,
      filteredPlaylists: filtered,
      playlists,
      selectedPlaylistId,
      gridRef: gridRef as RefObject<VirtualCoverGridHandle | null>,
      onOpenPlaylist,
    })
  )

  return { result, gridRef, onOpenPlaylist, unmount }
}

describe('usePlaylistsCurrentLocate', () => {
  beforeEach(() => {
    sessionStorage.clear()
    mockApi.getPlaylistsForSong.mockReset()
    vi.mocked(toast).mockClear()
    usePlayQueueStore.setState({ queueSource: 'local', queueSourceKey: null })
  })

  it('定位到包含当前歌曲的歌单卡片：高亮并滚动到目标卡片', async () => {
    mockApi.getPlaylistsForSong.mockResolvedValue(['p1'])
    const { result, gridRef } = setup({ currentSong: S1 })

    await act(async () => {
      await result.current.locateCurrentPlaylist()
    })

    expect(mockApi.getPlaylistsForSong).toHaveBeenCalledWith(S1.path)
    expect(result.current.locatedPlaylistId).toBe('p1')
    expect(gridRef.current?.scrollToKey).toHaveBeenCalledWith('p1', {
      align: 'center',
      behavior: 'smooth',
    })
  })

  it('当前没有正在播放的歌曲：提示且不请求接口', async () => {
    const { result } = setup({ currentSong: null })

    await act(async () => {
      await result.current.locateCurrentPlaylist()
    })

    expect(toast).toHaveBeenCalledWith('当前没有正在播放的歌曲')
    expect(mockApi.getPlaylistsForSong).not.toHaveBeenCalled()
  })

  it('歌曲不在任何歌单 / 不在当前列表：不滚动、不高亮', async () => {
    mockApi.getPlaylistsForSong.mockResolvedValue([])
    const { result, gridRef } = setup({ currentSong: S1 })

    await act(async () => {
      await result.current.locateCurrentPlaylist()
    })

    expect(toast).toHaveBeenCalledWith('正在播放的歌曲不在任何歌单中')
    expect(gridRef.current?.scrollToKey).not.toHaveBeenCalled()
    expect(result.current.locatedPlaylistId).toBeNull()

    mockApi.getPlaylistsForSong.mockResolvedValue(['p3'])
    const other = setup({ currentSong: S1, filtered: PLAYLISTS })
    await act(async () => {
      await other.result.current.locateCurrentPlaylist()
    })
    expect(toast).toHaveBeenCalledWith('正在播放的歌曲所在歌单不在当前列表中')
  })

  it('详情页定位：当前歌单已包含歌曲时只下发定位请求，不切换歌单', async () => {
    mockApi.getPlaylistsForSong.mockResolvedValue(['p1'])
    const { result, onOpenPlaylist } = setup({ currentSong: S1, selectedPlaylistId: 'p1' })

    await act(async () => {
      await result.current.handleLocatePlaylistCurrent()
    })

    expect(onOpenPlaylist).not.toHaveBeenCalled()
    expect(result.current.locateRequest).toEqual({ seq: 1, path: S1.path })
  })

  it('详情页定位：歌曲在另一个歌单时先切换歌单，再下发定位请求', async () => {
    mockApi.getPlaylistsForSong.mockResolvedValue(['p2'])
    const { result, onOpenPlaylist } = setup({ currentSong: S1, selectedPlaylistId: 'p1' })

    await act(async () => {
      await result.current.handleLocatePlaylistCurrent()
    })

    expect(onOpenPlaylist).toHaveBeenCalledWith('p2')
    expect(result.current.locateRequest).toEqual({ seq: 1, path: S1.path })
  })

  it('查询当前歌曲所在歌单，并合并队列来源歌单标记到 playingPlaylistKeys', async () => {
    usePlayQueueStore.setState({ queueSource: 'playlist', queueSourceKey: 'q1' })
    mockApi.getPlaylistsForSong.mockResolvedValue(['p1'])
    const { result } = setup({ currentSong: S1 })

    await waitFor(() => {
      expect(result.current.playingPlaylistKeys.has('p1')).toBe(true)
    })
    expect(result.current.playingPlaylistKeys.has('q1')).toBe(true)
    expect(result.current.playingPlaylistKeys.has('p2')).toBe(false)
  })

  it('列表模式响应 LOCATE_CURRENT_EVENT；详情模式不响应', async () => {
    mockApi.getPlaylistsForSong.mockResolvedValue(['p1'])
    const { result, gridRef, unmount } = setup({ currentSong: S1 })
    await waitFor(() => {
      expect(result.current.playingPlaylistKeys.has('p1')).toBe(true)
    })

    await act(async () => {
      window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT))
      await Promise.resolve()
    })
    expect(gridRef.current?.scrollToKey).toHaveBeenCalledWith('p1', expect.objectContaining({}))
    unmount()

    const detail = setup({ currentSong: S1, selectedPlaylistId: 'p1' })
    await waitFor(() => {
      expect(detail.result.current.playingPlaylistKeys.has('p1')).toBe(true)
    })
    detail.gridRef.current?.scrollToKey.mockClear()
    act(() => {
      window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT))
    })
    expect(detail.gridRef.current?.scrollToKey).not.toHaveBeenCalled()
  })

  it('locateRequest 序号递增；handleLocateHandled 按序号回执清除', async () => {
    mockApi.getPlaylistsForSong.mockResolvedValue(['p1'])
    const { result } = setup({ currentSong: S1, selectedPlaylistId: 'p1' })

    await act(async () => {
      await result.current.handleLocatePlaylistCurrent()
    })
    expect(result.current.locateRequest?.seq).toBe(1)

    await act(async () => {
      await result.current.handleLocatePlaylistCurrent()
    })
    expect(result.current.locateRequest?.seq).toBe(2)

    act(() => result.current.handleLocateHandled(1))
    // 序号不匹配，旧请求保留
    expect(result.current.locateRequest?.seq).toBe(2)
    act(() => result.current.handleLocateHandled(2))
    expect(result.current.locateRequest).toBeNull()
  })

  it('clearLocateRequest 清除待处理的定位请求', async () => {
    mockApi.getPlaylistsForSong.mockResolvedValue(['p1'])
    const { result } = setup({ currentSong: S1, selectedPlaylistId: 'p1' })

    await act(async () => {
      await result.current.handleLocatePlaylistCurrent()
    })
    expect(result.current.locateRequest).not.toBeNull()
    act(() => result.current.clearLocateRequest())
    expect(result.current.locateRequest).toBeNull()
  })

  it('当前歌曲缺失时详情页定位给出提示且不请求接口', async () => {
    const { result } = setup({ currentSong: null })

    await act(async () => {
      await result.current.handleLocatePlaylistCurrent()
    })

    expect(toast).toHaveBeenCalledWith('当前没有正在播放的歌曲')
    expect(mockApi.getPlaylistsForSong).not.toHaveBeenCalled()
  })
})
