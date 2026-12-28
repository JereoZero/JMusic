import { useCallback, useEffect, useRef } from 'react'
import { useCoverStore } from '../stores/coverStore'
import { usePlayerStore } from '../stores/playerStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { useLibraryStore } from '../stores/libraryStore'
import { loadLyricSource } from '../utils/lyricsCache'
import { parseLrc, cacheParsedLyrics } from '../utils/lyricsParser'
import { preblurMiniControlCover } from '../utils/miniControlBlur'
import { prefetchCovers } from '../hooks/useSongCover'
import { prefetchAlbumCovers, type AlbumCoverTarget } from '../utils/albumCoverPrefetch'
import { albumKeyOfSong } from '../utils/albums'
import { buildLibraryIndex, sortAlbumsList, sortArtistsList } from '../utils/librarySelectors'
import { sortSongs } from '../utils/songSort'
import type { Song, ViewType } from '../types'
import {
  VIEW_LOADERS,
  IDLE_PRIORITY_PREFETCH_LOADERS,
  IDLE_COMMON_PREFETCH_LOADERS,
  IDLE_COLD_PREFETCH_LOADERS,
  WARMUP_TIMING,
} from '../app/viewLoaders'

/** 曲库尚未加载完成时，封面预取的重试次数与间隔 */
const COVER_RETRY_ATTEMPTS = 10
const COVER_RETRY_GAP_MS = 1000

/** 侧栏悬停预览预热：每类网格取前两行（小批，仅在用户已指向该视图时触发） */
const GRID_HOVER_PREVIEW_COUNT = 12
/** 歌单网格首屏预热数量 */
const PLAYLIST_PREVIEW_COUNT = 30

export interface CoverWarmupTargets {
  /** 默认本地列表（播放次数降序）首屏 112px 行内图标（按专辑收敛） */
  localPreviewTargets: AlbumCoverTarget[]
  /** 专辑网格默认排序（歌曲数降序）首屏 512px 封面 */
  albumTargets: AlbumCoverTarget[]
  /** 歌手网格默认排序（歌曲数降序）首屏 512px 封面（缺头像时回退专辑封面） */
  artistTargets: AlbumCoverTarget[]
  /** 侧栏悬停时优先预热的前两行网格封面 */
  gridPreviewTargets: AlbumCoverTarget[]
}

function uniquePaths(paths: Array<string | undefined | null>): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const path of paths) {
    if (!path || seen.has(path)) continue
    seen.add(path)
    result.push(path)
  }
  return result
}

/** 按专辑键收敛歌曲列表预热目标：同一专辑只预热其代表曲目路径 */
function albumTargetsFromSongs(songs: Song[]): AlbumCoverTarget[] {
  const seen = new Set<string>()
  const result: AlbumCoverTarget[] = []
  for (const song of songs) {
    if (!song.path) continue
    const albumKey = albumKeyOfSong(song)
    if (seen.has(albumKey)) continue
    seen.add(albumKey)
    result.push({ albumKey, path: song.path })
  }
  return result
}

function uniqueAlbumTargets(targets: AlbumCoverTarget[]): AlbumCoverTarget[] {
  const seen = new Set<string>()
  const result: AlbumCoverTarget[] = []
  for (const target of targets) {
    if (!target.albumKey || !target.path || seen.has(target.albumKey)) continue
    seen.add(target.albumKey)
    result.push(target)
  }
  return result
}

/**
 * 生成与界面默认视图一致的首屏封面预热目标：
 * - 本地列表：与 LocalView 相同（隐藏项剔除，按播放次数降序、同次数按标题）；
 * - 专辑 / 歌手网格：与 useAlbumsBrowse 默认排序相同（歌曲数降序）。
 * 旧版预热用未排序分组 + 默认 small 尺寸，既对不上网格首屏、也没有预热到 512px。
 * 这里只取首屏少量封面，不启动全曲库后台洪水预热，避免与首屏渲染/交互抢 IPC。
 */
export function buildCoverWarmupTargets(
  songs: Song[],
  hiddenPaths?: Set<string>,
  playCounts?: Map<string, number>
): CoverWarmupTargets {
  const visibleSongs =
    hiddenPaths && hiddenPaths.size > 0
      ? songs.filter((song) => !hiddenPaths.has(song.path))
      : songs
  // 与专辑 / 歌手网格使用同一份可见曲库派生分组，避免预热已隐藏专辑的封面
  const { albums, artists } = buildLibraryIndex(visibleSongs)
  const topAlbums = sortAlbumsList(albums, 'count').slice(0, WARMUP_TIMING.coverMaxAlbums)
  const topArtists = sortArtistsList(artists, 'count').slice(0, WARMUP_TIMING.coverMaxArtists)
  const localSorted = sortSongs(
    visibleSongs,
    {
      titleSort: 'default',
      artistSort: 'default',
      albumSort: 'default',
      likeSort: 'default',
      playCountSort: 'count-desc',
      durationSort: 'default',
    },
    null,
    playCounts
  )
  const localPreviewTargets = albumTargetsFromSongs(
    localSorted.slice(0, WARMUP_TIMING.coverMaxLocalPreview)
  )
  const albumTargets: AlbumCoverTarget[] = topAlbums.map((album) => ({
    albumKey: album.key,
    path: album.coverSong.path,
  }))
  const artistTargets: AlbumCoverTarget[] = topArtists.map((artist) => ({
    albumKey: albumKeyOfSong(artist.coverSong),
    path: artist.coverSong.path,
  }))

  return {
    localPreviewTargets,
    albumTargets: uniqueAlbumTargets(albumTargets),
    artistTargets: uniqueAlbumTargets(artistTargets),
    gridPreviewTargets: uniqueAlbumTargets([
      ...albumTargets.slice(0, GRID_HOVER_PREVIEW_COUNT),
      ...artistTargets.slice(0, GRID_HOVER_PREVIEW_COUNT),
    ]),
  }
}

function playlistPreviewPaths(playlists: Array<{ cover_path?: string | null }>): string[] {
  return uniquePaths(
    playlists.slice(0, PLAYLIST_PREVIEW_COUNT).map((playlist) => playlist.cover_path ?? undefined)
  )
}

/**
 * 首屏绘制完成后的低优先级预热（#178 / #258 / S5-14）：
 *
 * 1. effect 挂载后立即并行请求 mini / 歌词、常用视图、冷门视图与弹层 chunk，
 *    避免冷启动后马上切页还要等动态 import 返回；
 * 2. 常用 chunk 完成后立即预取歌单摘要数据；封面预取稍后启动但仍尽早开始；
 * 3. 首屏封面预热只做少量且与界面真实尺寸/默认排序一致：本地列表前 24 个 112px 行内图标，
 *    专辑 / 歌手网格默认排序前 24 个 512px 封面（小批并发），歌单摘要就绪后预告歌单首屏。
 *    不在此处批量拉取歌手在线头像或全曲库后台小图，避免启动阶段与首屏交互争抢 IPC；
 *    列表滚动由 useSongListCoverPrefetch 随可视窗口向前预取，配合按容量限额的封面缓存不再反复淘汰；
 * 4. 首批完成后顺带烘焙 mini 玻璃底图、预取当前歌曲歌词原文并完成解析入缓存。
 *
 * loader 幂等，重复调用不会重复加载；可被卸载中断。
 */
export function useStartupWarmup() {
  const coverTargetsCacheRef = useRef<{
    songs: Song[]
    hiddenPaths: Set<string>
    playCounts: Map<string, number>
    targets: CoverWarmupTargets
  } | null>(null)
  const getCoverWarmupTargetsCached = useCallback(
    (songs: Song[], hiddenPaths: Set<string>, playCounts: Map<string, number>) => {
      const cached = coverTargetsCacheRef.current
      if (
        cached &&
        cached.songs === songs &&
        cached.hiddenPaths === hiddenPaths &&
        cached.playCounts === playCounts
      ) {
        return cached.targets
      }
      const targets = buildCoverWarmupTargets(songs, hiddenPaths, playCounts)
      coverTargetsCacheRef.current = { songs, hiddenPaths, playCounts, targets }
      return targets
    },
    []
  )

  useEffect(() => {
    let cancelled = false
    const timers = new Set<number>()

    const schedule = (fn: () => void, delay: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        if (!cancelled) fn()
      }, delay)
      timers.add(timer)
    }

    const loadParallel = (loaders: Array<() => Promise<unknown>>) =>
      Promise.allSettled(loaders.map((loader) => loader()))

    let coverRetryAttempts = 0
    const prefetchCoverBatch = () => {
      const libraryState = useLibraryStore.getState()
      const songs = libraryState.songs
      if (!songs.length) {
        // 曲库初始加载是异步的：稍后重试，直到有数据或达到上限
        coverRetryAttempts += 1
        if (coverRetryAttempts <= COVER_RETRY_ATTEMPTS) {
          schedule(prefetchCoverBatch, COVER_RETRY_GAP_MS)
        }
        return
      }

      const targets = getCoverWarmupTargetsCached(
        songs,
        libraryState.hiddenPaths,
        libraryState.playCounts
      )

      // 1) 默认本地列表首屏：112px 行内小图立即入队（同专辑共用代表路径）
      if (targets.localPreviewTargets.length > 0) {
        prefetchAlbumCovers(targets.localPreviewTargets)
      }

      // 2) 专辑 / 歌手网格首屏：512px，小批错峰，首批优先覆盖默认排序最前面的卡片
      const gridTargets = uniqueAlbumTargets([...targets.albumTargets, ...targets.artistTargets])
      let gridCursor = 0
      const feedGrid = () => {
        if (cancelled || gridCursor >= gridTargets.length) return
        prefetchAlbumCovers(
          gridTargets.slice(gridCursor, gridCursor + WARMUP_TIMING.coverBatchSize),
          { size: 'xlarge' }
        )
        gridCursor += WARMUP_TIMING.coverBatchSize
        schedule(feedGrid, WARMUP_TIMING.coverGapMs)
      }
      if (gridTargets.length > 0) feedGrid()
    }

    const runWarmup = async () => {
      // 所有 chunk 立即并行请求：动态 import 只触发模块加载，不阻塞首屏渲染；
      // 用户启动后立刻点任意视图也能复用正在进行的同一 chunk 请求。
      const priorityTask = loadParallel(IDLE_PRIORITY_PREFETCH_LOADERS)
      const commonTask = loadParallel(IDLE_COMMON_PREFETCH_LOADERS).then(() => {
        if (cancelled) return
        // 歌单摘要预热：首次打开歌单页直接有数据，不再先闪骨架等 getPlaylists
        const playlistState = usePlaylistStore.getState()
        let playlistTask: Promise<unknown> = Promise.resolve()
        if (playlistState.playlists.length === 0 && !playlistState.isLoading) {
          playlistTask = Promise.resolve(playlistState.fetchPlaylists()).catch(() => undefined)
        }
        // 歌单封面同样用 512px 档，数据就绪后预热首屏，避免首次进入歌单页逐张单请求
        void playlistTask.then(() => {
          if (cancelled) return
          const coverPaths = playlistPreviewPaths(usePlaylistStore.getState().playlists)
          if (coverPaths.length > 0) prefetchCovers(coverPaths, { size: 'xlarge' })
        })
        schedule(prefetchCoverBatch, WARMUP_TIMING.coverStartDelay)
      })
      const coldTask = loadParallel(IDLE_COLD_PREFETCH_LOADERS)

      await priorityTask
      if (cancelled) return

      // mini：封面一旦就绪就提前烘焙按钮玻璃底图，鼠标靠近前已可用
      const coverState = useCoverStore.getState()
      const cover = coverState.xlargeCover ?? coverState.cover
      if (cover) void preblurMiniControlCover(cover)

      // 歌词：预取当前歌曲歌词原文，并同步完成解析入缓存，首次打开歌词页不再等待 IPC 与解析
      const currentSong = usePlayerStore.getState().currentSong
      const path = currentSong?.path
      if (path) {
        void loadLyricSource(path)
          .then((source) => {
            if (cancelled) return
            cacheParsedLyrics(
              path,
              source?.content ? parseLrc(source.content, source.translation) : []
            )
          })
          .catch(() => {})
      }

      await Promise.allSettled([commonTask, coldTask])
    }

    void runWarmup()

    return () => {
      cancelled = true
      timers.forEach((timer) => window.clearTimeout(timer))
      timers.clear()
    }
  }, [getCoverWarmupTargetsCached])

  // 侧栏悬停 / 聚焦时按视图预加载对应 chunk，并提前预热该视图首屏封面
  const prefetchView = useCallback(
    (view: ViewType) => {
      const loader = VIEW_LOADERS[view]
      if (loader) void loader().catch(() => {})
      const libraryState = useLibraryStore.getState()
      const songs = libraryState.songs
      if (!songs.length) return

      if (view === 'albums') {
        const targets = getCoverWarmupTargetsCached(
          songs,
          libraryState.hiddenPaths,
          libraryState.playCounts
        )
        if (targets.gridPreviewTargets.length > 0) {
          prefetchAlbumCovers(targets.gridPreviewTargets, { size: 'xlarge' })
        }
      } else if (view === 'local') {
        const targets = getCoverWarmupTargetsCached(
          songs,
          libraryState.hiddenPaths,
          libraryState.playCounts
        )
        if (targets.localPreviewTargets.length > 0) {
          prefetchAlbumCovers(targets.localPreviewTargets)
        }
      } else if (view === 'playlists') {
        const coverPaths = playlistPreviewPaths(usePlaylistStore.getState().playlists)
        if (coverPaths.length > 0) prefetchCovers(coverPaths, { size: 'xlarge' })
      }
    },
    [getCoverWarmupTargetsCached]
  )

  return { prefetchView }
}
