import { describe, it, expect, beforeAll } from 'vitest'
import { loadPinyinEngine } from '../pinyinMatch'
import {
  ARTIST_SORT_OPTIONS,
  artistKeyOfName,
  artistKeysOfSong,
  filterArtists,
  groupSongsByArtist,
  parseArtists,
  songBelongsToArtist,
  sortArtists,
} from '../artists'
import type { Song } from '../../types'

beforeAll(async () => {
  await loadPinyinEngine()
})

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

describe('parseArtists', () => {
  it('单歌手原样返回', () => {
    expect(parseArtists('周杰伦')).toEqual(['周杰伦'])
    expect(parseArtists('  Taylor Swift  ')).toEqual(['Taylor Swift'])
  })

  it('拆合唱：顿号 / 逗号 / 分号 / & / ×', () => {
    expect(parseArtists('周杰伦、费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦,费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦，费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦;费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦；费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦&费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦＆费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦×费玉清')).toEqual(['周杰伦', '费玉清'])
  })

  it('拆合作：feat / feat. / ft / ft. / featuring / vs / with', () => {
    expect(parseArtists('周杰伦 feat. 费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦 feat 费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦 ft. 费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦 ft 费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('周杰伦 featuring 费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('A vs B')).toEqual(['A', 'B'])
    expect(parseArtists('A with B')).toEqual(['A', 'B'])
  })

  it('拆带空白与不带空白的斜杠，但保留 AC/DC 这类缩写乐队名', () => {
    expect(parseArtists('周杰伦 / 费玉清')).toEqual(['周杰伦', '费玉清'])
    expect(parseArtists('Justin Bieber/Jaden')).toEqual(['Justin Bieber', 'Jaden'])
    expect(parseArtists('Taylor Swift/Bon Iver')).toEqual(['Taylor Swift', 'Bon Iver'])
    expect(parseArtists('Charlie Puth/Selena Gomez/Mr. Collipark')).toEqual([
      'Charlie Puth',
      'Selena Gomez',
      'Mr. Collipark',
    ])
    expect(parseArtists('谟西Mercy/郭大Swag')).toEqual(['谟西Mercy', '郭大Swag'])
    expect(parseArtists('薛之谦/刘惜君')).toEqual(['薛之谦', '刘惜君'])
    expect(parseArtists('Taylor Swift／Bon Iver')).toEqual(['Taylor Swift', 'Bon Iver'])
  })

  it('保留带斜杠的全大写短缩写乐队名', () => {
    expect(parseArtists('AC/DC')).toEqual(['AC/DC'])
    expect(parseArtists('M/A/R/R/S')).toEqual(['M/A/R/R/S'])
  })

  it('词边界：Daft Punk 不会被 "ft" 误拆', () => {
    expect(parseArtists('Daft Punk')).toEqual(['Daft Punk'])
  })

  it('不拆 " and "（Simon and Garfunkel 是艺人名本身）', () => {
    expect(parseArtists('Simon and Garfunkel')).toEqual(['Simon and Garfunkel'])
  })

  it('多人合唱返回全部歌手，且去重（大小写不敏感）', () => {
    expect(parseArtists('A、B、C')).toEqual(['A', 'B', 'C'])
    expect(parseArtists('A、a')).toEqual(['A'])
  })

  it('空值 / Unknown Artist 归为未知歌手', () => {
    expect(parseArtists('')).toEqual(['未知歌手'])
    expect(parseArtists('   ')).toEqual(['未知歌手'])
    expect(parseArtists(null)).toEqual(['未知歌手'])
    expect(parseArtists(undefined)).toEqual(['未知歌手'])
    expect(parseArtists('Unknown Artist')).toEqual(['未知歌手'])
  })

  it('分隔符产生的空片段被丢弃，不会变成未知歌手', () => {
    expect(parseArtists('周杰伦 feat.')).toEqual(['周杰伦'])
    expect(parseArtists('、周杰伦、')).toEqual(['周杰伦'])
  })
})

describe('groupSongsByArtist', () => {
  const songs: Song[] = [
    makeSong({
      id: '1',
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      duration: 269,
      path: '/1.mp3',
    }),
    makeSong({
      id: '2',
      title: '稻香',
      artist: '周杰伦',
      album: '魔杰座',
      duration: 223,
      path: '/2.mp3',
    }),
    makeSong({
      id: '3',
      title: '千里之外',
      artist: '周杰伦、费玉清',
      album: '依然范特西',
      duration: 258,
      path: '/3.mp3',
    }),
    makeSong({
      id: '4',
      title: '独唱',
      artist: '费玉清',
      album: '个人专辑',
      duration: 200,
      path: '/4.mp3',
    }),
  ]

  it('合唱歌曲同时归属到每一位参与歌手', () => {
    const artists = groupSongsByArtist(songs)
    expect(artists).toHaveLength(2)

    const zhou = artists.find((a) => a.name === '周杰伦')
    expect(zhou?.songs.map((s) => s.title)).toEqual(['晴天', '稻香', '千里之外'])
    expect(zhou?.totalDuration).toBe(269 + 223 + 258)

    const fei = artists.find((a) => a.name === '费玉清')
    expect(fei?.songs.map((s) => s.title)).toEqual(['千里之外', '独唱'])
    expect(fei?.totalDuration).toBe(258 + 200)
  })

  it('保持首次出现的顺序，coverSong 取该歌手的第一首', () => {
    const artists = groupSongsByArtist(songs)
    expect(artists.map((a) => a.name)).toEqual(['周杰伦', '费玉清'])
    expect(artists[0].coverSong.path).toBe('/1.mp3')
    expect(artists[1].coverSong.path).toBe('/3.mp3')
  })

  it('albumCount 统计该歌手涉及的专辑数', () => {
    const artists = groupSongsByArtist(songs)
    expect(artists.find((a) => a.name === '周杰伦')?.albumCount).toBe(3)
    expect(artists.find((a) => a.name === '费玉清')?.albumCount).toBe(2)
  })

  it('合作歌曲带 album_artist 时不会把同一张专辑重复计数', () => {
    const artists = groupSongsByArtist([
      makeSong({
        path: '/a.mp3',
        artist: '周杰伦',
        album: '哎呦,不错哦',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/b.mp3',
        artist: '周杰伦&袁咏琳',
        album: '哎呦，不错哦',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/c.mp3',
        artist: '周杰伦 & Kobe Bryant',
        album: '周杰伦的床边故事',
        album_artist: '周杰伦',
      }),
    ])
    expect(artists.find((a) => a.name === '周杰伦')?.albumCount).toBe(2)
  })

  it('合作曲漏填 album_artist 时，歌手专辑数仍按同一张专辑统计', () => {
    const artists = groupSongsByArtist([
      makeSong({
        path: '/a.mp3',
        artist: '周杰伦',
        album: '叶惠美',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/b.mp3',
        artist: '周杰伦、费玉清',
        album: '叶惠美',
        album_artist: undefined,
      }),
    ])
    expect(artists.find((a) => a.name === '周杰伦')?.albumCount).toBe(1)
    expect(artists.find((a) => a.name === '费玉清')?.albumCount).toBe(1)
  })

  it('大小写不同的同名歌手合并为一位', () => {
    const artists = groupSongsByArtist([
      makeSong({ path: '/a.mp3', artist: 'Jay Chou' }),
      makeSong({ path: '/b.mp3', artist: 'jay chou' }),
    ])
    expect(artists).toHaveLength(1)
    expect(artists[0].name).toBe('Jay Chou')
    expect(artists[0].songs).toHaveLength(2)
  })

  it('非法时长不计入总时长', () => {
    const artists = groupSongsByArtist([
      makeSong({ path: '/a.mp3', artist: 'X', duration: 0 }),
      makeSong({ path: '/b.mp3', artist: 'X', duration: Number.NaN }),
      makeSong({ path: '/c.mp3', artist: 'X', duration: 60 }),
    ])
    expect(artists[0].totalDuration).toBe(60)
  })
})

describe('artistKeysOfSong / songBelongsToArtist', () => {
  it('合唱歌曲返回多个键，搜 A 或搜 B 都能命中', () => {
    const song = makeSong({ path: '/duet.mp3', artist: 'A、B' })
    expect(artistKeysOfSong(song)).toEqual(['a', 'b'])
    expect(songBelongsToArtist(song, artistKeyOfName('A'))).toBe(true)
    expect(songBelongsToArtist(song, artistKeyOfName('B'))).toBe(true)
    expect(songBelongsToArtist(song, artistKeyOfName('C'))).toBe(false)
  })

  it('键与分组键一致', () => {
    const songs = [makeSong({ path: '/a.mp3', artist: 'A、B' })]
    const artists = groupSongsByArtist(songs)
    expect(artists.map((a) => a.key).sort()).toEqual([...artistKeysOfSong(songs[0])].sort())
  })
})

describe('filterArtists', () => {
  const artists = groupSongsByArtist([
    makeSong({ path: '/1.mp3', artist: '周杰伦' }),
    makeSong({ path: '/2.mp3', artist: '周杰伦、费玉清' }),
    makeSong({ path: '/3.mp3', artist: 'Kenshi Yonezu' }),
  ])

  it('空查询原样返回', () => {
    expect(filterArtists(artists, '   ')).toBe(artists)
  })

  it('搜任一参与歌手都能找到包含其合唱作品的歌手条目', () => {
    expect(filterArtists(artists, '费玉清').map((a) => a.name)).toEqual(['费玉清'])
    expect(filterArtists(artists, '周杰伦').map((a) => a.name)).toEqual(['周杰伦'])
  })

  it('大小写不敏感', () => {
    expect(filterArtists(artists, 'kenshi')).toHaveLength(1)
    expect(filterArtists(artists, '不存在')).toHaveLength(0)
  })

  it('支持拼音全拼与首字母过滤歌手', () => {
    expect(filterArtists(artists, 'zhoujielun').map((a) => a.name)).toEqual(
      filterArtists(artists, '周杰伦').map((a) => a.name)
    )
    expect(filterArtists(artists, 'zjl').map((a) => a.name)).toEqual(
      filterArtists(artists, '周杰伦').map((a) => a.name)
    )
    expect(filterArtists(artists, 'fyq').map((a) => a.name)).toEqual(
      filterArtists(artists, '费玉清').map((a) => a.name)
    )
  })
})

describe('sortArtists', () => {
  const artists = groupSongsByArtist([
    makeSong({ path: '/1.mp3', artist: 'Beta' }),
    makeSong({ path: '/2.mp3', artist: 'Alpha' }),
    makeSong({ path: '/3.mp3', artist: 'Alpha' }),
  ])

  it('不修改入参数组', () => {
    const before = artists.map((a) => a.key)
    sortArtists(artists, 'name')
    expect(artists.map((a) => a.key)).toEqual(before)
  })

  it('按歌手名排序', () => {
    expect(sortArtists(artists, 'name').map((a) => a.name)).toEqual(['Alpha', 'Beta'])
  })

  it('按歌曲数降序', () => {
    expect(sortArtists(artists, 'count').map((a) => a.name)).toEqual(['Alpha', 'Beta'])
  })

  it('排序选项覆盖两种维度', () => {
    expect(ARTIST_SORT_OPTIONS.map((o) => o.key)).toEqual(['name', 'count'])
  })
})
