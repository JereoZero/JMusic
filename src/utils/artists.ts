import { matchesSearchFields, prepareSearchQuery } from './pinyinMatch'
import type { Song } from '../types'
import { UNKNOWN_ARTIST, albumKeyOfSong, displayArtistName } from './albums'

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
 * 多歌手（合唱 / 合作）标签的拆分规则。
 *
 * 只拆「明确表示合作」的写法，避免把乐队名本身拆散：
 * - featuring / feat / ft / vs / with —— 带 `\b` 词边界，
 *   否则 "Daft Punk" 里的 "ft" 会被误拆成 "Da" + "Punk"
 * - 顿号、逗号、分号、&、＆、× —— 中文标签里最常见的并列写法
 * - 斜杠（半角 / 全角）—— 不论两侧是否有空格都拆成多位歌手，
 *   但保留 AC/DC、M/A/R/R/S 这类全大写短缩写斜杠乐队名
 *
 * 故意不拆 " and "（Simon and Garfunkel 是艺人名本身）。
 */
const COLLAB_SPLIT = /\b(?:featuring|feat|ft|vs|with)\.?\s+|[、,，;；&＆×]/gi

/** 带斜杠但本身是单个乐队名，不能被拆开 */
const SLASH_KEEP_NAMES = new Set(['ac/dc', 'm/a/r/r/s'])

const SHORT_ACRONYM_PART = /^[A-Z0-9&.'-]{1,3}$/

function splitSlashArtists(part: string): string[] {
  const normalized = part.trim().replace(/／/g, '/')
  if (!normalized.includes('/')) return [normalized]
  if (SLASH_KEEP_NAMES.has(normalized.toLowerCase())) return [normalized]
  const pieces = normalized
    .split('/')
    .map((piece) => piece.trim())
    .filter((piece) => piece.length > 0)
  // 全大写短缩写以斜杠相连的乐队名（如 AC/DC）：至少有一段是 2-3 个字符
  if (
    pieces.length >= 2 &&
    pieces.every((piece) => SHORT_ACRONYM_PART.test(piece)) &&
    pieces.some((piece) => piece.length >= 2)
  ) {
    return [normalized]
  }
  return pieces
}

/**
 * 结尾悬空的合作标记（"周杰伦 feat." —— 后面没有跟合作歌手）。
 *
 * COLLAB_SPLIT 要求标记后必须有内容，所以这种尾巴需要单独摘掉，
 * 否则 "feat." 会原样留在歌手名里。
 */
const TRAILING_COLLAB = /\s*\b(?:featuring|feat|ft|vs|with)\.?\s*$/i

/**
 * 把歌曲的 artist 字段拆成「参与歌手」列表。
 *
 * 合唱歌曲会返回多位歌手，因此 `A、B 合唱` 的歌在搜 A 或搜 B 时都能被找到。
 * 空值 / Unknown Artist 归一为「未知歌手」。
 */
export function parseArtists(artist: string | null | undefined): string[] {
  const raw = (artist ?? '').trim()
  if (!raw) return [UNKNOWN_ARTIST]

  const parts = raw
    .replace(TRAILING_COLLAB, '')
    .split(COLLAB_SPLIT)
    .flatMap((part) => splitSlashArtists(part))
    .filter((part) => part.length > 0)
    .map((part) => displayArtistName(part))

  if (parts.length === 0) return [UNKNOWN_ARTIST]

  // 去重（大小写不敏感），保留首次出现的写法
  const seen = new Set<string>()
  const result: string[] = []
  for (const name of parts) {
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(name)
  }
  return result
}

/** 歌手名 → 分组键（大小写不敏感） */
export function artistKeyOfName(name: string): string {
  return name.toLowerCase()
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
    artist.albumCount = new Set(artist.songs.map((song) => albumKeyOfSong(song))).size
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
