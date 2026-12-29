/**
 * 右键菜单 / 浮层的锚点定位与视口夹取纯函数。
 *
 * 抽出自 SongContextMenu / PlaylistPickerPopover 等既有实现，供共享外壳与各菜单复用，
 * 保持既有定位语义：光标 / 锚点矩形优先贴齐，靠近右/下边缘时夹回视口内并留出边缘留白。
 */

/** 浮层距视口边缘的最小留白（px） */
export const OVERLAY_EDGE_GAP = 8

/** Mini 小窗等紧凑视口高度阈值（低于该高度时优先保证浮层完整放进视口） */
const COMPACT_VIEWPORT_HEIGHT = 420

/** 浮层与触发锚点之间的间隙（px） */
export const ANCHOR_GAP = 8

export interface OverlayViewport {
  width: number
  height: number
}

export interface OverlayPoint {
  x: number
  y: number
}

export interface AnchorRectLike {
  left: number
  top: number
  right: number
  bottom: number
}

/** 光标型锚点：按估算尺寸把 (x, y) 夹回视口内。 */
export function clampOverlayPoint(
  point: OverlayPoint,
  estimate: { width: number; height: number },
  viewport: OverlayViewport
): { left: number; top: number } {
  const left = Math.max(
    OVERLAY_EDGE_GAP,
    Math.min(point.x, viewport.width - estimate.width - OVERLAY_EDGE_GAP)
  )
  const top = Math.max(
    OVERLAY_EDGE_GAP,
    Math.min(point.y, viewport.height - estimate.height - OVERLAY_EDGE_GAP)
  )
  return { left, top }
}

export interface AnchoredPlacement {
  left: number
  top: number
  maxHeight: number
}

/**
 * 元素锚点型浮层：默认在锚点下方左对齐；右侧放不下时右对齐，下方不够则翻到上方。
 * 两侧都不够时选空间更大的一侧并限制浮层高度；无锚点时退化为视口居中小面板。
 *
 * 与旧 PlaylistPickerPopover 的手算逻辑一一对应，便于单测覆盖夹取与翻向分支。
 */
export function placeAnchorRect(
  anchor: AnchorRectLike | undefined,
  width: number,
  naturalHeight: number,
  viewport: OverlayViewport
): AnchoredPlacement {
  const { width: vw, height: vh } = viewport
  const maxViewportH = Math.max(120, vh - OVERLAY_EDGE_GAP * 2)

  if (!anchor) {
    const h = Math.min(naturalHeight, maxViewportH)
    return {
      left: Math.max(OVERLAY_EDGE_GAP, (vw - width) / 2),
      top: Math.max(OVERLAY_EDGE_GAP, (vh - h) / 2),
      maxHeight: maxViewportH,
    }
  }

  let left = anchor.left
  if (left + width > vw - OVERLAY_EDGE_GAP) {
    // 右对齐到按钮右边；仍放不下就贴视口右边缘
    left = Math.max(OVERLAY_EDGE_GAP, Math.min(anchor.right - width, vw - width - OVERLAY_EDGE_GAP))
  }
  left = Math.max(OVERLAY_EDGE_GAP, left)

  const belowTop = anchor.bottom + ANCHOR_GAP
  const spaceBelow = vh - OVERLAY_EDGE_GAP - belowTop
  const spaceAbove = anchor.top - ANCHOR_GAP - OVERLAY_EDGE_GAP
  const fitsBelow = naturalHeight <= spaceBelow
  const fitsAbove = naturalHeight <= spaceAbove
  // 紧凑视口（如 240px Mini 小窗）里上下单侧都放不下，但整个视口放得下时，
  // 不按单侧空间压扁浮层（否则内部表单/底部按钮会被裁切），改为贴近锚点后夹回视口内。
  if (vh < COMPACT_VIEWPORT_HEIGHT && !fitsBelow && !fitsAbove && naturalHeight <= maxViewportH) {
    const desiredTop = spaceBelow >= spaceAbove ? belowTop : anchor.top - ANCHOR_GAP - naturalHeight
    const maxTop = Math.max(OVERLAY_EDGE_GAP, vh - OVERLAY_EDGE_GAP - naturalHeight)
    const top = Math.min(Math.max(OVERLAY_EDGE_GAP, desiredTop), maxTop)
    return { left, top, maxHeight: maxViewportH }
  }
  // 优先在按钮下方展开；下方不够且上方也不够时，选空间更大的一侧并限制浮层高度
  const placeBelow = fitsBelow || (!fitsAbove && spaceBelow >= spaceAbove)
  const available = Math.max(0, placeBelow ? spaceBelow : spaceAbove)
  const maxHeight = Math.min(maxViewportH, Math.max(140, available))
  const renderedHeight = Math.min(naturalHeight, maxHeight)

  let top = placeBelow ? belowTop : anchor.top - ANCHOR_GAP - renderedHeight
  // 用实际渲染高度（renderedHeight）而不是 maxHeight 做边界钳制：
  // maxHeight 是「可用的最大空间」，内容比它矮时按 maxHeight 计算会把浮层推到视口边缘。
  if (top + renderedHeight > vh - OVERLAY_EDGE_GAP) {
    top = Math.max(OVERLAY_EDGE_GAP, vh - OVERLAY_EDGE_GAP - renderedHeight)
  }
  if (top < OVERLAY_EDGE_GAP) top = OVERLAY_EDGE_GAP

  return { left, top, maxHeight }
}
