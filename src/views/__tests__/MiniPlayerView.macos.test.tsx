import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import MiniPlayerView from '../MiniPlayerView'
import { usePlayerStore } from '../../stores/playerStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { useMiniLyricsStore } from '../../stores/miniLyricsStore'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../../stores/playQueueStore'
import type { Song } from '../../types'

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ minimize: vi.fn() }),
}))

vi.mock('../../utils/miniContextMenu', () => ({
  showMiniSongMenu: vi.fn(),
}))

vi.mock('../../utils/platform', () => ({
  isMacOS: true,
  isWindows: false,
}))

vi.mock('../../utils/miniControlBlur', () => ({
  getCachedMiniControlBlur: () => 'data:image/png;base64,AAAA',
  preblurMiniControlCover: vi.fn(),
}))

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: 'AAAA', isLoading: false, isSettled: true }),
  useRetainedSongCover: () => ({ cover: 'AAAA', isLoading: false, isSettled: true }),
  prefetchCovers: vi.fn(),
}))

vi.mock('../../hooks/useCurrentLyricLine', () => ({
  useCurrentLyricWindow: () => ({ lines: [], activeIndex: -1, hasLyrics: false }),
}))

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('MiniPlayerView macOS 台前调度失焦保护', () => {
  let hasFocusSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    hasFocusSpy = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    usePlayerStore.setState({ currentSong: SONG, isPlaying: true, currentTime: 0, duration: 200 })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    usePlayQueueStore.setState({ queue: [], originalQueue: [], currentIndex: -1 })
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })
    useMiniLyricsStore.setState({ open: false })
    useMiniQueueStore.setState({ open: false })
  })

  afterEach(() => {
    hasFocusSpy.mockRestore()
  })

  it('窗口失焦后暂停 hover，重新获得焦点后恢复就近模糊响应', () => {
    render(<MiniPlayerView onExit={() => {}} />)
    const root = document.querySelector('[data-mini-player-root]') as HTMLElement
    const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
    const pauseBtn = screen.getByRole('button', { name: '暂停' })
    const blurLayer = () =>
      document.querySelector('[data-mini-control-blur="pause"]') as HTMLElement

    vi.spyOn(pauseBtn, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 44,
      height: 44,
      right: 44,
      bottom: 44,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)

    fireEvent.mouseMove(frame, { clientX: 22, clientY: 22 })
    expect(blurLayer().className).toContain('opacity-100')

    hasFocusSpy.mockReturnValue(false)
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(root).toHaveAttribute('data-mini-hover-paused', 'true')
    expect(blurLayer().className).toContain('opacity-0')

    // 失焦期间即使仍收到 mousemove（台前调度侧边缩略图），也不重新亮起
    fireEvent.mouseMove(frame, { clientX: 22, clientY: 22 })
    expect(blurLayer().className).toContain('opacity-0')

    hasFocusSpy.mockReturnValue(true)
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(root).not.toHaveAttribute('data-mini-hover-paused')
    fireEvent.mouseMove(frame, { clientX: 22, clientY: 22 })
    expect(blurLayer().className).toContain('opacity-100')
  })

  it('悬停提示同时展示双击返回与滚轮调整进度条，并向左借回交通灯留白保证最小宽度可见', () => {
    vi.useFakeTimers()
    try {
      render(<MiniPlayerView onExit={() => {}} />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      fireEvent.mouseEnter(frame)
      act(() => {
        vi.advanceTimersByTime(2500)
      })
      const hint = document.querySelector('[data-mini-exit-hint]') as HTMLElement
      expect(hint).not.toBeNull()
      expect(hint).toHaveTextContent('双击返回滚轮调整进度条')
      expect(hint).toHaveClass('-ml-20')
      expect(hint).toHaveClass('whitespace-nowrap')
    } finally {
      vi.useRealTimers()
    }
  })

  it('窗口失焦后鼠标进入专辑框不再触发悬停提示', () => {
    vi.useFakeTimers()
    try {
      render(<MiniPlayerView onExit={() => {}} />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      hasFocusSpy.mockReturnValue(false)
      act(() => {
        window.dispatchEvent(new Event('blur'))
      })
      fireEvent.mouseEnter(frame)
      act(() => {
        vi.advanceTimersByTime(10_000)
      })
      expect(screen.queryByText('双击返回')).not.toBeInTheDocument()
      expect(screen.queryByText('滚轮调整进度条')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
