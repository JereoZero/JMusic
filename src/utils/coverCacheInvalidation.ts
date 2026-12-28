import type { Song } from '../types'
import { albumKeyOfSong } from './albums'
import { getAlbumCoverPath } from './albumCoverCache'

/**
 * 在一批歌曲刷新前记录各专辑当前使用的共享封面代表路径。
 * 必须在更新 libraryStore.songs（会同步重建专辑代表路径表）之前调用。
 */
export function snapshotAlbumCoverPaths(songs: readonly Song[]): Map<string, string> {
  const snapshot = new Map<string, string>()
  for (const song of songs) {
    if (!song.path) continue
    const albumKey = albumKeyOfSong(song)
    if (snapshot.has(albumKey)) continue
    const coverPath = getAlbumCoverPath(albumKey)
    if (coverPath) snapshot.set(albumKey, coverPath)
  }
  return snapshot
}

/**
 * 计算扫描/全库刷新后需要精确失效的封面缓存路径：
 * - 后端报告的封面 token 变化或被移除的歌曲路径；
 * - 新旧歌曲列表对比出的新增/删除路径（专辑代表可能因此切换）；
 * - 受影响歌曲所属专辑的新旧共享代表路径。
 *
 * 必须在该批新歌曲写入 libraryStore 并重建专辑代表路径表之后调用。
 */
export function collectScanCoverInvalidationPaths(
  previousSongs: readonly Song[],
  nextSongs: readonly Song[],
  changedCoverPaths: Iterable<string>,
  previousAlbumCoverPaths: ReadonlyMap<string, string>
): Set<string> {
  const invalidatedPaths = new Set<string>()
  for (const path of changedCoverPaths) {
    if (path) invalidatedPaths.add(path)
  }

  const previousPaths = new Set(previousSongs.map((song) => song.path))
  const nextPaths = new Set(nextSongs.map((song) => song.path))
  for (const path of previousPaths) {
    if (!nextPaths.has(path)) invalidatedPaths.add(path)
  }
  for (const path of nextPaths) {
    if (!previousPaths.has(path)) invalidatedPaths.add(path)
  }

  const affectedAlbumKeys = new Set<string>()
  for (const song of previousSongs) {
    if (invalidatedPaths.has(song.path)) affectedAlbumKeys.add(albumKeyOfSong(song))
  }
  for (const song of nextSongs) {
    if (invalidatedPaths.has(song.path)) affectedAlbumKeys.add(albumKeyOfSong(song))
  }

  // 专辑封面按共享代表路径缓存：受影响歌曲所在专辑的新旧代表路径都要失效。
  for (const albumKey of affectedAlbumKeys) {
    const previousCoverPath = previousAlbumCoverPaths.get(albumKey)
    if (previousCoverPath) invalidatedPaths.add(previousCoverPath)
    const nextCoverPath = getAlbumCoverPath(albumKey)
    if (nextCoverPath) invalidatedPaths.add(nextCoverPath)
  }

  return invalidatedPaths
}
