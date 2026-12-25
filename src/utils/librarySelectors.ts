import type { Song } from '../types'
import {
  albumBelongsToArtist,
  filterAlbums,
  groupSongsByAlbum,
  sortAlbums,
  type Album,
  type AlbumSortKey,
} from './albums'
import {
  filterArtists,
  groupSongsByArtist,
  sortArtists,
  type Artist,
  type ArtistSortKey,
} from './artists'

export type { Album, AlbumSortKey } from './albums'
export type { Artist, ArtistSortKey } from './artists'

/** 由同一组可见歌曲派生出来的曲库索引 */
export interface LibraryIndex {
  albums: Album[]
  artists: Artist[]
}

/**
 * 基于同一组可见歌曲同时派生专辑 / 歌手分组。
 *
 * AlbumsView 与全局命令面板共用这一条分组管线，避免两处各自对同一份
 * `visibleSongs` 重复跑 `groupSongsByAlbum` / `groupSongsByArtist`。
 * 分组结果保持各实体在曲库中首次出现的顺序，与旧实现逐项一致。
 */
export function buildLibraryIndex(songs: Song[]): LibraryIndex {
  return {
    albums: groupSongsByAlbum(songs),
    artists: groupSongsByArtist(songs),
  }
}

/** 按专辑名 / 歌手 / 参与歌手过滤专辑 */
export function filterAlbumsByQuery(albums: Album[], query: string): Album[] {
  return filterAlbums(albums, query)
}

/** 按歌手名过滤歌手 */
export function filterArtistsByQuery(artists: Artist[], query: string): Artist[] {
  return filterArtists(artists, query)
}

/** 返回排序后的新专辑列表（不修改入参） */
export function sortAlbumsList(albums: Album[], sortBy: AlbumSortKey): Album[] {
  return sortAlbums(albums, sortBy)
}

/** 返回排序后的新歌手列表（不修改入参） */
export function sortArtistsList(artists: Artist[], sortBy: ArtistSortKey): Artist[] {
  return sortArtists(artists, sortBy)
}

/** 筛选归属指定歌手（含合作曲目参与歌手）的专辑 */
export function albumsOfArtist(albums: Album[], artistKey: string): Album[] {
  return albums.filter((album) => albumBelongsToArtist(album, artistKey))
}
