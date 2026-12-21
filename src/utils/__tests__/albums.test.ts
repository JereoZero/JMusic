import { describe, it, expect } from 'vitest'
import {
  ALBUM_SORT_OPTIONS,
  albumKeyOfSong,
  displayAlbumName,
  displayArtistName,
  filterAlbums,
  groupSongsByAlbum,
  sortAlbums,
} from '../albums'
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
  makeSong({
    id: '1',
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 269,
    path: '/music/1.mp3',
  }),
  makeSong({
    id: '2',
    title: '稻香',
    artist: '周杰伦',
    album: '魔杰座',
    duration: 223,
    path: '/music/2.mp3',
  }),
  makeSong({
    id: '3',
    title: '以父之名',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 342,
    path: '/music/3.mp3',
  }),
  // 同名专辑不同歌手：不能合并
  makeSong({
    id: '4',
    title: 'Other',
    artist: '其他歌手',
    album: '叶惠美',
    duration: 100,
    path: '/music/4.mp3',
  }),
]

describe('groupSongsByAlbum', () => {
  it('按「专辑 + 歌手」聚合，同名专辑不同歌手不混在一起', () => {
    const albums = groupSongsByAlbum(songs)
    expect(albums).toHaveLength(3)

    const ye = albums.find((a) => a.name === '叶惠美' && a.artist === '周杰伦')
    expect(ye?.songs.map((s) => s.title)).toEqual(['晴天', '以父之名'])
    expect(ye?.totalDuration).toBe(269 + 342)
    expect(ye?.coverSong.path).toBe('/music/1.mp3')

    const other = albums.find((a) => a.artist === '其他歌手')
    expect(other?.songs).toHaveLength(1)
  })

  it('保持首次出现的顺序', () => {
    const albums = groupSongsByAlbum(songs)
    expect(albums.map((a) => a.name)).toEqual(['叶惠美', '魔杰座', '叶惠美'])
  })

  it('albumKeyOfSong 与分组键一致', () => {
    const albums = groupSongsByAlbum(songs)
    expect(albums.map((a) => a.key)).toContain(albumKeyOfSong(songs[0]))
  })

  it('空专辑名 / Unknown Album 归为未知专辑，非法时长不计入总时长', () => {
    const albums = groupSongsByAlbum([
      makeSong({ path: '/a.mp3', album: 'Unknown Album', artist: 'Unknown Artist', duration: 0 }),
      makeSong({
        path: '/b.mp3',
        album: '  ',
        artist: '',
        duration: Number.NaN,
      }),
      makeSong({ path: '/c.mp3', album: '', artist: '某人', duration: 60 }),
    ])

    const unknown = albums.find((a) => a.name === '未知专辑' && a.artist === '未知歌手')
    expect(unknown?.songs).toHaveLength(2)
    expect(unknown?.totalDuration).toBe(0)

    const known = albums.find((a) => a.name === '未知专辑' && a.artist === '某人')
    expect(known?.songs).toHaveLength(1)
    expect(known?.totalDuration).toBe(60)

    expect(displayAlbumName('Unknown Album')).toBe('未知专辑')
    expect(displayArtistName('Unknown Artist')).toBe('未知歌手')
    expect(displayAlbumName('正常专辑')).toBe('正常专辑')
  })
})

describe('filterAlbums', () => {
  const albums = groupSongsByAlbum(songs)

  it('空查询原样返回', () => {
    expect(filterAlbums(albums, '   ')).toBe(albums)
  })

  it('按专辑名或歌手过滤（大小写不敏感）', () => {
    expect(filterAlbums(albums, '叶惠美')).toHaveLength(2)
    expect(filterAlbums(albums, '魔杰')).toHaveLength(1)

    const english = groupSongsByAlbum([
      makeSong({ path: '/e.mp3', album: 'Lemon', artist: 'Kenshi Yonezu' }),
    ])
    expect(filterAlbums(english, 'lemon')).toHaveLength(1)
    expect(filterAlbums(english, 'KENSHI')).toHaveLength(1)
    expect(filterAlbums(english, '不存在')).toHaveLength(0)
  })

  it('支持拼音全拼与首字母搜索专辑名 / 歌手名', () => {
    expect(filterAlbums(albums, 'yhm')).toHaveLength(filterAlbums(albums, '叶惠美').length)
    expect(filterAlbums(albums, 'yehuimei')).toHaveLength(filterAlbums(albums, '叶惠美').length)
    expect(filterAlbums(albums, 'mjz').length).toBeGreaterThan(0)
    expect(filterAlbums(albums, 'zhoujielun').length).toBeGreaterThan(0)
  })
})

describe('sortAlbums', () => {
  const albums = groupSongsByAlbum([
    ...songs,
    makeSong({ path: '/x.mp3', album: 'Demo', artist: 'Alpha', duration: 10 }),
  ])

  it('sortAlbums 不修改入参数组', () => {
    const before = albums.map((a) => a.key)
    sortAlbums(albums, 'title')
    expect(albums.map((a) => a.key)).toEqual(before)
  })

  it('按专辑名排序（数字按数值升序）', () => {
    const sample = groupSongsByAlbum([
      makeSong({ path: '/a.mp3', album: 'Album 10', artist: 'X' }),
      makeSong({ path: '/b.mp3', album: 'Album 2', artist: 'X' }),
      makeSong({ path: '/c.mp3', album: 'Album 1', artist: 'X' }),
    ])
    expect(sortAlbums(sample, 'title').map((a) => a.name)).toEqual([
      'Album 1',
      'Album 2',
      'Album 10',
    ])
  })

  it('按歌手排序：同一歌手的专辑相邻且按专辑名', () => {
    const sorted = sortAlbums(albums, 'artist')
    const seen = new Set<string>()
    let last: string | null = null
    for (const album of sorted) {
      if (album.artist !== last) {
        expect(seen.has(album.artist)).toBe(false)
        seen.add(album.artist)
        last = album.artist
      }
    }
    const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })
    const zhou = sorted.filter((a) => a.artist === '周杰伦').map((a) => a.name)
    expect(zhou).toEqual([...zhou].sort((a, b) => collator.compare(a, b)))
  })

  it('按歌曲数降序', () => {
    const sorted = sortAlbums(albums, 'count')
    expect(sorted[0].songs.length).toBeGreaterThanOrEqual(sorted[sorted.length - 1].songs.length)
    expect(sorted[0].name).toBe('叶惠美')
  })

  it('同歌曲数时先按歌手名、再按专辑名排序', () => {
    const sample = groupSongsByAlbum([
      makeSong({ path: '/1.mp3', album: 'Z Album', artist: 'Alpha' }),
      makeSong({ path: '/2.mp3', album: 'A Album', artist: 'Beta' }),
      makeSong({ path: '/3.mp3', album: 'A Album', artist: 'Alpha' }),
    ])
    // 同为 1 首：Alpha 的两张排在一起，且按专辑名 A Album → Z Album；Beta 在后
    expect(sortAlbums(sample, 'count').map((a) => `${a.artist}/${a.name}`)).toEqual([
      'Alpha/A Album',
      'Alpha/Z Album',
      'Beta/A Album',
    ])
  })

  it('排序选项覆盖三种维度', () => {
    expect(ALBUM_SORT_OPTIONS.map((o) => o.key)).toEqual(['title', 'artist', 'count'])
  })
})
