/**
 * 底部播放栏进度条滚轮调进度的轻惯性模型（#37 后续反馈）。
 *
 * 目标：保留原有「滚轮先只移动进度条预览、停下后再合并 seek 一次」的交互，
 * 但滚轮停下后不要立即定住，而是按最近滚动速度再滑一小段；滚得越快滑得越远，
 * 同时设置滑行上限，避免一次快速滚动跳过整首歌。
 *
 * 纯函数、单位统一为「媒体秒」与「毫秒」，不依赖 DOM，便于单测与不同播放器复用。
 */

export interface WheelSeekInertiaConfig {
  /** 单次滚轮额外滑行距离相对基础步长的比例 */
  coastRatio: number
  /** 快速连续滚动累计滑行距离上限（以基础步长倍数计） */
  maxCoastSteps: number
  /** 滑行速度指数衰减时间常数（ms） */
  decayMs: number
  /** 两次滚轮间隔超过该值（ms）视为新一轮滚动，不继承旧速度 */
  burstResetMs: number
  /** 剩余滑行距离小于该值（秒）即停止 */
  minCoastSecs: number
}

export const WHEEL_SEEK_INERTIA: WheelSeekInertiaConfig = {
  coastRatio: 0.28,
  maxCoastSteps: 1.6,
  decayMs: 90,
  burstResetMs: 160,
  minCoastSecs: 0.02,
}

export interface WheelSeekInertiaState {
  /** 滑行初速度：媒体秒 / 毫秒（方向与 seek 增量一致：向前为正） */
  velocity: number
  /** 上一次滚轮事件时间戳（ms） */
  lastEventMs: number | null
}

export function createWheelSeekInertiaState(): WheelSeekInertiaState {
  return { velocity: 0, lastEventMs: null }
}

/**
 * 把一次滚轮事件折算成基础步长 + 滑行冲量。
 * 滚轮向上（deltaY < 0）→ 进度向前（正）；滚轮向下 → 进度向后（负），与既有手感一致。
 */
export function accumulateWheelSeekImpulse(
  state: WheelSeekInertiaState,
  deltaY: number,
  stepSecs: number,
  nowMs: number,
  config: WheelSeekInertiaConfig = WHEEL_SEEK_INERTIA
): { stepSecs: number; state: WheelSeekInertiaState } {
  if (!Number.isFinite(deltaY) || deltaY === 0) {
    return { stepSecs: 0, state }
  }
  const direction = deltaY > 0 ? -1 : 1
  const baseStep = direction * stepSecs
  const withinBurst = state.lastEventMs !== null && nowMs - state.lastEventMs <= config.burstResetMs
  // 方向反转时丢弃旧方向速度，避免先滑过头再往回拉
  const previous = withinBurst && Math.sign(state.velocity) === direction ? state.velocity : 0
  const impulse = (baseStep * config.coastRatio) / config.decayMs
  const maxVelocity = (stepSecs * config.maxCoastSteps) / config.decayMs
  const velocity = Math.max(-maxVelocity, Math.min(maxVelocity, previous + impulse))
  return {
    stepSecs: baseStep,
    state: { velocity, lastEventMs: nowMs },
  }
}

/**
 * 推进一帧滑行：按指数衰减返回本帧应追加的 seek 距离（媒体秒）。
 * dtMs 被限制在 50ms 内，避免窗口切后台回来时一帧跳过大量时间。
 */
export function stepWheelSeekInertia(
  state: WheelSeekInertiaState,
  dtMs: number,
  config: WheelSeekInertiaConfig = WHEEL_SEEK_INERTIA
): { distanceSecs: number; velocity: number; active: boolean } {
  const dt = Math.max(0, Math.min(50, Number.isFinite(dtMs) ? dtMs : 0))
  if (dt === 0 || state.velocity === 0) {
    const remaining = Math.abs(state.velocity) * config.decayMs
    const active = remaining > config.minCoastSecs
    return { distanceSecs: 0, velocity: active ? state.velocity : 0, active }
  }
  const decay = Math.exp(-dt / config.decayMs)
  const distanceSecs = state.velocity * config.decayMs * (1 - decay)
  const nextVelocity = state.velocity * decay
  const remaining = Math.abs(nextVelocity) * config.decayMs
  const active = remaining > config.minCoastSecs
  return {
    distanceSecs,
    velocity: active ? nextVelocity : 0,
    active,
  }
}

/** 把滑行增量应用到显示时间并夹在 [0, duration]；到边界后是否继续由调用方决定 */
export function applyInertiaStepToTime(
  currentTime: number,
  distanceSecs: number,
  duration: number
): number {
  if (duration <= 0) return 0
  return Math.max(0, Math.min(duration, currentTime + distanceSecs))
}
