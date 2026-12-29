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

export interface MiniPopupSubmenuMetrics {
  width: number
  height: number
  /** 二级菜单面板顶边相对主面板顶边的偏移（已扣除二级面板内边距，使首行与父项对齐） */
  anchorTop: number
}

export interface MiniPopupLayoutInput {
  anchorX: number
  anchorY: number
  mainWidth: number
  mainHeight: number
  submenu?: MiniPopupSubmenuMetrics | null
  bounds: WorkAreaBounds
  edge?: number
  shadowPad?: number
  /** 二级菜单与主面板的水平重叠量，默认 2px（贴住不悬空） */
  overlap?: number
}

export interface MiniPopupLayout {
  /** 弹窗透明窗口整体尺寸与屏幕坐标（含四周阴影留白） */
  windowWidth: number
  windowHeight: number
  windowLeft: number
  windowTop: number
  /** 主面板 / 二级面板相对透明窗口左上角的位置 */
  mainLeft: number
  mainTop: number
  submenu?: { left: number; top: number }
}

/**
 * 计算主菜单 + 可选二级子菜单的整体窗口布局。
 *
 * 主面板位置严格沿用「锚点夹回工作区」的旧口径，展开二级菜单时主面板屏幕位置保持不变：
 * - 优先在右侧贴边展开（水平重叠 overlap），右侧放不下再翻到左侧；
 * - 二级面板首行尽量与父项对齐，底部空间不足时只向上平移二级面板，不移动主面板；
 * - 透明窗口按两面板的并集尺寸重新包住，并保留四周阴影留白。
 */
export function computeMiniPopupLayout(input: MiniPopupLayoutInput): MiniPopupLayout {
  const edge = input.edge ?? DEFAULT_EDGE
  const shadowPad = input.shadowPad ?? MINI_POPUP_SHADOW_PAD
  const overlap = input.overlap ?? 2
  const { anchorX, anchorY, mainWidth, mainHeight, bounds, submenu } = input

  const baseSize = computeWindowSize(mainWidth, mainHeight, shadowPad)
  const basePos = clampPopupPosition(anchorX, anchorY, baseSize, bounds, edge, shadowPad)

  if (!submenu) {
    return {
      windowWidth: baseSize.winWidth,
      windowHeight: baseSize.winHeight,
      windowLeft: basePos.left,
      windowTop: basePos.top,
      mainLeft: shadowPad,
      mainTop: shadowPad,
    }
  }

  const mainLeftAbs = basePos.left + shadowPad
  const mainTopAbs = basePos.top + shadowPad
  const minPanelX = bounds.minX + edge + shadowPad
  const maxPanelX = bounds.maxX - edge - shadowPad
  const minPanelY = bounds.minY + edge + shadowPad
  const maxPanelY = bounds.maxY - edge - shadowPad

  const rightCandidate = mainLeftAbs + mainWidth - overlap
  const leftCandidate = mainLeftAbs - (submenu.width - overlap)
  const rightFits = rightCandidate + submenu.width <= maxPanelX
  const leftFits = leftCandidate >= minPanelX

  let submenuLeftAbs: number
  if (rightFits) {
    submenuLeftAbs = rightCandidate
  } else if (leftFits) {
    submenuLeftAbs = leftCandidate
  } else {
    // 两侧都放不下时选空间较大的一侧并夹回工作区，允许更多覆盖主面板
    const spaceRight = maxPanelX - rightCandidate
    const spaceLeft = leftCandidate + submenu.width - minPanelX
    const raw = spaceRight >= spaceLeft ? rightCandidate : leftCandidate
    submenuLeftAbs = Math.max(minPanelX, Math.min(raw, maxPanelX - submenu.width))
  }

  const rawSubmenuTopAbs = mainTopAbs + submenu.anchorTop
  const submenuTopAbs = Math.max(minPanelY, Math.min(rawSubmenuTopAbs, maxPanelY - submenu.height))

  const minX = Math.min(mainLeftAbs, submenuLeftAbs)
  const minY = Math.min(mainTopAbs, submenuTopAbs)
  const maxX = Math.max(mainLeftAbs + mainWidth, submenuLeftAbs + submenu.width)
  const maxY = Math.max(mainTopAbs + mainHeight, submenuTopAbs + submenu.height)

  const windowLeft = minX - shadowPad
  const windowTop = minY - shadowPad
  return {
    windowWidth: maxX - minX + shadowPad * 2,
    windowHeight: maxY - minY + shadowPad * 2,
    windowLeft,
    windowTop,
    mainLeft: mainLeftAbs - windowLeft,
    mainTop: mainTopAbs - windowTop,
    submenu: {
      left: submenuLeftAbs - windowLeft,
      top: submenuTopAbs - windowTop,
    },
  }
}
