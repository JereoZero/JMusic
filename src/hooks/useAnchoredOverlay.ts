import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { clampOverlayPoint, type OverlayPoint } from '../utils/overlayPlacement'
import { useOverlayDismiss } from './useOverlayDismiss'

/**
 * 光标型锚点浮层（右键菜单）的定位与关闭行为：
 * - 菜单打开时在 layout effect 里按实测尺寸（缺失时退回估算尺寸）把光标位置夹回视口内；
 * - 外部 pointerdown / 滚动 / resize / Esc 关闭；
 * - 返回外壳需要挂的 ref 与已夹取的位置。
 *
 * 位置必须在 layout effect 里算（paint 之前），不能拆成「先隐藏再测量」两个 effect：
 * passive effect 晚于 layout effect 执行，会把刚算好的位置覆盖回隐藏。
 */
interface UseAnchoredOverlayOptions {
  open: boolean
  point: OverlayPoint | null
  onClose: () => void
  /** 首帧 / 测试环境量不到尺寸时的估算宽高（px） */
  estimate: { width: number; height: number }
  closeOnScroll?: 'always' | 'outside' | false
}

export interface AnchoredOverlayPosition {
  left: number
  top: number
}

export function useAnchoredOverlay({
  open,
  point,
  onClose,
  estimate,
  closeOnScroll = 'always',
}: UseAnchoredOverlayOptions): {
  ref: RefObject<HTMLDivElement | null>
  position: AnchoredOverlayPosition | null
} {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<AnchoredOverlayPosition | null>(null)

  const px = point?.x
  const py = point?.y

  useLayoutEffect(() => {
    if (!open || px == null || py == null) {
      setPosition(null)
      return
    }
    const el = ref.current
    const width = el?.offsetWidth || estimate.width
    const height = el?.offsetHeight || estimate.height
    setPosition(
      clampOverlayPoint(
        { x: px, y: py },
        { width, height },
        {
          width: window.innerWidth,
          height: window.innerHeight,
        }
      )
    )
  }, [open, px, py, estimate.width, estimate.height])

  useOverlayDismiss({ open, onClose, ref, closeOnScroll })

  return { ref, position }
}
