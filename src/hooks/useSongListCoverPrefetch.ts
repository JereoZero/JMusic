import { useLayoutEffect, useRef } from 'react'
import type { Song } from '../types'
import { albumKeyOfSong } from '../utils/albums'
import { resolveAlbumCoverPath, type AlbumCoverTarget } from '../utils/albumCoverCache'
import { prefetchAlbumCovers } from '../utils/albumCoverPrefetch'

interface VirtualRow {
  index: number
}

/**
 * 可见区封面批量预取：按专辑实体收敛同专辑多首歌，再把短时间内的可见行合并成一次 IPC
 * （逐行各自请求会为每一行发一次往返）。prefetchAlbumCovers 内部会跳过已缓存
 * 与已在请求中的路径，并做 70ms 收尾合并；替换旧可见集合，因此这里可以直接跟随
 * 可见项变化调用，快速滚动时只为停下来的最终可见行请求缩略图。
 */
export function useSongListCoverPrefetch(items: VirtualRow[], songs: Song[]): void {
  const lastKeyRef = useRef('')
  const hasPrefetchedRef = useRef(false)
  useLayoutEffect(() => {
    // items 已含虚拟列表上下 overscan；再向前后各扩几行（尤其向下多预取约 16 行 ≈ 16 行 ≈ 900px），
    // 正常滚动时下一屏封面在滑入前就已批量取回并写入缓存，不会等行挂载后再请求。
    const first = items.length > 0 ? items[0].index : 0
    const last = items.length > 0 ? items[items.length - 1].index : -1
    const from = Math.max(0, first - 2)
    const to = Math.min(songs.length - 1, last + 16)
    const targets: AlbumCoverTarget[] = []
    const canonicalPaths: string[] = []
    const seenAlbums = new Set<string>()
    for (let i = from; i <= to; i++) {
      const song = songs[i]
      if (!song?.path) continue
      const albumKey = albumKeyOfSong(song)
      if (seenAlbums.has(albumKey)) continue
      seenAlbums.add(albumKey)
      const path = resolveAlbumCoverPath(albumKey, song.path)
      targets.push({ albumKey, path })
      canonicalPaths.push(path)
    }
    // 虚拟列表滚动时 items 每帧都是新数组；可见专辑代表路径集合没变时跳过重复预取，
    // 避免每帧都跑一遍路径拼接与 IPC 合并调度。
    const key = canonicalPaths.join('\n')
    if (!key || key === lastKeyRef.current) return
    lastKeyRef.current = key
    // 首次挂载交给后台低优先级预热（避免冷切时前台抢 CPU）；
    // 之后随滚动变化的可见窗口才启用文件夹 fallback 前台补齐。
    const includeFallback = hasPrefetchedRef.current
    hasPrefetchedRef.current = true
    prefetchAlbumCovers(targets, {
      replacePending: true,
      ...(includeFallback ? { fallback: true } : {}),
    })
  }, [items, songs])
}
