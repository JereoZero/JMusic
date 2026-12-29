import { prefetchCovers } from '../hooks/useSongCover'
import { albumKeyOfSong } from './albums'
import type { Artist } from './artists'
import { resolveAlbumCoverPath, type AlbumCoverTarget } from './albumCoverCache'

export type { AlbumCoverTarget } from './albumCoverCache'

/**
 * 按专辑实体预取封面：先把同专辑多首歌收敛到同一代表路径，
 * 再交给既有路径批量预取队列去重，避免同专辑在可见窗口内重复入队。
 * `rawPath` 目标（歌手自定义头像封面）按自身路径缓存，不经过专辑代表路径表。
 */
export function prefetchAlbumCovers(
  targets: AlbumCoverTarget[],
  options?: {
    replacePending?: boolean
    size?: 'small' | 'large' | 'rail' | 'xlarge'
    background?: boolean
    fallback?: boolean
    /** 冷启动首屏预载：按批量接口单次上限合批，避免 xlarge 被滚动窗口小批拆成多轮串行等待 */
    bulk?: boolean
  }
): Promise<void> {
  const seen = new Set<string>()
  const paths: string[] = []
  for (const target of targets) {
    if (!target.albumKey || !target.path) continue
    const path = target.rawPath ? target.path : resolveAlbumCoverPath(target.albumKey, target.path)
    if (seen.has(path)) continue
    seen.add(path)
    paths.push(path)
  }
  if (paths.length === 0) return Promise.resolve()
  return prefetchCovers(paths, options)
}

/** 歌手自定义头像封面目标：按原始歌曲路径预热，key 仅用于目标去重 */
export function customArtistCoverTarget(artist: Artist, path: string): AlbumCoverTarget {
  return { albumKey: `custom-artist:${artist.key}`, path, rawPath: true }
}

/**
 * 歌手网格窗口的预取目标：每位歌手先取默认专辑封面兜底，再带上有效的自定义头像封面；
 * 两类目标在同一次 replacePending 预取中提交，避免自定义封面被窗口切换裁掉。
 */
export function artistCoverPrefetchTargets(
  artists: Artist[],
  customCoverSongOf: (artist: Artist) => string | undefined
): AlbumCoverTarget[] {
  const targets: AlbumCoverTarget[] = []
  for (const artist of artists) {
    targets.push({ albumKey: albumKeyOfSong(artist.coverSong), path: artist.coverSong.path })
    const customPath = customCoverSongOf(artist)
    if (
      customPath &&
      customPath !== artist.coverSong.path &&
      artist.songs.some((song) => song.path === customPath)
    ) {
      targets.push(customArtistCoverTarget(artist, customPath))
    }
  }
  return targets
}
