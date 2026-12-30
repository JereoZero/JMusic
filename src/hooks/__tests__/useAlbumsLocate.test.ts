import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import type { Song } from '../../types'
import { useAlbumsBrowse } from '../useAlbumsBrowse'
import { useAlbumsLocate } from '../useAlbumsLocate'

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
  makeSong('3', '倒数', '邓紫棋', '倒数', '/music/4.mp3', 210),
]

function setup() {
  const browse = renderHook(() => useAlbumsBrowse({ mode: 'artists', onCloseMenus: () => {} }))
  const locate = renderHook(() => useAlbumsLocate(browse.result.current))
  return { browse: browse.result, locate: locate.result }
}

describe('useAlbumsLocate 定位入口', () => {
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

  it('无当前播放歌曲时网格定位不产生高亮与定位请求', () => {
    const { locate, browse } = setup()
    act(() => locate.current.handleLocateCurrent())
    expect(locate.current.locatedKey).toBeNull()
    expect(browse.current.locateRequest).toBeNull()
  })

  it('歌手详情定位入口：当前歌曲归属可见歌手时写入定位请求', () => {
    usePlayerStore.setState({ currentSong: SONGS[0], isPlaying: true })
    const { locate, browse } = setup()
    act(() => locate.current.handleLocateArtistCurrent())
    expect(browse.current.locateRequest?.path).toBe(SONGS[0].path)
    expect(locate.current.locatedKey).toBeNull()
  })

  it('专辑详情定位入口：当前歌曲归属可见专辑时写入定位请求，无高亮', () => {
    usePlayerStore.setState({ currentSong: SONGS[0], isPlaying: true })
    const { locate, browse } = setup()
    act(() => locate.current.handleLocateAlbumCurrent())
    expect(browse.current.locateRequest?.path).toBe(SONGS[0].path)
    expect(locate.current.locatedKey).toBeNull()
  })
})
