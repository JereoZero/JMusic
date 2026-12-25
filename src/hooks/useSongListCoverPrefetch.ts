import { useLayoutEffect, useRef } from 'react'
import type { Song } from '../types'
import { prefetchCovers } from './useSongCover'

interface VirtualRow {
  index: number
}

/**
 * 可见区封面批量预取：把短时间内的可见行合并成一次 IPC
 * （逐行各自请求会为每一行发一次往返）。prefetchCovers 内部会跳过已缓存
 * 与已在请求中的路径，并做 60ms 合并，因此这里可以直接跟随可见项变化调用。
 */
export function useSongListCoverPrefetch(items: VirtualRow[], songs: Song[]): void {
  const lastKeyRef = useRef('')
  useLayoutEffect(() => {
    const paths = items
      .map((item) => songs[item.index]?.path)
      .filter((p): p is string => Boolean(p))
    // 虚拟列表滚动时 items 每帧都是新数组；可见歌曲集合没变时跳过重复预取，
    // 避免每帧都跑一遍路径拼接与 IPC 合并调度。
    const key = paths.join('\n')
    if (!key || key === lastKeyRef.current) return
    lastKeyRef.current = key
    prefetchCovers(paths)
  }, [items, songs])
}
