import { useLayoutEffect, useRef, useState } from 'react'

export interface SlidingIndicatorRect {
  x: number
  y: number
  width: number
  height: number
}

function sameRect(a: SlidingIndicatorRect | null, b: SlidingIndicatorRect): boolean {
  return (
    Boolean(a) &&
    a !== null &&
    Math.abs(a.x - b.x) < 0.25 &&
    Math.abs(a.y - b.y) < 0.25 &&
    Math.abs(a.width - b.width) < 0.25 &&
    Math.abs(a.height - b.height) < 0.25
  )
}

/**
 * 追踪同一容器内 `[data-tab-item][aria-pressed="true"]` 的布局矩形，供滑动选中指示器使用。
 * 尺寸取 offsetWidth / offsetHeight，位置取视觉中心，避免 hover / 按压的 CSS scale
 * 在点击瞬间影响测量结果。容器需带 `position: relative`。
 */
export function useSlidingIndicator(activeKey: string) {
  const indicatorRef = useRef<HTMLSpanElement>(null)
  const [rect, setRect] = useState<SlidingIndicatorRect | null>(null)
  const [ready, setReady] = useState(false)

  useLayoutEffect(() => {
    const container = indicatorRef.current?.parentElement
    if (!container) return

    const measure = () => {
      const active = container.querySelector<HTMLElement>('[data-tab-item][aria-pressed="true"]')
      if (!active) return
      const containerRect = container.getBoundingClientRect()
      const activeRect = active.getBoundingClientRect()
      const scale = Number.parseFloat(getComputedStyle(active).scale || '1') || 1
      const width = active.offsetWidth || activeRect.width / scale
      const height = active.offsetHeight || activeRect.height / scale
      const centerX = activeRect.left + activeRect.width / 2
      const centerY = activeRect.top + activeRect.height / 2
      const next: SlidingIndicatorRect = {
        x: centerX - width / 2 - (containerRect.left + container.clientLeft),
        y: centerY - height / 2 - (containerRect.top + container.clientTop),
        width,
        height,
      }
      setRect((prev) => (sameRect(prev, next) ? prev : next))
    }

    measure()
    setReady(true)

    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    resizeObserver?.observe(container)
    const active = container.querySelector<HTMLElement>('[data-tab-item][aria-pressed="true"]')
    if (active) resizeObserver?.observe(active)
    window.addEventListener('resize', measure)

    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [activeKey])

  return { indicatorRef, rect, ready }
}
