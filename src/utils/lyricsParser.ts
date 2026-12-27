import LyricParser from 'lrc-file-parser'
import { subscribeLyricsRefresh } from './lyricsCache'

/** 增强 LRC（A2 扩展）的词级时间：time/endTime 单位 ms */
export interface LyricWord {
  time: number
  text: string
  /** 词结束时间；来自下一个词标签或行尾空结束标签，缺省时由渲染层按下一句推算 */
  endTime?: number
}

/** 单行已解析歌词：time 单位 ms，text 为去掉时间戳后的文本 */
export interface LyricLine {
  time: number
  text: string
  /** 同一时间戳的附加行（LRC 双语翻译行等），保留供主歌词页展示 */
  translation?: string
  /** 增强 LRC 逐字/逐词时间标签解析结果；普通行级 LRC 没有该字段 */
  words?: LyricWord[]
}

/** LRC 行内/行首时间戳（mm:ss、mm:ss.xx、mm:ss.xxx、mm:ss:xx） */
const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{1,3})(?:[.:](\d{1,3}))?\]/g
/** 增强 LRC（A2）词时间标签：`<mm:ss.xx>`，时间格式与行级 LRC 相同 */
const LRC_WORD_TIMESTAMP_RE = /<(\d{1,3}):(\d{1,3})(?:[.:](\d{1,3}))?>/g
/** LRC 内嵌整体偏移标签，单位毫秒 */
const LRC_OFFSET_RE = /\[offset:\s*([+-]?\d+)\s*\]/i
/** 纯元数据标签行（[ti:...] / [ar:...] / [offset:...] 等），无时间轴歌词展示时需要剔除 */
const LRC_METADATA_LINE_RE = /^\[[a-z][a-z0-9_-]*:[^\]]*\]$/i
/** 只有时间戳没有文本的空行 */
const LRC_TIMESTAMP_ONLY_LINE_RE = /^(?:\[\d{1,3}:\d{1,3}(?:[.:]\d{1,3})?\])+$/

/** 外挂翻译与主歌词时间戳允许的最近匹配容差（毫秒）；超过时视为未对齐，避免译文串行 */
const TRANSLATION_TIME_TOLERANCE_MS = 50

/** 解析结果缓存上限：长时间播放会不断写入新歌歌词，无上限会让 Map 一直涨 */
const LYRIC_CACHE_LIMIT = 100
const parsedCache = new Map<string, LyricLine[]>()

// 手动刷新歌词缓存后同步清掉已解析的行缓存，让当前歌曲重新解析新歌词
subscribeLyricsRefresh(() => parsedCache.clear())

function cacheParsedLines(path: string, lines: LyricLine[]): void {
  // 空数组不写入解析缓存：无歌词或尚未解析成功时若缓存 []，后续外部新增歌词会被误判为「已解析但无时间轴」
  if (lines.length === 0) return
  parsedCache.set(path, lines)
  // Map 保持插入顺序，超过上限时淘汰最早写入的一条即可（不追求严格 LRU）
  if (parsedCache.size > LYRIC_CACHE_LIMIT) {
    const oldest = parsedCache.keys().next().value
    if (oldest !== undefined) parsedCache.delete(oldest)
  }
}

/** 取已缓存的解析结果；未缓存返回 undefined（空结果不写入缓存） */
export function getCachedParsedLyrics(path: string): LyricLine[] | undefined {
  return parsedCache.get(path)
}

/** 写入解析结果缓存 */
export function cacheParsedLyrics(path: string, lines: LyricLine[]): void {
  cacheParsedLines(path, lines)
}

function parseTimestampParts(minutes: string, seconds: string, fraction?: string): number {
  const fracMs = fraction ? Number(fraction.padEnd(3, '0').slice(0, 3)) : 0
  return Number(minutes) * 60_000 + Number(seconds) * 1000 + fracMs
}

/** 去掉一行里的合法 `<mm:ss.xx>` 词时间标签，保留其余文本 */
function stripWordTimestamps(text: string): string {
  LRC_WORD_TIMESTAMP_RE.lastIndex = 0
  return text.replace(LRC_WORD_TIMESTAMP_RE, '')
}

interface WordChunk {
  time: number
  text: string
}

/**
 * 解析增强 LRC（A2 扩展）的行内词时间标签 `<mm:ss.xx>`。
 *
 * 规则：
 * - 首个词标签前的文本以行时间开始；每个词标签标记其后续文本片段的开始时间；
 * - 行尾只有标签、没有文本时，该标签作为最后一个词的结束时间（也用于词间空档）；
 * - 返回的纯文本去掉所有合法词时间标签并裁掉首尾空白；
 * - `words` 中相邻词文本拼接后与 `text` 完全一致，便于逐词渲染不丢空格；
 * - 行内没有合法词时间标签时原样返回文本、不生成 `words`。
 */
function parseWordTimedLine(
  rawText: string,
  lineTime: number
): { text: string; words?: LyricWord[] } {
  LRC_WORD_TIMESTAMP_RE.lastIndex = 0
  const chunks: WordChunk[] = []
  let currentTime = lineTime
  let lastEnd = 0
  let hasWordTag = false
  let match: RegExpExecArray | null

  while ((match = LRC_WORD_TIMESTAMP_RE.exec(rawText))) {
    hasWordTag = true
    const before = rawText.slice(lastEnd, match.index)
    chunks.push({ time: currentTime, text: before })
    currentTime = parseTimestampParts(match[1], match[2], match[3])
    lastEnd = match.index + match[0].length
  }
  if (!hasWordTag) return { text: rawText }

  // 最后一个标签之后可能还有文本，也可能为空（行尾结束时间标签）
  chunks.push({ time: currentTime, text: rawText.slice(lastEnd) })

  const rawJoined = chunks.map((chunk) => chunk.text).join('')
  const trimmedText = rawJoined.trim()
  if (!trimmedText) return { text: '' }

  const trimStart = rawJoined.length - rawJoined.trimStart().length
  const trimEnd = rawJoined.trimEnd().length
  const kept: Array<WordChunk & { chunkIndex: number }> = []
  let offsetInJoined = 0
  chunks.forEach((chunk, chunkIndex) => {
    const chunkStart = offsetInJoined
    const chunkEnd = chunkStart + chunk.text.length
    offsetInJoined = chunkEnd
    const keepStart = Math.max(chunkStart, trimStart)
    const keepEnd = Math.min(chunkEnd, trimEnd)
    if (keepEnd > keepStart) {
      kept.push({ time: chunk.time, text: rawJoined.slice(keepStart, keepEnd), chunkIndex })
    }
  })

  const words: LyricWord[] = kept.map((word, index) => {
    const nextWord = kept[index + 1]
    let endTime: number | undefined
    if (nextWord) {
      endTime = nextWord.time
    } else {
      // 末尾若还有无文本/仅空白的标签，作为最后一个词的结束时间
      const trailing = chunks
        .slice(word.chunkIndex + 1)
        .find((chunk) => chunk.text.trim().length === 0)
      endTime = trailing?.time
    }
    const parsed: LyricWord = { time: word.time, text: word.text }
    if (endTime !== undefined && endTime >= word.time) parsed.endTime = endTime
    return parsed
  })

  return { text: trimmedText, words }
}

/** 统一输出 `mm:ss.SSS`，避免 lrc-file-parser 对 `.05` 这类两位毫秒按 5ms 解析 */
function formatTimestamp(ms: number): string {
  const total = Math.max(0, Math.round(ms))
  const minutes = Math.floor(total / 60_000)
  const seconds = Math.floor((total % 60_000) / 1000)
  const millis = total % 1000
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(
    millis
  ).padStart(3, '0')}`
}

/**
 * 把单行多时间戳展开为多条独立 `[time]text` 行。
 *
 * 覆盖两种常见写法：
 * - 行首连续时间戳：`[00:10][00:20]Chorus` → 两行同文本
 * - 行内交替时间戳：`[00:10]A [00:20]B` → 两行各自文本
 * 无时间戳的元数据行（`[ti:...]` / `[offset:...]`）原样保留。
 */
function expandMultiTimestampLines(content: string): string {
  return content
    .split(/\r\n|\n|\r/)
    .flatMap((rawLine) => {
      LRC_TIMESTAMP_RE.lastIndex = 0
      let match = LRC_TIMESTAMP_RE.exec(rawLine)
      if (!match) return [rawLine]

      const out: string[] = []
      let pendingTimes: number[] = []
      let lastEnd = 0

      while (match) {
        const between = rawLine.slice(lastEnd, match.index).trim()
        if (between && pendingTimes.length > 0) {
          for (const time of pendingTimes) out.push(`[${formatTimestamp(time)}]${between}`)
          pendingTimes = []
        }
        pendingTimes.push(parseTimestampParts(match[1], match[2], match[3]))
        lastEnd = LRC_TIMESTAMP_RE.lastIndex
        match = LRC_TIMESTAMP_RE.exec(rawLine)
      }

      const tail = rawLine.slice(lastEnd).trim()
      if (tail && pendingTimes.length > 0) {
        for (const time of pendingTimes) out.push(`[${formatTimestamp(time)}]${tail}`)
      }
      return out
    })
    .join('\n')
}

interface RawParsedLyricLine {
  time: number
  text: string
  extendedLyrics: string[]
}

/**
 * 用 lrc-file-parser 解析出原始行（不应用 `[offset]`）。
 * lrc-file-parser 2.5 起构造器不再接受 offset 选项：offset 只从 [offset] 标签读取，
 * 这里保持 isRemoveBlankLine true、onPlay 空回调，[offset] 由上层 applyLrcOffset 处理。
 * 解析器在 setLyric 内同步回调 onSetLyric，这里直接同步返回结果。
 */
function parseRawLrc(content: string): RawParsedLyricLine[] {
  let result: RawParsedLyricLine[] = []
  new LyricParser({
    onPlay: () => {},
    onSetLyric: (lines) => {
      result = lines.map((line) => ({
        time: line.time,
        text: line.text,
        extendedLyrics: line.extendedLyrics ?? [],
      }))
    },
    isRemoveBlankLine: true,
  }).setLyric(expandMultiTimestampLines(content))
  return result
}

function normalizeTranslationTexts(texts: readonly string[]): string[] {
  return texts.map((text) => text.trim()).filter((text) => text.length > 0)
}

interface LrcOffsetInfo {
  hasOffset: boolean
  offsetMs: number
}

function parseLrcOffset(content: string): LrcOffsetInfo {
  const offsetMatch = content.match(LRC_OFFSET_RE)
  const parsedOffset = offsetMatch ? parseInt(offsetMatch[1], 10) : 0
  return {
    hasOffset: offsetMatch !== null,
    offsetMs: Number.isFinite(parsedOffset) ? parsedOffset : 0,
  }
}

/**
 * 在已排序且未占用的时间戳里找离 target 最近的一个；超出容差返回 null。
 * 距离相同时优先取较早时间戳，保证结果稳定。
 */
function findNearestUnusedTranslationTime(
  times: readonly number[],
  used: ReadonlySet<number>,
  target: number,
  toleranceMs: number
): number | null {
  let lo = 0
  let hi = times.length - 1
  let insertAt = times.length
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] < target) lo = mid + 1
    else {
      insertAt = mid
      hi = mid - 1
    }
  }
  let left = insertAt - 1
  let right = insertAt
  while (left >= 0 || right < times.length) {
    const leftDiff = left >= 0 ? target - times[left] : Number.POSITIVE_INFINITY
    const rightDiff = right < times.length ? times[right] - target : Number.POSITIVE_INFINITY
    if (Math.min(leftDiff, rightDiff) > toleranceMs) return null
    let candidate: number
    if (leftDiff <= rightDiff) {
      candidate = times[left]
      left -= 1
    } else {
      candidate = times[right]
      right += 1
    }
    if (!used.has(candidate)) return candidate
  }
  return null
}

function applyLrcOffset(lines: LyricLine[], content: string): LyricLine[] {
  const { offsetMs } = parseLrcOffset(content)
  if (offsetMs !== 0) {
    for (const line of lines) {
      line.time = Math.max(0, line.time - offsetMs)
      if (line.words) {
        for (const word of line.words) {
          word.time = Math.max(0, word.time - offsetMs)
          if (word.endTime !== undefined) {
            word.endTime = Math.max(0, word.endTime - offsetMs)
          }
        }
      }
    }
    lines.sort((a, b) => a.time - b.time)
  }
  return lines
}

/**
 * 提取无时间轴歌词的纯文本行；仅在带时间轴解析结果为空时作为静态歌词兜底。
 * 剔除空行、LRC 元数据标签行和只有时间戳的行，其余文本按原顺序保留。
 */
export function parseUnsyncedLyrics(content: string): string[] {
  if (!content.trim()) return []
  return content
    .split(/\r\n|\n|\r/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !LRC_METADATA_LINE_RE.test(line) &&
        !LRC_TIMESTAMP_ONLY_LINE_RE.test(line)
    )
}

/**
 * 解析 LRC 原文为按时间排序的歌词行，并合并同时间戳翻译。
 *
 * 翻译来源（后者按时间戳覆盖主文件内嵌翻译，未命中的行仍保留内嵌翻译）：
 * 1. 主 LRC 同时间戳重复行 / 多行（historical `extendedLyrics`）：全部保留，按 `\n` 连接；
 * 2. 外挂翻译文件（如 `song.trans.lrc` / `song.zh.lrc`）：解析全部译文行后先按时间戳精确匹配主行，
 *    未精确命中的行再在 ±50ms 容差内做一对一最近匹配（精确命中优先，同一时间戳的多行译文全部保留）。
 *
 * 其余保真处理：
 * - 预处理展开单行多时间戳，避免第二段时间戳残留在文本里；
 * - `[offset:±ms]` 按 LRC 约定作用于行时间（正值 = 歌词提前显示，行时间减 offset，
 *   与 lrc-file-parser 运行时把 offset 加在播放时钟上的语义一致）；
 *   外挂翻译文件写了自己的 `[offset]` 时按该 offset 参与主行匹配，未写时继承主文件 offset。
 */
export function parseLrc(content: string, translationContent?: string | null): LyricLine[] {
  const mainOffset = parseLrcOffset(content)
  const mainLines: LyricLine[] = []
  for (const line of parseRawLrc(content)) {
    const parsed = parseWordTimedLine(line.text, line.time)
    // 只有词时间标签、去掉标签后无文本的行不保留为空歌词行
    if (!parsed.text) continue
    const mapped: LyricLine = { time: line.time, text: parsed.text }
    if (parsed.words && parsed.words.length > 0) mapped.words = parsed.words
    const inlineTranslations = normalizeTranslationTexts(
      line.extendedLyrics.map((text) => stripWordTimestamps(text))
    )
    if (inlineTranslations.length > 0) mapped.translation = inlineTranslations.join('\n')
    mainLines.push(mapped)
  }

  if (translationContent?.trim()) {
    const translationOffset = parseLrcOffset(translationContent)
    const translationAlignOffsetMs = translationOffset.hasOffset
      ? translationOffset.offsetMs
      : mainOffset.offsetMs
    const translationsByTime = new Map<number, string[]>()
    for (const line of parseRawLrc(translationContent)) {
      const texts = normalizeTranslationTexts(
        [parseWordTimedLine(line.text, line.time).text, ...line.extendedLyrics].map((text) =>
          stripWordTimestamps(text)
        )
      )
      if (texts.length === 0) continue
      const alignedTime = line.time - translationAlignOffsetMs
      const bucket = translationsByTime.get(alignedTime)
      if (bucket) bucket.push(...texts)
      else translationsByTime.set(alignedTime, texts)
    }
    if (translationsByTime.size > 0) {
      const translationTimes = Array.from(translationsByTime.keys()).sort((a, b) => a - b)
      const mainTimes = new Set<number>()
      for (const line of mainLines) mainTimes.add(line.time - mainOffset.offsetMs)

      const translationByMainTime = new Map<number, string[]>()
      const usedTranslationTimes = new Set<number>()
      // 第一轮：精确时间戳优先，避免容差匹配抢走本来就对齐的译文
      for (const mainTime of mainTimes) {
        const exact = translationsByTime.get(mainTime)
        if (!exact) continue
        translationByMainTime.set(mainTime, exact)
        usedTranslationTimes.add(mainTime)
      }
      // 第二轮：未精确命中的主行在容差内找最近且未占用的译文（一对一，避免一条译文串到多行）
      for (const mainTime of mainTimes) {
        if (translationByMainTime.has(mainTime)) continue
        const nearestTime = findNearestUnusedTranslationTime(
          translationTimes,
          usedTranslationTimes,
          mainTime,
          TRANSLATION_TIME_TOLERANCE_MS
        )
        if (nearestTime === null) continue
        const bucket = translationsByTime.get(nearestTime)
        if (!bucket) continue
        translationByMainTime.set(mainTime, bucket)
        usedTranslationTimes.add(nearestTime)
      }
      for (const line of mainLines) {
        const external = translationByMainTime.get(line.time - mainOffset.offsetMs)
        if (external && external.length > 0) line.translation = external.join('\n')
      }
    }
  }

  return applyLrcOffset(mainLines, content)
}

/**
 * 按播放时间求当前行索引（二分，歌词时间戳已排序）。
 * @param lines 已排序歌词行
 * @param currentTimeSec 当前播放时间，秒
 * @param offsetMs 偏移正值 = 歌词延后显示：用更早的音频时间查行
 * @returns 最大的 i 使 lines[i].time <= timeMs；无匹配返回 -1
 */
export function findLyricLineIndex(
  lines: LyricLine[],
  currentTimeSec: number,
  offsetMs = 0
): number {
  if (lines.length === 0) return -1
  const timeMs = currentTimeSec * 1000 - offsetMs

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

/** 仅供测试重置解析结果缓存 */
export function resetParsedLyricsCacheForTests(): void {
  parsedCache.clear()
}
