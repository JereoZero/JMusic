import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '../../test/utils'
import PlaylistsView from '../PlaylistsView'
import PlaylistDialogs from '../../components/PlaylistDialogs'
import PlaylistPickerPopover from '../../components/PlaylistPickerPopover'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { confirmDialog } from '../../stores/dialogStore'
import { useEntityNavStore } from '../../stores/entityNavStore'
import type { PlaylistSummary, Song } from '../../types'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getPlaylistSongs: vi.fn(),
    getPlaylistsForSong: vi.fn(),
    getPlaylists: vi.fn(),
    createPlaylist: vi.fn(),
    renamePlaylist: vi.fn(),
    setPlaylistCover: vi.fn(),
    deletePlaylist: vi.fn(),
    addSongsToPlaylist: vi.fn(),
    removeSongFromPlaylist: vi.fn(),
    removeSongsFromPlaylist: vi.fn(),
  },
}))

vi.mock('../../api', () => ({ default: mockApi }))

vi.mock('../../stores/dialogStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../stores/dialogStore')>()
  return { ...actual, confirmDialog: vi.fn() }
})

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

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
const S2 = makeSong('2', '七里香', '/music/2.mp3')

const PLAYLISTS: PlaylistSummary[] = [
  { id: 'p1', name: '通勤', song_count: 2, cover_path: S1.path },
  { id: 'p2', name: '夜跑', song_count: 0, cover_path: null },
]

const ANCHOR = { left: 400, top: 300, right: 432, bottom: 332 }

describe('PlaylistsView 与 PlaylistDialogs', () => {
  let mockSongs: Song[]

  beforeEach(() => {
    sessionStorage.clear()
    // 虚拟列表需要非零视口尺寸；setup 里的 ResizeObserver 是 vi.fn 实现会被恢复掉
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    mockSongs = [S1, S2]
    mockApi.getPlaylistSongs.mockImplementation(async () => mockSongs)
    mockApi.getPlaylists.mockResolvedValue(PLAYLISTS)
    mockApi.createPlaylist.mockImplementation(async (name: string) => ({
      id: `new-${name}`,
      name,
      song_count: 0,
      cover_path: null,
    }))
    mockApi.renamePlaylist.mockResolvedValue(undefined)
    mockApi.setPlaylistCover.mockResolvedValue(undefined)
    mockApi.deletePlaylist.mockImplementation(async (id: string) => {
      usePlaylistStore.setState((s) => ({
        playlists: s.playlists.filter((p) => p.id !== id),
      }))
    })
    mockApi.addSongsToPlaylist.mockResolvedValue(1)
    mockApi.removeSongFromPlaylist.mockImplementation(async (_id: string, path: string) => {
      mockSongs = mockSongs.filter((song) => song.path !== path)
      usePlaylistStore.setState((s) => ({
        playlists: s.playlists.map((p) =>
          p.id === 'p1' ? { ...p, song_count: Math.max(0, p.song_count - 1) } : p
        ),
      }))
    })
    mockApi.removeSongsFromPlaylist.mockImplementation(async (_id: string, paths: string[]) => {
      const set = new Set(paths)
      const before = mockSongs.length
      mockSongs = mockSongs.filter((song) => !set.has(song.path))
      return before - mockSongs.length
    })

    usePlaylistStore.setState({
      playlists: PLAYLISTS,
      isLoading: false,
      songsVersion: 0,
    })
    usePlaylistDialogStore.setState({ dialog: null })
    useLibraryStore.setState({
      songs: [S1, S2],
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      isLoading: false,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
  })

  it('展示歌单网格：名称、曲目数与数量', () => {
    render(<PlaylistsView />)

    expect(screen.getByRole('heading', { name: '歌单' })).toBeInTheDocument()
    expect(screen.getByText('2 个')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看歌单 通勤' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看歌单 夜跑' })).toBeInTheDocument()
    expect(screen.getByText('通勤')).toBeInTheDocument()
    expect(screen.getByText('2 首')).toBeInTheDocument()
    expect(screen.getByText('0 首')).toBeInTheDocument()
  })

  it('无歌单时显示空状态与新建入口', async () => {
    mockApi.getPlaylists.mockResolvedValue([])
    usePlaylistStore.setState({ playlists: [] })
    render(<PlaylistsView />)

    await waitFor(() => {
      expect(screen.getByText('暂无歌单')).toBeInTheDocument()
    })
  })

  it('通过对话框新建歌单并出现在列表中', async () => {
    render(
      <>
        <PlaylistsView />
        <PlaylistDialogs />
      </>
    )

    // 头部按钮（空状态未出现，只有头部一个「新建歌单」）
    fireEvent.click(screen.getAllByRole('button', { name: '新建歌单' })[0])
    const input = await screen.findByLabelText('歌单名称')
    fireEvent.change(input, { target: { value: '  学习  ' } })
    fireEvent.click(screen.getByRole('button', { name: '创建' }))

    await waitFor(() => {
      expect(mockApi.createPlaylist).toHaveBeenCalledWith('学习')
    })
    expect(screen.getByText('学习')).toBeInTheDocument()
    expect(screen.getByText('3 个')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  it('歌单详情顶栏与其他界面一致（搜索右侧无按钮），管理按钮位于信息头且不再显示拖动排序提示', async () => {
    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌单 通勤' }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '通勤' })).toBeInTheDocument()
    })

    // 搜索框所在容器（ml-auto 内的搜索 wrapper）右侧不再有其他操作按钮
    const search = screen.getByLabelText('在歌单内搜索歌曲')
    const searchWrap = search.parentElement as HTMLElement
    expect(searchWrap.nextElementSibling).toBeNull()
    expect(screen.getByRole('button', { name: '正在播放' })).toBeInTheDocument()

    // 导出 / 重命名 / 删除保留在歌单信息头操作区
    expect(screen.getByRole('button', { name: '导出歌单 通勤 为 M3U' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重命名歌单 通勤' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '删除歌单 通勤' })).toBeInTheDocument()
    expect(screen.queryByText('拖动歌曲可调整顺序')).toBeNull()
  })

  it('进入歌单详情：展示曲目、播放全部、单曲移除', async () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)

    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌单 通勤' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '通勤' })).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByText('晴天')).toBeInTheDocument()
    })
    expect(screen.getByText('七里香')).toBeInTheDocument()

    // 「播放全部」随机挑一首作为起点：Math.random=0.9 → 选第二首，不再固定播放排序第一首
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)
    fireEvent.click(screen.getByRole('button', { name: '随机选择起点播放歌单 通勤' }))
    expect(playSongSpy).toHaveBeenCalledWith(S2, [S1, S2], 'playlist', 'p1')
    randomSpy.mockRestore()

    // 单曲移除：乐观更新 + store 版本递增后重新拉取
    fireEvent.click(screen.getAllByRole('button', { name: '从歌单移除' })[0])
    await waitFor(() => {
      expect(mockApi.removeSongFromPlaylist).toHaveBeenCalledWith('p1', S1.path)
    })
    await waitFor(() => {
      expect(screen.queryByText('晴天')).toBeNull()
    })
    expect(screen.getByText('七里香')).toBeInTheDocument()
  })

  it('歌单详情点击专辑封面等同播放全部（随机起点播放当前歌单）', async () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0)

    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌单 通勤' }))
    await waitFor(() => {
      expect(screen.getByText('晴天')).toBeInTheDocument()
    })

    const coverButton = screen.getByRole('button', { name: '播放歌单 通勤（封面）' })
    expect(coverButton).toBeEnabled()
    fireEvent.click(coverButton)
    expect(playSongSpy).toHaveBeenCalledWith(S1, [S1, S2], 'playlist', 'p1')
    randomSpy.mockRestore()
  })

  it('歌单详情页内可搜索曲目，显示匹配数并区分无匹配空状态', async () => {
    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌单 通勤' }))
    await waitFor(() => {
      expect(screen.getByText('晴天')).toBeInTheDocument()
    })
    const input = screen.getByLabelText('在歌单内搜索歌曲')
    fireEvent.change(input, { target: { value: '七里' } })
    await waitFor(
      () => {
        expect(screen.getByText('匹配 1 首')).toBeInTheDocument()
      },
      { timeout: 1500 }
    )
    expect(screen.getByRole('button', { name: '把「七里香」加入歌单' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '把「晴天」加入歌单' })).toBeNull()

    fireEvent.change(input, { target: { value: '不存在的歌' } })
    await waitFor(
      () => {
        expect(screen.getByText('没有匹配的歌曲')).toBeInTheDocument()
      },
      { timeout: 1500 }
    )
    expect(screen.getByText('换个关键词试试')).toBeInTheDocument()
  })

  it('歌单详情按全局隐藏口径：隐藏歌曲不计入数量、不显示，也不进入播放队列', async () => {
    useLibraryStore.setState({ hiddenPaths: new Set([S2.path]) })
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0)

    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌单 通勤' }))

    await waitFor(() => {
      expect(screen.getByText('晴天')).toBeInTheDocument()
    })
    expect(screen.queryByText('七里香')).toBeNull()
    expect(screen.getByText('1 首')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '随机选择起点播放歌单 通勤' }))
    expect(playSongSpy).toHaveBeenCalledWith(S1, [S1], 'playlist', 'p1')
    randomSpy.mockRestore()
  })

  it('网格卡片没有播放按钮（与专辑卡一致：悬停只放大封面）', () => {
    render(<PlaylistsView />)

    // 网格里只有「查看歌单 X」这一个可点区域，没有「播放歌单 X」
    expect(screen.getByRole('button', { name: '查看歌单 通勤' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '播放歌单 通勤' })).toBeNull()
    expect(screen.queryByRole('button', { name: '播放歌单 夜跑' })).toBeNull()
  })

  it('删除歌单需确认，确认后从列表移除', async () => {
    vi.mocked(confirmDialog).mockResolvedValueOnce(true)

    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '删除歌单 夜跑' }))

    await waitFor(() => {
      expect(mockApi.deletePlaylist).toHaveBeenCalledWith('p2')
    })
    expect(screen.queryByRole('button', { name: '查看歌单 夜跑' })).toBeNull()
    expect(screen.getByText('1 个')).toBeInTheDocument()
  })

  it('歌单卡片右键可切换歌单封面：从歌单内选歌，支持恢复默认', async () => {
    render(
      <>
        <PlaylistsView />
        <PlaylistDialogs />
      </>
    )

    const card = screen.getByRole('button', { name: '查看歌单 通勤' }).closest('[data-playlist-id]')
    expect(card).not.toBeNull()
    fireEvent.contextMenu(card as HTMLElement, { clientX: 120, clientY: 80 })
    expect(screen.getByRole('menu', { name: '歌单操作' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /导出为 M3U/ })).toBeNull()

    fireEvent.click(screen.getByRole('menuitem', { name: /切换歌单封面/ }))
    expect(await screen.findByRole('dialog', { name: '切换歌单封面' })).toBeInTheDocument()

    const pick = await screen.findByRole('button', { name: '用「七里香」的封面作为歌单封面' })
    fireEvent.click(pick)
    await waitFor(() => {
      expect(mockApi.setPlaylistCover).toHaveBeenCalledWith('p1', S2.path)
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    // 再次右键选择恢复默认封面：传 null 让后端回退首曲
    mockApi.getPlaylists.mockResolvedValue(PLAYLISTS)
    fireEvent.contextMenu(card as HTMLElement, { clientX: 120, clientY: 80 })
    fireEvent.click(screen.getByRole('menuitem', { name: /切换歌单封面/ }))
    await screen.findByRole('dialog', { name: '切换歌单封面' })
    await screen.findByRole('button', { name: '用「七里香」的封面作为歌单封面' })
    fireEvent.click(screen.getByRole('button', { name: /恢复默认封面/ }))
    await waitFor(() => {
      expect(mockApi.setPlaylistCover).toHaveBeenLastCalledWith('p1', null)
    })
  })

  it('取消删除时不调用接口', async () => {
    vi.mocked(confirmDialog).mockResolvedValueOnce(false)

    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '删除歌单 夜跑' }))

    await waitFor(() => {
      expect(confirmDialog).toHaveBeenCalled()
    })
    expect(mockApi.deletePlaylist).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '查看歌单 夜跑' })).toBeInTheDocument()
  })

  it('详情页 Esc 返回列表；有模态框打开时让出优先级', async () => {
    render(
      <>
        <PlaylistsView />
        <PlaylistDialogs />
      </>
    )
    fireEvent.click(screen.getByRole('button', { name: '查看歌单 通勤' }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '通勤' })).toBeInTheDocument()
    })

    // 打开模态框（新建歌单对话框）后按 Esc：只关对话框，仍停留在详情
    usePlaylistDialogStore.setState({ dialog: { kind: 'create' } })
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    })
    expect(screen.getByRole('heading', { name: '通勤' })).toBeInTheDocument()

    // 等对话框退出动画结束（DOM 移除）后再按 Esc 才返回列表
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '歌单' })).toBeInTheDocument()
    })
  })
})

describe('歌单浮层 · 添加到歌单', () => {
  beforeEach(() => {
    sessionStorage.clear()
    mockApi.getPlaylists.mockResolvedValue(PLAYLISTS)
    mockApi.addSongsToPlaylist.mockResolvedValue(2)
    mockApi.createPlaylist.mockResolvedValue({
      id: 'new-id',
      name: '新歌单',
      song_count: 0,
      cover_path: null,
    })
    mockApi.getPlaylistSongs.mockResolvedValue([S1])
    usePlaylistStore.setState({ playlists: PLAYLISTS, isLoading: false, songsVersion: 0 })
    usePlaylistDialogStore.setState({ dialog: null })
    useLibraryStore.setState({
      songs: [S1, S2],
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      isLoading: false,
    })
  })

  it('选择已有歌单并加入歌曲', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: [S1.path, S2.path], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)

    expect(screen.getByRole('dialog', { name: '添加到歌单' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /通勤/ }))

    await waitFor(() => {
      expect(mockApi.addSongsToPlaylist).toHaveBeenCalledWith('p1', [S1.path, S2.path])
    })
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    })
  })

  it('在添加浮层中现场新建歌单并加入', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'add', paths: [S1.path], anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)

    fireEvent.click(await screen.findByRole('button', { name: '新建歌单' }))
    fireEvent.change(screen.getByLabelText('歌单名称'), { target: { value: '新歌单' } })
    fireEvent.click(screen.getByRole('button', { name: '新建并添加' }))

    await waitFor(() => {
      expect(mockApi.createPlaylist).toHaveBeenCalledWith('新歌单')
      expect(mockApi.addSongsToPlaylist).toHaveBeenCalledWith('new-id', [S1.path])
    })
    expect(usePlaylistDialogStore.getState().dialog).toBeNull()
  })

  it('向指定歌单添加歌曲：排除已在歌单的曲目并多选提交', async () => {
    usePlaylistDialogStore.setState({
      dialog: { kind: 'addSongs', playlistId: 'p1', playlistName: '通勤', anchor: ANCHOR },
    })
    render(<PlaylistPickerPopover />)

    await waitFor(() => {
      expect(screen.getByText('七里香')).toBeInTheDocument()
    })
    // 已在歌单中的「晴天」不列出
    expect(screen.queryByText('晴天')).toBeNull()

    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: '添加 (1)' }))

    await waitFor(() => {
      expect(mockApi.addSongsToPlaylist).toHaveBeenCalledWith('p1', [S2.path])
    })
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    })
  })

  it('对话框 Esc 关闭', async () => {
    usePlaylistDialogStore.setState({ dialog: { kind: 'create' } })
    render(<PlaylistDialogs />)
    expect(screen.getByRole('dialog', { name: '新建歌单' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    })
  })
})

describe('PlaylistsView · 行内跳转', () => {
  beforeEach(() => {
    sessionStorage.clear()
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    mockApi.getPlaylistSongs.mockImplementation(async () => [S1, S2])
    mockApi.getPlaylists.mockResolvedValue(PLAYLISTS)

    usePlaylistStore.setState({ playlists: PLAYLISTS, isLoading: false, songsVersion: 0 })
    usePlaylistDialogStore.setState({ dialog: null })
    useLibraryStore.setState({
      songs: [S1, S2],
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      isLoading: false,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    useEntityNavStore.setState({ request: null })
  })

  it('收到 Agent 的 playlist 导航请求 → 进入并停留在对应歌单详情', async () => {
    render(<PlaylistsView />)
    expect(screen.getByRole('heading', { name: '歌单' })).toBeInTheDocument()

    act(() => {
      useEntityNavStore.getState().navigate({ type: 'playlist', id: 'p1' })
    })

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '通勤' })).toBeInTheDocument()
    })
    expect(useEntityNavStore.getState().request).toBeNull()
    expect(screen.getByRole('button', { name: '随机选择起点播放歌单 通勤' })).toBeInTheDocument()
  })

  it('歌单详情里点专辑名 → 请求跳到专辑', async () => {
    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌单 通勤' }))

    const albumButtons = await screen.findAllByRole('button', { name: '查看专辑 叶惠美' })
    fireEvent.click(albumButtons[0])

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'album',
      key: '叶惠美\u0000周杰伦',
    })
  })

  it('歌单详情里点歌手名 → 请求跳到歌手', async () => {
    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌单 通勤' }))

    const artistButtons = await screen.findAllByRole('button', {
      name: '查看歌手 周杰伦 的全部歌曲',
    })
    fireEvent.click(artistButtons[0])

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: '周杰伦',
    })
  })
})

describe('PlaylistsView 正在播放定位歌单', () => {
  beforeEach(() => {
    sessionStorage.clear()
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    Element.prototype.scrollIntoView = vi.fn()
    mockApi.getPlaylists.mockResolvedValue(PLAYLISTS)
    usePlaylistStore.setState({ playlists: PLAYLISTS })
    useLibraryStore.setState({
      songs: [],
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      isLoading: false,
    })
  })

  it('点击「正在播放」定位到包含当前歌曲的歌单卡片并高亮', async () => {
    usePlayerStore.setState({ currentSong: S1, isPlaying: true })
    mockApi.getPlaylistsForSong.mockResolvedValue(['p1'])
    render(<PlaylistsView />)
    await waitFor(() => expect(screen.getByText('通勤')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '正在播放' }))
    await waitFor(() => expect(mockApi.getPlaylistsForSong).toHaveBeenCalledWith('/music/1.mp3'))
    await waitFor(() =>
      expect(document.querySelector('[data-playlist-id="p1"].song-locate-pulse')).not.toBeNull()
    )
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })

  it('当前歌曲不在任何歌单时不滚动', async () => {
    usePlayerStore.setState({ currentSong: S1, isPlaying: true })
    mockApi.getPlaylistsForSong.mockResolvedValue([])
    render(<PlaylistsView />)
    await waitFor(() => expect(screen.getByText('通勤')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '正在播放' }))
    await waitFor(() => expect(mockApi.getPlaylistsForSong).toHaveBeenCalled())
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
    expect(document.querySelector('.song-locate-pulse')).toBeNull()
  })
})
