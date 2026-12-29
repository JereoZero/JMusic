import { useSlidingIndicator } from '../hooks/useSlidingIndicator'

interface SlidingTabIndicatorProps {
  activeKey: string
  background: string
}

/** 分段控件 / 设置页签共用的滑动选中指示器，位于按钮内容下层，需放在 `position: relative` 容器内。 */
export function SlidingTabIndicator({ activeKey, background }: SlidingTabIndicatorProps) {
  const { indicatorRef, rect, ready } = useSlidingIndicator(activeKey)
  return (
    <span
      ref={indicatorRef}
      className="sliding-tab-indicator"
      data-ready={ready ? 'true' : 'false'}
      aria-hidden="true"
      style={{
        background,
        transform: rect ? `translate3d(${rect.x}px, ${rect.y}px, 0)` : undefined,
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
      }}
    />
  )
}
