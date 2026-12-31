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
      hasLoaded: true,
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
  })

  it('部分重复时按实际新增数量提示', async () => {
    addSongsToPlaylist.mockResolvedValue(1)
    const onClose = vi.fn()
    render(<AddToPlaylistPanel paths={['/a.mp3', '/b.mp3']} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /通勤/ }))
    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith('已添加 1 首到歌单「通勤」，1 首已在歌单中')
    })
    expect(onClose).toHaveBeenCalled()
  })

  it('来自专辑 / 歌手上下文时提示文案带上来源名称', async () => {
    addSongsToPlaylist.mockResolvedValue(2)
    const onClose = vi.fn()
    render(
      <AddToPlaylistPanel
        paths={['/a.mp3', '/b.mp3']}
        onClose={onClose}
        sourceLabel="专辑《黑马》"
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /通勤/ }))
    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith('已将专辑《黑马》的 2 首歌添加到歌单「通勤」')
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
  })

  it('混合已喜欢时只为未喜欢歌曲反馈新增数量', async () => {
    useLibraryStore.setState({ likedPaths: new Set(['/a.mp3']), batchToggleLike })
    batchToggleLike.mockImplementation(async (targets: string[]) => {
      const next = new Set(useLibraryStore.getState().likedPaths)
      targets.forEach((path) => next.add(path))
      useLibraryStore.setState({ likedPaths: next })
    })
    const onClose = vi.fn()
    render(<AddToPlaylistPanel paths={['/a.mp3', '/b.mp3']} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /我喜欢/ }))
    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith('已添加 1 首到「我喜欢」，1 首已喜欢')
    })
    expect(batchToggleLike).toHaveBeenCalledWith(['/b.mp3'], true, { silent: true })
    expect(onClose).toHaveBeenCalled()
  })

  it('加入「我喜欢」部分失败时不提示成功、不关闭面板，重试只补失败歌曲（S1-16）', async () => {
    useLibraryStore.setState({ likedPaths: new Set(), batchToggleLike })
    batchToggleLike
      .mockImplementationOnce(async (targets: string[]) => {
        useLibraryStore.setState({ likedPaths: new Set([targets[0]]) })
      })
      .mockImplementationOnce(async (targets: string[]) => {
        const next = new Set(useLibraryStore.getState().likedPaths)
        targets.forEach((path) => next.add(path))
        useLibraryStore.setState({ likedPaths: next })
      })
    const onClose = vi.fn()
    render(<AddToPlaylistPanel paths={['/a.mp3', '/b.mp3']} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /我喜欢/ }))

    expect(
      await screen.findByText('已添加 1 首到「我喜欢」，1 首添加失败，请重试')
    ).toBeInTheDocument()
    expect(toastMock).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(batchToggleLike).toHaveBeenNthCalledWith(1, ['/a.mp3', '/b.mp3'], true, { silent: true })

    fireEvent.click(screen.getByRole('button', { name: /我喜欢/ }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(batchToggleLike).toHaveBeenNthCalledWith(2, ['/b.mp3'], true, { silent: true })
    expect(toastMock).toHaveBeenCalledWith('已添加 1 首到「我喜欢」，1 首已喜欢')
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

  it('缓存清理（hasLoaded 置回 false）后当前面板自动重新拉取歌单', async () => {
    usePlaylistStore.setState({ hasLoaded: true })
    render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={vi.fn()} />)
    expect(fetchPlaylists).not.toHaveBeenCalled()

    act(() => {
      usePlaylistStore.setState({ hasLoaded: false })
    })
    expect(fetchPlaylists).toHaveBeenCalledTimes(1)
    await act(async () => {
      await Promise.resolve()
    })
    // 拉取未把 hasLoaded 置回时，面板应记为加载失败以允许重试
    expect(usePlaylistStore.getState().hasLoaded).toBe(false)
  })

  it('首次加载歌单失败显示失败态和重试，不显示误导性空态（S1-16）', async () => {
    usePlaylistStore.setState({ playlists: [], hasLoaded: false })
    fetchPlaylists.mockImplementationOnce(() => Promise.resolve())
    render(<AddToPlaylistPanel paths={['/a.mp3']} onClose={vi.fn()} />)
    expect(await screen.findByText('加载歌单失败')).toBeInTheDocument()
    expect(screen.queryByText('还没有歌单，先新建一个吧')).not.toBeInTheDocument()

    fetchPlaylists.mockImplementationOnce(() => {
      usePlaylistStore.setState({ playlists: [PLAYLIST], hasLoaded: true })
      return Promise.resolve()
    })
    fireEvent.click(screen.getByRole('button', { name: '重试加载歌单' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /通勤/ })).toBeInTheDocument())
    expect(fetchPlaylists).toHaveBeenCalledTimes(2)
  })

  it('新建歌单成功后加歌失败，保留已创建歌单且重试不重复创建（S1-16）', async () => {
    const createPlaylist = vi.fn().mockResolvedValue({
      id: 'new-1',
      name: '新歌单',
      song_count: 0,
      cover_path: null,
    })
    const addSongsToPlaylist = vi
      .fn()
      .mockRejectedValueOnce(new Error('加歌失败'))
      .mockResolvedValueOnce(2)
    usePlaylistStore.setState({
      playlists: [],
      hasLoaded: true,
      createPlaylist,
      addSongsToPlaylist,
    })
    const onClose = vi.fn()
    render(<AddToPlaylistPanel paths={['/a.mp3', '/b.mp3']} onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: /新建歌单/ }))
    fireEvent.change(screen.getByLabelText('歌单名称'), { target: { value: '新歌单' } })
    fireEvent.click(screen.getByRole('button', { name: '新建并添加' }))

    expect(await screen.findByText('歌单「新歌单」已创建，加歌失败')).toBeInTheDocument()
    expect(createPlaylist).toHaveBeenCalledTimes(1)
    expect(addSongsToPlaylist).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText('歌单名称')).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '重试添加' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(createPlaylist).toHaveBeenCalledTimes(1)
    expect(addSongsToPlaylist).toHaveBeenNthCalledWith(2, 'new-1', ['/a.mp3', '/b.mp3'])
    expect(toastMock).toHaveBeenCalledWith('已将 2 首添加到歌单「新歌单」')
  })
})
