import type { Song } from '../types'
import { prefetchAlbumCovers } from './albumCoverPrefetch'
import { syncAlbumCoverPaths, type AlbumCoverTarget } from './albumCoverCache'
import { albumKeyOfSong } from './albums'
import { buildLibraryIndex, sortAlbumsList, sortArtistsList } from './librarySelectors'
import { isUnsupportedPlaceholderSong } from './audioFormats'

/** 冷启动首屏前等待预取完成的专辑/歌手网格上限：覆盖首屏 + 预取行及常见中小曲库 */
export const COLD_REVEAL_GRID_ALBUM_LIMIT = 96
/** 冷启动首屏前等待预取完成的歌手网格上限（与专辑网格上限一致） */
export const COLD_REVEAL_GRID_ARTIST_LIMIT = COLD_REVEAL_GRID_ALBUM_LIMIT
/** 冷启动首屏前等待预取完成的本地列表歌曲上限（按专辑收敛） */
export const COLD_REVEAL_LOCAL_SONG_LIMIT = 200

/**
 * 冷启动空曲库第一次拿到歌曲列表时，先把首屏可见窗口的封面批量取回缓存，再对外暴露歌曲。
 *
 * 目标不是单纯提速，而是保证网格/列表从第一帧出现时每个可见卡片都已经有清晰封面：
 * 如果先渲染空歌曲再异步预取，用户（或探针）在首帧立即拖动滚动条时，异步批次还没返回，
 * 首趟扫过的位置只能显示占位图；对可见窗口的有限数量封面先做一次有界预取，
 * 再显示内容，避免“先闪占位、停下才补齐”。仅预取默认首屏/预取窗口范围，
 * 不把整个超大曲库都塞进首屏等待路径。
 */
export async function preloadColdRevealCovers(
  songs: readonly Song[],
  hiddenPaths: ReadonlySet<string>,
  artistCovers?: Readonly<Record<string, string>>
): Promise<void> {
  const visibleSongs = songs.filter(
    (song) =>
      song.path &&
      !hiddenPaths.has(song.path) &&
      !isUnsupportedPlaceholderSong(song.artist, song.album)
  )
  if (visibleSongs.length === 0) return

  // 在歌曲写入 store 前同步专辑代表路径，确保网格卡片与列表行随后命中的是
  // 同一个代表路径的缓存键（与 setState 订阅后的同步结果一致）。
  syncAlbumCoverPaths(visibleSongs, hiddenPaths)

  const { albums, artists } = buildLibraryIndex([...visibleSongs])
  const gridAlbums = sortAlbumsList(albums, 'count').slice(0, COLD_REVEAL_GRID_ALBUM_LIMIT)
  const gridTargets: AlbumCoverTarget[] = gridAlbums.map((album) => ({
    albumKey: album.key,
    path: album.coverSong.path,
  }))

  // 专辑页默认落在「歌手」页签：按同一默认排序覆盖前 96 位歌手（兜底专辑封面 +
  // 已有歌曲的歌手自定义封面 raw 路径）。与专辑目标重复的路径由 prefetchAlbumCovers 去重。
  const gridArtists = sortArtistsList(artists, 'count').slice(0, COLD_REVEAL_GRID_ARTIST_LIMIT)
  const artistTargets: AlbumCoverTarget[] = []
  for (const artist of gridArtists) {
    artistTargets.push({
      albumKey: albumKeyOfSong(artist.coverSong),
      path: artist.coverSong.path,
    })
    const customPath = artistCovers?.[artist.key]
    if (customPath && artist.songs.some((song) => song.path === customPath)) {
      artistTargets.push({
        albumKey: `custom-artist:${artist.key}`,
        path: customPath,
        rawPath: true,
      })
    }
  }

  const localTargets: AlbumCoverTarget[] = []
  const seenAlbums = new Set<string>()
  for (const song of visibleSongs.slice(0, COLD_REVEAL_LOCAL_SONG_LIMIT)) {
    const albumKey = albumKeyOfSong(song)
    if (seenAlbums.has(albumKey)) continue
    seenAlbums.add(albumKey)
    localTargets.push({ albumKey, path: song.path })
  }

  // 专辑网格与默认「歌手」页签共用 xlarge 尺寸，缓存键同为「xlarge:路径」：
  // 合并成一次请求去重，避免同一路径在后端重复做路径校验与 mtime/缩略图读取。
  // 冷启动预载走 bulk 合批（一次最多 100），避免 xlarge 被滚动窗口 12 张的小批
  // 拆成多轮串行等待。
  // 两批按「网格 xlarge → 本地 small」顺序等待而不是并发：Windows 杀软过滤环境下
  // 并发两批会争抢源文件句柄校验（实测并发约 2.1s，顺序约 1.1s+0.5s），顺序更快
  // 且仍保证歌曲写入 store 时两套首屏封面都已就绪。
  // 单张失败/无封面不阻塞首屏显示：批量预取内部已按路径兑现 null，这里再兜底吞掉异常。
  const gridPrefetchTargets = [...gridTargets, ...artistTargets]
  if (gridPrefetchTargets.length > 0) {
    await prefetchAlbumCovers(gridPrefetchTargets, {
      size: 'xlarge',
      fallback: true,
      bulk: true,
    }).catch(() => undefined)
  }
  if (localTargets.length > 0) {
    await prefetchAlbumCovers(localTargets, { size: 'small', fallback: true, bulk: true }).catch(
      () => undefined
    )
  }
}
