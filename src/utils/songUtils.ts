import type { Song } from '../types'
import { matchesSearchFields, prepareSearchQuery } from './pinyinMatch'

interface Searchable {
  title: string | null
  artist: string | null
  album: string | null
}

export function filterSongs(songs: Song[], query: string): Song[] {
  // 首尾空白不参与匹配：输入框里误敲/为分词键入的首尾空格不应让结果变成 0 首
  const prepared = prepareSearchQuery(query)
  if (!prepared) return songs

  return songs.filter((song) =>
    matchesSearchFields([song.title, song.artist, song.album], prepared)
  )
}

export function filterByQuery<T extends Searchable>(items: T[], query: string): T[] {
  const prepared = prepareSearchQuery(query)
  if (!prepared) return items

  return items.filter((item) =>
    matchesSearchFields([item.title, item.artist, item.album], prepared)
  )
}
