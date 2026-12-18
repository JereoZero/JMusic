/** 触发元素的视口矩形：用于把浮层贴到按钮附近（而不是全屏居中弹窗）。 */
export interface AnchorRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** 取元素的视口矩形；元素为空时返回 undefined（调用方退化为居中弹窗）。 */
export function anchorFromElement(el: Element | null | undefined): AnchorRect | undefined {
  if (!el) return undefined
  const rect = el.getBoundingClientRect()
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
}

/** 从鼠标事件位置生成锚点（右键菜单这类没有明确触发元素的情况）。 */
export function anchorFromPoint(x: number, y: number): AnchorRect {
  return { left: x, top: y, right: x, bottom: y }
}
