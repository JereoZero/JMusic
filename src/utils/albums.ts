import { matchesSearchFields, prepareSearchQuery } from './pinyinMatch'
import type { Song } from '../types'

/** 专辑视图的排序维度 */
export type AlbumSortKey = 'title' | 'artist' | 'count'

export interface AlbumSortOption {
  key: AlbumSortKey
  label: string
}

export const ALBUM_SORT_OPTIONS: AlbumSortOption[] = [
  { key: 'title', label: '专辑名' },
  // 用「歌手名」而不是「歌手」：专辑页顶部的浏览方式切换里也有一个「歌手」，
  // 两个同名按钮并排会让人分不清哪个是切换视图、哪个是排序
  { key: 'artist', label: '歌手名' },
  { key: 'count', label: '歌曲数' },
]

/** 专辑聚合结果（由曲库歌曲即时派生，不落库、不额外走 IPC） */
export interface Album {
  /** 分组键：专辑名 + 歌手（两个歌手同名专辑不会混在一起） */
  key: string
  name: string
  artist: string
  songs: Song[]
  totalDuration: number
  /** 取封面的代表曲目（按曲库顺序的第一首） */
  coverSong: Song
}

/** 扫描器/元数据解析失败写入的英文占位值 → 中文展示名 */
const UNKNOWN_ALBUM = '未知专辑'
export const UNKNOWN_ARTIST = '未知歌手'

/** 扫描器/元数据解析失败写入的英文占位值 → 中文展示名 */
function displayName(value: string | null | undefined, unknown: string): string {
  const trimmed = (value ?? '').trim()
  if (trimmed.length === 0 || /^unknown\s+(album|artist)$/i.test(trimmed)) {
    return unknown
  }
  return trimmed
}

export function displayAlbumName(album: string | null | undefined): string {
  return displayName(album, UNKNOWN_ALBUM)
}

export function displayArtistName(artist: string | null | undefined): string {
  return displayName(artist, UNKNOWN_ARTIST)
}

/**
 * 歌曲 → 专辑分组键（与 `groupSongsByAlbum` 内保持一致，供「正在播放」徽标比对）。
 * 用 `\u0000` 分隔避免「专辑 A / 歌手 BC」与「专辑 AB / 歌手 C」撞键。
 */
export function albumKeyOfSong(song: Pick<Song, 'album' | 'artist'>): string {
  return `${displayAlbumName(song.album)}\u0000${displayArtistName(song.artist)}`
}

/**
 * 把歌曲列表按「专辑 + 歌手」聚合为专辑列表（保持首次出现的顺序）。
 * 空专辑名 / Unknown Album 归为「未知专辑」，空歌手归为「未知歌手」。
 */
export function groupSongsByAlbum(songs: Song[]): Album[] {
  const albums = new Map<string, Album>()

  for (const song of songs) {
    const name = displayAlbumName(song.album)
    const artist = displayArtistName(song.artist)
    const key = `${name}\u0000${artist}`

    let album = albums.get(key)
    if (!album) {
      album = {
        key,
        name,
        artist,
        songs: [],
        totalDuration: 0,
        coverSong: song,
      }
      albums.set(key, album)
    }

    album.songs.push(song)
    if (Number.isFinite(song.duration) && song.duration > 0) {
      album.totalDuration += song.duration
    }
  }

  return Array.from(albums.values())
}

/** 按专辑名 / 歌手过滤（大小写不敏感，空查询原样返回） */
export function filterAlbums(albums: Album[], query: string): Album[] {
  const prepared = prepareSearchQuery(query)
  if (!prepared) return albums

  return albums.filter((album) => matchesSearchFields([album.name, album.artist], prepared))
}

const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })

function compareAlbums(a: Album, b: Album, sortBy: AlbumSortKey): number {
  switch (sortBy) {
    case 'title':
      return collator.compare(a.name, b.name) || collator.compare(a.artist, b.artist)
    case 'artist':
      return collator.compare(a.artist, b.artist) || collator.compare(a.name, b.name)
    case 'count':
      // 默认优先级：歌曲数 > 歌手名 > 专辑名（同歌曲数先把同一歌手的专辑排在一起）
      return (
        b.songs.length - a.songs.length ||
        collator.compare(a.artist, b.artist) ||
        collator.compare(a.name, b.name)
      )
  }
}

/** 返回排序后的新数组（不修改入参） */
export function sortAlbums(albums: Album[], sortBy: AlbumSortKey): Album[] {
  return [...albums].sort((a, b) => compareAlbums(a, b, sortBy))
}
