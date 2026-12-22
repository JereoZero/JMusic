import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, createEvent } from '@testing-library/react'
import { toast } from 'sonner'
import { useBlankAreaContextHint, BLANK_AREA_CONTEXT_HINT } from '../useBlankAreaContextHint'

vi.mock('sonner', () => ({
  toast: vi.fn(),
}))

function Demo() {
  useBlankAreaContextHint()
  return (
    <div>
      <div data-testid="blank">空白区域</div>
      <div data-testid="handled" onContextMenu={(e) => e.preventDefault()}>
        已有自定义菜单
      </div>
      <input data-testid="input" />
    </div>
  )
}

describe('useBlankAreaContextHint', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('空白处右键阻止 WebView 原生菜单并提示一句轻文案', () => {
    render(<Demo />)
    const blank = screen.getByTestId('blank')
    const event = createEvent.contextMenu(blank)
    fireEvent(blank, event)

    expect(event.defaultPrevented).toBe(true)
    expect(toast).toHaveBeenCalledWith(BLANK_AREA_CONTEXT_HINT, {
      id: 'blank-area-context-hint',
      duration: 1800,
    })
  })

  it('已有自定义右键菜单的区域不重复弹提示', () => {
    render(<Demo />)
    fireEvent.contextMenu(screen.getByTestId('handled'))
    expect(toast).not.toHaveBeenCalled()
  })

  it('输入框保留原生右键菜单', () => {
    render(<Demo />)
    const input = screen.getByTestId('input')
    const event = createEvent.contextMenu(input)
    fireEvent(input, event)

    expect(event.defaultPrevented).toBe(false)
    expect(toast).not.toHaveBeenCalled()
  })
})
