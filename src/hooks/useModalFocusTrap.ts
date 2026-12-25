import { useEffect, useRef, type RefObject } from 'react'

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return []
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute('aria-hidden') !== 'true' && !el.hasAttribute('hidden')
  )
}

interface UseModalFocusTrapOptions {
  active: boolean
  containerRef: RefObject<HTMLElement | null>
  /** 打开时优先聚焦的元素；未提供则聚焦容器内首个可聚焦元素 */
  initialFocusRef?: RefObject<HTMLElement | null>
  /** 显式指定关闭后恢复焦点的元素；未提供则在打开瞬间捕获当前焦点 */
  restoreFocusElement?: HTMLElement | null
}

/**
 * 模态浮层统一焦点约束：
 * - 打开时焦点进入浮层（不抢已经 autoFocus 到浮层内部的元素）
 * - Tab / Shift+Tab 在浮层可聚焦元素首尾循环
 * - 外部 focusin 强制拉回浮层内部
 * - 关闭或卸载后焦点恢复到打开前元素（调用方显式指定或自动捕获）
 *
 * 与 useEscapeLayer 一样由各模态浮层按 active 独立调用；
 * 非模态页面（如设置整页）不使用焦点陷阱，只做焦点进入标题与全局热键隔离。
 */
export function useModalFocusTrap({
  active,
  containerRef,
  initialFocusRef,
  restoreFocusElement,
}: UseModalFocusTrapOptions) {
  const restoreRef = useRef<HTMLElement | null>(null)
  const wasActiveRef = useRef(false)

  if (active && !wasActiveRef.current && typeof document !== 'undefined') {
    const explicit = restoreFocusElement
    const current = document.activeElement
    restoreRef.current = explicit ?? (current instanceof HTMLElement ? current : null)
  }
  wasActiveRef.current = active

  useEffect(() => {
    if (!active) return
    const container = containerRef.current
    if (!container) return

    const focused = document.activeElement
    if (!(focused instanceof Node) || !container.contains(focused)) {
      const target = initialFocusRef?.current ?? getFocusableElements(container)[0] ?? container
      target.focus({ preventScroll: true })
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const current = containerRef.current
      if (!current) return
      const focusables = getFocusableElements(current)
      if (focusables.length === 0) {
        e.preventDefault()
        current.focus({ preventScroll: true })
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const activeEl = document.activeElement
      if (e.shiftKey) {
        if (activeEl === first || !(activeEl instanceof Node) || !current.contains(activeEl)) {
          e.preventDefault()
          last.focus({ preventScroll: true })
        }
      } else if (activeEl === last || !(activeEl instanceof Node) || !current.contains(activeEl)) {
        e.preventDefault()
        first.focus({ preventScroll: true })
      }
    }

    const onFocusIn = (e: FocusEvent) => {
      const current = containerRef.current
      if (!current) return
      const target = e.target
      if (target instanceof Node && current.contains(target)) return
      const focusables = getFocusableElements(current)
      ;(focusables[0] ?? current).focus({ preventScroll: true })
    }

    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('focusin', onFocusIn)
      const restore = restoreRef.current
      restoreRef.current = null
      if (restore?.isConnected) restore.focus({ preventScroll: true })
    }
  }, [active, containerRef, initialFocusRef])
}
