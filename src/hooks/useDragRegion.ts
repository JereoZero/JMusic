import { useEffect } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { MAC_FULLSCREEN_ATTR } from '../utils/fullscreenExit'
import { isInteractiveDragTarget } from '../utils/windowDrag'
import {
  DRAG_START_THRESHOLD_PX,
  TITLEBAR_CLICK_JITTER_PX,
  TITLEBAR_DOUBLE_CLICK_MAX_Y,
  canToggleTitlebarMaximize,
  tryStartPlatformWindowDrag,
  toggleTitlebarMaximized,
} from '../utils/windowDragPlatform'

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
export function useDragRegion() {
  useEffect(() => {
    let pending: { x: number; y: number; dragging: boolean } | null = null
    let pendingToggle: { x: number; y: number } | null = null

    const clearPending = () => {
      pending = null
      pendingToggle = null
    }

    const isMacNativeFullscreen = () =>
      document.documentElement.dataset[MAC_FULLSCREEN_ATTR] === 'true'

    const handleMouseDown = (e: MouseEvent) => {
      pending = null
      pendingToggle = null
      // 只响应左键
      if (e.button !== 0) return

      const target = e.target as HTMLElement | null
      if (!target) return

      const dragRegion = target.closest('[data-drag-region]') as HTMLElement | null
      if (!dragRegion) return

      if (isInteractiveDragTarget(target)) return

      if (findScrollableAncestor(target, dragRegion)) return

      // 双击顶栏（主界面 / 全屏歌词共用）：与系统标题栏一致，第一次点击不触发拖动，
      // 第二次按下记录坐标，抬起时未移动才切换最大化 / 还原。
      if (e.detail === 2) {
        if (
          e.clientY <= TITLEBAR_DOUBLE_CLICK_MAX_Y &&
          !target.closest('[data-mini-player-root]') &&
          canToggleTitlebarMaximize(isMacNativeFullscreen())
        ) {
          e.preventDefault()
          pendingToggle = { x: e.clientX, y: e.clientY }
        }
        // 第二下不再启动拖动；其他双击交给元素自己的 onDoubleClick（如 mini 封面）
        return
      }
      if (e.detail > 2) return

      // macOS / Linux 非全屏按下即拖；Windows 延迟到移动超过阈值，避免吞掉双击。
      if (tryStartPlatformWindowDrag(e, isMacNativeFullscreen())) return
      pending = { x: e.clientX, y: e.clientY, dragging: false }
    }

    const handleMouseMove = (e: MouseEvent) => {
      if (pendingToggle) {
        const dx = e.clientX - pendingToggle.x
        const dy = e.clientY - pendingToggle.y
        if (dx * dx + dy * dy > TITLEBAR_CLICK_JITTER_PX * TITLEBAR_CLICK_JITTER_PX) {
          pendingToggle = null
        }
      }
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

    const handleMouseUp = (e: MouseEvent) => {
      const toggle = pendingToggle
      pendingToggle = null
      pending = null
      if (!toggle || e.button !== 0) return
      const dx = e.clientX - toggle.x
      const dy = e.clientY - toggle.y
      if (dx * dx + dy * dy > TITLEBAR_CLICK_JITTER_PX * TITLEBAR_CLICK_JITTER_PX) return
      toggleTitlebarMaximized().catch((err) => {
        console.error('[useDragRegion] toggleMaximize failed:', err)
      })
    }

    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    window.addEventListener('blur', clearPending)
    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
      window.removeEventListener('blur', clearPending)
    }
  }, [])
}
