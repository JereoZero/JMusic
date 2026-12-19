import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../utils/cn'

/** 提示框与触发元素之间的间距（px） */
const GAP = 6
/** 提示框与窗口左右边缘的最小留白（px） */
const EDGE = 8

type TooltipPosition = { left: number; top: number; transform: string }

function computePosition(
  rect: DOMRect,
  side: 'top' | 'bottom',
  align: 'left' | 'center' | 'right'
): TooltipPosition {
  // 横向锚点：left=左边缘对齐，right=右边缘对齐，center=中心对齐
  const left =
    align === 'left' ? rect.left : align === 'right' ? rect.right : rect.left + rect.width / 2
  const top = side === 'top' ? rect.top - GAP : rect.bottom + GAP
  const tx = align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%'
  const ty = side === 'top' ? '-100%' : '0'
  return { left, top, transform: `translate(${tx}, ${ty})` }
}

/**
 * 悬停 / 键盘聚焦时在按钮附近显示的文字提示。
 *
 * 通过 Portal 挂到 document.body、用 fixed 定位并给最高层级：
 * 提示框不会被子元素的 overflow 容器裁切（例如设置页靠近侧栏的提示），
 * 也不会被侧栏、弹层等其他层遮住。
 *
 * `align` 用来处理靠边的情况：提示框比按钮宽时，靠左的用 `left`、靠右的用 `right`。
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
  const anchorRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<TooltipPosition | null>(null)

  const show = useCallback(() => {
    const el = anchorRef.current
    if (!el) return
    setPosition(computePosition(el.getBoundingClientRect(), side, align))
    setOpen(true)
  }, [side, align])

  const hide = useCallback(() => setOpen(false), [])

  // 内容渲染后量一次实际宽度，把超出窗口左右边缘的提示框拉回视口内
  // （极端窄窗口/很长文案时 align 也挡不住，例如靠左按钮 + 长提示 + align=right）
  useLayoutEffect(() => {
    if (!open || !position) return
    const tip = tipRef.current
    if (!tip) return
    const rect = tip.getBoundingClientRect()
    // jsdom 里 rect 恒为 0：跳过，避免测试环境里反复 setPosition
    if (rect.width === 0 && rect.height === 0) return
    let shift = 0
    if (rect.left < EDGE) shift = EDGE - rect.left
    else if (rect.right > window.innerWidth - EDGE) shift = window.innerWidth - EDGE - rect.right
    if (Math.abs(shift) > 0.5) {
      setPosition((prev) => (prev ? { ...prev, left: prev.left + shift } : prev))
    }
  }, [open, position])

  // 打开期间页面滚动或窗口缩放会让锚点位移：直接收起，避免提示框悬在旧位置
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [open, hide])

  // 未悬停过时没有坐标：先贴在视口左上角（opacity-0，不可见也不可点）；
  // 不能用 visibility:hidden，否则辅助技术/测试的 role=tooltip 查询会找不到它
  const tooltipStyle: CSSProperties = position
    ? { position: 'fixed', left: position.left, top: position.top, transform: position.transform }
    : { position: 'fixed', left: 0, top: 0 }

  return (
    <span
      ref={anchorRef}
      className={cn('group inline-flex', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hide()
      }}
    >
      {children}
      {createPortal(
        <span
          ref={tipRef}
          role="tooltip"
          style={tooltipStyle}
          className={cn(
            // 最高层级 + fixed 定位：压在侧栏、弹层之上，不被任何 overflow 容器裁切
            'pointer-events-none fixed z-[9999]',
            'px-2 py-1 rounded-[8px] whitespace-nowrap',
            'bg-[var(--surface-3)] border border-[color:var(--hairline)]',
            'text-[11px] font-medium text-zinc-200',
            'shadow-[0_8px_20px_-8px_rgba(0,0,0,0.8)]',
            'transition-opacity duration-150',
            open ? 'opacity-100' : 'opacity-0'
          )}
        >
          {label}
        </span>,
        document.body
      )}
    </span>
  )
}
