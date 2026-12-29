import type { CSSProperties, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'

/**
 * 右键菜单 / 浮层共享外壳：Portal 挂到 body、fixed 定位、接入底栏同源表面变量。
 *
 * 外壳不强制宽度 / 圆角 / 动效等视觉类名，由调用方通过 `className` 传入既有样式语义；
 * 定位夹取、外部关闭时机由 `useAnchoredOverlay` / `useOverlayDismiss` 负责。
 */
interface OverlayShellProps {
  ref: RefObject<HTMLDivElement | null>
  role: 'menu' | 'dialog'
  ariaLabel: string
  style?: CSSProperties
  className?: string
  /** 退场过渡中：保留旧内容淡出，禁止再次命中内部按钮 */
  leaving?: boolean
  /** 是否阻止浮层自身的右键菜单（默认 true） */
  preventContextMenu?: boolean
  children: ReactNode
}

export default function OverlayShell({
  ref,
  role,
  ariaLabel,
  style,
  className,
  leaving = false,
  preventContextMenu = true,
  children,
}: OverlayShellProps) {
  // 与底栏同源的表面深度：平面主题注入 --surface-2/3，渐变 / 玻璃主题交回全局主题变量
  const surfaceVars = usePlayerBarSurfaceVars()

  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={ariaLabel}
      data-state={leaving ? 'closing' : 'open'}
      style={{ ...surfaceVars, position: 'fixed', ...style }}
      className={className}
      onContextMenu={preventContextMenu ? (e) => e.preventDefault() : undefined}
    >
      {children}
    </div>,
    document.body
  )
}
