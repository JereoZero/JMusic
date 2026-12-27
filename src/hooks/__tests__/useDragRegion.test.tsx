import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import { useDragRegion } from '../useDragRegion'

const mocks = vi.hoisted(() => ({
  startDragging: vi.fn(),
  toggleMaximize: vi.fn(),
}))

// 这组用例覆盖 Windows 行为：延迟到指针移动超过阈值才开始系统拖动
vi.mock('../../utils/platform', () => ({ isWindows: true, isMacOS: false }))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    startDragging: mocks.startDragging,
    toggleMaximize: mocks.toggleMaximize,
  }),
}))

function Harness({
  onDoubleClick,
  enabled = true,
}: {
  onDoubleClick?: () => void
  enabled?: boolean
}) {
  useDragRegion(enabled)
  return (
    <div data-drag-region data-testid="region">
      <div data-testid="cover" onDoubleClick={onDoubleClick}>
        封面
      </div>
      <button type="button" data-testid="button">
        按钮
      </button>
      <div data-testid="mini" data-mini-player-root>
        mini
      </div>
      <div data-testid="lower">下方拖动区</div>
    </div>
  )
}

describe('useDragRegion', () => {
  beforeEach(() => {
    mocks.startDragging.mockResolvedValue(undefined)
    mocks.toggleMaximize.mockResolvedValue(undefined)
    mocks.startDragging.mockClear()
    mocks.toggleMaximize.mockClear()
  })

  it('按下不立即拖窗口：双击封面（含轻微手抖）不会吞掉 doubleClick，也不会触发 startDragging', () => {
    const onDoubleClick = vi.fn()
    render(<Harness onDoubleClick={onDoubleClick} />)
    const cover = screen.getByTestId('cover')

    // 两次按下 / 抬起之间仅有 3px 抖动，低于 6px 拖动阈值
    for (let i = 0; i < 2; i += 1) {
      fireEvent.mouseDown(cover, { button: 0, clientX: 100, clientY: 150 })
      fireEvent.mouseMove(window, { buttons: 1, clientX: 103, clientY: 150 })
      fireEvent.mouseUp(window)
    }
    fireEvent.doubleClick(cover, { clientY: 150 })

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

  it('双击顶栏空白区域（第二下按下 / 抬起未移动）切换最大化与还原', () => {
    render(<Harness />)
    const region = screen.getByTestId('region')

    fireEvent.mouseDown(region, { button: 0, detail: 1, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 30 })
    fireEvent.mouseDown(region, { button: 0, detail: 2, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 30 })

    expect(mocks.toggleMaximize).toHaveBeenCalledTimes(1)
    expect(mocks.startDragging).not.toHaveBeenCalled()
  })

  it('不依赖 detail=2：两次按下时间相近、位移在手抖容差内也能触发最大化', () => {
    render(<Harness />)
    const region = screen.getByTestId('region')

    fireEvent.mouseDown(region, { button: 0, detail: 1, clientX: 300, clientY: 36 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 36 })
    // 第二下偏移 8px / 6px（总位移 10px，在 12px 双击半径内），WebView 可能不给 detail=2
    fireEvent.mouseDown(region, { button: 0, detail: 1, clientX: 308, clientY: 42 })
    fireEvent.mouseUp(window, { button: 0, clientX: 308, clientY: 42 })

    expect(mocks.toggleMaximize).toHaveBeenCalledTimes(1)
  })

  it('顶栏双击区域向下放宽到 120px 内、且第二下抬起有 8px 内抖动仍生效', () => {
    render(<Harness />)
    const region = screen.getByTestId('region')

    fireEvent.mouseDown(region, { button: 0, detail: 1, clientX: 300, clientY: 110 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 110 })
    fireEvent.mouseDown(region, { button: 0, detail: 1, clientX: 300, clientY: 110 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 300, clientY: 116 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 116 })

    expect(mocks.toggleMaximize).toHaveBeenCalledTimes(1)
  })

  it('浏览器原生 dblclick 作为兜底可触发一次最大化，不与 mouseup 路径重复', () => {
    render(<Harness />)
    const region = screen.getByTestId('region')

    fireEvent.mouseDown(region, { button: 0, detail: 1, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 30 })
    fireEvent.mouseDown(region, { button: 0, detail: 2, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 30 })
    fireEvent.doubleClick(region, { button: 0, clientX: 300, clientY: 30 })

    expect(mocks.toggleMaximize).toHaveBeenCalledTimes(1)
  })

  it('顶栏交互按钮、下方区域和 mini 窗口不触发顶栏双击最大化', () => {
    render(<Harness />)

    const button = screen.getByTestId('button')
    fireEvent.mouseDown(button, { button: 0, detail: 2, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 30 })

    const lower = screen.getByTestId('lower')
    fireEvent.mouseDown(lower, { button: 0, detail: 2, clientX: 300, clientY: 300 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 300 })

    const mini = screen.getByTestId('mini')
    fireEvent.mouseDown(mini, { button: 0, detail: 2, clientX: 300, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 300, clientY: 30 })

    expect(mocks.toggleMaximize).not.toHaveBeenCalled()
  })

  it('第二下按下后明显拖动则取消最大化', () => {
    render(<Harness />)
    const region = screen.getByTestId('region')

    fireEvent.mouseDown(region, { button: 0, detail: 2, clientX: 300, clientY: 30 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 310, clientY: 30 })
    fireEvent.mouseUp(window, { button: 0, clientX: 310, clientY: 30 })

    expect(mocks.toggleMaximize).not.toHaveBeenCalled()
  })

  it('enabled=false 时不监听窗口拖动（供启动 Mini 在离开阶段卸载监听）', () => {
    render(<Harness enabled={false} />)
    const cover = screen.getByTestId('cover')

    fireEvent.mouseDown(cover, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 140, clientY: 100 })

    expect(mocks.startDragging).not.toHaveBeenCalled()
  })
})
