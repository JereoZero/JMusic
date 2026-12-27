import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '../../test/utils'
import LyricsView from '../LyricsView'
import { useCoverStore } from '../../stores/coverStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { __resetAlbumSurfaceChannelForTests } from '../../hooks/albumSurfaceChannel'
import { loadLyricSource, resetLyricsCacheForTests } from '../../utils/lyricsCache'
import { resetParsedLyricsCacheForTests } from '../../utils/lyricsParser'
import type { Song } from '../../types'

const { mockSong, paneRenderState } = vi.hoisted(() => ({
  paneRenderState: { count: 0 },
  mockSong: {
    id: '1',
    title: 'Test Song',
    artist: 'Test Artist',
    album: 'Test Album',
    duration: 180,
    path: '/test/song.mp3',
    created_at: '2024-01-01T00:00:00Z',
  } as Song,
}))

vi.mock('../../stores/playerStore', () => {
  const storeState = {
    currentSong: mockSong,
    currentTime: 0,
    isPlaying: true,
    seek: vi.fn(),
    togglePlay: vi.fn(),
  }
  const usePlayerStore = Object.assign(
    vi.fn((selector?: (s: typeof storeState) => unknown) => {
      return selector ? selector(storeState) : storeState
    }),
    {
      subscribe: vi.fn(() => vi.fn()),
      getState: () => storeState,
      setState: vi.fn(),
    }
  )
  return { usePlayerStore }
})

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
}))

vi.mock('../../api', () => ({
  default: {
    getLyrics: () =>
      Promise.resolve({
        type: 'embedded' as const,
        content: `[00:00.00]这是第一句歌词
[00:05.00]这是第二句歌词`,
      }),
  },
}))

// 用 memo 包裹的替身模拟真实 LyricsPane 的 memo 边界，记录歌词面板自身实际 render 次数
vi.mock('../../components/player/LyricsPane', async () => {
  const React = await import('react')
  return {
    default: React.memo(function MockLyricsPane(props: { isLoading: boolean }) {
      paneRenderState.count += 1
      return React.createElement('div', {
        'data-testid': 'mock-lyrics-pane',
        'data-loading': String(props.isLoading),
      })
    }),
  }
})

describe('LyricsView 歌词面板颜色渲染隔离', () => {
  beforeEach(() => {
    paneRenderState.count = 0
    resetLyricsCacheForTests()
    resetParsedLyricsCacheForTests()
    __resetAlbumSurfaceChannelForTests()
  })

  it('专辑色 1s 平滑过渡期间只重绘外层背景，LyricsPane 不跟随逐帧重渲染', async () => {
    await loadLyricSource(mockSong.path)
    const prevState = useCoverStore.getState()
    const prevColors = prevState.colors
    const prevBackgroundMode = useBackgroundStore.getState().mode
    act(() => {
      useBackgroundStore.setState({ mode: 'plane-1' })
      useCoverStore.setState({
        path: mockSong.path,
        colorsPath: mockSong.path,
        colors: { ...prevColors, lyrics: '#1f5f8b' },
      })
    })
    try {
      render(<LyricsView onClose={vi.fn()} />)
      await waitFor(() =>
        expect(screen.getByTestId('mock-lyrics-pane')).toHaveAttribute('data-loading', 'false')
      )
      const initialPaneRenders = paneRenderState.count
      expect(initialPaneRenders).toBeGreaterThan(0)

      const bg = document.querySelector('[data-lyrics-background="solid"]') as HTMLElement
      const initialBg = bg.style.backgroundColor

      act(() => {
        useCoverStore.setState({
          path: mockSong.path,
          colorsPath: mockSong.path,
          colors: { ...prevColors, lyrics: '#8b3a1f' },
        })
      })

      // 过渡开始后外层背景出现中间插值色；歌词面板 props 保持稳定、颜色改由根节点 CSS 变量承接，
      // 因此既不跟随 25fps 平滑插值，也不因目标色切换而重复 render。
      await waitFor(() => {
        const nextBg = (document.querySelector('[data-lyrics-background="solid"]') as HTMLElement)
          .style.backgroundColor
        expect(nextBg).not.toBe(initialBg)
      })
      expect(paneRenderState.count).toBe(initialPaneRenders)
    } finally {
      act(() => {
        useBackgroundStore.setState({ mode: prevBackgroundMode })
        useCoverStore.setState({
          colors: prevColors,
          path: prevState.path,
          colorsPath: prevState.colorsPath,
        })
      })
    }
  })
})
