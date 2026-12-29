/**
 * Mini 窗口右下角正方形等比缩放。
 *
 * 只保留右下角一个方向：拖动时固定左上角（窗口原点不动），始终输出正方形边长；
 * 四角取位移更大的轴，保证纯横向、纯纵向和斜向拖动都跟手。
 */
export interface MiniResizeFrameInput {
  /** 开始拖拽时的窗口边长（逻辑像素） */
  startSide: number
  /** 指针相对按下位置的位移（逻辑像素），向右 / 向下为正 */
  dx: number
  dy: number
  minSide: number
  /** 可选最大边长（逻辑像素），默认不限制 */
  maxSide?: number
}

export interface MiniResizeFrame {
  /** 新的正方形边长（逻辑像素） */
  side: number
}

export function computeMiniResizeFrame({
  startSide,
  dx,
  dy,
  minSide,
  maxSide,
}: MiniResizeFrameInput): MiniResizeFrame {
  const rawSide = startSide + (Math.abs(dx) >= Math.abs(dy) ? dx : dy)
  const upper =
    typeof maxSide === 'number' && Number.isFinite(maxSide) && maxSide > 0
      ? maxSide
      : Number.POSITIVE_INFINITY
  const clamped = Math.max(minSide, Math.round(Number.isFinite(rawSide) ? rawSide : startSide))
  return { side: Math.min(upper, clamped) }
}

/** 缩放拖拽期间才启用的光标：悬停热区一律保持普通箭头，按住拖动后才由根节点统一切换。 */
export function setMiniResizeCursor(active: boolean): void {
  if (typeof document === 'undefined') return
  if (active) {
    document.documentElement.dataset.miniResizeCursor = 'se'
  } else {
    delete document.documentElement.dataset.miniResizeCursor
  }
}
