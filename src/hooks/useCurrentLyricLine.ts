import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  getLyricsRefreshRevision,
  loadLyricSource,
  subscribeLyricsRefresh,
} from '../utils/lyricsCache'
import {
  cacheParsedLyrics,
  findLyricLineIndex,
  getCachedParsedLyrics,
  parseLrc,
  type LyricLine,
} from '../utils/lyricsParser'
import { usePlayerStore } from '../stores/playerStore'
import { useLyricOffsetValue } from './useLyricOffset'

export interface LyricWindow {
  /** 当前行前后各 radius 行（不足时自动拼接，不含空占位） */
  lines: string[]
  /** 当前唱到的行在 lines 中的下标；尚未开唱（前奏）时为 -1 */
  activeIndex: number
  /** 是否存在可用歌词 */
  hasLyrics: boolean
}

const EMPTY_LINES: LyricLine[] = []

interface LyricLinesState {
  /** 当前 lines 对应的歌曲路径；切歌时用于在首帧立即隔断旧歌结果 */
  path: string | undefined
  lines: LyricLine[]
}

/** 加载当前歌曲歌词并订阅「当前行索引」；仅跨行时 setState，避免 60fps 重渲染 */
function useLyricPlaybackState(path: string | undefined): {
  lines: LyricLine[]
  lineIndex: number
} {
  const [state, setState] = useState<LyricLinesState>(() => {
    if (!path) return { path: undefined, lines: EMPTY_LINES }
    const cached = getCachedParsedLyrics(path)
    return { path, lines: cached ?? EMPTY_LINES }
  })
  const [lineIndex, setLineIndex] = useState(-1)
  const currentPathRef = useRef(path)
  currentPathRef.current = path
  const lyricOffsetMs = useLyricOffsetValue(path)
  const lyricsRevision = useSyncExternalStore(
    subscribeLyricsRefresh,
    getLyricsRefreshRevision,
    getLyricsRefreshRevision
  )

  // 只暴露属于当前 path 的歌词：切歌首帧旧 state 立即失效；若新歌已命中解析缓存则同步取缓存。
  const lines = !path
    ? EMPTY_LINES
    : state.path === path
      ? state.lines
      : (getCachedParsedLyrics(path) ?? EMPTY_LINES)
  const validLineIndex = state.path === path ? lineIndex : -1

  // 加载当前歌曲的歌词（命中缓存则直接用）
  useEffect(() => {
    if (!path) {
      setState({ path: undefined, lines: EMPTY_LINES })
      setLineIndex(-1)
      return
    }

    const cached = getCachedParsedLyrics(path)
    if (cached !== undefined) {
      setState((prev) =>
        prev.path === path && prev.lines === cached ? prev : { path, lines: cached }
      )
      return
    }

    let cancelled = false
    setState((prev) =>
      prev.path === path && prev.lines.length === 0 ? prev : { path, lines: EMPTY_LINES }
    )
    setLineIndex(-1)
    loadLyricSource(path)
      .then((source) => {
        if (cancelled || currentPathRef.current !== path) return
        if (!source?.content) {
          cacheParsedLyrics(path, [])
          setState({ path, lines: EMPTY_LINES })
          return
        }
        const parsed = parseLrc(source.content, source.translation)
        cacheParsedLyrics(path, parsed)
        setState({ path, lines: parsed })
      })
      .catch(() => {
        // 歌词读取失败不影响播放，静默降级为「不显示歌词」
        if (!cancelled && currentPathRef.current === path) {
          setState({ path, lines: EMPTY_LINES })
        }
      })

    return () => {
      cancelled = true
    }
  }, [path, lyricsRevision])

  useEffect(() => {
    if (!path || lines.length === 0) {
      setLineIndex(-1)
      return
    }

    let last = findLyricLineIndex(lines, usePlayerStore.getState().currentTime, lyricOffsetMs)
    setLineIndex(last)

    const unsubscribe = usePlayerStore.subscribe((playerState) => {
      const idx = findLyricLineIndex(lines, playerState.currentTime, lyricOffsetMs)
      if (idx !== last) {
        last = idx
        setLineIndex(idx)
      }
    })
    return unsubscribe
  }, [path, lines, lyricOffsetMs])

  return { lines, lineIndex: validLineIndex }
}

/**
 * 当前正在唱的那一句歌词（没有歌词 / 还没唱到第一句时返回空串）。
 *
 * 供底栏的「单行歌词」使用：只订阅 currentTime 的行变化，
 * 不做 DOM 平移、不渲染整段歌词，开销远小于 LyricsView。
 */
export function useCurrentLyricLine(path: string | undefined): string {
  const { lines, lineIndex } = useLyricPlaybackState(path)
  if (lineIndex < 0) return ''
  return lines[lineIndex]?.text ?? ''
}

/**
 * 当前歌词上下文：返回当前行 ± radius 行，供 mini 模式的三行歌词使用。
 *
 * 与单行 hook 共用解析缓存和行索引订阅，不增加额外 IPC / 解析开销。
 */
export function useCurrentLyricWindow(path: string | undefined, radius = 1): LyricWindow {
  const { lines, lineIndex } = useLyricPlaybackState(path)
  if (lines.length === 0) {
    return { lines: [], activeIndex: -1, hasLyrics: false }
  }

  const windowSize = radius * 2 + 1
  // 行数足够时始终取满 3 行：首句/末句也尽量向下/向上补齐，避免上方空一大块
  const start =
    lineIndex < 0 ? 0 : Math.max(0, Math.min(lineIndex - radius, lines.length - windowSize))
  const slice = lines.slice(start, start + windowSize).map((line) => line.text)

  return {
    lines: slice,
    activeIndex: lineIndex < 0 ? -1 : lineIndex - start,
    hasLyrics: true,
  }
}
