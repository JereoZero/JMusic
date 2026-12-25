import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, act } from '../../test/utils'
import ContextMenuHoverHint from '../ContextMenuHoverHint'

function moveTo(target: Element, x = 120, y = 80) {
  const move = new MouseEvent('pointermove', {
    bubbles: true,
    clientX: x,
    clientY: y,
  })
  Object.defineProperty(move, 'pointerType', { value: 'mouse' })
  act(() => {
    target.dispatchEvent(move)
  })
}

describe('ContextMenuHoverHint', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('只在会触发空白右键趣味提示的 data-fun-context-hint 区域显示「试一下右键」，按下鼠标即隐藏', () => {
    vi.useFakeTimers()
    render(<ContextMenuHoverHint />)
    const funArea = document.createElement('div')
    funArea.setAttribute('data-fun-context-hint', '')
    const blank = document.createElement('div')
    funArea.appendChild(blank)
    document.body.appendChild(funArea)

    moveTo(blank)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()

    act(() => {
      vi.advanceTimersByTime(350)
    })
    const hint = document.querySelector('[role="tooltip"]') as HTMLElement
    expect(hint).not.toBeNull()
    expect(hint.textContent).toBe('试一下右键')
    expect(hint.style.left).toBe('134px')
    expect(hint.style.top).toBe('98px')
    // 复用标准 Tooltip 的基类 / 圆角 / 层级，不再保留独立样式
    expect(hint.className).toContain('app-tooltip')
    expect(hint.className).toContain('z-[9999]')
    expect(hint.className).toContain('rounded-xl')
    expect(hint.className).toContain('px-4 py-2')

    fireEvent.pointerDown(blank)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('自带右键菜单的 data-context-hint 区域和按钮不显示该提示', () => {
    vi.useFakeTimers()
    render(<ContextMenuHoverHint />)
    const funArea = document.createElement('div')
    funArea.setAttribute('data-fun-context-hint', '')
    const menuArea = document.createElement('div')
    menuArea.setAttribute('data-context-hint', '')
    const button = document.createElement('button')
    funArea.append(menuArea, button)
    document.body.appendChild(funArea)

    moveTo(menuArea)
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()

    moveTo(button)
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })
})
