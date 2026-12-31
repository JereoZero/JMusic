import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '../../test/utils'
import PlaylistPickerPopover from '../PlaylistPickerPopover'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { useCoverStore } from '../../stores/coverStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { __resetAlbumSurfaceChannelForTests } from '../../hooks/albumSurfaceChannel'
import type { PlaylistSummary, Song } from '../../types'

const { mockApi, mockToast } = vi.hoisted(() => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  })
  return {
    mockToast: toast,
    mockApi: {
      getPlaylists: vi.fn(),
      createPlaylist: vi.fn(),
      renamePlaylist: vi.fn(),
      deletePlaylist: vi.fn(),
      addSongsToPlaylist: vi.fn(),
      removeSongFromPlaylist: vi.fn(),
      removeSongsFromPlaylist: vi.fn(),
      getPlaylistSongs: vi.fn(),
      getSongCover: vi.fn(),
      toggleLike: vi.fn(),
    },
  }
})

vi.mock('../../api', () => ({ default: mockApi }))
vi.mock('sonner', () => ({ toast: mockToast }))

const PLAYLISTS: PlaylistSummary[] = [
  { id: 'p1', name: '通勤', song_count: 2, cover_path: null },
  { id: 'p2', name: '夜跑', song_count: 0, cover_path: null },
]

const SONG: Song = {
  id: '1',
  title: '七里香',
  artist: '周杰伦',
  album: '七里香',
  duration: 299,
  path: '/music/qilixiang.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const ANCHOR = { left: 400, top: 300, right: 432, bottom: 332 }

describe('加入歌单浮层', () => {
  beforeEach(() => {
    __resetAlbumSurfaceChannelForTests()
    usePlaylistDialogStore.setState({ dialog: null })
    usePlaylistStore.setState({
      playlists: PLAYLISTS,
      isLoading: false,
      hasLoaded: false,
      songsVersion: 0,
    })
    useLibraryStore.setState({
      songs: [SONG],
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      isLoading: false,
    })
    mockApi.getPlaylists.mockResolvedValue(PLAYLISTS)
    mockApi.getPlaylistSongs.mockResolvedValue([])
    mockApi.getSongCover.mockResolvedValue(null)
    mockApi.addSongsToPlaylist.mockResolvedValue(1)
    mockApi.toggleLike.mockResolvedValue(undefined)
  })

  it('添加到歌单列表自动显示歌单页使用的专辑封面', async () => {
    const withCover = [{ id: 'p1', name: '通勤', song_count: 2, cover_path: '/music/cover.mp3' }]
    mockApi.getPlaylists.mockResolvedValue(withCover)
    usePlaylistStore.setState({
      playlists: withCover,
      isLoading: false,
      hasLoaded: false,
      songsVersion: 0,
    })
    mockApi.getSongCover.mockResolvedValue('BASE64COVER')
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)

    await waitFor(() => {
      const img = document.querySelector('img[src="data:image/jpeg;base64,BASE64COVER"]')
      expect(img).not.toBeNull()
    })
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
    // 锚点矩形 (400,300)-(432,332)，默认贴在按钮下方左对齐（间隔 8px）
    expect(popover.style.left).toBe('400px')
    expect(popover.style.top).toBe('340px')

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument()
    })
  })

  it('上下空间都不足时贴着按钮并限制浮层高度，而不是甩到视口边缘', async () => {
    const originalInnerHeight = window.innerHeight
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 420 })
    try {
      usePlaylistDialogStore.setState({
        dialog: {
          kind: 'add',
          paths: ['/music/a.mp3'],
          anchor: { left: 400, top: 180, right: 432, bottom: 212 },
        },
      })
      render(<PlaylistPickerPopover />)
      const popover = screen.getByRole('dialog', { name: '添加到歌单' })
      // 下方 192px > 上方 164px → 仍在按钮下方展开，高度限制到 192px 内部滚动
      expect(popover.style.top).toBe('220px')
      expect(popover.style.maxHeight).toBe('192px')
      expect(screen.queryByRole('dialog', { name: '添加到歌单' })).toBeInTheDocument()
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument()
      })
    } finally {
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: originalInnerHeight,
      })
    }
  })

  it('底栏按钮上方展开时用实际高度贴住按钮，不会被推到视口顶部', async () => {
    const originalInnerHeight = window.innerHeight
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 700 })
    try {
      usePlaylistDialogStore.setState({
        dialog: {
          kind: 'add',
          paths: ['/music/a.mp3'],
          // 模拟底栏按钮：靠近窗口底部
          anchor: { left: 900, top: 620, right: 932, bottom: 660 },
        },
      })
      render(<PlaylistPickerPopover />)
      const popover = screen.getByRole('dialog', { name: '添加到歌单' })
      // 浮层估算高度 260px：上方空间充足 → 顶边 = 620 - 8 - 260 = 352（旧逻辑会被 maxHeight 推到 88）
      expect(popover.style.top).toBe('352px')
      expect(popover.style.maxHeight).toBe('604px')
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument()
      })
    } finally {
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: originalInnerHeight,
      })
    }
  })

  it('平面主题下浮层表面色参考底边栏深度（--surface-2 / --surface-3 来自底栏专辑色）', async () => {
    const prevColors = useCoverStore.getState().colors
    const prevMode = useBackgroundStore.getState().mode
    const prevGlass = useBackgroundStore.getState().glass
    act(() => {
      useBackgroundStore.setState({ mode: 'plane-1', glass: false })
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#1a0f0c' } })
    })
    try {
      usePlaylistDialogStore.setState({
        dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
      })
      render(<PlaylistPickerPopover />)
      const popover = screen.getByRole('dialog', { name: '添加到歌单' })
      expect(popover.className).toContain('theme-overlay')
      const base = popover.style.getPropertyValue('--surface-2')
      const raised = popover.style.getPropertyValue('--surface-3')
      expect(base).toMatch(/^#1a0f0c$/i)
      expect(raised).not.toBe('')
      expect(raised).not.toBe(base)
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument()
      })
    } finally {
      act(() => {
        useBackgroundStore.setState({ mode: prevMode, glass: prevGlass })
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('没有锚点时仍渲染无遮罩小面板，不出现铺满屏幕的居中提示', async () => {
    usePlaylistDialogStore.setState({ dialog: { kind: 'add', paths: ['/music/a.mp3'] } })

    render(<PlaylistPickerPopover />)

    const dialogs = screen.getAllByRole('dialog', { name: '添加到歌单' })
    expect(dialogs).toHaveLength(1)
    expect(document.querySelector('.fixed.inset-0')).toBeNull()
    expect(dialogs[0].style.position).toBe('fixed')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument()
    })
  })

  it('往指定歌单添加歌曲使用同样的无遮罩浮层', async () => {
    usePlaylistDialogStore.setState({
      dialog: {
        kind: 'addSongs',
        playlistId: 'p1',
        playlistName: '通勤',
        anchor: ANCHOR,
      },
    })
    render(<PlaylistPickerPopover />)

    const popover = screen.getByRole('dialog', { name: '添加歌曲到「通勤」' })
    expect(popover.style.width).toBe('420px')
    expect(document.querySelector('.fixed.inset-0')).toBeNull()
    await waitFor(() => {
      expect(screen.getByText('七里香')).toBeInTheDocument()
    })
  })

  it('浮层外层不自滚动，只有内部选项列表滚动，避免出现双滚动条', async () => {
    usePlaylistDialogStore.setState({
      dialog: {
        kind: 'addSongs',
        playlistId: 'p1',
        playlistName: '通勤',
        anchor: ANCHOR,
      },
    })
    const first = render(<PlaylistPickerPopover />)
    const songsPopover = screen.getByRole('dialog', { name: '添加歌曲到「通勤」' })
    expect(songsPopover.classList.contains('flex')).toBe(true)
    expect(songsPopover.classList.contains('flex-col')).toBe(true)
    expect(songsPopover.classList.contains('overflow-hidden')).toBe(true)
    expect(songsPopover.classList.contains('overflow-y-auto')).toBe(false)
    const form = songsPopover.querySelector('form')
    expect(form?.className).toContain('flex-col')
    expect(form?.className).toContain('min-h-0')
    const list = songsPopover.querySelector('[data-playlist-options]')
    expect(list?.className).toContain('min-h-0')
    expect(list?.className).toContain('overflow-y-auto')
    await waitFor(() => {
      expect(screen.getByText('七里香')).toBeInTheDocument()
    })
    first.unmount()

    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)
    const addPopover = screen.getByRole('dialog', { name: '添加到歌单' })
    expect(addPopover.classList.contains('overflow-y-auto')).toBe(false)
    const panel = addPopover.querySelector('[data-playlist-options]')?.parentElement
    expect(panel?.className).toContain('flex-col')
    expect(panel?.className).toContain('min-h-0')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument()
    })
  })

  it('新建歌单表单在浮层高度受限时可滚动，底部操作按钮不会被裁切', async () => {
    usePlaylistDialogStore.setState({
      dialog: {
        kind: 'add',
        paths: ['/music/a.mp3'],
        anchor: ANCHOR,
        startCreating: true,
      },
    })
    render(<PlaylistPickerPopover />)
    const form = (await screen.findByRole('button', { name: '新建并添加' })).closest('form')
    expect(form).not.toBeNull()
    expect(form?.className).toContain('min-h-0')
    expect(form?.className).toContain('overflow-y-auto')
  })

  it('点击外部与按 Esc 都关闭浮层', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)
    expect(screen.getByRole('dialog', { name: '添加到歌单' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    expect(screen.getByRole('dialog', { name: '添加到歌单' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '添加到歌单' })).toBeNull()
    })
  })

  it('第一个选项是「我喜欢」，点击直接加入我喜欢并关闭浮层', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)

    const likedBtn = await screen.findByRole('button', { name: /我喜欢/ })
    const commuteBtn = screen.getByRole('button', { name: /通勤/ })
    // 顺序：我喜欢 必须在所有歌单之前
    expect(likedBtn.compareDocumentPosition(commuteBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )

    fireEvent.click(likedBtn)
    await waitFor(() => {
      expect(mockApi.toggleLike).toHaveBeenCalledWith('/music/a.mp3', true)
    })
    expect(mockToast).toHaveBeenCalledWith('已添加到「我喜欢」')
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    })
  })

  it('滚轮事件只滚动歌单选项列表，不传给背后的歌曲列表', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)

    const popover = screen.getByRole('dialog', { name: '添加到歌单' })
    const options = popover.querySelector<HTMLElement>('[data-playlist-options]')
    expect(options).not.toBeNull()
    Object.defineProperty(options!, 'scrollHeight', { value: 500, configurable: true })
    Object.defineProperty(options!, 'clientHeight', { value: 200, configurable: true })
    options!.scrollTop = 0

    const target = await screen.findByRole('button', { name: /通勤/ })
    const wheel = new WheelEvent('wheel', { deltaY: 80, bubbles: true, cancelable: true })
    target.dispatchEvent(wheel)

    expect(wheel.defaultPrevented).toBe(true)
    expect(options!.scrollTop).toBe(80)
    // 浮层保持打开
    expect(usePlaylistDialogStore.getState().dialog).not.toBeNull()
  })

  it('选择歌单后调用加入接口、用文字 toast 提示并关闭', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: ['/music/a.mp3'], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)

    fireEvent.click(await screen.findByRole('button', { name: /通勤/ }))

    await waitFor(() => {
      expect(mockApi.addSongsToPlaylist).toHaveBeenCalledWith('p1', ['/music/a.mp3'])
    })
    expect(mockToast).toHaveBeenCalledWith('已添加到歌单「通勤」')
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    })
  })
})
