import type { Song } from '../types'

interface Searchable {
  title: string | null
  artist: string | null
  album: string | null
}

export function filterSongs(songs: Song[], query: string): Song[] {
  // 首尾空白不参与匹配：输入框里误敲/为分词键入的首尾空格不应让结果变成 0 首
  const lowerQuery = query.trim().toLowerCase()
  if (!lowerQuery) return songs

  return songs.filter(
    (song) =>
      (song.title || '').toLowerCase().includes(lowerQuery) ||
      (song.artist || '').toLowerCase().includes(lowerQuery) ||
      (song.album || '').toLowerCase().includes(lowerQuery)
  )
}

export function filterByQuery<T extends Searchable>(items: T[], query: string): T[] {
  const lowerQuery = query.trim().toLowerCase()
  if (!lowerQuery) return items

  return items.filter(
    (item) =>
      (item.title || '').toLowerCase().includes(lowerQuery) ||
      (item.artist || '').toLowerCase().includes(lowerQuery) ||
      (item.album || '').toLowerCase().includes(lowerQuery)
  )
}
