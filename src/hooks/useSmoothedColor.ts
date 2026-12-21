import { useEffect, useRef, useState } from 'react'
import { colord } from 'colord'

const DEFAULT_DURATION_MS = 520

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

/**
 * 把颜色变化平滑成一次「渐变过渡」而不是瞬间跳色。
 * - target 为 null / undefined 时视为「新颜色还没准备好」，保持当前显示色不动（避免切歌瞬间闪回默认黑）
 * - 首次渲染直接使用 target（没有旧颜色时不做无意义的淡入）
 * - 目标连续变化时从当前显示色重新起步，不会跳回上一次动画的起点
 */
export function useSmoothedColor(
  target: string | null | undefined,
  fallback = '#181818',
  duration = DEFAULT_DURATION_MS
): string {
  const [display, setDisplay] = useState<string>(() => target ?? fallback)
  const displayRef = useRef(display)
  displayRef.current = display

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

    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)')?.matches === true
    if (reduced || duration <= 0) {
      displayRef.current = target
      setDisplay(target)
      return
    }

    let rafId: number | null = null
    const start = performance.now()
    const schedule = (cb: () => void) =>
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(cb)
        : (setTimeout(cb, 16) as unknown as number)
    const cancel = (id: number) => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id)
      else clearTimeout(id)
    }
    const tick = () => {
      const t = Math.min(1, Math.max(0, (performance.now() - start) / duration))
      const eased = easeOutCubic(t)
      if (t >= 1) {
        displayRef.current = target
        setDisplay(target)
        rafId = null
        return
      }
      const fromRgb = from.toRgb()
      const toRgb = to.toRgb()
      const mixed = colord({
        r: Math.round(fromRgb.r + (toRgb.r - fromRgb.r) * eased),
        g: Math.round(fromRgb.g + (toRgb.g - fromRgb.g) * eased),
        b: Math.round(fromRgb.b + (toRgb.b - fromRgb.b) * eased),
      }).toHex()
      displayRef.current = mixed
      setDisplay(mixed)
      rafId = schedule(tick)
    }
    rafId = schedule(tick)

    return () => {
      if (rafId !== null) cancel(rafId)
    }
  }, [target, duration])

  return display
}
