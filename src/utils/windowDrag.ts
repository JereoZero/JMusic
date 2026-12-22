/**
 * 交互元素的统一定义：这些元素自己处理按下事件，不参与窗口拖动。
 * 同时用于全屏顶栏提示的空白区域判断，避免把按钮 / 输入框当成可双击退出的空白。
 */
export const DRAG_REGION_INTERACTIVE_SELECTOR = [
  'button',
  'input',
  'textarea',
  'select',
  'a[href]',
  'label',
  '[role="button"]',
  '[role="slider"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[contenteditable="true"]',
  '[data-no-drag]',
].join(', ')

export function isInteractiveDragTarget(target: HTMLElement): boolean {
  return Boolean(target.closest(DRAG_REGION_INTERACTIVE_SELECTOR))
}
