import type { Song } from '../types'
import {
  getHighlightRanges,
  matchesSearchFields,
  matchesSearchQuery,
  prepareSearchQuery,
  type HighlightRange,
} from './pinyinMatch'
import { filterAlbums } from './albums'
import { filterArtists } from './artists'
import type { Album } from './albums'
import type { Artist } from './artists'

/**
 * 统一搜索服务：曲库内歌曲 / 专辑 / 歌手 / 歌单等条目的查询匹配入口。
 *
 * 匹配语义与历史实现保持一致：
 * - 中英文均做 NFD 去音调、小写、去空格标点；`ü` 统一写成 `v`；
 * - 多关键词按空白分词，词之间是 AND 关系；
 * - 支持中文原文、拼音全拼、拼音首字母；
 * - 空查询（或纯空白）原样返回入参数组，不做任何过滤。
 *
 * 低阶匹配原语继续从本模块出口，供需要手动编排查询的调用方使用。
 */
export {
  prepareSearchQuery,
  matchesSearchQuery,
  matchesSearchFields,
  getHighlightRanges,
} from './pinyinMatch'
export type { HighlightRange, PreparedSearchQuery } from './pinyinMatch'

/** 可按 title / artist / album 三字段检索的条目形状 */
interface SearchableFields {
  title: string | null
  artist: string | null
  album: string | null
}

/** 歌曲搜索：标题 / 歌手 / 专辑三字段（语义与旧 `filterSongs` 一致） */
export function searchSongs(songs: Song[], query: string): Song[] {
  const prepared = prepareSearchQuery(query)
  if (!prepared) return songs

  return songs.filter((song) =>
    matchesSearchFields([song.title, song.artist, song.album], prepared)
  )
}

/** 通用 title / artist / album 三字段过滤（语义与旧 `filterByQuery` 一致） */
export function searchByQuery<T extends SearchableFields>(items: T[], query: string): T[] {
  const prepared = prepareSearchQuery(query)
  if (!prepared) return items

  return items.filter((item) =>
    matchesSearchFields([item.title, item.artist, item.album], prepared)
  )
}

/** 单标签字段过滤（歌单名、二级菜单条目名等只按一个展示名检索的场景） */
export function searchByLabel<T>(items: T[], query: string, getLabel: (item: T) => string): T[] {
  const prepared = prepareSearchQuery(query)
  if (!prepared) return items

  return items.filter((item) => matchesSearchQuery(getLabel(item), prepared))
}

/** 专辑过滤：专辑名 / 歌手 / 参与歌手（语义与旧 `filterAlbums` 一致） */
export function searchAlbums(albums: Album[], query: string): Album[] {
  return filterAlbums(albums, query)
}

/** 歌手过滤：歌手名（语义与旧 `filterArtists` 一致） */
export function searchArtists(artists: Artist[], query: string): Artist[] {
  return filterArtists(artists, query)
}

/** 搜索命中高亮区间（语义与旧 `getHighlightRanges` 一致） */
export function highlightRanges(text: string, query: string): HighlightRange[] {
  return getHighlightRanges(text, query)
}
