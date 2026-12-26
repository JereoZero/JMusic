import { describe, it, expect, beforeAll } from 'vitest'
import { loadPinyinEngine } from '../pinyinMatch'
import {
  ALBUM_SORT_OPTIONS,
  albumBelongsToArtist,
  albumKeyOfSong,
  displayAlbumName,
  displayArtistName,
  filterAlbums,
  groupSongsByAlbum,
  sortAlbums,
} from '../albums'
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

describe('album_artist 与专辑名归一化', () => {
  it('合作歌曲按专辑歌手归入同一张专辑，不被拆成独立专辑', () => {
    const albums = groupSongsByAlbum([
      makeSong({
        path: '/1.mp3',
        title: '晴天',
        artist: '周杰伦',
        album: '叶惠美',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/2.mp3',
        title: '以父之名',
        artist: '周杰伦、费玉清',
        album: '叶惠美',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/3.mp3',
        title: '合作曲',
        artist: '周杰伦 & Kobe Bryant',
        album: '周杰伦的床边故事',
        album_artist: '周杰伦',
      }),
    ])

    expect(albums).toHaveLength(2)
    const ye = albums.find((a) => a.name === '叶惠美')
    expect(ye?.artist).toBe('周杰伦')
    expect(ye?.songs.map((s) => s.title)).toEqual(['晴天', '以父之名'])
    expect(albumKeyOfSong(albums[0].songs[1])).toBe(albums[0].key)
  })

  it('合作曲漏填 album_artist 但 artist 含专辑歌手时，仍归并回同一张专辑', () => {
    const albums = groupSongsByAlbum([
      makeSong({
        path: '/1.mp3',
        title: '晴天',
        artist: '周杰伦',
        album: '叶惠美',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/2.mp3',
        title: '以父之名',
        artist: '周杰伦、费玉清',
        album: '叶惠美',
        album_artist: undefined,
      }),
    ])

    expect(albums).toHaveLength(1)
    expect(albums[0].artist).toBe('周杰伦')
    expect(albums[0].songs.map((s) => s.title)).toEqual(['晴天', '以父之名'])
    expect(albums[0].artists).toEqual(expect.arrayContaining(['周杰伦', '费玉清']))
    expect(albumBelongsToArtist(albums[0], '费玉清')).toBe(true)
  })

  it('两张不同歌手的同名专辑不会被误合并', () => {
    const albums = groupSongsByAlbum([
      makeSong({
        path: '/1.mp3',
        artist: '周杰伦',
        album: '叶惠美',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/2.mp3',
        artist: '其他歌手',
        album: '叶惠美',
        album_artist: undefined,
      }),
    ])
    expect(albums).toHaveLength(2)
  })

  it('缺少 album_artist 时回退歌曲歌手', () => {
    const albums = groupSongsByAlbum([
      makeSong({
        path: '/1.mp3',
        artist: '周杰伦 & 费玉清',
        album: '依然范特西',
        album_artist: undefined,
      }),
    ])
    expect(albums[0].artist).toBe('周杰伦 & 费玉清')
  })

  it('合并版本后缀与标点差异，但不合并 Live / 钢琴版', () => {
    const albums = groupSongsByAlbum([
      makeSong({ path: '/1.mp3', album: '哎呦, 不错哦', artist: '周杰伦', album_artist: '周杰伦' }),
      makeSong({ path: '/2.mp3', album: '哎呦，不错哦', artist: '周杰伦', album_artist: '周杰伦' }),
      makeSong({
        path: '/3.mp3',
        album: '哎呦,不错哦 [台湾首版]',
        artist: '周杰伦',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/4.mp3',
        album: '11月的萧邦（10周年珍藏版）',
        artist: '周杰伦',
        album_artist: '周杰伦',
      }),
      makeSong({ path: '/5.mp3', album: '11月的萧邦', artist: '周杰伦', album_artist: '周杰伦' }),
      makeSong({
        path: '/6.mp3',
        album: '最伟大的作品 [MASTER]',
        artist: '周杰伦',
        album_artist: '周杰伦',
      }),
      makeSong({ path: '/7.mp3', album: '最伟大的作品', artist: '周杰伦', album_artist: '周杰伦' }),
      makeSong({ path: '/8.mp3', album: '晴天 (Live)', artist: '周杰伦', album_artist: '周杰伦' }),
      makeSong({
        path: '/9.mp3',
        album: '晴天 (钢琴版)',
        artist: '周杰伦',
        album_artist: '周杰伦',
      }),
    ])

    const names = albums.map((a) => a.name)
    expect(names.filter((n) => n === '哎呦,不错哦')).toHaveLength(1)
    expect(names.filter((n) => n === '11月的萧邦')).toHaveLength(1)
    expect(names.filter((n) => n === '最伟大的作品')).toHaveLength(1)
    expect(names).toContain('晴天 (Live)')
    expect(names).toContain('晴天 (钢琴版)')
    expect(albums.find((a) => a.name === '哎呦,不错哦')?.songs).toHaveLength(3)
  })

  it('仅大小写不同的专辑名 / 专辑歌手合并', () => {
    const albums = groupSongsByAlbum([
      makeSong({ path: '/1.mp3', album: 'Jay', artist: 'Jay Chou', album_artist: 'Jay Chou' }),
      makeSong({ path: '/2.mp3', album: 'JAY', artist: 'jay chou', album_artist: 'jay chou' }),
    ])
    expect(albums).toHaveLength(1)
  })

  it('合作曲的多种歌手写法按主歌手归入同一张专辑，不拆成多张同名专辑', () => {
    const collabSongs = [
      makeSong({
        path: '/jb1.mp3',
        title: 'Ghost',
        artist: 'Justin Bieber',
        album: 'Justice (The Complete Edition)',
      }),
      makeSong({
        path: '/jb2.mp3',
        title: 'Off My Face',
        artist: 'Justin Bieber',
        album: 'Justice (The Complete Edition)',
      }),
      makeSong({
        path: '/jb3.mp3',
        title: 'Love You Different',
        artist: 'Justin Bieber/BEAM',
        album: 'Justice (The Complete Edition)',
      }),
      makeSong({
        path: '/jb4.mp3',
        title: 'Lonely',
        artist: 'Justin Bieber/Benny Blanco',
        album: 'Justice (The Complete Edition)',
      }),
      makeSong({
        path: '/jb5.mp3',
        title: 'Deserve You',
        artist: 'Justin Bieber, BEAM',
        album: 'Justice (The Complete Edition)',
      }),
      // 同一批曲目的另一种大小写 / 符号写法也并入
      makeSong({
        path: '/jb6.mp3',
        title: 'Peaches',
        artist: 'justin bieber & Giveon',
        album: 'JUSTICE (THE COMPLETE EDITION)',
      }),
    ]

    const albums = groupSongsByAlbum(collabSongs)
    expect(albums).toHaveLength(1)
    expect(albums[0].name).toBe('Justice (The Complete Edition)')
    expect(albums[0].artist).toBe('Justin Bieber')
    expect(albums[0].songs).toHaveLength(6)
    expect(albums[0].artists).toEqual(
      expect.arrayContaining(['Justin Bieber', 'BEAM', 'Benny Blanco', 'Giveon'])
    )
    // 所有独唱 / 合作曲的「正在播放」定位键都与合并后的专辑一致
    for (const song of collabSongs) {
      expect(albumKeyOfSong(song)).toBe(albums[0].key)
    }
    expect(filterAlbums(albums, 'BEAM')).toHaveLength(1)
    expect(albumBelongsToArtist(albums[0], 'benny blanco')).toBe(true)
    expect(albumBelongsToArtist(albums[0], 'justin bieber')).toBe(true)
  })

  it('同名专辑的不同主歌手仍分开，各自收拢自己的合作曲', () => {
    const albums = groupSongsByAlbum([
      makeSong({ path: '/a1.mp3', album: '同名专辑', artist: '歌手甲' }),
      makeSong({ path: '/a2.mp3', album: '同名专辑', artist: '歌手甲/歌手丙' }),
      makeSong({ path: '/b1.mp3', album: '同名专辑', artist: '歌手乙' }),
      makeSong({ path: '/b2.mp3', album: '同名专辑', artist: '歌手乙/歌手丁' }),
    ])

    expect(albums).toHaveLength(2)
    const first = albums.find((a) => a.artist === '歌手甲')
    const second = albums.find((a) => a.artist === '歌手乙')
    expect(first?.songs.map((s) => s.title)).toEqual(['Song', 'Song'])
    expect(first?.songs.some((s) => s.artist === '歌手甲/歌手丙')).toBe(true)
    expect(second?.songs.some((s) => s.artist === '歌手乙/歌手丁')).toBe(true)
    expect(albumKeyOfSong(first!.songs[1])).toBe(first!.key)
    expect(albumKeyOfSong(second!.songs[1])).toBe(second!.key)
  })

  it('独唱与合作曲数量相同时，专辑展示名优先独唱 / 显式专辑歌手', () => {
    const albums = groupSongsByAlbum([
      makeSong({ path: '/t1.mp3', album: 'EP', artist: '主歌手/合作歌手' }),
      makeSong({ path: '/t2.mp3', album: 'EP', artist: '主歌手' }),
      makeSong({
        path: '/t3.mp3',
        album: 'EP2',
        artist: '主歌手/合作歌手',
      }),
      makeSong({
        path: '/t4.mp3',
        album: 'EP2',
        artist: '主歌手 & 合作歌手',
        album_artist: '主歌手',
      }),
    ])
    expect(albums.find((a) => a.name === 'EP')?.artist).toBe('主歌手')
    expect(albums.find((a) => a.name === 'EP2')?.artist).toBe('主歌手')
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

  it('搜索合作歌手也能命中其参与演唱的专辑', () => {
    const collabAlbums = groupSongsByAlbum([
      makeSong({
        path: '/c1.mp3',
        title: '千里之外',
        artist: '周杰伦、费玉清',
        album: '依然范特西',
        album_artist: '周杰伦',
      }),
      makeSong({
        path: '/c2.mp3',
        title: '独唱',
        artist: '费玉清',
        album: '个人专辑',
        album_artist: '费玉清',
      }),
    ])
    expect(filterAlbums(collabAlbums, '费玉清').map((a) => a.name)).toEqual([
      '依然范特西',
      '个人专辑',
    ])
    expect(albumBelongsToArtist(collabAlbums[0], '周杰伦')).toBe(true)
    expect(albumBelongsToArtist(collabAlbums[0], '费玉清')).toBe(true)
    expect(albumBelongsToArtist(collabAlbums[0], '林俊杰')).toBe(false)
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
