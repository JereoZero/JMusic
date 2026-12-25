import { describe, it, expect } from 'vitest'
import {
  albumsOfArtist,
  buildLibraryIndex,
  filterAlbumsByQuery,
  filterArtistsByQuery,
  sortAlbumsList,
  sortArtistsList,
} from '../librarySelectors'
import { groupSongsByAlbum } from '../albums'
import { groupSongsByArtist } from '../artists'
import type { Song } from '../../types'

function makeSong(overrides: Partial<Song> & { path: string }): Song {
  return {
    id: overrides.path,
    title: 'Song',
    artist: 'Artist',
    album: 'Album',
    duration: 180,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

const songs: Song[] = [
  makeSong({ id: '1', title: '稻香', artist: '周杰伦', album: '魔杰座', path: '/1.mp3' }),
  makeSong({ id: '2', title: '晴天', artist: '周杰伦', album: '叶惠美', path: '/2.mp3' }),
  makeSong({
    id: '3',
    title: '以父之名',
    artist: '周杰伦、费玉清',
    album: '叶惠美',
    path: '/3.mp3',
  }),
  makeSong({ id: '4', title: 'Other', artist: '其他歌手', album: '叶惠美', path: '/4.mp3' }),
]

describe('buildLibraryIndex', () => {
  it('与旧分组实现逐项一致：专辑键 / 名称 / 曲目数 / 顺序', () => {
    const index = buildLibraryIndex(songs)
    const expectedAlbums = groupSongsByAlbum(songs)

    expect(index.albums.map((a) => a.key)).toEqual(expectedAlbums.map((a) => a.key))
    expect(index.albums.map((a) => a.name)).toEqual(expectedAlbums.map((a) => a.name))
    expect(index.albums.map((a) => a.songs.length)).toEqual(
      expectedAlbums.map((a) => a.songs.length)
    )
    expect(index.albums.map((a) => a.coverSong.path)).toEqual(
      expectedAlbums.map((a) => a.coverSong.path)
    )
  })

  it('与旧分组实现逐项一致：歌手键 / 名称 / 曲目数 / 顺序', () => {
    const index = buildLibraryIndex(songs)
    const expectedArtists = groupSongsByArtist(songs)

    expect(index.artists.map((a) => a.key)).toEqual(expectedArtists.map((a) => a.key))
    expect(index.artists.map((a) => a.name)).toEqual(expectedArtists.map((a) => a.name))
    expect(index.artists.map((a) => a.songs.length)).toEqual(
      expectedArtists.map((a) => a.songs.length)
    )
  })

  it('同一索引内专辑与歌手基于同一份可见歌曲派生', () => {
    const index = buildLibraryIndex(songs)
    const allAlbumSongs = new Set(index.albums.flatMap((a) => a.songs.map((s) => s.path)))
    const allArtistSongs = new Set(index.artists.flatMap((a) => a.songs.map((s) => s.path)))
    expect(allAlbumSongs.size).toBe(songs.length)
    // 合唱曲目会归属到每一位参与歌手，歌手曲目并集仍覆盖全部歌曲
    expect(allArtistSongs.size).toBe(songs.length)
  })
})

describe('albumsOfArtist', () => {
  it('筛选归属指定歌手的专辑，含合作曲目参与歌手', () => {
    const { albums } = buildLibraryIndex(songs)
    const zhou = groupSongsByArtist(songs).find((a) => a.name === '周杰伦')!
    const fei = groupSongsByArtist(songs).find((a) => a.name === '费玉清')!

    const zhouAlbums = albumsOfArtist(albums, zhou.key)
    expect(zhouAlbums).toHaveLength(2)
    expect(zhouAlbums.map((a) => a.name)).toEqual(expect.arrayContaining(['魔杰座', '叶惠美']))

    const feiAlbums = albumsOfArtist(albums, fei.key)
    expect(feiAlbums).toHaveLength(1)
    expect(feiAlbums[0].name).toBe('叶惠美')
  })
})

describe('过滤与排序包装', () => {
  it('filterAlbumsByQuery 按专辑名 / 歌手 / 参与歌手过滤', () => {
    const { albums } = buildLibraryIndex(songs)
    expect(filterAlbumsByQuery(albums, '')).toBe(albums)
    expect(filterAlbumsByQuery(albums, '叶惠美')).toHaveLength(2)
    expect(filterAlbumsByQuery(albums, '费玉清')).toHaveLength(1)
  })

  it('filterArtistsByQuery 按歌手名过滤', () => {
    const { artists } = buildLibraryIndex(songs)
    expect(filterArtistsByQuery(artists, '')).toBe(artists)
    expect(filterArtistsByQuery(artists, '周杰伦')).toHaveLength(1)
  })

  it('sortAlbumsList 不修改入参，按歌曲数 / 名称排序', () => {
    const { albums } = buildLibraryIndex(songs)
    const byCount = sortAlbumsList(albums, 'count')
    expect(byCount.map((a) => a.songs.length)).toEqual([2, 1, 1])
    // 入参顺序保持原样
    expect(albums.map((a) => a.name)).toEqual(['魔杰座', '叶惠美', '叶惠美'])

    const byTitle = sortAlbumsList(albums, 'title')
    expect(byTitle.map((a) => a.name)[0]).toBe('魔杰座')
    expect(byTitle.map((a) => a.name)).toEqual(['魔杰座', '叶惠美', '叶惠美'])
  })

  it('sortArtistsList 不修改入参，按名称 / 歌曲数排序', () => {
    const { artists } = buildLibraryIndex(songs)
    const byCount = sortArtistsList(artists, 'count')
    expect(byCount[0].name).toBe('周杰伦')
    expect(byCount.map((a) => a.songs.length)).toEqual([3, 1, 1])

    const byName = sortArtistsList(artists, 'name')
    expect(byName.map((a) => a.name)).toEqual(['费玉清', '其他歌手', '周杰伦'])
  })
})
