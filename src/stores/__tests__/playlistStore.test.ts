import { describe, it, expect, vi, beforeEach } from 'vitest'
import api from '../../api'
import { usePlaylistStore } from '../playlistStore'
import { InvokeTimeoutError } from '../../api/modules/types'

const unhideSpy = vi.fn().mockResolvedValue(0)

vi.mock('../../api', () => ({
  default: {
    getPlaylists: vi.fn().mockResolvedValue([]),
    addSongsToPlaylist: vi.fn(),
    removeSongsFromPlaylist: vi.fn(),
    removeSongFromPlaylist: vi.fn(),
    reorderPlaylists: vi.fn(),
    importPlaylistM3u: vi.fn(),
  },
}))

vi.mock('../libraryStore', () => ({
  useLibraryStore: { getState: () => ({ unhidePathsSilently: unhideSpy }) },
}))

const mkPaths = (n: number) => Array.from({ length: n }, (_, i) => `/music/song-${i}.mp3`)

describe('playlistStore 分片批量一致性（#208）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePlaylistStore.setState({ playlists: [], songsVersion: 0 })
  })

  it('add：第 2 片 reject 时，第 1/3 片成功结果提交本地，仅对成功路径取消隐藏，错误上抛', async () => {
    const paths = mkPaths(401) // 3 片：200 / 200 / 1
    const addMock = vi.mocked(api.addSongsToPlaylist)
    addMock
      .mockResolvedValueOnce(200)
      .mockRejectedValueOnce(new Error('batch2 down'))
      .mockResolvedValueOnce(1)

    const before = usePlaylistStore.getState().songsVersion
    await expect(usePlaylistStore.getState().addSongsToPlaylist('p1', paths)).rejects.toThrow(
      '成功 201 首'
    )

    // continue-through：第 3 片仍被尝试
    expect(addMock).toHaveBeenCalledTimes(3)
    expect(usePlaylistStore.getState().songsVersion).toBe(before + 1)
    expect(vi.mocked(api.getPlaylists)).toHaveBeenCalled()

    // 仅成功路径取消隐藏：第 1 片（0..199）+ 第 3 片（400），不含第 2 片
    expect(unhideSpy).toHaveBeenCalledTimes(1)
    const unhidePaths = unhideSpy.mock.calls[0][0] as string[]
    expect(unhidePaths).toHaveLength(201)
    expect(unhidePaths).toContain(paths[0])
    expect(unhidePaths).toContain(paths[400])
    expect(unhidePaths).not.toContain(paths[200])
  })

  it('remove：第 2 片 reject 时，第 1 片已删除结果提交本地，版本刷新，错误上抛', async () => {
    const paths = mkPaths(201) // 2 片：200 / 1
    const removeMock = vi.mocked(api.removeSongsFromPlaylist)
    removeMock.mockResolvedValueOnce(200).mockRejectedValueOnce(new Error('rm fail'))

    const before = usePlaylistStore.getState().songsVersion
    await expect(usePlaylistStore.getState().removeSongsFromPlaylist('p1', paths)).rejects.toThrow(
      '成功 200 首'
    )

    expect(removeMock).toHaveBeenCalledTimes(2)
    expect(usePlaylistStore.getState().songsVersion).toBe(before + 1)
    expect(vi.mocked(api.getPlaylists)).toHaveBeenCalled()
    // 移出歌单不触发取消隐藏
    expect(unhideSpy).not.toHaveBeenCalled()
  })

  it('add 全成功 201 首：分 2 片（200+1），版本仅 +1，取消隐藏覆盖全部路径，返回 201', async () => {
    const paths = mkPaths(201)
    const addMock = vi.mocked(api.addSongsToPlaylist)
    addMock.mockResolvedValueOnce(200).mockResolvedValueOnce(1)

    const before = usePlaylistStore.getState().songsVersion
    const added = await usePlaylistStore.getState().addSongsToPlaylist('p1', paths)

    expect(added).toBe(201)
    expect(addMock).toHaveBeenCalledTimes(2)
    expect(addMock).toHaveBeenNthCalledWith(1, 'p1', paths.slice(0, 200))
    expect(addMock).toHaveBeenNthCalledWith(2, 'p1', paths.slice(200))
    expect(usePlaylistStore.getState().songsVersion).toBe(before + 1)
    expect(unhideSpy).toHaveBeenCalledWith(paths)
  })

  it('空路径数组：不调用后端、不递增版本、不刷新歌单，返回 0', async () => {
    const addMock = vi.mocked(api.addSongsToPlaylist)
    const removeMock = vi.mocked(api.removeSongsFromPlaylist)
    const before = usePlaylistStore.getState().songsVersion

    await expect(usePlaylistStore.getState().addSongsToPlaylist('p1', [])).resolves.toBe(0)
    await expect(usePlaylistStore.getState().removeSongsFromPlaylist('p1', [])).resolves.toBe(0)

    expect(addMock).not.toHaveBeenCalled()
    expect(removeMock).not.toHaveBeenCalled()
    expect(vi.mocked(api.getPlaylists)).not.toHaveBeenCalled()
    expect(usePlaylistStore.getState().songsVersion).toBe(before)
  })

  it('少于 200 首单分片全成功：一次调用，版本 +1，返回全部数量', async () => {
    const paths = mkPaths(50)
    const addMock = vi.mocked(api.addSongsToPlaylist)
    addMock.mockResolvedValue(50)

    const before = usePlaylistStore.getState().songsVersion
    const added = await usePlaylistStore.getState().addSongsToPlaylist('p1', paths)

    expect(added).toBe(50)
    expect(addMock).toHaveBeenCalledTimes(1)
    expect(usePlaylistStore.getState().songsVersion).toBe(before + 1)
    expect(unhideSpy).toHaveBeenCalledWith(paths)
  })

  it('add 全部分片失败：不递增版本、不刷新歌单，错误如实上抛', async () => {
    const paths = mkPaths(1)
    const addMock = vi.mocked(api.addSongsToPlaylist)
    addMock.mockRejectedValue(new Error('offline'))

    const before = usePlaylistStore.getState().songsVersion
    await expect(usePlaylistStore.getState().addSongsToPlaylist('p1', paths)).rejects.toThrow(
      '成功 0 首'
    )

    expect(usePlaylistStore.getState().songsVersion).toBe(before)
    expect(vi.mocked(api.getPlaylists)).not.toHaveBeenCalled()
    expect(unhideSpy).not.toHaveBeenCalled()
  })
})

describe('playlistStore 歌单排序并发保护（#233）', () => {
  const mkPlaylists = (ids: string[]) =>
    ids.map((id) => ({ id, name: id, song_count: 0, cover_path: null }))
  const idsOf = () => usePlaylistStore.getState().playlists.map((p) => p.id)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.reorderPlaylists).mockReset()
    usePlaylistStore.setState({ playlists: mkPlaylists(['p1', 'p2', 'p3']) as never })
  })

  it('慢请求 A 失败时 B 已成功：不回滚覆盖 B 的新顺序，且写请求按调用顺序串行提交', async () => {
    let rejectA!: (error: Error) => void
    const reorderMock = vi.mocked(api.reorderPlaylists)
    reorderMock
      .mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            rejectA = reject
          })
      )
      .mockResolvedValueOnce(undefined)

    const callA = usePlaylistStore.getState().reorderPlaylists(['p2', 'p1', 'p3'])
    const callB = usePlaylistStore.getState().reorderPlaylists(['p3', 'p1', 'p2'])

    // 乐观更新立即采用最新一次拖拽顺序；B 的写请求要等 A 结束后才提交
    expect(idsOf()).toEqual(['p3', 'p1', 'p2'])
    expect(reorderMock).toHaveBeenCalledTimes(1)
    expect(reorderMock).toHaveBeenNthCalledWith(1, ['p2', 'p1', 'p3'])

    rejectA(new Error('A slow fail'))
    await expect(callA).rejects.toThrow('A slow fail')
    await expect(callB).resolves.toBeUndefined()

    expect(reorderMock).toHaveBeenCalledTimes(2)
    expect(reorderMock).toHaveBeenNthCalledWith(2, ['p3', 'p1', 'p2'])
    expect(idsOf()).toEqual(['p3', 'p1', 'p2'])
  })

  it('A、B 都失败：最新请求回滚到批开始前的初始顺序，而非已失败的 A 快照', async () => {
    const reorderMock = vi.mocked(api.reorderPlaylists)
    reorderMock
      .mockRejectedValueOnce(new Error('A fail'))
      .mockRejectedValueOnce(new Error('B fail'))

    const callA = usePlaylistStore.getState().reorderPlaylists(['p2', 'p1', 'p3'])
    const callB = usePlaylistStore.getState().reorderPlaylists(['p3', 'p1', 'p2'])

    await expect(callA).rejects.toThrow('A fail')
    await expect(callB).rejects.toThrow('B fail')
    expect(idsOf()).toEqual(['p1', 'p2', 'p3'])
  })

  it('A 成功、B 失败：最新请求回滚到 A 已确认的顺序', async () => {
    const reorderMock = vi.mocked(api.reorderPlaylists)
    reorderMock.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('B fail'))

    const callA = usePlaylistStore.getState().reorderPlaylists(['p2', 'p1', 'p3'])
    const callB = usePlaylistStore.getState().reorderPlaylists(['p3', 'p1', 'p2'])

    await expect(callA).resolves.toBeUndefined()
    await expect(callB).rejects.toThrow('B fail')
    expect(idsOf()).toEqual(['p2', 'p1', 'p3'])
  })

  it('单次失败回滚到原顺序', async () => {
    vi.mocked(api.reorderPlaylists).mockRejectedValueOnce(new Error('fail'))
    await expect(usePlaylistStore.getState().reorderPlaylists(['p3', 'p2', 'p1'])).rejects.toThrow(
      'fail'
    )
    expect(idsOf()).toEqual(['p1', 'p2', 'p3'])
  })
})

describe('playlistStore 并发请求与写超时处理（S5-14 / S5-10）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePlaylistStore.setState({
      playlists: [],
      isLoading: false,
      hasLoaded: false,
      songsVersion: 0,
    })
  })

  it('fetchPlaylists 并发调用复用同一在途 Promise，只发一次 IPC；完成后可再次刷新', async () => {
    let resolveFetch!: (value: unknown[]) => void
    const getPlaylistsMock = vi.mocked(api.getPlaylists)
    getPlaylistsMock.mockImplementationOnce(
      () =>
        new Promise<unknown[]>((resolve) => {
          resolveFetch = resolve
        }) as never
    )
    const p1 = usePlaylistStore.getState().fetchPlaylists()
    const p2 = usePlaylistStore.getState().fetchPlaylists()
    expect(p2).toBe(p1)
    expect(getPlaylistsMock).toHaveBeenCalledTimes(1)
    expect(usePlaylistStore.getState().isLoading).toBe(true)

    resolveFetch([{ id: 'p1', name: '歌单', song_count: 0, cover_path: null }])
    await p1
    expect(usePlaylistStore.getState().isLoading).toBe(false)
    expect(usePlaylistStore.getState().playlists).toHaveLength(1)

    getPlaylistsMock.mockResolvedValueOnce([])
    await usePlaylistStore.getState().fetchPlaylists()
    expect(getPlaylistsMock).toHaveBeenCalledTimes(2)
  })

  it('fetchPlaylists 成功后标记 hasLoaded；首次失败保持未加载以便下次重试', async () => {
    const getPlaylistsMock = vi.mocked(api.getPlaylists)
    getPlaylistsMock.mockResolvedValueOnce([])
    await usePlaylistStore.getState().fetchPlaylists()
    expect(usePlaylistStore.getState().hasLoaded).toBe(true)

    usePlaylistStore.setState({ hasLoaded: false })
    getPlaylistsMock.mockRejectedValueOnce(new Error('offline'))
    await usePlaylistStore.getState().fetchPlaylists()
    expect(usePlaylistStore.getState().hasLoaded).toBe(false)
    expect(usePlaylistStore.getState().isLoading).toBe(false)
  })

  it('force 刷新跳过旧在途请求并丢弃旧响应，写后不被旧状态覆盖', async () => {
    let resolveOld!: (value: unknown[]) => void
    let resolveNew!: (value: unknown[]) => void
    const getPlaylistsMock = vi.mocked(api.getPlaylists)
    getPlaylistsMock
      .mockImplementationOnce(
        () =>
          new Promise<unknown[]>((resolve) => {
            resolveOld = resolve
          }) as never
      )
      .mockImplementationOnce(
        () =>
          new Promise<unknown[]>((resolve) => {
            resolveNew = resolve
          }) as never
      )

    const oldTask = usePlaylistStore.getState().fetchPlaylists()
    const newTask = usePlaylistStore.getState().fetchPlaylists({ force: true })
    expect(getPlaylistsMock).toHaveBeenCalledTimes(2)

    resolveOld([{ id: 'stale', name: '旧快照', song_count: 0, cover_path: null }])
    await oldTask
    expect(usePlaylistStore.getState().playlists).toEqual([])

    resolveNew([{ id: 'fresh', name: '新快照', song_count: 1, cover_path: null }])
    await newTask
    expect(usePlaylistStore.getState().playlists.map((p) => p.id)).toEqual(['fresh'])
  })

  it('importPlaylistM3u 超时结果未知时刷新歌单真源并返回 null，而不是抛确定失败', async () => {
    const getPlaylistsMock = vi.mocked(api.getPlaylists)
    getPlaylistsMock.mockResolvedValueOnce([
      { id: 'p-new', name: '已导入歌单', song_count: 1, cover_path: null },
    ] as never)
    vi.mocked(api.importPlaylistM3u).mockRejectedValueOnce(
      new InvokeTimeoutError('import_playlist_m3u', 1_800_000, 'write')
    )

    await expect(usePlaylistStore.getState().importPlaylistM3u()).resolves.toBeNull()
    expect(getPlaylistsMock).toHaveBeenCalledTimes(1)
    expect(usePlaylistStore.getState().playlists.map((p) => p.id)).toEqual(['p-new'])
  })
})
