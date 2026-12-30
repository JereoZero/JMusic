import { useLayoutEffect, type RefObject } from 'react'
import { syncMiniGlassCopies } from '../utils/miniGlassRefraction'

/**
 * 让 Windows Mini 的玻璃圆键副本始终与专辑封面像素对齐。
 *
 * layoutKey 用来标记会影响按钮位置的结构变化（歌词展开、队列展开、返回键是否存在等）；
 * 窗口缩放由 ResizeObserver / window resize 兜底，首帧布局在 useLayoutEffect 内同步。
 */
export function useMiniGlassRefraction(
  rootRef: RefObject<HTMLElement | null>,
  albumFrameRef: RefObject<HTMLElement | null>,
  layoutKey: string | null,
  coverUrl: string | null
): void {
  useLayoutEffect(() => {
    if (!coverUrl || !layoutKey) return
    const root = rootRef.current
    const frame = albumFrameRef.current
    if (!root || !frame) return

    const sync = () => {
      syncMiniGlassCopies(root, frame, coverUrl)
    }
    sync()

    // 首次挂载后再补一帧，覆盖字体/布局稳定或过滤层重排后的位置变化
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(sync) : null

    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(sync)
      observer.observe(root)
      observer.observe(frame)
    }
    window.addEventListener('resize', sync)

    return () => {
      if (raf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
      observer?.disconnect()
      window.removeEventListener('resize', sync)
    }
  }, [rootRef, albumFrameRef, layoutKey, coverUrl])
}
