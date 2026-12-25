import { describe, it, expect } from 'vitest'
import type { RefObject as ReactRefObject } from 'react'
import { renderHook } from '@testing-library/react'
import { useSongListScrollbar } from '../useSongListScrollbar'

// setup.ts 的 ResizeObserver 桩在 restoreAllMocks 后内部方法被清空，这里换成稳定空实现
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

function makeElement(offsetWidth: number, clientWidth: number) {
  const el = document.createElement('div')
  Object.defineProperty(el, 'offsetWidth', { get: () => offsetWidth })
  Object.defineProperty(el, 'clientWidth', { get: () => clientWidth })
  return el
}

describe('useSongListScrollbar', () => {
  it('返回滚动容器占用的滚动条宽度（offsetWidth - clientWidth）', () => {
    const el = makeElement(800, 790)
    const scrollerRef = { current: el } as ReactRefObject<HTMLDivElement | null>
    const { result } = renderHook(() => useSongListScrollbar(scrollerRef, 3))
    expect(result.current).toBe(10)
  })

  it('无滚动条时宽度为 0，且不为负', () => {
    const el = makeElement(800, 800)
    const scrollerRef = { current: el } as ReactRefObject<HTMLDivElement | null>
    const { result } = renderHook(() => useSongListScrollbar(scrollerRef, 3))
    expect(result.current).toBe(0)
  })
})
