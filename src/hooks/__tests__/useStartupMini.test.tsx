import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useStartupMini } from '../useStartupMini'

const mocks = vi.hoisted(() => ({
  invokeRaw: vi.fn(),
  win: {
    show: vi.fn(),
    setFocus: vi.fn(),
    isVisible: vi.fn(),
  },
  restoreStartupMiniPlayer: vi.fn(),
  reportFrontendLog: vi.fn(),
}))

vi.mock('../../utils/platform', () => ({ isMacOS: true }))
vi.mock('../../api/core', () => ({ invokeRaw: (...args: unknown[]) => mocks.invokeRaw(...args) }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => mocks.win,
}))
vi.mock('../../utils/startupMiniPlayer', () => ({
  restoreStartupMiniPlayer: (...args: unknown[]) => mocks.restoreStartupMiniPlayer(...args),
}))
vi.mock('../../utils/diagnostics', () => ({
  reportFrontendLog: (...args: unknown[]) => mocks.reportFrontendLog(...args),
}))

interface Options {
  nativeMiniChecked: boolean
  nativeMiniModeActive: boolean
  miniActive: boolean
  miniPhase: 'normal' | 'entering-mini' | 'mini' | 'exiting-mini'
  miniReady: boolean
  handleToggleMini: () => void
}

function baseOptions(overrides: Partial<Options> = {}): Options {
  return {
    nativeMiniChecked: true,
    nativeMiniModeActive: true,
    miniActive: false,
    miniPhase: 'normal',
    miniReady: false,
    handleToggleMini: vi.fn(),
    ...overrides,
  }
}

describe('useStartupMini', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.invokeRaw.mockResolvedValue('mini')
    mocks.win.show.mockResolvedValue(undefined)
    mocks.win.setFocus.mockResolvedValue(undefined)
    mocks.win.isVisible.mockResolvedValue(false)
  })

  it('macOS 启动模式为 mini：等原生能力检测完成后恢复当前曲并只进入一次 Mini', async () => {
    const handleToggleMini = vi.fn()
    const { rerender } = renderHook((options) => useStartupMini({ ...options, handleToggleMini }), {
      initialProps: baseOptions({ nativeMiniChecked: false }),
    })

    await waitFor(() => {
      expect(mocks.invokeRaw).toHaveBeenCalledWith('get_startup_interface_mode')
    })
    expect(handleToggleMini).not.toHaveBeenCalled()

    rerender(baseOptions({ nativeMiniChecked: true }))
    await waitFor(() => expect(handleToggleMini).toHaveBeenCalledTimes(1))
    expect(mocks.restoreStartupMiniPlayer).toHaveBeenCalledTimes(1)
    expect(mocks.win.show).not.toHaveBeenCalled()

    rerender(
      baseOptions({ nativeMiniChecked: true, miniActive: true, miniPhase: 'mini', miniReady: true })
    )
    expect(handleToggleMini).toHaveBeenCalledTimes(1)
    expect(mocks.win.show).not.toHaveBeenCalled()
  })

  it('原生 Mini 显示时主窗口保持隐藏，不调用窗口 show', async () => {
    const handleToggleMini = vi.fn()
    const { rerender } = renderHook((options) => useStartupMini({ ...options, handleToggleMini }), {
      initialProps: baseOptions({
        nativeMiniModeActive: true,
        miniActive: false,
      }),
    })

    await waitFor(() => expect(handleToggleMini).toHaveBeenCalledTimes(1))
    rerender(
      baseOptions({
        nativeMiniModeActive: true,
        miniActive: true,
        miniPhase: 'mini',
        miniReady: true,
      })
    )
    expect(mocks.win.show).not.toHaveBeenCalled()
  })

  it('原生 Mini 不可用回退 React Mini：尺寸与位置落定后才 show 并聚焦', async () => {
    const handleToggleMini = vi.fn()
    const { rerender } = renderHook((options) => useStartupMini({ ...options, handleToggleMini }), {
      initialProps: baseOptions({
        nativeMiniModeActive: false,
        miniActive: false,
      }),
    })

    await waitFor(() => expect(handleToggleMini).toHaveBeenCalledTimes(1))

    rerender(
      baseOptions({
        nativeMiniModeActive: false,
        miniActive: true,
        miniPhase: 'entering-mini',
        miniReady: false,
      })
    )
    expect(mocks.win.show).not.toHaveBeenCalled()

    rerender(
      baseOptions({
        nativeMiniModeActive: false,
        miniActive: true,
        miniPhase: 'mini',
        miniReady: true,
      })
    )
    await waitFor(() => expect(mocks.win.show).toHaveBeenCalledTimes(1))
    expect(mocks.win.setFocus).toHaveBeenCalledTimes(1)
  })

  it('启动模式查询失败时显示主窗口兜底，不自动进入 Mini', async () => {
    mocks.invokeRaw.mockRejectedValue(new Error('command not found'))
    const handleToggleMini = vi.fn()
    renderHook((options) => useStartupMini({ ...options, handleToggleMini }), {
      initialProps: baseOptions(),
    })

    await waitFor(() => expect(mocks.win.show).toHaveBeenCalledTimes(1))
    expect(mocks.win.setFocus).toHaveBeenCalledTimes(1)
    expect(handleToggleMini).not.toHaveBeenCalled()
  })

  it('主窗口已可见（如开发期重载）时不强制进入 Mini', async () => {
    mocks.win.isVisible.mockResolvedValue(true)
    const handleToggleMini = vi.fn()
    renderHook((options) => useStartupMini({ ...options, handleToggleMini }), {
      initialProps: baseOptions(),
    })

    await waitFor(() => expect(mocks.win.isVisible).toHaveBeenCalledTimes(1))
    expect(handleToggleMini).not.toHaveBeenCalled()
    expect(mocks.restoreStartupMiniPlayer).not.toHaveBeenCalled()
  })

  it('启动模式为 main 时保持主界面，不触发自动 Mini', async () => {
    mocks.invokeRaw.mockResolvedValue('main')
    const handleToggleMini = vi.fn()
    renderHook((options) => useStartupMini({ ...options, handleToggleMini }), {
      initialProps: baseOptions(),
    })

    await waitFor(() => expect(mocks.invokeRaw).toHaveBeenCalledWith('get_startup_interface_mode'))
    expect(handleToggleMini).not.toHaveBeenCalled()
    expect(mocks.restoreStartupMiniPlayer).not.toHaveBeenCalled()
    expect(mocks.win.show).not.toHaveBeenCalled()
  })
})
