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

/**
 * 估算一行歌词的演唱时长：只使用 LRC 行级时间戳时，按文字权重估算扫光应该走完的时间，
 * 之后保持全白直到下一句开始，避免长间奏里扫光缓慢爬到下一行。
 */
export function estimateAppleSingingMs(text: string): number {
  let units = 0
  for (const ch of text) {
    if (ch === ' ' || ch === '\t') units += 0.35
    else if (
      ch === ',' ||
      ch === '.' ||
      ch === '!' ||
      ch === '?' ||
      ch === '，' ||
      ch === '。' ||
      ch === '！' ||
      ch === '？'
    )
      units += 0.25
    else {
      const cp = ch.codePointAt(0) ?? 0
      // 中日韩 / 全角字符按 1 个单位，拉丁等半角字符按 0.5 个单位
      units += cp >= 0x2e80 ? 1 : 0.5
    }
  }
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

/**
 * 计算当前句的逐行扫光进度（0–1）。
 * 对齐应用内 offset 约定：effectiveMs = currentTimeSec * 1000 - offsetMs。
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

  const gapMs = nextLine ? nextLine.time - line.time : undefined
  if (nextLine && effectiveMs >= nextLine.time) return 1

  const durationMs = estimateAppleSweepDurationMs(line.text, gapMs)
  return Math.max(0, Math.min(1, (effectiveMs - line.time) / durationMs))
}

export interface AppleRowDepth {
  blur: number
  opacity: number
  scale: number
  /** 非焦点行是否保留景深模糊（远离视口中心的行关闭 filter，减少无谓合成开销） */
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
  const blurTable = direction === 'past' ? [0, 1.25, 2.5, 3.6, 4.5] : [0, 1.5, 2.75, 3.9, 4.5]
  const opacityTable =
    direction === 'past' ? [0, 0.4, 0.26, 0.17, 0.1] : [0, 0.52, 0.36, 0.25, 0.16]
  const scaleTable = [1, 0.985, 0.97, 0.958, 0.948]
  return {
    blur: blurTable[d],
    opacity: opacityTable[d],
    scale: scaleTable[d],
    filtered: distance <= 5,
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
