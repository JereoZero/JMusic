import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { createSonnerMock } from '../../test/tauriMocks'
import { toast } from 'sonner'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { confirmDialog } from '../../stores/dialogStore'
import type { PlaylistSummary, Song } from '../../types'
import { usePlaylistsContextMenu } from '../usePlaylistsContextMenu'

const { mockApi } = vi.hoisted(() => ({
  mockApi: { getPlaylistSongs: vi.fn() },
}))

vi.mock('../../api', () => ({ default: mockApi }))

vi.mock('../../stores/dialogStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../stores/dialogStore')>()
  return { ...actual, confirmDialog: vi.fn() }
})

vi.mock('sonner', () => createSonnerMock())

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

function setup() {
  const movePlaylistBy = vi.fn().mockResolvedValue(undefined)
  const { result } = renderHook(() =>
    usePlaylistsContextMenu({
      playlists: PLAYLISTS,
      movePlaylistBy,
    })
  )
  return { result, movePlaylistBy }
}

describe('usePlaylistsContextMenu', () => {
  beforeEach(() => {
    mockApi.getPlaylistSongs.mockReset()
    vi.mocked(toast).mockClear()
    vi.mocked(confirmDialog).mockReset()

    usePlaylistStore.setState({ playlists: PLAYLISTS })
    useLibraryStore.setState({ hiddenPaths: new Set([S2.path]) })
  })

  it('卡片右键打开菜单记录目标与坐标；关闭菜单清空状态', () => {
    const { result } = setup()

    act(() => result.current.handleCardContextMenu(PLAYLISTS[0], 120, 80))
    expect(result.current.contextMenu).toEqual({ playlist: PLAYLISTS[0], x: 120, y: 80 })
    expect(result.current.contextMenuPlaylistIndex).toBe(0)

    act(() => result.current.handleCardContextMenu(PLAYLISTS[1], 200, 160))
    expect(result.current.contextMenuPlaylistIndex).toBe(1)

    act(() => result.current.closeContextMenu())
    expect(result.current.contextMenu).toBeNull()
    expect(result.current.contextMenuPlaylistIndex).toBe(-1)
  })

  it('切换封面 / 重命名分别唤起对应对话框', () => {
    const openCoverSpy = vi.spyOn(usePlaylistDialogStore.getState(), 'openCover')
    const openRenameSpy = vi.spyOn(usePlaylistDialogStore.getState(), 'openRename')
    const { result } = setup()

    act(() => result.current.handleContextCover(PLAYLISTS[0]))
    expect(openCoverSpy).toHaveBeenCalledWith(PLAYLISTS[0])

    act(() => result.current.handleContextRename(PLAYLISTS[1]))
    expect(openRenameSpy).toHaveBeenCalledWith(PLAYLISTS[1])
  })

  it('确认删除：调用 store 删除歌单；取消删除不调用接口', async () => {
    const deletePlaylist = vi
      .spyOn(usePlaylistStore.getState(), 'deletePlaylist')
      .mockResolvedValue(undefined)
    const { result } = setup()

    vi.mocked(confirmDialog).mockResolvedValueOnce(false)
    await act(async () => {
      await result.current.handleContextDelete(PLAYLISTS[1])
    })
    expect(deletePlaylist).not.toHaveBeenCalled()

    vi.mocked(confirmDialog).mockResolvedValueOnce(true)
    await act(async () => {
      await result.current.handleContextDelete(PLAYLISTS[1])
    })
    expect(deletePlaylist).toHaveBeenCalledWith('p2')
    expect(toast.success).toHaveBeenCalledWith('已删除歌单')
  })

  it('复制歌单：调用 store 复制并提示新歌名', async () => {
    const duplicatePlaylist = vi
      .spyOn(usePlaylistStore.getState(), 'duplicatePlaylist')
      .mockResolvedValue({ id: 'p3', name: '通勤 副本', song_count: 0, cover_path: null })
    const { result } = setup()

    await act(async () => {
      await result.current.handleContextDuplicate(PLAYLISTS[0])
    })
    expect(duplicatePlaylist).toHaveBeenCalledWith('p1')
    expect(toast.success).toHaveBeenCalledWith('已复制为「通勤 副本」')
  })

  it('播放整单：按全局隐藏口径过滤后从第一首可见曲目整单播放', async () => {
    const playSong = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    mockApi.getPlaylistSongs.mockResolvedValue([S1, S2])
    const { result } = setup()

    await act(async () => {
      await result.current.handleContextPlayAll(PLAYLISTS[0])
    })
    expect(playSong).toHaveBeenCalledWith(S1, [S1], 'playlist', 'p1')
    expect(toast).toHaveBeenCalledWith('正在播放歌单《通勤》（顺序播放，共 1 首）')
  })

  it('添加到队列：把可见曲目追加进播放队列并提示数量', async () => {
    const addBatchToQueue = vi.spyOn(usePlayQueueStore.getState(), 'addBatchToQueue')
    mockApi.getPlaylistSongs.mockResolvedValue([S1, S2])
    const { result } = setup()

    await act(async () => {
      await result.current.handleContextAddToQueue(PLAYLISTS[0])
    })
    expect(addBatchToQueue).toHaveBeenCalledWith([S1])
    expect(toast).toHaveBeenCalledWith('已将歌单《通勤》的 1 首歌添加到播放队列')
  })

  it('前移 / 后移一位分别以 -1 / 1 调用排序回调', () => {
    const { result, movePlaylistBy } = setup()

    act(() => result.current.handleContextMoveBefore(PLAYLISTS[1]))
    expect(movePlaylistBy).toHaveBeenCalledWith(PLAYLISTS[1], -1)

    act(() => result.current.handleContextMoveAfter(PLAYLISTS[0]))
    expect(movePlaylistBy).toHaveBeenCalledWith(PLAYLISTS[0], 1)
  })

  it('无可播放 / 可添加歌曲时给出提示，不触发播放或入队', async () => {
    const playSong = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const addBatchToQueue = vi.spyOn(usePlayQueueStore.getState(), 'addBatchToQueue')
    mockApi.getPlaylistSongs.mockResolvedValue([S2])
    const { result } = setup()

    await act(async () => {
      await result.current.handleContextPlayAll(PLAYLISTS[0])
    })
    expect(toast).toHaveBeenCalledWith('歌单里没有可播放的歌曲')
    expect(playSong).not.toHaveBeenCalled()

    await act(async () => {
      await result.current.handleContextAddToQueue(PLAYLISTS[0])
    })
    expect(toast).toHaveBeenCalledWith('歌单里没有可添加的歌曲')
    expect(addBatchToQueue).not.toHaveBeenCalled()
  })
})
