import type { Song } from '../types'
import { searchByQuery, searchSongs } from './searchService'

interface Searchable {
  title: string | null
  artist: string | null
  album: string | null
}

/**
 * 兼容出口：歌曲三字段过滤，行为与 `searchSongs` 完全一致。
 * 旧调用方（如 HiddenView）继续从本模块导入，无需改动。
 */
export function filterSongs(songs: Song[], query: string): Song[] {
  return searchSongs(songs, query)
}

/**
 * 兼容出口：通用 title / artist / album 三字段过滤，行为与 `searchByQuery` 完全一致。
 */
export function filterByQuery<T extends Searchable>(items: T[], query: string): T[] {
  return searchByQuery(items, query)
}
