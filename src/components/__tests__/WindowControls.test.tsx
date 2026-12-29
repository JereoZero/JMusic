import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../test/utils'
import WindowControls from '../WindowControls'

const mocks = vi.hoisted(() => ({
  win: {
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
    isMaximized: vi.fn(),
    onResized: vi.fn(),
  },
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => mocks.win,
}))

vi.mock('../../utils/platform', () => ({
  isWindows: true,
  isMacOS: false,
}))

describe('WindowControls', () => {
  beforeEach(() => {
    mocks.win.minimize.mockResolvedValue(undefined)
    mocks.win.toggleMaximize.mockResolvedValue(undefined)
    mocks.win.close.mockResolvedValue(undefined)
    mocks.win.isMaximized.mockResolvedValue(false)
    mocks.win.onResized.mockResolvedValue(vi.fn())
  })

  it('右上角提供最小化 / 最大化 / 关闭按钮并调用窗口 API', () => {
    render(<WindowControls />)

    const group = screen.getByRole('group', { name: '窗口控制' })
    expect(group).toBeInTheDocument()
    // 贴近窗口右上角（原 top 14px / right 12px 偏靠下）
    expect(group).toHaveClass('top-1', 'right-1.5')
    expect(group).toHaveClass('gap-1')
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveClass('h-8', 'w-8')
    }
    fireEvent.click(screen.getByRole('button', { name: '最小化' }))
    expect(mocks.win.minimize).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '最大化' }))
    expect(mocks.win.toggleMaximize).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '关闭窗口' }))
    expect(mocks.win.close).toHaveBeenCalledTimes(1)
  })

  it('传入 onWindowsMaximize 时最大化按钮走自定义行为，不再切换系统最大化', () => {
    const onMaximize = vi.fn()
    render(<WindowControls onWindowsMaximize={onMaximize} />)

    fireEvent.click(screen.getByRole('button', { name: '最大化' }))
    expect(onMaximize).toHaveBeenCalledTimes(1)
    expect(mocks.win.toggleMaximize).not.toHaveBeenCalled()
  })

  it('窗口最大化后按钮切换为「还原窗口」', async () => {
    mocks.win.isMaximized.mockResolvedValue(true)
    render(<WindowControls />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '还原窗口' })).toBeInTheDocument()
    })
  })
})
