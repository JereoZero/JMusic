import type { RefObject, WheelEvent as ReactWheelEvent } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useLyricsScroll } from '../useLyricsScroll'
import type { Song } from '../../types'

const songA = {
  id: '1',
  title: 'A',
  artist: 'Artist',
  album: 'Album',
  duration: 180,
  path: '/music/a.mp3',
  created_at: '2024-01-01T00:00:00Z',
} as Song

const songB = { ...songA, id: '2', title: 'B', path: '/music/b.mp3' } as Song

function buildOptions(currentSong: Song) {
  const lyricLines = [
    { time: 0, text: '第一句' },
    { time: 1000, text: '第二句' },
  ]
  const focusLineIndexRef = { current: 5 }
  const focusLockedRef = { current: true }
  const releaseFocusLock = vi.fn()
  const setFocusLineIndex = vi.fn()
  const setFocusLocked = vi.fn()
  return {
    lyricLinesRef: { current: lyricLines } as RefObject<typeof lyricLines>,
    lineIndexRef: { current: 0 } as RefObject<number>,
    focusLineIndexRef: focusLineIndexRef as RefObject<number>,
    focusLockedRef: focusLockedRef as RefObject<boolean>,
    activeFocusIndex: 0,
    focusLineIndex: 0,
    releaseFocusLock,
    setFocusLineIndex,
    setFocusLocked,
    lyricLines,
    lyricsRevision: 0,
    lineIndex: 0,
    lyricOffsetMs: 0,
    immersiveStyleRef: { current: 'windows' } as RefObject<'windows'>,
    isImmersiveRef: { current: true } as RefObject<boolean>,
    immersiveStyle: 'windows' as const,
    isImmersive: true,
    currentSong,
    seek: vi.fn(() => Promise.resolve()),
    lyricFontSize: 16,
    __refs: { focusLineIndexRef, focusLockedRef },
  }
}

type LyricsScrollResult = ReturnType<typeof useLyricsScroll>

function attachScrollDom(
  result: { current: LyricsScrollResult },
  rows: Array<{ index: number; center: number }>,
  { containerHeight = 300, contentHeight = 300 } = {}
) {
  const container = document.createElement('div')
  Object.defineProperty(container, 'clientHeight', { value: containerHeight, configurable: true })
  const content = document.createElement('div')
  Object.defineProperty(content, 'offsetHeight', { value: contentHeight, configurable: true })
  container.appendChild(content)
  const rowHeight = 50
  for (const { index, center } of rows) {
    const row = document.createElement('div')
    row.dataset.lineIndex = String(index)
    Object.defineProperty(row, 'offsetTop', {
      value: center - rowHeight / 2,
      configurable: true,
    })
    Object.defineProperty(row, 'offsetHeight', { value: rowHeight, configurable: true })
    container.appendChild(row)
  }
  result.current.lyricsContainerRef.current = container
  result.current.contentRef.current = content
  return { container, content }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useLyricsScroll 切歌复位（#205）', () => {
  it('手动滚轮浏览中切歌：立即退出用户滚动态、取消恢复定时器并复位焦点', () => {
    vi.useFakeTimers()
    const options = buildOptions(songA)
    const { result, rerender, unmount } = renderHook(() => useLyricsScroll(options))
    const content = document.createElement('div')
    result.current.contentRef.current = content

    // 模拟用户进入手动滚动 + 焦点锁定状态，并清掉初始挂载时的调用记录
    act(() => {
      result.current.handleWheel({ deltaY: -120 } as ReactWheelEvent)
    })
    content.style.transform = 'translateY(-120px)'
    options.__refs.focusLockedRef.current = true
    options.releaseFocusLock.mockClear()
    options.setFocusLocked.mockClear()
    options.setFocusLineIndex.mockClear()
    expect(result.current.isUserScrolling).toBe(true)

    // 模拟切歌：同一组 ref/回调，仅 currentSong 换成新歌
    options.currentSong = songB
    rerender()

    expect(result.current.isUserScrolling).toBe(false)
    expect(options.__refs.focusLockedRef.current).toBe(false)
    expect(options.releaseFocusLock).toHaveBeenCalled()
    expect(options.setFocusLocked).toHaveBeenCalledWith(false)
    expect(options.setFocusLineIndex).toHaveBeenCalledWith(-1)
    expect(content.style.transition).toBe('none')
    expect(content.style.transform).toBe('translateY(0px)')
    unmount()
  })
})

describe('useLyricsScroll 歌词清空/失败复位（#229 相邻）', () => {
  it('手动浏览中歌词刷新清空：复位手动状态、焦点与内容位移，并取消恢复跟随定时器', () => {
    vi.useFakeTimers()
    const options = buildOptions(songA)
    const { result, rerender } = renderHook(() => useLyricsScroll(options))
    const content = document.createElement('div')
    result.current.contentRef.current = content
    options.__refs.focusLockedRef.current = true
    options.__refs.focusLineIndexRef.current = 3
    options.releaseFocusLock.mockClear()
    options.setFocusLocked.mockClear()
    options.setFocusLineIndex.mockClear()

    act(() => {
      result.current.handleWheel({ deltaY: -60 } as ReactWheelEvent)
    })
    content.style.transform = 'translateY(-60px)'
    expect(result.current.isUserScrolling).toBe(true)

    // 刷新后歌词被清空（无歌词 / 加载失败）→ 滚动引擎完整复位
    options.lyricLines = []
    options.lyricLinesRef.current = []
    rerender()

    expect(result.current.isUserScrolling).toBe(false)
    expect(options.__refs.focusLockedRef.current).toBe(false)
    expect(options.__refs.focusLineIndexRef.current).toBe(-1)
    expect(options.releaseFocusLock).toHaveBeenCalled()
    expect(options.setFocusLocked).toHaveBeenCalledWith(false)
    expect(options.setFocusLineIndex).toHaveBeenCalledWith(-1)
    expect(content.style.transition).toBe('none')
    expect(content.style.transform).toBe('translateY(0px)')

    // 旧滚轮的恢复跟随定时器 / 越界回弹定时器已取消，不会在 6s 后再次触发回调
    options.releaseFocusLock.mockClear()
    act(() => {
      vi.advanceTimersByTime(7000)
    })
    expect(options.releaseFocusLock).not.toHaveBeenCalled()
  })
})

describe('useLyricsScroll 样式 2/3/4 滚轮焦点同步（S3-12）', () => {
  const rows = [
    { index: 0, center: 50 },
    { index: 1, center: 150 },
    { index: 2, center: 250 },
  ]

  it('未锁定浏览时滚轮不更新隐藏的 focusLineIndex（避免无效重渲染）', () => {
    vi.useFakeTimers()
    const options = buildOptions(songA)
    const { result } = renderHook(() => useLyricsScroll(options))
    attachScrollDom(result, rows)
    options.__refs.focusLockedRef.current = false
    options.__refs.focusLineIndexRef.current = 5
    options.setFocusLineIndex.mockClear()

    act(() => {
      result.current.handleWheel({ deltaY: 0 } as ReactWheelEvent)
      vi.advanceTimersByTime(32)
    })

    expect(result.current.isUserScrolling).toBe(true)
    expect(options.setFocusLineIndex).not.toHaveBeenCalled()
    expect(options.__refs.focusLineIndexRef.current).toBe(5)
  })

  it('点击锁定后滚轮仍按锚点行更新 focusLineIndex', () => {
    vi.useFakeTimers()
    const options = buildOptions(songA)
    const { result } = renderHook(() => useLyricsScroll(options))
    attachScrollDom(result, rows)
    options.__refs.focusLockedRef.current = true
    options.__refs.focusLineIndexRef.current = 5
    options.setFocusLineIndex.mockClear()

    act(() => {
      result.current.handleWheel({ deltaY: 0 } as ReactWheelEvent)
      vi.advanceTimersByTime(32)
    })

    expect(result.current.isUserScrolling).toBe(true)
    expect(options.setFocusLineIndex).toHaveBeenCalledWith(1)
    expect(options.__refs.focusLineIndexRef.current).toBe(1)
  })
})

describe('useLyricsScroll 非空歌词刷新复位（S3-14）', () => {
  it('同一歌曲刷新返回非空歌词：复位手动浏览/焦点锁定并取消恢复定时器，待新歌词到达后正常跟随', () => {
    vi.useFakeTimers()
    const options = buildOptions(songA)
    const { result, rerender } = renderHook(() => useLyricsScroll(options))
    const { container, content } = attachScrollDom(result, [
      { index: 0, center: 50 },
      { index: 1, center: 150 },
    ])
    Object.defineProperty(container, 'clientHeight', { value: 300, configurable: true })

    // 手动滚轮浏览并锁定第 1 行
    act(() => {
      result.current.handleWheel({ deltaY: -80 } as ReactWheelEvent)
    })
    options.__refs.focusLockedRef.current = true
    options.__refs.focusLineIndexRef.current = 1
    content.style.transform = 'translateY(-80px)'
    expect(result.current.isUserScrolling).toBe(true)
    options.releaseFocusLock.mockClear()
    options.setFocusLocked.mockClear()
    options.setFocusLineIndex.mockClear()

    // 同一歌曲手动刷新歌词（缓存代际递增），本次提交歌词仍为旧数据（非空）
    options.lyricsRevision = 1
    rerender()

    expect(result.current.isUserScrolling).toBe(false)
    expect(options.__refs.focusLockedRef.current).toBe(false)
    expect(options.__refs.focusLineIndexRef.current).toBe(-1)
    expect(options.releaseFocusLock).toHaveBeenCalledTimes(1)
    expect(options.setFocusLocked).toHaveBeenCalledWith(false)
    expect(options.setFocusLineIndex).toHaveBeenCalledWith(-1)
    expect(content.style.transition).toBe('none')
    expect(content.style.transform).toBe('translateY(0px)')

    // 刷新后的恢复定时器已取消
    options.releaseFocusLock.mockClear()
    act(() => {
      vi.advanceTimersByTime(7000)
    })
    expect(options.releaseFocusLock).not.toHaveBeenCalled()

    // 新歌词到达（非空、换新数组）后继续按正常自动跟随对齐，不再保持旧手动状态
    const nextLines = [
      { time: 0, text: '刷新后的第一句' },
      { time: 1000, text: '刷新后的第二句' },
    ]
    options.lyricLines = nextLines
    options.lyricLinesRef.current = nextLines
    options.lineIndexRef.current = 1
    options.lineIndex = 1
    rerender()
    act(() => {
      vi.advanceTimersByTime(32)
    })
    expect(result.current.isUserScrolling).toBe(false)
    // 300px 高视口样式2 锚点 47%：141px - 第 2 行中心 150px = -9px
    expect(content.style.transform).toBe('translateY(-9px)')
  })
})

describe('useLyricsScroll 点击歌词停止滚轮惯性', () => {
  it('非 Win 歌词样式点击行也立即取消惯性 rAF，避免 seek 后继续滑行', () => {
    vi.useFakeTimers()
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(777)
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const options = buildOptions(songA)
    // classic 不属于 isWinLyricsStyle：修复前此分支不会调用 stopWheelInertia
    ;(options.immersiveStyleRef as { current: string }).current = 'classic'

    const { result } = renderHook(() => useLyricsScroll(options))
    attachScrollDom(
      result,
      [
        { index: 0, center: 50 },
        { index: 1, center: 150 },
        { index: 2, center: 250 },
      ],
      { containerHeight: 600, contentHeight: 900 }
    )

    // 滚轮事件会启动惯性帧；清掉挂载/调度器此前产生的取消调用
    act(() => {
      result.current.handleWheel({ deltaY: -80 } as ReactWheelEvent)
    })
    cancelSpy.mockClear()

    const row = document.createElement('div')
    row.dataset.time = '1000'
    row.dataset.lineIndex = '1'
    act(() => {
      result.current.handleLyricClick({ currentTarget: row } as unknown as React.MouseEvent)
    })

    expect(cancelSpy).toHaveBeenCalledWith(777)
  })
})
