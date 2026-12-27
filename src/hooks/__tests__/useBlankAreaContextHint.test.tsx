import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, createEvent, act } from '@testing-library/react'
import {
  useBlankAreaContextHint,
  BLANK_AREA_CONTEXT_HINT,
  BLANK_AREA_CONTEXT_HINTS,
  BLANK_AREA_CONTEXT_HINTS_EN,
  BLANK_AREA_CONTEXT_HINT_DURATION_MS,
} from '../useBlankAreaContextHint'
import { useLanguageStore } from '../../stores/languageStore'

const { toastMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), { dismiss: vi.fn() }),
}))
vi.mock('sonner', () => ({
  toast: toastMock,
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
    useLanguageStore.setState({ language: 'zh' })
  })

  it('空白处右键阻止 WebView 原生菜单，每次右键独立追加可叠放的提示', () => {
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
      const firstCall = toastMock.mock.calls[0]
      expect(BLANK_AREA_CONTEXT_HINTS).toContain(firstCall[0])
      expect(firstCall[1]).toEqual({
        duration: BLANK_AREA_CONTEXT_HINT_DURATION_MS,
      })
      expect(firstCall[1]).not.toHaveProperty('id')

      // 再次右键追加新提示，不复用固定 id，也不会连续显示同一句
      const secondEvent = createEvent.contextMenu(blank)
      fireEvent(blank, secondEvent)
      const secondCall = toastMock.mock.calls[1]
      expect(secondCall[0]).not.toBe(firstCall[0])
      expect(secondCall[1]).toEqual(firstCall[1])
      expect(toastMock.dismiss).not.toHaveBeenCalled()
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('英文模式下右键提示走英文提示池，且中英文池逐条对齐', () => {
    useLanguageStore.setState({ language: 'en' })
    try {
      render(<Demo />)
      fireEvent.contextMenu(screen.getByTestId('blank'))
      const shown = toastMock.mock.calls[0][0] as string
      expect(BLANK_AREA_CONTEXT_HINTS_EN.length).toBe(BLANK_AREA_CONTEXT_HINTS.length)
      expect(BLANK_AREA_CONTEXT_HINTS_EN).toContain(shown)
      expect(shown).not.toMatch(/[\u4e00-\u9fff]/)
    } finally {
      act(() => useLanguageStore.setState({ language: 'zh' }))
    }
  })

  it('已有自定义右键菜单的区域不重复弹提示', () => {
    render(<Demo />)
    fireEvent.contextMenu(screen.getByTestId('handled'))
    expect(toastMock).not.toHaveBeenCalled()
  })

  it('输入框保留原生右键菜单', () => {
    render(<Demo />)
    const input = screen.getByTestId('input')
    const event = createEvent.contextMenu(input)
    fireEvent(input, event)

    expect(event.defaultPrevented).toBe(false)
    expect(toastMock).not.toHaveBeenCalled()
  })
})
