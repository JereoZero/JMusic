import { useEffect, useRef, useState } from 'react'
import LyricParser from 'lrc-file-parser'
import api from '../api'
import { usePlayerStore } from '../stores/playerStore'

interface LyricLine {
  time: number
  text: string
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
function findLineIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1
  const timeMs = currentTime * 1000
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

/**
 * 当前正在唱的那一句歌词（没有歌词 / 还没唱到第一句时返回空串）。
 *
 * 供底栏的「单行歌词」使用：只订阅 currentTime 的行变化，
 * 不做 DOM 平移、不渲染整段歌词，开销远小于 LyricsView。
 */
export function useCurrentLyricLine(path: string | undefined): string {
  const [lines, setLines] = useState<LyricLine[]>([])
  const [lineIndex, setLineIndex] = useState(-1)
  const linesRef = useRef<LyricLine[]>([])
  linesRef.current = lines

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
    api
      .getLyrics(path)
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
  }, [path])

  // 订阅 currentTime，只在跨行时 setState（避免 60fps 重渲染）
  useEffect(() => {
    let last = findLineIndex(lines, usePlayerStore.getState().currentTime)
    setLineIndex(last)

    const unsubscribe = usePlayerStore.subscribe((state) => {
      const idx = findLineIndex(lines, state.currentTime)
      if (idx !== last) {
        last = idx
        setLineIndex(idx)
      }
    })
    return unsubscribe
  }, [lines])

  if (lineIndex < 0) return ''
  return linesRef.current[lineIndex]?.text ?? ''
}
