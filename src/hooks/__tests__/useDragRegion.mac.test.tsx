import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import { useDragRegion } from '../useDragRegion'

const mocks = vi.hoisted(() => ({
  startDragging: vi.fn(),
  toggleMaximize: vi.fn(),
  invoke: vi.fn(),
}))

// 覆盖 macOS 原生「按下即拖」路径，验证不会把拖动后的下一次点击误判成双击
vi.mock('../../utils/platform', () => ({ isWindows: false, isMacOS: true }))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mocks.invoke(...args),
}))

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
      标题栏拖动区
    </div>
  )
}

describe('useDragRegion - macOS 原生拖动', () => {
  beforeEach(() => {
    mocks.startDragging.mockResolvedValue(undefined)
    mocks.toggleMaximize.mockResolvedValue(undefined)
    mocks.invoke.mockResolvedValue(undefined)
    mocks.startDragging.mockClear()
    mocks.toggleMaximize.mockClear()
    mocks.invoke.mockClear()
    delete document.documentElement.dataset.macNativeFullscreen
  })

  it('按下即拖后短时间内再次点击，不会误判为顶栏双击最大化', async () => {
    render(<Harness />)
    const region = screen.getByTestId('region')

    fireEvent.mouseDown(region, { button: 0, detail: 1, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 30 })
    expect(mocks.invoke).toHaveBeenCalledWith('start_mac_window_drag')
    expect(mocks.startDragging).not.toHaveBeenCalled()

    fireEvent.mouseDown(region, { button: 0, detail: 1, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 30 })

    expect(mocks.invoke).toHaveBeenCalledTimes(2)
    expect(mocks.startDragging).not.toHaveBeenCalled()
    expect(mocks.toggleMaximize).not.toHaveBeenCalled()
    await act(async () => {
      await Promise.resolve()
    })
  })
  it('macOS Ctrl+点击是系统右键手势，不启动窗口拖动也不阻止 contextmenu', () => {
    render(<Harness />)
    const region = screen.getByTestId('region')

    fireEvent.mouseDown(region, { button: 0, ctrlKey: true, detail: 1, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, ctrlKey: true, clientX: 300, clientY: 30 })

    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.startDragging).not.toHaveBeenCalled()
  })
})
