import { createRef, useLayoutEffect } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import VirtualCoverGrid, { type VirtualCoverGridHandle } from '../VirtualCoverGrid'
import { ViewActiveContext } from '../../app/viewActivity'

interface Item {
  id: string
}

let layoutWidth = 900
let layoutHeight = 600
let resizeObservers: ControlledResizeObserver[] = []

class ControlledResizeObserver {
  active = true
  private readonly callback: ResizeObserverCallback

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    resizeObservers.push(this)
  }

  observe() {}

  unobserve() {}

  disconnect() {
    this.active = false
  }

  trigger() {
    if (this.active) this.callback([], this as unknown as ResizeObserver)
  }
}

function emitResize() {
  for (const observer of resizeObservers.slice()) observer.trigger()
}

describe('VirtualCoverGrid', () => {
  beforeEach(() => {
    layoutWidth = 900
    layoutHeight = 600
    resizeObservers = []
    document.documentElement.classList.remove('low-performance')
    // 全局 afterEach 的 restoreAllMocks 会清掉 setup 里的 ResizeObserver mock，这里重新挂一个可控实现
    globalThis.ResizeObserver = ControlledResizeObserver as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => layoutWidth)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => layoutHeight)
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

  it('网格刚挂载的首帧 layout effect 内 scrollToKey 按实时列数计算行号', () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(100000)
    const items: Item[] = Array.from({ length: 120 }, (_, i) => ({ id: `item-${i}` }))
    const ref = createRef<VirtualCoverGridHandle>()

    function FirstFrameScrollProbe() {
      useLayoutEffect(() => {
        ref.current?.scrollToKey('item-110', { align: 'center', behavior: 'auto' })
      }, [])
      return null
    }

    const { container } = render(
      <>
        <VirtualCoverGrid
          ref={ref}
          items={items}
          itemKey={(item) => item.id}
          renderItem={(item) => <div>{item.id}</div>}
        />
        <FirstFrameScrollProbe />
      </>
    )

    // 900 宽下应为 5 列（非首帧闭包的 1 列）：item-110 位于第 22 行，
    // 目标 scrollTop ≈ 20 + 22 * 255.6 + 231.6 / 2 - 300 = 5459
    const scroller = container.querySelector<HTMLElement>('[data-virtual-cover-grid]')
    expect(scroller?.scrollTop).toBeCloseTo(5459, 1)
  })

  it('隐藏时保留有效视口与已渲染行，恢复时按新尺寸重新分列', () => {
    const items: Item[] = Array.from({ length: 120 }, (_, i) => ({ id: `item-${i}` }))
    const onPrefetch = vi.fn()
    const renderGrid = (active: boolean) => (
      <ViewActiveContext.Provider value={active}>
        <VirtualCoverGrid
          items={items}
          itemKey={(item) => item.id}
          renderItem={(item) => <div>{item.id}</div>}
          onPrefetchWindowChange={onPrefetch}
        />
      </ViewActiveContext.Provider>
    )

    const { container, rerender } = render(renderGrid(true))
    const scroller = container.querySelector<HTMLElement>('[data-virtual-cover-grid]')
    expect(scroller).not.toBeNull()

    act(() => {
      scroller!.scrollTop = 3000
      scroller!.dispatchEvent(new Event('scroll'))
    })
    const renderedRowIndexes = () =>
      Array.from(container.querySelectorAll('[data-grid-row]')).map((el) =>
        Number(el.getAttribute('data-grid-row'))
      )
    const rowsBefore = renderedRowIndexes()
    expect(rowsBefore.length).toBeGreaterThan(3)
    expect(rowsBefore[0]).toBeGreaterThan(0)

    // 模拟 Activity 隐藏：display:none 导致所有尺寸测量为 0，ResizeObserver 回调也会触发
    layoutWidth = 0
    layoutHeight = 0
    onPrefetch.mockClear()
    rerender(renderGrid(false))
    act(() => emitResize())

    expect(renderedRowIndexes()).toEqual(rowsBefore)
    expect(onPrefetch).not.toHaveBeenCalled()

    // 恢复可见：宽度从 900 缩到 700，应从 5 列重排为 3 列，且保持原滚动位置附近有可见行
    layoutWidth = 700
    layoutHeight = 500
    rerender(renderGrid(true))
    act(() => emitResize())

    const rowsAfter = renderedRowIndexes()
    expect(rowsAfter.length).toBeGreaterThan(0)
    expect(rowsAfter[0]).toBeGreaterThan(0)
    const firstGrid = container.querySelector<HTMLElement>('[data-grid-row] .grid')
    expect(firstGrid?.style.gridTemplateColumns).toContain('repeat(3')
    expect(onPrefetch).toHaveBeenCalled()
  })

  it('近邻 hover 按指针距离写内联样式，离开或滚动时清空且不触发重渲染', () => {
    const rafQueue: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const flushRaf = () => {
      act(() => {
        for (const cb of rafQueue.splice(0)) cb(0)
      })
    }
    const mockRect = (el: HTMLElement, left: number, top: number, width = 160) => {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        left,
        top,
        width,
        height: width,
        right: left + width,
        bottom: top + width,
        x: left,
        y: top,
        toJSON: () => ({}),
      } as DOMRect)
    }

    const items: Item[] = Array.from({ length: 12 }, (_, i) => ({ id: `item-${i}` }))
    const renderItem = vi.fn((item: Item, index: number) => (
      <div
        data-testid={`cover-${index}`}
        className={index === items.length - 1 ? undefined : 'grid-neighbor-cover'}
      >
        {item.id}
      </div>
    ))
    const { container } = render(
      <VirtualCoverGrid items={items} itemKey={(item) => item.id} renderItem={renderItem} />
    )
    const scroller = container.querySelector<HTMLElement>('[data-virtual-cover-grid]')!
    const cover0 = screen.getByTestId('cover-0')
    const cover1 = screen.getByTestId('cover-1')
    const cover2 = screen.getByTestId('cover-2')
    const cover5 = screen.getByTestId('cover-5')
    const cover6 = screen.getByTestId('cover-6')
    mockRect(cover0, 100, 100)
    mockRect(cover1, 276, 100)
    mockRect(cover2, 452, 100)
    mockRect(cover5, 100, 355.6)
    mockRect(cover6, 276, 355.6)

    const rendersBefore = renderItem.mock.calls.length
    fireEvent.pointerMove(scroller, { clientX: 180, clientY: 180, pointerType: 'mouse' })
    flushRaf()

    expect(parseFloat(cover0.style.scale)).toBeCloseTo(1.07, 4)
    expect(cover0.style.translate).toContain('-4')
    expect(cover0.style.filter).toBe('brightness(1.055)')
    expect(parseFloat(cover1.style.scale)).toBeGreaterThan(1.01)
    expect(parseFloat(cover1.style.scale)).toBeLessThan(1.02)
    expect(cover5.style.scale).toBe('')
    expect(cover2.style.scale).toBe('')
    expect(cover6.style.scale).toBe('')
    expect(renderItem).toHaveBeenCalledTimes(rendersBefore)

    fireEvent.pointerMove(scroller, { clientX: 532, clientY: 180, pointerType: 'mouse' })
    flushRaf()
    expect(cover0.style.scale).toBe('')
    expect(parseFloat(cover1.style.scale)).toBeCloseTo(1.0123, 3)
    expect(parseFloat(cover2.style.scale)).toBeCloseTo(1.07, 4)

    fireEvent.scroll(scroller)
    expect(cover2.style.scale).toBe('')
    expect(cover2.style.translate).toBe('')
    expect(cover2.style.filter).toBe('')
    expect(cover2.style.boxShadow).toBe('')

    fireEvent.pointerMove(scroller, { clientX: 180, clientY: 180, pointerType: 'mouse' })
    flushRaf()
    expect(parseFloat(cover0.style.scale)).toBeCloseTo(1.07, 4)
    fireEvent.pointerLeave(scroller)
    expect(cover0.style.scale).toBe('')
    expect(cover0.style.translate).toBe('')
  })

  it('触摸、低性能、减少动态或拖动排序时不启用近邻 hover', () => {
    const rafQueue: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    const flushRaf = () => {
      act(() => {
        for (const cb of rafQueue.splice(0)) cb(0)
      })
    }
    const items: Item[] = Array.from({ length: 12 }, (_, i) => ({ id: `item-${i}` }))
    const renderGrid = (
      reorderPreview = null as null | { draggingKey: string; order: string[] }
    ) => (
      <VirtualCoverGrid
        items={items}
        itemKey={(item) => item.id}
        reorderPreview={reorderPreview}
        renderItem={(item, index) => (
          <div data-testid={`cover-${index}`} className="grid-neighbor-cover">
            {item.id}
          </div>
        )}
      />
    )
    const { container, rerender } = render(renderGrid())
    const scroller = container.querySelector<HTMLElement>('[data-virtual-cover-grid]')!
    const cover0 = screen.getByTestId('cover-0')
    vi.spyOn(cover0, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 100,
      width: 160,
      height: 160,
      right: 260,
      bottom: 260,
      x: 100,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect)

    fireEvent.pointerMove(scroller, { clientX: 180, clientY: 180, pointerType: 'touch' })
    flushRaf()
    expect(cover0.style.scale).toBe('')

    document.documentElement.classList.add('low-performance')
    fireEvent.pointerMove(scroller, { clientX: 180, clientY: 180, pointerType: 'mouse' })
    flushRaf()
    expect(cover0.style.scale).toBe('')
    document.documentElement.classList.remove('low-performance')

    fireEvent.pointerMove(scroller, { clientX: 180, clientY: 180, pointerType: 'mouse' })
    flushRaf()
    expect(parseFloat(cover0.style.scale)).toBeCloseTo(1.07, 4)

    rerender(renderGrid({ draggingKey: 'item-0', order: ['item-1', 'item-0'] }))
    expect(cover0.style.scale).toBe('')
    fireEvent.pointerMove(scroller, { clientX: 180, clientY: 180, pointerType: 'mouse' })
    flushRaf()
    expect(cover0.style.scale).toBe('')
  })
})
