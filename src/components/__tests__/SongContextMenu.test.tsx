import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import SongList from '../SongList'
import SongContextMenu from '../SongContextMenu'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { useCoverStore } from '../../stores/coverStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { __resetAlbumSurfaceChannelForTests } from '../../hooks/albumSurfaceChannel'
import { AURA_VERSION_LABEL } from '../../editions/aura/devVersion'
import { toast } from 'sonner'
import type { Song } from '../../types'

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
vi.mock('../../utils/miniMenuActions', () => miniMenuActionsMock)

// 封面请求走 Tauri IPC，与菜单逻辑无关：桩掉以隔离异步噪音
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

const SONGS: Song[] = Array.from({ length: 5 }, (_, i) => ({
  id: `id-${i}`,
  title: `歌曲 ${i}`,
  artist: '歌手',
  album: '专辑',
  duration: 180,
  path: `/music/song-${i}.mp3`,
  created_at: '2026-01-01T00:00:00Z',
}))

function renderList() {
  // jsdom 不做布局，offsetHeight 恒为 0；虚拟列表需要非零视口才渲染行
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

  return render(
    <>
      <SongList
        songs={SONGS}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
      <SongContextMenu />
    </>
  )
}

function rowOf(title: string): HTMLElement {
  const row = screen.getByText(title).closest('.song-item')
  if (!row) throw new Error(`未找到「${title}」所在行`)
  return row as HTMLElement
}

describe('歌曲加入歌单入口', () => {
  beforeEach(() => {
    // setup.ts 的 ResizeObserver 是 vi.fn 实现，会被 afterEach 的 restoreAllMocks 清掉；
    // 虚拟列表需要稳定的类实现
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    useSongMenuStore.setState({ menu: null })
    usePlaylistDialogStore.setState({ dialog: null })
    useCoverStore.setState({
      path: null,
      cover: null,
      colors: { lyrics: null, playerBar: null, main: null, sidebar: null, accent: null },
      colorsPath: null,
      isLoading: false,
    })
    __resetAlbumSurfaceChannelForTests()
    toastMock.mockClear()
  })

  it('右键「下一首播放」与「加入播放队列」给出文字提示', () => {
    renderList()

    fireEvent.contextMenu(rowOf('歌曲 1'), { clientX: 100, clientY: 100 })
    fireEvent.click(screen.getByRole('menuitem', { name: '下一首播放' }))
    expect(toast).toHaveBeenCalledWith('已设为下一首播放：歌曲 1 - 歌手')

    fireEvent.contextMenu(rowOf('歌曲 2'), { clientX: 100, clientY: 100 })
    fireEvent.click(screen.getByRole('menuitem', { name: '加入播放队列' }))
    expect(toast).toHaveBeenCalledWith('已添加到播放队列：歌曲 2 - 歌手')
  })

  it('行内按钮：只把这一首加入歌单', () => {
    renderList()

    fireEvent.click(screen.getByRole('button', { name: '把「歌曲 1」加入歌单' }))

    expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
      kind: 'add',
      paths: ['/music/song-1.mp3'],
    })
    // 行内按钮必须带上锚点，浮层才能贴着按钮弹出
    expect(usePlaylistDialogStore.getState().dialog).toHaveProperty('anchor')
  })

  it('右键单行：菜单里的「加入歌单」作用于被右键的那一首', () => {
    renderList()

    fireEvent.contextMenu(rowOf('歌曲 2'), { clientX: 120, clientY: 140 })
    expect(screen.getByRole('menu', { name: '歌曲操作' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('menuitem', { name: '加入歌单…' }))

    expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
      kind: 'add',
      paths: ['/music/song-2.mp3'],
    })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('右键「加入歌单」浮层锚定被点击的菜单项而不是整个菜单矩形', () => {
    renderList()
    fireEvent.contextMenu(rowOf('歌曲 2'), { clientX: 120, clientY: 140 })
    const menu = screen.getByRole('menu', { name: '歌曲操作' })
    const item = screen.getByRole('menuitem', { name: '加入歌单…' })
    vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({
      left: 120,
      top: 140,
      right: 328,
      bottom: 420,
      width: 208,
      height: 280,
      x: 120,
      y: 140,
      toJSON: () => ({}),
    } as DOMRect)
    vi.spyOn(item, 'getBoundingClientRect').mockReturnValue({
      left: 128,
      top: 236,
      right: 320,
      bottom: 272,
      width: 192,
      height: 36,
      x: 128,
      y: 236,
      toJSON: () => ({}),
    } as DOMRect)

    fireEvent.click(item)

    expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
      kind: 'add',
      paths: ['/music/song-2.mp3'],
      anchor: { left: 128, top: 236, right: 320, bottom: 272 },
    })
  })

  it('多选后右键：菜单操作作用于整个选区', () => {
    renderList()

    fireEvent.click(rowOf('歌曲 0'), { metaKey: true })
    fireEvent.click(rowOf('歌曲 3'), { metaKey: true })
    fireEvent.contextMenu(rowOf('歌曲 3'), { clientX: 100, clientY: 100 })

    const item = screen.getByRole('menuitem', { name: '加入歌单…（2 首）' })
    fireEvent.click(item)

    expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
      kind: 'add',
      paths: ['/music/song-0.mp3', '/music/song-3.mp3'],
    })
  })

  it('多选右键同时提供 喜欢/取消喜欢、隐藏/恢复 等完整操作', () => {
    const batchLike = vi.fn().mockResolvedValue(undefined)
    const batchHide = vi.fn().mockResolvedValue(undefined)
    const prevLike = useLibraryStore.getState().batchToggleLike
    const prevHide = useLibraryStore.getState().batchToggleHidden
    useLibraryStore.setState({ batchToggleLike: batchLike, batchToggleHidden: batchHide })
    renderList()

    fireEvent.click(rowOf('歌曲 0'), { metaKey: true })
    fireEvent.click(rowOf('歌曲 1'), { metaKey: true })
    fireEvent.contextMenu(rowOf('歌曲 0'), { clientX: 100, clientY: 100 })

    expect(screen.getByRole('menuitem', { name: '喜欢（2 首）' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '取消喜欢（2 首）' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '隐藏（2 首）' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '恢复（2 首）' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('menuitem', { name: '取消喜欢（2 首）' }))
    expect(batchLike).toHaveBeenCalledWith(['/music/song-0.mp3', '/music/song-1.mp3'], false)
    useLibraryStore.setState({ batchToggleLike: prevLike, batchToggleHidden: prevHide })
  })

  it('平面主题下菜单表面变量与底边栏同源（跟随当前专辑色）', () => {
    const prevMode = useBackgroundStore.getState().mode
    const prevGlass = useBackgroundStore.getState().glass
    act(() => {
      useBackgroundStore.setState({ mode: 'plane-1', glass: false })
    })
    try {
      useCoverStore.setState({
        path: '/music/song-0.mp3',
        colorsPath: '/music/song-0.mp3',
        colors: {
          lyrics: null,
          playerBar: '#231712',
          main: '#2d1d17',
          sidebar: '#281914',
          accent: null,
        },
      })
      renderList()

      fireEvent.contextMenu(rowOf('歌曲 1'), { clientX: 80, clientY: 90 })
      const menu = screen.getByRole('menu', { name: '歌曲操作' })
      expect(menu.className).toContain('theme-overlay')
      expect(menu.style.getPropertyValue('--surface-2')).toBe('#231712')
      expect(menu.style.getPropertyValue('--surface-3')).not.toBe('')
    } finally {
      act(() => {
        useBackgroundStore.setState({ mode: prevMode, glass: prevGlass })
      })
    }
  })

  it('渐变 / 模糊主题下菜单不再写死平面内联色，交给全局主题表面变量', () => {
    renderList()
    fireEvent.contextMenu(rowOf('歌曲 1'), { clientX: 80, clientY: 90 })
    const menu = screen.getByRole('menu', { name: '歌曲操作' })
    expect(menu.className).toContain('theme-overlay')
    expect(menu.style.getPropertyValue('--surface-2')).toBe('')
  })

  it('Esc 关闭菜单且不误触发播放', () => {
    const onPlay = vi.fn()
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    render(
      <>
        <SongList
          songs={SONGS}
          currentSongPath={null}
          likedPaths={new Set()}
          hiddenPaths={new Set()}
          onPlay={onPlay}
          onToggleLike={vi.fn()}
          onToggleHidden={vi.fn()}
        />
        <SongContextMenu />
      </>
    )

    fireEvent.contextMenu(rowOf('歌曲 0'), { clientX: 10, clientY: 10 })
    expect(screen.getByRole('menu')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(screen.queryByRole('menu')).toBeNull()
    expect(onPlay).not.toHaveBeenCalled()
    expect(usePlaylistDialogStore.getState().dialog).toBeNull()
  })

  it('右键菜单不再包含复制歌名-歌手与复制文件路径', () => {
    renderList()
    fireEvent.contextMenu(rowOf('歌曲 1'), { clientX: 80, clientY: 90 })
    expect(screen.getByRole('menu', { name: '歌曲操作' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /复制歌名/ })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /复制文件路径/ })).toBeNull()
  })

  it('隐藏页右键菜单只保留「恢复」，多选时附带首数并批量取消隐藏', () => {
    const batchToggleHidden = vi.fn().mockResolvedValue(undefined)
    const prevHidden = useLibraryStore.getState().batchToggleHidden
    useLibraryStore.setState({ batchToggleHidden })
    try {
      useSongMenuStore.setState({
        menu: {
          songs: [SONGS[0], SONGS[1]],
          x: 20,
          y: 30,
          restoreOnly: true,
        },
      })
      render(<SongContextMenu />)
      const items = screen.getAllByRole('menuitem')
      expect(items.map((el) => el.textContent)).toEqual(['恢复（2 首）'])
      fireEvent.click(items[0])
      expect(batchToggleHidden).toHaveBeenCalledWith(
        ['/music/song-0.mp3', '/music/song-1.mp3'],
        false
      )
      expect(useSongMenuStore.getState().menu).toBeNull()
    } finally {
      useLibraryStore.setState({ batchToggleHidden: prevHidden })
    }
  })

  it('mini 兜底菜单：显示歌词置顶、播放列表第二、返回主界面置底并带分割线，按状态显示文案', () => {
    const onToggleMiniLyrics = vi.fn()
    usePlaylistDialogStore.setState({ dialog: null })
    useSongMenuStore.setState({
      menu: {
        songs: [SONGS[0]],
        x: 10,
        y: 10,
        onBackToMain: vi.fn(),
        onMinimize: vi.fn(),
        onShowMiniQueue: vi.fn(),
        onToggleMiniLyrics,
        miniLyricsOpen: true,
      },
    })
    render(<SongContextMenu />)
    expect(screen.getByRole('menu', { name: 'mini 播放器操作' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /隐藏|恢复/ })).toBeNull()
    const menuItems = screen.getAllByRole('menuitem').map((el) => el.textContent)
    expect(menuItems).toEqual(['关闭歌词', '显示播放列表', '加入歌单', '最小化', '返回主界面'])
    expect(screen.queryByRole('menuitem', { name: /在访达中显示|在资源管理器中显示/ })).toBeNull()
    expect(screen.getAllByRole('separator').length).toBeGreaterThan(0)
    const toggle = screen.getByRole('menuitem', { name: '关闭歌词' })
    fireEvent.click(toggle)
    expect(onToggleMiniLyrics).toHaveBeenCalledTimes(1)
  })

  it('Aura mini 兜底菜单：两级结构，无最小化 / 返回主界面 / 版本信息，已收藏时勾选禁用', async () => {
    usePlaylistDialogStore.setState({ dialog: null })
    usePlaylistStore.setState({
      playlists: [{ id: 'pl-1', name: '通勤', song_count: 2, cover_path: null }],
      fetchPlaylists: vi.fn(async () => {}),
    })
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })
    useSongMenuStore.setState({
      menu: {
        songs: [SONGS[0]],
        x: 10,
        y: 10,
        onShowMiniQueue: vi.fn(),
        onToggleMiniLyrics: vi.fn(),
        miniLyricsOpen: false,
        miniVariant: 'compact',
        miniVersionLabel: AURA_VERSION_LABEL,
      },
    })
    render(<SongContextMenu />)

    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '显示小窗歌词',
      '显示播放列表',
      '切换歌单',
      '加入歌单',
      '设置',
    ])
    expect(screen.queryByRole('menuitem', { name: '最小化' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: '返回主界面' })).toBeNull()
    expect(screen.queryByText(AURA_VERSION_LABEL)).toBeNull()

    const switchRow = screen.getByRole('menuitem', { name: '切换歌单' })
    fireEvent.click(switchRow)
    expect(screen.getByRole('menu', { name: '切换歌单' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '我喜欢' }))
    expect(miniMenuActionsMock.switchMiniPlaylist).toHaveBeenCalledWith({ kind: 'liked' })

    await act(async () => {
      useSongMenuStore.setState({
        menu: {
          songs: [SONGS[0]],
          x: 10,
          y: 10,
          onShowMiniQueue: vi.fn(),
          onToggleMiniLyrics: vi.fn(),
          miniVariant: 'compact',
        },
      })
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: '设置' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '选择文件夹' }))
    expect(miniMenuActionsMock.selectMiniMusicFolder).toHaveBeenCalledTimes(1)
  })
})
