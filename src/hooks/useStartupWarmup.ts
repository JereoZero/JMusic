import { useCallback, useEffect } from 'react'
import { useCoverStore } from '../stores/coverStore'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { loadLyricSource } from '../utils/lyricsCache'
import { parseLrc, cacheParsedLyrics } from '../utils/lyricsParser'
import { preblurMiniControlCover } from '../utils/miniControlBlur'
import { prefetchCovers } from '../hooks/useSongCover'
import { buildLibraryIndex } from '../utils/librarySelectors'
import type { ViewType } from '../types'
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

/**
 * 首屏绘制完成后的低优先级分步预热（#178 / #258）：
 *
 * 1. 首屏后 120ms 并行加载 mini / 歌词 chunk；
 * 2. 完成后并行预热常用视图（本地 / 专辑 / 歌单）与冷门视图 / 弹层；
 * 3. 视图 chunk 预热之后再分批预取专辑 / 歌手首屏封面，避免把封面 IO 抢在切页之前；
 * 4. 首批完成后顺带烘焙 mini 玻璃底图、预取当前歌曲歌词原文并完成解析入缓存。
 *
 * loader 幂等，重复调用不会重复加载；可被卸载中断。
 */
export function useStartupWarmup() {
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
      const songs = useLibraryStore.getState().songs
      if (!songs.length) {
        // 曲库初始加载是异步的：稍后重试，直到有数据或达到上限
        coverRetryAttempts += 1
        if (coverRetryAttempts <= COVER_RETRY_ATTEMPTS) {
          schedule(prefetchCoverBatch, COVER_RETRY_GAP_MS)
        }
        return
      }

      const { albums, artists } = buildLibraryIndex(songs)
      const paths = [
        ...albums.slice(0, WARMUP_TIMING.coverMaxAlbums).map((album) => album.coverSong.path),
        ...artists.slice(0, WARMUP_TIMING.coverMaxArtists).map((artist) => artist.coverSong.path),
      ].filter((path): path is string => Boolean(path))

      let cursor = 0
      const feedNext = () => {
        if (cancelled || cursor >= paths.length) return
        prefetchCovers(paths.slice(cursor, cursor + WARMUP_TIMING.coverBatchSize))
        cursor += WARMUP_TIMING.coverBatchSize
        schedule(feedNext, WARMUP_TIMING.coverGapMs)
      }
      feedNext()
    }

    const runPriorityWarmup = async () => {
      await loadParallel(IDLE_PRIORITY_PREFETCH_LOADERS)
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
            cacheParsedLyrics(path, source?.content ? parseLrc(source.content) : [])
          })
          .catch(() => {})
      }

      // 常用视图 / 冷门视图与弹层并行预热，用户启动后马上切页也不再等 chunk；
      // 封面预取等常用视图 chunk 真正加载完成后再延后启动，避免 chunk 下载慢于固定
      // 延迟时与封面 IO 抢 IPC / 解码 / 布局资源（#178 / #258 / S5-09）。
      schedule(() => {
        void loadParallel(IDLE_COMMON_PREFETCH_LOADERS).then(() => {
          if (cancelled) return
          schedule(prefetchCoverBatch, WARMUP_TIMING.coverStartDelay)
        })
      }, WARMUP_TIMING.commonStartDelay)

      schedule(() => {
        void loadParallel(IDLE_COLD_PREFETCH_LOADERS)
      }, WARMUP_TIMING.coldStartDelay)
    }

    schedule(() => void runPriorityWarmup(), WARMUP_TIMING.priorityStartDelay)

    return () => {
      cancelled = true
      timers.forEach((timer) => window.clearTimeout(timer))
      timers.clear()
    }
  }, [])

  // 侧栏悬停 / 聚焦时按视图预加载对应 chunk
  const prefetchView = useCallback((view: ViewType) => {
    const loader = VIEW_LOADERS[view]
    if (!loader) return
    void loader().catch(() => {})
  }, [])

  return { prefetchView }
}
