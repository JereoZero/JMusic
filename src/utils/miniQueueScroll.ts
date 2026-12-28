/**
 * Mini 播放列表滚轮惯性滚动（Windows WebView2 原生滚轮没有停止后的惯性滑行）。
 * - 事件增量先按 deltaMode 归一化成像素，再区分鼠标整格与触控板细粒度增量；
 * - 滚轮事件只累加目标位置，rAF 按真实帧间隔用指数缓动追赶目标；停止滚轮后自然减速滑行，
 *   连续滚轮则快速累加目标，大范围滚动不会变慢；
 * - 动画位置由组件以浮点值独立维护，不回读被设备像素量化后的 scrollTop，
 *   避免 dpr=1.25 下每帧步进小于一个物理像素时卡死并永久空转 rAF。
 * 纯函数集中在工具模块里，组件只负责接到 DOM 与 rAF。
 */
export const MINI_QUEUE_WHEEL_LINE_HEIGHT_PX = 36
export const MINI_QUEUE_WHEEL_PAGE_RATIO = 0.9
export const MINI_QUEUE_WHEEL_DISCRETE_GAIN = 1.35
export const MINI_QUEUE_WHEEL_FINE_GAIN = 1.12
export const MINI_QUEUE_WHEEL_DISCRETE_THRESHOLD_PX = 80
export const MINI_QUEUE_SCROLL_SMOOTHING_MS = 72
export const MINI_QUEUE_SCROLL_SETTLE_EPSILON = 0.35

export function normalizeMiniQueueWheelDelta(
  deltaY: number,
  deltaMode: number,
  viewportHeight: number
): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0
  let pixels = deltaY
  if (deltaMode === 1) {
    pixels *= MINI_QUEUE_WHEEL_LINE_HEIGHT_PX
  } else if (deltaMode === 2) {
    pixels *= Math.max(1, viewportHeight) * MINI_QUEUE_WHEEL_PAGE_RATIO
  }
  const discrete =
    deltaMode === 1 || deltaMode === 2 || Math.abs(deltaY) >= MINI_QUEUE_WHEEL_DISCRETE_THRESHOLD_PX
  const gain = discrete ? MINI_QUEUE_WHEEL_DISCRETE_GAIN : MINI_QUEUE_WHEEL_FINE_GAIN
  return pixels * gain
}

export function clampMiniQueueScrollTop(value: number, maxScroll: number): number {
  if (!Number.isFinite(value)) return 0
  const max = Math.max(0, Number.isFinite(maxScroll) ? maxScroll : 0)
  return Math.min(max, Math.max(0, value))
}

/** 指数缓动一帧：无过冲，初始响应快、尾部自然减速；dtMs 为真实帧间隔 */
export function stepMiniQueueScroll(current: number, target: number, dtMs: number): number {
  const dt = Math.min(50, Math.max(0, dtMs))
  if (dt === 0) return current
  const alpha = 1 - Math.exp(-dt / MINI_QUEUE_SCROLL_SMOOTHING_MS)
  return current + (target - current) * alpha
}

export function isMiniQueueScrollSettled(current: number, target: number): boolean {
  return Math.abs(target - current) <= MINI_QUEUE_SCROLL_SETTLE_EPSILON
}
