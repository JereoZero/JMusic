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
    expect(btn.querySelectorAll('.eq-bar')).toHaveLength(0)
    expect(btn.querySelector('.lucide-locate-fixed')).not.toBeNull()
    expect(screen.getByRole('tooltip')).toHaveTextContent('当前没有正在播放的歌曲')
    fireEvent.click(btn)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('无当前歌曲时即使处于播放态也保持禁用与定位图标', () => {
    usePlayerStore.setState({ currentSong: null, isPlaying: true })
    render(<NowPlayingButton onClick={vi.fn()} />)
    const btn = screen.getByRole('button', { name: '正在播放' })
    expect(btn).toBeDisabled()
    expect(btn.querySelectorAll('.eq-bar')).toHaveLength(0)
    expect(btn.querySelector('.lucide-locate-fixed')).not.toBeNull()
  })

  it('播放中在左侧显示动态柱状图标，暂停后恢复定位图标且按钮尺寸不变', () => {
    act(() => {
      usePlayerStore.setState({ currentSong: SONG, isPlaying: true })
    })
    const onClick = vi.fn()
    const { rerender } = render(<NowPlayingButton onClick={onClick} />)
    const playingBtn = screen.getByRole('button', { name: '正在播放' })
    const icon = playingBtn.querySelector('[data-now-playing-icon="true"]')
    expect(icon).not.toBeNull()
    expect(playingBtn.firstElementChild).toBe(icon)
    expect(icon?.querySelectorAll('.eq-bar')).toHaveLength(3)
    expect(icon?.querySelector('.lucide-locate-fixed')).toBeNull()
    expect(playingBtn.querySelectorAll('.eq-bar')).toHaveLength(3)
    const playingClass = playingBtn.className

    act(() => {
      usePlayerStore.setState({ isPlaying: false })
    })
    rerender(<NowPlayingButton onClick={onClick} />)
    const pausedBtn = screen.getByRole('button', { name: '正在播放' })
    expect(pausedBtn.className).toBe(playingClass)
    expect(pausedBtn.querySelectorAll('.eq-bar')).toHaveLength(0)
    expect(
      pausedBtn.querySelector('[data-now-playing-icon="true"] .lucide-locate-fixed')
    ).not.toBeNull()
  })

  it('compact 仅图标模式按播放态只切换左侧图标并保持固定尺寸', () => {
    act(() => {
      usePlayerStore.setState({ currentSong: SONG, isPlaying: true })
    })
    const { rerender } = render(<NowPlayingButton onClick={vi.fn()} compact />)
    const playingBtn = screen.getByRole('button', { name: '正在播放' })
    expect(playingBtn.className).toContain('w-9 h-9')
    expect(playingBtn.textContent).toBe('')
    const icon = playingBtn.querySelector('[data-now-playing-icon="true"]')
    expect(icon?.querySelectorAll('.eq-bar')).toHaveLength(3)
    expect(playingBtn.querySelector('.lucide-locate-fixed')).toBeNull()
    const playingClass = playingBtn.className

    act(() => {
      usePlayerStore.setState({ isPlaying: false })
    })
    rerender(<NowPlayingButton onClick={vi.fn()} compact />)
    const pausedBtn = screen.getByRole('button', { name: '正在播放' })
    expect(pausedBtn.className).toBe(playingClass)
    expect(pausedBtn.querySelectorAll('.eq-bar')).toHaveLength(0)
    expect(pausedBtn.querySelector('.lucide-locate-fixed')).not.toBeNull()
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
      const bg = btn.querySelector('.now-playing-button-bg') as HTMLElement | null
      expect(btn.className).toContain('now-playing-button')
      expect(btn.className).toContain('hover-pill')
      expect(bg?.className).toContain('hover-pill-bg')
      expect(bg?.style.backgroundColor).toMatch(/rgb\(26, 43, 60\)|#1a2b3c/i)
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
      const bg = btn.querySelector('.now-playing-button-bg') as HTMLElement | null
      expect(btn.className).toContain('now-playing-button')
      expect(btn.style.backgroundColor).toBe('')
      expect(bg?.style.backgroundColor).toBe('')

      act(() => {
        useBackgroundStore.setState({ mode: 'plane-1', glass: true })
      })
      expect(btn.style.backgroundColor).toBe('')
      expect(bg?.style.backgroundColor).toBe('')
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
