import { prefetchCovers } from '../hooks/useSongCover'
import { resolveAlbumCoverPath, type AlbumCoverTarget } from './albumCoverCache'

export type { AlbumCoverTarget } from './albumCoverCache'

/**
 * 按专辑实体预取封面：先把同专辑多首歌收敛到同一代表路径，
 * 再交给既有路径批量预取队列去重，避免同专辑在可见窗口内重复入队。
 */
export function prefetchAlbumCovers(
  targets: AlbumCoverTarget[],
  options?: { replacePending?: boolean; size?: 'small' | 'large' | 'rail' | 'xlarge' }
): Promise<void> {
  const seen = new Set<string>()
  const paths: string[] = []
  for (const target of targets) {
    if (!target.albumKey || !target.path) continue
    const path = resolveAlbumCoverPath(target.albumKey, target.path)
    if (seen.has(path)) continue
    seen.add(path)
    paths.push(path)
  }
  if (paths.length === 0) return Promise.resolve()
  return prefetchCovers(paths, options)
}
