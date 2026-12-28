import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import { createTauriCoreMock } from '../../test/tauriMocks'
import { useDragRegion } from '../useDragRegion'
import { MAC_FULLSCREEN_ATTR } from '../../utils/fullscreenExit'

const mocks = vi.hoisted(() => ({
  startDragging: vi.fn(),
  toggleMaximize: vi.fn(),
  invoke: vi.fn(),
}))

vi.mock('../../utils/platform', () => ({ isWindows: false, isMacOS: true }))

vi.mock('@tauri-apps/api/core', () =>
  createTauriCoreMock({ invoke: (...args: unknown[]) => mocks.invoke(...args) })
)

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    startDragging: mocks.startDragging,
    toggleMaximize: mocks.toggleMaximize,
  }),
}))

function Harness() {
  useDragRegion()
  return (
    <div data-drag-region data-testid="region">
      <div data-testid="blank">空白顶栏</div>
    </div>
  )
}

describe('useDragRegion macOS 全屏', () => {
  beforeEach(() => {
    mocks.startDragging.mockResolvedValue(undefined)
    mocks.toggleMaximize.mockResolvedValue(undefined)
    mocks.invoke.mockResolvedValue(undefined)
    mocks.startDragging.mockClear()
    mocks.toggleMaximize.mockClear()
    mocks.invoke.mockClear()
    delete document.documentElement.dataset[MAC_FULLSCREEN_ATTR]
  })

  afterEach(() => {
    delete document.documentElement.dataset[MAC_FULLSCREEN_ATTR]
  })

  it('全屏时跳过窗口拖动，把双击留给退出全屏', () => {
    document.documentElement.dataset[MAC_FULLSCREEN_ATTR] = 'true'
    render(<Harness />)
    fireEvent.mouseDown(screen.getByTestId('blank'), { button: 0, clientX: 100, clientY: 20 })
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.startDragging).not.toHaveBeenCalled()
  })

  it('非全屏时保持原有的按下即拖动', () => {
    render(<Harness />)
    fireEvent.mouseDown(screen.getByTestId('blank'), { button: 0, clientX: 100, clientY: 20 })
    expect(mocks.invoke).toHaveBeenCalledWith('start_mac_window_drag')
    expect(mocks.startDragging).not.toHaveBeenCalled()
  })

  it('非全屏时双击顶栏第二下不拖动，抬起调用 macOS 无动画最大化命令', () => {
    render(<Harness />)
    const blank = screen.getByTestId('blank')

    fireEvent.mouseDown(blank, { button: 0, detail: 1, clientX: 100, clientY: 20 })
    fireEvent.mouseUp(window, { button: 0, clientX: 100, clientY: 20 })
    fireEvent.mouseDown(blank, { button: 0, detail: 2, clientX: 100, clientY: 20 })
    fireEvent.mouseUp(window, { button: 0, clientX: 100, clientY: 20 })

    expect(mocks.invoke).toHaveBeenCalledWith('start_mac_window_drag')
    expect(mocks.invoke).toHaveBeenCalledWith('toggle_main_window_maximized_fast')
    expect(mocks.startDragging).not.toHaveBeenCalled()
  })

  it('原生全屏时双击顶栏不切换最大化，留给退出全屏逻辑', () => {
    document.documentElement.dataset[MAC_FULLSCREEN_ATTR] = 'true'
    render(<Harness />)
    const blank = screen.getByTestId('blank')

    fireEvent.mouseDown(blank, { button: 0, detail: 2, clientX: 100, clientY: 20 })
    fireEvent.mouseUp(window, { button: 0, clientX: 100, clientY: 20 })

    expect(mocks.toggleMaximize).not.toHaveBeenCalled()
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.startDragging).not.toHaveBeenCalled()
  })
})
