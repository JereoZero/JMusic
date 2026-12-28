import type { LyricLine } from '../../../utils/lyricsParser'

/** 当前句主行顶部相对歌词视口高度的锚点（对应 Apple Music 当前句偏上、上下文向上收束的构图） */
export const APPLE_CSS_FOCUS_RATIO = 0.3

/**
 * 扫光边缘羽化宽度：0.88em 总羽化（左右各 0.44em，对齐 synced-lyrics 实测的 30/34em），
 * 同时用 4.5% 行宽做上限，保证极短歌词行在进度 0/1 时不会漏出或留白。
 */
export const APPLE_SWEEP_FEATHER_EM = 0.44
export const APPLE_SWEEP_FEATHER_MAX_RATIO = 0.045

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

const APPLE_LYRIC_TEXT_RE = /[\p{L}\p{N}]/u
const APPLE_PUNCTUATION_RE = /[\p{P}\p{S}]/u
const APPLE_CLAUSE_PUNCTUATION_RE = /[，,、；;：:。.！!？?—…]/u

function isApplePunctuation(ch: string): boolean {
  return APPLE_PUNCTUATION_RE.test(ch)
}

function appleTextUnitWeight(ch: string): number {
  if (ch === ' ' || ch === '\t') return 0.35
  if (isApplePunctuation(ch)) return 0.25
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
  text: string
  emphasis: boolean
}

export interface AppleTokenMotionProfile {
  normalLiftEm: number
  emphasisLiftEm: number
  normalPopLiftEm: number
  emphasisPopLiftEm: number
  normalScaleAmp: number
  emphasisScaleAmp: number
  normalHoldScale: number
  emphasisHoldScale: number
  normalPopMs: number
  emphasisPopMs: number
  /**
   * 累计上浮的低通平滑时间常数（ms）：以扫光前沿穿过该字词时的平滑上升为输入，
   * 再做一阶低通，得到「被唱到后慢慢往上托起」的轨迹，而不是瞬间跳到目标高度。
   */
  liftTauMs: number
  normalGlowAlpha: number
  emphasisGlowAlpha: number
  attackRatio: number
}

export interface AppleTokenMotionState {
  liftEm: number
  scale: number
  glow: number
}

/** 6-1 克制档：上浮为主，普通字只有极轻脉冲，重点字短促放大回弹并带很淡的柔光 */
export const APPLE_TOKEN_MOTION_PROFILE: AppleTokenMotionProfile = {
  normalLiftEm: 0.058,
  emphasisLiftEm: 0.07,
  normalPopLiftEm: 0.006,
  emphasisPopLiftEm: 0.014,
  normalScaleAmp: 0.018,
  emphasisScaleAmp: 0.072,
  normalHoldScale: 0,
  emphasisHoldScale: 0.006,
  normalPopMs: 280,
  emphasisPopMs: 560,
  liftTauMs: 240,
  normalGlowAlpha: 0,
  emphasisGlowAlpha: 0.2,
  attackRatio: 0.38,
}

/** 6-2 逐字感更强档：每个字都有可见的放大与上浮保持，重点字强调更明显并带柔光 */
export const APPLE_TOKEN_MOTION_PROFILE_STRONG: AppleTokenMotionProfile = {
  normalLiftEm: 0.072,
  emphasisLiftEm: 0.088,
  normalPopLiftEm: 0.012,
  emphasisPopLiftEm: 0.022,
  normalScaleAmp: 0.05,
  emphasisScaleAmp: 0.1,
  normalHoldScale: 0.014,
  emphasisHoldScale: 0.02,
  normalPopMs: 420,
  emphasisPopMs: 680,
  liftTauMs: 310,
  normalGlowAlpha: 0.06,
  emphasisGlowAlpha: 0.3,
  attackRatio: 0.34,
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
    } else if (isApplePunctuation(ch)) {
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
        text: token.text,
        emphasis: false,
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
        text: token.text,
        emphasis: false,
      })
      cursor += span
    }
  }

  if (beads.length > 0) {
    beads[0].startMs = Math.min(beads[0].startMs, line.time)
    beads[beads.length - 1].endMs = line.time + durationMs
    beads[beads.length - 1].endProgress = 1
    markAppleEmphasisBeads(beads, Boolean(words && words.length > 0))
  }
  return { nextLine, durationMs, beads }
}

/**
 * 估算 1–2 个重点字（标点不参与强调）：
 * - 句末实字固定作为一个重点字；
 * - 有真实词时间戳（增强 LRC）时按真实词时长找最长词；
 * - 普通行级 LRC 没有真实词级长短，改用逗号/顿号等分句标点前的实字作为第二重音，
 *   没有分句时再退回「明显更长」的估算。
 */
function markAppleEmphasisBeads(beads: AppleSweepBead[], hasRealWordTiming = false): void {
  const meaningful = beads
    .map((bead, index) => ({ bead, index }))
    .filter(({ bead }) => APPLE_LYRIC_TEXT_RE.test(bead.text))
  if (meaningful.length === 0) return
  const last = meaningful[meaningful.length - 1]
  last.bead.emphasis = true
  if (meaningful.length < 4) return

  if (!hasRealWordTiming) {
    // 分句标点前的实字作为额外重音；要求标点后至少还有两个实字，避免句末短顿挫过密
    let clauseEmphasisIndex: number | null = null
    for (let i = 1; i < meaningful.length - 1; i += 1) {
      const previous = meaningful[i - 1]
      const next = meaningful[i]
      for (let beadIndex = previous.index + 1; beadIndex < next.index; beadIndex += 1) {
        if (APPLE_CLAUSE_PUNCTUATION_RE.test(beads[beadIndex].text)) {
          clauseEmphasisIndex = previous.index
          break
        }
      }
    }
    if (clauseEmphasisIndex !== null) {
      beads[clauseEmphasisIndex].emphasis = true
      return
    }
  }

  const durations = meaningful
    .map(({ bead }) => Math.max(1, bead.endMs - bead.startMs))
    .sort((a, b) => a - b)
  const median = durations[Math.floor(durations.length / 2)] ?? 1
  let longest = meaningful[0]
  let longestDuration = 0
  for (const candidate of meaningful) {
    const duration = Math.max(1, candidate.bead.endMs - candidate.bead.startMs)
    if (duration > longestDuration) {
      longest = candidate
      longestDuration = duration
    }
  }
  if (longest.index !== last.index && longestDuration >= median * 1.35) {
    longest.bead.emphasis = true
  }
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

/** 当前句的字/词级扫光节拍与文本切片，供样式 6 逐字动效与扫光共用 */
export function getAppleLineBeads(
  line: LyricLine | undefined,
  nextLine: LyricLine | undefined
): AppleSweepBead[] {
  if (!line) return []
  return getAppleSweepSchedule(line, nextLine).beads
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function easeOutQuad(value: number): number {
  const x = clamp01(value)
  return 1 - (1 - x) ** 2
}

function smoothstep(value: number): number {
  const x = clamp01(value)
  return x * x * (3 - 2 * x)
}

function tokenPopEnvelope(elapsedMs: number, durationMs: number, attackRatio: number): number {
  if (elapsedMs <= 0 || durationMs <= 0) return 0
  const x = elapsedMs / durationMs
  if (x >= 1) return 0
  const ratio = Math.max(0.05, Math.min(0.95, attackRatio))
  // 起势用二次缓出（初速约为三次缓出的 2/3），峰值仍落在同一时刻，但第一帧不会突然弹起
  if (x <= ratio) return easeOutQuad(x / ratio)
  return 1 - smoothstep((x - ratio) / (1 - ratio))
}

/**
 * 扫光前沿以匀速穿过某个字词时（0→1 的斜坡），经过一阶低通平滑后的累计上浮进度。
 * 对应 synced-lyrics 实测的「已唱词上浮跟随扫光前沿进度并做 τ≈0.4s 指数平滑」：
 * 字词刚被扫到时只有很轻的起步，随后顺势托起，避免瞬间跳到位。
 */
export function smoothedTokenLiftProgress(
  elapsedMs: number,
  durationMs: number,
  tauMs: number
): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0
  const duration = Math.max(1, durationMs)
  const tau = Math.max(1, tauMs)
  if (elapsedMs < duration) {
    const value = elapsedMs / duration - (tau / duration) * (1 - Math.exp(-elapsedMs / tau))
    return clamp01(value)
  }
  const atEnd = 1 - (tau / duration) * (1 - Math.exp(-duration / tau))
  const value = 1 - (1 - atEnd) * Math.exp(-(elapsedMs - duration) / tau)
  return clamp01(value)
}

/**
 * 根据当前播放时间与扫光节拍，计算每个字/词的位移、缩放和柔光强度。
 * 被扫到的字会按时间闭式推进，不需要额外定时器或逐字独立动画状态：
 * - 位移 = 扫光前沿平滑后的累计上浮 + 扫过瞬间的轻微弹起；
 * - 缩放/柔光 = 起势较快的单峰脉冲，重点字峰值更大、时间更长；
 * - 标点/符号只跟随轻微上浮，不参与放大与柔光，避免逗号句号鼓起来。
 */
export function computeAppleTokenMotion(
  beads: AppleSweepBead[],
  effectiveMs: number,
  profile: AppleTokenMotionProfile = APPLE_TOKEN_MOTION_PROFILE
): AppleTokenMotionState[] {
  return beads.map((bead) => {
    if (!Number.isFinite(effectiveMs) || !bead.text.trim()) {
      return { liftEm: 0, scale: 1, glow: 0 }
    }
    const elapsed = effectiveMs - bead.startMs
    if (elapsed <= 0) {
      return { liftEm: 0, scale: 1, glow: 0 }
    }
    const liftProgress = smoothedTokenLiftProgress(
      elapsed,
      Math.max(1, bead.endMs - bead.startMs),
      profile.liftTauMs
    )
    const lyrical = APPLE_LYRIC_TEXT_RE.test(bead.text)
    const emphasis = bead.emphasis && lyrical
    const liftTarget = emphasis ? profile.emphasisLiftEm : profile.normalLiftEm
    const popLift = lyrical ? (emphasis ? profile.emphasisPopLiftEm : profile.normalPopLiftEm) : 0
    const popDuration = emphasis ? profile.emphasisPopMs : profile.normalPopMs
    const pop = tokenPopEnvelope(elapsed, popDuration, profile.attackRatio)
    const scaleAmp = lyrical ? (emphasis ? profile.emphasisScaleAmp : profile.normalScaleAmp) : 0
    const holdScale = lyrical ? (emphasis ? profile.emphasisHoldScale : profile.normalHoldScale) : 0
    const glowAlpha = lyrical ? (emphasis ? profile.emphasisGlowAlpha : profile.normalGlowAlpha) : 0
    return {
      liftEm: liftTarget * liftProgress + popLift * pop,
      scale: 1 + scaleAmp * pop + holdScale * liftProgress,
      glow: glowAlpha * pop,
    }
  })
}

/**
 * 计算字词横向缩放：长英文词的统一放大若直接等比缩放，会向两侧吞掉相邻空格；
 * 这里把单侧横向增量封顶在约 0.035em（42px 字号下约 1.5px），
 * 多字母单词主要向上「长高」而不是无限变宽，中文单字在常规档位仍接近等比放大。
 */
export function appleTokenHorizontalScale(scale: number, text: string): number {
  const delta = scale - 1
  if (Math.abs(delta) < 1e-5) return 1
  const widthEm = Math.max(1, textWeight(text))
  const maxHorizontalDelta = 0.07 / widthEm
  const deltaX = Math.sign(delta) * Math.min(Math.abs(delta), maxHorizontalDelta)
  return 1 + deltaX
}

/** 生成当前字/词的 CSS transform；底座层与扫光层共用，保证轮廓完全一致 */
export function appleTokenTransform(state: AppleTokenMotionState, text: string): string {
  const hasLift = state.liftEm > 0.00005
  const hasScale = Math.abs(state.scale - 1) > 0.00005
  if (!hasLift && !hasScale) return ''
  const lift = hasLift ? `translate3d(0, ${(-state.liftEm).toFixed(4)}em, 0)` : ''
  if (!hasScale) return lift
  const scaleX = appleTokenHorizontalScale(state.scale, text)
  const scalePart =
    Math.abs(scaleX - state.scale) > 0.0005
      ? `scale(${scaleX.toFixed(4)}, ${state.scale.toFixed(4)})`
      : `scale(${state.scale.toFixed(4)})`
  return lift ? `${lift} ${scalePart}` : scalePart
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
  // 对齐 synced-lyrics 实测的未激活行 0.49 不透明度 / 0.98 缩放，保持当前未唱句比上下文更暗的层次
  const opacityTable =
    direction === 'past' ? [0, 0.36, 0.24, 0.16, 0.09] : [0, 0.48, 0.34, 0.23, 0.15]
  const scaleTable = [1, 0.98, 0.968, 0.956, 0.946]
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
 * 两端各留出最大羽化宽度（4.5%）的余量：进度 0 时羽化右缘刚好贴住行首（全透明），
 * 进度 1 时羽化左缘刚好到达行尾（全实心），中间保持约 0.88em 的柔和扫光前沿。
 */
export function appleSweepMaskPercent(progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress))
  const feather = APPLE_SWEEP_FEATHER_MAX_RATIO * 100
  return -feather + clamped * (100 + feather * 2)
}

export function clampAppleBrowseTarget(target: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, target))
}
