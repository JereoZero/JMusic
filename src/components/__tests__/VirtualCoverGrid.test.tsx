import { createRef } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import VirtualCoverGrid, { type VirtualCoverGridHandle } from '../VirtualCoverGrid'

interface Item {
  id: string
}

describe('VirtualCoverGrid', () => {
  beforeEach(() => {
    // 全局 afterEach 的 restoreAllMocks 会清掉 setup 里的 ResizeObserver mock，这里重新挂一个
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
  })

  it('大列表只挂载视口附近的行，并仅对视口附近卡片开启封面预加载', () => {
    const items: Item[] = Array.from({ length: 120 }, (_, i) => ({ id: `item-${i}` }))
    render(
      <VirtualCoverGrid
        items={items}
        itemKey={(item) => item.id}
        renderItem={(item, index, preload) => (
          <button data-testid={`grid-item-${index}`} data-preload={String(preload)}>
            {item.id}
          </button>
        )}
      />
    )

    const rendered = screen.queryAllByTestId(/^grid-item-/)
    expect(rendered.length).toBeGreaterThan(0)
    expect(rendered.length).toBeLessThan(60)
    expect(screen.getByTestId('grid-item-0')).toHaveAttribute('data-preload', 'true')
  })

  it('scrollToKey 可定位到未挂载的远端卡片', () => {
    const items: Item[] = Array.from({ length: 120 }, (_, i) => ({ id: `item-${i}` }))
    const ref = createRef<VirtualCoverGridHandle>()
    render(
      <VirtualCoverGrid
        ref={ref}
        items={items}
        itemKey={(item) => item.id}
        renderItem={(item) => <div>{item.id}</div>}
      />
    )

    expect(ref.current?.scrollToKey('missing')).toBe(false)
    expect(ref.current?.scrollToKey('item-110', { align: 'center', behavior: 'smooth' })).toBe(true)
    expect(Element.prototype.scrollTo).toHaveBeenCalled()
  })
})
