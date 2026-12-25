import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import MacFullscreenExitHint from '../MacFullscreenExitHint'
import { MAC_FULLSCREEN_ATTR } from '../../utils/fullscreenExit'

const mocks = vi.hoisted(() => ({
  fullscreen: true,
  isFullscreen: vi.fn(),
  setFullscreen: vi.fn(),
  onResized: vi.fn(),
}))

vi.mock('../../utils/platform', () => ({ isMacOS: true, isWindows: false }))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    isFullscreen: mocks.isFullscreen,
    setFullscreen: mocks.setFullscreen,
    onResized: mocks.onResized,
  }),
}))

function Harness() {
  return (
    <>
      <MacFullscreenExitHint />
      <div data-drag-region>
        <div data-testid="blank">空白</div>
        <button type="button" data-testid="button">
          按钮
        </button>
      </div>
      <div data-testid="outside">内容</div>
    </>
  )
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve()
  })
}

function movePointer(target: Element, x = 120, y = 28) {
  const move = new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y })
  Object.defineProperty(move, 'pointerType', { value: 'mouse' })
  act(() => {
    target.dispatchEvent(move)
  })
}

describe('MacFullscreenExitHint', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
    mocks.fullscreen = true
    mocks.isFullscreen.mockImplementation(async () => mocks.fullscreen)
    mocks.setFullscreen.mockImplementation(async (value: boolean) => {
      mocks.fullscreen = value
    })
    mocks.onResized.mockResolvedValue(() => {})
    delete document.documentElement.dataset[MAC_FULLSCREEN_ATTR]
  })

  it('全屏时停在顶栏空白 350ms 后显示「双击退出全屏」，双击调用 setFullscreen(false)', async () => {
    render(<Harness />)
    await flushEffects()

    expect(document.documentElement.dataset[MAC_FULLSCREEN_ATTR]).toBe('true')

    vi.useFakeTimers()
    const blank = screen.getByTestId('blank')
    movePointer(blank)
    // 未到 350ms 不显示
    act(() => {
      vi.advanceTimersByTime(349)
    })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(1)
    })
    const hint = screen.getByRole('tooltip')
    expect(hint).toHaveTextContent('双击退出全屏')
    expect(hint.className).toContain('app-tooltip')
    expect(hint.className).toContain('z-[9999]')

    fireEvent.doubleClick(blank, { clientX: 120, clientY: 28 })
    await flushEffects()

    expect(mocks.setFullscreen).toHaveBeenCalledWith(false)
    expect(document.documentElement.dataset[MAC_FULLSCREEN_ATTR]).toBeUndefined()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('交互元素和顶栏以外的区域不显示提示，也不触发退出', async () => {
    render(<Harness />)
    await flushEffects()
    vi.useFakeTimers()

    const button = screen.getByTestId('button')
    const outside = screen.getByTestId('outside')

    movePointer(button)
    movePointer(outside)
    movePointer(screen.getByTestId('blank'), 120, 120)
    act(() => {
      vi.advanceTimersByTime(350)
    })

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    fireEvent.doubleClick(button, { clientX: 120, clientY: 28 })
    fireEvent.doubleClick(outside, { clientX: 120, clientY: 28 })
    expect(mocks.setFullscreen).not.toHaveBeenCalled()
  })

  it('非全屏时不显示提示，也不拦截双击', async () => {
    mocks.fullscreen = false
    render(<Harness />)
    await flushEffects()
    vi.useFakeTimers()

    movePointer(screen.getByTestId('blank'))
    act(() => {
      vi.advanceTimersByTime(350)
    })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    fireEvent.doubleClick(screen.getByTestId('blank'), { clientX: 120, clientY: 28 })
    expect(mocks.setFullscreen).not.toHaveBeenCalled()
  })
})
