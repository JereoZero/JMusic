import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OVERLAY_EXIT_MS, useOverlayPresence } from '../useOverlayPresence'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

describe('useOverlayPresence', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.documentElement.classList.remove('low-performance')
  })

  it('关闭后保留旧内容并标记 leaving，退场时长结束后卸载；重新打开会取消旧退场', () => {
    vi.useFakeTimers()
    const first = { id: 1 }
    const second = { id: 2 }
    const { result, rerender } = renderHook(
      ({ value }: { value: { id: number } | null }) => useOverlayPresence(value),
      { initialProps: { value: first as { id: number } | null } }
    )
    expect(result.current).toEqual({ value: first, leaving: false })

    rerender({ value: null })
    expect(result.current).toEqual({ value: first, leaving: true })
    act(() => {
      vi.advanceTimersByTime(OVERLAY_EXIT_MS - 1)
    })
    expect(result.current.value).toBe(first)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toEqual({ value: null, leaving: false })

    rerender({ value: second })
    rerender({ value: null })
    expect(result.current).toEqual({ value: second, leaving: true })
    act(() => {
      vi.advanceTimersByTime(100)
    })
    rerender({ value: first })
    expect(result.current).toEqual({ value: first, leaving: false })
    act(() => {
      vi.advanceTimersByTime(OVERLAY_EXIT_MS * 2)
    })
    expect(result.current.value).toBe(first)
  })

  it('减少动态效果或低性能模式时关闭立即卸载', () => {
    installMatchMediaMock({ '(prefers-reduced-motion: reduce)': true })
    const { result, rerender } = renderHook(
      ({ value }: { value: { id: number } | null }) => useOverlayPresence(value),
      { initialProps: { value: { id: 1 } as { id: number } | null } }
    )
    rerender({ value: null })
    expect(result.current).toEqual({ value: null, leaving: false })
  })

  it('低性能模式下关闭立即卸载', () => {
    document.documentElement.classList.add('low-performance')
    const { result, rerender } = renderHook(
      ({ value }: { value: { id: number } | null }) => useOverlayPresence(value),
      { initialProps: { value: { id: 1 } as { id: number } | null } }
    )
    rerender({ value: null })
    expect(result.current).toEqual({ value: null, leaving: false })
  })
})
