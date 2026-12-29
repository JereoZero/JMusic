/**
 * 共享「弹性滚动定位」参数与纯函数求解器（S2-10）。
 *
 * 供歌词「正在播放」定位（D3 S3-11）与列表 / EntityRail「正在播放 / 选中项」定位（D1 S1-12）共用，
 * 避免两处各写一套弹簧参数导致手感漂移。
 *
 * 设计要点：
 * - 歌词 / 轨道 / 列表定位都使用欠阻尼弹簧解析解：接近目标时自然减速，尾部有轻微过冲再回弹落定
 * - 列表「正在播放」定位的 locate 预设保留「稍微越过一点再 Q 弹回正」的手感，同时收窄过冲幅度、
 *   让末段完整回弹落定（不再靠硬截断把尾部吃掉）
 * - 过冲量随距离自适应：短距离保留小回弹，长距离用 maxOvershootPx 封顶，避免大幅甩动
 * - 返回纯函数 `positionAt(elapsedMs)`，调用方自行用 rAF 驱动并在用户手动滚动时直接丢弃 plan（可中断）
 * - prefers-reduced-motion / 低性能模式直接落到目标（durationMs = 0），不做运动
 */

export type ScrollMotionPresetName = 'lyrics' | 'rail' | 'locate'
export type ScrollSpringPresetName = ScrollMotionPresetName

export interface ScrollSpringPreset {
  /** 弹簧刚度（k），越大节奏越紧 */
  stiffness: number
  /** 质量（m），默认 1 */
  mass: number
  /** 相对距离的基础过冲比例（受下面上下限约束） */
  overshootRatio: number
  /** 最小过冲像素，保证短距离也有轻微 Q 弹 */
  minOvershootPx: number
  /** 最大过冲像素，避免长距离过冲过大 */
  maxOvershootPx: number
  /** 距目标小于该值且速度足够小即视为落定 */
  restDeltaPx: number
  /** 落定速度阈值（px/s） */
  restVelocityPxPerSec: number
  /** 单次定位硬上限，避免极端参数长时间不落定 */
  maxDurationMs: number
}

/**
 * 三个调用场景的共享预设：
 * - lyrics：歌词长距离定位，节奏更舒缓（约 600–800ms），过冲最多 10px
 * - rail：专辑 / 歌手 / 歌单横向轨道选中，更紧促（约 450–650ms），过冲最多 7px
 * - locate：「正在播放」歌曲列表定位（#37），比 rail 稍快、过冲收窄到 5px，
 *   保留可见的轻微过冲 + 回弹，同时把落定窗口放宽到 900ms，保证长列表也完整回弹而不是中途截断
 */
export const SCROLL_SPRING_PRESETS: Record<ScrollSpringPresetName, ScrollSpringPreset> = {
  lyrics: {
    stiffness: 130,
    mass: 1,
    overshootRatio: 0.03,
    minOvershootPx: 2,
    maxOvershootPx: 10,
    restDeltaPx: 0.5,
    restVelocityPxPerSec: 6,
    maxDurationMs: 900,
  },
  rail: {
    stiffness: 210,
    mass: 1,
    overshootRatio: 0.025,
    minOvershootPx: 1.5,
    maxOvershootPx: 7,
    restDeltaPx: 0.35,
    restVelocityPxPerSec: 8,
    maxDurationMs: 650,
  },
  locate: {
    stiffness: 260,
    mass: 1,
    overshootRatio: 0.018,
    minOvershootPx: 1.5,
    maxOvershootPx: 5,
    restDeltaPx: 0.25,
    restVelocityPxPerSec: 14,
    maxDurationMs: 900,
  },
}

/** 供必须走 CSS transition 的调用方（如歌词内容层 transform）复用的减速过冲曲线 */
export const SCROLL_SPRING_CSS_EASE = 'cubic-bezier(0.2, 1.32, 0.32, 1)'

export interface ScrollMotionOptions {
  /** 系统开启「减少动态效果」 */
  reducedMotion?: boolean
  /** 低性能设备 / 低性能模式 */
  lowPerformance?: boolean
  /** 用户接管滚动时的瞬时速度（px/s）；默认从静止开始 */
  initialVelocity?: number
}

export interface ScrollMotionPlan {
  from: number
  to: number
  /** 落定时长；0 表示直接落位（已静止、减少动效或低性能） */
  durationMs: number
  /** 本次计划的理论最大过冲（px，已计入距离自适应与封顶） */
  overshootPx: number
  /** 实际采用的阻尼比（0 < ζ < 1 为轻微回弹） */
  dampingRatio: number
  /** elapsedMs 时刻的位置；到时长后恒等于 to */
  positionAt: (elapsedMs: number) => number
  /** 是否已经落定 */
  isDone: (elapsedMs: number) => boolean
}

export interface ScrollMotionCssTransition {
  /** 可直接写入 el.style.transition 的值；不播放动画时为 'none' */
  transition: string
  durationMs: number
  animated: boolean
}

export interface ScrollMotionCssOptions extends ScrollMotionOptions {
  /** CSS transition 属性，默认 transform */
  property?: string
}

/**
 * 用共享弹簧计划生成 CSS transition（供歌词内容层等不适合 rAF 改 scrollTop 的场景）。
 * 时长来自 `resolveScrollMotion`，因此 reduced-motion / 低性能 / 距离自适应与列表定位同源。
 */
export function resolveScrollMotionTransition(
  from: number,
  to: number,
  presetName: ScrollMotionPresetName = 'lyrics',
  options: ScrollMotionCssOptions = {}
): ScrollMotionCssTransition {
  const plan = resolveScrollMotion(from, to, presetName, options)
  if (plan.durationMs <= 0) {
    return { transition: 'none', durationMs: 0, animated: false }
  }
  const property = options.property ?? 'transform'
  const ease = SCROLL_SPRING_CSS_EASE
  return {
    transition: `${property} ${plan.durationMs}ms ${ease}`,
    durationMs: plan.durationMs,
    animated: true,
  }
}

function instantPlan(from: number, to: number): ScrollMotionPlan {
  return {
    from,
    to,
    durationMs: 0,
    overshootPx: 0,
    dampingRatio: 1,
    positionAt: () => to,
    isDone: () => true,
  }
}

/** 由目标过冲比例反推欠阻尼比 ζ：O = exp(-πζ / sqrt(1 - ζ²)) 的逆解 */
function dampingRatioForOvershoot(overshootRatio: number): number {
  const ratio = Math.min(0.2, Math.max(0.0001, overshootRatio))
  const absLn = Math.abs(Math.log(ratio))
  return absLn / Math.sqrt(Math.PI * Math.PI + absLn * absLn)
}

/**
 * 计算一次从 from 到 to 的弹性滚动计划。
 * 纯函数、无 DOM 依赖；同类输入始终得到同一计划。
 */
export function resolveScrollMotion(
  from: number,
  to: number,
  presetName: ScrollMotionPresetName,
  options: ScrollMotionOptions = {}
): ScrollMotionPlan {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return instantPlan(from, to)
  const distance = to - from
  if (
    options.reducedMotion ||
    options.lowPerformance ||
    Math.abs(distance) < 0.25 ||
    !(presetName in SCROLL_SPRING_PRESETS)
  ) {
    return instantPlan(from, to)
  }

  const preset = SCROLL_SPRING_PRESETS[presetName as ScrollSpringPresetName]
  const absDistance = Math.abs(distance)
  const targetOvershoot = Math.min(
    preset.maxOvershootPx,
    Math.max(preset.minOvershootPx, absDistance * preset.overshootRatio)
  )
  const overshootRatio = Math.min(0.2, targetOvershoot / absDistance)
  const zeta = dampingRatioForOvershoot(overshootRatio)
  const omega = Math.sqrt(preset.stiffness / preset.mass)
  const decay = zeta * omega
  const omegaD = omega * Math.sqrt(Math.max(0, 1 - zeta * zeta))
  const y0 = from - to
  const v0 =
    typeof options.initialVelocity === 'number' && Number.isFinite(options.initialVelocity)
      ? options.initialVelocity
      : 0

  const positionAtRaw = (elapsedMs: number): number => {
    if (elapsedMs <= 0) return from
    const sec = elapsedMs / 1000
    if (zeta >= 0.999) {
      const y = (y0 + (v0 + omega * y0) * sec) * Math.exp(-omega * sec)
      return to + y
    }
    const envelope = Math.exp(-decay * sec)
    const cos = Math.cos(omegaD * sec)
    const sin = Math.sin(omegaD * sec)
    const b = (v0 + decay * y0) / omegaD
    return to + envelope * (y0 * cos + b * sin)
  }

  const velocityAtRaw = (elapsedMs: number): number => {
    if (elapsedMs <= 0) return v0
    const sec = elapsedMs / 1000
    if (zeta >= 0.999) {
      return Math.exp(-omega * sec) * (v0 - omega * (v0 + omega * y0) * sec)
    }
    const envelope = Math.exp(-decay * sec)
    const cos = Math.cos(omegaD * sec)
    const sin = Math.sin(omegaD * sec)
    const b = (v0 + decay * y0) / omegaD
    return envelope * ((-decay * y0 + b * omegaD) * cos + (-decay * b - y0 * omegaD) * sin)
  }

  // 以 4ms 步进寻找最后一次超出落定阈值的时间，得到稳定、可复现的 durationMs
  const sampleStepMs = 4
  let lastActiveMs = 0
  let sampledOvershoot = 0
  for (let t = 0; t <= preset.maxDurationMs; t += sampleStepMs) {
    const pos = positionAtRaw(t)
    const vel = velocityAtRaw(t)
    if (Math.abs(pos - to) > preset.restDeltaPx || Math.abs(vel) > preset.restVelocityPxPerSec) {
      lastActiveMs = t
    }
    const beyond = (pos - to) * Math.sign(distance)
    if (beyond > sampledOvershoot) sampledOvershoot = beyond
  }
  const durationMs = Math.min(preset.maxDurationMs, Math.ceil(lastActiveMs + sampleStepMs))
  const settled = durationMs <= 0

  return {
    from,
    to,
    durationMs: settled ? 0 : durationMs,
    overshootPx: settled ? 0 : Math.max(0, sampledOvershoot),
    dampingRatio: settled ? 1 : zeta,
    positionAt: (elapsedMs: number) => {
      if (settled || elapsedMs >= durationMs) return to
      return positionAtRaw(Math.max(0, elapsedMs))
    },
    isDone: (elapsedMs: number) => settled || elapsedMs >= durationMs,
  }
}
