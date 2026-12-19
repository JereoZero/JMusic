import type { ReactNode } from 'react'
import { cn } from '../utils/cn'

/**
 * 悬停 / 键盘聚焦时在按钮附近显示的文字提示（纯 CSS，无 JS 状态）。
 *
 * 只用于**图标按钮**：按钮本身不显示文字，语义靠 `aria-label`，
 * 视觉解释靠这个提示。位置默认在按钮上方（底栏场景不会遮住内容）。
 *
 * `align` 用来处理靠边的情况：提示框比按钮宽，居中时两端会溢出容器被裁掉，
 * 第一个元素用 `left`、最后一个用 `right`。
 */
export default function Tooltip({
  label,
  children,
  side = 'top',
  align = 'center',
  className,
}: {
  label: string
  children: ReactNode
  side?: 'top' | 'bottom'
  align?: 'left' | 'center' | 'right'
  className?: string
}) {
  return (
    <span className={cn('group relative inline-flex', className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute z-50',
          align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2',
          'px-2 py-1 rounded-[8px] whitespace-nowrap',
          'bg-[var(--surface-3)] border border-[color:var(--hairline)]',
          'text-[11px] font-medium text-zinc-200',
          'shadow-[0_8px_20px_-8px_rgba(0,0,0,0.8)]',
          'opacity-0 transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.2,0,0,1)]',
          'group-hover:opacity-100 group-focus-within:opacity-100',
          side === 'top'
            ? 'bottom-full mb-1.5 translate-y-1 group-hover:translate-y-0 group-focus-within:translate-y-0'
            : 'top-full mt-1.5 -translate-y-1 group-hover:translate-y-0 group-focus-within:translate-y-0'
        )}
      >
        {label}
      </span>
    </span>
  )
}
