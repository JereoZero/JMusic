import { useLayoutEffect, useState, type RefObject } from 'react'

/**
 * 测量自定义滚动条（::-webkit-scrollbar，宽 10px）实际占用的宽度。
 *
 * 表头在滚动容器之外，不补偿的话滚出滚动条时右侧操作列会比表头对应图标整体偏左；
 * 量出滚动条占宽，交给表头 / 批量工具条的右内边距做对齐补偿。
 */
export function useSongListScrollbar(
  scrollerRef: RefObject<HTMLDivElement | null>,
  songsLength: number
): number {
  const [scrollbarWidth, setScrollbarWidth] = useState(0)

  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const update = () => {
      const w = Math.max(0, el.offsetWidth - el.clientWidth)
      setScrollbarWidth((prev) => (prev === w ? prev : w))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [scrollerRef, songsLength])

  return scrollbarWidth
}
