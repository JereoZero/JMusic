import { create } from 'zustand'
import type { Song } from '../types'
import type { ScanSummary } from '../types/generated/ScanSummary'
import api from '../api'
import { toast } from 'sonner'
import { fileNameFromPath } from '../utils/platform'
import { mutex } from 'async-mutex-lite'
import { useOperationLogStore, type OperationLogMeta } from './operationLogStore'
import { getLanguage } from './languageStore'
import {
  clearCoverStoreCache,
  invalidateCoverStoreCacheForPaths,
  reloadCurrentCover,
} from './coverStore'
import { refreshLyricsCache } from '../utils/lyricsCache'
import { syncLyricOffsetsWithLibrary } from '../hooks/useLyricOffset'
import { clearArtistAvatarCache } from '../utils/artistAvatarCache'
import {
  buildRefreshAllFeedback,
  buildRefreshEmptyFeedback,
  buildRefreshSongPathsFeedback,
  buildRefreshLogSummary,
} from '../utils/refreshFeedback'
import { setHotPlayCountsProvider } from './playQueueStore'
import { handleUnknownWriteOutcome } from '../utils/writeOutcome'
import { DEFAULT_SUPPORTED_EXTENSIONS, normalizeSupportedExtensions } from '../utils/audioFormats'
import { getAlbumCoverPath, syncAlbumCoverPaths } from '../utils/albumCoverCache'
import {
  collectScanCoverInvalidationPaths,
  snapshotAlbumCoverPaths,
} from '../utils/coverCacheInvalidation'
import { albumKeyOfSong } from '../utils/albums'
import { preloadColdRevealCovers } from '../utils/initialCoverPreload'
import { EDITION_PROFILE } from '@edition-profile'

// 歌手头像封面映射与格式能力表只服务主界面列表 / 设置页；极简听歌端不请求主界面专用命令。
const MAIN_INTERFACE_ENABLED = EDITION_PROFILE.capabilities.mainInterface

const log = (action: string, detail?: string, error?: string, meta?: OperationLogMeta) => {
  useOperationLogStore.getState().log(action, detail, error, meta)
}

// 并发保护：防止快速多次调用 fetchSongs/refreshAll 导致后返回的响应覆盖先返回的
let fetchOpId = 0
// likedPaths/hiddenPaths 独立 opId，与 fetchOpId 隔离避免互相失效
let fetchLikedOpId = 0
let fetchHiddenOpId = 0
let fetchPlayCountsOpId = 0
let fetchArtistCoversOpId = 0

interface LibraryStore {
  songs: Song[]
  likedPaths: Set<string>
  hiddenPaths: Set<string>
  /** 当前构建（标准版 / Pro）可播放的扩展名集合；由后端能力查询同步 */
  supportedFormats: ReadonlySet<string>
  /** hiddenPaths 是否已完成至少一次后端同步（空集合也代表有效已加载，避免恢复队列时重复 IPC） */
  hiddenPathsLoaded: boolean
  /** 每首歌的播放次数（path -> count）；后端 play_counts 是唯一真源，启动时一次性拉取 */
  playCounts: Map<string, number>
  /** 每首歌最近播放时间（path -> UNIX 毫秒），用于「最近播放」排序 */
  lastPlayedAt: Map<string, number>
  /** 自定义歌手头像封面：artistKey（小写）→ 选用的歌曲路径（用该曲专辑封面替换头像） */
  artistCovers: Record<string, string>
  isLoading: boolean
  /** 界面内按范围刷新（refreshSongPaths）进行中；与全库 isLoading 区分，避免列表显示骨架屏 */
  isRefreshing: boolean
  error: string | null
  fetchSongs: () => Promise<void>
  /** 扫描后刷新曲库；传入后端 ScanSummary 时按其封面/头像变化标记精确失效缓存 */
  fetchSongsAfterScan: (summary?: ScanSummary | null) => Promise<void>
  fetchLikedPaths: () => Promise<void>
  fetchHiddenPaths: () => Promise<void>
  fetchSupportedFormats: () => Promise<void>
  fetchPlayCounts: () => Promise<void>
  fetchArtistCovers: () => Promise<void>
  /** 设置 / 重置歌手头像封面：songPath 为 null 时删除映射、恢复默认头像 */
  setArtistCover: (artistKey: string, songPath: string | null) => Promise<void>
  /** 播放成功后本地 +1，避免为一次计数再查后端 */
  incrementPlayCount: (path: string) => void
  refreshAll: () => Promise<void>
  /** 按路径子集强制刷新歌曲元数据 / 封面 / 歌词，并给出对应界面的右下角反馈 */
  refreshSongPaths: (paths: string[], labels: RefreshScopeLabels) => Promise<void>
  toggleLike: (path: string, unhideWhenLiked?: boolean) => Promise<void>
  toggleHidden: (path: string, shouldRemoveLike?: boolean) => Promise<void>
  batchToggleLike: (
    paths: string[],
    liked: boolean,
    options?: { silent?: boolean }
  ) => Promise<void>
  batchToggleHidden: (paths: string[], hidden: boolean) => Promise<void>
  /** 静默取消隐藏指定路径（只处理确实处于隐藏状态的歌曲）；加入歌单等场景自动恢复显示 */
  unhidePathsSilently: (paths: string[]) => Promise<number>
  clearError: () => void
}

export interface RefreshScopeLabels {
  zh: string
  en: string
}

export const useLibraryStore = create<LibraryStore>((set, get) => ({
  songs: [],
  likedPaths: new Set(),
  hiddenPaths: new Set(),
  supportedFormats: DEFAULT_SUPPORTED_EXTENSIONS,
  hiddenPathsLoaded: false,
  playCounts: new Map(),
  lastPlayedAt: new Map(),
  artistCovers: {},
  // 初始即为加载中：App 启动 useEffect 会立即 fetchSongs，
  // 设为 true 避免首帧 songs=[] && isLoading=false 时 UI 闪现“暂无歌曲”空状态
  isLoading: true,
  isRefreshing: false,
  error: null,

  clearError: () => set({ error: null }),

  fetchSongs: async () => {
    const opId = ++fetchOpId
    const isColdReveal = get().songs.length === 0
    set({ isLoading: true, error: null })
    try {
      const songs = await api.getSongs()
      if (opId !== fetchOpId) return // 有更新的请求发出，丢弃过时结果
      // 冷启动第一次展示曲库：先把首屏可见窗口的封面取回缓存再暴露歌曲，
      // 避免网格/列表首帧先出占位图，必须等停下或下一帧才补齐。
      if (isColdReveal && songs.length > 0) {
        await preloadColdRevealCovers(songs, get().hiddenPaths, get().artistCovers)
        if (opId !== fetchOpId) return
      }
      set({ songs })
      // 曲库加载后与资料目录里的歌词偏移侧车同步（外部工具修改 / 首次迁移）
      void syncLyricOffsetsWithLibrary(songs)
    } catch (error) {
      if (opId !== fetchOpId) return
      const message = error instanceof Error ? error.message : '获取歌曲失败'
      set({ error: message })
      toast.error(message)
    } finally {
      if (opId === fetchOpId) set({ isLoading: false })
    }
  },

  // 扫描后调用：只失效封面实际变化的路径（未变化时保留已加载封面）；
  // 歌手头像仅在资料目录同步确实改写了头像缓存时失效（旧载荷/缺字段时保守清空）。
  fetchSongsAfterScan: async (summary) => {
    const previousSongs = get().songs
    const changedCoverPaths =
      summary && Array.isArray(summary.changed_cover_paths) ? summary.changed_cover_paths : null
    const artistAvatarsChanged =
      !summary || typeof summary.artist_avatars_changed !== 'boolean'
        ? true
        : summary.artist_avatars_changed
    const previousAlbumCoverPaths = changedCoverPaths
      ? snapshotAlbumCoverPaths(previousSongs)
      : null

    if (!changedCoverPaths) {
      clearCoverStoreCache()
    }
    if (artistAvatarsChanged) {
      clearArtistAvatarCache()
    }

    const opId = ++fetchOpId
    set({ isLoading: true, error: null })
    try {
      const songs = await api.getSongs()
      if (opId !== fetchOpId) return
      const isColdReveal = previousSongs.length === 0 && songs.length > 0
      const invalidatedPaths =
        changedCoverPaths && previousAlbumCoverPaths
          ? collectScanCoverInvalidationPaths(
              previousSongs,
              songs,
              changedCoverPaths,
              previousAlbumCoverPaths
            )
          : null
      if (isColdReveal) {
        // 冷启动空曲库扫描完成：先失效（若旧缓存有残留）并等首屏窗口封面就绪，
        // 再一次性暴露歌曲，避免视图先渲染空封面网格后首趟拖动全程缺图。
        if (invalidatedPaths && invalidatedPaths.size > 0) {
          invalidateCoverStoreCacheForPaths(invalidatedPaths)
        }
        await preloadColdRevealCovers(songs, get().hiddenPaths, get().artistCovers)
        if (opId !== fetchOpId) return
        set({ songs })
      } else {
        set({ songs })
        if (invalidatedPaths && invalidatedPaths.size > 0) {
          invalidateCoverStoreCacheForPaths(invalidatedPaths)
        }
      }
      // 曲库加载后与资料目录里的歌词偏移侧车同步（外部工具修改 / 首次迁移）
      void syncLyricOffsetsWithLibrary(songs)
      // 启动扫描可能同步了资料目录歌词 / 头像，刷新当前歌词与自定义歌手封面
      refreshLyricsCache()
      // 歌曲删除可能触发 artist_covers 外键级联清理，顺带同步自定义歌手封面
      if (MAIN_INTERFACE_ENABLED) void get().fetchArtistCovers()
      reloadCurrentCover()
    } catch (error) {
      if (opId !== fetchOpId) return
      const message = error instanceof Error ? error.message : '获取歌曲失败'
      set({ error: message })
      toast.error(message)
    } finally {
      if (opId === fetchOpId) set({ isLoading: false })
    }
  },

  fetchLikedPaths: async () => {
    const opId = ++fetchLikedOpId
    try {
      const paths = await api.getLikedPaths()
      if (opId !== fetchLikedOpId) return
      set({ likedPaths: new Set(paths) })
    } catch (error) {
      if (opId !== fetchLikedOpId) return
      const message = error instanceof Error ? error.message : '获取喜欢列表失败'
      toast.error(message)
    }
  },

  fetchHiddenPaths: async () => {
    const opId = ++fetchHiddenOpId
    try {
      const paths = await api.getHiddenPaths()
      if (opId !== fetchHiddenOpId) return
      set({ hiddenPaths: new Set(paths), hiddenPathsLoaded: true })
    } catch (error) {
      if (opId !== fetchHiddenOpId) return
      const message = error instanceof Error ? error.message : '获取隐藏列表失败'
      toast.error(message)
    }
  },

  fetchSupportedFormats: async () => {
    if (!MAIN_INTERFACE_ENABLED) return
    // 读取失败（例如极旧的测试 mock / 后端未注册命令）时保持静态兜底集合，不弹提示阻断启动。
    try {
      const capabilities = await api.getAudioFormatCapabilities()
      if (!capabilities || !Array.isArray(capabilities.supported_extensions)) return
      set({
        supportedFormats: normalizeSupportedExtensions(capabilities.supported_extensions),
      })
    } catch {
      // 保留 DEFAULT_SUPPORTED_EXTENSIONS
    }
  },

  fetchPlayCounts: async () => {
    const opId = ++fetchPlayCountsOpId
    try {
      // 两个读取互不依赖：并行发出，避免最近播放时间接口慢时阻塞播放次数展示/启动恢复
      // 最近播放时间只服务主界面「最近播放」排序；Aura 只保留播放次数用于随机热播。
      const lastPlayedPromise =
        MAIN_INTERFACE_ENABLED && typeof api.getPlayLastPlayed === 'function'
          ? api.getPlayLastPlayed().catch(() => null)
          : Promise.resolve(null)
      const [counts, timestamps] = await Promise.all([api.getPlayCounts(), lastPlayedPromise])
      if (opId !== fetchPlayCountsOpId) return
      const map = new Map<string, number>()
      for (const [path, count] of Object.entries(counts)) {
        if (count > 0) map.set(path, count)
      }
      let lastMap: Map<string, number> = get().lastPlayedAt
      if (timestamps) {
        lastMap = new Map<string, number>()
        for (const [path, ts] of Object.entries(timestamps)) {
          if (ts > 0) lastMap.set(path, ts)
        }
      }
      set({ playCounts: map, lastPlayedAt: lastMap })
    } catch (error) {
      if (opId !== fetchPlayCountsOpId) return
      const message = error instanceof Error ? error.message : '获取播放次数失败'
      toast.error(message)
    }
  },

  fetchArtistCovers: async () => {
    if (!MAIN_INTERFACE_ENABLED) return
    const opId = ++fetchArtistCoversOpId
    try {
      if (typeof api.getArtistCovers !== 'function') return
      const covers = await api.getArtistCovers()
      if (opId !== fetchArtistCoversOpId) return
      const previousCovers = get().artistCovers
      const nextCovers = covers ?? {}
      const previousKeys = Object.keys(previousCovers)
      const nextKeys = Object.keys(nextCovers)
      const unchanged =
        previousKeys.length === nextKeys.length &&
        previousKeys.every((key) => previousCovers[key] === nextCovers[key])
      // 扫描后全局重同步时映射常未变化：跳过多余 set，避免歌手页/专辑页无谓重渲染
      if (unchanged) return
      set({ artistCovers: nextCovers })
    } catch (error) {
      // 头像封面是增强显示：接口失败不弹错、不影响曲库加载
      console.error('Failed to load artist covers:', error)
    }
  },

  setArtistCover: async (artistKey: string, songPath: string | null) => {
    const key = artistKey.trim().toLowerCase()
    if (!key) return
    const prev = get().artistCovers
    const next = { ...prev }
    if (songPath) next[key] = songPath
    else delete next[key]
    set({ artistCovers: next })

    try {
      await api.setArtistCover(key, songPath)
    } catch (error) {
      // 只回滚本次操作的歌手键，避免并发操作其他歌手时互相覆盖
      const current = { ...get().artistCovers }
      const previousPath = prev[key]
      if (previousPath) current[key] = previousPath
      else delete current[key]
      set({ artistCovers: current })
      throw error
    }
  },

  incrementPlayCount: (path: string) => {
    set((state) => {
      const next = new Map(state.playCounts)
      next.set(path, (next.get(path) ?? 0) + 1)
      const nextPlayed = new Map(state.lastPlayedAt)
      nextPlayed.set(path, Date.now())
      return { playCounts: next, lastPlayedAt: nextPlayed }
    })
  },

  refreshAll: async () => {
    // 「刷新」= 重新扫描主音乐文件夹，再拉取曲库（与设置页「重新扫描」同一路径），
    // 不只是重新查一次数据库；这样新放进文件夹的歌曲及变更后的封面 / 专辑 / 歌词才会进来。
    const previousSongs = get().songs
    const previousAlbumCoverPaths = snapshotAlbumCoverPaths(previousSongs)
    const beforePaths = new Set(previousSongs.map((song) => song.path))
    let songsOpId: number | null = null
    set({ isLoading: true, error: null })
    try {
      const folder = (await api.getPrimaryMusicFolder()).trim()
      if (!folder) throw new Error('尚未设置音乐文件夹')
      const summary = await api.scanFolder(folder)
      const changedCoverPaths =
        summary && Array.isArray(summary.changed_cover_paths) ? summary.changed_cover_paths : null
      // 扫描完成后 scan_complete 监听可能已触发 fetchSongs 并刷新了 fetchOpId，
      // 所以这里等扫描结束再领取新的 opId，避免本次拉取结果被旧 opId 误丢弃。
      songsOpId = ++fetchOpId
      const likedOpId = ++fetchLikedOpId
      const hiddenOpId = ++fetchHiddenOpId
      const playCountsOpId = ++fetchPlayCountsOpId
      // 封面按后端变更路径精确失效；歌手头像仅在资料目录同步确实改写头像缓存时失效，未变化时保留已加载头像
      if (changedCoverPaths === null) clearCoverStoreCache()
      if (summary?.artist_avatars_changed !== false) clearArtistAvatarCache()
      refreshLyricsCache()
      const [songs, likedPaths, hiddenPaths, playCounts] = await Promise.all([
        api.getSongs(),
        api.getLikedPaths(),
        api.getHiddenPaths(),
        api.getPlayCounts(),
      ])
      let lastPlayedRecord: Record<string, number> | null = null
      if (MAIN_INTERFACE_ENABLED && typeof api.getPlayLastPlayed === 'function') {
        try {
          lastPlayedRecord = await api.getPlayLastPlayed()
        } catch {
          // 忽略：最近播放时间失败不影响主刷新
        }
      }
      let artistCoverRecord: Record<string, string> | null = null
      if (MAIN_INTERFACE_ENABLED && typeof api.getArtistCovers === 'function') {
        try {
          artistCoverRecord = await api.getArtistCovers()
        } catch {
          // 忽略：自定义歌手头像封面失败不影响主刷新
        }
      }
      // 各自检查 opId，仅更新未被新请求覆盖的部分
      set((state) => ({
        songs: songsOpId === fetchOpId ? songs : state.songs,
        likedPaths: likedOpId === fetchLikedOpId ? new Set(likedPaths) : state.likedPaths,
        hiddenPaths: hiddenOpId === fetchHiddenOpId ? new Set(hiddenPaths) : state.hiddenPaths,
        hiddenPathsLoaded: hiddenOpId === fetchHiddenOpId ? true : state.hiddenPathsLoaded,
        playCounts:
          playCountsOpId === fetchPlayCountsOpId
            ? new Map(
                Object.entries(playCounts).filter(([, count]) => count > 0) as Array<
                  [string, number]
                >
              )
            : state.playCounts,
        lastPlayedAt:
          playCountsOpId === fetchPlayCountsOpId && lastPlayedRecord
            ? new Map(Object.entries(lastPlayedRecord).filter(([, ts]) => ts > 0))
            : state.lastPlayedAt,
        artistCovers: artistCoverRecord ? artistCoverRecord : state.artistCovers,
      }))
      if (songsOpId === fetchOpId && changedCoverPaths) {
        const invalidatedPaths = collectScanCoverInvalidationPaths(
          previousSongs,
          songs,
          changedCoverPaths,
          previousAlbumCoverPaths
        )
        if (invalidatedPaths.size > 0) {
          invalidateCoverStoreCacheForPaths(invalidatedPaths)
        }
      }
      void syncLyricOffsetsWithLibrary(songs)
      reloadCurrentCover()

      const addedCount = songs.filter((song) => !beforePaths.has(song.path)).length
      const updatedCount = Math.max(0, summary.saved - addedCount)
      const totalCount = songs.length
      const feedback = buildRefreshAllFeedback({
        addedCount,
        updatedCount,
        covers: summary.covers,
        lyrics: summary.lyrics,
        totalCount,
        lang: getLanguage(),
      })
      toast.success(feedback.title, {
        description: feedback.description,
        duration: feedback.duration,
      })
    } catch (error) {
      if (
        await handleUnknownWriteOutcome(error, {
          action: '刷新曲库',
          resync: () => get().fetchSongsAfterScan(),
        })
      ) {
        return
      }
      const message = error instanceof Error ? error.message : '刷新失败'
      set({ error: message })
      toast.error(message)
    } finally {
      if (songsOpId === null || songsOpId === fetchOpId) set({ isLoading: false })
    }
  },

  refreshSongPaths: async (paths: string[], labels: RefreshScopeLabels) => {
    const uniquePaths = Array.from(new Set(paths))
    const previousSongs = get().songs
    set({ isRefreshing: true, error: null })
    try {
      if (uniquePaths.length === 0) {
        const feedback = buildRefreshEmptyFeedback(labels, getLanguage())
        toast.success(feedback.title, {
          description: feedback.description,
          duration: feedback.duration,
        })
        return
      }

      const summary = await api.refreshSongsMetadata(uniquePaths)

      // 元数据 / 歌词可能已变化；封面缓存按路径精确失效（见下方 diff），保留未受影响的歌曲。
      // 歌手头像只在资料目录同步确实改写头像缓存时清空，避免刷新单曲时全部头像重新请求。
      refreshLyricsCache()
      if (summary.artist_avatars_changed !== false) clearArtistAvatarCache()
      const songsOpId = ++fetchOpId
      const songs = await api.getSongs()
      // set({ songs }) 会同步重建专辑代表路径表；先记下刷新前代表路径，供下方精确失效。
      const refreshedPathSet = new Set(uniquePaths)
      const previousAlbumCoverPaths = new Set<string>()
      for (const song of get().songs) {
        if (!refreshedPathSet.has(song.path)) continue
        const coverPath = getAlbumCoverPath(albumKeyOfSong(song))
        if (coverPath) previousAlbumCoverPaths.add(coverPath)
      }
      if (songsOpId === fetchOpId) {
        set({ songs })
        void syncLyricOffsetsWithLibrary(songs)
      }

      if (summary.external_covers_changed) {
        // 后端的资料目录同步是全库的：本次刷新可能顺带导入/清除了其他歌曲的封面。
        // 此时无法从局部路径推出全部受影响缓存，直接全量失效并重载当前歌曲。
        clearCoverStoreCache()
      } else {
        // 刷新选中路径（封面更新）、刷新后消失的路径（删除/迁移旧路径）与新增路径（迁移新路径）
        // 精确失效；其余仍存在且未参与刷新的歌曲封面缓存保持不变，避免无谓重取。
        const previousPaths = new Set(previousSongs.map((song) => song.path))
        const nextPaths = new Set(songs.map((song) => song.path))
        const invalidatedPaths = new Set(uniquePaths)
        for (const path of previousPaths) {
          if (!nextPaths.has(path)) invalidatedPaths.add(path)
        }
        for (const path of nextPaths) {
          if (!previousPaths.has(path)) invalidatedPaths.add(path)
        }
        // 专辑封面按共享代表路径缓存：刷新其中任意一首都要让所属专辑的缓存失效，
        // 否则其余歌曲仍会读取旧专辑图；旧/新专辑归属都纳入，覆盖歌曲换专辑的情况。
        const invalidatedAlbumKeys = new Set<string>()
        for (const song of previousSongs) {
          if (invalidatedPaths.has(song.path)) invalidatedAlbumKeys.add(albumKeyOfSong(song))
        }
        for (const song of songs) {
          if (invalidatedPaths.has(song.path)) invalidatedAlbumKeys.add(albumKeyOfSong(song))
        }
        // 代表路径表由曲库派生且保持稳定；刷新会改变专辑封面内容，需把新旧代表路径都纳入失效。
        for (const albumKey of invalidatedAlbumKeys) {
          const coverPath = getAlbumCoverPath(albumKey)
          if (coverPath) invalidatedPaths.add(coverPath)
        }
        for (const path of previousAlbumCoverPaths) invalidatedPaths.add(path)
        invalidateCoverStoreCacheForPaths(invalidatedPaths)
      }

      // 标签里的歌手名变化时同步自定义歌手封面映射（映射里可能引用已不存在的歌手键）
      if (MAIN_INTERFACE_ENABLED) void get().fetchArtistCovers()
      reloadCurrentCover()

      const feedback = buildRefreshSongPathsFeedback(summary, labels, getLanguage())
      toast.success(feedback.title, {
        description: feedback.description,
        duration: feedback.duration,
      })
      log('刷新界面', buildRefreshLogSummary(labels, summary))
    } catch (error) {
      if (
        await handleUnknownWriteOutcome(error, {
          action: '刷新歌曲信息',
          resync: () => get().fetchSongsAfterScan(),
        })
      ) {
        return
      }
      const message = error instanceof Error ? error.message : '刷新失败'
      set({ error: message })
      toast.error(message)
    } finally {
      set({ isRefreshing: false })
    }
  },

  // `unhideWhenLiked`：喜欢列表会过滤掉隐藏歌曲，因此对隐藏歌曲点喜欢时
  // 必须同时取消隐藏，否则用户点了爱心却在「我喜欢」里看不到。
  // 默认开启：任何入口喜欢隐藏歌曲都会自动恢复显示；对未隐藏的歌曲无任何影响。
  toggleLike: async (path: string, unhideWhenLiked = true) => {
    // per-path 串行化：避免乐观更新+回滚在交叉执行时基于错误的当前值回滚
    return mutex(path, async () => {
      const prev = get()
      const newLiked = !prev.likedPaths.has(path)
      const prevLiked = new Set(prev.likedPaths)
      const prevHidden = new Set(prev.hiddenPaths)
      const shouldUnhide = unhideWhenLiked && prevHidden.has(path) && newLiked

      log('点击喜欢', `${newLiked ? '添加' : '取消'}: ${fileNameFromPath(path)}`, undefined, {
        fields: {
          path,
          file: fileNameFromPath(path),
          action: newLiked ? 'like' : 'unlike',
          wasHidden: prev.hiddenPaths.has(path),
        },
      })

      // 乐观更新：先更新 UI 状态
      const newLikedPaths = new Set(prev.likedPaths)
      if (newLiked) {
        newLikedPaths.add(path)
      } else {
        newLikedPaths.delete(path)
      }
      set({ likedPaths: newLikedPaths })

      // unhideSong 是否已在后端成功（决定补偿对象与回滚范围）
      let unhid = false

      try {
        // 隐藏歌曲被加入喜欢时同时取消隐藏（仅当它确实处于隐藏状态）
        if (shouldUnhide) {
          await api.unhideSong(path)
          unhid = true
          const newHiddenPaths = new Set(prevHidden)
          newHiddenPaths.delete(path)
          set({ hiddenPaths: newHiddenPaths })
          toast.success('已恢复歌曲到本地音乐')
        }

        await api.toggleLike(path, newLiked)
        log('后台执行', `toggleLike(${path}, ${newLiked})`)

        if (newLiked) {
          toast('已添加到喜欢', { duration: 2000 })
        } else {
          toast.info('已从喜欢列表移除')
        }
      } catch (error) {
        let compensated = false
        // 补偿：unhide 已在后端成功、toggleLike 失败 → 反向 hideSong 把后端恢复为隐藏，
        // 使后端回到操作前状态；补偿成功后本地整体回滚即与后端一致。
        if (unhid) {
          try {
            await api.hideSong(path)
            compensated = true
          } catch (compError) {
            const compMsg = compError instanceof Error ? compError.message : '隐藏补偿失败'
            log('喜欢操作补偿失败', compMsg)
          }
          if (!compensated) {
            // 补偿也失败：后端实际状态不可知，重新拉取以后端为准覆盖本地
            await Promise.allSettled([get().fetchLikedPaths(), get().fetchHiddenPaths()])
          }
        }

        // 仅在无需补偿或补偿成功时回滚本地乐观更新；补偿失败后的重同步已覆盖本地
        if (!unhid || compensated) {
          set({ likedPaths: prevLiked })
          if (unhid) set({ hiddenPaths: prevHidden })
        }

        const message = error instanceof Error ? error.message : '操作失败'
        log('喜欢操作失败', message)
        toast.error(message)
      }
    })
  },

  toggleHidden: async (path: string, shouldRemoveLike: boolean = false) => {
    // per-path 串行化：避免乐观更新+回滚在交叉执行时基于错误的当前值回滚
    return mutex(path, async () => {
      const prev = get()
      const newHidden = !prev.hiddenPaths.has(path)
      const prevHidden = new Set(prev.hiddenPaths)
      const prevLiked = new Set(prev.likedPaths)

      log('点击隐藏', `${newHidden ? '隐藏' : '显示'}: ${fileNameFromPath(path)}`, undefined, {
        fields: {
          path,
          file: fileNameFromPath(path),
          action: newHidden ? 'hide' : 'unhide',
          wasLiked: prev.likedPaths.has(path),
        },
      })

      // 乐观更新：先更新 UI 状态
      const newHiddenPaths = new Set(prev.hiddenPaths)
      if (newHidden) {
        newHiddenPaths.add(path)
      } else {
        newHiddenPaths.delete(path)
      }
      set({ hiddenPaths: newHiddenPaths })

      let likeRemoved = false
      // 是否已发起取消喜欢请求（不论成功与否）：用于失败时判断补偿对象
      let unlikeAttempted = false
      try {
        if (newHidden) {
          await api.hideSong(path)
          log('后台执行', `hideSong(${path})`)

          // 如果需要同时取消喜欢
          if (shouldRemoveLike && prevLiked.has(path)) {
            unlikeAttempted = true
            await api.toggleLike(path, false)
            const newLikedPaths = new Set(get().likedPaths)
            newLikedPaths.delete(path)
            set({ likedPaths: newLikedPaths })
            likeRemoved = true
          }

          toast('已隐藏歌曲', {
            duration: 5000,
            action: {
              label: '撤销',
              onClick: () => {
                void (async () => {
                  await get().toggleHidden(path)
                  if (likeRemoved) await get().toggleLike(path, true)
                })()
              },
            },
          })
        } else {
          await api.unhideSong(path)
          log('后台执行', `unhideSong(${path})`)
          toast.success('已恢复歌曲')
        }
      } catch (error) {
        let compensated = false
        // 补偿：hideSong 已在后端成功、取消喜欢失败 → 反向 toggleLike(true) 把后端恢复为喜欢。
        // 此时后端仍处于隐藏状态，本地保留隐藏、仅恢复喜欢，避免与后端分叉。
        if (newHidden && unlikeAttempted) {
          try {
            await api.toggleLike(path, true)
            compensated = true
          } catch (compError) {
            const compMsg = compError instanceof Error ? compError.message : '恢复喜欢补偿失败'
            log('隐藏操作补偿失败', compMsg)
          }
          if (!compensated) {
            // 补偿也失败：后端实际状态不可知，重新拉取以后端为准覆盖本地
            await Promise.allSettled([get().fetchLikedPaths(), get().fetchHiddenPaths()])
          }
        }

        if (compensated) {
          // 补偿成功：后端 hidden=true、liked=true；本地保留隐藏，恢复原喜欢状态
          set({ likedPaths: prevLiked })
        } else if (!(newHidden && unlikeAttempted)) {
          // hideSong 自身失败 / 取消隐藏失败：后端未变，整体回滚本地
          set({ hiddenPaths: prevHidden })
          if (likeRemoved) set({ likedPaths: prevLiked })
        }
        // 补偿失败分支：重同步已覆盖本地，不再回滚

        const message = error instanceof Error ? error.message : '操作失败'
        log('隐藏操作失败', message)
        toast.error(message)
      }
    })
  },

  batchToggleLike: async (paths, liked, options) => {
    if (paths.length === 0) return
    log('批量喜欢', `${liked ? '添加' : '取消'} ${paths.length} 首`, undefined, {
      fields: { action: liked ? 'like' : 'unlike', count: paths.length },
    })
    // 乐观更新：喜欢隐藏歌曲时一并取消隐藏（否则「我喜欢」列表过滤后看不到它）
    const currentHidden = get().hiddenPaths
    const hiddenTargets = liked ? paths.filter((p) => currentHidden.has(p)) : []
    const newLikedPaths = new Set(get().likedPaths)
    paths.forEach((p) => {
      if (liked) newLikedPaths.add(p)
      else newLikedPaths.delete(p)
    })
    const newHiddenPaths = new Set(currentHidden)
    hiddenTargets.forEach((p) => newHiddenPaths.delete(p))
    set(
      hiddenTargets.length > 0
        ? { likedPaths: newLikedPaths, hiddenPaths: newHiddenPaths }
        : { likedPaths: newLikedPaths }
    )

    // H1+M3 修复：用 per-path mutex 串行化避免与单首 toggleLike 竞态；
    // 用 allSettled 等所有请求完成后再决定回滚，避免 in-flight 请求与 fetchLikedPaths 竞态
    let unhideFailed = false
    const [likeResults, unhideResult] = await Promise.all([
      Promise.allSettled(paths.map((p) => mutex(p, () => api.toggleLike(p, liked)))),
      hiddenTargets.length > 0
        ? mutex('__batch_unhide__', () => api.unhideSongsBatch(hiddenTargets)).then(
            () => null,
            () => new Error('unhide failed')
          )
        : Promise.resolve(null),
    ])
    if (unhideResult) {
      unhideFailed = true
      await get().fetchHiddenPaths()
      log('批量喜欢自动恢复失败', `${hiddenTargets.length} 首`, unhideResult.message)
    } else if (hiddenTargets.length > 0) {
      log('喜欢隐藏歌曲自动恢复', `${hiddenTargets.length} 首`)
    }
    const failed = likeResults.filter((r) => r.status === 'rejected')
    if (failed.length > 0) {
      await get().fetchLikedPaths()
      log('批量喜欢部分失败', `${failed.length}/${paths.length}`)
      toast.error(`部分失败 ${failed.length}/${paths.length}`)
    } else if (!options?.silent) {
      toast.success(
        hiddenTargets.length > 0 && !unhideFailed
          ? `已${liked ? '添加' : '取消'}喜欢 ${paths.length} 首，并恢复 ${hiddenTargets.length} 首隐藏歌曲`
          : `已${liked ? '添加' : '取消'}喜欢 ${paths.length} 首`
      )
    }
  },

  batchToggleHidden: async (paths, hidden) => {
    if (paths.length === 0) return
    log('批量隐藏', `${hidden ? '隐藏' : '恢复'} ${paths.length} 首`, undefined, {
      fields: { action: hidden ? 'hide' : 'unhide', count: paths.length },
    })
    const newHiddenPaths = new Set(get().hiddenPaths)
    paths.forEach((p) => {
      if (hidden) newHiddenPaths.add(p)
      else newHiddenPaths.delete(p)
    })
    set({ hiddenPaths: newHiddenPaths })

    try {
      if (hidden) {
        await api.hideSongsBatch(paths)
      } else {
        await api.unhideSongsBatch(paths)
      }
      toast.success(
        `已${hidden ? '隐藏' : '恢复'} ${paths.length} 首`,
        hidden
          ? {
              action: {
                label: '撤销',
                onClick: () => {
                  void get().batchToggleHidden(paths, false)
                },
              },
            }
          : undefined
      )
    } catch (error) {
      await get().fetchHiddenPaths()
      const message = error instanceof Error ? error.message : '批量操作失败'
      log('批量隐藏失败', message)
      toast.error(message)
    }
  },

  unhidePathsSilently: async (paths) => {
    const hidden = get().hiddenPaths
    const targets = Array.from(new Set(paths.filter((p) => hidden.has(p))))
    if (targets.length === 0) return 0
    try {
      await api.unhideSongsBatch(targets)
      set((state) => {
        const next = new Set(state.hiddenPaths)
        targets.forEach((p) => next.delete(p))
        return { hiddenPaths: next }
      })
      log('自动恢复隐藏歌曲', `${targets.length} 首`)
      return targets.length
    } catch (error) {
      log(
        '自动恢复隐藏歌曲失败',
        `${targets.length} 首`,
        error instanceof Error ? error.message : String(error)
      )
      return 0
    }
  },
}))

// 专辑代表封面路径由曲库歌曲 + 隐藏列表统一派生：每次变化同步重建，避免组件首渲染顺序决定缓存路径
useLibraryStore.subscribe((state, prev) => {
  if (state.songs !== prev.songs || state.hiddenPaths !== prev.hiddenPaths) {
    syncAlbumCoverPaths(state.songs, state.hiddenPaths)
  }
})

// 让随机热播能同步读到最新播放次数（由 libraryStore 主动注册，避免静态循环依赖）
setHotPlayCountsProvider(() => useLibraryStore.getState().playCounts)
