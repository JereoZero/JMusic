import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Song } from '../types'
import type { ReactVirtualizer } from '@tanstack/react-virtual'
import { animateElasticScroll } from '../utils/elasticScroll'
import { APP_CONFIG } from '../config'

export interface SongListLocateOptions {
  align?: 'start' | 'center' | 'end' | 'auto'
  pulse?: boolean
}

interface UseSongListScrollOptions {
  scrollerRef: RefObject<HTMLDivElement | null>
  songsRef: RefObject<Song[]>
  virtualizer: ReactVirtualizer<HTMLDivElement, Element>
  itemHeight: number
}

/**
 * 列表定位与滚动：imperative handle 暴露的 scrollToIndex / scrollToPath、
 * 定位目标行的短暂脉冲高亮，以及回到顶部。
 */
export function useSongListScroll({
  scrollerRef,
  songsRef,
  virtualizer,
  itemHeight,
}: UseSongListScrollOptions) {
  // 点击「正在播放」定位后短暂高亮目标行，给用户明确落点反馈
  const [locatedPath, setLocatedPath] = useState<string | null>(null)
  // 递增序号驱动高亮类名在 A/B 两套动画间切换：重复点击同一首歌也能重播脉冲
  const [locatePulseSeq, setLocatePulseSeq] = useState(0)
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 列表重新挂载时回到顶部，避免 WebView 恢复上一次滚动位置造成「自动锁定当前歌曲」的错觉。
  // 但 Activity 常驻隐藏/显示时会重跑 layout effect（组件实例未卸载），此时必须保留用户滚动位置，
  // 所以用 ref 只在真实挂载时重置一次。
  const didInitialScrollResetRef = useRef(false)
  useLayoutEffect(() => {
    if (didInitialScrollResetRef.current) return
    didInitialScrollResetRef.current = true
    const el = scrollerRef.current
    if (el) el.scrollTop = 0
  }, [scrollerRef])

  useEffect(() => {
    return () => {
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    }
  }, [])

  const scrollToIndex = useCallback(
    (index: number, options?: SongListLocateOptions): boolean => {
      if (index < 0 || index >= songsRef.current.length) return false
      const scroller = scrollerRef.current
      if (scroller && itemHeight > 0) {
        // 固定行高虚拟列表直接计算目标 scrollTop：使用「正在播放」专用惯性落位曲线，
        // 长距离也保持有限时长与精确落点，不会像弹簧那样在末端长时间拖尾或回拉；
        // 不交给浏览器原生 smooth（速度不可控且不同平台手感不一致）。
        const total = virtualizer.getTotalSize()
        const viewport = scroller.clientHeight || 0
        const itemTop = index * itemHeight
        const align = options?.align ?? 'center'
        let target: number
        if (align === 'start') {
          target = itemTop
        } else if (align === 'end') {
          target = itemTop + itemHeight - viewport
        } else if (align === 'auto') {
          const current = scroller.scrollTop
          if (itemTop >= current && itemTop + itemHeight <= current + viewport) {
            target = current
          } else if (itemTop < current) {
            target = itemTop
          } else {
            target = itemTop + itemHeight - viewport
          }
        } else {
          target = itemTop + itemHeight / 2 - viewport / 2
        }
        const max = Math.max(0, total - viewport)
        animateElasticScroll(scroller, Math.max(0, Math.min(target, max)), { preset: 'locate' })
      } else {
        virtualizer.scrollToIndex(index, {
          align: options?.align ?? 'center',
          behavior: 'smooth',
        })
      }
      if (options?.pulse !== false) {
        const path = songsRef.current[index]?.path ?? null
        if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
        setLocatedPath(path)
        setLocatePulseSeq((seq) => seq + 1)
        locateTimerRef.current = setTimeout(
          () => setLocatedPath(null),
          APP_CONFIG.ui.locateHighlightMs
        )
      }
      return true
    },
    [itemHeight, scrollerRef, virtualizer, songsRef]
  )

  const scrollToPath = useCallback(
    (path: string, options?: SongListLocateOptions): boolean => {
      const index = songsRef.current.findIndex((song) => song.path === path)
      if (index < 0) return false
      return scrollToIndex(index, options)
    },
    [scrollToIndex, songsRef]
  )

  const resetScroll = useCallback(() => {
    const el = scrollerRef.current
    if (el) el.scrollTop = 0
  }, [scrollerRef])

  return { locatedPath, locatePulseSeq, scrollToIndex, scrollToPath, resetScroll }
}
