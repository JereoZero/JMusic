import { useEffect, useState, useSyncExternalStore } from 'react'
import LyricParser from 'lrc-file-parser'
import {
  getLyricsRefreshRevision,
  loadLyricSource,
  subscribeLyricsRefresh,
} from '../utils/lyricsCache'
import { usePlayerStore } from '../stores/playerStore'
import { useLyricOffsetValue } from './useLyricOffset'

interface LyricLine {
  time: number
  text: string
}

export interface LyricWindow {
  /** 当前行前后各 radius 行（不足时自动拼接，不含空占位） */
  lines: string[]
  /** 当前唱到的行在 lines 中的下标；尚未开唱（前奏）时为 -1 */
  activeIndex: number
  /** 是否存在可用歌词 */
  hasLyrics: boolean
}

/**
 * 已解析歌词的模块级缓存：底栏常驻挂载，切歌时不必重复走 IPC + 解析。
 * 歌词文件很少变动，缓存到进程结束即可。
 *
 * 加了条数上限：长时间播放会不断写入新歌曲的歌词，无上限会让 Map 一直涨。
 * Map 保持插入顺序，超过上限时淘汰最早写入的一条即可（不追求严格 LRU）。
 */
const LYRIC_CACHE_LIMIT = 100
const lyricCache = new Map<string, LyricLine[]>()

// 手动刷新歌词缓存后同步清掉已解析的行缓存，让当前歌曲重新解析新歌词
subscribeLyricsRefresh(() => lyricCache.clear())

function cacheLyrics(path: string, lines: LyricLine[]) {
  lyricCache.set(path, lines)
  if (lyricCache.size > LYRIC_CACHE_LIMIT) {
    const oldest = lyricCache.keys().next().value
    if (oldest !== undefined) lyricCache.delete(oldest)
  }
}

function parseLrc(content: string, onParsed: (lines: LyricLine[]) => void) {
  const parser = new LyricParser({
    onPlay: () => {},
    onSetLyric: (lines: LyricLine[]) => onParsed(lines),
    offset: 100,
    isRemoveBlankLine: true,
  })
  parser.setLyric(content)
}

/** 根据播放时间求当前行索引（二分，歌词时间戳已排序） */
function findLineIndex(lines: LyricLine[], currentTime: number, offsetMs = 0): number {
  if (lines.length === 0) return -1
  // 偏移正值 = 歌词延后显示：用更早的音频时间查行
  const timeMs = currentTime * 1000 - offsetMs

  let lo = 0
  let hi = lines.length - 1
  let result = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= timeMs) {
      result = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return result
}

/** 加载当前歌曲歌词并订阅「当前行索引」；仅跨行时 setState，避免 60fps 重渲染 */
function useLyricPlaybackState(path: string | undefined): {
  lines: LyricLine[]
  lineIndex: number
} {
  const [lines, setLines] = useState<LyricLine[]>([])
  const [lineIndex, setLineIndex] = useState(-1)
  const lyricOffsetMs = useLyricOffsetValue(path)
  const lyricsRevision = useSyncExternalStore(
    subscribeLyricsRefresh,
    getLyricsRefreshRevision,
    getLyricsRefreshRevision
  )

  // 加载当前歌曲的歌词（命中缓存则直接用）
  useEffect(() => {
    if (!path) {
      setLines([])
      return
    }

    const cached = lyricCache.get(path)
    if (cached) {
      setLines(cached)
      return
    }

    let cancelled = false
    loadLyricSource(path)
      .then((source) => {
        if (cancelled) return
        if (!source?.content) {
          cacheLyrics(path, [])
          setLines([])
          return
        }
        parseLrc(source.content, (parsed) => {
          if (cancelled) return
          cacheLyrics(path, parsed)
          setLines(parsed)
        })
      })
      .catch(() => {
        // 歌词读取失败不影响播放，静默降级为「不显示歌词」
        if (!cancelled) setLines([])
      })

    return () => {
      cancelled = true
    }
  }, [path, lyricsRevision])

  useEffect(() => {
    let last = findLineIndex(lines, usePlayerStore.getState().currentTime, lyricOffsetMs)
    setLineIndex(last)

    const unsubscribe = usePlayerStore.subscribe((state) => {
      const idx = findLineIndex(lines, state.currentTime, lyricOffsetMs)
      if (idx !== last) {
        last = idx
        setLineIndex(idx)
      }
    })
    return unsubscribe
  }, [lines, lyricOffsetMs])

  return { lines, lineIndex }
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
