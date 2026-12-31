import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useEntityNavStore } from '../../stores/entityNavStore'
import type { BrowseMode, Song } from '../../types'
import { useAlbumsBrowse } from '../useAlbumsBrowse'

// 本文件验证浏览/导航派生，不验证拼音词典加载时序；词典后台加载完成会触发
// usePinyinEngine 订阅更新，在后续用例里形成 act 警告，这里隔离加载入口。
vi.mock('../../utils/pinyinMatch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/pinyinMatch')>()
  return { ...actual, loadPinyinEngine: vi.fn().mockResolvedValue(undefined) }
})

function makeSong(
  id: string,
  title: string,
  artist: string,
  album: string,
  path: string,
  duration = 180
): Song {
  return { id, title, artist, album, duration, path, created_at: '2026-01-01T00:00:00Z' }
}

const SONGS: Song[] = [
  makeSong('1', '晴天', '周杰伦', '叶惠美', '/music/1.mp3', 269),
  makeSong('2', '稻香', '周杰伦', '魔杰座', '/music/2.mp3', 223),
  makeSong('3', '以父之名', '周杰伦', '叶惠美', '/music/3.mp3', 342),
  makeSong('4', '倒数', '邓紫棋', '倒数', '/music/4.mp3', 210),
]

function setup(mode: BrowseMode = 'artists') {
  const closeMenus = vi.fn()
  const { result } = renderHook(() => useAlbumsBrowse({ mode, onCloseMenus: closeMenus }))
  return { result, closeMenus }
}

describe('useAlbumsBrowse 初始派生', () => {
  beforeEach(() => {
    sessionStorage.clear()
    useLibraryStore.setState({
      songs: SONGS,
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      artistCovers: {},
      isLoading: false,
      error: null,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
  })

  it('按传入的固定模式派生 2 位歌手 / 3 张专辑', () => {
    const artists = setup('artists')
    expect(artists.result.current.mode).toBe('artists')
    expect(artists.result.current.artists.length).toBe(2)
    expect(artists.result.current.albums.length).toBe(3)
    expect(artists.result.current.sortedArtists.map((a) => a.name)).toEqual(['周杰伦', '邓紫棋'])

    const albums = setup('albums')
    expect(albums.result.current.mode).toBe('albums')
  })

  it('当前播放歌曲点亮对应专辑与歌手卡片', () => {
    usePlayerStore.setState({ currentSong: SONGS[0], isPlaying: true })
    const { result } = setup()
    expect(result.current.currentAlbumKey).toBeTruthy()
    expect(result.current.currentArtistKeys).toContain('周杰伦')
  })
})

describe('useAlbumsBrowse 选择与导航', () => {
  beforeEach(() => {
    sessionStorage.clear()
    useEntityNavStore.setState({
      request: null,
      browseDetailOrigin: { albums: null, artists: null },
    })
    useLibraryStore.setState({
      songs: SONGS,
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      artistCovers: {},
      isLoading: false,
      error: null,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
  })

  it('打开专辑 / 歌手后选中键命中对应实体', () => {
    const { result } = setup()
    const album = result.current.albums[0]
    const artist = result.current.artists[0]

    act(() => result.current.handleOpenAlbum(album))
    expect(result.current.selectedAlbumKey).toBe(album.key)
    expect(result.current.selectedAlbum?.key).toBe(album.key)

    act(() => result.current.handleOpenArtist(artist))
    expect(result.current.selectedArtistKey).toBe(artist.key)
    expect(result.current.selectedArtist?.key).toBe(artist.key)
  })

  it('专辑视图消费 browse 请求：按歌手筛选、清空专辑搜索词并关闭菜单', () => {
    const { result, closeMenus } = setup('albums')
    const artist = result.current.artists.find((a) => a.name === '周杰伦')!
    act(() => result.current.setAlbumSearchInput('稻香'))
    act(() => {
      useEntityNavStore.getState().navigate({
        type: 'browse',
        mode: 'albums',
        artistKey: artist.key,
      })
    })

    expect(result.current.artistAlbumFilterKey).toBe(artist.key)
    expect(result.current.albumSearchInput).toBe('')
    expect(result.current.albumCandidates.every((a) => a.artist === '周杰伦')).toBe(true)
    expect(closeMenus).toHaveBeenCalled()
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('歌手视图不消费专辑 / 歌手详情请求，目标视图消费后打开详情', () => {
    const artists = setup('artists')
    const albums = setup('albums')
    const targetAlbum = albums.result.current.albums[0]

    act(() => {
      useEntityNavStore.getState().navigate({ type: 'album', key: targetAlbum.key })
    })

    expect(artists.result.current.selectedAlbumKey).toBeNull()
    expect(albums.result.current.selectedAlbum?.key).toBe(targetAlbum.key)
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('专辑视图只认领 album 请求，歌手请求留给歌手视图', () => {
    const albums = setup('albums')
    const artists = setup('artists')
    const targetArtist = artists.result.current.artists[0]

    act(() => {
      useEntityNavStore.getState().navigate({ type: 'artist', key: targetArtist.key })
    })

    expect(albums.result.current.selectedArtistKey).toBeNull()
    expect(artists.result.current.selectedArtist?.key).toBe(targetArtist.key)
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('从歌手详情「N 张专辑」发起切到专辑视图并带筛选的跨视图请求', () => {
    const { result, closeMenus } = setup('artists')
    const artist = result.current.artists.find((a) => a.name === '周杰伦')!
    act(() => result.current.setAlbumSearchInput('稻香'))
    act(() => result.current.handleOpenArtistAlbums(artist))

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'browse',
      mode: 'albums',
      artistKey: artist.key,
    })
    expect(closeMenus).toHaveBeenCalled()
    expect(result.current.mode).toBe('artists')
  })

  it('专辑详情点击歌手名发起 artist 详情请求，不直接改本视图状态', () => {
    const { result, closeMenus } = setup('albums')
    const album = result.current.albums[0]
    act(() => result.current.handleOpenAlbum(album))
    act(() => result.current.handleOpenArtistByKey('周杰伦'))

    expect(useEntityNavStore.getState().request).toEqual({ type: 'artist', key: '周杰伦' })
    expect(result.current.selectedAlbumKey).toBe(album.key)
    expect(result.current.selectedArtistKey).toBeNull()
    expect(closeMenus).toHaveBeenCalled()
  })

  it('清除歌手筛选回到全部专辑', () => {
    const { result } = setup('albums')
    const artist = result.current.artists[0]
    act(() => {
      useEntityNavStore.getState().navigate({
        type: 'browse',
        mode: 'albums',
        artistKey: artist.key,
      })
    })
    expect(result.current.artistAlbumFilterKey).toBe(artist.key)
    act(() => result.current.setArtistAlbumFilterKey(null))
    expect(result.current.albumFilterArtist).toBeNull()
  })

  it('回到根列表会关闭详情并清除歌手筛选，保留搜索与排序', () => {
    const { result } = setup('albums')
    const album = result.current.albums[0]
    const artist = result.current.artists[0]
    act(() => {
      useEntityNavStore.getState().navigate({
        type: 'browse',
        mode: 'albums',
        artistKey: artist.key,
      })
    })
    act(() => result.current.handleOpenAlbum(album))
    act(() => result.current.setAlbumSearchInput('晴天'))
    act(() => result.current.handleResetToRoot())

    expect(result.current.selectedAlbumKey).toBeNull()
    expect(result.current.artistAlbumFilterKey).toBeNull()
    expect(result.current.albumSearchInput).toBe('晴天')
  })

  it('详情关闭后清空选中键与定位请求', () => {
    const { result } = setup()
    const album = result.current.albums[0]
    act(() => result.current.handleOpenAlbum(album))
    act(() => result.current.closeDetail())
    expect(result.current.selectedAlbumKey).toBeNull()
    expect(result.current.selectedArtistKey).toBeNull()
    expect(result.current.locateRequest).toBeNull()
  })
})
