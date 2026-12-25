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

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useLyricsScroll 切歌复位（#205）', () => {
  it('手动滚轮浏览中切歌：立即退出用户滚动态、取消恢复定时器并复位焦点', () => {
    vi.useFakeTimers()
    const options = buildOptions(songA)
    const { result, rerender, unmount } = renderHook(() => useLyricsScroll(options))

    // 模拟用户进入手动滚动 + 焦点锁定状态，并清掉初始挂载时的调用记录
    act(() => {
      result.current.handleWheel({ deltaY: -120 } as ReactWheelEvent)
    })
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
    unmount()
  })
})
