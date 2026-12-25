import { describe, it, expect, vi, beforeEach } from 'vitest'
import api from '../../api'
import { usePlaylistStore } from '../playlistStore'

const unhideSpy = vi.fn().mockResolvedValue(0)

vi.mock('../../api', () => ({
  default: {
    getPlaylists: vi.fn().mockResolvedValue([]),
    addSongsToPlaylist: vi.fn(),
    removeSongsFromPlaylist: vi.fn(),
    removeSongFromPlaylist: vi.fn(),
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
