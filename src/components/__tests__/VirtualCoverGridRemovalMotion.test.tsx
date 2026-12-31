import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, waitFor } from '../../test/utils'
import VirtualCoverGrid from '../VirtualCoverGrid'

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

function renderGrid(items: string[]) {
  return (
    <VirtualCoverGrid
      items={items}
      itemKey={(item) => item}
      renderItem={(item) => <div data-test-card>{item}</div>}
      minColumnWidth={150}
      gapX={16}
      gapY={24}
      paddingX={24}
      paddingY={20}
    />
  )
}

describe('VirtualCoverGrid 卡片移除退场与重排', () => {
  afterEach(() => {
    delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate
  })

  it('删除卡片时保留旧卡片原位淡出浮层，并在退场时长后清理', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    const { container, rerender } = render(renderGrid(['a', 'b', 'c', 'd']))
    await waitFor(() => {
      expect(container.querySelectorAll('[data-grid-key]').length).toBeGreaterThanOrEqual(4)
    })
    expect(container.querySelectorAll('[data-grid-removal-ghost]')).toHaveLength(0)

    rerender(renderGrid(['a', 'c', 'd']))
    await waitFor(() => {
      expect(container.querySelectorAll('[data-grid-removal-ghost]')).toHaveLength(1)
    })
    const ghost = container.querySelector<HTMLElement>('[data-grid-removal-ghost]')
    expect(ghost?.textContent).toContain('b')
    expect(ghost?.querySelector('.grid-card-remove-ghost-inner')).not.toBeNull()

    await waitFor(
      () => {
        expect(container.querySelectorAll('[data-grid-removal-ghost]')).toHaveLength(0)
      },
      { timeout: 1200 }
    )
  })

  it('删除后剩余卡片用一次性 WAAPI FLIP 补间到新槽位', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    const animateMock = vi.fn((_keyframes: Keyframe[], _options?: KeyframeAnimationOptions) => ({
      addEventListener: vi.fn(),
      cancel: vi.fn(),
    }))
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: animateMock,
    })

    const { container, rerender } = render(renderGrid(['a', 'b', 'c', 'd']))
    await waitFor(() => {
      expect(container.querySelectorAll('[data-grid-key]').length).toBeGreaterThanOrEqual(4)
    })
    animateMock.mockClear()

    rerender(renderGrid(['a', 'c', 'd']))
    await waitFor(() => {
      expect(animateMock).toHaveBeenCalled()
    })
    const keyframes = animateMock.mock.calls[0][0]
    expect(keyframes[0].transform).toMatch(/translate3d\(/)
    expect(keyframes[1].transform).toBe('translate3d(0, 0, 0)')
    const options = animateMock.mock.calls[0][1]
    expect(options?.duration).toBe(200)
    expect(options?.easing).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
  })
})
