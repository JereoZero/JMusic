import { MINI_POPUP_SHADOW_PAD } from './miniPopupProtocol'

/**
 * 迷你右键弹窗的几何计算（纯函数，不依赖 DOM / 窗口对象）。
 *
 * 原实现内嵌在 MiniPopupView.fitWindow 里：先解析主窗口随 payload 传入的工作区，
 * 再按工作区高度约束面板最大高度，最后把锚点（鼠标坐标）对应的面板左上角夹回工作区内。
 * 这里把这三段计算拆成可独立验证的纯函数，组件只负责读取 DOM 尺寸与调用窗口 IPC。
 */

export interface MiniPopupWorkArea {
  x: number
  y: number
  width: number
  height: number
}

export interface WorkAreaBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
  /** 工作区高度（maxY - minY），仅用于面板最大高度约束 */
  workHeight: number
}

/** 面板与屏幕工作区边缘之间的默认留白（逻辑像素），与 miniPopupStyles.EDGE 对齐 */
export const DEFAULT_EDGE = 8
/** 工作区缺失 / 无界时面板高度的兜底上限（逻辑像素） */
export const FALLBACK_MAX_PANEL_HEIGHT = 100000
/** 面板自然高度的最小兜底值（逻辑像素），与原实现一致 */
export const MIN_PANEL_HEIGHT = 120

/**
 * 解析工作区边界；workArea 缺失时退化为无界区域（min=0，max=MAX_SAFE_INTEGER），
 * 与原实现「area 为空就不夹取」的行为一致。
 */
export function resolveWorkAreaBounds(area: MiniPopupWorkArea | null): WorkAreaBounds {
  const minX = area?.x ?? 0
  const minY = area?.y ?? 0
  const maxX = area ? area.x + area.width : Number.MAX_SAFE_INTEGER
  const maxY = area ? area.y + area.height : Number.MAX_SAFE_INTEGER
  return { minX, minY, maxX, maxY, workHeight: maxY - minY }
}

/**
 * 面板允许的最大高度：工作区高度减去上下边缘留白与两侧阴影边距；
 * 无界工作区（缺失或尺寸过大）给一个极大兜底值。结果不小于 120px。
 */
export function computeMaxPanelHeight(
  bounds: WorkAreaBounds,
  edge: number = DEFAULT_EDGE,
  shadowPad: number = MINI_POPUP_SHADOW_PAD
): number {
  const { workHeight } = bounds
  const isFiniteArea = Number.isFinite(workHeight) && workHeight < Number.MAX_SAFE_INTEGER / 2
  if (!isFiniteArea) return FALLBACK_MAX_PANEL_HEIGHT
  return Math.max(MIN_PANEL_HEIGHT, workHeight - edge * 2 - shadowPad * 2)
}

/** 面板实际高度：内容自然高度与最大高度取小。 */
export function computePanelHeight(naturalHeight: number, maxPanel: number): number {
  return Math.min(naturalHeight, maxPanel)
}

export interface MiniPopupWindowSize {
  winWidth: number
  winHeight: number
}

/** 透明窗口整体尺寸 = 面板尺寸 + 四周阴影边距。 */
export function computeWindowSize(
  panelWidth: number,
  panelHeight: number,
  shadowPad: number = MINI_POPUP_SHADOW_PAD
): MiniPopupWindowSize {
  return {
    winWidth: panelWidth + shadowPad * 2,
    winHeight: panelHeight + shadowPad * 2,
  }
}

export interface MiniPopupPosition {
  left: number
  top: number
}

/**
 * 把锚点（鼠标坐标）对应的面板左上角夹回工作区内：
 * 透明边距只负责投影展示，面板左上角对齐锚点；越界时贴工作区边缘（保留 edge 留白）。
 * 入参为未取整坐标，取整由调用方完成。
 */
export function clampPopupPosition(
  anchorX: number,
  anchorY: number,
  size: MiniPopupWindowSize,
  bounds: WorkAreaBounds,
  edge: number = DEFAULT_EDGE,
  shadowPad: number = MINI_POPUP_SHADOW_PAD
): MiniPopupPosition {
  const left = Math.min(
    Math.max(bounds.minX + edge, anchorX - shadowPad),
    Math.max(bounds.minX + edge, bounds.maxX - size.winWidth - edge)
  )
  const top = Math.min(
    Math.max(bounds.minY + edge, anchorY - shadowPad),
    Math.max(bounds.minY + edge, bounds.maxY - size.winHeight - edge)
  )
  return { left, top }
}
