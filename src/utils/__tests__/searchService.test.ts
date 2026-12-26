import { describe, it, expect, beforeAll } from 'vitest'
import {
  highlightRanges,
  searchAlbums,
  searchArtists,
  searchByLabel,
  searchByQuery,
  searchSongs,
} from '../searchService'
import { groupSongsByAlbum } from '../albums'
import { groupSongsByArtist } from '../artists'
import { loadPinyinEngine } from '../pinyinMatch'
import type { Song } from '../../types'

beforeAll(async () => {
  await loadPinyinEngine()
})

const createSong = (overrides?: Partial<Song>): Song => ({
  id: '1',
  title: '测试歌曲',
  artist: '测试歌手',
  album: '测试专辑',
  duration: 200,
  path: '/music/test.mp3',
  created_at: '2024-01-01T00:00:00.000Z',
  ...overrides,
})

const songs: Song[] = [
  createSong({ id: '1', title: '晴天', artist: '周杰伦', album: '叶惠美', path: '/music/1.mp3' }),
  createSong({ id: '2', title: '稻香', artist: '周杰伦', album: '魔杰座', path: '/music/2.mp3' }),
  createSong({ id: '3', title: '七里香', artist: '周杰伦', album: '七里香', path: '/music/3.mp3' }),
  createSong({
    id: '4',
    title: '夜曲',
    artist: '周杰伦',
    album: '十一月的肖邦',
    path: '/music/4.mp3',
  }),
  createSong({
    id: '5',
    title: '起风了',
    artist: '买辣椒也用券',
    album: '起风了',
    path: '/music/5.mp3',
  }),
]

describe('searchSongs', () => {
  it('空查询 / 纯空白原样返回原数组', () => {
    expect(searchSongs(songs, '')).toBe(songs)
    expect(searchSongs(songs, '   ')).toBe(songs)
  })

  it('按标题 / 歌手 / 专辑匹配', () => {
    expect(searchSongs(songs, '晴天')).toHaveLength(1)
    expect(searchSongs(songs, '周杰伦')).toHaveLength(4)
    expect(searchSongs(songs, '叶惠美')).toHaveLength(1)
  })

  it('大小写不敏感且支持部分匹配', () => {
    const en = [
      createSong({ id: '1', title: 'HELLO', artist: 'ADELE', album: '25' }),
      createSong({ id: '2', title: 'hello', artist: 'adele', album: '25' }),
    ]
    expect(searchSongs(en, 'hello')).toHaveLength(2)
    expect(searchSongs(songs, '周')).toHaveLength(4)
  })

  it('拼音全拼 / 首字母 / 多词 AND', () => {
    expect(searchSongs(songs, 'qingtian').map((s) => s.id)).toEqual(['1'])
    expect(searchSongs(songs, 'qt').map((s) => s.id)).toEqual(['1'])
    expect(searchSongs(songs, 'zjl')).toHaveLength(4)
    expect(searchSongs(songs, 'yhm').map((s) => s.id)).toEqual(['1'])
    // 多词 AND：标题与歌手分别命中不同字段
    expect(searchSongs(songs, '晴天 周杰伦')).toHaveLength(1)
    expect(searchSongs(songs, '晴天 费玉清')).toHaveLength(0)
  })

  it('ü 兼容 v 输入，去音调', () => {
    const mixed = [createSong({ id: '1', title: '旅行的意义', artist: '陈绮贞', album: '旅行' })]
    expect(searchSongs(mixed, 'lvxing').map((s) => s.id)).toEqual(['1'])
    expect(searchSongs(mixed, 'lüxing').map((s) => s.id)).toEqual(['1'])
  })

  it('无命中返回空数组，空列表安全', () => {
    expect(searchSongs(songs, '不存在歌曲')).toHaveLength(0)
    expect(searchSongs([], 'test')).toHaveLength(0)
  })
})

describe('searchByQuery', () => {
  it('通用三字段过滤，空查询原样返回', () => {
    const items = [
      { title: 'Song A', artist: 'Artist X', album: 'Album 1' },
      { title: 'Song B', artist: 'Artist Y', album: null },
      { title: null, artist: 'Artist Z', album: null },
    ]
    expect(searchByQuery(items, '')).toBe(items)
    expect(searchByQuery(items, 'Artist Z')).toHaveLength(1)
    expect(searchByQuery(items, 'artist y').map((i) => i.title)).toEqual(['Song B'])
  })

  it('拼音匹配历史类条目', () => {
    const history = [
      { title: '晴天', artist: '周杰伦', album: '叶惠美' },
      { title: '起风了', artist: '买辣椒也用券', album: '起风了' },
    ]
    expect(searchByQuery(history, 'qingtian').map((i) => i.title)).toEqual(['晴天'])
    expect(searchByQuery(history, 'zjl').map((i) => i.title)).toEqual(['晴天'])
    expect(searchByQuery(history, 'qfl').map((i) => i.title)).toEqual(['起风了'])
  })
})

describe('searchByLabel', () => {
  const items = [
    { id: 'a', name: '我的歌单' },
    { id: 'b', name: '睡前安静' },
    { id: 'c', name: 'Workout' },
  ]

  it('单标签字段过滤，空查询原样返回', () => {
    expect(searchByLabel(items, '', (i) => i.name)).toBe(items)
    expect(searchByLabel(items, '歌单', (i) => i.name)).toHaveLength(1)
  })

  it('支持拼音全拼与首字母', () => {
    expect(searchByLabel(items, 'gedan', (i) => i.name)).toHaveLength(1)
    expect(searchByLabel(items, 'sq', (i) => i.name)).toHaveLength(1)
    expect(searchByLabel(items, 'workout', (i) => i.name).map((i) => i.id)).toEqual(['c'])
  })
})

describe('searchAlbums / searchArtists', () => {
  const library: Song[] = [
    createSong({ id: '1', title: '晴天', artist: '周杰伦', album: '叶惠美', path: '/1.mp3' }),
    createSong({
      id: '2',
      title: '以父之名',
      artist: '周杰伦、费玉清',
      album: '叶惠美',
      path: '/2.mp3',
    }),
    createSong({ id: '3', title: '稻香', artist: '周杰伦', album: '魔杰座', path: '/3.mp3' }),
    createSong({
      id: '4',
      title: 'Free Loop',
      artist: 'Daniel Powter',
      album: 'Daniel Powter',
      path: '/4.mp3',
    }),
  ]

  it('专辑按名 / 歌手 / 参与歌手过滤，空查询原样返回', () => {
    const albums = groupSongsByAlbum(library)
    expect(searchAlbums(albums, '')).toBe(albums)
    expect(searchAlbums(albums, '叶惠美')).toHaveLength(1)
    expect(searchAlbums(albums, '费玉清')).toHaveLength(1)
    expect(searchAlbums(albums, 'zhoujielun')).toHaveLength(2)
  })

  it('歌手按名过滤，空查询原样返回', () => {
    const artists = groupSongsByArtist(library)
    expect(searchArtists(artists, '')).toBe(artists)
    expect(searchArtists(artists, '周杰伦')).toHaveLength(1)
    expect(searchArtists(artists, 'feiyuqing')).toHaveLength(1)
    expect(searchArtists(artists, 'zjl')).toHaveLength(1)
  })
})

describe('highlightRanges', () => {
  it('直接命中返回字符区间，空查询返回空数组', () => {
    expect(highlightRanges('Hello World', 'hello')).toEqual([{ start: 0, end: 5 }])
    expect(highlightRanges('晴天', '')).toEqual([])
  })

  it('拼音命中退化为整段高亮', () => {
    expect(highlightRanges('晴天', 'qt')).toEqual([{ start: 0, end: 2 }])
  })

  it('多关键词区间合并去重', () => {
    expect(highlightRanges('周杰伦 - 晴天', '周杰伦 晴天')).toEqual([
      { start: 0, end: 3 },
      { start: 6, end: 8 },
    ])
  })
})
