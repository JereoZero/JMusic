import { matchesSearchFields, prepareSearchQuery } from './pinyinMatch'
import type { Song } from '../types'
import { groupSongsByAlbum } from './albums'
import { artistKeyOfName, parseArtists } from './artistNames'

export { artistKeyOfName, parseArtists } from './artistNames'

/** 歌手视图的排序维度 */
export type ArtistSortKey = 'name' | 'count'

export interface ArtistSortOption {
  key: ArtistSortKey
  label: string
}

export const ARTIST_SORT_OPTIONS: ArtistSortOption[] = [
  { key: 'name', label: '歌手名' },
  { key: 'count', label: '歌曲数' },
]

/**
 * 歌手聚合结果（由曲库歌曲即时派生，不落库、不额外走 IPC）。
 *
 * 与专辑不同：歌手是「多对多」的 —— 一首合唱歌曲会同时归属到每一位参与歌手名下，
 * 所以同一首歌可能出现在多个 Artist 的 `songs` 里。
 */
export interface Artist {
  /** 分组键：歌手名小写（"Jay Chou" 与 "jay chou" 视为同一人） */
  key: string
  /** 展示名：取首次出现时的写法 */
  name: string
  songs: Song[]
  totalDuration: number
  /** 取封面的代表曲目（按曲库顺序的第一首） */
  coverSong: Song
  /** 该歌手涉及到的专辑数 */
  albumCount: number
}

/**
 * 歌曲 → 它归属的所有歌手键（供「正在播放」徽标比对）。
 *
 * 合唱歌曲会返回多个键，因此当前播放一首合唱时，A 和 B 的歌手卡片都会亮起。
 */
export function artistKeysOfSong(song: Pick<Song, 'artist'>): string[] {
  return parseArtists(song.artist).map(artistKeyOfName)
}

/** 歌曲是否属于某位歌手（按分组键比对，合唱歌曲对每一位参与歌手都返回 true） */
export function songBelongsToArtist(song: Pick<Song, 'artist'>, artistKey: string): boolean {
  return artistKeysOfSong(song).includes(artistKey)
}

/**
 * 把歌曲列表按「单个歌手」聚合为歌手列表（保持首次出现的顺序）。
 *
 * 合唱歌曲会被计入每一位参与歌手，所以各歌手的歌曲数之和可能大于歌曲总数。
 */
export function groupSongsByArtist(songs: Song[]): Artist[] {
  const artists = new Map<string, Artist>()

  for (const song of songs) {
    for (const name of parseArtists(song.artist)) {
      const key = artistKeyOfName(name)

      let artist = artists.get(key)
      if (!artist) {
        artist = {
          key,
          name,
          songs: [],
          totalDuration: 0,
          coverSong: song,
          albumCount: 0,
        }
        artists.set(key, artist)
      }

      artist.songs.push(song)
      if (Number.isFinite(song.duration) && song.duration > 0) {
        artist.totalDuration += song.duration
      }
    }
  }

  for (const artist of artists.values()) {
    // 与专辑页同一口径（专辑名 + 专辑歌手），合作歌曲不会把同一张专辑重复计数
    artist.albumCount = groupSongsByAlbum(artist.songs).length
  }

  return Array.from(artists.values())
}

/** 按歌手名过滤（大小写不敏感，空查询原样返回） */
export function filterArtists(artists: Artist[], query: string): Artist[] {
  const prepared = prepareSearchQuery(query)
  if (!prepared) return artists

  return artists.filter((artist) => matchesSearchFields([artist.name], prepared))
}

const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })

function compareArtists(a: Artist, b: Artist, sortBy: ArtistSortKey): number {
  switch (sortBy) {
    case 'name':
      return collator.compare(a.name, b.name)
    case 'count':
      return b.songs.length - a.songs.length || collator.compare(a.name, b.name)
  }
}

/** 返回排序后的新数组（不修改入参） */
export function sortArtists(artists: Artist[], sortBy: ArtistSortKey): Artist[] {
  return [...artists].sort((a, b) => compareArtists(a, b, sortBy))
}
