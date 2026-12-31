import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { useArtistCoverDialogStore } from '../../stores/artistCoverDialogStore'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import type { Album } from '../../utils/albums'
import type { Artist } from '../../utils/artists'
import type { Song } from '../../types'
import { useAlbumsMenus } from '../useAlbumsMenus'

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

const COVER_SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 180,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const ARTIST: Artist = {
  key: '周杰伦',
  name: '周杰伦',
  coverSong: COVER_SONG,
  songs: [COVER_SONG],
  albumCount: 1,
  totalDuration: 180,
}

const ALBUM: Album = {
  key: '叶惠美::周杰伦',
  name: '叶惠美',
  artist: '周杰伦',
  artists: ['周杰伦'],
  artistKeys: ['周杰伦'],
  songs: [COVER_SONG],
  totalDuration: 180,
  coverSong: COVER_SONG,
}

describe('useAlbumsMenus 开合', () => {
  beforeEach(() => {
    useArtistCoverDialogStore.getState().close()
    usePlaylistDialogStore.setState({ dialog: null })
    toastMock.mockClear()
  })

  it('打开歌手菜单后选中实体落位，closeBoth 清空两个菜单', () => {
    const { result } = renderHook(() => useAlbumsMenus())
    const event = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.MouseEvent

    act(() => result.current.openArtistMenu(ARTIST, event))
    expect(result.current.artistMenu?.artist.key).toBe(ARTIST.key)
    expect(result.current.albumMenu).toBeNull()

    act(() => result.current.closeBoth())
    expect(result.current.artistMenu).toBeNull()
    expect(result.current.albumMenu).toBeNull()
  })

  it('选择更换头像封面时打开歌手封面弹窗', () => {
    const { result } = renderHook(() => useAlbumsMenus())
    act(() => result.current.handleChooseArtistCover(ARTIST))
    expect(useArtistCoverDialogStore.getState().artist?.key).toBe(ARTIST.key)
  })

  it('专辑 / 歌手加入播放队列与歌单时带来源名称提示', async () => {
    const queueSpy = vi
      .spyOn(usePlayQueueStore.getState(), 'addBatchToQueue')
      .mockImplementation(() => {})
    const { result } = renderHook(() => useAlbumsMenus())
    const event = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      clientX: 100,
      clientY: 100,
    } as unknown as React.MouseEvent

    act(() => result.current.openAlbumMenu(ALBUM, event))
    const albumView = render(<>{result.current.albumContextMenuNode}</>)
    fireEvent.click(screen.getByRole('menuitem', { name: '添加到播放列表' }))
    expect(queueSpy).toHaveBeenCalledWith(ALBUM.songs)
    expect(toast).toHaveBeenCalledWith('已将专辑《叶惠美》的 1 首歌添加到播放队列')

    albumView.unmount()
    act(() => result.current.openAlbumMenu(ALBUM, event))
    const albumView2 = render(<>{result.current.albumContextMenuNode}</>)
    fireEvent.click(screen.getAllByRole('menuitem', { name: '加入歌单…' })[0])
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
        kind: 'add',
        paths: ['/music/1.mp3'],
        sourceLabel: '专辑《叶惠美》',
      })
    })
    albumView2.unmount()

    act(() => result.current.openArtistMenu(ARTIST, event))
    render(<>{result.current.artistContextMenuNode}</>)
    fireEvent.click(screen.getAllByRole('menuitem', { name: '添加到播放列表' })[0])
    expect(toast).toHaveBeenCalledWith('已将歌手周杰伦的 1 首歌添加到播放队列')
  })
})
