import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import type { Song } from '../../types'
import { useAlbumsBrowse } from '../useAlbumsBrowse'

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

function setup() {
  const closeMenus = vi.fn()
  const { result } = renderHook(() => useAlbumsBrowse({ onCloseMenus: closeMenus }))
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

  it('默认落在歌手模式，派生 3 位歌手 / 3 张专辑', () => {
    const { result } = setup()
    expect(result.current.mode).toBe('artists')
    expect(result.current.artists.length).toBe(2)
    expect(result.current.albums.length).toBe(3)
    expect(result.current.sortedArtists.map((a) => a.name)).toEqual(['周杰伦', '邓紫棋'])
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

  it('切换到专辑模式时清除歌手筛选并关闭菜单', () => {
    const { result, closeMenus } = setup()
    act(() => result.current.handleModeChange('albums'))
    expect(result.current.mode).toBe('albums')
    expect(result.current.artistAlbumFilterKey).toBeNull()
    expect(closeMenus).toHaveBeenCalledTimes(1)
  })

  it('从歌手详情「N 张专辑」进入专辑网格并按该歌手筛选、清空专辑搜索词', () => {
    const { result } = setup()
    const artist = result.current.artists.find((a) => a.name === '周杰伦')!
    act(() => result.current.setAlbumSearchInput('稻香'))
    act(() => result.current.handleOpenArtistAlbums(artist))
    expect(result.current.mode).toBe('albums')
    expect(result.current.artistAlbumFilterKey).toBe(artist.key)
    expect(result.current.albumSearchInput).toBe('')
    expect(result.current.albumCandidates.every((a) => a.artist === '周杰伦')).toBe(true)
  })

  it('清除歌手筛选回到全部专辑', () => {
    const { result } = setup()
    const artist = result.current.artists[0]
    act(() => result.current.handleOpenArtistAlbums(artist))
    expect(result.current.artistAlbumFilterKey).toBe(artist.key)
    act(() => result.current.setArtistAlbumFilterKey(null))
    expect(result.current.albumFilterArtist).toBeNull()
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
