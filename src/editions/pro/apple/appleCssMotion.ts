import type { LyricLine } from '../../../utils/lyricsParser'

/** 当前句主行顶部相对歌词视口高度的锚点（对应 Apple Music 当前句偏上、上下文向上收束的构图） */
export const APPLE_CSS_FOCUS_RATIO = 0.3

/** 扫光边缘羽化宽度，占整行宽度的比例；太硬会像进度条，太软会失去逐字推进感 */
export const APPLE_SWEEP_FEATHER_RATIO = 0.06

/** 自动浏览停止后恢复跟随当前句的等待时长，与 MelismaKit 默认 4s 对齐 */
export const APPLE_BROWSE_RESUME_MS = 4000

export interface AppleSpringParams {
  mass: number
  stiffness: number
  damping: number
}

/**
 * 根据当前句与下一句的时间间隔推导滚动弹簧参数。
 *
 * 参考 MelismaKit 的 dynamicSpringDuration 思路：快歌短句间隔时收缩时长、降低回弹，
 * 慢歌长停顿后使用更柔和的弹簧，避免当前句跳动过猛。持续时间按 0.5s 基准归一化。
 */
export function getAppleSpringParams(gapMs: number | null): AppleSpringParams {
  let duration = 0.5
  let bounce = 0.55
  if (gapMs === null || !Number.isFinite(gapMs)) {
    duration = 0.58
    bounce = 0.5
  } else if (gapMs < 650) {
    duration = 0.34
    bounce = 0.32
  } else if (gapMs < 1300) {
    duration = 0.42
    bounce = 0.42
  } else if (gapMs > 5000) {
    duration = 0.64
    bounce = 0.62
  }

  // SwiftUI 风格 duration / bounce 的近似映射：omega 由感知时长决定，阻尼比由 bounce 推导
  const mass = 1
  const omega = (2 * Math.PI) / (duration * 1.15)
  const stiffness = omega * omega * mass
  const dampingRatio = Math.max(0.45, Math.min(1, 1 - bounce * 0.55))
  const damping = 2 * dampingRatio * omega * mass
  return { mass, stiffness, damping }
}

function appleTextUnitWeight(ch: string): number {
  if (ch === ' ' || ch === '\t') return 0.35
  if (
    ch === ',' ||
    ch === '.' ||
    ch === '!' ||
    ch === '?' ||
    ch === '，' ||
    ch === '。' ||
    ch === '！' ||
    ch === '？'
  )
    return 0.25
  const cp = ch.codePointAt(0) ?? 0
  // 中日韩 / 全角字符按 1 个单位，拉丁等半角字符按 0.5 个单位
  return cp >= 0x2e80 ? 1 : 0.5
}

/**
 * 估算一行歌词的演唱时长：只使用 LRC 行级时间戳时，按文字权重估算扫光应该走完的时间，
 * 之后保持全白直到下一句开始，避免长间奏里扫光缓慢爬到下一行。
 */
export function estimateAppleSingingMs(text: string): number {
  let units = 0
  for (const ch of text) units += appleTextUnitWeight(ch)
  if (units <= 0) return 1200
  return Math.max(1100, Math.min(9000, units * 165))
}

/**
 * 估算单行扫光实际应持续的时间。
 *
 * 普通 LRC 只有行级时间戳，没有逐字/逐词时间；过去按「字数 × 165ms」会在慢歌里
 * 严重提前扫完（如 4 秒的长音句 1.6 秒就全白）。这里改以「本行到下一行」的实际间隔
 * 为主：提前约 120–200ms 在下一句前完成扫光，再用字数估算的 2.4 倍做上限，
 * 避免长间奏时短短一句歌词拖到整段伴奏结束。
 */
export function estimateAppleSweepDurationMs(text: string, gapMs?: number | null): number {
  const textMs = estimateAppleSingingMs(text)
  if (gapMs === null || gapMs === undefined || !Number.isFinite(gapMs) || gapMs <= 0) {
    return textMs
  }
  const lead = Math.min(200, gapMs * 0.18)
  const available = Math.max(120, gapMs - lead)
  const cap = Math.min(6000, Math.max(1800, textMs * 2.4))
  return Math.max(120, Math.min(available, cap))
}

export interface AppleSweepBead {
  startMs: number
  endMs: number
  startProgress: number
  endProgress: number
}

export interface AppleSweepSchedule {
  nextLine: LyricLine | undefined
  durationMs: number
  beads: AppleSweepBead[]
}

interface AppleSweepToken {
  text: string
  weight: number
}

function textWeight(text: string): number {
  let weight = 0
  for (const ch of text) weight += appleTextUnitWeight(ch)
  return Math.max(0.25, weight)
}

/**
 * 把普通行级歌词拆成有「逐字 / 逐词」节奏的扫光单元：
 * - 中文 / 全角字符逐字成拍；
 * - 拉丁单词整词成拍（不会按字母拆得细碎）；
 * - 空白与标点作为轻量过渡帧。
 */
function tokenizeAppleSweepText(text: string): AppleSweepToken[] {
  const tokens: AppleSweepToken[] = []
  let latin = ''
  const flushLatin = () => {
    if (!latin) return
    tokens.push({ text: latin, weight: textWeight(latin) })
    latin = ''
  }
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    const isLatin = /[A-Za-z0-9'’]/.test(ch)
    if (isLatin) {
      latin += ch
      continue
    }
    flushLatin()
    if (ch === ' ' || ch === '\t' || ch === '\u3000') {
      tokens.push({ text: ch, weight: 0.25 })
    } else if (cp >= 0x2e80) {
      tokens.push({ text: ch, weight: 1 })
    } else {
      tokens.push({ text: ch, weight: appleTextUnitWeight(ch) })
    }
  }
  flushLatin()
  return tokens.length > 0 ? tokens : [{ text, weight: 1 }]
}

function buildAppleSweepSchedule(
  line: LyricLine,
  nextLine: LyricLine | undefined
): AppleSweepSchedule {
  const gapMs = nextLine ? nextLine.time - line.time : undefined
  const durationMs = estimateAppleSweepDurationMs(line.text, gapMs)
  const words = line.words
  const tokens: AppleSweepToken[] =
    words && words.length > 0
      ? words.map((word) => ({ text: word.text, weight: textWeight(word.text) }))
      : tokenizeAppleSweepText(line.text)
  const totalWeight = tokens.reduce((sum, token) => sum + token.weight, 0) || 1
  const beads: AppleSweepBead[] = []

  if (words && words.length > 0) {
    // 增强 LRC：按真实词时间保持相对时长，但整体压缩进 Apple 提前收尾的扫光窗口
    const rawWords = words.map((word, index) => {
      const nextWord = words[index + 1]
      const rawEnd = word.endTime ?? nextWord?.time ?? nextLine?.time ?? word.time + durationMs
      return {
        start: word.time,
        end: rawEnd > word.time ? rawEnd : word.time + 120,
      }
    })
    const rawStart = rawWords[0].start
    const rawEnd = Math.max(
      rawStart + 120,
      rawWords[rawWords.length - 1].end,
      ...rawWords.map((word) => word.end)
    )
    const scale = durationMs / (rawEnd - rawStart)
    let cumulative = 0
    for (let index = 0; index < rawWords.length; index += 1) {
      const word = rawWords[index]
      const token = tokens[index]
      const startProgress = cumulative
      cumulative += token.weight / totalWeight
      beads.push({
        startMs: line.time + Math.max(0, word.start - rawStart) * scale,
        endMs: line.time + Math.max(0, word.end - rawStart) * scale,
        startProgress,
        endProgress: cumulative,
      })
    }
  } else {
    let cursor = line.time
    let cumulative = 0
    for (const token of tokens) {
      const span = (durationMs * token.weight) / totalWeight
      const startProgress = cumulative
      cumulative += token.weight / totalWeight
      beads.push({
        startMs: cursor,
        endMs: cursor + span,
        startProgress,
        endProgress: cumulative,
      })
      cursor += span
    }
  }

  if (beads.length > 0) {
    beads[0].startMs = Math.min(beads[0].startMs, line.time)
    beads[beads.length - 1].endMs = line.time + durationMs
    beads[beads.length - 1].endProgress = 1
  }
  return { nextLine, durationMs, beads }
}

const sweepScheduleCache = new WeakMap<LyricLine, AppleSweepSchedule>()

function getAppleSweepSchedule(
  line: LyricLine,
  nextLine: LyricLine | undefined
): AppleSweepSchedule {
  const cached = sweepScheduleCache.get(line)
  if (cached && cached.nextLine === nextLine) return cached
  const schedule = buildAppleSweepSchedule(line, nextLine)
  sweepScheduleCache.set(line, schedule)
  return schedule
}

/**
 * 计算当前句的逐字 / 逐词扫光进度（0–1）。
 * 对齐应用内 offset 约定：effectiveMs = currentTimeSec * 1000 - offsetMs。
 *
 * 样式 6 保持清晰扫光边界，但把整行线性推进拆成字 / 词级台阶：
 * 每个单元内部用 smoothstep 推进，经过字词边界时自然收速再启动，形成接近真逐字的推进感；
 * 即使普通 LRC 没有逐字时间，也能从节奏上读出字词感。
 */
export function computeAppleLineProgress(
  line: LyricLine | undefined,
  nextLine: LyricLine | undefined,
  currentTimeSec: number,
  offsetMs: number
): number {
  if (!line) return 0
  const effectiveMs = currentTimeSec * 1000 - offsetMs
  if (!Number.isFinite(effectiveMs) || effectiveMs <= line.time) return 0

  if (nextLine && effectiveMs >= nextLine.time) return 1
  const schedule = getAppleSweepSchedule(line, nextLine)
  const sweepEnd = line.time + schedule.durationMs
  if (effectiveMs >= sweepEnd) return 1

  const beads = schedule.beads
  for (let index = 0; index < beads.length; index += 1) {
    const bead = beads[index]
    if (effectiveMs <= bead.endMs || index === beads.length - 1) {
      const duration = Math.max(1, bead.endMs - bead.startMs)
      const local = Math.max(0, Math.min(1, (effectiveMs - bead.startMs) / duration))
      const eased = local * local * (3 - 2 * local)
      return Math.max(
        0,
        Math.min(1, bead.startProgress + (bead.endProgress - bead.startProgress) * eased)
      )
    }
  }
  return 1
}

export interface AppleRowDepth {
  blur: number
  opacity: number
  scale: number
  /** 非焦点行是否保留景深模糊；所有上下文行都应保留，避免远处底部歌词突然变锐 */
  filtered: boolean
}

/**
 * 计算上下文行的景深参数：离当前句越远越模糊、越暗、略微缩小。
 * 过去行比未来行略暗一点，保持 Apple Music「前句退后、下句待进入」的层次。
 */
export function computeAppleRowDepth(
  distance: number,
  direction: 'past' | 'future' | 'active'
): AppleRowDepth {
  if (distance <= 0 || direction === 'active') {
    return { blur: 0, opacity: 1, scale: 1, filtered: false }
  }
  const d = Math.min(4, Math.max(1, distance))
  const blurTable = direction === 'past' ? [0, 1.25, 2.5, 3.7, 4.8] : [0, 1.5, 2.9, 4.3, 5.4]
  const opacityTable =
    direction === 'past' ? [0, 0.4, 0.26, 0.17, 0.1] : [0, 0.52, 0.36, 0.25, 0.16]
  const scaleTable = [1, 0.985, 0.97, 0.958, 0.948]
  return {
    blur: blurTable[d],
    opacity: opacityTable[d],
    scale: scaleTable[d],
    // 不再在 distance > 5 时关闭 blur：底部的远处歌词必须保持柔焦，否则低透明度但轮廓锐利，比当前句还抢眼
    filtered: true,
  }
}

/**
 * 把 0–1 的扫光进度映射到 CSS mask 的百分位。
 * 两端各留出 8% 的余量，保证 0 时整行完全透明、1 时整行完全实心，
 * 中间只保留约 8% 宽度的柔和扫光前沿。
 */
export function appleSweepMaskPercent(progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress))
  return -8 + clamped * 112
}

export function clampAppleBrowseTarget(target: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, target))
}
