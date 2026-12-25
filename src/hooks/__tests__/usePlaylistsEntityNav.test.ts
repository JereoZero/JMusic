import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { usePlayerStore } from '../../stores/playerStore'
import { NAV_BACK_EVENT } from '../../utils/navigationEvents'
import type { PlaylistSummary, Song } from '../../types'
import { usePlaylistsEntityNav } from '../usePlaylistsEntityNav'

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

interface SetupOptions {
  playlists?: PlaylistSummary[]
  isLoading?: boolean
}

function setup(options?: SetupOptions) {
  const onClearLocateRequest = vi.fn()
  const onRequestLocateCurrentSong = vi.fn()
  const playlists = options?.playlists ?? PLAYLISTS
  const isLoading = options?.isLoading ?? false

  const { result, rerender } = renderHook(
    (props: { playlists: PlaylistSummary[]; isLoading: boolean }) =>
      usePlaylistsEntityNav({
        playlists: props.playlists,
        isLoading: props.isLoading,
        onClearLocateRequest,
        onRequestLocateCurrentSong,
      }),
    { initialProps: { playlists, isLoading } }
  )

  return {
    result,
    rerender: (props?: SetupOptions) =>
      rerender({
        playlists: props?.playlists ?? playlists,
        isLoading: props?.isLoading ?? false,
      }),
    onClearLocateRequest,
    onRequestLocateCurrentSong,
  }
}

describe('usePlaylistsEntityNav', () => {
  beforeEach(() => {
    useEntityNavStore.setState({ request: null })
    usePlayerStore.setState({ currentSong: null })
  })

  it('openPlaylist / openPlaylistById 打开详情并清除定位请求；closeDetail 关闭详情', () => {
    const { result, onClearLocateRequest } = setup()

    act(() => result.current.openPlaylist(PLAYLISTS[0]))
    expect(onClearLocateRequest).toHaveBeenCalled()
    expect(result.current.selectedPlaylistId).toBe('p1')
    expect(result.current.selectedPlaylist?.name).toBe('通勤')

    act(() => result.current.closeDetail())
    expect(onClearLocateRequest).toHaveBeenCalledTimes(2)
    expect(result.current.selectedPlaylistId).toBeNull()
    expect(result.current.selectedPlaylist).toBeNull()

    act(() => result.current.openPlaylistById('p2'))
    expect(result.current.selectedPlaylistId).toBe('p2')
    expect(result.current.selectedPlaylist?.name).toBe('夜跑')
  })

  it('消费跨视图歌单跳转请求：打开对应歌单详情并清空请求', async () => {
    const { result } = setup()

    act(() => {
      useEntityNavStore.getState().navigate({ type: 'playlist', id: 'p2' })
    })

    await waitFor(() => {
      expect(result.current.selectedPlaylistId).toBe('p2')
    })
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('带定位标记的跳转：打开详情后向定位 hook 下发当前歌曲路径', async () => {
    usePlayerStore.setState({ currentSong: S1 })
    const { result, onRequestLocateCurrentSong } = setup()

    act(() => {
      useEntityNavStore.getState().navigate({ type: 'playlist', id: 'p1', locateCurrent: true })
    })

    await waitFor(() => {
      expect(result.current.selectedPlaylistId).toBe('p1')
    })
    await waitFor(() => {
      expect(onRequestLocateCurrentSong).toHaveBeenCalledWith(S1.path)
    })
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('非歌单实体跳转请求不影响歌单详情状态', () => {
    const { result } = setup()

    act(() => {
      useEntityNavStore.getState().navigate({ type: 'album', key: '叶惠美\u0000周杰伦' })
    })

    expect(result.current.selectedPlaylistId).toBeNull()
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'album',
      key: '叶惠美\u0000周杰伦',
    })
  })

  it('歌单被删除后自动退回列表；加载期间保留目标歌单', async () => {
    const { result, rerender } = setup({ playlists: PLAYLISTS })

    act(() => result.current.openPlaylist(PLAYLISTS[0]))
    expect(result.current.selectedPlaylistId).toBe('p1')

    rerender({ playlists: [], isLoading: true })
    expect(result.current.selectedPlaylistId).toBe('p1')

    rerender({ playlists: [], isLoading: false })
    await waitFor(() => {
      expect(result.current.selectedPlaylistId).toBeNull()
    })
  })

  it('返回键事件关闭详情；列表模式下不拦截', () => {
    const { result } = setup()

    act(() => {
      window.dispatchEvent(new Event(NAV_BACK_EVENT))
    })
    expect(result.current.selectedPlaylistId).toBeNull()

    act(() => result.current.openPlaylist(PLAYLISTS[0]))
    act(() => {
      window.dispatchEvent(new Event(NAV_BACK_EVENT))
    })
    expect(result.current.selectedPlaylistId).toBeNull()
  })
})
