import { useEffect, useRef, useState } from 'react'
import { colord } from 'colord'
import { useReducedMotionPreference } from './useAccessibilityPreferences'
import { cancelFrame, easeInOutCubic, mixColor, scheduleFrame } from './colorTransition'

export const DEFAULT_COLOR_TRANSITION_MS = 1050
const DEFAULT_DURATION_MS = DEFAULT_COLOR_TRANSITION_MS

/**
 * 把颜色变化平滑成一次「渐变过渡」而不是瞬间跳色。
 * - target 为 null / undefined 时视为「新颜色还没准备好」，保持当前显示色不动（避免切歌瞬间闪回默认黑）
 * - 首次渲染直接使用 target（没有旧颜色时不做无意义的淡入）
 * - 目标连续变化时从当前显示色重新起步，不会跳回上一次动画的起点
 *
 * 这是一个兼容型轻量 hook：供传入任意目标色的调用方（如歌词背景色）使用；
 * 全局专辑表面色的平滑过渡已由单例驱动器 `useAlbumSurfaceBase` 统一承担。
 */
export function useSmoothedColor(
  target: string | null | undefined,
  fallback = '#181818',
  duration = DEFAULT_DURATION_MS
): string {
  const [display, setDisplay] = useState<string>(() => target ?? fallback)
  const displayRef = useRef(display)
  displayRef.current = display
  const reducedMotion = useReducedMotionPreference()

  useEffect(() => {
    if (!target) return
    const current = displayRef.current
    if (target === current) return

    const from = colord(current)
    const to = colord(target)
    if (!from.isValid() || !to.isValid()) {
      displayRef.current = target
      setDisplay(target)
      return
    }
    if (from.toHex() === to.toHex()) {
      displayRef.current = target
      setDisplay(target)
      return
    }

    if (reducedMotion || duration <= 0) {
      displayRef.current = target
      setDisplay(target)
      return
    }

    let rafId: number | null = null
    const start = performance.now()
    let lastPaint = start
    // 颜色过渡约 1s，没必要 60fps 每帧 setState 触发整棵歌词树重渲染；
    // 约 25fps 的采样节奏对缓慢渐变足够平滑，同时显著降低切歌/换背景时的渲染压力。
    const MIN_PAINT_INTERVAL_MS = 40
    const tick = () => {
      const now = performance.now()
      const t = Math.min(1, Math.max(0, (now - start) / duration))
      const eased = easeInOutCubic(t)
      if (t >= 1) {
        displayRef.current = target
        setDisplay(target)
        rafId = null
        return
      }
      if (now - lastPaint >= MIN_PAINT_INTERVAL_MS) {
        lastPaint = now
        displayRef.current = mixColor(from.toHex(), to.toHex(), eased)
        setDisplay(displayRef.current)
      }
      rafId = scheduleFrame(tick)
    }
    rafId = scheduleFrame(tick)

    return () => {
      if (rafId !== null) cancelFrame(rafId)
    }
  }, [target, duration, reducedMotion])

  return display
}
