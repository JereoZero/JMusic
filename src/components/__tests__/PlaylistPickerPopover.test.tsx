import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../test/utils'
import PlaylistPickerPopover from '../PlaylistPickerPopover'
import PlaylistDialogs from '../PlaylistDialogs'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import type { PlaylistSummary } from '../../types'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getPlaylists: vi.fn(),
    createPlaylist: vi.fn(),
    renamePlaylist: vi.fn(),
    deletePlaylist: vi.fn(),
    addSongsToPlaylist: vi.fn(),
    removeSongFromPlaylist: vi.fn(),
    removeSongsFromPlaylist: vi.fn(),
  },
}))

vi.mock('../../api', () => ({ default: mockApi }))

const PLAYLISTS: PlaylistSummary[] = [
  { id: 'p1', name: '通勤', song_count: 2, cover_path: null },
  { id: 'p2', name: '夜跑', song_count: 0, cover_path: null },
]

const ANCHOR = { left: 400, top: 300, right: 432, bottom: 332 }

describe('加入歌单浮层', () => {
  beforeEach(() => {
    usePlaylistDialogStore.setState({ dialog: null })
    usePlaylistStore.setState({ playlists: PLAYLISTS, isLoading: false, songsVersion: 0 })
    mockApi.getPlaylists.mockResolvedValue(PLAYLISTS)
    mockApi.addSongsToPlaylist.mockResolvedValue(1)
  })

  it('有锚点时渲染贴近按钮的小浮层，而不是全屏弹窗', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    const { container } = render(<PlaylistPickerPopover />)

    const popover = screen.getByRole('dialog', { name: '添加到歌单' })
    expect(popover).toBeInTheDocument()
    // 浮层是 fixed 定位的小面板，宽度固定 280px，没有铺满屏幕的遮罩
    expect(popover.style.position).toBe('fixed')
    expect(popover.style.width).toBe('280px')
    expect(container.querySelector('.fixed.inset-0')).toBeNull()
    expect(document.querySelector('.fixed.inset-0')).toBeNull()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument()
    })
  })

  it('没有锚点时浮层不渲染，交给居中弹窗兜底', () => {
    usePlaylistDialogStore.setState({ dialog: { kind: 'add', paths: ['/music/a.mp3'] } })

    render(
      <>
        <PlaylistPickerPopover />
        <PlaylistDialogs />
      </>
    )

    // 居中弹窗接管（带全屏遮罩），浮层不出现
    const dialogs = screen.getAllByRole('dialog', { name: '添加到歌单' })
    expect(dialogs).toHaveLength(1)
    expect(document.querySelector('.fixed.inset-0')).not.toBeNull()
  })

  it('点击外部与按 Esc 都关闭浮层', () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)
    expect(screen.getByRole('dialog', { name: '添加到歌单' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    expect(screen.queryByRole('dialog', { name: '添加到歌单' })).toBeNull()
  })

  it('选择歌单后调用加入接口并关闭', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)

    fireEvent.click(await screen.findByRole('button', { name: /通勤/ }))

    await waitFor(() => {
      expect(mockApi.addSongsToPlaylist).toHaveBeenCalledWith('p1', ['/music/a.mp3'])
    })
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    })
  })
})
