import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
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

describe('MacFullscreenExitHint', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fullscreen = true
    mocks.isFullscreen.mockImplementation(async () => mocks.fullscreen)
    mocks.setFullscreen.mockImplementation(async (value: boolean) => {
      mocks.fullscreen = value
    })
    mocks.onResized.mockResolvedValue(() => {})
    delete document.documentElement.dataset[MAC_FULLSCREEN_ATTR]
  })

  it('全屏时悬停顶栏空白显示「双击退出全屏」，双击调用 setFullscreen(false)', async () => {
    render(<Harness />)
    await flushEffects()

    expect(document.documentElement.dataset[MAC_FULLSCREEN_ATTR]).toBe('true')

    const blank = screen.getByTestId('blank')
    fireEvent.mouseMove(blank, { clientX: 120, clientY: 28 })
    expect(screen.getByRole('tooltip')).toHaveTextContent('双击退出全屏')

    fireEvent.doubleClick(blank, { clientX: 120, clientY: 28 })
    await flushEffects()

    expect(mocks.setFullscreen).toHaveBeenCalledWith(false)
    expect(document.documentElement.dataset[MAC_FULLSCREEN_ATTR]).toBeUndefined()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('交互元素和顶栏以外的区域不显示提示，也不触发退出', async () => {
    render(<Harness />)
    await flushEffects()

    const button = screen.getByTestId('button')
    const outside = screen.getByTestId('outside')

    fireEvent.mouseMove(button, { clientX: 120, clientY: 28 })
    fireEvent.mouseMove(outside, { clientX: 120, clientY: 28 })
    fireEvent.mouseMove(screen.getByTestId('blank'), { clientX: 120, clientY: 120 })

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    fireEvent.doubleClick(button, { clientX: 120, clientY: 28 })
    fireEvent.doubleClick(outside, { clientX: 120, clientY: 28 })
    expect(mocks.setFullscreen).not.toHaveBeenCalled()
  })

  it('非全屏时不显示提示，也不拦截双击', async () => {
    mocks.fullscreen = false
    render(<Harness />)
    await flushEffects()

    fireEvent.mouseMove(screen.getByTestId('blank'), { clientX: 120, clientY: 28 })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    fireEvent.doubleClick(screen.getByTestId('blank'), { clientX: 120, clientY: 28 })
    expect(mocks.setFullscreen).not.toHaveBeenCalled()
  })
})
