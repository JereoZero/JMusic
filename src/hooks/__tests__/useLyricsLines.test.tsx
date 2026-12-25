import type { RefObject } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useLyricsLines } from '../useLyricsLines'
import { resetParsedLyricsCacheForTests } from '../../utils/lyricsParser'
import type { ImmersiveLyricsStyle } from '../../utils/lyricsStyle'

const lyricsCacheMock = vi.hoisted(() => {
  let revision = 0
  const listeners = new Set<() => void>()
  return {
    getCachedLyricSource: vi.fn(),
    loadLyricSource: vi.fn(),
    getLyricsRefreshRevision: vi.fn(() => revision),
    subscribeLyricsRefresh: vi.fn((listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }),
    __resetRevision: () => {
      revision = 0
      listeners.clear()
    },
    __refresh: () => {
      revision += 1
      listeners.forEach((listener) => listener())
    },
  }
})

const playerMock = vi.hoisted(() => {
  const state = { currentTime: 0 }
  const listeners = new Set<(snapshot: typeof state) => void>()
  const usePlayerStore = Object.assign(
    vi.fn((selector?: (snapshot: typeof state) => unknown) => (selector ? selector(state) : state)),
    {
      subscribe: vi.fn((listener: (snapshot: typeof state) => void) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      }),
      getState: () => state,
      setState: vi.fn(),
    }
  )
  return { state, listeners, usePlayerStore }
})

vi.mock('../../utils/lyricsCache', () => lyricsCacheMock)
vi.mock('../../stores/playerStore', () => ({ usePlayerStore: playerMock.usePlayerStore }))
vi.mock('../../stores/operationLogStore', () => ({
  useOperationLogStore: { getState: () => ({ log: vi.fn() }) },
}))

const SOURCE_A = {
  type: 'embedded' as const,
  content: '[00:00.00]A1\n[00:05.00]A2',
}
const SOURCE_B = {
  type: 'embedded' as const,
  content: '[00:00.00]B1\n[00:05.00]B2',
}

function styleRef(style: ImmersiveLyricsStyle): RefObject<ImmersiveLyricsStyle> {
  return { current: style }
}

function emitTime(time: number) {
  playerMock.state.currentTime = time
  playerMock.listeners.forEach((listener) => listener(playerMock.state))
}

describe('useLyricsLines 切歌淡出与失败/刷新清空复位（#229）', () => {
  beforeEach(() => {
    lyricsCacheMock.getCachedLyricSource.mockReset()
    lyricsCacheMock.loadLyricSource.mockReset()
    lyricsCacheMock.__resetRevision()
    resetParsedLyricsCacheForTests()
    playerMock.state.currentTime = 0
    playerMock.listeners.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    ['windows', 240],
    ['flat-fx', 180],
  ] as const)(
    '样式 %s：切歌淡出 %ims 期间旧歌词不再按新歌时间计算行号，淡出结束后新歌行号正确',
    async (style, fadeMs) => {
      lyricsCacheMock.getCachedLyricSource.mockImplementation((path: string) => {
        if (path === '/a.mp3') return SOURCE_A
        if (path === '/b.mp3') return SOURCE_B
        return undefined
      })
      const ref = styleRef(style)
      const { result, rerender } = renderHook(
        ({ songPath }) => useLyricsLines({ songPath, songTitle: songPath, immersiveStyleRef: ref }),
        { initialProps: { songPath: '/a.mp3' } }
      )

      await waitFor(() => expect(result.current.lyricLines).toHaveLength(2))
      await waitFor(() => expect(result.current.lineIndex).toBe(0))
      act(() => emitTime(5000))
      expect(result.current.lineIndex).toBe(1)

      // 切到 B 歌：旧歌词进入淡出，播放行/焦点立即清空
      rerender({ songPath: '/b.mp3' })
      expect(result.current.lyricsFading).toBe(true)
      expect(result.current.lyricLines[0].text).toBe('A1')
      expect(result.current.lineIndex).toBe(-1)

      // 新歌已经播放到第 2 句时间点，但旧歌词不能参与新歌行号计算
      act(() => emitTime(5000))
      await act(async () => {
        await Promise.resolve()
      })
      expect(result.current.lineIndex).toBe(-1)

      // 淡出结束后应用 B 歌词，并按当前播放时间落到 B2
      await waitFor(() => expect(result.current.lyricLines[0].text).toBe('B1'), {
        timeout: fadeMs + 1000,
      })
      await waitFor(() => expect(result.current.lineIndex).toBe(1))
      expect(result.current.lyricsFading).toBe(false)
    }
  )

  it('同一首歌刷新后无歌词：清空播放行与焦点锁定', async () => {
    lyricsCacheMock.getCachedLyricSource.mockReturnValue(SOURCE_A)
    const ref = styleRef('windows')
    const { result } = renderHook(() =>
      useLyricsLines({ songPath: '/a.mp3', songTitle: 'A', immersiveStyleRef: ref })
    )
    await waitFor(() => expect(result.current.lyricLines).toHaveLength(2))
    act(() => emitTime(5000))
    await waitFor(() => expect(result.current.lineIndex).toBe(1))

    act(() => {
      result.current.setFocusLocked(true)
      result.current.setFocusLineIndex(1)
    })
    expect(result.current.focusLocked).toBe(true)

    // 刷新后歌词被清空（无内容）：applyLyrics 空歌词路径必须同时复位行号与焦点
    lyricsCacheMock.getCachedLyricSource.mockReturnValue(null)
    act(() => lyricsCacheMock.__refresh())

    await waitFor(() => expect(result.current.lyricLines).toHaveLength(0))
    expect(result.current.lineIndex).toBe(-1)
    expect(result.current.lineIndexRef.current).toBe(-1)
    expect(result.current.focusLocked).toBe(false)
    expect(result.current.focusLineIndex).toBe(-1)
    expect(result.current.focusLineIndexRef.current).toBe(-1)
  })

  it('同一首歌刷新加载失败：catch 分支清空焦点锁定与焦点行/播放行', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    lyricsCacheMock.getCachedLyricSource.mockReturnValue(SOURCE_A)
    const ref = styleRef('wild')
    const { result } = renderHook(() =>
      useLyricsLines({ songPath: '/a.mp3', songTitle: 'A', immersiveStyleRef: ref })
    )
    await waitFor(() => expect(result.current.lyricLines).toHaveLength(2))
    act(() => emitTime(5000))
    await waitFor(() => expect(result.current.lineIndex).toBe(1))
    act(() => {
      result.current.setFocusLocked(true)
      result.current.setFocusLineIndex(1)
    })
    expect(result.current.focusLocked).toBe(true)

    // 刷新缓存后重新加载失败（catch 分支）
    lyricsCacheMock.getCachedLyricSource.mockReturnValue(undefined)
    lyricsCacheMock.loadLyricSource.mockRejectedValue(new Error('ipc fail'))
    act(() => lyricsCacheMock.__refresh())

    await waitFor(() => expect(result.current.lyricLines).toHaveLength(0))
    expect(result.current.lineIndex).toBe(-1)
    expect(result.current.lineIndexRef.current).toBe(-1)
    expect(result.current.focusLocked).toBe(false)
    expect(result.current.focusLineIndex).toBe(-1)
    expect(result.current.focusLineIndexRef.current).toBe(-1)
    expect(consoleError).toHaveBeenCalled()
  })
})
