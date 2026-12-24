import { fileNameFromPath } from '../utils/platform'
import { create } from 'zustand'
import api from '../api'
import type { PlaylistSummary } from '../types'
import type { M3uImportResult } from '../api'
import { useOperationLogStore } from './operationLogStore'
import { useLibraryStore } from './libraryStore'

const log = (action: string, detail?: string, error?: string) => {
  useOperationLogStore.getState().log(action, detail, error)
}

/** 后端单次 add/remove 接口的路径上限是 500；这里分片调用避免大选择集触发拒绝 */
const PLAYLIST_BATCH_CHUNK = 200

let fetchOpId = 0

interface PlaylistStore {
  playlists: PlaylistSummary[]
  isLoading: boolean
  /** 歌单曲目变更版本号：详情页据此重新拉取曲目（增删歌曲后同步） */
  songsVersion: number

  fetchPlaylists: () => Promise<void>
  createPlaylist: (name: string) => Promise<PlaylistSummary>
  renamePlaylist: (id: string, name: string) => Promise<void>
  setPlaylistCover: (id: string, path: string | null) => Promise<void>
  deletePlaylist: (id: string) => Promise<void>
  addSongsToPlaylist: (id: string, paths: string[]) => Promise<number>
  removeSongFromPlaylist: (id: string, path: string) => Promise<void>
  removeSongsFromPlaylist: (id: string, paths: string[]) => Promise<number>
  reorderPlaylistSongs: (id: string, orderedPaths: string[]) => Promise<void>
  reorderPlaylists: (orderedIds: string[]) => Promise<void>
  duplicatePlaylist: (id: string) => Promise<PlaylistSummary>
  importPlaylistM3u: () => Promise<M3uImportResult | null>
}

export const usePlaylistStore = create<PlaylistStore>((set, get) => ({
  playlists: [],
  isLoading: false,
  songsVersion: 0,

  fetchPlaylists: async () => {
    const opId = ++fetchOpId
    set({ isLoading: true })
    try {
      const playlists = await api.getPlaylists()
      if (opId !== fetchOpId) return
      set({ playlists })
    } catch (error) {
      if (opId !== fetchOpId) return
      log('加载歌单失败', undefined, error instanceof Error ? error.message : String(error))
    } finally {
      if (opId === fetchOpId) set({ isLoading: false })
    }
  },

  createPlaylist: async (name) => {
    const playlist = await api.createPlaylist(name)
    log('新建歌单', playlist.name)
    // 新建的歌单最近更新，放在列表最前（与后端 updated_at DESC 排序一致）
    set((s) => ({ playlists: [playlist, ...s.playlists] }))
    return playlist
  },

  renamePlaylist: async (id, name) => {
    await api.renamePlaylist(id, name)
    log('重命名歌单', name)
    // 先本地更新名称（详情页标题立即生效），再由后端刷新排序/摘要
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === id ? { ...p, name } : p)),
    }))
    void get().fetchPlaylists()
  },

  setPlaylistCover: async (id, path) => {
    await api.setPlaylistCover(id, path)
    log('切换歌单封面', path ? fileNameFromPath(path) : '恢复默认封面')
    // 非空先本地更新封面立即生效，再由后端摘要刷新（恢复默认时由摘要给出首曲）
    if (path) {
      set((s) => ({
        playlists: s.playlists.map((p) => (p.id === id ? { ...p, cover_path: path } : p)),
      }))
    }
    await get().fetchPlaylists()
  },

  deletePlaylist: async (id) => {
    await api.deletePlaylist(id)
    log('删除歌单', id)
    set((s) => ({
      playlists: s.playlists.filter((p) => p.id !== id),
      songsVersion: s.songsVersion + 1,
    }))
  },

  addSongsToPlaylist: async (id, paths) => {
    let added = 0
    for (let i = 0; i < paths.length; i += PLAYLIST_BATCH_CHUNK) {
      added += await api.addSongsToPlaylist(id, paths.slice(i, i + PLAYLIST_BATCH_CHUNK))
    }
    log('添加到歌单', `${added} 首`)
    set((s) => ({ songsVersion: s.songsVersion + 1 }))
    // 隐藏歌曲一旦加入歌单即自动恢复正常显示（后续任何来源加入歌单都统一走这里）
    if (added > 0) await useLibraryStore.getState().unhidePathsSilently(paths)
    void get().fetchPlaylists()
    return added
  },

  removeSongFromPlaylist: async (id, path) => {
    await api.removeSongFromPlaylist(id, path)
    log('移出歌单', fileNameFromPath(path))
    set((s) => ({ songsVersion: s.songsVersion + 1 }))
    void get().fetchPlaylists()
  },

  removeSongsFromPlaylist: async (id, paths) => {
    let removed = 0
    for (let i = 0; i < paths.length; i += PLAYLIST_BATCH_CHUNK) {
      removed += await api.removeSongsFromPlaylist(id, paths.slice(i, i + PLAYLIST_BATCH_CHUNK))
    }
    log('批量移出歌单', `${removed} 首`)
    if (removed > 0) {
      set((s) => ({ songsVersion: s.songsVersion + 1 }))
      void get().fetchPlaylists()
    }
    return removed
  },

  reorderPlaylistSongs: async (id, orderedPaths) => {
    await api.reorderPlaylistSongs(id, orderedPaths)
    log('调整歌单顺序', `${orderedPaths.length} 首`)
    set((s) => ({ songsVersion: s.songsVersion + 1 }))
    void get().fetchPlaylists()
  },

  reorderPlaylists: async (orderedIds) => {
    const previous = get().playlists
    const byId = new Map(previous.map((playlist) => [playlist.id, playlist]))
    const next = orderedIds
      .map((id) => byId.get(id))
      .filter((p): p is PlaylistSummary => Boolean(p))
    if (next.length !== previous.length) return
    set({ playlists: next })
    try {
      await api.reorderPlaylists(orderedIds)
      log('调整歌单顺序')
    } catch (error) {
      set({ playlists: previous })
      throw error
    }
  },

  duplicatePlaylist: async (id) => {
    const playlist = await api.duplicatePlaylist(id)
    log('复制歌单', playlist.name)
    set((s) => ({ playlists: [playlist, ...s.playlists] }))
    return playlist
  },

  importPlaylistM3u: async () => {
    const result = await api.importPlaylistM3u()
    if (!result) return null
    log('导入 M3U 歌单', `${result.playlist.name}（${result.imported} 首）`)
    set((s) => ({
      playlists: [result.playlist, ...s.playlists.filter((p) => p.id !== result.playlist.id)],
      songsVersion: s.songsVersion + 1,
    }))
    return result
  },
}))
