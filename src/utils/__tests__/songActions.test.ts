import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest'
import { createSonnerMock, createTauriCoreMock } from '../../test/tauriMocks'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import {
  toggleSongLike,
  setSongsLiked,
  toggleSongHidden,
  setSongsHidden,
  openAddSongsDialog,
  openAddSongsDialogAfterOverlayExit,
  createPlaylistAndAddSongs,
} from '../songActions'
import type { AnchorRect } from '../anchor'
import type { PlaylistSummary } from '../../types'

// 与 store 测试保持一致：桩掉 Tauri IPC 与 toast，隔离异步噪音
vi.mock('@tauri-apps/api/core', () => createTauriCoreMock())
vi.mock('sonner', () => createSonnerMock())

describe('songActions · 喜欢 / 取消喜欢', () => {
  const original = {
    toggleLike: useLibraryStore.getState().toggleLike,
    batchToggleLike: useLibraryStore.getState().batchToggleLike,
  }
  let toggleLike: Mock<(path: string, unhideWhenLiked?: boolean) => Promise<void>>
  let batchToggleLike: Mock<
    (paths: string[], liked: boolean, options?: { silent?: boolean }) => Promise<void>
  >

  beforeEach(() => {
    toggleLike = vi.fn().mockResolvedValue(undefined)
    batchToggleLike = vi.fn().mockResolvedValue(undefined)
    useLibraryStore.setState({ toggleLike, batchToggleLike })
  })

  afterEach(() => {
    useLibraryStore.setState(original)
  })

  it('toggleSongLike 默认转发 unhideWhenLiked=true（隐藏歌曲点喜欢自动恢复隐藏）', async () => {
    await toggleSongLike('/music/a.mp3')
    expect(toggleLike).toHaveBeenCalledTimes(1)
    expect(toggleLike).toHaveBeenCalledWith('/music/a.mp3', true)
  })

  it('toggleSongLike 透传调用方指定的 unhideWhenLiked', async () => {
    await toggleSongLike('/music/a.mp3', false)
    expect(toggleLike).toHaveBeenCalledWith('/music/a.mp3', false)
  })

  it('setSongsLiked 批量转发路径、目标喜欢状态与 options（silent 等）', async () => {
    await setSongsLiked(['/music/a.mp3', '/music/b.mp3'], true, { silent: true })
    expect(batchToggleLike).toHaveBeenCalledTimes(1)
    expect(batchToggleLike).toHaveBeenCalledWith(['/music/a.mp3', '/music/b.mp3'], true, {
      silent: true,
    })
  })

  it('setSongsLiked 不带 options 时不额外传参', async () => {
    await setSongsLiked(['/music/a.mp3'], false)
    expect(batchToggleLike).toHaveBeenCalledWith(['/music/a.mp3'], false)
  })

  it('store reject 时错误原样向上传播', async () => {
    const boom = new Error('喜欢操作失败')
    toggleLike.mockRejectedValue(boom)
    await expect(toggleSongLike('/music/a.mp3')).rejects.toThrow(boom)
  })
})

describe('songActions · 隐藏 / 恢复', () => {
  const original = {
    toggleHidden: useLibraryStore.getState().toggleHidden,
    batchToggleHidden: useLibraryStore.getState().batchToggleHidden,
  }
  let toggleHidden: Mock<(path: string, shouldRemoveLike?: boolean) => Promise<void>>
  let batchToggleHidden: Mock<(paths: string[], hidden: boolean) => Promise<void>>

  beforeEach(() => {
    toggleHidden = vi.fn().mockResolvedValue(undefined)
    batchToggleHidden = vi.fn().mockResolvedValue(undefined)
    useLibraryStore.setState({ toggleHidden, batchToggleHidden })
  })

  afterEach(() => {
    useLibraryStore.setState(original)
  })

  it('toggleSongHidden 默认不传 shouldRemoveLike（不连带取消喜欢）', async () => {
    await toggleSongHidden('/music/a.mp3')
    expect(toggleHidden).toHaveBeenCalledTimes(1)
    expect(toggleHidden).toHaveBeenCalledWith('/music/a.mp3')
  })

  it('toggleSongHidden 透传 shouldRemoveLike', async () => {
    await toggleSongHidden('/music/a.mp3', true)
    expect(toggleHidden).toHaveBeenCalledWith('/music/a.mp3', true)
  })

  it('setSongsHidden 批量转发路径与目标隐藏状态', async () => {
    await setSongsHidden(['/music/a.mp3', '/music/b.mp3'], true)
    expect(batchToggleHidden).toHaveBeenCalledTimes(1)
    expect(batchToggleHidden).toHaveBeenCalledWith(['/music/a.mp3', '/music/b.mp3'], true)

    await setSongsHidden(['/music/a.mp3'], false)
    expect(batchToggleHidden).toHaveBeenLastCalledWith(['/music/a.mp3'], false)
  })

  it('store reject 时错误原样向上传播', async () => {
    const boom = new Error('隐藏操作失败')
    toggleHidden.mockRejectedValue(boom)
    await expect(toggleSongHidden('/music/a.mp3')).rejects.toThrow(boom)
  })
})

describe('songActions · 加入歌单', () => {
  const original = {
    addSongsToPlaylist: usePlaylistStore.getState().addSongsToPlaylist,
    createPlaylist: usePlaylistStore.getState().createPlaylist,
    openAdd: usePlaylistDialogStore.getState().openAdd,
  }
  let addSongsToPlaylist: Mock<(id: string, paths: string[]) => Promise<number>>
  let createPlaylist: Mock<(name: string) => Promise<PlaylistSummary>>
  let openAdd: Mock<(paths: string[], anchor?: AnchorRect, startCreating?: boolean) => void>

  beforeEach(() => {
    addSongsToPlaylist = vi.fn().mockResolvedValue(1)
    createPlaylist = vi.fn().mockResolvedValue({ id: 'p1', name: '新建歌单' })
    openAdd = vi.fn()
    usePlaylistStore.setState({ addSongsToPlaylist, createPlaylist })
    usePlaylistDialogStore.setState({ openAdd })
  })

  afterEach(() => {
    usePlaylistStore.setState({
      addSongsToPlaylist: original.addSongsToPlaylist,
      createPlaylist: original.createPlaylist,
    })
    usePlaylistDialogStore.setState({ openAdd: original.openAdd })
  })

  it('addSongsToPlaylist 转发歌单 id 与路径列表，返回新增数量', async () => {
    const added = await addSongsToPlaylist('p1', ['/music/a.mp3', '/music/b.mp3'])
    expect(addSongsToPlaylist).toHaveBeenCalledWith('p1', ['/music/a.mp3', '/music/b.mp3'])
    expect(added).toBe(1)
  })

  it('addSongsToPlaylist 返回 0 表示歌曲已在歌单中', async () => {
    addSongsToPlaylist.mockResolvedValue(0)
    const added = await addSongsToPlaylist('p1', ['/music/a.mp3'])
    expect(added).toBe(0)
  })

  it('openAddSongsDialog 转发路径、锚点与 startCreating 标志', () => {
    const anchor = { left: 10, top: 20, right: 110, bottom: 60 }
    openAddSongsDialog(['/music/a.mp3'], anchor, true)
    expect(openAdd).toHaveBeenCalledWith(['/music/a.mp3'], anchor, true)
  })

  it('openAddSongsDialogAfterOverlayExit 等菜单退场后再打开，低性能模式立即打开', () => {
    vi.useFakeTimers()
    const anchor = { left: 10, top: 20, right: 110, bottom: 60 }
    try {
      openAddSongsDialogAfterOverlayExit(['/music/a.mp3'], anchor, undefined, '专辑《夜曲》')
      expect(openAdd).not.toHaveBeenCalled()
      vi.advanceTimersByTime(149)
      expect(openAdd).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(openAdd).toHaveBeenCalledWith(['/music/a.mp3'], anchor, undefined, '专辑《夜曲》')

      openAdd.mockClear()
      document.documentElement.classList.add('low-performance')
      openAddSongsDialogAfterOverlayExit(['/music/b.mp3'], anchor)
      expect(openAdd).toHaveBeenCalledWith(['/music/b.mp3'], anchor)
    } finally {
      document.documentElement.classList.remove('low-performance')
      vi.useRealTimers()
    }
  })

  it('createPlaylistAndAddSongs 先新建歌单再把歌曲加入，返回歌单与新增数量', async () => {
    const result = await createPlaylistAndAddSongs('我喜欢的歌', ['/music/a.mp3'])
    expect(createPlaylist).toHaveBeenCalledWith('我喜欢的歌')
    expect(addSongsToPlaylist).toHaveBeenCalledWith('p1', ['/music/a.mp3'])
    expect(result).toEqual({ playlist: { id: 'p1', name: '新建歌单' }, added: 1 })
  })

  it('createPlaylistAndAddSongs：新建歌单失败时不执行加入', async () => {
    const boom = new Error('新建歌单失败')
    createPlaylist.mockRejectedValue(boom)
    await expect(createPlaylistAndAddSongs('x', ['/music/a.mp3'])).rejects.toThrow(boom)
    expect(addSongsToPlaylist).not.toHaveBeenCalled()
  })

  it('createPlaylistAndAddSongs：加入失败时错误原样向上传播', async () => {
    const boom = new Error('添加失败')
    addSongsToPlaylist.mockRejectedValue(boom)
    await expect(createPlaylistAndAddSongs('x', ['/music/a.mp3'])).rejects.toThrow(boom)
  })
})
