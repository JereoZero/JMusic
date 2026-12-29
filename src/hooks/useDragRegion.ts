import { useEffect } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { MAC_FULLSCREEN_ATTR } from '../utils/fullscreenExit'
import { isInteractiveDragTarget } from '../utils/windowDrag'
import { isMacOS } from '../utils/platform'
import {
  DRAG_START_THRESHOLD_PX,
  TITLEBAR_CLICK_JITTER_PX,
  TITLEBAR_DOUBLE_CLICK_INTERVAL_MS,
  TITLEBAR_DOUBLE_CLICK_MAX_Y,
  TITLEBAR_DOUBLE_CLICK_RADIUS_PX,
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
export function useDragRegion(enabled = true) {
  useEffect(() => {
    if (!enabled) return
    let pending: { x: number; y: number; dragging: boolean } | null = null
    let pendingToggle: { x: number; y: number } | null = null
    let lastTitlebarDown: { x: number; y: number; at: number } | null = null
    let lastToggleAt = 0

    const clearPending = () => {
      pending = null
      pendingToggle = null
      lastTitlebarDown = null
    }

    const isMacNativeFullscreen = () =>
      document.documentElement.dataset[MAC_FULLSCREEN_ATTR] === 'true'

    const isTitlebarDoubleClickTarget = (target: HTMLElement, dragRegion: HTMLElement): boolean =>
      target.closest('[data-mini-player-root]') === null &&
      !isInteractiveDragTarget(target) &&
      !findScrollableAncestor(target, dragRegion) &&
      canToggleTitlebarMaximize(isMacNativeFullscreen())

    const handleMouseDown = (e: MouseEvent) => {
      pending = null
      pendingToggle = null
      // 只响应左键；macOS 的 Ctrl+点击是系统右键手势（WebKit 给的是 button=0 + ctrlKey），
      // 不能抢去启动窗口拖动，否则 contextmenu 会被原生拖动循环吞掉。
      if (e.button !== 0 || (isMacOS && e.ctrlKey)) {
        lastTitlebarDown = null
        return
      }

      const target = e.target as HTMLElement | null
      if (!target) return

      const dragRegion = target.closest('[data-drag-region]') as HTMLElement | null
      if (!dragRegion) {
        lastTitlebarDown = null
        return
      }

      if (isInteractiveDragTarget(target)) {
        lastTitlebarDown = null
        return
      }

      if (findScrollableAncestor(target, dragRegion)) {
        lastTitlebarDown = null
        return
      }

      const inTitlebarZone =
        e.clientY <= TITLEBAR_DOUBLE_CLICK_MAX_Y && isTitlebarDoubleClickTarget(target, dragRegion)

      if (inTitlebarZone) {
        const now = Date.now()
        const prev = lastTitlebarDown
        const isDoubleClick =
          e.detail === 2 ||
          (prev !== null &&
            now - prev.at <= TITLEBAR_DOUBLE_CLICK_INTERVAL_MS &&
            (e.clientX - prev.x) ** 2 + (e.clientY - prev.y) ** 2 <=
              TITLEBAR_DOUBLE_CLICK_RADIUS_PX * TITLEBAR_DOUBLE_CLICK_RADIUS_PX)

        if (isDoubleClick) {
          e.preventDefault()
          pendingToggle = { x: e.clientX, y: e.clientY }
          lastTitlebarDown = null
          return
        }
        if (e.detail > 2) {
          lastTitlebarDown = null
          return
        }
        // 不依赖 WebView 的 e.detail 计数：自己记录第一次按下的位置与时间，
        // 第二下在时间 / 位移容差内即可触发，Windows 与 macOS 行为一致。
        lastTitlebarDown = { x: e.clientX, y: e.clientY, at: now }
      } else {
        // 顶栏之外保留元素自身的双击行为（如 mini 封面），第二下不启动拖动。
        if (e.detail >= 2) {
          lastTitlebarDown = null
          return
        }
        lastTitlebarDown = null
      }

      // Windows 延迟到移动超过阈值才拖窗口，避免吞掉双击。
      // macOS / Linux 非全屏保留按下即拖（系统要求 mouseDown 上下文）。
      if (tryStartPlatformWindowDrag(e, isMacNativeFullscreen())) {
        // 平台原生拖动会接管本次按下，清掉刚记录的第一下，避免快速拖动后的下一次点击被误判为双击
        lastTitlebarDown = null
        return
      }
      pending = { x: e.clientX, y: e.clientY, dragging: false }
    }

    const handleMouseMove = (e: MouseEvent) => {
      if ((e.buttons & 1) !== 0 && lastTitlebarDown) {
        const dx = e.clientX - lastTitlebarDown.x
        const dy = e.clientY - lastTitlebarDown.y
        if (dx * dx + dy * dy > TITLEBAR_DOUBLE_CLICK_RADIUS_PX * TITLEBAR_DOUBLE_CLICK_RADIUS_PX) {
          lastTitlebarDown = null
        }
      }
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
      lastTitlebarDown = null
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
      lastToggleAt = Date.now()
      toggleTitlebarMaximized().catch((err) => {
        console.error('[useDragRegion] toggleMaximize failed:', err)
      })
    }

    // 兜底：某些 WebView 在拖动手势后不会给第二下 mousedown 标 detail=2，
    // 仍可由浏览器原生 dblclick 触发；与上面的 mouseup 路径用时间戳去重。
    const handleDoubleClick = (e: MouseEvent) => {
      if (e.button !== 0 || (isMacOS && e.ctrlKey)) return
      const target = e.target as HTMLElement | null
      if (!target) return
      const dragRegion = target.closest('[data-drag-region]') as HTMLElement | null
      if (!dragRegion) return
      if (e.clientY > TITLEBAR_DOUBLE_CLICK_MAX_Y) return
      if (!isTitlebarDoubleClickTarget(target, dragRegion)) return
      if (Date.now() - lastToggleAt < 400) return
      lastToggleAt = Date.now()
      toggleTitlebarMaximized().catch((err) => {
        console.error('[useDragRegion] toggleMaximize failed:', err)
      })
    }

    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    window.addEventListener('dblclick', handleDoubleClick, true)
    window.addEventListener('blur', clearPending)
    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
      window.removeEventListener('dblclick', handleDoubleClick, true)
      window.removeEventListener('blur', clearPending)
    }
  }, [enabled])
}
