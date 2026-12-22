import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import { useDragRegion } from '../useDragRegion'
import { MAC_FULLSCREEN_ATTR } from '../../utils/fullscreenExit'

const mocks = vi.hoisted(() => ({
  startDragging: vi.fn(),
}))

vi.mock('../../utils/platform', () => ({ isWindows: false, isMacOS: true }))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ startDragging: mocks.startDragging }),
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
    delete document.documentElement.dataset[MAC_FULLSCREEN_ATTR]
  })

  afterEach(() => {
    delete document.documentElement.dataset[MAC_FULLSCREEN_ATTR]
  })

  it('全屏时跳过 startDragging，把双击留给退出全屏', () => {
    document.documentElement.dataset[MAC_FULLSCREEN_ATTR] = 'true'
    render(<Harness />)
    fireEvent.mouseDown(screen.getByTestId('blank'), { button: 0, clientX: 100, clientY: 20 })
    expect(mocks.startDragging).not.toHaveBeenCalled()
  })

  it('非全屏时保持原有的按下即拖动', () => {
    render(<Harness />)
    fireEvent.mouseDown(screen.getByTestId('blank'), { button: 0, clientX: 100, clientY: 20 })
    expect(mocks.startDragging).toHaveBeenCalledTimes(1)
  })
})
