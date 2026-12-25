import { createPortal } from 'react-dom'
import type { PointerHintPosition } from '../hooks/usePointerHint'

interface PointerHintProps {
  position: PointerHintPosition | null
  label: string
  testId?: string
}

/**
 * 指针上下文提示的渲染层：Portal 到 body、fixed、最高层级、单行紧凑样式，
 * 与标准锚定 Tooltip 共用 `.app-tooltip` 基类 / 圆角 / 字号 / 配色，无第二行、无箭头。
 * 位置与显隐由 `usePointerHint` 提供。
 */
export default function PointerHint({ position, label, testId }: PointerHintProps) {
  if (!position) return null
  return createPortal(
    <span
      role="tooltip"
      data-testid={testId}
      style={{ position: 'fixed', left: position.x, top: position.y }}
      className={
        'app-tooltip pointer-events-none fixed z-[9999] whitespace-nowrap ' +
        'rounded-xl border px-4 py-2 text-xs font-medium leading-4 text-zinc-200 ' +
        'shadow-[0_8px_20px_-8px_rgba(0,0,0,0.8)] transition-opacity duration-150 motion-reduce:transition-none'
      }
    >
      {label}
    </span>,
    document.body
  )
}
