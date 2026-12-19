import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../test/utils'
import PlaylistsView from '../PlaylistsView'
import PlaylistDialogs from '../../components/PlaylistDialogs'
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

    fireEvent.click(screen.getByRole('button', { name: '播放歌单 通勤' }))
    expect(playSongSpy).toHaveBeenCalledWith(S1, [S1, S2], 'playlist')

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

  it('网格播放按钮：拉取曲目后以 playlist 队列播放', async () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)

    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '播放歌单 通勤' }))

    await waitFor(() => {
      expect(playSongSpy).toHaveBeenCalledWith(S1, [S1, S2], 'playlist')
    })
  })

  it('空歌单点击播放仅提示，不调用播放', async () => {
    mockSongs = []
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)

    render(<PlaylistsView />)
    fireEvent.click(screen.getByRole('button', { name: '播放歌单 夜跑' }))

    await waitFor(() => {
      expect(mockApi.getPlaylistSongs).toHaveBeenCalledWith('p2')
    })
    expect(playSongSpy).not.toHaveBeenCalled()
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

describe('PlaylistDialogs 添加到歌单', () => {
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
    usePlaylistDialogStore.setState({ dialog: { kind: 'add', paths: [S1.path, S2.path] } })
    render(<PlaylistDialogs />)

    expect(screen.getByRole('dialog', { name: '添加到歌单' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /通勤/ }))

    await waitFor(() => {
      expect(mockApi.addSongsToPlaylist).toHaveBeenCalledWith('p1', [S1.path, S2.path])
    })
    await waitFor(() => {
      expect(usePlaylistDialogStore.getState().dialog).toBeNull()
    })
  })

  it('在添加对话框中现场新建歌单并加入', async () => {
    usePlaylistDialogStore.setState({ dialog: { kind: 'add', paths: [S1.path] } })
    render(<PlaylistDialogs />)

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
      dialog: { kind: 'addSongs', playlistId: 'p1', playlistName: '通勤' },
    })
    render(<PlaylistDialogs />)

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
