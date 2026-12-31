import { useEffect } from 'react'
import { prefersReducedMotionNow } from '../utils/accessibilityPreferences'

/** 与 tokens.css 的 --md-dur-press-release 保持一致 */
export const PRESS_RELEASE_MS = 280

const PRESSABLE_SELECTOR = 'button, [role="button"], [data-press-feedback]'

function isDisabled(el: HTMLElement): boolean {
  if (el instanceof HTMLButtonElement && el.disabled) return true
  return el.getAttribute('aria-disabled') === 'true'
}

function shouldSkipFeedback(): boolean {
  if (
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('low-performance')
  ) {
    return true
  }
  return prefersReducedMotionNow()
}

/**
 * 主界面统一的「松开回弹」按压反馈。
 *
 * `:active` 只能覆盖按住期间，快速点击往往还没压到目标倍率就松开了；
 * 这里在指针松开（或空格 / 回车抬起）的瞬间给控件挂上短暂 `data-press-release`，
 * 让 CSS 把回弹切到更短、带回弹的释放曲线，而不是沿用悬停离开的慢回落。
 * 指针移出后松开、pointercancel、窗口失焦都不算完成点击，不触发回弹。
 */
export function usePressReleaseFeedback(): void {
  useEffect(() => {
    let pressedEl: HTMLElement | null = null
    let releasedEl: HTMLElement | null = null
    let releaseTimer: number | null = null

    const clearRelease = () => {
      if (releaseTimer !== null) {
        window.clearTimeout(releaseTimer)
        releaseTimer = null
      }
      if (releasedEl) {
        releasedEl.removeAttribute('data-press-release')
        releasedEl = null
      }
    }

    const resolveTarget = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof Element)) return null
      const el = target.closest<HTMLElement>(PRESSABLE_SELECTOR)
      if (!el || isDisabled(el)) return null
      return el
    }

    const finishPress = (el: HTMLElement) => {
      if (!el.isConnected || shouldSkipFeedback()) return
      clearRelease()
      el.setAttribute('data-press-release', '')
      releasedEl = el
      releaseTimer = window.setTimeout(() => {
        releaseTimer = null
        if (releasedEl === el) {
          el.removeAttribute('data-press-release')
          releasedEl = null
        }
      }, PRESS_RELEASE_MS)
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.isPrimary === false) return
      pressedEl = resolveTarget(event.target)
    }

    const onPointerUp = (event: PointerEvent) => {
      if (event.button !== 0) return
      const target = pressedEl
      pressedEl = null
      if (!target) return
      // 按下后拖出控件再松开不会触发 click，也不应播回弹
      if (event.target instanceof Node && target.contains(event.target)) {
        finishPress(target)
      }
    }

    const cancelPress = () => {
      pressedEl = null
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || (event.key !== ' ' && event.key !== 'Enter')) return
      pressedEl = resolveTarget(event.target)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== ' ' && event.key !== 'Enter') return
      const target = pressedEl
      pressedEl = null
      if (target) finishPress(target)
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('pointerup', onPointerUp, true)
    document.addEventListener('pointercancel', cancelPress, true)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', cancelPress)

    return () => {
      clearRelease()
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('pointerup', onPointerUp, true)
      document.removeEventListener('pointercancel', cancelPress, true)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', cancelPress)
    }
  }, [])
}
