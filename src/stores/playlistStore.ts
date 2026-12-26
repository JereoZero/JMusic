import { fileNameFromPath } from '../utils/platform'
import { create } from 'zustand'
import api from '../api'
import type { PlaylistSummary } from '../types'
import type { M3uImportResult } from '../api'
import { useOperationLogStore, type OperationLogMeta } from './operationLogStore'
import { useLibraryStore } from './libraryStore'
import { handleUnknownWriteOutcome } from '../utils/writeOutcome'

const log = (action: string, detail?: string, error?: string, meta?: OperationLogMeta) => {
  useOperationLogStore.getState().log(action, detail, error, meta)
}

/** 后端单次 add/remove 接口的路径上限是 500；这里分片调用避免大选择集触发拒绝 */
const PLAYLIST_BATCH_CHUNK = 200

let fetchOpId = 0
let fetchPlaylistsPromise: Promise<void> | null = null

// 歌单排序并发保护（#233）：写请求串行提交、按代际只允许最新请求回滚。
// 一批并发拖拽共享初始快照 base；任一成功提交则推进 confirmed；最新请求失败时回到
// confirmed（若前序成功）或 base（若前序都失败），避免慢请求覆盖新顺序或回滚到已失败快照。
let reorderSeq = 0
let reorderInFlight = 0
let reorderBatchBase: PlaylistSummary[] | null = null
let reorderBatchConfirmed: PlaylistSummary[] | null = null
let reorderWriteQueue: Promise<void> = Promise.resolve()

interface PlaylistStore {
  playlists: PlaylistSummary[]
  isLoading: boolean
  /** 是否至少成功拉取过一次歌单列表（空列表也算已加载；供视图挂载时避免重复请求） */
  hasLoaded: boolean
  /** 歌单曲目变更版本号：详情页据此重新拉取曲目（增删歌曲后同步） */
  songsVersion: number

  fetchPlaylists: (options?: { force?: boolean }) => Promise<void>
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
  hasLoaded: false,
  songsVersion: 0,

  fetchPlaylists: (options) => {
    // 并发去重：启动预热与视图挂载/多处入口可能同时请求，复用同一在途 Promise；
    // 写操作后的强制刷新传 force，跳过旧在途请求并发起新代际，避免旧响应覆盖写后状态。
    if (fetchPlaylistsPromise && !options?.force) return fetchPlaylistsPromise
    const task = (async () => {
      const opId = ++fetchOpId
      set({ isLoading: true })
      try {
        const playlists = await api.getPlaylists()
        if (opId !== fetchOpId) return
        set({ playlists, hasLoaded: true })
      } catch (error) {
        if (opId !== fetchOpId) return
        log('加载歌单失败', undefined, error instanceof Error ? error.message : String(error))
      } finally {
        if (opId === fetchOpId) set({ isLoading: false })
      }
    })()
    fetchPlaylistsPromise = task
    void task.finally(() => {
      if (fetchPlaylistsPromise === task) fetchPlaylistsPromise = null
    })
    return task
  },

  createPlaylist: async (name) => {
    const playlist = await api.createPlaylist(name)
    log('新建歌单', playlist.name, undefined, {
      fields: { id: playlist.id, name: playlist.name },
    })
    // 新建的歌单最近更新，放在列表最前（与后端 updated_at DESC 排序一致）
    set((s) => ({ playlists: [playlist, ...s.playlists] }))
    return playlist
  },

  renamePlaylist: async (id, name) => {
    const previousName = get().playlists.find((p) => p.id === id)?.name ?? ''
    await api.renamePlaylist(id, name)
    log('重命名歌单', `${previousName} → ${name}`, undefined, {
      fields: { id, from: previousName, to: name },
    })
    // 先本地更新名称（详情页标题立即生效），再由后端刷新排序/摘要
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === id ? { ...p, name } : p)),
    }))
    void get().fetchPlaylists({ force: true })
  },

  setPlaylistCover: async (id, path) => {
    await api.setPlaylistCover(id, path)
    log('切换歌单封面', path ? fileNameFromPath(path) : '恢复默认封面', undefined, {
      fields: { id, cover: path ?? '(默认)' },
    })
    // 非空先本地更新封面立即生效，再由后端摘要刷新（恢复默认时由摘要给出首曲）
    if (path) {
      set((s) => ({
        playlists: s.playlists.map((p) => (p.id === id ? { ...p, cover_path: path } : p)),
      }))
    }
    await get().fetchPlaylists({ force: true })
  },

  deletePlaylist: async (id) => {
    const name = get().playlists.find((p) => p.id === id)?.name ?? ''
    await api.deletePlaylist(id)
    log('删除歌单', name || id, undefined, { fields: { id, name } })
    set((s) => ({
      playlists: s.playlists.filter((p) => p.id !== id),
      songsVersion: s.songsVersion + 1,
    }))
  },

  addSongsToPlaylist: async (id, paths) => {
    if (paths.length === 0) return 0
    const addedPaths: string[] = []
    const failures: string[] = []
    let added = 0

    // 继续尝试后续分片并汇总：已成功的分片必须落本地状态，失败分片路径不取消隐藏
    for (let i = 0; i < paths.length; i += PLAYLIST_BATCH_CHUNK) {
      const chunk = paths.slice(i, i + PLAYLIST_BATCH_CHUNK)
      try {
        const n = await api.addSongsToPlaylist(id, chunk)
        added += n
        addedPaths.push(...chunk.slice(0, n))
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error))
      }
    }

    if (added > 0) {
      log('添加到歌单', `${added} 首`, undefined, {
        fields: { id, added, requested: paths.length },
      })
      set((s) => ({ songsVersion: s.songsVersion + 1 }))
      // 隐藏歌曲一旦加入歌单即自动恢复正常显示（仅对实际成功加入的路径）
      if (addedPaths.length > 0) {
        await useLibraryStore.getState().unhidePathsSilently(addedPaths)
      }
      void get().fetchPlaylists({ force: true })
    }

    if (failures.length > 0) {
      const message = `添加到歌单失败：成功 ${added} 首，失败 ${failures.length} 片（${failures.join('；')}）`
      log('添加到歌单失败', `成功 ${added} 首 / 失败 ${failures.length} 片`, failures.join('；'), {
        fields: { id, added, requested: paths.length, failedChunks: failures.length },
      })
      throw new Error(message)
    }
    return added
  },

  removeSongFromPlaylist: async (id, path) => {
    await api.removeSongFromPlaylist(id, path)
    log('移出歌单', fileNameFromPath(path), undefined, { fields: { id, path } })
    set((s) => ({ songsVersion: s.songsVersion + 1 }))
    void get().fetchPlaylists({ force: true })
  },

  removeSongsFromPlaylist: async (id, paths) => {
    if (paths.length === 0) return 0
    const failures: string[] = []
    let removed = 0

    // 继续尝试后续分片并汇总：已成功的分片必须落本地状态
    for (let i = 0; i < paths.length; i += PLAYLIST_BATCH_CHUNK) {
      const chunk = paths.slice(i, i + PLAYLIST_BATCH_CHUNK)
      try {
        removed += await api.removeSongsFromPlaylist(id, chunk)
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error))
      }
    }

    if (removed > 0) {
      log('批量移出歌单', `${removed} 首`, undefined, {
        fields: { id, removed, requested: paths.length },
      })
      set((s) => ({ songsVersion: s.songsVersion + 1 }))
      void get().fetchPlaylists({ force: true })
    }

    if (failures.length > 0) {
      const message = `移出歌单失败：成功 ${removed} 首，失败 ${failures.length} 片（${failures.join('；')}）`
      log(
        '批量移出歌单失败',
        `成功 ${removed} 首 / 失败 ${failures.length} 片`,
        failures.join('；'),
        { fields: { id, removed, requested: paths.length, failedChunks: failures.length } }
      )
      throw new Error(message)
    }
    return removed
  },

  reorderPlaylistSongs: async (id, orderedPaths) => {
    await api.reorderPlaylistSongs(id, orderedPaths)
    log('调整歌单内歌曲顺序', `${orderedPaths.length} 首`, undefined, {
      fields: { id, count: orderedPaths.length },
    })
    set((s) => ({ songsVersion: s.songsVersion + 1 }))
    void get().fetchPlaylists({ force: true })
  },

  reorderPlaylists: async (orderedIds) => {
    const previous = get().playlists
    const byId = new Map(previous.map((playlist) => [playlist.id, playlist]))
    const next = orderedIds
      .map((id) => byId.get(id))
      .filter((p): p is PlaylistSummary => Boolean(p))
    if (next.length !== previous.length) return
    const opId = ++reorderSeq
    if (reorderInFlight === 0) {
      reorderBatchBase = previous
      reorderBatchConfirmed = null
    }
    reorderInFlight += 1
    set({ playlists: next })
    try {
      // 串行提交：批内第一条立即发出，后续请求排队等待前序完成，保证后端接收顺序与拖拽顺序一致
      const startWrite = () => Promise.resolve(api.reorderPlaylists(orderedIds))
      const write = reorderInFlight === 1 ? startWrite() : reorderWriteQueue.then(startWrite)
      reorderWriteQueue = write.catch(() => undefined)
      await write
      // 串行执行，因此成功结果按顺序推进已确认快照（即使已有更新的拖拽在等待）
      reorderBatchConfirmed = next
      log('调整歌单顺序', `${orderedIds.length} 个`, undefined, {
        fields: { count: orderedIds.length },
      })
    } catch (error) {
      if (opId === reorderSeq) {
        set({ playlists: reorderBatchConfirmed ?? reorderBatchBase ?? previous })
      }
      throw error
    } finally {
      reorderInFlight -= 1
      if (reorderInFlight === 0) {
        reorderBatchBase = null
        reorderBatchConfirmed = null
      }
    }
  },

  duplicatePlaylist: async (id) => {
    const sourceName = get().playlists.find((p) => p.id === id)?.name ?? ''
    const playlist = await api.duplicatePlaylist(id)
    log('复制歌单', `${sourceName || id} → ${playlist.name}`, undefined, {
      fields: { sourceId: id, newId: playlist.id, name: playlist.name },
    })
    set((s) => ({ playlists: [playlist, ...s.playlists] }))
    return playlist
  },

  importPlaylistM3u: async () => {
    try {
      const result = await api.importPlaylistM3u()
      if (!result) return null
      log('导入 M3U 歌单', `${result.playlist.name}（${result.imported} 首）`, undefined, {
        fields: { id: result.playlist.id, name: result.playlist.name, imported: result.imported },
      })
      set((s) => ({
        playlists: [result.playlist, ...s.playlists.filter((p) => p.id !== result.playlist.id)],
        songsVersion: s.songsVersion + 1,
      }))
      return result
    } catch (error) {
      // 导入 M3U 的超时可能只是前端兜底超时，后端仍可能已建好歌单：按真源刷新后再提示未确认
      if (
        await handleUnknownWriteOutcome(error, {
          action: '导入 M3U 歌单',
          resync: () => get().fetchPlaylists({ force: true }),
        })
      ) {
        return null
      }
      throw error
    }
  },
}))
