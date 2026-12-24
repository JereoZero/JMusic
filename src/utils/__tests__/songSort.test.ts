import { describe, it, expect } from 'vitest'
import {
  isValidSort,
  normalizeStoredSort,
  isLegacyArtistSort,
  trackNumberOf,
  titleCompare,
  albumCompare,
  trackCompare,
  sortSongs,
  type SortableItem,
  type SongSortState,
} from '../songSort'

const createSong = (overrides?: Partial<SortableItem>): SortableItem => ({
  title: 'Song',
  artist: 'Artist',
  album: 'Album',
  path: '/music/song.mp3',
  ...overrides,
})

const defaultState = (): SongSortState => ({
  titleSort: 'default',
  artistSort: 'default',
  albumSort: 'default',
  likeSort: 'default',
  playCountSort: 'default',
  durationSort: 'default',
})

describe('持久值校验与回退', () => {
  it('isValidSort 识别白名单内/外的值', () => {
    expect(isValidSort('title-asc')).toBe(true)
    expect(isValidSort('liked-first')).toBe(true)
    expect(isValidSort('duration-desc')).toBe(true)
    expect(isValidSort('nonsense')).toBe(false)
    expect(isValidSort('')).toBe(false)
    expect(isValidSort(null)).toBe(false)
    expect(isValidSort(undefined)).toBe(false)
  })

  it('normalizeStoredSort 合法值原样返回，非法/缺失值回退', () => {
    expect(normalizeStoredSort('count-desc', 'default')).toBe('count-desc')
    expect(normalizeStoredSort('added-desc', 'default')).toBe('default')
    expect(normalizeStoredSort(null, 'default')).toBe('default')
    expect(normalizeStoredSort(undefined, 'count-asc')).toBe('count-asc')
    expect(normalizeStoredSort('', 'default')).toBe('default')
  })

  it('isLegacyArtistSort 识别旧版混在标题键里的歌手排序', () => {
    expect(isLegacyArtistSort('artist-asc')).toBe(true)
    expect(isLegacyArtistSort('artist-desc')).toBe(true)
    expect(isLegacyArtistSort('title-asc')).toBe(false)
    expect(isLegacyArtistSort(null)).toBe(false)
    expect(isLegacyArtistSort(undefined)).toBe(false)
  })
})

describe('曲目号解析 trackNumberOf', () => {
  it('优先使用标签 track_number（正数）', () => {
    expect(trackNumberOf(createSong({ track_number: 7 }))).toBe(7)
  })

  it('track_number 为 0/负数时回退到文件名前缀', () => {
    expect(trackNumberOf(createSong({ track_number: 0, path: '/music/03 - x.mp3' }))).toBe(3)
    expect(trackNumberOf(createSong({ track_number: -1, path: '/music/03 - x.mp3' }))).toBe(3)
  })

  it('从文件名前缀解析各种分隔符', () => {
    expect(trackNumberOf(createSong({ path: '/music/01 - 晴天.mp3' }))).toBe(1)
    expect(trackNumberOf(createSong({ path: '/music/2_xxx.mp3' }))).toBe(2)
    expect(trackNumberOf(createSong({ path: '/music/10.xxx.mp3' }))).toBe(10)
    expect(trackNumberOf(createSong({ path: '/music/15、xxx.mp3' }))).toBe(15)
    expect(trackNumberOf(createSong({ path: '/music/  03 xxx.mp3' }))).toBe(3)
    expect(trackNumberOf(createSong({ path: 'C:\\music\\07 - a.mp3' }))).toBe(7)
  })

  it('无前缀/越界/零值时返回 null', () => {
    expect(trackNumberOf(createSong({ path: '/music/晴天.mp3' }))).toBeNull()
    expect(trackNumberOf(createSong({ path: '/music/1000 - x.mp3' }))).toBeNull()
    expect(trackNumberOf(createSong({ path: '/music/000 - x.mp3' }))).toBeNull()
    expect(trackNumberOf(createSong({ path: '/music/999 - x.mp3' }))).toBe(999)
  })
})

describe('底层比较器', () => {
  it('titleCompare 忽略大小写，同标题按路径回退', () => {
    const a = createSong({ title: 'abc', path: '/music/a.mp3' })
    const sameTitle = createSong({ title: 'ABC', path: '/music/a.mp3' })
    expect(titleCompare(a, sameTitle)).toBe(0)
    expect(
      titleCompare(createSong({ title: 'a', path: '/z' }), createSong({ title: 'b', path: '/a' }))
    ).toBeLessThan(0)
    expect(
      titleCompare(createSong({ title: 'x', path: '/b' }), createSong({ title: 'x', path: '/a' }))
    ).toBeGreaterThan(0)
  })

  it('albumCompare 忽略大小写', () => {
    const a = createSong({ album: 'ABC' })
    const b = createSong({ album: 'abc' })
    expect(albumCompare(a, b)).toBe(0)
  })

  it('trackCompare：双方都无曲目号回退标题比较；一方缺失排后', () => {
    const withNum = createSong({ title: 'B', track_number: 2, path: '/music/b.mp3' })
    const noNum = createSong({ title: 'A', path: '/music/a.mp3' })
    expect(trackCompare(withNum, noNum)).toBeLessThan(0)
    expect(trackCompare(noNum, withNum)).toBeGreaterThan(0)
    expect(trackCompare(noNum, createSong({ title: 'A', path: '/music/a.mp3' }))).toBe(0)
  })

  it('trackCompare：同曲目号再按标题比较', () => {
    const a = createSong({ title: 'A', track_number: 2, path: '/music/a.mp3' })
    const b = createSong({ title: 'B', track_number: 2, path: '/music/b.mp3' })
    expect(trackCompare(a, b)).toBeLessThan(0)
  })
})

describe('主排序 sortSongs —— 默认与标题', () => {
  const songs = [
    createSong({ title: 'C Song', path: '/music/c.mp3' }),
    createSong({ title: 'A Song', path: '/music/a.mp3' }),
    createSong({ title: 'B Song', path: '/music/b.mp3' }),
  ]

  it('default 保持原始顺序', () => {
    expect(sortSongs(songs, defaultState()).map((s) => s.path)).toEqual([
      '/music/c.mp3',
      '/music/a.mp3',
      '/music/b.mp3',
    ])
  })

  it('标题升序/降序', () => {
    const asc = sortSongs(songs, { ...defaultState(), titleSort: 'title-asc' })
    expect(asc.map((s) => s.path)).toEqual(['/music/a.mp3', '/music/b.mp3', '/music/c.mp3'])
    const desc = sortSongs(songs, { ...defaultState(), titleSort: 'title-desc' })
    expect(desc.map((s) => s.path)).toEqual(['/music/c.mp3', '/music/b.mp3', '/music/a.mp3'])
  })

  it('缺失/空标题按空串处理，不抛错', () => {
    const mixed = [
      createSong({ title: undefined, path: '/music/1.mp3' }),
      createSong({ title: '', path: '/music/2.mp3' }),
      createSong({ title: 'b', path: '/music/3.mp3' }),
    ]
    const asc = sortSongs(mixed, { ...defaultState(), titleSort: 'title-asc' })
    expect(asc.map((s) => s.path)).toEqual(['/music/1.mp3', '/music/2.mp3', '/music/3.mp3'])
  })
})

describe('主排序 sortSongs —— 歌手', () => {
  const songs = [
    createSong({ artist: 'Artist C', album: 'Album C', path: '/music/c.mp3' }),
    createSong({ artist: 'Artist A', album: 'Album A', path: '/music/a.mp3' }),
    createSong({ artist: 'Artist B', album: 'Album B', path: '/music/b.mp3' }),
  ]

  it('歌手升序/降序', () => {
    const asc = sortSongs(songs, { ...defaultState(), artistSort: 'artist-asc' })
    expect(asc.map((s) => s.path)).toEqual(['/music/a.mp3', '/music/b.mp3', '/music/c.mp3'])
    const desc = sortSongs(songs, { ...defaultState(), artistSort: 'artist-desc' })
    expect(desc.map((s) => s.path)).toEqual(['/music/c.mp3', '/music/b.mp3', '/music/a.mp3'])
  })

  it('同歌手先按专辑名、再按曲目号二级排序', () => {
    const sameArtist = [
      createSong({ artist: 'X', album: 'B', track_number: 2, path: '/music/2.mp3' }),
      createSong({ artist: 'X', album: 'B', track_number: 1, path: '/music/1.mp3' }),
      createSong({ artist: 'X', album: 'A', path: '/music/3.mp3' }),
    ]
    const asc = sortSongs(sameArtist, { ...defaultState(), artistSort: 'artist-asc' })
    expect(asc.map((s) => s.path)).toEqual(['/music/3.mp3', '/music/1.mp3', '/music/2.mp3'])
  })
})

describe('主排序 sortSongs —— 专辑', () => {
  const songs = [
    createSong({ album: 'Album C', path: '/music/c.mp3' }),
    createSong({ album: 'Album A', path: '/music/a.mp3' }),
    createSong({ album: 'Album B', path: '/music/b.mp3' }),
  ]

  it('专辑升序/降序', () => {
    const asc = sortSongs(songs, { ...defaultState(), albumSort: 'album-asc' })
    expect(asc.map((s) => s.path)).toEqual(['/music/a.mp3', '/music/b.mp3', '/music/c.mp3'])
    const desc = sortSongs(songs, { ...defaultState(), albumSort: 'album-desc' })
    expect(desc.map((s) => s.path)).toEqual(['/music/c.mp3', '/music/b.mp3', '/music/a.mp3'])
  })

  it('同专辑按曲目号二级排序', () => {
    const sameAlbum = [
      createSong({ album: 'B', track_number: 3, path: '/music/3.mp3' }),
      createSong({ album: 'B', path: '/music/no-track.mp3' }),
      createSong({ album: 'B', track_number: 1, path: '/music/2.mp3' }),
    ]
    const asc = sortSongs(sameAlbum, { ...defaultState(), albumSort: 'album-asc' })
    expect(asc.map((s) => s.path)).toEqual(['/music/2.mp3', '/music/3.mp3', '/music/no-track.mp3'])
  })
})

describe('主排序 sortSongs —— 播放次数', () => {
  const songs = [
    createSong({ path: '/music/1.mp3', title: 'Song A' }),
    createSong({ path: '/music/2.mp3', title: 'Song B' }),
    createSong({ path: '/music/3.mp3', title: 'Song C' }),
  ]
  const counts = new Map([
    ['/music/1.mp3', 2],
    ['/music/2.mp3', 9],
    ['/music/3.mp3', 0],
  ])

  it('次数降序/升序，缺记录按 0 处理', () => {
    const desc = sortSongs(
      songs,
      { ...defaultState(), playCountSort: 'count-desc' },
      undefined,
      counts
    )
    expect(desc.map((s) => s.path)).toEqual(['/music/2.mp3', '/music/1.mp3', '/music/3.mp3'])
    const asc = sortSongs(
      songs,
      { ...defaultState(), playCountSort: 'count-asc' },
      undefined,
      counts
    )
    expect(asc.map((s) => s.path)).toEqual(['/music/3.mp3', '/music/1.mp3', '/music/2.mp3'])
  })

  it('次数相同回退到标题比较', () => {
    const tied = [
      createSong({ path: '/music/b.mp3', title: 'B' }),
      createSong({ path: '/music/a.mp3', title: 'A' }),
    ]
    const tiedCounts = new Map([
      ['/music/b.mp3', 5],
      ['/music/a.mp3', 5],
    ])
    const desc = sortSongs(
      tied,
      { ...defaultState(), playCountSort: 'count-desc' },
      undefined,
      tiedCounts
    )
    expect(desc.map((s) => s.path)).toEqual(['/music/a.mp3', '/music/b.mp3'])
  })
})

describe('主排序 sortSongs —— 时长', () => {
  const songs = [
    createSong({ path: '/music/a.mp3', duration: 240, title: 'A' }),
    createSong({ path: '/music/b.mp3', duration: 120, title: 'B' }),
    createSong({ path: '/music/c.mp3', duration: 180, title: 'C' }),
  ]

  it('时长短到长 / 长到短', () => {
    const asc = sortSongs(songs, { ...defaultState(), durationSort: 'duration-asc' })
    expect(asc.map((s) => s.path)).toEqual(['/music/b.mp3', '/music/c.mp3', '/music/a.mp3'])
    const desc = sortSongs(songs, { ...defaultState(), durationSort: 'duration-desc' })
    expect(desc.map((s) => s.path)).toEqual(['/music/a.mp3', '/music/c.mp3', '/music/b.mp3'])
  })

  it('缺失时长按 0 处理，同长度回退标题', () => {
    const mixed = [
      createSong({ path: '/music/1.mp3', title: 'B' }),
      createSong({ path: '/music/2.mp3', title: 'A' }),
    ]
    const asc = sortSongs(mixed, { ...defaultState(), durationSort: 'duration-asc' })
    expect(asc.map((s) => s.path)).toEqual(['/music/2.mp3', '/music/1.mp3'])
  })
})

describe('主排序 sortSongs —— 喜欢与稳定排序', () => {
  const songs = [
    createSong({ path: '/music/1.mp3', title: '1' }),
    createSong({ path: '/music/2.mp3', title: '2' }),
    createSong({ path: '/music/3.mp3', title: '3' }),
  ]
  const liked = new Set(['/music/2.mp3'])

  it('liked-first 把喜欢的排前，unliked-first 把未喜欢的排前', () => {
    const first = sortSongs(songs, { ...defaultState(), likeSort: 'liked-first' }, liked)
    expect(first.map((s) => s.path)).toEqual(['/music/2.mp3', '/music/1.mp3', '/music/3.mp3'])
    const unliked = sortSongs(songs, { ...defaultState(), likeSort: 'unliked-first' }, liked)
    expect(unliked.map((s) => s.path)).toEqual(['/music/1.mp3', '/music/3.mp3', '/music/2.mp3'])
  })

  it('喜欢排序同组内保持原始相对顺序（稳定排序）', () => {
    const manyLiked = new Set(['/music/1.mp3', '/music/3.mp3'])
    const result = sortSongs(songs, { ...defaultState(), likeSort: 'liked-first' }, manyLiked)
    expect(result.map((s) => s.path)).toEqual(['/music/1.mp3', '/music/3.mp3', '/music/2.mp3'])
  })

  it('likedPaths / playCounts 传 null 时不参与排序', () => {
    expect(sortSongs(songs, defaultState(), null, null).map((s) => s.path)).toEqual([
      '/music/1.mp3',
      '/music/2.mp3',
      '/music/3.mp3',
    ])
  })

  it('不修改入参数组', () => {
    const before = songs.map((s) => s.path)
    sortSongs(songs, { ...defaultState(), titleSort: 'title-desc' })
    expect(songs.map((s) => s.path)).toEqual(before)
  })
})
