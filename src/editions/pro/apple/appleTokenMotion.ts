import type { LyricLine, LyricWord } from '../../../utils/lyricsParser'
import {
  estimateAppleSingingMs,
  estimateAppleSweepDurationMs,
} from '../../../components/player/lyrics/apple/appleCssMotion'

export interface AppleTokenTiming {
  text: string
  /** 词开始时间（毫秒，与 LyricLine.time 同一时间轴） */
  startMs: number
  /** 词结束时间（毫秒） */
  endMs: number
}

const MIN_TOKEN_DURATION_MS = 120
const FALLBACK_LAST_WORD_DURATION_MS = 520

function normalizedWordEndMs(
  word: LyricWord,
  nextWord: LyricWord | undefined,
  nextLine: LyricLine | undefined,
  line: LyricLine,
  index: number,
  words: LyricWord[]
): number {
  const rawEnd = word.endTime ?? nextWord?.time ?? nextLine?.time
  if (rawEnd !== undefined && rawEnd > word.time) return rawEnd
  if (word.endTime !== undefined || nextWord) return word.time + MIN_TOKEN_DURATION_MS
  if (nextLine) return Math.max(word.time + MIN_TOKEN_DURATION_MS, nextLine.time)
  if (words.length > 0) {
    // 没有下一句也没有行尾结束标签时，给最后几个词留一个与整句估算时长成比例的收尾时间
    const lineEstimateEnd = line.time + estimateAppleSingingMs(line.text)
    const remaining = Math.max(0, words.length - 1 - index)
    return Math.max(
      word.time + MIN_TOKEN_DURATION_MS,
      lineEstimateEnd - remaining * MIN_TOKEN_DURATION_MS
    )
  }
  return word.time + FALLBACK_LAST_WORD_DURATION_MS
}

/**
 * 把当前句转换成逐词 Token 时间线：
 * - 有增强 LRC 词级时间（line.words）时使用真实词时间；
 * - 普通行级 LRC 只有一个整行 Token，由整行真实句长进度驱动，不按字数猜逐字时间。
 */
export function buildAppleTokenTimeline(
  line: LyricLine | undefined,
  nextLine: LyricLine | undefined
): AppleTokenTiming[] {
  if (!line) return []
  const words = line.words
  if (!words || words.length === 0) {
    const gapMs = nextLine ? nextLine.time - line.time : undefined
    const durationMs = estimateAppleSweepDurationMs(line.text, gapMs)
    return [
      {
        text: line.text,
        startMs: line.time,
        endMs: Math.max(line.time + MIN_TOKEN_DURATION_MS, line.time + durationMs),
      },
    ]
  }

  return words.map((word, index) => {
    const nextWord = words[index + 1]
    let endMs = normalizedWordEndMs(word, nextWord, nextLine, line, index, words)
    if (endMs <= word.time) endMs = word.time + MIN_TOKEN_DURATION_MS
    return { text: word.text, startMs: word.time, endMs }
  })
}

/**
 * 单个 Token 的演唱进度（0–1）。
 * 与样式 6 相同：effectiveMs = currentTimeSec * 1000 - offsetMs。
 */
export function computeAppleTokenProgress(
  token: AppleTokenTiming | undefined,
  currentTimeSec: number,
  offsetMs: number
): number {
  if (!token) return 0
  const effectiveMs = currentTimeSec * 1000 - offsetMs
  if (!Number.isFinite(effectiveMs) || effectiveMs <= token.startMs) return 0
  if (effectiveMs >= token.endMs) return 1
  const duration = Math.max(1, token.endMs - token.startMs)
  return Math.max(0, Math.min(1, (effectiveMs - token.startMs) / duration))
}

/** 当前高亮词的柔光强度：进入该词时升起、词结束后回落，避免整行同时泛白 */
export function computeAppleTokenGlow(progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress))
  if (clamped <= 0 || clamped >= 1) return 0
  return Math.sin(Math.PI * clamped)
}
