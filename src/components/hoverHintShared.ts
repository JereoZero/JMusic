/**
 * 悬停提示（标准锚定 Tooltip + 指针上下文提示）共享的时序常量、单实例注册表与定位夹取。
 *
 * 规则见本地文档 `UI_HOVER_HINT_RULES.md`：所有提示共用同一套延迟 / 偏移 / 层级 / 外观，
 * 调用点不得各写一套常量。
 */

/** 鼠标悬停多久后显示标准锚定提示（ms）；键盘聚焦立即显示 */
export const HOVER_HINT_SHOW_DELAY_MS = 350

/** 主提示显示后，第二行说明再停留多久才出现（ms） */
export const HOVER_HINT_DESCRIPTION_DELAY_MS = 600

/** 指针上下文提示相对指针的偏移（px） */
export const POINTER_HINT_OFFSET_X = 14
export const POINTER_HINT_OFFSET_Y = 18

/** 提示距视口边缘的最小留白（px） */
export const HOVER_HINT_EDGE_GAP = 8

/** 指针提示单行估算尺寸（用于定位夹取；实际文案由紧凑单行样式承载） */
const POINTER_HINT_EST_WIDTH = 120
const POINTER_HINT_EST_HEIGHT = 30

/** 全局同一时间只允许一个悬停提示可见：新提示出现时旧提示立即关闭 */
type HintHideFn = () => void

let activeHint: HintHideFn | null = null

/**
 * 注册当前可见的悬停提示；返回注销函数。
 * 再次注册时会先关闭上一个提示，保证不叠层。
 */
export function registerActiveHoverHint(hide: HintHideFn): () => void {
  const previous = activeHint
  activeHint = hide
  previous?.()
  return () => {
    if (activeHint === hide) activeHint = null
  }
}

/**
 * 交互控件排除选择器：指针上下文提示只允许出现在非交互表面上，
 * 按钮 / 链接 / 输入框 / 菜单角色元素等一律排除，选择器只维护这一份。
 */
export const INTERACTIVE_CONTROL_SELECTOR =
  '[data-context-hint], [data-no-context-hint], button, a, input, textarea, select, [role="button"], [role="switch"], [role="tab"], [role="slider"], [role="menuitem"], [role="option"], [contenteditable="true"]'

/** 把指针位置夹回视口内（留出边缘留白与估算的提示尺寸），返回 fixed 定位坐标 */
export function clampPointerHintPosition(x: number, y: number): { x: number; y: number } {
  const maxX = Math.max(
    HOVER_HINT_EDGE_GAP,
    window.innerWidth - POINTER_HINT_EST_WIDTH - HOVER_HINT_EDGE_GAP
  )
  const maxY = Math.max(
    HOVER_HINT_EDGE_GAP,
    window.innerHeight - POINTER_HINT_EST_HEIGHT - HOVER_HINT_EDGE_GAP
  )
  return {
    x: Math.round(Math.max(HOVER_HINT_EDGE_GAP, Math.min(x + POINTER_HINT_OFFSET_X, maxX))),
    y: Math.round(Math.max(HOVER_HINT_EDGE_GAP, Math.min(y + POINTER_HINT_OFFSET_Y, maxY))),
  }
}

export type TooltipSide = 'top' | 'bottom' | 'right' | 'left'

/** 提示框与触发元素之间的间距（px） */
export const TOOLTIP_GAP = 6

const OPPOSITE_TOOLTIP_SIDE: Record<TooltipSide, TooltipSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
}

/**
 * 空间不足时自动翻到对面的规则：
 * - 提示框尺寸尚未测量（例如 jsdom 返回 0）时沿用调用方指定的 side；
 * - 首选方向放不下且对面放得下时翻转（顶部按钮不再把提示压回按钮上）；
 * - 两侧都放不下时选剩余空间更大的一侧，边缘夹取由后续 useLayoutEffect 兜底。
 */
export function resolveTooltipSide(
  preferred: TooltipSide,
  rect: DOMRect,
  tipWidth: number,
  tipHeight: number,
  viewportWidth: number,
  viewportHeight: number
): TooltipSide {
  if (tipWidth <= 0 || tipHeight <= 0) return preferred
  const neededX = tipWidth + TOOLTIP_GAP + HOVER_HINT_EDGE_GAP
  const neededY = tipHeight + TOOLTIP_GAP + HOVER_HINT_EDGE_GAP
  const fits = (side: TooltipSide) => {
    if (side === 'top') return rect.top >= neededY
    if (side === 'bottom') return viewportHeight - rect.bottom >= neededY
    if (side === 'left') return rect.left >= neededX
    return viewportWidth - rect.right >= neededX
  }
  if (fits(preferred)) return preferred
  const opposite = OPPOSITE_TOOLTIP_SIDE[preferred]
  if (fits(opposite)) return opposite
  if (preferred === 'top' || preferred === 'bottom') {
    return viewportHeight - rect.bottom > rect.top ? 'bottom' : 'top'
  }
  return viewportWidth - rect.right > rect.left ? 'right' : 'left'
}
