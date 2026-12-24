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
    // Windows 顶栏 60px，按钮改为 32×32 方块：top 14px 与左侧搜索栏垂直居中对齐
    expect(group).toHaveClass('top-[14px]')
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

  it('窗口最大化后按钮切换为「还原窗口」', async () => {
    mocks.win.isMaximized.mockResolvedValue(true)
    render(<WindowControls />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '还原窗口' })).toBeInTheDocument()
    })
  })
})
