import { describe, it, expect, vi, beforeEach } from 'vitest'
import { memo, type ComponentProps } from 'react'
import { render, waitFor, act } from '../../test/utils'
import LyricsView from '../LyricsView'
import { useCoverStore, NULL_COLORS } from '../../stores/coverStore'
import { __resetAlbumSurfaceChannelForTests } from '../../hooks/albumSurfaceChannel'
import { resetLyricsCacheForTests } from '../../utils/lyricsCache'
import { resetParsedLyricsCacheForTests } from '../../utils/lyricsParser'
import type { Song } from '../../types'

const { mockSong, mockLyricsContent, paneRenderSpy } = vi.hoisted(() => {
  const song = {
    id: '1',
    title: 'Test Song',
    artist: 'Test Artist',
    album: 'Test Album',
    duration: 180,
    path: '/test/song.mp3',
    created_at: '2024-01-01T00:00:00Z',
  } as Song
  const content = Array.from({ length: 120 }, (_, index) => {
    const minutes = String(Math.floor(index / 60)).padStart(2, '0')
    const seconds = String(index % 60).padStart(2, '0')
    return `[${minutes}:${seconds}.00]第 ${index + 1} 句歌词`
  }).join('\n')
  return { mockSong: song, mockLyricsContent: content, paneRenderSpy: vi.fn() }
})

vi.mock('../../stores/playerStore', () => {
  const storeState = {
    currentSong: mockSong,
    currentTime: 0,
    isPlaying: true,
    duration: 180,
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
        content: mockLyricsContent,
      }),
  },
}))

vi.mock('../../components/player/LyricsPane', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../components/player/LyricsPane')>()
  const RealLyricsPane = actual.default
  const TrackedLyricsPane = memo(function TrackedLyricsPane(
    props: ComponentProps<typeof RealLyricsPane>
  ) {
    paneRenderSpy()
    return <RealLyricsPane {...props} />
  })
  TrackedLyricsPane.displayName = 'TrackedLyricsPane'
  return { ...actual, default: TrackedLyricsPane }
})

const INITIAL_LYRICS_COLOR = '#1f5f8b'
const NEXT_LYRICS_COLOR = '#8b3a1f'

describe('LyricsView 配色过渡性能与 CSS 变量通道（S2-15）', () => {
  beforeEach(() => {
    resetLyricsCacheForTests()
    resetParsedLyricsCacheForTests()
    __resetAlbumSurfaceChannelForTests()
    useCoverStore.setState({
      path: mockSong.path,
      cover: null,
      xlargeCover: null,
      colors: { ...NULL_COLORS, lyrics: INITIAL_LYRICS_COLOR },
      colorsPath: mockSong.path,
      isLoading: false,
    })
  })

  it('歌词页根节点暴露可逐帧更新的歌词 CSS 变量', async () => {
    render(<LyricsView onClose={vi.fn()} />)
    await waitFor(() => expect(document.querySelectorAll('[data-line-index]')).toHaveLength(120), {
      timeout: 2000,
    })

    const root = document.querySelector('[data-lyrics-mode="normal"]') as HTMLElement
    expect(root).not.toBeNull()
    const firstAccent = root.style.getPropertyValue('--lyrics-accent')
    expect(firstAccent).not.toBe('')
    expect(root.style.getPropertyValue('--lyrics-accent-glow')).not.toBe('')
    expect(root.style.getPropertyValue('--lyrics-accent-text')).not.toBe('')
    expect(root.style.getPropertyValue('--lyrics-panel')).not.toBe('')

    act(() => {
      useCoverStore.setState((state) => ({
        ...state,
        colors: { ...state.colors, lyrics: NEXT_LYRICS_COLOR },
      }))
    })

    await waitFor(
      () => {
        expect(root.style.getPropertyValue('--lyrics-accent')).not.toBe(firstAccent)
      },
      { timeout: 1200 }
    )
  })

  it('约 1s 配色过渡期间不重复渲染整棵歌词行列表', async () => {
    render(<LyricsView onClose={vi.fn()} />)
    await waitFor(() => expect(document.querySelectorAll('[data-line-index]')).toHaveLength(120), {
      timeout: 2000,
    })
    // 等首帧歌词状态稳定后再记录基线渲染次数
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    const renderCountBefore = paneRenderSpy.mock.calls.length

    act(() => {
      useCoverStore.setState((state) => ({
        ...state,
        colors: { ...state.colors, lyrics: NEXT_LYRICS_COLOR },
      }))
    })
    // 覆盖约 1.05s 的完整颜色过渡周期；分段让每个采样帧的 React 更新有机会提交
    for (let i = 0; i < 24; i += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
    }

    expect(paneRenderSpy.mock.calls.length - renderCountBefore).toBe(0)
  })
})
