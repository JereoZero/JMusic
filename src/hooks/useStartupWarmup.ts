import { useCallback, useEffect, useRef } from 'react'
import { useCoverStore } from '../stores/coverStore'
import { usePlayerStore } from '../stores/playerStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { useLibraryStore } from '../stores/libraryStore'
import { loadLyricSource } from '../utils/lyricsCache'
import { parseLrc, cacheParsedLyrics } from '../utils/lyricsParser'
import { preblurMiniControlCover } from '../utils/miniControlBlur'
import { prefetchCovers, subscribeCoverCacheInvalidation } from '../hooks/useSongCover'
import {
  customArtistCoverTarget,
  prefetchAlbumCovers,
  type AlbumCoverTarget,
} from '../utils/albumCoverPrefetch'
import { albumKeyOfSong } from '../utils/albums'
import { isUnsupportedPlaceholderSong } from '../utils/audioFormats'
import type { Artist } from '../utils/artists'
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

/** 侧栏悬停预览预热：每类网格取前两行（小批，仅在用户已指向该视图时触发） */
const GRID_HOVER_PREVIEW_COUNT = 12
/** 歌单网格首屏预热数量 */
const PLAYLIST_PREVIEW_COUNT = 30

export interface CoverWarmupTargets {
  /** 默认本地列表（播放次数降序）首屏 112px 行内图标（按专辑收敛） */
  localPreviewTargets: AlbumCoverTarget[]
  /** 全曲库可见专辑的 112px 行内图标（按本地列表默认排序，首屏之后分批预热） */
  localAllTargets: AlbumCoverTarget[]
  /** 专辑网格默认排序（歌曲数降序）首屏 512px 封面 */
  albumTargets: AlbumCoverTarget[]
  /** 歌手网格默认排序（歌曲数降序）首屏 512px 封面（缺头像时回退专辑封面） */
  artistTargets: AlbumCoverTarget[]
  /** 专辑 / 歌手网格全部可见封面的 512px 目标（首屏目标优先，其后渐进补齐） */
  gridAllTargets: AlbumCoverTarget[]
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

/** 当前曲库全部专辑键 → 封面代表曲目路径，用于扫描/新增曲目后只预热变化的专辑 */
function snapshotAlbumCoverPaths(songs: Song[]): Map<string, string> {
  const { albums } = buildLibraryIndex(
    songs.filter((song) => !isUnsupportedPlaceholderSong(song.artist, song.album))
  )
  const map = new Map<string, string>()
  for (const album of albums) {
    if (album.coverSong?.path) map.set(album.key, album.coverSong.path)
  }
  return map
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
 * 生成与界面默认视图一致的首屏封面预热目标，以及首屏之后渐进补齐的完整目标列表：
 * - 本地列表：与 LocalView 相同（隐藏项剔除，按播放次数降序、同次数按标题）；
 * - 专辑 / 歌手网格：与 useAlbumsBrowse 默认排序相同（歌曲数降序）。
 * 旧版预热用未排序分组 + 默认 small 尺寸，既对不上网格首屏、也没有预热到 512px。
 * 首屏目标保持精简；完整目标由启动预热在首屏之后按小批、低优先级错峰预热，
 * 这样拖动右侧滚动条跨越大片未访问曲目时也有现成的高清封面，不靠拖动中临时生成。
 */
export function buildCoverWarmupTargets(
  songs: Song[],
  hiddenPaths?: Set<string>,
  playCounts?: Map<string, number>,
  artistCovers?: Record<string, string>
): CoverWarmupTargets {
  // 不支持格式占位（「无法播放 / 不支持的格式」）不参与任何封面预热/回退：
  // 既包括隐藏列表目标，也包括用户手动取消隐藏后重新进入可见列表的占位；
  // 可播放但元数据提取失败（Unknown Artist / Unknown Album）的歌曲保留。
  const eligibleSongs = songs.filter(
    (song) => !isUnsupportedPlaceholderSong(song.artist, song.album)
  )
  const visibleSongs =
    hiddenPaths && hiddenPaths.size > 0
      ? eligibleSongs.filter((song) => !hiddenPaths.has(song.path))
      : eligibleSongs
  // 与专辑 / 歌手网格使用同一份可见曲库派生分组，避免预热已隐藏专辑的封面
  const { albums, artists } = buildLibraryIndex(visibleSongs)
  const sortedAlbums = sortAlbumsList(albums, 'count')
  const sortedArtists = sortArtistsList(artists, 'count')
  const topAlbums = sortedAlbums.slice(0, WARMUP_TIMING.coverMaxAlbums)
  const topArtists = sortedArtists.slice(0, WARMUP_TIMING.coverMaxArtists)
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
  // 隐藏列表仍走 SongList：把仅含隐藏歌曲的专辑补在小图预热末尾，隐藏页拖动同样不出现占位图
  const hiddenTargets =
    hiddenPaths && hiddenPaths.size > 0
      ? albumTargetsFromSongs(
          eligibleSongs.filter((song) => song.path && hiddenPaths.has(song.path))
        )
      : []
  const localAllTargets = uniqueAlbumTargets([
    ...albumTargetsFromSongs(localSorted),
    ...hiddenTargets,
  ])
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
  const allAlbumTargets: AlbumCoverTarget[] = sortedAlbums.map((album) => ({
    albumKey: album.key,
    path: album.coverSong.path,
  }))
  const allArtistTargets: AlbumCoverTarget[] = sortedArtists.map((artist) => ({
    albumKey: albumKeyOfSong(artist.coverSong),
    path: artist.coverSong.path,
  }))
  // 歌手自定义头像封面按原始歌曲路径 xlarge 缓存：必须与兜底专辑封面一起预热，
  // 否则滚到该歌手时先显示默认封面、再跳成自定义封面。映射曲目不属于该歌手时忽略（与界面口径一致）。
  const artistEntriesFor = (list: Artist[]): AlbumCoverTarget[] =>
    list.flatMap((artist) => {
      const base: AlbumCoverTarget = {
        albumKey: albumKeyOfSong(artist.coverSong),
        path: artist.coverSong.path,
      }
      const customPath = artistCovers?.[artist.key]
      if (
        !customPath ||
        customPath === artist.coverSong.path ||
        !artist.songs.some((song) => song.path === customPath)
      ) {
        return [base]
      }
      return [base, customArtistCoverTarget(artist, customPath)]
    })
  const topArtistEntries = artistEntriesFor(topArtists)
  const restArtistEntries = artistEntriesFor(sortedArtists.slice(WARMUP_TIMING.coverMaxArtists))

  return {
    localPreviewTargets,
    localAllTargets,
    albumTargets: uniqueAlbumTargets(albumTargets),
    artistTargets: uniqueAlbumTargets(artistTargets),
    // 首屏（默认歌手页）与前 24 张专辑先到；歌手默认封面后紧跟各自自定义封面；
    // 其余歌手回退封面、其余专辑依次渐进补齐
    gridAllTargets: uniqueAlbumTargets([
      ...albumTargets,
      ...topArtistEntries,
      ...restArtistEntries,
      ...allArtistTargets,
      ...allAlbumTargets,
    ]),
    gridPreviewTargets: uniqueAlbumTargets([
      ...albumTargets.slice(0, GRID_HOVER_PREVIEW_COUNT),
      ...artistEntriesFor(topArtists.slice(0, GRID_HOVER_PREVIEW_COUNT)),
    ]),
  }
}

function playlistCoverPaths(playlists: Array<{ cover_path?: string | null }>): string[] {
  return uniquePaths(playlists.map((playlist) => playlist.cover_path ?? undefined))
}

function playlistPreviewPaths(playlists: Array<{ cover_path?: string | null }>): string[] {
  return playlistCoverPaths(playlists).slice(0, PLAYLIST_PREVIEW_COUNT)
}

/**
 * 首屏绘制完成后的低优先级预热（#178 / #258 / S5-14）：
 *
 * 1. effect 挂载后立即并行请求 mini / 歌词、常用视图、冷门视图与弹层 chunk，
 *    避免冷启动后马上切页还要等动态 import 返回；
 * 2. 常用 chunk 完成后立即预取歌单摘要数据；封面预取稍后启动但仍尽早开始；
 * 3. 首屏封面预热只做少量且与界面真实尺寸/默认排序一致：本地列表前 24 个 112px 行内图标，
 *    专辑 / 歌手网格默认排序前 24 个 512px 封面（小批并发），歌单摘要就绪后预告歌单首屏。
 *    首屏之后继续按小批错峰渐进补齐全曲库可见专辑的 112px 行内图标与 512px 网格封面
 *    （每批之间有间隔，不阻塞首屏渲染或切页）；这样拖动右侧滚动条直接跨越大段未访问曲目时，
 *    列表与网格都有已缓存的清晰封面，避免运动中出现占位图或等停下才补齐；
 *    当前可见窗口仍由 useSongListCoverPrefetch / VirtualCoverGrid 优先批量预取；
 * 4. 首批完成后顺带烘焙 mini 玻璃底图、预取当前歌曲歌词原文并完成解析入缓存。
 *
 * loader 幂等，重复调用不会重复加载；可被卸载中断。
 */
export function useStartupWarmup() {
  const coverTargetsCacheRef = useRef<{
    songs: Song[]
    hiddenPaths: Set<string>
    playCounts: Map<string, number>
    artistCovers: Record<string, string>
    targets: CoverWarmupTargets
  } | null>(null)
  const getCoverWarmupTargetsCached = useCallback(
    (
      songs: Song[],
      hiddenPaths: Set<string>,
      playCounts: Map<string, number>,
      artistCovers: Record<string, string>
    ) => {
      const cached = coverTargetsCacheRef.current
      if (
        cached &&
        cached.songs === songs &&
        cached.hiddenPaths === hiddenPaths &&
        cached.playCounts === playCounts &&
        cached.artistCovers === artistCovers
      ) {
        return cached.targets
      }
      const targets = buildCoverWarmupTargets(songs, hiddenPaths, playCounts, artistCovers)
      coverTargetsCacheRef.current = { songs, hiddenPaths, playCounts, artistCovers, targets }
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

    let coverWarmupStarted = false
    let coverStartGatePassed = false
    let knownAlbumCoverPaths = new Map<string, string>()
    let knownArtistCovers: Record<string, string> = {}
    let artistCoverWarmScheduled = false
    let warmReseedScheduled = false
    // 缓存失效/整体清空会让已入队条目被兑现为 null；旧预热泵必须识别这一代失效并停止，
    // 由重排后的新一轮预热接管，避免两条泵重复请求同一批缩略图互相拖慢。
    let invalidationGeneration = 0

    /** 按预热目标入队：首屏/首次可见小批前台优先，其余全库分批后台错峰 */
    const warmCoverTargets = (targets: CoverWarmupTargets) => {
      const warmInvalidationGeneration = invalidationGeneration
      const isStale = () => cancelled || warmInvalidationGeneration !== invalidationGeneration
      // 1) 默认本地列表首屏：112px 行内小图立即入队（同专辑共用代表路径）
      if (targets.localPreviewTargets.length > 0) {
        prefetchAlbumCovers(targets.localPreviewTargets, { fallback: true })
      }

      // 1.5) 首屏之后：按本地列表默认顺序分批补齐全曲库 112px 行内小图。
      // 单张仅数 KB～十余 KB，载荷小；每批等落定后再排下一批，避免一次把数百个路径塞进后端并行池。
      const localAllTargets = targets.localAllTargets
      let localCursor = 0
      const feedLocal = () => {
        if (isStale() || localCursor >= localAllTargets.length) return
        const chunk = localAllTargets.slice(
          localCursor,
          localCursor + WARMUP_TIMING.coverLocalBatchSize
        )
        localCursor += chunk.length
        void Promise.resolve(prefetchAlbumCovers(chunk, { background: true, fallback: true })).then(
          () => {
            if (isStale() || localCursor >= localAllTargets.length) return
            schedule(feedLocal, WARMUP_TIMING.coverLocalGapMs)
          }
        )
      }
      if (localAllTargets.length > 0) feedLocal()

      // 2) 专辑 / 歌手网格首屏：512px，小批错峰，首批优先覆盖默认排序最前面的卡片；
      // 之后继续按同一节奏补齐全曲库网格封面（首屏目标在前，其余随后），
      // 使任意位置拖拽滚动条时也能命中已经生成并缓存的 512px 清晰封面。
      // 允许少量后台批次并行以缩短冷启动后全库封面就绪窗口，但每个批次落定后隔一段再补位，
      // 上限为 coverGridConcurrency，避免无节制洪峰影响当前可见窗口预取与交互。
      const gridTargets = targets.gridAllTargets
      let gridCursor = 0
      let gridInFlight = 0
      let gridPumpScheduled = false
      function queueGridPump(delay: number) {
        if (isStale() || gridPumpScheduled) return
        gridPumpScheduled = true
        schedule(() => {
          gridPumpScheduled = false
          if (isStale()) return
          pumpGrid()
        }, delay)
      }
      function pumpGrid() {
        if (isStale()) return
        while (
          gridInFlight < WARMUP_TIMING.coverGridConcurrency &&
          gridCursor < gridTargets.length
        ) {
          const firstBatch = gridCursor === 0
          const chunk = gridTargets.slice(gridCursor, gridCursor + WARMUP_TIMING.coverBatchSize)
          gridCursor += chunk.length
          gridInFlight += 1
          void Promise.resolve(
            prefetchAlbumCovers(chunk, {
              size: 'xlarge',
              background: !firstBatch,
              fallback: true,
            })
          ).then(() => {
            gridInFlight -= 1
            if (isStale() || gridCursor >= gridTargets.length) return
            queueGridPump(WARMUP_TIMING.coverGapMs)
          })
        }
      }
      if (gridTargets.length > 0) pumpGrid()
    }

    const startInitialCoverWarmup = () => {
      const libraryState = useLibraryStore.getState()
      const songs = libraryState.songs
      if (!songs.length) return
      coverWarmupStarted = true
      knownAlbumCoverPaths = snapshotAlbumCoverPaths(songs)
      knownArtistCovers = libraryState.artistCovers ?? {}
      const targets = getCoverWarmupTargetsCached(
        songs,
        libraryState.hiddenPaths,
        libraryState.playCounts,
        libraryState.artistCovers
      )
      warmCoverTargets(targets)
    }

    /** 扫描/导入后曲库变化：仅对新增或封面代表路径变化的专辑增量预热，不重跑全库 */
    const warmChangedAlbumTargets = () => {
      const libraryState = useLibraryStore.getState()
      const songs = libraryState.songs
      if (!songs.length) return
      const nextAlbumCoverPaths = snapshotAlbumCoverPaths(songs)
      const changedAlbumKeys = new Set<string>()
      for (const [albumKey, coverPath] of nextAlbumCoverPaths) {
        if (knownAlbumCoverPaths.get(albumKey) !== coverPath) changedAlbumKeys.add(albumKey)
      }
      knownAlbumCoverPaths = nextAlbumCoverPaths
      if (changedAlbumKeys.size === 0) return
      const changedSongs = songs.filter(
        (song) => song.path && changedAlbumKeys.has(albumKeyOfSong(song))
      )
      if (changedSongs.length === 0) return
      const targets = getCoverWarmupTargetsCached(
        changedSongs,
        libraryState.hiddenPaths,
        libraryState.playCounts,
        libraryState.artistCovers
      )
      warmCoverTargets(targets)
    }

    /**
     * 歌手自定义封面映射（artistCovers）通常与曲库并行加载，可能在首轮预热启动后才到达。
     * 只对发生变化且仍归属该歌手的条目补预热：自定义封面按 raw 路径 xlarge 缓存，
     * 同时带上兜底专辑封面，保证滚到该歌手前已就绪、不会先默认图再跳自定义图。
     */
    const warmChangedArtistCovers = () => {
      const libraryState = useLibraryStore.getState()
      const nextCovers = libraryState.artistCovers ?? {}
      const prevCovers = knownArtistCovers
      knownArtistCovers = nextCovers
      const songs = libraryState.songs
      if (!songs.length) return

      const changedKeys = new Set<string>()
      for (const key of new Set([...Object.keys(prevCovers), ...Object.keys(nextCovers)])) {
        if ((prevCovers[key] ?? '') !== (nextCovers[key] ?? '')) changedKeys.add(key)
      }
      if (changedKeys.size === 0) return

      const visibleSongs = songs.filter(
        (song) =>
          song.path &&
          !libraryState.hiddenPaths.has(song.path) &&
          !isUnsupportedPlaceholderSong(song.artist, song.album)
      )
      if (visibleSongs.length === 0) return
      const { artists } = buildLibraryIndex(visibleSongs)
      const targets: AlbumCoverTarget[] = []
      for (const artist of artists) {
        if (!changedKeys.has(artist.key)) continue
        targets.push({
          albumKey: albumKeyOfSong(artist.coverSong),
          path: artist.coverSong.path,
        })
        const customPath = nextCovers[artist.key]
        if (customPath && artist.songs.some((song) => song.path === customPath)) {
          targets.push({
            albumKey: `custom-artist:${artist.key}`,
            path: customPath,
            rawPath: true,
          })
        }
      }
      if (targets.length > 0) {
        void prefetchAlbumCovers(targets, {
          size: 'xlarge',
          background: true,
          fallback: true,
        })
      }
    }

    const scheduleWarmChangedArtistCovers = () => {
      if (cancelled || artistCoverWarmScheduled) return
      artistCoverWarmScheduled = true
      schedule(() => {
        artistCoverWarmScheduled = false
        if (!cancelled) warmChangedArtistCovers()
      }, 0)
    }

    const tryStartInitialCoverWarmup = () => {
      if (cancelled || coverWarmupStarted || !coverStartGatePassed) return
      startInitialCoverWarmup()
    }

    // 扫描完成后的封面精确失效 / 全量清缓存可能发生在首轮预热已经入队之后
    // （如首次扫描完成事件晚于初始曲库加载）：把受影响专辑从已预热快照中移除，
    // 稍后重新走增量预热，避免后台全库预热与首屏队列被清空后再也不补。
    const scheduleWarmReseed = () => {
      if (cancelled || warmReseedScheduled) return
      warmReseedScheduled = true
      schedule(() => {
        warmReseedScheduled = false
        if (!cancelled) warmChangedAlbumTargets()
      }, 0)
    }

    const handleCoverInvalidation = (paths: readonly string[] | null) => {
      if (cancelled || !coverWarmupStarted) return
      if (paths === null) {
        invalidationGeneration += 1
        knownAlbumCoverPaths.clear()
        scheduleWarmReseed()
        return
      }
      const targets = new Set(paths)
      if (targets.size === 0) return
      let invalidated = false
      for (const [albumKey, coverPath] of Array.from(knownAlbumCoverPaths.entries())) {
        if (!targets.has(coverPath)) continue
        knownAlbumCoverPaths.delete(albumKey)
        invalidated = true
      }
      for (const song of useLibraryStore.getState().songs) {
        if (!song.path || !targets.has(song.path)) continue
        if (knownAlbumCoverPaths.delete(albumKeyOfSong(song))) invalidated = true
      }
      if (invalidated) {
        invalidationGeneration += 1
        scheduleWarmReseed()
      }
    }
    const unsubscribeCoverInvalidation = subscribeCoverCacheInvalidation(handleCoverInvalidation)

    // 曲库异步加载/扫描完成/导入新增曲目都会替换 songs 数组：
    // 首次非空时启动全库预热（与旧口径一致，等 commonTask + coverStartDelay 门禁且曲库到达后再延迟
    // 一个 coverStartDelay 启动，避开 scan_complete 紧随其后的封面精确失效把首轮队列清空）；
    // 之后的曲库变化只做增量预热，不再依赖一次性挂载重试上限。
    let initialWarmupDelayScheduled = false
    const scheduleInitialCoverWarmup = () => {
      if (cancelled || coverWarmupStarted || initialWarmupDelayScheduled) return
      initialWarmupDelayScheduled = true
      schedule(() => {
        initialWarmupDelayScheduled = false
        tryStartInitialCoverWarmup()
      }, WARMUP_TIMING.coverStartDelay)
    }
    const unsubscribeLibrary =
      typeof useLibraryStore.subscribe === 'function'
        ? useLibraryStore.subscribe((state, prevState) => {
            if (cancelled) return
            if (state.artistCovers !== prevState.artistCovers) {
              if (coverWarmupStarted) scheduleWarmChangedArtistCovers()
              else knownArtistCovers = state.artistCovers ?? {}
            }
            if (state.songs === prevState.songs) return
            if (!coverWarmupStarted) {
              scheduleInitialCoverWarmup()
              return
            }
            schedule(warmChangedAlbumTargets, 0)
          })
        : () => {}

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
        // 歌单封面同样用 512px 档，数据就绪后预热首屏，避免首次打开歌单页逐张单请求；
        // 首屏之后按小批渐进补齐库内其余歌单封面，拖动歌单网格滚动条时也能直接命中清晰封面。
        void playlistTask.then(() => {
          if (cancelled) return
          const coverPaths = playlistCoverPaths(usePlaylistStore.getState().playlists)
          if (coverPaths.length === 0) return
          let playlistCursor = PLAYLIST_PREVIEW_COUNT
          const feedPlaylistCovers = () => {
            if (cancelled || playlistCursor >= coverPaths.length) return
            const chunk = coverPaths.slice(
              playlistCursor,
              playlistCursor + WARMUP_TIMING.coverBatchSize
            )
            playlistCursor += chunk.length
            void Promise.resolve(
              prefetchCovers(chunk, { size: 'xlarge', background: true, fallback: true })
            ).then(() => {
              if (cancelled || playlistCursor >= coverPaths.length) return
              schedule(feedPlaylistCovers, WARMUP_TIMING.coverGapMs)
            })
          }
          const previewPaths = coverPaths.slice(0, PLAYLIST_PREVIEW_COUNT)
          // 弹层 / 加入歌单面板用 112px 小图，与网格 512px 分开缓存：后台并行补预热首屏歌单小图，
          // 不阻塞 xlarge 首屏，避免打开歌单选择器时才逐张单请求。
          void prefetchCovers(previewPaths, {
            size: 'small',
            background: true,
            fallback: true,
          })
          void Promise.resolve(
            prefetchCovers(previewPaths, {
              size: 'xlarge',
              fallback: true,
            })
          ).then(() => {
            feedPlaylistCovers()
          })
        })
        schedule(() => {
          coverStartGatePassed = true
          tryStartInitialCoverWarmup()
        }, WARMUP_TIMING.coverStartDelay)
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
      unsubscribeCoverInvalidation()
      unsubscribeLibrary()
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
          libraryState.playCounts,
          libraryState.artistCovers
        )
        if (targets.gridPreviewTargets.length > 0) {
          prefetchAlbumCovers(targets.gridPreviewTargets, { size: 'xlarge', fallback: true })
        }
      } else if (view === 'local') {
        const targets = getCoverWarmupTargetsCached(
          songs,
          libraryState.hiddenPaths,
          libraryState.playCounts,
          libraryState.artistCovers
        )
        if (targets.localPreviewTargets.length > 0) {
          prefetchAlbumCovers(targets.localPreviewTargets, { fallback: true })
        }
      } else if (view === 'playlists') {
        const coverPaths = playlistPreviewPaths(usePlaylistStore.getState().playlists)
        if (coverPaths.length > 0) {
          prefetchCovers(coverPaths, { size: 'xlarge', fallback: true })
          prefetchCovers(coverPaths, { size: 'small', background: true, fallback: true })
        }
      }
    },
    [getCoverWarmupTargetsCached]
  )

  return { prefetchView }
}
