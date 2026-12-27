import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useCurrentLyricLine, useCurrentLyricWindow } from '../useCurrentLyricLine'
import { resetParsedLyricsCacheForTests } from '../../utils/lyricsParser'
import type { LyricSource } from '../../api/modules/types'

const lyricsCacheMock = vi.hoisted(() => {
  let revision = 0
  const listeners = new Set<() => void>()
  return {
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

const SOURCE_A: LyricSource = {
  type: 'embedded',
  content: '[00:00.00]A1\n[00:05.00]A2',
}
const SOURCE_B: LyricSource = {
  type: 'embedded',
  content: '[00:00.00]B1\n[00:05.00]B2',
}
const SOURCE_C: LyricSource = {
  type: 'embedded',
  content: '[00:00.00]C1\n[00:05.00]C2',
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function emitTime(time: number) {
  playerMock.state.currentTime = time
  playerMock.listeners.forEach((listener) => listener(playerMock.state))
}

function renderLyricHooks(initialPath: string | undefined) {
  return renderHook(
    ({ path }) => ({
      line: useCurrentLyricLine(path),
      window: useCurrentLyricWindow(path),
    }),
    { initialProps: { path: initialPath } }
  )
}

describe('useCurrentLyricLine / useCurrentLyricWindow 切歌旧歌词隔断（S3-15）', () => {
  beforeEach(() => {
    lyricsCacheMock.loadLyricSource.mockReset()
    lyricsCacheMock.__resetRevision()
    resetParsedLyricsCacheForTests()
    playerMock.state.currentTime = 0
    playerMock.listeners.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('A 已加载后切到未缓存 B：立即返回空歌词/无歌词窗口，B resolve 后才显示 B', async () => {
    const pendingB = deferred<LyricSource | null>()
    lyricsCacheMock.loadLyricSource.mockImplementation((path: string) => {
      if (path === '/a.mp3') return Promise.resolve(SOURCE_A)
      if (path === '/b.mp3') return pendingB.promise
      return Promise.resolve(null)
    })
    const { result, rerender } = renderLyricHooks('/a.mp3')

    await waitFor(() => expect(result.current.line).toBe('A1'))
    expect(result.current.window).toEqual({
      lines: ['A1', 'A2'],
      activeIndex: 0,
      hasLyrics: true,
    })
    act(() => emitTime(5000))
    expect(result.current.line).toBe('A2')

    // 切到未缓存的 B：首帧即不能再返回 A 的歌词或窗口
    rerender({ path: '/b.mp3' })
    expect(result.current.line).toBe('')
    expect(result.current.window).toEqual({ lines: [], activeIndex: -1, hasLyrics: false })

    await act(async () => {
      pendingB.resolve(SOURCE_B)
      await pendingB.promise
    })
    await waitFor(() => expect(result.current.line).toBe('B2'))
    expect(result.current.window).toEqual({
      lines: ['B1', 'B2'],
      activeIndex: 1,
      hasLyrics: true,
    })
  })

  it('切歌后切回已加载歌曲：命中解析缓存同步恢复歌词，不重新加载', async () => {
    const pendingB = deferred<LyricSource | null>()
    lyricsCacheMock.loadLyricSource.mockImplementation((path: string) => {
      if (path === '/a.mp3') return Promise.resolve(SOURCE_A)
      if (path === '/b.mp3') return pendingB.promise
      return Promise.resolve(null)
    })
    const { result, rerender } = renderLyricHooks('/a.mp3')
    await waitFor(() => expect(result.current.line).toBe('A1'))

    rerender({ path: '/b.mp3' })
    expect(result.current.line).toBe('')
    expect(result.current.window.lines).toEqual([])
    const loadCallsBeforeReturn = lyricsCacheMock.loadLyricSource.mock.calls.length

    // 切回 A：解析缓存仍在，同步恢复歌词且无需再次请求 IPC
    rerender({ path: '/a.mp3' })
    expect(result.current.line).toBe('A1')
    expect(result.current.window).toEqual({
      lines: ['A1', 'A2'],
      activeIndex: 0,
      hasLyrics: true,
    })
    expect(lyricsCacheMock.loadLyricSource).toHaveBeenCalledTimes(loadCallsBeforeReturn)
  })

  it('旧歌 B 的 promise 晚到时不覆盖当前歌曲 C', async () => {
    const pendingB = deferred<LyricSource | null>()
    lyricsCacheMock.loadLyricSource.mockImplementation((path: string) => {
      if (path === '/a.mp3') return Promise.resolve(SOURCE_A)
      if (path === '/b.mp3') return pendingB.promise
      if (path === '/c.mp3') return Promise.resolve(SOURCE_C)
      return Promise.resolve(null)
    })
    const { result, rerender } = renderLyricHooks('/a.mp3')
    await waitFor(() => expect(result.current.line).toBe('A1'))

    rerender({ path: '/b.mp3' })
    expect(result.current.line).toBe('')
    rerender({ path: '/c.mp3' })
    await waitFor(() => expect(result.current.line).toBe('C1'))
    expect(result.current.window.lines).toEqual(['C1', 'C2'])

    await act(async () => {
      pendingB.resolve(SOURCE_B)
      await pendingB.promise
    })
    expect(result.current.line).toBe('C1')
    expect(result.current.window).toEqual({
      lines: ['C1', 'C2'],
      activeIndex: 0,
      hasLyrics: true,
    })
  })

  it('无歌词后外部新增时间轴歌词：切回无需手动刷新即可显示', async () => {
    let lateCalls = 0
    lyricsCacheMock.loadLyricSource.mockImplementation((path: string) => {
      if (path === '/late.mp3') {
        lateCalls += 1
        return Promise.resolve(lateCalls === 1 ? null : SOURCE_A)
      }
      if (path === '/b.mp3') return Promise.resolve(SOURCE_B)
      return Promise.resolve(null)
    })
    const { result, rerender } = renderLyricHooks('/late.mp3')
    await waitFor(() => expect(lyricsCacheMock.loadLyricSource).toHaveBeenCalledWith('/late.mp3'))
    await act(async () => {
      await Promise.resolve()
    })
    expect(result.current.line).toBe('')

    rerender({ path: '/b.mp3' })
    await waitFor(() => expect(result.current.line).toBe('B1'))

    rerender({ path: '/late.mp3' })
    await waitFor(() => expect(result.current.line).toBe('A1'))
    expect(lateCalls).toBe(2)
  })
})
