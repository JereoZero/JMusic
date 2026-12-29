/**
 * 专辑封面共享缓存路径表。
 *
 * 同一专辑内的歌曲共用一张专辑封面；歌曲列表、专辑卡片、详情头和左侧封面栏
 * 如果各自按歌曲路径取图，会把同一张图拆成 N 个请求、N 份缓存和 N 次解码。
 * 这里按曲库顺序为每个专辑键确定固定代表曲目的路径，所有界面统一复用该路径的
 * 封面缓存；歌手头像本身仍由 useArtistAvatar 按归一化歌手名统一缓存。
 *
 * 表由 libraryStore 在歌曲 / 隐藏列表变化时统一重建，读取过程是纯查询：
 * 不在 React render 中写入全局状态，因此结果不受组件首次渲染顺序影响。
 * 仅作内存态运行索引，不改变后端接口和本地资料库文件结构。
 */
import type { Song } from '../types'
import { albumKeyOfSong } from './albums'

export interface AlbumCoverTarget {
  /** 与 groupSongsByAlbum 一致的专辑键 */
  albumKey: string
  /** 该专辑用于取图的一首曲目路径 */
  path: string
  /**
   * 直接按 `path` 作为封面缓存键，不走专辑代表路径表。
   * 用于歌手自定义头像封面：界面按原始歌曲路径缓存，不与其他专辑代表路径混用。
   */
  rawPath?: boolean
}

let albumCoverPaths = new Map<string, string>()

const EMPTY_HIDDEN_PATHS: ReadonlySet<string> = new Set()

/**
 * 从曲库歌曲重建专辑代表路径表。
 *
 * 代表曲目取专辑内「按曲库顺序的第一首可见歌曲」，与 `groupSongsByAlbum(visibleSongs)`
 * 生成的 `Album.coverSong` 完全一致；全部歌曲都被隐藏的专辑仍取第一首隐藏曲目，
 * 让隐藏列表里的同一专辑保持稳定缓存路径。
 */
export function syncAlbumCoverPaths(
  songs: readonly Song[],
  hiddenPaths: ReadonlySet<string> = EMPTY_HIDDEN_PATHS
): void {
  const next = new Map<string, string>()

  for (const song of songs) {
    if (!song.path || hiddenPaths.has(song.path)) continue
    const albumKey = albumKeyOfSong(song)
    if (!next.has(albumKey)) next.set(albumKey, song.path)
  }
  for (const song of songs) {
    if (!song.path) continue
    const albumKey = albumKeyOfSong(song)
    if (!next.has(albumKey)) next.set(albumKey, song.path)
  }

  albumCoverPaths = next
}

/**
 * 取专辑的共享封面缓存路径（纯查询）。
 * 曲库内专辑命中统一代表路径；曲库外歌曲（如历史记录里的已删除文件）回退到自身路径。
 */
export function resolveAlbumCoverPath(albumKey: string, songPath: string): string {
  return albumCoverPaths.get(albumKey) ?? songPath
}

/**
 * 歌曲 → 专辑共享封面缓存路径。
 * 播放器 / Mini / 启动首屏等按单曲场景取封面时统一走这里，避免同一专辑不同曲目
 * 各自按自身路径请求，造成主界面与 Mini 不一致或重复解码。
 */
export function resolveSongAlbumCoverPath(
  song: Pick<Song, 'path' | 'album' | 'artist' | 'album_artist'>
): string {
  return resolveAlbumCoverPath(albumKeyOfSong(song), song.path)
}

export function getAlbumCoverPath(albumKey: string): string | undefined {
  return albumCoverPaths.get(albumKey)
}

export function clearAlbumCoverPathRegistry(): void {
  albumCoverPaths = new Map()
}
