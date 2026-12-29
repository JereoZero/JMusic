/**
 * 歌词滚轮手动浏览的调度工具（框架无关）。
 *
 * 背景：高精度触摸板 / 鼠标滚轮可以在一帧内吐出多个 wheel 事件。
 * 旧实现每个事件都同步写 DOM style、重建恢复跟随定时器，主线程在高频滚动时被打断；
 * 这里把「DOM 写入」合并到下一帧（rAF 合帧），「恢复跟随」防抖定时器在每次滚轮事件刷新，
 * 偏移累计与调度分离，便于单测。
 */

/** 停止滚轮后延迟多久恢复自动跟随（ms） */
export const LYRICS_WHEEL_RESUME_DELAY_MS = 6000

/** 橡皮筋最大拉伸量（px）：越过首/尾边界后允许继续带出的最大距离 */
export const RUBBER_BAND_MAX_PX = 120
/** 回拉优先系数：处于越界状态反向回拉时，按该倍率优先收回越界量，剩余增量才进入边界内 */
export const RUBBER_BAND_RETURN_PRIORITY = 1.5
/** 滚轮停止后多久触发橡皮筋回弹（ms） */
export const RUBBER_BAND_REBOUND_DELAY_MS = 150
/** 越界跟随阶段的短过渡：优先跟手，不拉长动画 */
export const RUBBER_BAND_FOLLOW_TRANSITION = 'transform 0.06s ease-out'
/** 回弹到边界的弹性过渡 */
export const RUBBER_BAND_REBOUND_TRANSITION = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)'

/** 歌词滚轮轻惯性参数：停下后按最近滚动速度再滑一小段，快滚多滑一点但有上限 */
export interface LyricsWheelInertiaConfig {
  /** 单次 wheel 额外滑行距离相对 deltaY 的比例 */
  coastRatio: number
  /** 快速连续滚动可累计的最大额外滑行距离（px） */
  maxCoastPx: number
  /** 滑行速度指数衰减时间常数（ms） */
  decayMs: number
  /** 两次 wheel 间隔超过该值（ms）视为新一轮滚动，不继承旧速度 */
  burstResetMs: number
  /** 剩余滑行距离小于该值（px）即停止 */
  minCoastPx: number
}

export const LYRICS_WHEEL_INERTIA: LyricsWheelInertiaConfig = {
  coastRatio: 0.22,
  maxCoastPx: 160,
  decayMs: 110,
  burstResetMs: 160,
  minCoastPx: 1.5,
}

export interface LyricsWheelInertiaState {
  /** 滑行速度：px / ms（方向与 wheel deltaY 一致） */
  velocity: number
  /** 上一次 wheel 事件时间戳（ms） */
  lastEventMs: number | null
}

export function createLyricsWheelInertiaState(): LyricsWheelInertiaState {
  return { velocity: 0, lastEventMs: null }
}

/** 把一次 wheel 输入累计成滑行速度；方向反转或间隔过久时丢弃旧方向速度 */
export function accumulateLyricsWheelInertia(
  state: LyricsWheelInertiaState,
  deltaY: number,
  nowMs: number,
  config: LyricsWheelInertiaConfig = LYRICS_WHEEL_INERTIA
): LyricsWheelInertiaState {
  if (!Number.isFinite(deltaY) || deltaY === 0) return state
  const sameDirection = Math.sign(state.velocity) === Math.sign(deltaY)
  const withinBurst = state.lastEventMs !== null && nowMs - state.lastEventMs <= config.burstResetMs
  const previous = withinBurst && sameDirection ? state.velocity : 0
  const impulse = (deltaY * config.coastRatio) / config.decayMs
  const maxVelocity = config.maxCoastPx / config.decayMs
  const velocity = Math.max(-maxVelocity, Math.min(maxVelocity, previous + impulse))
  return { velocity, lastEventMs: nowMs }
}

/**
 * 推进一帧滑行，返回本帧应追加到 applyWheelWithRubberBand 的 deltaY。
 * dtMs 限制在 50ms 内，避免后台恢复时一帧跨过大段距离。
 */
export function stepLyricsWheelInertia(
  state: LyricsWheelInertiaState,
  dtMs: number,
  config: LyricsWheelInertiaConfig = LYRICS_WHEEL_INERTIA
): { deltaY: number; velocity: number; active: boolean } {
  const dt = Math.max(0, Math.min(50, Number.isFinite(dtMs) ? dtMs : 0))
  if (dt === 0 || state.velocity === 0) {
    const active = Math.abs(state.velocity) * config.decayMs > config.minCoastPx
    return { deltaY: 0, velocity: active ? state.velocity : 0, active }
  }
  const decay = Math.exp(-dt / config.decayMs)
  const deltaY = state.velocity * config.decayMs * (1 - decay)
  const nextVelocity = state.velocity * decay
  const active = Math.abs(nextVelocity) * config.decayMs > config.minCoastPx
  return { deltaY, velocity: active ? nextVelocity : 0, active }
}

/**
 * 累计滚轮增量到手动偏移。
 * 滚轮向下（deltaY > 0）→ 内容上移 → 手动偏移减小；方向与既有行为保持一致。
 */
export function accumulateWheelOffset(offset: number, deltaY: number): number {
  return offset - deltaY
}

/** 手动偏移的合法区间（橡皮筋未拉伸时的边界） */
export interface ManualOffsetLimits {
  min: number
  max: number
}

export interface ManualOffsetLimitsInput {
  /** 当前自动偏移（让当前行对齐到锚点后的 translateY 分量） */
  autoOffset: number
  /** 歌词容器视口高度（px） */
  containerHeight: number
  /** 歌词内容总高度（px） */
  contentHeight: number
}

/**
 * 推导手动偏移的合法区间。
 *
 * 内容整体 translateY 为 `autoOffset + manualOffset`：
 * - 内容顶边对齐视口顶边（首行刚好到达顶部）：`autoOffset + m = 0` → `m = -autoOffset`
 * - 内容底边对齐视口底边（末行刚好到达底部）：`autoOffset + m + C = H` → `m = H - autoOffset - C`
 * 长内容 / 短内容两种情况下两个边界会交换上下位，统一取 min / max 归一。
 * 尺寸缺失（0）时区间退化为一个点，避免越界。
 */
export function computeManualOffsetLimits({
  autoOffset,
  containerHeight,
  contentHeight,
}: ManualOffsetLimitsInput): ManualOffsetLimits {
  const H = Math.max(0, containerHeight)
  const C = Math.max(0, contentHeight)
  // 归一 -0，避免边界值出现 -0 导致严格比较 / 分类异常
  const norm = (n: number): number => (Object.is(n, -0) ? 0 : n)
  const topEdge = norm(-autoOffset)
  const bottomEdge = norm(H - autoOffset - C)
  return { min: Math.min(topEdge, bottomEdge), max: Math.max(topEdge, bottomEdge) }
}

/** 越界方向：none = 边界内；top = 越过首行边界；bottom = 越过末行边界 */
export type OverscrollSide = 'none' | 'top' | 'bottom'

export interface WheelOffsetResult {
  offset: number
  overscroll: OverscrollSide
}

/**
 * 向外拉伸的渐近阻尼：d = MAX * x / (MAX + x)。
 * 增量随拉伸距离递减，拉伸量渐近收敛到 RUBBER_BAND_MAX_PX，不会无限滑出。
 */
function dampOutward(distance: number): number {
  const x = Math.max(0, distance)
  return (RUBBER_BAND_MAX_PX * x) / (RUBBER_BAND_MAX_PX + x)
}

function classifyOverscroll(offset: number, limits: ManualOffsetLimits): OverscrollSide {
  if (offset > limits.max) return 'bottom'
  if (offset < limits.min) return 'top'
  return 'none'
}

function finalizeOffset(offset: number, limits: ManualOffsetLimits): WheelOffsetResult {
  return { offset, overscroll: classifyOverscroll(offset, limits) }
}

/**
 * 带橡皮筋手感的滚轮偏移计算（纯函数）。
 *
 * 方向约定与 {@link accumulateWheelOffset} 一致：`d = -deltaY`。
 * - 边界内：正常累计，手感与旧行为一致；
 * - 越过 max / min：增量经渐近阻尼压缩，越拉越难，拉伸量有上限；
 * - 已越界时反向回拉：先按 {@link RUBBER_BAND_RETURN_PRIORITY} 倍率优先收回越界量，
 *   回到边界后剩余增量才进入边界内正常滚动。
 */
export function applyWheelWithRubberBand(
  offset: number,
  deltaY: number,
  limits: ManualOffsetLimits
): WheelOffsetResult {
  const d = -deltaY
  const { min, max } = limits

  // 越过末行边界（offset > max）
  if (offset > max) {
    const over = offset - max
    if (d <= 0) {
      // 反向回拉：优先把越界量收回到边界
      const back = -d
      const pulled = Math.min(over, back * RUBBER_BAND_RETURN_PRIORITY)
      const remainingBack = back - pulled / RUBBER_BAND_RETURN_PRIORITY
      const backOffset = max + (over - pulled)
      if (pulled >= over) {
        // 已回到边界：剩余回拉量进入边界内正常累计（继续向 min 方向）
        const next = max - Math.max(0, remainingBack)
        return finalizeOffset(next, limits)
      }
      return { offset: backOffset, overscroll: 'bottom' }
    }
    // 继续向外：渐近阻尼压缩增量
    const nextOut = dampOutward(over + d)
    return { offset: max + nextOut, overscroll: 'bottom' }
  }

  // 越过首行边界（offset < min）
  if (offset < min) {
    const over = min - offset
    if (d >= 0) {
      // 反向回拉：优先把越界量收回到边界
      const back = d
      const pulled = Math.min(over, back * RUBBER_BAND_RETURN_PRIORITY)
      const remainingBack = back - pulled / RUBBER_BAND_RETURN_PRIORITY
      const backOffset = min - (over - pulled)
      if (pulled >= over) {
        // 已回到边界：剩余回拉量进入边界内正常累计（继续向 max 方向）
        const next = min + Math.max(0, remainingBack)
        return finalizeOffset(next, limits)
      }
      return { offset: backOffset, overscroll: 'top' }
    }
    // 继续向外：渐近阻尼压缩增量
    const nextOut = dampOutward(over - d)
    return { offset: min - nextOut, overscroll: 'top' }
  }

  // 边界内：正常累计；跨边界时越界部分走阻尼
  let next = offset + d
  if (next > max) {
    next = max + dampOutward(next - max)
  } else if (next < min) {
    next = min - dampOutward(min - next)
  }
  return finalizeOffset(next, limits)
}

/**
 * 回弹目标：offset 处于越界状态时返回应回弹到的边界值；边界内返回 null。
 */
export function getOverscrollReboundTarget(
  offset: number,
  limits: ManualOffsetLimits
): number | null {
  if (offset > limits.max) return limits.max
  if (offset < limits.min) return limits.min
  return null
}

export interface WheelScrollSchedulerOptions {
  /** 合帧后实际写回 DOM 的回调（读取当前手动偏移后写 transform） */
  applyFrame: () => void
  /** 停止滚轮、延迟结束后恢复自动跟随 */
  onResumeFollow: () => void
  /** 恢复跟随延迟 ms，默认 {@link LYRICS_WHEEL_RESUME_DELAY_MS} */
  resumeDelayMs?: number
  /** 注入帧调度器（测试用），默认 requestAnimationFrame */
  scheduleFrame?: (cb: () => void) => number
  /** 注入帧取消器（测试用），默认 cancelAnimationFrame */
  cancelFrame?: (id: number) => void
  /** 注入定时器（测试用），默认 setTimeout */
  setTimeout?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>
  /** 注入定时器清理（测试用），默认 clearTimeout */
  clearTimeout?: (timer: ReturnType<typeof setTimeout> | null) => void
}

export interface WheelScrollScheduler {
  /** 请求一帧后执行 DOM 写入；同一帧内多次调用只排一次 */
  requestFrame: () => void
  /** 刷新恢复跟随防抖定时器（每次滚轮事件调用） */
  scheduleResume: () => void
  /** 取消未执行的帧与恢复定时器（手动归位 / 卸载） */
  cancel: () => void
  /** 等同于 cancel，供组件卸载时清理 */
  dispose: () => void
}

/**
 * 创建滚轮调度器：rAF 合帧 + 恢复跟随防抖。
 * 调度器不持有偏移值，偏移由调用方的 ref 维护，避免双份状态来源。
 */
export function createWheelScrollScheduler(
  options: WheelScrollSchedulerOptions
): WheelScrollScheduler {
  const resumeDelayMs = options.resumeDelayMs ?? LYRICS_WHEEL_RESUME_DELAY_MS
  let rafId: number | null = null
  let resumeTimer: ReturnType<typeof setTimeout> | null = null

  const scheduleFrame = options.scheduleFrame ?? ((cb) => requestAnimationFrame(cb))
  const cancelFrame = options.cancelFrame ?? ((id) => cancelAnimationFrame(id))
  const setTimeoutRef = options.setTimeout ?? ((cb, ms) => setTimeout(cb, ms))
  const clearTimeoutRef =
    options.clearTimeout ??
    ((timer) => {
      if (timer) clearTimeout(timer)
    })

  const frame = () => {
    rafId = null
    options.applyFrame()
  }

  const clearResumeTimer = () => {
    if (resumeTimer !== null) {
      clearTimeoutRef(resumeTimer)
      resumeTimer = null
    }
  }

  const requestFrame = () => {
    if (rafId === null) rafId = scheduleFrame(frame)
  }

  const scheduleResume = () => {
    clearResumeTimer()
    resumeTimer = setTimeoutRef(() => {
      resumeTimer = null
      options.onResumeFollow()
    }, resumeDelayMs)
  }

  const cancel = () => {
    if (rafId !== null) {
      cancelFrame(rafId)
      rafId = null
    }
    clearResumeTimer()
  }

  return {
    requestFrame,
    scheduleResume,
    cancel,
    dispose: cancel,
  }
}
