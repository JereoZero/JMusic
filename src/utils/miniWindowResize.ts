/**
 * mini 窗口正方形等比缩放的纯计算逻辑。
 *
 * 缩放热区只启用右侧整条与右下角（与 macOS 测试10一致）；纯计算仍支持 8 个方向：
 * - 东/南边固定左上角，西/北边随尺寸变化反向平移窗口原点，保持对边不动；
 * - 四角优先取位移更大的轴，保证拖拽跟手且始终是正方形；
 * - 最小边长为 MINI_MIN_WINDOW_SIZE，避免缩小到无法容纳底部播控。
 */
export type MiniResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export interface MiniResizeFrameInput {
  handle: MiniResizeHandle
  /** 开始拖拽时的窗口边长（逻辑像素） */
  startSide: number
  /** 指针相对按下位置的位移（逻辑像素） */
  dx: number
  dy: number
  minSide: number
  /** 可选最大边长（逻辑像素），默认不限制 */
  maxSide?: number
}

export interface MiniResizeFrame {
  /** 新的正方形边长（逻辑像素） */
  side: number
  /** 窗口原点需要移动的逻辑像素偏移（用于保持对边/对角固定） */
  offsetX: number
  offsetY: number
}

/** 四角取位移更大的轴；水平/垂直边直接取对应轴位移 */
function rawSideDelta(handle: MiniResizeHandle, dx: number, dy: number): number {
  switch (handle) {
    case 'e':
      return dx
    case 'w':
      return -dx
    case 's':
      return dy
    case 'n':
      return -dy
    case 'se':
      return Math.abs(dx) >= Math.abs(dy) ? dx : dy
    case 'sw':
      return Math.abs(dx) >= Math.abs(dy) ? -dx : dy
    case 'ne':
      return Math.abs(dx) >= Math.abs(dy) ? dx : -dy
    case 'nw':
      return Math.abs(dx) >= Math.abs(dy) ? -dx : -dy
  }
}

export function computeMiniResizeFrame({
  handle,
  startSide,
  dx,
  dy,
  minSide,
  maxSide,
}: MiniResizeFrameInput): MiniResizeFrame {
  const rawSide = startSide + rawSideDelta(handle, dx, dy)
  const upper =
    typeof maxSide === 'number' && Number.isFinite(maxSide) && maxSide > 0
      ? maxSide
      : Number.POSITIVE_INFINITY
  const clamped = Math.max(minSide, Math.round(Number.isFinite(rawSide) ? rawSide : startSide))
  const side = Math.min(upper, clamped)
  // 用实际生效的边长计算原点偏移，触底最小值时原点不会继续漂移
  const applied = side - startSide
  const offsetX = handle.includes('w') ? -applied : 0
  const offsetY = handle.includes('n') ? -applied : 0
  return { side, offsetX, offsetY }
}

export const MINI_RESIZE_HANDLES: readonly ('e' | 'se')[] = ['e', 'se'] as const

/** 缩放拖拽期间才启用的光标：悬停热区一律保持普通箭头，按住拖动后才由根节点统一切换。 */
export function getMiniResizeCursor(handle: MiniResizeHandle): 'e' | 'se' | null {
  if (handle === 'e') return 'e'
  if (handle === 'se') return 'se'
  return null
}

export function setMiniResizeCursor(handle: MiniResizeHandle | null): void {
  if (typeof document === 'undefined') return
  const cursor = handle ? getMiniResizeCursor(handle) : null
  if (cursor) {
    document.documentElement.dataset.miniResizeCursor = cursor
  } else {
    delete document.documentElement.dataset.miniResizeCursor
  }
}
