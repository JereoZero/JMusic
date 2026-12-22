import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, createEvent } from '@testing-library/react'
import { toast } from 'sonner'
import {
  useBlankAreaContextHint,
  BLANK_AREA_CONTEXT_HINT,
  BLANK_AREA_CONTEXT_HINTS,
  BLANK_AREA_CONTEXT_HINT_DURATION_MS,
} from '../useBlankAreaContextHint'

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

  it('空白处右键阻止 WebView 原生菜单，并在同一 id 上随机替换提示', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      render(<Demo />)
      const blank = screen.getByTestId('blank')
      const event = createEvent.contextMenu(blank)
      fireEvent(blank, event)

      expect(event.defaultPrevented).toBe(true)
      expect(BLANK_AREA_CONTEXT_HINT).toBe('JlocalMusic 就想简单听个歌怎么了？')
      expect(BLANK_AREA_CONTEXT_HINTS.length).toBeGreaterThanOrEqual(30)
      expect(BLANK_AREA_CONTEXT_HINT_DURATION_MS).toBe(2300)
      const firstCall = vi.mocked(toast).mock.calls[0]
      expect(BLANK_AREA_CONTEXT_HINTS).toContain(firstCall[0])
      expect(firstCall[1]).toEqual({
        id: 'blank-area-context-hint',
        duration: BLANK_AREA_CONTEXT_HINT_DURATION_MS,
      })

      // 再次右键仍复用同一个 sonner id，但不会连续显示同一句
      const secondEvent = createEvent.contextMenu(blank)
      fireEvent(blank, secondEvent)
      const secondCall = vi.mocked(toast).mock.calls[1]
      expect(secondCall[0]).not.toBe(firstCall[0])
      expect(secondCall[1]).toEqual(firstCall[1])
    } finally {
      randomSpy.mockRestore()
    }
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
