import { displayAlbumName } from './albums'
import type { Artist } from './artists'
import type { Song } from '../types'

export interface AlbumCoverRow {
  name: string
  coverSong: Song
  songPaths: Set<string>
  songCount: number
}

/** 把歌手名下歌曲按专辑名归并成封面候选（同一专辑多首歌只出现一行） */
export function buildArtistAlbumCoverRows(artist: Artist): AlbumCoverRow[] {
  const byAlbum = new Map<string, AlbumCoverRow>()
  for (const song of artist.songs) {
    const name = displayAlbumName(song.album)
    const existing = byAlbum.get(name)
    if (existing) {
      existing.songPaths.add(song.path)
      existing.songCount += 1
    } else {
      byAlbum.set(name, {
        name,
        coverSong: song,
        songPaths: new Set([song.path]),
        songCount: 1,
      })
    }
  }
  return Array.from(byAlbum.values())
}
