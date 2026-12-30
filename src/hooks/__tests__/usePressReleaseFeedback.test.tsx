import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRESS_RELEASE_MS, usePressReleaseFeedback } from '../usePressReleaseFeedback'

function firePointer(target: EventTarget, type: 'pointerdown' | 'pointerup', button = 0) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button }))
}

function fireKey(target: EventTarget, type: 'keydown' | 'keyup', key: string) {
  target.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, key }))
}

describe('usePressReleaseFeedback', () => {
  let button: HTMLButtonElement

  beforeEach(() => {
    vi.useFakeTimers()
    button = document.createElement('button')
    button.textContent = '操作'
    document.body.appendChild(button)
  })

  afterEach(() => {
    vi.useRealTimers()
    button.remove()
    document.documentElement.classList.remove('low-performance')
  })

  it('指针完整按下并松开后挂上短暂的回弹属性，超时后自动移除', () => {
    renderHook(() => usePressReleaseFeedback())

    firePointer(button, 'pointerdown')
    expect(button.hasAttribute('data-press-release')).toBe(false)

    firePointer(button, 'pointerup')
    expect(button.hasAttribute('data-press-release')).toBe(true)

    act(() => {
      vi.advanceTimersByTime(PRESS_RELEASE_MS - 1)
    })
    expect(button.hasAttribute('data-press-release')).toBe(true)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(button.hasAttribute('data-press-release')).toBe(false)
  })

  it('取消按下、按出控件后松开、禁用按钮都不触发回弹', () => {
    renderHook(() => usePressReleaseFeedback())
    const outside = document.createElement('div')
    document.body.appendChild(outside)

    firePointer(button, 'pointerdown')
    button.dispatchEvent(new MouseEvent('pointercancel', { bubbles: true }))
    firePointer(button, 'pointerup')
    expect(button.hasAttribute('data-press-release')).toBe(false)

    firePointer(button, 'pointerdown')
    firePointer(outside, 'pointerup')
    expect(button.hasAttribute('data-press-release')).toBe(false)

    button.disabled = true
    firePointer(button, 'pointerdown')
    firePointer(button, 'pointerup')
    expect(button.hasAttribute('data-press-release')).toBe(false)
    outside.remove()
  })

  it('支持空格与回车的键盘点击，并忽略非主键和低性能模式', () => {
    renderHook(() => usePressReleaseFeedback())

    fireKey(button, 'keydown', ' ')
    fireKey(button, 'keyup', ' ')
    expect(button.hasAttribute('data-press-release')).toBe(true)
    act(() => {
      vi.advanceTimersByTime(PRESS_RELEASE_MS)
    })

    fireKey(button, 'keydown', 'Enter')
    fireKey(button, 'keyup', 'Enter')
    expect(button.hasAttribute('data-press-release')).toBe(true)

    act(() => {
      vi.advanceTimersByTime(PRESS_RELEASE_MS)
    })
    document.documentElement.classList.add('low-performance')
    firePointer(button, 'pointerdown')
    firePointer(button, 'pointerup')
    expect(button.hasAttribute('data-press-release')).toBe(false)
  })
})
