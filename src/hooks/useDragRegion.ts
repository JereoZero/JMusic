import { useEffect } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isWindows } from '../utils/platform'

/** 这些元素自己会处理按下事件，永远不参与窗口拖动 */
const INTERACTIVE_SELECTOR = [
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

/** 视口外沿之外不算拖动区，避免点到弹层遮罩时把窗口拖走 */
function isScrollable(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el)
  const overflowY = style.overflowY
  const overflowX = style.overflowX
  const canScrollY =
    (overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1
  const canScrollX =
    (overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1
  return canScrollY || canScrollX
}

/**
 * 沿祖先链找「可滚动且确实有内容可滚」的容器。
 *
 * 命中就放弃拖动：否则在长列表里按下鼠标会被当成拖窗口，
 * 滚动手势被抢走。空列表（scrollHeight <= clientHeight）不算，
 * 那种情况下拖窗口是符合直觉的。
 */
function findScrollableAncestor(target: HTMLElement, root: HTMLElement): HTMLElement | null {
  let el: HTMLElement | null = target
  while (el) {
    if (isScrollable(el)) return el
    if (el === root) break
    el = el.parentElement
  }
  return null
}

/**
 * 全局窗口拖动（macOS titleBarStyle=Overlay 模式下使用）。
 *
 * 原理：监听全局 mousedown，若点击处位于 `data-drag-region` 之内、
 * 且既不是交互元素、也不在可滚动容器里，就调用 Tauri `startDragging()`。
 *
 * 相比 `data-tauri-drag-region`（只在直接标记的元素上生效，不传递给子元素）
 * 和 `-webkit-app-region: drag`（在 Tauri WKWebView 中可能不工作），
 * 此方案通过 `closest()` 向上查找，子元素也能触发拖动。
 *
 * 用法：把 `data-drag-region` 标在**尽量靠外**的容器上（通常是应用根节点），
 * 这样窗口上方任何空白处都能拖动；交互元素与可滚动区域自动排除。
 * 个别元素若仍需排除，加 `data-no-drag`。
 */
/** 拖动阈值：按下后先不启动系统拖动，移动超过该距离才真正拖窗口 */
const DRAG_START_THRESHOLD_PX = 6

export function useDragRegion() {
  useEffect(() => {
    let pending: { x: number; y: number; dragging: boolean } | null = null

    const clearPending = () => {
      pending = null
    }

    const handleMouseDown = (e: MouseEvent) => {
      pending = null
      // 只响应左键
      if (e.button !== 0) return

      const target = e.target as HTMLElement | null
      if (!target) return

      const dragRegion = target.closest('[data-drag-region]') as HTMLElement | null
      if (!dragRegion) return

      if (target.closest(INTERACTIVE_SELECTOR)) return

      if (findScrollableAncestor(target, dragRegion)) return

      if (!isWindows) {
        // macOS / Linux：系统拖动需要拿到 mouseDown 事件本身（macOS 的
        // performWindowDragWithEvent 只在 mouseDown 上下文有效），保持按下即拖。
        e.preventDefault()
        getCurrentWindow()
          .startDragging()
          .catch((err) => {
            console.error('[useDragRegion] startDragging failed:', err)
          })
        return
      }

      // Windows：按下即进入系统移动循环（WM_NCLBUTTONDOWN / HTCAPTION）会吞掉后续
      // mouseup / dblclick，导致 mini 双击封面无法退出。等指针真正移动超过阈值再拖。
      pending = { x: e.clientX, y: e.clientY, dragging: false }
    }

    const handleMouseMove = (e: MouseEvent) => {
      if (!pending || pending.dragging) return
      if ((e.buttons & 1) === 0) {
        pending = null
        return
      }
      const dx = e.clientX - pending.x
      const dy = e.clientY - pending.y
      if (dx * dx + dy * dy < DRAG_START_THRESHOLD_PX * DRAG_START_THRESHOLD_PX) return

      pending.dragging = true
      // 阻止默认的文本选中 / 原生拖拽，避免它们和窗口拖动打架（表现为「拖不稳」）
      e.preventDefault()
      getCurrentWindow()
        .startDragging()
        .catch((err) => {
          console.error('[useDragRegion] startDragging failed:', err)
        })
        .finally(clearPending)
    }

    window.addEventListener('mousedown', handleMouseDown)
    if (isWindows) {
      window.addEventListener('mousemove', handleMouseMove)
      window.addEventListener('mouseup', clearPending)
      window.addEventListener('blur', clearPending)
    }
    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      if (isWindows) {
        window.removeEventListener('mousemove', handleMouseMove)
        window.removeEventListener('mouseup', clearPending)
        window.removeEventListener('blur', clearPending)
      }
    }
  }, [])
}
