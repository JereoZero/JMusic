import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SKELETON_CROSSFADE_FALLBACK_MS,
  SKELETON_CROSSFADE_MS,
  useSkeletonCrossfade,
} from '../useSkeletonCrossfade'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

describe('useSkeletonCrossfade', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.documentElement.classList.remove('low-performance')
  })

  it('骨架屏退出且内容就绪后保留浮层，动画结束通知或兜底计时器清理', () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(
      ({ showSkeleton, hasContent }: { showSkeleton: boolean; hasContent: boolean }) =>
        useSkeletonCrossfade(showSkeleton, hasContent),
      { initialProps: { showSkeleton: true, hasContent: false } }
    )
    expect(result.current.leaving).toBe(false)

    rerender({ showSkeleton: false, hasContent: true })
    expect(result.current.leaving).toBe(true)
    act(() => {
      result.current.finish()
    })
    expect(result.current.leaving).toBe(false)

    rerender({ showSkeleton: true, hasContent: false })
    rerender({ showSkeleton: false, hasContent: true })
    expect(result.current.leaving).toBe(true)
    act(() => {
      vi.advanceTimersByTime(SKELETON_CROSSFADE_MS - 1)
    })
    expect(result.current.leaving).toBe(true)
    act(() => {
      vi.advanceTimersByTime(SKELETON_CROSSFADE_FALLBACK_MS)
    })
    expect(result.current.leaving).toBe(false)
  })

  it('空库/空态和未经历骨架屏时不做交叉淡入', () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(
      ({ showSkeleton, hasContent }: { showSkeleton: boolean; hasContent: boolean }) =>
        useSkeletonCrossfade(showSkeleton, hasContent),
      { initialProps: { showSkeleton: true, hasContent: false } }
    )
    rerender({ showSkeleton: false, hasContent: false })
    expect(result.current.leaving).toBe(false)

    const second = renderHook(() => useSkeletonCrossfade(false, true))
    expect(second.result.current.leaving).toBe(false)
    act(() => {
      vi.advanceTimersByTime(SKELETON_CROSSFADE_FALLBACK_MS * 2)
    })
    expect(second.result.current.leaving).toBe(false)
  })

  it('淡出过程中重新进入加载态会立即取消旧浮层', () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(
      ({ showSkeleton, hasContent }: { showSkeleton: boolean; hasContent: boolean }) =>
        useSkeletonCrossfade(showSkeleton, hasContent),
      { initialProps: { showSkeleton: true, hasContent: false } }
    )
    rerender({ showSkeleton: false, hasContent: true })
    expect(result.current.leaving).toBe(true)
    rerender({ showSkeleton: true, hasContent: false })
    expect(result.current.leaving).toBe(false)
    act(() => {
      vi.advanceTimersByTime(SKELETON_CROSSFADE_FALLBACK_MS)
    })
    expect(result.current.leaving).toBe(false)
  })

  it('减少动态效果或低性能模式直接跳过交叉淡入', () => {
    installMatchMediaMock({ '(prefers-reduced-motion: reduce)': true })
    const { result, rerender } = renderHook(
      ({ showSkeleton, hasContent }: { showSkeleton: boolean; hasContent: boolean }) =>
        useSkeletonCrossfade(showSkeleton, hasContent),
      { initialProps: { showSkeleton: true, hasContent: false } }
    )
    rerender({ showSkeleton: false, hasContent: true })
    expect(result.current.leaving).toBe(false)

    installMatchMediaMock()
    document.documentElement.classList.add('low-performance')
    const lowPerf = renderHook(
      ({ showSkeleton, hasContent }: { showSkeleton: boolean; hasContent: boolean }) =>
        useSkeletonCrossfade(showSkeleton, hasContent),
      { initialProps: { showSkeleton: true, hasContent: false } }
    )
    lowPerf.rerender({ showSkeleton: false, hasContent: true })
    expect(lowPerf.result.current.leaving).toBe(false)
  })
})
