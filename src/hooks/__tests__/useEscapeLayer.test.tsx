import { describe, it, expect, vi } from 'vitest'
import { fireEvent, renderHook } from '../../test/utils'
import { getEscapeLayerCount, pushEscapeHandler, useEscapeLayer } from '../useEscapeLayer'

describe('useEscapeLayer', () => {
  it('后登记的层优先响应，并在消费后阻止事件继续传播', () => {
    const bottom = vi.fn()
    const top = vi.fn()
    const otherCapture = vi.fn()
    window.addEventListener('keydown', otherCapture, true)

    const first = renderHook(() => useEscapeLayer(true, bottom))
    const second = renderHook(() => useEscapeLayer(true, top))
    expect(getEscapeLayerCount()).toBe(2)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(top).toHaveBeenCalledTimes(1)
    expect(bottom).not.toHaveBeenCalled()
    expect(otherCapture).not.toHaveBeenCalled()

    // 顶层卸载后，下一次 Esc 交给下一层
    second.unmount()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(top).toHaveBeenCalledTimes(1)
    expect(bottom).toHaveBeenCalledTimes(1)

    first.unmount()
    window.removeEventListener('keydown', otherCapture, true)
    expect(getEscapeLayerCount()).toBe(0)
  })

  it('active=false 不登记；handler 始终读取最新闭包', () => {
    const oldHandler = vi.fn()
    const newHandler = vi.fn()
    const { rerender, unmount } = renderHook(
      ({ active, handler }) => useEscapeLayer(active, handler),
      { initialProps: { active: false, handler: oldHandler } }
    )
    expect(getEscapeLayerCount()).toBe(0)

    rerender({ active: true, handler: oldHandler })
    expect(getEscapeLayerCount()).toBe(1)
    rerender({ active: true, handler: newHandler })
    expect(getEscapeLayerCount()).toBe(1)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(oldHandler).not.toHaveBeenCalled()
    expect(newHandler).toHaveBeenCalledTimes(1)

    rerender({ active: false, handler: newHandler })
    expect(getEscapeLayerCount()).toBe(0)
    unmount()
  })

  it('非 Escape 按键不消费', () => {
    const handler = vi.fn()
    const { unmount } = renderHook(() => useEscapeLayer(true, handler))
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(handler).not.toHaveBeenCalled()
    unmount()
  })

  it('IME 组合输入中的 Escape 不关闭浮层', () => {
    const handler = vi.fn()
    const { unmount } = renderHook(() => useEscapeLayer(true, handler))
    fireEvent.keyDown(window, { key: 'Escape', isComposing: true })
    expect(handler).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(handler).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('pushEscapeHandler 返回的注销函数可手动移除', () => {
    const handler = vi.fn()
    const off = pushEscapeHandler(handler)
    expect(getEscapeLayerCount()).toBe(1)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(handler).toHaveBeenCalledTimes(1)
    off()
    expect(getEscapeLayerCount()).toBe(0)
  })
})
