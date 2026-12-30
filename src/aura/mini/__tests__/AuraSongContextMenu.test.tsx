import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '../../../test/utils'
import AuraSongContextMenu from '../AuraSongContextMenu'
import { usePlaylistStore } from '../../../stores/playlistStore'
import { useAuraFallbackMenuStore } from '../fallbackMenuStore'
import { useLibraryStore } from '../../../stores/libraryStore'
import { usePlaylistDialogStore } from '../../../stores/playlistDialogStore'
import type { Song } from '../../../types'

const { toastMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  }),
}))
vi.mock('sonner', () => ({ toast: toastMock }))

const miniMenuActionsMock = vi.hoisted(() => ({
  switchMiniPlaylist: vi.fn(async () => true),
  selectMiniMusicFolder: vi.fn(async () => true),
}))
vi.mock('../actions', () => miniMenuActionsMock)

vi.mock('../../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

const SONGS: Song[] = [
  {
    id: 'id-0',
    title: '歌曲 0',
    artist: '歌手',
    album: '专辑',
    duration: 180,
    path: '/music/song-0.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
]

describe('AuraSongContextMenu', () => {
  beforeEach(() => {
    usePlaylistDialogStore.setState({ dialog: null })
    usePlaylistStore.setState({
      playlists: [{ id: 'pl-1', name: '通勤', song_count: 2, cover_path: null }],
      fetchPlaylists: vi.fn(async () => {}),
    })
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })
    useAuraFallbackMenuStore.setState({ menu: null })
    miniMenuActionsMock.switchMiniPlaylist.mockClear()
    miniMenuActionsMock.selectMiniMusicFolder.mockClear()
    toastMock.mockClear()
  })

  it('Aura mini 兜底菜单：两级结构，无最小化 / 返回主界面，已收藏时勾选禁用', () => {
    useLibraryStore.setState({ likedPaths: new Set(['/music/song-0.mp3']), hiddenPaths: new Set() })
    useAuraFallbackMenuStore.setState({
      menu: {
        songs: [SONGS[0]],
        x: 10,
        y: 10,
        onShowMiniQueue: vi.fn(),
        onToggleMiniLyrics: vi.fn(),
        miniLyricsOpen: false,
      },
    })
    render(<AuraSongContextMenu />)

    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '显示小窗歌词',
      '显示播放列表',
      '切换歌单',
      '加入歌单',
      '设置',
    ])
    expect(screen.queryByRole('menuitem', { name: '最小化' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: '返回主界面' })).toBeNull()

    fireEvent.click(screen.getByRole('menuitem', { name: '切换歌单' }))
    expect(screen.getByRole('menu', { name: '切换歌单' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '我喜欢' }))
    expect(miniMenuActionsMock.switchMiniPlaylist).toHaveBeenCalledWith({ kind: 'liked' })
  })

  it('设置子菜单直接触发选择文件夹', async () => {
    useAuraFallbackMenuStore.setState({
      menu: {
        songs: [SONGS[0]],
        x: 10,
        y: 10,
        onShowMiniQueue: vi.fn(),
        onToggleMiniLyrics: vi.fn(),
      },
    })
    render(<AuraSongContextMenu />)

    await act(async () => {
      fireEvent.click(await screen.findByRole('menuitem', { name: '设置' }))
    })
    fireEvent.click(screen.getByRole('menuitem', { name: '选择文件夹' }))
    expect(miniMenuActionsMock.selectMiniMusicFolder).toHaveBeenCalledTimes(1)
  })

  it('菜单关闭时保留旧内容进入退场态，随后卸载', async () => {
    useAuraFallbackMenuStore.setState({
      menu: {
        songs: [SONGS[0]],
        x: 10,
        y: 10,
        onShowMiniQueue: vi.fn(),
        onToggleMiniLyrics: vi.fn(),
      },
    })
    render(<AuraSongContextMenu />)
    const menu = screen.getByRole('menu', { name: 'mini 播放器操作' })
    expect(menu).toHaveAttribute('data-state', 'open')

    act(() => {
      useAuraFallbackMenuStore.getState().close()
    })

    expect(screen.getByRole('menu', { name: 'mini 播放器操作' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: 'mini 播放器操作' })).toBeNull()
    })
  })

  it('加入歌单 → 新建歌单：旧菜单退场后才打开新建表单浮层', async () => {
    useAuraFallbackMenuStore.setState({
      menu: {
        songs: [SONGS[0]],
        x: 10,
        y: 10,
        onShowMiniQueue: vi.fn(),
        onToggleMiniLyrics: vi.fn(),
      },
    })
    render(<AuraSongContextMenu />)
    fireEvent.click(screen.getByRole('menuitem', { name: '加入歌单' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '新建歌单…' }))

    expect(screen.getByRole('menu', { name: 'mini 播放器操作' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
        kind: 'add',
        paths: ['/music/song-0.mp3'],
        startCreating: true,
      })
    })
  })
})
