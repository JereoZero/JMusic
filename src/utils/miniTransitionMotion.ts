/**
 * Mini ↔ 主界面空间关联动效：根据 Mini 相对主窗口的位置计算主界面入场时的
 * transform-origin（0..1，对应 CSS 左上角坐标系）和朝向 Mini 的起始位移。
 *
 * 目的：Mini 在左上角 / 右侧时，主界面不再永远从自身中心向外放大，而是从靠近
 * Mini 的方向展开；Mini 位于主窗口中心附近时平滑回落到原有的居中 + 上浮 8px。
 * macOS 原生 Mini 传入 Cocoa 屏幕坐标（y 向上），Windows / React Mini 传入
 * Tauri 窗口坐标（y 向下），两边共用同一套几何与位移算法。
 */

export interface MiniMotionRect {
  x: number
  y: number
  width: number
  height: number
}

export interface MiniExitMotion {
  /** 主界面 transform-origin，0..1（CSS 左上角坐标系） */
  originX: number
  originY: number
  /** 主界面入场起始位移（CSS px，y 向下为正） */
  shiftX: number
  shiftY: number
}

/** 居中 / 无几何信息时与方向 C 初版一致的入场：中心锚点 + 上浮 8px */
export const DEFAULT_MINI_EXIT_MOTION: Readonly<MiniExitMotion> = {
  originX: 0.5,
  originY: 0.5,
  shiftX: 0,
  shiftY: 8,
}

/** 锚点不要贴到真正的 0/100% 边缘，避免壳体在窗口边界处像被裁掉一角 */
export const MINI_EXIT_ORIGIN_INSET = 0.06
/** 起始位移幅度，与方向 C 初版的 8px 上浮保持一致 */
export const MINI_EXIT_SHIFT_PX = 8

function isUsableRect(rect: MiniMotionRect | null | undefined): rect is MiniMotionRect {
  return Boolean(
    rect &&
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 1 &&
    rect.height > 1
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function smoothstep(t: number): number {
  const clamped = clamp(t, 0, 1)
  return clamped * clamped * (3 - 2 * clamped)
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

export interface ComputeMiniExitMotionOptions {
  mini: MiniMotionRect | null | undefined
  main: MiniMotionRect | null | undefined
  /** 输入矩形的 y 轴方向：'down' = 左上角原点向下（Tauri/Windows/React），'up' = Cocoa 左下角原点向上（macOS 原生） */
  yAxis?: 'down' | 'up'
}

export function computeMiniExitMotion({
  mini,
  main,
  yAxis = 'down',
}: ComputeMiniExitMotionOptions): MiniExitMotion {
  if (!isUsableRect(mini) || !isUsableRect(main)) {
    return { ...DEFAULT_MINI_EXIT_MOTION }
  }

  const miniCenterX = mini.x + mini.width / 2
  const miniCenterY = mini.y + mini.height / 2
  const mainCenterX = main.x + main.width / 2
  const mainCenterY = main.y + main.height / 2

  // 归一化到主窗口左上角坐标系（CSS transform-origin 使用百分比）
  const rawOriginX = (miniCenterX - main.x) / main.width
  const rawOriginY =
    yAxis === 'up'
      ? (main.y + main.height - miniCenterY) / main.height
      : (miniCenterY - main.y) / main.height
  const originX = clamp(rawOriginX, MINI_EXIT_ORIGIN_INSET, 1 - MINI_EXIT_ORIGIN_INSET)
  const originY = clamp(rawOriginY, MINI_EXIT_ORIGIN_INSET, 1 - MINI_EXIT_ORIGIN_INSET)

  // 从主窗中心指向 Mini 中心的方向（CSS 坐标系：x 向右、y 向下）
  const dx = miniCenterX - mainCenterX
  const dy = yAxis === 'up' ? mainCenterY - miniCenterY : miniCenterY - mainCenterY
  const distance = Math.hypot(dx, dy)
  if (distance < 0.001) {
    return { ...DEFAULT_MINI_EXIT_MOTION }
  }

  const minDimension = Math.min(main.width, main.height)
  const deadZone = minDimension * 0.1
  const fullZone = minDimension * 0.34
  const strength = smoothstep((distance - deadZone) / (fullZone - deadZone))

  const unitX = dx / distance
  const unitY = dy / distance
  const shiftX =
    unitX * MINI_EXIT_SHIFT_PX * strength + DEFAULT_MINI_EXIT_MOTION.shiftX * (1 - strength)
  const shiftY =
    unitY * MINI_EXIT_SHIFT_PX * strength + DEFAULT_MINI_EXIT_MOTION.shiftY * (1 - strength)

  return {
    originX: round(originX),
    originY: round(originY),
    shiftX: round(shiftX),
    shiftY: round(shiftY),
  }
}

/** 读取 Rust / Swift 事件载荷中的矩形字段（x/y/width/height） */
export function readMotionRect(value: unknown): MiniMotionRect | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const x = record.x
  const y = record.y
  const width = record.width
  const height = record.height
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return null
  }
  return { x, y, width, height }
}
