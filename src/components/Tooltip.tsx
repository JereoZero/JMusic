import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { isImeComposing } from '../utils/keyboard'
import { createPortal } from 'react-dom'
import { cn } from '../utils/cn'
import {
  HOVER_HINT_SHOW_DELAY_MS,
  HOVER_HINT_DESCRIPTION_DELAY_MS,
  HOVER_HINT_EDGE_GAP,
  TOOLTIP_GAP,
  resolveTooltipSide,
  registerActiveHoverHint,
  type TooltipSide,
} from './hoverHintShared'

export { HOVER_HINT_SHOW_DELAY_MS, HOVER_HINT_DESCRIPTION_DELAY_MS }

type TooltipPosition = { left: number; top: number; transform: string }

const GAP = TOOLTIP_GAP

function computePosition(
  rect: DOMRect,
  side: TooltipSide,
  align: 'left' | 'center' | 'right'
): TooltipPosition {
  if (side === 'left') {
    // 左侧提示：align 控制纵向锚点（left=顶边对齐，center=垂直居中，right=底边对齐）
    const top =
      align === 'left' ? rect.top : align === 'right' ? rect.bottom : rect.top + rect.height / 2
    const ty = align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%'
    return { left: rect.left - GAP, top, transform: `translate(-100%, ${ty})` }
  }
  if (side === 'right') {
    // 右侧提示：align 控制纵向锚点（left=顶边对齐，center=垂直居中，right=底边对齐）
    const top =
      align === 'left' ? rect.top : align === 'right' ? rect.bottom : rect.top + rect.height / 2
    const ty = align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%'
    return { left: rect.right + GAP, top, transform: `translate(0, ${ty})` }
  }
  // 横向锚点：left=左边缘对齐，right=右边缘对齐，center=中心对齐
  const left =
    align === 'left' ? rect.left : align === 'right' ? rect.right : rect.left + rect.width / 2
  const top = side === 'top' ? rect.top - GAP : rect.bottom + GAP
  const tx = align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%'
  const ty = side === 'top' ? '-100%' : '0'
  return { left, top, transform: `translate(${tx}, ${ty})` }
}

export interface TooltipProps {
  label: string
  /** 悬停时追加显示的第二行说明（例如「随机热播」的解释） */
  description?: string
  children: ReactNode
  /** top / bottom 使用 align 控制横向对齐；right 使用 align 控制纵向对齐（左=顶边） */
  side?: 'top' | 'bottom' | 'right' | 'left'
  align?: 'left' | 'center' | 'right'
  className?: string
  /** 禁用悬停提示（仍保留包裹结构，便于子元素在收起/展开间连续过渡） */
  disabled?: boolean
  /** @deprecated 时序已统一为 350ms / 600ms，不再支持调用点自由覆盖；保留仅为兼容旧调用 */
  delay?: number
  /** @deprecated 第二行延迟已统一为 600ms，不再支持调用点自由覆盖；保留仅为兼容旧调用 */
  descriptionDelay?: number
}

/**
 * 悬停 / 键盘聚焦时在按钮附近显示的文字提示（标准锚定 Tooltip，唯一入口）。
 *
 * 通过 Portal 挂到 document.body、用 fixed 定位并给最高层级：
 * 提示框不会被子元素的 overflow 容器裁切（例如设置页靠近侧栏的提示），
 * 也不会被侧栏、弹层等其他层遮住。
 *
 * 时序：鼠标悬停 350ms 后显示；键盘聚焦立即显示；鼠标离开 / 失焦立即隐藏。
 * 同一时间全局只显示一个悬停提示，新提示出现时旧提示立即关闭。
 */
export default function Tooltip({
  label,
  description,
  children,
  side = 'top',
  align = 'center',
  className,
  disabled = false,
}: TooltipProps) {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [descriptionVisible, setDescriptionVisible] = useState(false)
  const [position, setPosition] = useState<TooltipPosition | null>(null)
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const descriptionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unregisterActiveRef = useRef<(() => void) | null>(null)
  // 记录指针是否仍在触发区：用于在 disabled 解除或瞬时事件把提示隐藏后，
  // 只要鼠标还停在按钮上，下一次移动就能恢复悬停提示，不再“时有时无”。
  const isHoveringRef = useRef(false)

  const clearShowTimer = useCallback(() => {
    if (showTimerRef.current !== null) {
      clearTimeout(showTimerRef.current)
      showTimerRef.current = null
    }
  }, [])

  const clearDescriptionTimer = useCallback(() => {
    if (descriptionTimerRef.current !== null) {
      clearTimeout(descriptionTimerRef.current)
      descriptionTimerRef.current = null
    }
  }, [])

  const hide = useCallback(() => {
    clearShowTimer()
    clearDescriptionTimer()
    unregisterActiveRef.current?.()
    unregisterActiveRef.current = null
    setOpen(false)
    setDescriptionVisible(false)
  }, [clearShowTimer, clearDescriptionTimer])

  const reveal = useCallback(() => {
    const el = anchorRef.current
    if (!el) return
    // 优先用实际子元素（按钮 / 图标）的矩形作为锚点：侧栏收起后外层触发区仍可能是
    // 展开态宽度，直接按外层算会把“设置”等提示偏到侧栏右侧；子元素无布局尺寸时回退外层。
    const rawRect = el.getBoundingClientRect()
    const child = el.firstElementChild as HTMLElement | null
    const childRect = child?.getBoundingClientRect()
    const anchorRect =
      childRect && (childRect.width > 0 || childRect.height > 0) ? childRect : rawRect
    // 提示层虽不可见但已挂载，可先量出实际尺寸再决定是否需要翻转方向
    const tipRect = tipRef.current?.getBoundingClientRect()
    const resolvedSide = resolveTooltipSide(
      side,
      anchorRect,
      tipRect?.width ?? 0,
      tipRect?.height ?? 0,
      window.innerWidth,
      window.innerHeight
    )
    setPosition(computePosition(anchorRect, resolvedSide, align))
    setDescriptionVisible(false)
    unregisterActiveRef.current?.()
    unregisterActiveRef.current = registerActiveHoverHint(hide)
    setOpen(true)
  }, [side, align, hide])

  // 鼠标进入 / 移动：延迟 350ms 再显示；聚焦立即显示（focus 路径直接调用 reveal）。
  // 已有关闭定时器或已打开时不重置：指针在按钮内移动不会把 350ms 倒计时无限续命。
  const scheduleHoverShow = useCallback(() => {
    if (disabled || open || showTimerRef.current !== null) return
    showTimerRef.current = setTimeout(() => {
      showTimerRef.current = null
      reveal()
    }, HOVER_HINT_SHOW_DELAY_MS)
  }, [disabled, open, reveal])

  const handleMouseEnter = useCallback(() => {
    isHoveringRef.current = true
    scheduleHoverShow()
  }, [scheduleHoverShow])

  const handleMouseMove = useCallback(() => {
    // 瞬时事件（窗口失焦恢复、合成悬停清理、滚动隐藏）后指针可能没离开仍停在按钮上，
    // 浏览器不会再次派发 mouseenter；移动时补一次调度，悬停提示即可恢复。
    isHoveringRef.current = true
    scheduleHoverShow()
  }, [scheduleHoverShow])

  const handleMouseLeave = useCallback(() => {
    isHoveringRef.current = false
    hide()
  }, [hide])

  const showOnFocus = useCallback(() => {
    if (disabled) return
    clearShowTimer()
    reveal()
  }, [disabled, clearShowTimer, reveal])

  useEffect(
    () => () => {
      clearShowTimer()
      clearDescriptionTimer()
      unregisterActiveRef.current?.()
    },
    [clearShowTimer, clearDescriptionTimer]
  )

  // 变为禁用时立即收起，避免按钮状态切换后残留悬停提示；
  // 禁用解除时若鼠标仍停在触发区（如右键收起侧栏那一刻），补一次悬停显示调度。
  useEffect(() => {
    if (disabled) {
      clearShowTimer()
      clearDescriptionTimer()
      unregisterActiveRef.current?.()
      setOpen(false)
      setDescriptionVisible(false)
      return
    }
    if (isHoveringRef.current) scheduleHoverShow()
  }, [disabled, scheduleHoverShow, clearShowTimer, clearDescriptionTimer])

  // 第二行说明只有在主提示持续停留超过 600ms 后才出现
  useEffect(() => {
    if (!open || !description) return
    descriptionTimerRef.current = setTimeout(
      () => setDescriptionVisible(true),
      HOVER_HINT_DESCRIPTION_DELAY_MS
    )
    return () => clearDescriptionTimer()
  }, [open, description, clearDescriptionTimer])

  // 内容渲染后（包括延迟出现的 description）重新量一次实际宽高，把提示框拉回视口内。
  // 窄窗口（如 mini 播放器）里长说明会换行增高，若只在首次打开时校正，第二行出现后会再次被边缘裁切。
  useLayoutEffect(() => {
    if (!open || !position) return
    const tip = tipRef.current
    if (!tip) return
    const rect = tip.getBoundingClientRect()
    // jsdom 里 rect 恒为 0：跳过，避免测试环境里反复 setPosition
    if (rect.width === 0 && rect.height === 0) return
    let dx = 0
    let dy = 0
    if (rect.left < HOVER_HINT_EDGE_GAP) dx = HOVER_HINT_EDGE_GAP - rect.left
    else if (rect.right > window.innerWidth - HOVER_HINT_EDGE_GAP)
      dx = window.innerWidth - HOVER_HINT_EDGE_GAP - rect.right
    if (rect.top < HOVER_HINT_EDGE_GAP) dy = HOVER_HINT_EDGE_GAP - rect.top
    else if (rect.bottom > window.innerHeight - HOVER_HINT_EDGE_GAP) {
      dy = window.innerHeight - HOVER_HINT_EDGE_GAP - rect.bottom
    }
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      setPosition((prev) => (prev ? { ...prev, left: prev.left + dx, top: prev.top + dy } : prev))
    }
  }, [open, position, descriptionVisible])

  // 打开期间：滚动 / 缩放 / 右键 / 按下 / 滚轮 / Esc / 窗口失焦都直接收起，
  // 避免提示框悬在旧位置或抢在操作反馈前残留。
  useEffect(() => {
    if (!open) return
    const onPointerDown = () => hide()
    const onWheel = () => hide()
    const onScroll = () => hide()
    const onResize = () => hide()
    const onContextMenu = () => hide()
    const onBlur = () => hide()
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') hide()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('wheel', onWheel, { passive: true, capture: true })
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKeyDown)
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
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onContextMenu={hide}
      onFocus={showOnFocus}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hide()
      }}
    >
      {children}
      {!disabled &&
        createPortal(
          <span
            ref={tipRef}
            role="tooltip"
            style={tooltipStyle}
            className={cn(
              // 最高层级 + fixed 定位：压在侧栏、弹层之上，不被任何 overflow 容器裁切
              // w-max：fixed 元素靠近右边缘时，浏览器按右侧剩余宽度做 shrink-to-fit 会把
              // 中文逐字挤成竖排；先按 max-content 撑开，再由 useLayoutEffect 夹回视口。
              'pointer-events-none fixed z-[9999]',
              'w-max max-w-[min(22rem,calc(100vw-16px))] whitespace-normal break-words',
              'rounded-[10px] px-3 py-2 leading-snug',
              'app-tooltip border',
              'text-[11px] font-medium text-zinc-200',
              'shadow-[0_8px_20px_-8px_rgba(0,0,0,0.8)]',
              'transition-opacity duration-150 motion-reduce:transition-none',
              open ? 'opacity-100' : 'opacity-0'
            )}
          >
            <span className="inline-flex max-w-full flex-col items-start gap-0.5">
              <span className="max-w-full">{label}</span>
              {description && descriptionVisible && (
                <span className="max-w-full text-[10px] font-normal leading-snug text-zinc-400">
                  {description}
                </span>
              )}
            </span>
          </span>,
          document.body
        )}
    </span>
  )
}
