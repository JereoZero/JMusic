import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '../../../test/utils'
import AddToPlaylistPanel from '../AddToPlaylistPanel'
import { usePlaylistStore } from '../../../stores/playlistStore'
import { useLibraryStore } from '../../../stores/libraryStore'

const { toastMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), { success: vi.fn() }),
}))

vi.mock('sonner', () => ({ toast: toastMock }))

const PLAYLIST = { id: 'p1', name: '通勤', song_count: 2, cover_path: null }

describe('AddToPlaylistPanel 反馈', () => {
  const addSongsToPlaylist = vi.fn()
  const batchToggleLike = vi.fn()

  beforeEach(() => {
    toastMock.mockReset()
    toastMock.success.mockReset()
    addSongsToPlaylist.mockReset()
    batchToggleLike.mockReset()
    useLibraryStore.setState({ likedPaths: new Set(), batchToggleLike })
    usePlaylistStore.setState({
      playlists: [PLAYLIST],
      isLoading: false,
      fetchPlaylists: vi.fn().mockResolvedValue(undefined),
      addSongsToPlaylist,
      createPlaylist: vi.fn(),
    })
  })

  it('重复添加到歌单（新增 0 首）不提示成功，如实说明已在歌单中', async () => {
    addSongsToPlaylist.mockResolvedValue(0)
    const onClose = vi.fn()
    render(<AddToPlaylistPanel paths={['/a.mp3', '/b.mp3']} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /通勤/ }))
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })
    expect(toastMock).toHaveBeenCalledWith('这些歌曲已在歌单「通勤」中', { duration: 1800 })
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it('部分重复时按实际新增数量提示', async () => {
    addSongsToPlaylist.mockResolvedValue(1)
    const onClose = vi.fn()
    render(<AddToPlaylistPanel paths={['/a.mp3', '/b.mp3']} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /通勤/ }))
    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('已添加 1 首到歌单「通勤」，1 首已在歌单中')
    })
    expect(onClose).toHaveBeenCalled()
  })

  it('全部已喜欢时不重复调用接口，提示已在「我喜欢」中', async () => {
    useLibraryStore.setState({ likedPaths: new Set(['/a.mp3']), batchToggleLike })
    const onClose = vi.fn()
    render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /我喜欢/ }))
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })
    expect(batchToggleLike).not.toHaveBeenCalled()
    expect(toastMock).toHaveBeenCalledWith('这些歌曲已在「我喜欢」中', { duration: 1800 })
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it('混合已喜欢时只为未喜欢歌曲反馈新增数量', async () => {
    useLibraryStore.setState({ likedPaths: new Set(['/a.mp3']), batchToggleLike })
    batchToggleLike.mockResolvedValue(undefined)
    const onClose = vi.fn()
    render(<AddToPlaylistPanel paths={['/a.mp3', '/b.mp3']} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /我喜欢/ }))
    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('已添加 1 首到「我喜欢」，1 首已喜欢')
    })
    expect(batchToggleLike).toHaveBeenCalledWith(['/a.mp3', '/b.mp3'], true, { silent: true })
    expect(onClose).toHaveBeenCalled()
  })
})

describe('AddToPlaylistPanel 歌单加载门控（S1-15）', () => {
  const fetchPlaylists = vi.fn()

  beforeEach(() => {
    fetchPlaylists.mockReset()
    fetchPlaylists.mockResolvedValue(undefined)
    usePlaylistStore.setState({
      playlists: [PLAYLIST],
      isLoading: false,
      hasLoaded: false,
      fetchPlaylists,
      addSongsToPlaylist: vi.fn(),
      createPlaylist: vi.fn(),
    })
  })

  it('hasLoaded 为 true 时打开及重开面板不再调用 fetchPlaylists', () => {
    usePlaylistStore.setState({ hasLoaded: true })
    const first = render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={vi.fn()} />)
    first.unmount()
    render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={vi.fn()} />)

    expect(fetchPlaylists).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument()
  })

  it('首次进入未加载会拉取；失败保持未加载时重开重试；成功后重开不再请求', async () => {
    const first = render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={vi.fn()} />)
    expect(fetchPlaylists).toHaveBeenCalledTimes(1)
    expect(usePlaylistStore.getState().hasLoaded).toBe(false)
    first.unmount()

    // 模拟首次失败后的再次打开：这次拉取成功并标记 hasLoaded
    fetchPlaylists.mockImplementationOnce(() => {
      usePlaylistStore.setState({ hasLoaded: true })
      return Promise.resolve()
    })
    const second = render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={vi.fn()} />)
    expect(fetchPlaylists).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(usePlaylistStore.getState().hasLoaded).toBe(true))
    second.unmount()

    render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={vi.fn()} />)
    expect(fetchPlaylists).toHaveBeenCalledTimes(2)
  })

  it('缓存清理（hasLoaded 置回 false）后当前面板自动重新拉取歌单', () => {
    usePlaylistStore.setState({ hasLoaded: true })
    render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={vi.fn()} />)
    expect(fetchPlaylists).not.toHaveBeenCalled()

    act(() => {
      usePlaylistStore.setState({ hasLoaded: false })
    })
    expect(fetchPlaylists).toHaveBeenCalledTimes(1)
  })
})
