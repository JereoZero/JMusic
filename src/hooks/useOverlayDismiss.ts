import { useEffect, type RefObject } from 'react'
import { useEscapeLayer } from './useEscapeLayer'

/**
 * 共享浮层关闭时机：外部 pointerdown / 滚动 / resize / Esc。
 *
 * 抽出自 SongContextMenu / AlbumContextMenu / ArtistContextMenu / PlaylistContextMenu /
 * PlaylistPickerPopover 的重复监听逻辑。各浮层的内部交互（如菜单点击后自行关闭、
 * 浮层内滚轮委托）由调用方各自保留。
 */
interface UseOverlayDismissOptions {
  open: boolean
  onClose: () => void
  ref: RefObject<HTMLElement | null>
  /**
   * 滚动关闭策略：
   * - `'always'`：任意滚动都关闭（旧右键菜单行为）
   * - `'outside'`：仅浮层外的滚动关闭，浮层内部列表滚动不误关（旧歌单选择浮层行为）
   * - `false`：不响应滚动
   */
  closeOnScroll?: 'always' | 'outside' | false
  closeOnResize?: boolean
  closeOnEscape?: boolean
}

export function useOverlayDismiss({
  open,
  onClose,
  ref,
  closeOnScroll = 'always',
  closeOnResize = true,
  closeOnEscape = true,
}: UseOverlayDismissOptions) {
  // Esc 走全局分层栈：浮层打开时是顶层，关闭只关浮层，不触发清空搜索 / 详情返回
  useEscapeLayer(closeOnEscape && open, onClose)

  useEffect(() => {
    if (!open) return

    const onPointerDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return
      onClose()
    }
    const onResize = () => onClose()

    window.addEventListener('pointerdown', onPointerDown, true)
    if (closeOnResize) window.addEventListener('resize', onResize)

    let onScroll: ((e: Event) => void) | null = null
    if (closeOnScroll === 'always') {
      onScroll = () => onClose()
      window.addEventListener('scroll', onScroll, true)
    } else if (closeOnScroll === 'outside') {
      onScroll = (e: Event) => {
        const target = e.target
        if (target instanceof Node && ref.current?.contains(target)) return
        onClose()
      }
      window.addEventListener('scroll', onScroll, true)
    }

    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      if (closeOnResize) window.removeEventListener('resize', onResize)
      if (onScroll) window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, onClose, ref, closeOnScroll, closeOnResize])
}
