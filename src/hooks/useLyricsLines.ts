import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { usePlayerStore } from '../stores/playerStore'
import { useOperationLogStore } from '../stores/operationLogStore'
import {
  describeLyricSource,
  getCachedLyricSource,
  getLyricsRefreshRevision,
  loadLyricSource,
  subscribeLyricsRefresh,
} from '../utils/lyricsCache'
import type { LyricSource } from '../api/modules/types'
import {
  cacheParsedLyrics,
  findLyricLineIndex,
  getCachedParsedLyrics,
  parseLrc,
  parseUnsyncedLyrics,
  type LyricLine,
} from '../utils/lyricsParser'
import { useLyricOffsetValue } from './useLyricOffset'
import type { ImmersiveLyricsStyle } from '../utils/lyricsStyle'

/** 切歌时旧歌词淡出再换新词的过渡时长（ms）；样式 2（flat-fx）用更短的快切 */
const LYRICS_SONG_SWAP_FADE_MS = 240
const FX_SONG_SWAP_FADE_MS = 180

interface UseLyricsLinesOptions {
  songPath: string | null
  songTitle?: string
  immersiveStyleRef: React.RefObject<ImmersiveLyricsStyle>
}

/**
 * 歌词文本状态：当前歌曲歌词加载 / 解析缓存、播放行索引、样式 2/3/4 浏览焦点行与锁定态、
 * 加载中与切歌淡出状态。订阅 currentTime 仅在跨行时触发重渲染，避免 60fps 重渲染。
 */
export function useLyricsLines({ songPath, songTitle, immersiveStyleRef }: UseLyricsLinesOptions) {
  const lyricOffsetMs = useLyricOffsetValue(songPath)
  const lyricsRevision = useSyncExternalStore(
    subscribeLyricsRefresh,
    getLyricsRefreshRevision,
    getLyricsRefreshRevision
  )

  const [lyricLines, setLyricLines] = useState<LyricLine[]>([])
  /** 无时间轴纯文本歌词（仅静态展示，不参与逐行播放跟随） */
  const [unsyncedLyrics, setUnsyncedLyrics] = useState<string[]>([])
  const [lineIndex, setLineIndex] = useState(-1)
  const [focusLineIndex, setFocusLineIndex] = useState(-1)
  const [focusLocked, setFocusLocked] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [lyricsFading, setLyricsFading] = useState(false)
  /** 歌词读取/解析失败的可见原因；正常显示歌词时为 null */
  const [lyricNotice, setLyricNotice] = useState<string | null>(null)

  const lyricLinesRef = useRef<LyricLine[]>([])
  const lineIndexRef = useRef(lineIndex)
  const focusLineIndexRef = useRef(focusLineIndex)
  const focusLockedRef = useRef(focusLocked)
  const loadedLyricPathRef = useRef<string | null>(null)
  const lyricOffsetMsRef = useRef(lyricOffsetMs)
  lyricOffsetMsRef.current = lyricOffsetMs
  lyricLinesRef.current = lyricLines
  lineIndexRef.current = lineIndex
  focusLineIndexRef.current = focusLineIndex
  focusLockedRef.current = focusLocked

  // 样式 2/3/4：锁定浏览时焦点行由点击 / 滚轮决定，否则跟随播放行；样式 1 / 主界面始终用 lineIndex
  const activeFocusIndex = focusLocked ? focusLineIndex : lineIndex

  // 解除浏览锁定：焦点回到播放行（恢复自动跟随前调用）
  const releaseFocusLock = useCallback(() => {
    focusLockedRef.current = false
    setFocusLocked(false)
    focusLineIndexRef.current = lineIndexRef.current
    setFocusLineIndex(lineIndexRef.current)
  }, [])

  // 外部订阅 currentTime，仅在歌词行变化时触发 React 重渲染。
  // 切歌淡出期间 / 新歌歌词尚未加载完成时，旧歌词只负责淡出视觉，不能再按新歌时间计算行号。
  useEffect(() => {
    if (!songPath || lyricsFading || loadedLyricPathRef.current !== songPath) return
    const initialIdx = findLyricLineIndex(
      lyricLinesRef.current,
      usePlayerStore.getState().currentTime,
      lyricOffsetMs
    )
    let lastLineIdx = initialIdx
    lineIndexRef.current = initialIdx
    setLineIndex(initialIdx)

    const unsubscribe = usePlayerStore.subscribe((state) => {
      const newIdx = findLyricLineIndex(lyricLinesRef.current, state.currentTime, lyricOffsetMs)
      if (newIdx !== lastLineIdx) {
        lastLineIdx = newIdx
        lineIndexRef.current = newIdx
        setLineIndex(newIdx)
      }
    })
    return unsubscribe
  }, [lyricLines, lyricOffsetMs, songPath, lyricsFading])

  useEffect(() => {
    // 复位播放行与焦点锁定：反写 ref 让滚动引擎在同一次提交里立即读到 -1
    const resetPlaybackFocus = () => {
      lineIndexRef.current = -1
      setLineIndex(-1)
      focusLockedRef.current = false
      setFocusLocked(false)
      focusLineIndexRef.current = -1
      setFocusLineIndex(-1)
    }

    if (!songPath) {
      resetPlaybackFocus()
      setLyricLines([])
      setUnsyncedLyrics([])
      setLyricNotice(null)
      setIsLoading(false)
      setLyricsFading(false)
      loadedLyricPathRef.current = null
      return
    }

    let cancelled = false
    let fadeTimer: ReturnType<typeof setTimeout> | null = null
    const log = useOperationLogStore.getState().log
    const previousPath = loadedLyricPathRef.current
    const isSongSwitch =
      previousPath !== null && previousPath !== songPath && lyricLinesRef.current.length > 0

    // 切歌时先退出旧歌的播放行/焦点状态；淡出期间旧歌词保留用于视觉淡出，但行号与焦点已清空。
    // 同一首歌的手动刷新保留当前行直到新歌词应用（applyLyrics 里统一复位）。
    if (previousPath !== songPath) resetPlaybackFocus()

    const applyLyrics = (source: Partial<LyricSource> | null | undefined) => {
      if (cancelled) return
      resetPlaybackFocus()
      if (source?.content) {
        const cachedParsed = getCachedParsedLyrics(songPath)
        const parsed =
          cachedParsed !== undefined ? cachedParsed : parseLrc(source.content, source.translation)
        if (cachedParsed === undefined) cacheParsedLyrics(songPath, parsed)
        const originLabel = describeLyricSource({
          type: source.type ?? 'external',
          origin: source.origin,
          source_path: source.source_path,
        })
        const unsynced = parsed.length === 0 ? parseUnsyncedLyrics(source.content) : []
        if (!cancelled) {
          setLyricLines(parsed)
          setUnsyncedLyrics(unsynced)
          // 新歌词落盘的同一帧就按当前播放时间定位到正确行，避免先整屏按 future 行淡入再跳活跃行
          const initialIndex = findLyricLineIndex(
            parsed,
            usePlayerStore.getState().currentTime,
            lyricOffsetMsRef.current
          )
          lineIndexRef.current = initialIndex
          setLineIndex(initialIndex)
        }
        if (parsed.length === 0 && unsynced.length > 0) {
          setLyricNotice(null)
          log(
            '歌词加载',
            `${songTitle || '未知'} - ${originLabel} · ${source.content.length} 字符，无时间轴，静态显示 ${unsynced.length} 行`
          )
        } else if (parsed.length === 0) {
          setLyricNotice('已读取歌词，但未找到带时间轴的歌词行（可能无时间轴或格式不支持）')
          log(
            '歌词加载',
            `${songTitle || '未知'} - ${originLabel} · ${source.content.length} 字符，未解析到带时间轴的歌词行`,
            undefined,
            { level: 'warn' }
          )
        } else {
          setLyricNotice(null)
          log('歌词加载', `${songTitle || '未知'} - ${originLabel} · ${source.content.length} 字符`)
        }
      } else {
        cacheParsedLyrics(songPath, [])
        setLyricLines([])
        setUnsyncedLyrics([])
        setLyricNotice(source?.notice ?? null)
        if (source?.notice) {
          log('歌词加载', `${songTitle || '未知'} - ${source.notice}`, undefined, {
            level: 'warn',
          })
        } else {
          log('歌词加载', `${songTitle || '未知'} - 无歌词`)
        }
      }
      loadedLyricPathRef.current = songPath
      setLyricsFading(false)
      setIsLoading(false)
    }

    // 切歌时旧歌词淡出再换新词：样式 2（flat-fx）用极短快切，其余全屏样式保留 240ms 平滑过渡
    const isFxFastSwap = immersiveStyleRef.current === 'flat-fx'
    const swapFadeMs = isFxFastSwap ? FX_SONG_SWAP_FADE_MS : LYRICS_SONG_SWAP_FADE_MS
    const clearFadeTimer = () => {
      if (fadeTimer) {
        clearTimeout(fadeTimer)
        fadeTimer = null
      }
    }
    const scheduleApply = (
      source: Partial<LyricSource> | null | undefined,
      fadeStartedAt?: number
    ) => {
      if (!isSongSwitch) {
        applyLyrics(source)
        return
      }
      // 缓存命中时从当前时刻开始完整淡出；未缓存切歌已在切换当下开始淡出，这里只补足剩余时长
      if (fadeStartedAt === undefined) setLyricsFading(true)
      const delay =
        fadeStartedAt === undefined
          ? swapFadeMs
          : Math.max(0, swapFadeMs - (Date.now() - fadeStartedAt))
      if (delay > 0) {
        fadeTimer = setTimeout(() => {
          fadeTimer = null
          applyLyrics(source)
        }, delay)
      } else {
        applyLyrics(source)
      }
    }
    const cleanup = () => {
      cancelled = true
      clearFadeTimer()
      setLyricsFading(false)
      setIsLoading(false)
    }

    // 底栏 / 启动预加载通常已经把当前歌曲歌词放进共享缓存：命中时同步渲染
    const cachedSource = getCachedLyricSource(songPath)
    if (cachedSource !== undefined) {
      scheduleApply(cachedSource)
      return cleanup
    }

    setIsLoading(true)
    const fadeStartedAt = isSongSwitch ? Date.now() : undefined
    if (fadeStartedAt !== undefined) setLyricsFading(true)
    loadLyricSource(songPath)
      .then((source) => {
        if (cancelled) return
        scheduleApply(source, fadeStartedAt)
      })
      .catch((e) => {
        console.error('Failed to load lyrics:', e)
        if (cancelled) return
        clearFadeTimer()
        setLyricLines([])
        setUnsyncedLyrics([])
        setLyricNotice('歌词读取失败')
        loadedLyricPathRef.current = songPath
        log('歌词加载', songTitle, e instanceof Error ? e.message : String(e))
        resetPlaybackFocus()
        setLyricsFading(false)
        setIsLoading(false)
      })

    return cleanup
  }, [songPath, songTitle, lyricsRevision, immersiveStyleRef])

  return {
    lyricLines,
    unsyncedLyrics,
    lyricNotice,
    lineIndex,
    focusLineIndex,
    focusLocked,
    isLoading,
    lyricsFading,
    lyricOffsetMs,
    lyricsRevision,
    lyricLinesRef,
    lineIndexRef,
    focusLineIndexRef,
    focusLockedRef,
    activeFocusIndex,
    releaseFocusLock,
    setFocusLineIndex,
    setFocusLocked,
  }
}
