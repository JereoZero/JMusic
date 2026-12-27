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
    describeLyricSource: vi.fn(
      (source: { type?: string; origin?: string | null; source_path?: string | null }) => {
        if (source.origin === 'library') {
          return source.source_path
            ? `资料目录歌词（JlocalData，${source.source_path}）`
            : '资料目录歌词（JlocalData/lyrics）'
        }
        if (source.origin === 'sidecar') {
          return source.source_path ? `同目录外挂歌词（${source.source_path}）` : '同目录外挂歌词'
        }
        if (source.origin === 'embedded' || source.type === 'embedded') return '内嵌歌词'
        return source.type === 'external' ? '外挂歌词' : '未知来源'
      }
    ),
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
const logMock = vi.hoisted(() => vi.fn())
vi.mock('../../stores/operationLogStore', () => ({
  useOperationLogStore: { getState: () => ({ log: logMock }) },
}))

const SOURCE_A = {
  type: 'embedded' as const,
  content: '[00:00.00]A1\n[00:05.00]A2',
}
const SOURCE_B = {
  type: 'embedded' as const,
  content: '[00:00.00]B1\n[00:05.00]B2',
}
const SOURCE_C = {
  type: 'embedded' as const,
  content: '[00:00.00]C1\n[00:05.00]C2',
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
    logMock.mockClear()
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

  it('歌词加载日志标明实际来源为 JlocalData 资料目录及路径（6B）', async () => {
    const source = {
      type: 'external' as const,
      origin: 'library' as const,
      source_path: '/music/JlocalData/lyrics/a.lrc',
      content: '[00:00.00]A1',
    }
    lyricsCacheMock.getCachedLyricSource.mockReturnValue(source)
    const ref = styleRef('windows')
    const { result } = renderHook(() =>
      useLyricsLines({ songPath: '/a.mp3', songTitle: 'A', immersiveStyleRef: ref })
    )
    await waitFor(() => expect(result.current.lyricLines).toHaveLength(1))
    expect(logMock).toHaveBeenCalledWith(
      '歌词加载',
      'A - 资料目录歌词（JlocalData，/music/JlocalData/lyrics/a.lrc） · 12 字符'
    )
  })

  it('已读取歌词但解析为 0 行时给出可见原因与 warn 日志', async () => {
    lyricsCacheMock.getCachedLyricSource.mockReturnValue({
      type: 'embedded' as const,
      content: '[ti:只有元数据]\n[ar:没有时间轴]',
    })
    const ref = styleRef('windows')
    const { result } = renderHook(() =>
      useLyricsLines({ songPath: '/meta.mp3', songTitle: 'Meta', immersiveStyleRef: ref })
    )
    await waitFor(() => expect(result.current.lyricLines).toHaveLength(0))
    expect(result.current.lyricNotice).toContain('未找到带时间轴的歌词行')
    expect(logMock).toHaveBeenCalledWith(
      '歌词加载',
      expect.stringContaining('未解析到带时间轴的歌词行'),
      undefined,
      { level: 'warn' }
    )
  })

  it('无时间轴纯文本歌词走静态展示，不显示解析失败提示', async () => {
    lyricsCacheMock.getCachedLyricSource.mockReturnValue({
      type: 'embedded' as const,
      content: '[ti:纯文本歌词]\n第一行歌词\n\n第二行歌词',
    })
    const ref = styleRef('windows')
    const { result } = renderHook(() =>
      useLyricsLines({ songPath: '/plain.mp3', songTitle: 'Plain', immersiveStyleRef: ref })
    )
    await waitFor(() => expect(result.current.unsyncedLyrics).toEqual(['第一行歌词', '第二行歌词']))
    expect(result.current.lyricLines).toEqual([])
    expect(result.current.lyricNotice).toBeNull()
    expect(logMock).toHaveBeenCalledWith('歌词加载', expect.stringContaining('静态显示 2 行'))
  })

  it('后端返回的超限 notice 会透传到界面提示', async () => {
    const notice = '同目录外挂歌词超过 1 MB 上限（1048577 字节），已跳过'
    lyricsCacheMock.getCachedLyricSource.mockReturnValue({
      type: 'none' as const,
      content: '',
      notice,
    })
    const ref = styleRef('windows')
    const { result } = renderHook(() =>
      useLyricsLines({ songPath: '/big.mp3', songTitle: 'Big', immersiveStyleRef: ref })
    )
    await waitFor(() => expect(result.current.lyricNotice).toBe(notice))
    expect(result.current.lyricLines).toHaveLength(0)
  })

  it('外挂翻译文件内容随 LyricSource.translation 传入解析并保留多行译文（S3-04）', async () => {
    lyricsCacheMock.getCachedLyricSource.mockReturnValue({
      type: 'external' as const,
      content: '[00:00.00]Hello\n[00:05.00]World',
      translation: '[00:00.00]你好\n[00:00.00]こんにちは\n[00:05.00]世界',
    })
    const ref = styleRef('windows')
    const { result } = renderHook(() =>
      useLyricsLines({ songPath: '/a.mp3', songTitle: 'A', immersiveStyleRef: ref })
    )
    await waitFor(() => expect(result.current.lyricLines).toHaveLength(2))
    expect(result.current.lyricLines[0]).toEqual({
      time: 0,
      text: 'Hello',
      translation: '你好\nこんにちは',
    })
    expect(result.current.lyricLines[1]).toEqual({
      time: 5000,
      text: 'World',
      translation: '世界',
    })
  })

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

  it('未缓存切歌：切换当下旧歌词即进入淡出，resolve 后按剩余淡出时长应用新歌词（S3-16）', async () => {
    vi.useFakeTimers()
    let resolveB!: (source: typeof SOURCE_B) => void
    const pendingB = new Promise<typeof SOURCE_B>((resolve) => {
      resolveB = resolve
    })
    lyricsCacheMock.getCachedLyricSource.mockImplementation((path: string) =>
      path === '/c.mp3' ? SOURCE_C : undefined
    )
    lyricsCacheMock.loadLyricSource.mockImplementation((path: string) =>
      path === '/b.mp3' ? pendingB : Promise.resolve(null)
    )
    const ref = styleRef('windows')
    const { result, rerender } = renderHook(
      ({ songPath }) => useLyricsLines({ songPath, songTitle: songPath, immersiveStyleRef: ref }),
      { initialProps: { songPath: '/c.mp3' } }
    )

    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['C1', 'C2'])
    expect(result.current.lyricsFading).toBe(false)

    // 切到未缓存的 B：首个渲染就淡出/隐藏旧词并进入加载态
    rerender({ songPath: '/b.mp3' })
    expect(result.current.lyricsFading).toBe(true)
    expect(result.current.isLoading).toBe(true)
    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['C1', 'C2'])
    expect(result.current.lineIndex).toBe(-1)

    // 淡出 100ms 后 B 才 resolve，只能补足剩余 140ms，不能立刻换词
    act(() => {
      vi.advanceTimersByTime(100)
    })
    await act(async () => {
      resolveB(SOURCE_B)
      await pendingB
    })
    expect(result.current.lyricsFading).toBe(true)
    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['C1', 'C2'])

    act(() => {
      vi.advanceTimersByTime(139)
    })
    expect(result.current.lyricsFading).toBe(true)
    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['C1', 'C2'])

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current.lyricsFading).toBe(false)
    expect(result.current.isLoading).toBe(false)
    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['B1', 'B2'])
    expect(result.current.lineIndex).toBe(0)
  })

  it('未缓存切歌加载失败：清空旧歌词并复位 lyricsFading/isLoading 与焦点（S3-16）', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    let rejectB!: (reason: unknown) => void
    const pendingB = new Promise<never>((_, reject) => {
      rejectB = reject
    })
    lyricsCacheMock.getCachedLyricSource.mockImplementation((path: string) =>
      path === '/c.mp3' ? SOURCE_C : undefined
    )
    lyricsCacheMock.loadLyricSource.mockImplementation((path: string) =>
      path === '/b.mp3' ? pendingB : Promise.resolve(null)
    )
    const ref = styleRef('windows')
    const { result, rerender } = renderHook(
      ({ songPath }) => useLyricsLines({ songPath, songTitle: songPath, immersiveStyleRef: ref }),
      { initialProps: { songPath: '/c.mp3' } }
    )
    await waitFor(() => expect(result.current.lyricLines).toHaveLength(2))
    act(() => {
      result.current.setFocusLocked(true)
      result.current.setFocusLineIndex(1)
    })

    rerender({ songPath: '/b.mp3' })
    expect(result.current.lyricsFading).toBe(true)
    expect(result.current.isLoading).toBe(true)

    await act(async () => {
      rejectB(new Error('ipc fail'))
      await pendingB.catch(() => {})
    })

    expect(result.current.lyricLines).toEqual([])
    expect(result.current.lyricsFading).toBe(false)
    expect(result.current.isLoading).toBe(false)
    expect(result.current.lineIndex).toBe(-1)
    expect(result.current.lineIndexRef.current).toBe(-1)
    expect(result.current.focusLocked).toBe(false)
    expect(result.current.focusLineIndex).toBe(-1)
    expect(consoleError).toHaveBeenCalled()
  })

  it('快速连续切歌：清理旧歌淡出定时器，旧歌不会在后续 tick 覆盖当前歌（S3-16）', () => {
    vi.useFakeTimers()
    lyricsCacheMock.getCachedLyricSource.mockImplementation((path: string) => {
      if (path === '/a.mp3') return SOURCE_A
      if (path === '/b.mp3') return SOURCE_B
      if (path === '/c.mp3') return SOURCE_C
      return undefined
    })
    const ref = styleRef('windows')
    const { result, rerender } = renderHook(
      ({ songPath }) => useLyricsLines({ songPath, songTitle: songPath, immersiveStyleRef: ref }),
      { initialProps: { songPath: '/a.mp3' } }
    )
    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['A1', 'A2'])

    rerender({ songPath: '/b.mp3' })
    expect(result.current.lyricsFading).toBe(true)
    act(() => {
      vi.advanceTimersByTime(50)
    })
    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['A1', 'A2'])

    // B 的淡出定时器原定在 t=240 触发；切到 C 后必须被清理，C 的定时器从 t=50 起算到 t=290
    rerender({ songPath: '/c.mp3' })
    expect(result.current.lyricsFading).toBe(true)
    act(() => {
      vi.advanceTimersByTime(190)
    })
    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['A1', 'A2'])
    expect(result.current.lyricsFading).toBe(true)

    act(() => {
      vi.advanceTimersByTime(50)
    })
    expect(result.current.lyricsFading).toBe(false)
    expect(result.current.lyricLines.map((line) => line.text)).toEqual(['C1', 'C2'])
  })

  it('无歌词后外部新增时间轴歌词：切回无需手动刷新即可按时间轴解析', async () => {
    const sourceLate = {
      type: 'external' as const,
      content: '[00:01.00]动态补充歌词测试\n[00:03.00]无需手动刷新',
    }
    let lateCalls = 0
    lyricsCacheMock.getCachedLyricSource.mockImplementation((path: string) =>
      path === '/other.mp3' ? SOURCE_A : undefined
    )
    lyricsCacheMock.loadLyricSource.mockImplementation((path: string) => {
      if (path === '/late.mp3') {
        lateCalls += 1
        return Promise.resolve(lateCalls === 1 ? null : sourceLate)
      }
      return Promise.resolve(null)
    })
    const ref = styleRef('windows')
    const { result, rerender } = renderHook(
      ({ songPath }) => useLyricsLines({ songPath, songTitle: songPath, immersiveStyleRef: ref }),
      { initialProps: { songPath: '/late.mp3' } }
    )
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.lyricLines).toEqual([])
    expect(result.current.unsyncedLyrics).toEqual([])

    rerender({ songPath: '/other.mp3' })
    await waitFor(() => expect(result.current.lyricLines).toHaveLength(2))

    rerender({ songPath: '/late.mp3' })
    await waitFor(() =>
      expect(result.current.lyricLines.map((line) => line.text)).toEqual([
        '动态补充歌词测试',
        '无需手动刷新',
      ])
    )
    expect(result.current.unsyncedLyrics).toEqual([])
    expect(lateCalls).toBe(2)
  })
})
