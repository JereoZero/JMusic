import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Song } from '../types'
import type { ReactVirtualizer } from '@tanstack/react-virtual'

export interface SongListLocateOptions {
  align?: 'start' | 'center' | 'end' | 'auto'
  pulse?: boolean
}

interface UseSongListScrollOptions {
  scrollerRef: RefObject<HTMLDivElement | null>
  songsRef: RefObject<Song[]>
  virtualizer: ReactVirtualizer<HTMLDivElement, Element>
}

/**
 * 列表定位与滚动：imperative handle 暴露的 scrollToIndex / scrollToPath、
 * 定位目标行的短暂脉冲高亮，以及回到顶部。
 */
export function useSongListScroll({
  scrollerRef,
  songsRef,
  virtualizer,
}: UseSongListScrollOptions) {
  // 点击「正在播放」定位后短暂高亮目标行，给用户明确落点反馈
  const [locatedPath, setLocatedPath] = useState<string | null>(null)
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 列表重新挂载时回到顶部，避免 WebView 恢复上一次滚动位置造成「自动锁定当前歌曲」的错觉
  useLayoutEffect(() => {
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
      virtualizer.scrollToIndex(index, {
        align: options?.align ?? 'center',
        behavior: 'smooth',
      })
      if (options?.pulse !== false) {
        const path = songsRef.current[index]?.path ?? null
        if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
        setLocatedPath(path)
        locateTimerRef.current = setTimeout(() => setLocatedPath(null), 1600)
      }
      return true
    },
    [virtualizer, songsRef]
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

  return { locatedPath, scrollToIndex, scrollToPath, resetScroll }
}
