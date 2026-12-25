import { useLayoutEffect } from 'react'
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
  useLayoutEffect(() => {
    const paths = items
      .map((item) => songs[item.index]?.path)
      .filter((p): p is string => Boolean(p))
    prefetchCovers(paths)
  }, [items, songs])
}
