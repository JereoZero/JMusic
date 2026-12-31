import type { LyricLine } from '../../../../utils/lyricsParser'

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

/** 扫光节拍再向下拆到单个字形：一个字一个拉起相位，词内多字依次被光拉扯出来 */
export interface AppleSweepGlyph {
  text: string
  startMs: number
  endMs: number
  emphasis: boolean
  /** 所属词块（bead）下标；用于外层按词保持不折行 */
  beadIndex: number
}

export interface AppleTokenMotionProfile {
  normalLiftEm: number
  emphasisLiftEm: number
  /** 横向缩放（负值为略收窄，拉长时略变瘦）与纵向伸长，保持形态不在结束后回落 */
  normalScale: number
  normalScaleY: number
  emphasisScale: number
  emphasisScaleY: number
  /**
   * 大波长行波的波形参数（相位单位为 em，沿扫光前沿从字左缘向后计）：
   * - waveFrontProgress：光走到字中心时该字已完成的上升比例；
   * - waveSlopePerEm：光越过字中心后的线性波坡斜率（每 em 上升比例）；
   * - waveEndEm：从字左缘起算，到完全拉满所需的 em 宽度（整条波坡横跨约 4 个字宽）。
   * 相邻字共用同一条空间波形：同一时刻紧跟光后的 3–4 个字处在波坡的不同高度上，
   * 每个字要跨越约 3.5–4 个字宽的时间才拉满，因此形成连续向前推进的宽波坡，
   * 而不是每个字在光到达时各自快速跳到位。
   */
  waveFrontProgress: number
  waveSlopePerEm: number
  waveEndEm: number
  /** 柔光峰值相位（从字左缘起算的 em），与扫光前沿/波坡最快处同一相位 */
  glowPeakEm: number
  normalGlowAlpha: number
  emphasisGlowAlpha: number
}

export interface AppleTokenMotionState {
  liftEm: number
  /** 横向名义缩放（长英文词会再被横向限幅）；缺省时与 scaleY 相同 */
  scale: number
  /** 纵向缩放，默认等于 scale */
  scaleY?: number
  glow: number
  /** 6-1-1 平面斜切角度（deg）；背景行与当前行未扶正的字共用 */
  skewDeg?: number
  /** 6-1-2 轻 3D 后仰角度（deg）；背景行与当前行未扶正的字共用 */
  rotateXDeg?: number
}

/** 样式 6 定稿（62B6）的 3D 后仰扶正参数：背景行持续后仰，当前行由连续变形场从左到右逐字扶正 */
export interface AppleTiltMotionProfile {
  kind: 'plane' | 'depth'
  /** 背景待唱行平面斜切角度（deg）；正值与负值方向由 transform-origin 与 skewX 定义 */
  backgroundSkewDeg: number
  /** 背景待唱行 3D 后仰角度（deg） */
  backgroundRotateXDeg: number
  /** 当前行起始倾斜相对背景行的保留比例（降低倾斜度） */
  activeTiltRatio: number
  /** 单个字从起始倾斜回正到 0 的基准时长（ms） */
  settleMs: number
  /** 阻尼比，0.5 时约有 16% 反向过冲，形成轻微过冲后回正 */
  dampingRatio: number
  glowPeakEm: number
  glowAlpha: number
  /** 连续变形场的横向过渡带宽（按字宽计，默认 3 个字）；越大左右粘连越强 */
  bandChars?: number
  /** 扫光边联动：在 3D 扶正之上，只让字顶随 114° 斜扫光边做纵向微涌，左右边界与基线不动 */
  edgeWave?: AppleEdgeWaveProfile
}

/**
 * 扫光边联动的字顶微涌参数（纯纵向形变）：
 * 只改 glyph 的 scaleY（transform-origin 固定在字脚），scaleX、skew、横向位移全程为 0，
 * 因此整行左右边界和基线保持稳定，动的只有文字上边缘。
 */
export interface AppleEdgeWaveProfile {
  /** 扫光斜边角度（CSS linear-gradient 角度，与 114° 斜扫实光一致） */
  sweepAngleDeg: number
  /** 行高近似（em）：用于估算斜边从字底扫到字顶的穿越窗口 */
  heightEm: number
  /** 字顶微涌峰值（纵向缩放比例增量，0.008 = 峰值 scaleY 1.008） */
  amplitude: number
  /** 过峰值后的指数回落速度；越大收得越快 */
  release: number
}

export const APPLE_CSS_TILT_PLANE_PROFILE: AppleTiltMotionProfile = {
  kind: 'plane',
  backgroundSkewDeg: -8.5,
  backgroundRotateXDeg: 0,
  activeTiltRatio: 0.48,
  settleMs: 420,
  dampingRatio: 0.5,
  glowPeakEm: 0.9,
  glowAlpha: 0.16,
}

export const APPLE_CSS_TILT_DEPTH_PROFILE: AppleTiltMotionProfile = {
  kind: 'depth',
  backgroundSkewDeg: 0,
  backgroundRotateXDeg: 24,
  activeTiltRatio: 0.44,
  settleMs: 480,
  dampingRatio: 0.46,
  glowPeakEm: 0.95,
  glowAlpha: 0.18,
}

/**
 * 样式 6 定稿（60 系列 62B6）：
 * - 背景待唱行保持 6.8° 轻 3D 后仰；当前行未唱时保持同样后仰，光扫过后由连续变形场扶正；
 * - 连续过渡带总宽 3 个字（小黏），左侧字先停稳、右侧字依次跟上，没有横向位移或缩放；
 * - 扫光改为 114° 斜扫实光；光边扫过单字期间只把字顶微涌 0.8%（scaleY 1 → 1.008 → 指数回落），
 *   字脚与左右边界保持不动，波峰沿字顶从左向右推进；不产生横向回弹或左右晃动。
 */
export const APPLE_CSS_TILT_DEPTH_PROFILE_FINAL: AppleTiltMotionProfile = {
  kind: 'depth',
  backgroundSkewDeg: 0,
  backgroundRotateXDeg: 6.8,
  activeTiltRatio: 1,
  settleMs: 300,
  dampingRatio: 0.64,
  glowPeakEm: 1.0,
  glowAlpha: 0.18,
  bandChars: 3.0,
  edgeWave: {
    sweepAngleDeg: 114,
    heightEm: 1.18,
    amplitude: 0.008,
    release: 1.2,
  },
}

/**
 * 6-1 克制档：基于公开实测做行波化合成，而不是只让单字各自完成一次阶跃——
 * - iLyrics（iPhone iOS 27 录屏逐帧拟合）：普通唱词按临界阻尼 1-(1+x)e^-x 渐近上浮，
 *   A=2.01pt（约 0.058em）、tau=0.25s，无过冲、唱完后保持；长音节逐字错峰、放大峰值约 8.1%；
 * - synced-lyrics（实机测帧）：上浮跟随扫光前沿并用 tau=0.415s 的连续平滑，不是逐字阶跃；
 * - MelismaKit：长音节逐字错峰抬升 + 字符级放大/辉光，强调脉冲以光/唱词时钟为准。
 * 这些公开实现都证明「光—字应共享连续时间轴、上浮有明显指数拖尾」，但未给出 Apple 原生逐字纵向拉伸的
 * 精确参数；这里把约 4.2em 宽的大波长行波作为交互目标合成：
 * - 波形以光前沿为唯一自变量：光触到字左缘从 0 平滑启动，到字中心完成 20%，光离开右缘约 32%，
 *   再前进一个字宽约 56%、两个个字宽约 80%，直到光越过约 3.4 个字宽后平滑收满——字顶轮廓横跨约 4 个字宽；
 * - 同一时刻紧跟光后的 3–4 个邻字依次处在 20% / 44% / 68% / 92% 的不同高度上，
 *   高度差均匀落在相邻字之间，形成被光推着向前走的连续波坡，而不是单字起跳后立刻停住；
 * - 位移与纵向抽拉共用同一条波形（字脚锚定），横向同步略微收窄；全程单调渐近，不过冲也不上下弹跳；
 * - 柔光包络与扫光前沿同一相位、峰值落在光离开字右缘前后，并沿波坡拖尾衰减。
 */
export const APPLE_TOKEN_MOTION_PROFILE: AppleTokenMotionProfile = {
  normalLiftEm: 0.068,
  emphasisLiftEm: 0.08,
  normalScale: -0.015,
  normalScaleY: 0.155,
  emphasisScale: -0.02,
  emphasisScaleY: 0.18,
  waveFrontProgress: 0.2,
  waveSlopePerEm: 0.24,
  waveEndEm: 4.25,
  glowPeakEm: 1.0,
  normalGlowAlpha: 0.13,
  emphasisGlowAlpha: 0.28,
}

/** 6-2 逐字感更强档：拖尾更长、纵向抽拉与收窄更大、行波柔光更明显 */
export const APPLE_TOKEN_MOTION_PROFILE_STRONG: AppleTokenMotionProfile = {
  normalLiftEm: 0.076,
  emphasisLiftEm: 0.09,
  normalScale: -0.018,
  normalScaleY: 0.178,
  emphasisScale: -0.024,
  emphasisScaleY: 0.205,
  waveFrontProgress: 0.22,
  waveSlopePerEm: 0.26,
  waveEndEm: 4.35,
  glowPeakEm: 1.0,
  normalGlowAlpha: 0.18,
  emphasisGlowAlpha: 0.38,
}

export interface AppleSweepSchedule {
  nextLine: LyricLine | undefined
  durationMs: number
  beads: AppleSweepBead[]
  glyphs: AppleSweepGlyph[]
}

/**
 * 把整行拆成单字形并分配扫光过字时间：
 * 起止时间只由行内累计字形宽度比例 × durationMs 决定，与扫光前沿的线性位置严格同一坐标系，
 * 不再按增强 LRC 的原始词时长切分（原始词时长与字宽不成比例时，光会走到字前面/后面）。
 */
function expandAppleBeadsToGlyphs(
  beads: AppleSweepBead[],
  lineStartMs: number,
  durationMs: number
): AppleSweepGlyph[] {
  const glyphs: AppleSweepGlyph[] = []
  const weights: number[] = []
  for (const bead of beads) {
    for (const ch of Array.from(bead.text)) {
      glyphs.push({
        text: ch,
        startMs: lineStartMs,
        endMs: lineStartMs + durationMs,
        emphasis: bead.emphasis,
        beadIndex: glyphs.length,
      })
      weights.push(Math.max(0.25, appleTextUnitWeight(ch)))
    }
  }
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  if (glyphs.length === 0 || totalWeight <= 0) return []
  const beadIndexOf: number[] = []
  beads.forEach((bead, beadIndex) => {
    for (let i = 0; i < Array.from(bead.text).length; i += 1) beadIndexOf.push(beadIndex)
  })
  const span = Math.max(1, durationMs)
  let acc = 0
  for (let i = 0; i < glyphs.length; i += 1) {
    glyphs[i].beadIndex = beadIndexOf[i] ?? 0
    glyphs[i].startMs = lineStartMs + (span * acc) / totalWeight
    acc += weights[i]
    glyphs[i].endMs = lineStartMs + (span * acc) / totalWeight
  }
  return glyphs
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
  return {
    nextLine,
    durationMs,
    beads,
    glyphs: expandAppleBeadsToGlyphs(beads, line.time, durationMs),
  }
}

/**
 * 估算句内重点字（标点不参与强调）：
 * - 不再强制把句末最后一个实字标成重点字，避免收尾突然放大/上浮像「跳一下」；
 * - 有真实词时间戳（增强 LRC）时按真实词时长找最长词；
 * - 普通行级 LRC 没有真实词级长短，改用逗号/顿号等分句标点前的实字作为重音，
 *   没有分句时再退回「明显更长」的估算。
 */
function markAppleEmphasisBeads(beads: AppleSweepBead[], hasRealWordTiming = false): void {
  const meaningful = beads
    .map((bead, index) => ({ bead, index }))
    .filter(({ bead }) => APPLE_LYRIC_TEXT_RE.test(bead.text))
  if (meaningful.length < 4) return

  if (!hasRealWordTiming) {
    // 分句标点前的实字作为重音；要求标点后至少还有两个实字，避免句末短顿挫过密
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

  const last = meaningful[meaningful.length - 1]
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

/** 当前句拆到单字形的动效节拍；与扫光共用同一套词时间戳与缓存 */
export function getAppleLineGlyphs(
  line: LyricLine | undefined,
  nextLine: LyricLine | undefined
): AppleSweepGlyph[] {
  if (!line) return []
  return getAppleSweepSchedule(line, nextLine).glyphs
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

/**
 * 临界阻尼阶跃响应：1-(1+x)e^-x（x≤0 时为 0）。
 *
 * 这是 iLyrics 从 iPhone iOS 27 实测 Apple Music 普通唱词上浮拟合出的曲线
 * （lift = A·CD(x)，A=2.01pt、tau=0.25s、唱完后保持，无过冲）。保留该函数作为
 * 公开实测基线参考；样式 6 的新版逐字波场改用「软启动 + 一阶指数拖尾」，
 * 同样单调渐近、无过冲，但拖尾覆盖后续 3–4 个字宽，形成连续行波而不是单字阶跃。
 */
export function appleCriticallyDamped(x: number): number {
  if (!Number.isFinite(x) || x <= 0) return 0
  return 1 - (1 + x) * Math.exp(-x)
}

const APPLE_WAVE_CENTER_EM = 0.5

/**
 * 大波长逐字行波的归一化波形（相位单位为 em，从光前沿到达字左缘起算）：
 * - [0, 0.5em]：光从字左缘走到字中心，波形以零初速的三次曲线平滑加速到 `frontProgress`；
 *   起步速度与后续波坡斜率连续衔接，不在光触字瞬间产生速度突跳；
 * - [0.5em, linearEnd]：光越过字中心后按 `slopePerEm` 匀速爬坡，一个字宽后才走到约四成多，
 *   两三个字宽后仍在上升；
 * - [linearEnd, endEm]：斜率平滑降到 0 并收满到 1，之后保持。
 * 全程单调递增、不过冲、不回落；同一条空间波形套在相邻字形上，使紧跟光后的约 4 个字宽
 * 依次处在不同高度，相邻字之间是连续过渡而不是各自跳起。
 */
export function appleWaveProgress(
  phaseEm: number,
  shape: Pick<AppleTokenMotionProfile, 'waveFrontProgress' | 'waveSlopePerEm' | 'waveEndEm'>
): number {
  if (!Number.isFinite(phaseEm) || phaseEm <= 0) return 0
  const front = clamp01(shape.waveFrontProgress)
  const slope = Math.max(0, shape.waveSlopePerEm)
  const endEm = Math.max(APPLE_WAVE_CENTER_EM + 0.05, shape.waveEndEm)

  if (phaseEm <= APPLE_WAVE_CENTER_EM) {
    const t = phaseEm / APPLE_WAVE_CENTER_EM
    const a = 3 * front - slope * APPLE_WAVE_CENTER_EM
    const b = slope * APPLE_WAVE_CENTER_EM - 2 * front
    return clamp01(a * t * t + b * t * t * t)
  }

  if (slope <= 1e-6) return front

  // 在 endEm 处以零斜率收满：由二次缓出长度反推线性段终点
  const linearEndValue = Math.max(
    front,
    Math.min(1, 2 - front - slope * (endEm - APPLE_WAVE_CENTER_EM))
  )
  const linearEndEm = APPLE_WAVE_CENTER_EM + Math.max(0, (linearEndValue - front) / slope)
  if (phaseEm <= linearEndEm) {
    return clamp01(front + slope * (phaseEm - APPLE_WAVE_CENTER_EM))
  }
  if (phaseEm >= endEm) return 1
  const tailLength = Math.max(1e-4, endEm - linearEndEm)
  const v = clamp01((phaseEm - linearEndEm) / tailLength)
  const remaining = Math.max(0, 1 - linearEndValue)
  return clamp01(1 - remaining * (1 - v) * (1 - v))
}

/**
 * 随扫光前沿移动的柔光包络：峰值在光离开字右缘前后（`glowPeakEm`），
 * 两侧 C1 平滑、随后沿行波拖尾指数衰减，与抽拉波坡共用同一个 `phaseEm` 相位。
 */
export function appleWaveGlowEnvelope(phaseEm: number, peakEm: number): number {
  if (!Number.isFinite(phaseEm) || phaseEm <= 0) return 0
  const peak = Math.max(0.05, peakEm)
  const z = phaseEm / peak
  return Math.min(1, z * z * Math.exp(2 * (1 - z)))
}

/** 估计当前行每个全角字宽（1em）对应的扫光时长：把字形权重与各自过光窗口合并求平均 */
function estimateAppleMsPerEm(glyphs: AppleSweepGlyph[]): number {
  let totalMs = 0
  let totalWeight = 0
  for (const glyph of glyphs) {
    const span = glyph.endMs - glyph.startMs
    if (!Number.isFinite(span) || span <= 0) continue
    totalMs += span
    totalWeight += Math.max(0.25, appleTextUnitWeight(glyph.text))
  }
  if (totalWeight <= 0) return 200
  const average = totalMs / totalWeight
  return Number.isFinite(average) && average > 0 ? average : 200
}

/**
 * 根据当前播放时间与逐字过光节拍，计算每个字形的位移、横纵缩放和柔光强度。
 * 被光扫到的字形按时间闭式推进，不需要额外定时器或逐字独立动画状态：
 * - 时间原点就是扫光前沿到达该字左缘的时刻（DOM 实测宽度比例，与 mask 同一坐标系）；
 * - 位移与纵向抽拉共用同一条约 4.2em 宽的大波长波形：光到字中心完成 20%，光离开右缘约 44%，
 *   之后每个字宽继续保持同样的上升斜率，直到光越过约 3.4 个字宽后平滑收满；相邻字因此始终处在
 *   同一条连续波坡的相邻位置，整行字顶被光推着一同向前推进，而不是逐字各自起跳；
 * - 字脚为缩放锚点，纵向伸长与位移叠加，让字顶先被向上拉出、字脚随后跟上；横向同步略微收窄；
 * - 全程单调渐近、达到目标后保持，不下落也不过冲；柔光峰值与光离开字右缘同一相位，并沿波坡拖尾衰减。
 */
export function computeAppleTokenMotion(
  glyphs: AppleSweepGlyph[],
  effectiveMs: number,
  profile: AppleTokenMotionProfile = APPLE_TOKEN_MOTION_PROFILE
): AppleTokenMotionState[] {
  if (!Number.isFinite(effectiveMs)) {
    return glyphs.map(() => ({ liftEm: 0, scale: 1, scaleY: 1, glow: 0 }))
  }
  const msPerEm = estimateAppleMsPerEm(glyphs)
  return glyphs.map((glyph) => {
    if (!glyph.text.trim() || effectiveMs <= glyph.startMs) {
      return { liftEm: 0, scale: 1, scaleY: 1, glow: 0 }
    }
    const phaseEm = (effectiveMs - glyph.startMs) / msPerEm
    const lyrical = APPLE_LYRIC_TEXT_RE.test(glyph.text)
    const emphasis = glyph.emphasis && lyrical
    const liftTarget = emphasis ? profile.emphasisLiftEm : profile.normalLiftEm
    const waveRatio = appleWaveProgress(phaseEm, profile)

    if (!lyrical) {
      return { liftEm: liftTarget * waveRatio, scale: 1, scaleY: 1, glow: 0 }
    }

    const scaleXTarget = emphasis ? profile.emphasisScale : profile.normalScale
    const scaleYTarget = emphasis ? profile.emphasisScaleY : profile.normalScaleY
    const glowAlpha = emphasis ? profile.emphasisGlowAlpha : profile.normalGlowAlpha
    const glow = glowAlpha > 0 ? glowAlpha * appleWaveGlowEnvelope(phaseEm, profile.glowPeakEm) : 0
    return {
      liftEm: liftTarget * waveRatio,
      scale: 1 + scaleXTarget * waveRatio,
      scaleY: 1 + scaleYTarget * waveRatio,
      glow,
    }
  })
}

/**
 * 倾斜字被光扫过后的回正响应：t=0 时返回 1（保持当前行降低后的起始倾斜），
 * 之后按欠阻尼弹簧回到 0；第一次过零后产生约 16% 反向过冲，再衰减并平滑归零。
 * 返回值乘起始角度即得到该字当前应保留的倾斜比例。
 */
export function appleUprightSettle(
  elapsedMs: number,
  settleMs: number,
  dampingRatio = 0.5
): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 1
  const duration = Math.max(80, Number.isFinite(settleMs) ? settleMs : 420)
  if (elapsedMs >= duration * 2.6) return 0
  const z = Math.max(0.25, Math.min(0.75, dampingRatio))
  const sqrt = Math.sqrt(1 - z * z)
  const gamma = z / sqrt
  const firstZeroPhase = Math.PI / 2 + Math.asin(z)
  // 让第一次过零落在约 0.58 × duration，随后保留约 16% 的反向过冲
  const omegaD = firstZeroPhase / (0.58 * duration)
  const x = omegaD * elapsedMs
  const raw = Math.exp(-gamma * x) * (Math.cos(x) + gamma * Math.sin(x))
  const tailStart = duration * 1.8
  if (elapsedMs <= tailStart) return raw
  const v = clamp01((elapsedMs - tailStart) / (duration * 0.8))
  const smooth = v * v * (3 - 2 * v)
  return raw * (1 - smooth)
}

/**
 * 扫光边上字顶微涌的纵向缩放增量（最终 scaleY = 1 + 返回值）：
 * u=-1 光边刚碰到字的起始角，u=0 光边中心穿过字心，u=1 光边离开字尾角。
 * 0→1 平滑起势，过峰值后按 release 指数回落并线性收尾，全程单调脉冲、绝不过冲。
 */
export function appleEdgeWaveScaleDelta(
  u: number,
  profile: Pick<AppleEdgeWaveProfile, 'amplitude' | 'release'>
): number {
  if (!Number.isFinite(u)) return 0
  const amplitude = Math.max(0, profile.amplitude)
  if (amplitude <= 0 || u <= -1 || u >= 3.2) return 0
  const pulse =
    u < 0
      ? (() => {
          const t = u + 1
          return t * t * (3 - 2 * t)
        })()
      : Math.exp(-Math.max(0.1, profile.release) * u) * (u <= 2.2 ? 1 : 1 - (u - 2.2) / 1.0)
  return amplitude * pulse
}

/**
 * 6-1-1 / 6-1-2 倾斜扶正：
 * - 旧档位：当前行内每个字在光到达前保持「降低后的起始倾斜」，光触到字左缘后按欠阻尼响应扶正；
 * - 样式 6 定稿（带 edgeWave 的 depth 档，62B6）：整行像一块底部固定、左侧粘连的歌词布，
 *   按字宽累计位置建立总宽 bandChars 个字的连续过渡带（3 字小黏），由左向右连续「抽」正；
 *   只动顶部（3D 后仰扶正 + 字顶沿扫光边的纵向微涌），不做横向缩放或位移，避免每个字左右跳动。
 */
export function computeAppleTiltMotion(
  glyphs: AppleSweepGlyph[],
  effectiveMs: number,
  profile: AppleTiltMotionProfile = APPLE_CSS_TILT_PLANE_PROFILE
): AppleTokenMotionState[] {
  if (!Number.isFinite(effectiveMs)) {
    return glyphs.map(() => ({ liftEm: 0, scale: 1, scaleY: 1, glow: 0 }))
  }
  const activeSkew = profile.backgroundSkewDeg * profile.activeTiltRatio
  const activeRotateX = profile.backgroundRotateXDeg * profile.activeTiltRatio
  if (profile.edgeWave && glyphs.length > 0) {
    // 样式 6 定稿连续变形场：按字宽累计位置计算带内局部进度，只做 3D 后仰扶正与字顶微涌。
    const first = glyphs[0]
    const last = glyphs[glyphs.length - 1]
    const startMs = first.startMs
    const endMs = Math.max(last.endMs, last.startMs + 1)
    const spanMs = Math.max(1, endMs - startMs)
    const weights = glyphs.map((glyph) => Math.max(0.2, appleTextUnitWeight(glyph.text)))
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
    const bandWidth = Math.min(0.9, (profile.bandChars ?? 3.0) / Math.max(1, totalWeight))
    const progress = clamp01((effectiveMs - startMs) / spanMs)
    const front = progress * (1 + bandWidth)
    const msPerEm = estimateAppleMsPerEm(glyphs)
    const edgeWave = profile.edgeWave
    let cursor = 0
    return glyphs.map((glyph, index) => {
      const weight = weights[index]
      const center = (cursor + weight * 0.5) / totalWeight
      cursor += weight
      if (!glyph.text.trim()) {
        return { liftEm: 0, scale: 1, scaleY: 1, glow: 0 }
      }
      const elapsedMs = effectiveMs - glyph.startMs
      const lyrical = APPLE_LYRIC_TEXT_RE.test(glyph.text)
      const phaseEm = Math.max(0, elapsedMs / msPerEm)
      const glow =
        lyrical && elapsedMs > 0 && profile.glowAlpha > 0
          ? profile.glowAlpha *
            appleWaveGlowEnvelope(phaseEm, profile.glowPeakEm) *
            (glyph.emphasis ? 1.25 : 1)
          : 0
      const local = clamp01((front - center) / bandWidth)
      const upright = local * local * (3 - 2 * local)
      let waveScaleY = 1
      if (profile.kind === 'depth' && lyrical) {
        // 扫光边为斜边：它在字内从一侧字角扫到另一侧字角，并不是瞬间穿过字心。
        // 横向穿越行程 = 字宽 + 行高 × |cos θ| / sin θ；这段窗口只驱动纵向 scaleY。
        const span = Math.max(0, glyph.endMs - glyph.startMs)
        const glyphEm = span > 0 && msPerEm > 0 ? span / msPerEm : weight
        const centerMs = glyph.startMs + span * 0.5
        const angleRad = (edgeWave.sweepAngleDeg * Math.PI) / 180
        const sinA = Math.max(0.2, Math.abs(Math.sin(angleRad)))
        const cosA = Math.abs(Math.cos(angleRad))
        const halfWindowEm = Math.max(0.2, 0.5 * (glyphEm + edgeWave.heightEm * (cosA / sinA)))
        const edgeEm = (effectiveMs - centerMs) / Math.max(1, msPerEm)
        const delta = appleEdgeWaveScaleDelta(edgeEm / halfWindowEm, edgeWave)
        if (delta !== 0) waveScaleY = Math.max(0.8, Math.min(1.2, 1 + delta))
      }
      return {
        liftEm: 0,
        scale: 1,
        scaleY: waveScaleY,
        glow,
        skewDeg: undefined,
        rotateXDeg: activeRotateX * (1 - upright),
      }
    })
  }
  const msPerEm = estimateAppleMsPerEm(glyphs)
  return glyphs.map((glyph) => {
    if (!glyph.text.trim()) {
      return { liftEm: 0, scale: 1, scaleY: 1, glow: 0 }
    }
    const elapsedMs = effectiveMs - glyph.startMs
    const settle = appleUprightSettle(elapsedMs, profile.settleMs, profile.dampingRatio)
    const lyrical = APPLE_LYRIC_TEXT_RE.test(glyph.text)
    const phaseEm = Math.max(0, elapsedMs / msPerEm)
    const glow =
      lyrical && elapsedMs > 0 && profile.glowAlpha > 0
        ? profile.glowAlpha *
          appleWaveGlowEnvelope(phaseEm, profile.glowPeakEm) *
          (glyph.emphasis ? 1.25 : 1)
        : 0
    const skew = activeSkew * settle
    const rotateX = activeRotateX * settle
    return {
      liftEm: 0,
      scale: 1,
      scaleY: 1,
      glow,
      skewDeg: profile.backgroundSkewDeg !== 0 ? (skew === 0 ? 0 : skew) : 0,
      rotateXDeg: profile.backgroundRotateXDeg !== 0 ? (rotateX === 0 ? 0 : rotateX) : 0,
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
  const scaleY = state.scaleY ?? state.scale
  const hasLift = state.liftEm > 0.00005
  const hasScale = Math.abs(state.scale - 1) > 0.00005 || Math.abs(scaleY - 1) > 0.00005
  const hasSkew = typeof state.skewDeg === 'number' && Math.abs(state.skewDeg) > 0.02
  const hasRotateX = typeof state.rotateXDeg === 'number' && Math.abs(state.rotateXDeg) > 0.02
  if (!hasLift && !hasScale && !hasSkew && !hasRotateX) return ''
  const parts: string[] = []
  if (hasLift) parts.push(`translate3d(0, ${(-state.liftEm).toFixed(4)}em, 0)`)
  if (hasScale) {
    const scaleX = appleTokenHorizontalScale(state.scale, text)
    parts.push(
      Math.abs(scaleX - scaleY) > 0.0005
        ? `scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`
        : `scale(${scaleX.toFixed(4)})`
    )
  }
  if (hasRotateX) parts.push(`perspective(900px) rotateX(${state.rotateXDeg!.toFixed(3)}deg)`)
  if (hasSkew) parts.push(`skewX(${state.skewDeg!.toFixed(3)}deg)`)
  return parts.join(' ')
}

/**
 * 计算当前句的扫光进度（0–1）。
 * 对齐应用内 offset 约定：effectiveMs = currentTimeSec * 1000 - offsetMs。
 *
 * 扫光前沿按行内扫光窗口连续线性推进：不再在字/词边界做 smoothstep 收速，
 * 否则每一拍都会「到边界停一下再启动」，视觉上变成蜗牛式一顿一顿往前挪。
 * 逐字感交给逐字 token 自己的上浮/放大时间轴（按各字词 startMs 依次启动），
 * 白色扫光本身保持匀速顺滑。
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
  return clamp01((effectiveMs - line.time) / Math.max(1, schedule.durationMs))
}

export interface ApplePlaybackClock {
  /**
   * 采样平滑后的播放时间（秒）。
   * - 暂停 / 首次播放 / 明显 seek 或切歌时直接对齐 rawSec；
   * - 正常播放时在两次后端进度事件（约 200ms）之间按真实帧间隔推进，
   *   并把每次事件的微小误差摊到随后约 80ms 里慢慢吸收，避免每 200ms 硬重置一次
   *   时间锚点造成的细微跳字 / 抖动。
   */
  sample(nowMs: number, rawSec: number, playing: boolean): number
}

/** 创建逐帧平滑播放时钟；不依赖 React，便于在组件和单测中复用同一套时间逻辑。 */
export function createApplePlaybackClock(): ApplePlaybackClock {
  let time = 0
  let perf = 0
  let lastRaw: number | null = null
  let wasPlaying = false
  let pendingCorrection = 0

  return {
    sample(nowMs: number, rawSec: number, playing: boolean): number {
      const raw = Number.isFinite(rawSec) ? rawSec : 0
      if (!playing) {
        time = raw
        perf = nowMs
        lastRaw = raw
        wasPlaying = false
        pendingCorrection = 0
        return raw
      }
      if (!wasPlaying || lastRaw === null) {
        time = raw
        perf = nowMs
        lastRaw = raw
        wasPlaying = true
        pendingCorrection = 0
        return raw
      }

      const dt = Math.max(0, Math.min(0.1, (nowMs - perf) / 1000))
      perf = nowMs
      time += dt

      if (Math.abs(raw - lastRaw) > 1e-4) {
        const deltaRaw = raw - lastRaw
        lastRaw = raw
        // 回跳、明显前跳（seek / 切歌）或误差过大：直接对齐，不做拖尾
        if (deltaRaw < -0.08 || deltaRaw > 0.75 || Math.abs(raw - time) > 0.4) {
          time = raw
          pendingCorrection = 0
          return raw
        }
        // 普通 200ms 进度事件：累计误差，由后续帧平滑吸收
        pendingCorrection += raw - time
      }

      if (Math.abs(pendingCorrection) > 1e-7) {
        const step = pendingCorrection * Math.min(1, dt / 0.08)
        time += step
        pendingCorrection -= step
      }

      // 后端进度长时间未到时限制超前量，避免前冲失控
      if (time > raw + 0.5) time = raw + 0.5
      return time
    },
  }
}

/** 多行折行时按视觉行宽度分配扫光进度：上一视觉行扫完才轮到下一视觉行 */
export function computeAppleRowSweeps(rowWeights: number[], progress: number): number[] {
  const weights = rowWeights.length > 0 ? rowWeights.map((w) => Math.max(1, w)) : [1]
  const total = weights.reduce((sum, w) => sum + w, 0) || 1
  const clamped = clamp01(progress)
  let prefix = 0
  return weights.map((weight) => {
    const local = clamp01((clamped * total - prefix) / weight)
    prefix += weight
    return local
  })
}

export interface AppleVisualTokenBox {
  top: number
  left: number
  width: number
}

/**
 * 把一行内折行后的 token 盒子按视觉行分组，返回每视觉行的横向宽度。
 * 只依赖同排 token 的 top/left/width（offset* 布局值，不受逐字 transform 影响）。
 */
export function groupAppleVisualRowWidths(boxes: AppleVisualTokenBox[], tolerancePx = 8): number[] {
  if (boxes.length === 0) return [1]
  const rows: Array<{ top: number; left: number; right: number }> = []
  for (const box of boxes) {
    const top = Number.isFinite(box.top) ? box.top : 0
    const left = Number.isFinite(box.left) ? box.left : 0
    const right = left + Math.max(0, Number.isFinite(box.width) ? box.width : 0)
    const row = rows.find((candidate) => Math.abs(candidate.top - top) <= tolerancePx)
    if (row) {
      row.top = Math.min(row.top, top)
      row.left = Math.min(row.left, left)
      row.right = Math.max(row.right, right)
    } else {
      rows.push({ top, left, right })
    }
  }
  rows.sort((a, b) => a.top - b.top)
  return rows.map((row) => Math.max(1, row.right - row.left))
}

export interface AppleGlyphSweepFraction {
  startFraction: number
  endFraction: number
}

/**
 * 用与视觉行权重完全相同的分组方式，把每个字形映射到「光扫过整句」的 0–1 坐标：
 * 行前缀 + 字形在视觉行内的左/右位置，再除以所有视觉行宽度之和。
 * 结果与 computeAppleRowSweeps 的 mask 前沿一一对应：某个字形的 startFraction 就是
 * 光前沿到达其左缘的全局进度，endFraction 是离开其右缘的进度。
 * 所有字形宽度均为 0（如 jsdom 无布局）时返回 null，由调用方回退到按字宽比例的节拍。
 */
export function computeAppleGlyphSweepFractions(
  boxes: AppleVisualTokenBox[],
  tolerancePx = 8
): AppleGlyphSweepFraction[] | null {
  if (boxes.length === 0) return null
  const safeBoxes = boxes.map((box) => ({
    top: Number.isFinite(box.top) ? box.top : 0,
    left: Number.isFinite(box.left) ? box.left : 0,
    width: Math.max(0, Number.isFinite(box.width) ? box.width : 0),
  }))
  if (!safeBoxes.some((box) => box.width > 0)) return null

  const rows: Array<{ top: number; left: number; right: number; indices: number[] }> = []
  safeBoxes.forEach((box, index) => {
    const right = box.left + box.width
    const row = rows.find((candidate) => Math.abs(candidate.top - box.top) <= tolerancePx)
    if (row) {
      row.top = Math.min(row.top, box.top)
      row.left = Math.min(row.left, box.left)
      row.right = Math.max(row.right, right)
      row.indices.push(index)
    } else {
      rows.push({ top: box.top, left: box.left, right, indices: [index] })
    }
  })
  rows.sort((a, b) => a.top - b.top)
  const widths = rows.map((row) => Math.max(1, row.right - row.left))
  const total = widths.reduce((sum, width) => sum + width, 0)
  if (total <= 0) return null

  const fractions = new Array<AppleGlyphSweepFraction>(boxes.length)
  let prefix = 0
  rows.forEach((row, rowIndex) => {
    const width = widths[rowIndex]
    for (const index of row.indices) {
      const box = safeBoxes[index]
      const left = Math.max(0, Math.min(width, box.left - row.left))
      const right = Math.max(left, Math.min(width, left + box.width))
      fractions[index] = {
        startFraction: clamp01((prefix + left) / total),
        endFraction: clamp01((prefix + right) / total),
      }
    }
    prefix += width
  })
  return fractions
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
