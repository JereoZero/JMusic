import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotionNow } from '../utils/accessibilityPreferences'

export const OVERLAY_EXIT_MS = 150

function shouldAnimateOverlayExit(): boolean {
  if (
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('low-performance')
  ) {
    return false
  }
  return !prefersReducedMotionNow()
}

/** 当前环境实际会执行的浮层退场时长；低性能 / 减少动态效果时为 0（立即卸载）。 */
export function overlayExitDelayMs(): number {
  return shouldAnimateOverlayExit() ? OVERLAY_EXIT_MS : 0
}

/**
 * 右键菜单 / 小浮层退场保留：业务值关闭后保留最后一次内容与定位一小段时间，
 * 让 `data-state="closing"` 的 CSS 退场动画播完；重新打开会取消退场并直接换成新内容。
 * 开启「减少动态效果」或低性能模式时直接卸载，不延迟关闭。
 */
export function useOverlayPresence<T>(
  activeValue: T | null | undefined,
  exitMs = OVERLAY_EXIT_MS
): { value: T | null; leaving: boolean } {
  const [rendered, setRendered] = useState<T | null>(activeValue ?? null)
  const [leaving, setLeaving] = useState(false)
  const timerRef = useRef<number | null>(null)
  const hadValueRef = useRef(activeValue != null)

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }

    if (activeValue != null) {
      hadValueRef.current = true
      setRendered(activeValue)
      setLeaving(false)
      return
    }

    if (!hadValueRef.current) return
    hadValueRef.current = false

    if (!shouldAnimateOverlayExit() || exitMs <= 0) {
      setRendered(null)
      setLeaving(false)
      return
    }

    setLeaving(true)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setRendered(null)
      setLeaving(false)
    }, exitMs)
  }, [activeValue, exitMs])

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    },
    []
  )

  return {
    value: activeValue ?? rendered,
    leaving: activeValue != null ? false : leaving,
  }
}
