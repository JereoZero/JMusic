import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import NowPlayingButton from '../NowPlayingButton'
import { usePlayerStore } from '../../stores/playerStore'
import { useCoverStore } from '../../stores/coverStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../../stores/playQueueStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { __resetAlbumSurfaceChannelForTests } from '../../hooks/albumSurfaceChannel'
import { artistKeyOfName } from '../../utils/artists'
import type { Song } from '../../types'

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 240,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('NowPlayingButton', () => {
  beforeEach(() => {
    __resetAlbumSurfaceChannelForTests()
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    usePlayQueueStore.setState({ queueSource: 'local', queueSourceKey: null })
    usePlayerSettingsStore.setState({
      settings: { ...usePlayerSettingsStore.getState().settings, playMode: 'list' },
    })
    useLibraryStore.setState({ songs: [SONG] })
    usePlaylistStore.setState({
      playlists: [{ id: 'p1', name: '歌单2', song_count: 1, cover_path: null }],
    })
    useEntityNavStore.setState({ request: null })
  })

  it('没有正在播放歌曲时禁用并保留悬停提示', () => {
    const onClick = vi.fn()
    render(<NowPlayingButton onClick={onClick} />)
    const btn = screen.getByRole('button', { name: '正在播放' })
    expect(btn).toBeDisabled()
    expect(screen.getByRole('tooltip')).toHaveTextContent('当前没有正在播放的歌曲')
    fireEvent.click(btn)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('平面主题下按钮底色跟随底边栏的专辑色深度', () => {
    const prevColors = useCoverStore.getState().colors
    const prevMode = useBackgroundStore.getState().mode
    const prevGlass = useBackgroundStore.getState().glass
    act(() => {
      useBackgroundStore.setState({ mode: 'plane-1', glass: false })
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#1a2b3c' } })
    })
    try {
      usePlayerStore.setState({ currentSong: SONG, isPlaying: true })
      render(<NowPlayingButton onClick={vi.fn()} />)
      const btn = screen.getByRole('button', { name: '正在播放' })
      expect(btn.className).toContain('now-playing-button')
      expect(btn.style.backgroundColor).toMatch(/rgb\(26, 43, 60\)|#1a2b3c/i)
    } finally {
      act(() => {
        useBackgroundStore.setState({ mode: prevMode, glass: prevGlass })
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('渐变 / 模糊 / 玻璃主题交给统一主题表面，不再写死平面底栏色', () => {
    const prevColors = useCoverStore.getState().colors
    const prevMode = useBackgroundStore.getState().mode
    const prevGlass = useBackgroundStore.getState().glass
    act(() => {
      useBackgroundStore.setState({ mode: 'blur-2', glass: false })
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#1a2b3c' } })
    })
    try {
      usePlayerStore.setState({ currentSong: SONG, isPlaying: true })
      render(<NowPlayingButton onClick={vi.fn()} />)
      const btn = screen.getByRole('button', { name: '正在播放' })
      expect(btn.className).toContain('now-playing-button')
      expect(btn.style.backgroundColor).toBe('')

      act(() => {
        useBackgroundStore.setState({ mode: 'plane-1', glass: true })
      })
      expect(btn.style.backgroundColor).toBe('')
    } finally {
      act(() => {
        useBackgroundStore.setState({ mode: prevMode, glass: prevGlass })
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('有正在播放歌曲时悬停提示播放来源与模式，停留后追加右键跳转', () => {
    usePlayerStore.setState({ currentSong: SONG, isPlaying: true })
    usePlayQueueStore.setState({ queueSource: 'playlist', queueSourceKey: 'p1' })
    usePlayerSettingsStore.setState({
      settings: { ...usePlayerSettingsStore.getState().settings, playMode: 'shuffle' },
    })
    vi.useFakeTimers()
    const onClick = vi.fn()
    render(<NowPlayingButton onClick={onClick} />)
    const btn = screen.getByRole('button', { name: '正在播放' })
    expect(btn).toBeEnabled()
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent('正在播放 歌单 歌单2（随机播放）')
    expect(tooltip).not.toHaveTextContent('右键跳转')

    fireEvent.mouseEnter(btn.parentElement as HTMLElement)
    // 统一时序：悬停 350ms 后主提示出现，再停留 600ms 追加第二行
    act(() => {
      vi.advanceTimersByTime(350)
    })
    expect(tooltip).toHaveTextContent('正在播放 歌单 歌单2（随机播放）')
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(tooltip).toHaveTextContent('右键跳转')

    fireEvent.click(btn)
    expect(onClick).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('右键跳转到发起播放的来源界面并请求锁定当前歌曲', () => {
    usePlayerStore.setState({ currentSong: SONG, isPlaying: true })
    usePlayQueueStore.setState({
      queueSource: 'artist',
      queueSourceKey: artistKeyOfName('周杰伦'),
    })
    render(<NowPlayingButton onClick={vi.fn()} />)
    const btn = screen.getByRole('button', { name: '正在播放' })
    fireEvent.contextMenu(btn)
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: artistKeyOfName('周杰伦'),
      locateCurrent: true,
    })
  })
})
