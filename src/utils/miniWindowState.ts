/**
 * mini 窗口的纯状态机与纯几何判定（不依赖 React / Tauri，可直接单测）。
 *
 * 本模块只负责「读入数值/状态 → 给出判定与目标值」，窗口命令调用、
 * 定时器、ref 与 React 状态仍留在 `useMiniWindow` hook 中编排。
 * 边界规则（上限 800、下限 240、队列额外高度 268、夹取容差等）与
 * 历史行为保持一致，改动需同步核对既有测试。
 */
import {
  MINI_MIN_WINDOW_SIZE,
  MINI_MAX_WINDOW_SIZE,
  MINI_QUEUE_EXTENT,
  getMiniWindowHeight,
  clampPositionToWorkAreas,
  clampExpandedWindowToWorkAreas,
  type MiniWindowPosition,
  type WorkAreaRect,
} from './miniWindowGeometry'

/** 恢复进入 mini 前主窗口时兜底使用的尺寸（与 tauri.conf.json 默认窗口一致） */
export const FALLBACK_RESTORE_SIZE = { width: 1200, height: 750 } as const

export interface RestoreRecord {
  width: number
  height: number
  x?: number
  y?: number
}

/** 校验窗口尺寸：必须为有限正数 */
export function isValidSize(width: number, height: number): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
}

/** 校验窗口位置：x/y 必须可转成有限数 */
export function isValidPosition(
  position: { x?: unknown; y?: unknown } | null | undefined
): boolean {
  return Boolean(
    position && Number.isFinite(Number(position.x)) && Number.isFinite(Number(position.y))
  )
}

/** 物理像素 → 逻辑像素；缩放系数非法或结果不是有效正尺寸时返回 null */
export function toLogicalSize(
  payload: { width: number; height: number },
  scaleFactor: number
): { width: number; height: number } | null {
  if (!(scaleFactor > 0) || !Number.isFinite(scaleFactor)) return null
  const width = payload.width / scaleFactor
  const height = payload.height / scaleFactor
  if (!isValidSize(width, height)) return null
  return { width, height }
}

/** 正方形校正的分类结果（对应 useMiniWindow 内 onResized 处理器的判定分支） */
export interface MiniResizeDecision {
  /** 形状是否疑似系统全屏 / 最大化（命中后需 Rust 侧复核，避免误改被最大化的窗口） */
  looksFullscreen: boolean
  /** 是否需要把窗口拉回「专辑框（+队列面板）」形状 */
  shouldEnforce: boolean
  /** 拉回目标边长（逻辑像素）；shouldEnforce 为 false 时无意义 */
  targetSide: number
  /** 拉回目标高度（逻辑像素）；shouldEnforce 为 false 时无意义 */
  targetHeight: number
  /** 形状正确或校正后，应持久化的专辑边长 */
  persistSide: number
}

/**
 * 根据当前逻辑尺寸与队列面板开关，判定 mini 窗口是否需要拉回正方形。
 *
 * 规则与历史实现一致：
 * - 队列打开时窗口高度 = 边长 + MINI_QUEUE_EXTENT；
 * - 宽度/高度超过上限，或高度与预期值相差 ≥1px，都视为形状不符；
 * - 拉回边长在 [MINI_MIN_WINDOW_SIZE, MINI_MAX_WINDOW_SIZE] 内钳制。
 */
export function classifyMiniResize(input: {
  logicalWidth: number
  logicalHeight: number
  queueOpen: boolean
}): MiniResizeDecision {
  const { logicalWidth: w, logicalHeight: h, queueOpen } = input
  const queueExtent = queueOpen ? MINI_QUEUE_EXTENT : 0
  const expectedHeight = w + queueExtent
  const maxHeight = MINI_MAX_WINDOW_SIZE + queueExtent

  const looksFullscreen =
    w > MINI_MAX_WINDOW_SIZE + 0.5 || h > maxHeight + 0.5 || Math.abs(h - expectedHeight) >= 1
  const exceedsMax = w > MINI_MAX_WINDOW_SIZE + 0.5 || h > maxHeight + 0.5
  const shouldEnforce = Math.abs(h - expectedHeight) >= 1 || exceedsMax

  const side = Math.round(
    Math.min(MINI_MAX_WINDOW_SIZE, Math.max(queueOpen ? w : Math.max(w, h), MINI_MIN_WINDOW_SIZE))
  )
  const targetHeight = getMiniWindowHeight(side, queueOpen)
  const persistSide = shouldEnforce
    ? side
    : Math.min(MINI_MAX_WINDOW_SIZE, Math.round(Math.max(w, MINI_MIN_WINDOW_SIZE)))

  return { looksFullscreen, shouldEnforce, targetSide: side, targetHeight, persistSide }
}

/**
 * 进入 mini 前根据读取到的主窗口尺寸/位置构造恢复记录；
 * 尺寸非法时回退兜底尺寸，位置非法则不保留（退出时只恢复尺寸）。
 */
export function buildRestoreRecord(input: {
  logicalWidth: number
  logicalHeight: number
  mainPos: MiniWindowPosition | null
}): RestoreRecord {
  if (!isValidSize(input.logicalWidth, input.logicalHeight)) {
    return { ...FALLBACK_RESTORE_SIZE }
  }
  const record: RestoreRecord = {
    width: Math.round(input.logicalWidth),
    height: Math.round(input.logicalHeight),
  }
  if (isValidPosition(input.mainPos)) {
    record.x = Math.round(Number(input.mainPos?.x))
    record.y = Math.round(Number(input.mainPos?.y))
  }
  return record
}

/** 退出 mini 时校验恢复记录；非法（非有限正尺寸）则回退兜底尺寸 */
export function selectSafeRestore(restore: RestoreRecord | null): RestoreRecord {
  if (restore && isValidSize(restore.width, restore.height)) return restore
  return { ...FALLBACK_RESTORE_SIZE }
}

/** 队列面板展开/回缩时，由当前窗口物理尺寸推导目标边长与高度；尺寸或缩放系数非法时返回 null */
export function deriveQueueResizeTarget(input: {
  physicalWidth: number
  physicalHeight: number
  scale: number
  queueOpen: boolean
}): { side: number; targetHeight: number } | null {
  const { physicalWidth, physicalHeight, scale, queueOpen } = input
  if (!(scale > 0) || !Number.isFinite(scale)) return null
  if (!isValidSize(physicalWidth, physicalHeight)) return null
  const side = Math.round(
    Math.min(MINI_MAX_WINDOW_SIZE, Math.max(physicalWidth / scale, MINI_MIN_WINDOW_SIZE))
  )
  return { side, targetHeight: getMiniWindowHeight(side, queueOpen) }
}

/**
 * 展开队列面板时，判断窗口位置是否需要夹回工作区。
 * 返回需要移动到的位置；null 表示原位不动（工作区为空或本就贴合）。
 */
export function computeExpandedShift(input: {
  original: MiniWindowPosition
  side: number
  targetHeight: number
  scale: number
  workAreas: WorkAreaRect[]
}): MiniWindowPosition | null {
  const { original, side, targetHeight, scale, workAreas } = input
  if (workAreas.length === 0) return null
  const scaleFactor = scale > 0 && Number.isFinite(scale) ? scale : 1
  const widthPhysical = Math.max(1, Math.round(side * scaleFactor))
  const heightPhysical = Math.max(1, Math.round(targetHeight * scaleFactor))
  const shifted = clampExpandedWindowToWorkAreas(original, widthPhysical, heightPhysical, workAreas)
  if (shifted.x !== original.x || shifted.y !== original.y) return shifted
  return null
}

/**
 * 回缩队列面板时，判断当前位置是否仍停留在之前自动上移后的位置（2px 容差）；
 * 是则恢复到展开前的原位置，否则保持当前位置不动。
 */
export function shouldRestoreAfterCollapse(input: {
  current: MiniWindowPosition | null
  shift: { original: MiniWindowPosition; shifted: MiniWindowPosition } | null
}): boolean {
  const { current, shift } = input
  if (!current || !shift) return false
  return Math.abs(current.x - shift.shifted.x) <= 2 && Math.abs(current.y - shift.shifted.y) <= 2
}

/**
 * 进入 mini 时把保存的停靠位置按工作区夹回可用范围。
 * 位置/尺寸为逻辑像素，工作区为物理坐标；换算在本函数内完成。
 */
export function clampSavedPosition(input: {
  position: MiniWindowPosition
  sideLogical: number
  scaleFactor: number
  extraHeightLogical: number
  workAreas: WorkAreaRect[]
}): MiniWindowPosition {
  const { position, sideLogical, scaleFactor, extraHeightLogical, workAreas } = input
  if (workAreas.length === 0) return position
  const scale = scaleFactor > 0 && Number.isFinite(scaleFactor) ? scaleFactor : 1
  const sidePhysical = Math.max(1, Math.round(sideLogical * scale))
  if (extraHeightLogical > 0) {
    const heightPhysical = Math.max(1, Math.round((sideLogical + extraHeightLogical) * scale))
    return clampExpandedWindowToWorkAreas(position, sidePhysical, heightPhysical, workAreas)
  }
  return clampPositionToWorkAreas(position, sidePhysical, sidePhysical, workAreas)
}

/** 换态帧的就绪标记派生：进入 mini 两者先置 false；退出 mini 仅在有待恢复记录时置 false */
export interface ReadyFlags {
  miniReady: boolean
  normalReady: boolean
}

export function deriveReadyFlags(miniMode: boolean, hasRestore: boolean): ReadyFlags {
  if (miniMode) return { miniReady: false, normalReady: false }
  return { miniReady: false, normalReady: hasRestore ? false : true }
}
