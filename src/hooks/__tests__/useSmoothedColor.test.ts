import { describe, it, expect, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useSmoothedColor, DEFAULT_COLOR_TRANSITION_MS } from '../useSmoothedColor'

describe('useSmoothedColor', () => {
  it('默认颜色过渡足够慢（约 1s），避免切歌颜色变化显得突兀', () => {
    expect(DEFAULT_COLOR_TRANSITION_MS).toBeGreaterThanOrEqual(1000)
  })

  it('首次渲染直接使用目标色，变化时平滑插值到新颜色而不是瞬间跳变', async () => {
    const { result, rerender } = renderHook(({ target }) => useSmoothedColor(target), {
      initialProps: { target: '#1f5f8b' },
    })
    expect(result.current).toBe('#1f5f8b')

    rerender({ target: '#8b3a1f' })
    // 动画刚开始时仍是起点色（或中间色），不应立刻变成目标色
    expect(result.current).toBe('#1f5f8b')

    await waitFor(() => expect(result.current).toBe('#8b3a1f'), { timeout: 2200 })
  })

  it('目标为 null（新歌取色未完成）时保持当前显示色', async () => {
    const { result, rerender } = renderHook(({ target }) => useSmoothedColor(target), {
      initialProps: { target: '#1f5f8b' as string | null },
    })
    rerender({ target: null })
    expect(result.current).toBe('#1f5f8b')

    rerender({ target: '#8b3a1f' })
    await waitFor(() => expect(result.current).toBe('#8b3a1f'), { timeout: 2200 })
    rerender({ target: null })
    expect(result.current).toBe('#8b3a1f')
  })

  it('系统开启减少动态效果时直接切到目标色', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })
    const { result, rerender } = renderHook(({ target }) => useSmoothedColor(target), {
      initialProps: { target: '#1f5f8b' },
    })
    rerender({ target: '#8b3a1f' })
    expect(result.current).toBe('#8b3a1f')
    matchMediaSpy.mockRestore()
  })
})
