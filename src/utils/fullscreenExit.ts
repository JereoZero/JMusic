import { DRAG_REGION_INTERACTIVE_SELECTOR } from './windowDrag'

/** 挂在 <html> 上的 macOS 原生全屏状态标记，供 useDragRegion 同步判断 */
export const MAC_FULLSCREEN_ATTR = 'macFullscreen'

/** 顶栏空白区域高度（与 ViewHeader 的 h-[72px] 对齐） */
export const MAC_FULLSCREEN_EXIT_HINT_ZONE_PX = 72

export const MAC_FULLSCREEN_EXIT_HINT_TEXT = '双击退出全屏'

/**
 * 判断鼠标是否位于 macOS 全屏时「顶栏可退出全屏的空白处」：
 * - 在窗口顶部 72px 内
 * - 位于可拖动区域（data-drag-region）内
 * - 不在按钮、输入框等交互元素上
 */
export function isMacFullscreenExitHintTarget(
  target: EventTarget | null,
  clientY: number
): target is HTMLElement {
  if (!target || typeof target !== 'object') return false
  const el = target as HTMLElement
  if (typeof el.closest !== 'function') return false
  if (clientY < 0 || clientY > MAC_FULLSCREEN_EXIT_HINT_ZONE_PX) return false
  if (!el.closest('[data-drag-region]')) return false
  if (el.closest(DRAG_REGION_INTERACTIVE_SELECTOR)) return false
  return true
}
