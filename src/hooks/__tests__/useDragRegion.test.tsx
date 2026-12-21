import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import { useDragRegion } from '../useDragRegion'

const mocks = vi.hoisted(() => ({
  startDragging: vi.fn(),
}))

// 这组用例覆盖 Windows 行为：延迟到指针移动超过阈值才开始系统拖动
vi.mock('../../utils/platform', () => ({ isWindows: true }))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ startDragging: mocks.startDragging }),
}))

function Harness({ onDoubleClick }: { onDoubleClick?: () => void }) {
  useDragRegion()
  return (
    <div data-drag-region data-testid="region">
      <div data-testid="cover" onDoubleClick={onDoubleClick}>
        封面
      </div>
      <button type="button" data-testid="button">
        按钮
      </button>
    </div>
  )
}

describe('useDragRegion', () => {
  beforeEach(() => {
    mocks.startDragging.mockResolvedValue(undefined)
  })

  it('按下不立即拖窗口：双击封面（含轻微手抖）不会吞掉 doubleClick，也不会触发 startDragging', () => {
    const onDoubleClick = vi.fn()
    render(<Harness onDoubleClick={onDoubleClick} />)
    const cover = screen.getByTestId('cover')

    // 两次按下 / 抬起之间仅有 3px 抖动，低于 6px 拖动阈值
    for (let i = 0; i < 2; i += 1) {
      fireEvent.mouseDown(cover, { button: 0, clientX: 100, clientY: 100 })
      fireEvent.mouseMove(window, { buttons: 1, clientX: 103, clientY: 100 })
      fireEvent.mouseUp(window)
    }
    fireEvent.doubleClick(cover)

    expect(mocks.startDragging).not.toHaveBeenCalled()
    expect(onDoubleClick).toHaveBeenCalledTimes(1)
  })

  it('指针移动超过 6px 后才开始拖动，且同一次按下只触发一次', async () => {
    render(<Harness />)
    const cover = screen.getByTestId('cover')

    fireEvent.mouseDown(cover, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 105, clientY: 100 })
    expect(mocks.startDragging).not.toHaveBeenCalled()

    fireEvent.mouseMove(window, { buttons: 1, clientX: 110, clientY: 100 })
    expect(mocks.startDragging).toHaveBeenCalledTimes(1)

    fireEvent.mouseMove(window, { buttons: 1, clientX: 140, clientY: 100 })
    expect(mocks.startDragging).toHaveBeenCalledTimes(1)
    await act(async () => {
      await Promise.resolve()
    })
  })

  it('交互元素不参与窗口拖动', () => {
    render(<Harness />)
    const button = screen.getByTestId('button')

    fireEvent.mouseDown(button, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 40, clientY: 10 })

    expect(mocks.startDragging).not.toHaveBeenCalled()
  })
})
