import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, act } from '../../test/utils'
import ContextMenuHoverHint from '../ContextMenuHoverHint'

describe('ContextMenuHoverHint', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('悬停在有 data-context-hint 的区域后在鼠标旁提示「试一下右键」，按下鼠标或右键即隐藏', () => {
    vi.useFakeTimers()
    render(<ContextMenuHoverHint />)
    const target = document.createElement('div')
    target.setAttribute('data-context-hint', '')
    document.body.appendChild(target)

    const move = new MouseEvent('pointermove', {
      bubbles: true,
      clientX: 120,
      clientY: 80,
    })
    Object.defineProperty(move, 'pointerType', { value: 'mouse' })
    act(() => {
      target.dispatchEvent(move)
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()

    act(() => {
      vi.advanceTimersByTime(420)
    })
    const hint = document.querySelector('[role="tooltip"]') as HTMLElement
    expect(hint).not.toBeNull()
    expect(hint.textContent).toBe('试一下右键')
    expect(hint.style.left).toBe('134px')
    expect(hint.style.top).toBe('98px')

    fireEvent.pointerDown(target)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    target.remove()
  })
})
