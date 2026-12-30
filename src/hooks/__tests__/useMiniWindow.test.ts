import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createTauriCoreMock } from '../../test/tauriMocks'
import { LogicalSize, PhysicalPosition } from '@tauri-apps/api/dpi'
import { useMiniWindow } from '../useMiniWindow'
import {
  MINI_WINDOW_SIZE,
  MINI_MIN_WINDOW_SIZE,
  MINI_MAX_WINDOW_SIZE,
  MINI_POSITION_STORAGE_KEY,
  MINI_QUEUE_EXTENT,
  clampPositionToWorkAreas,
  clampExpandedWindowToWorkAreas,
} from '../../utils/miniWindowGeometry'
import { useMiniQueueStore } from '../../stores/miniQueueStore'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  availableMonitors: vi.fn(),
  win: {
    innerSize: vi.fn(),
    scaleFactor: vi.fn(),
    setMinSize: vi.fn(),
    setMaxSize: vi.fn(),
    setSize: vi.fn(),
    setResizable: vi.fn(),
    setMaximizable: vi.fn(),
    onResized: vi.fn(),
    outerPosition: vi.fn(),
    setPosition: vi.fn(),
    onMoved: vi.fn(),
    center: vi.fn(),
  },
}))

vi.mock('@tauri-apps/api/core', () =>
  createTauriCoreMock({ invoke: (...args: unknown[]) => mocks.invoke(...args) })
)

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => mocks.win,
  availableMonitors: (...args: unknown[]) => mocks.availableMonitors(...args),
}))

describe('useMiniWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.invoke.mockResolvedValue(false)
    mocks.win.innerSize.mockResolvedValue({ width: 2400, height: 1500 })
    mocks.win.scaleFactor.mockResolvedValue(2)
    mocks.win.setMinSize.mockResolvedValue(undefined)
    mocks.win.setMaxSize.mockResolvedValue(undefined)
    mocks.win.setSize.mockResolvedValue(undefined)
    mocks.win.setResizable.mockResolvedValue(undefined)
    mocks.win.setMaximizable.mockResolvedValue(undefined)
    mocks.win.onResized.mockResolvedValue(vi.fn())
    mocks.win.outerPosition.mockResolvedValue({ x: 2000, y: 300 })
    mocks.win.setPosition.mockResolvedValue(undefined)
    mocks.win.onMoved.mockResolvedValue(vi.fn())
    mocks.win.center.mockResolvedValue(undefined)
    mocks.availableMonitors.mockResolvedValue([])
    document.documentElement.classList.remove('mini-mode')
    localStorage.clear()
    useMiniQueueStore.setState({ open: false })
  })

  it('启动即 Mini 且无保存位置：按正常小窗落点（居中主窗口左上角）定位，而不是停在中央', async () => {
    mocks.win.scaleFactor.mockResolvedValue(2)
    mocks.win.outerPosition.mockResolvedValue({ x: 1680, y: 840 })
    mocks.availableMonitors.mockResolvedValue([
      {
        workArea: { position: { x: 0, y: 0 }, size: { width: 3840, height: 2160 } },
        scaleFactor: 2,
      },
    ])
    renderHook(() => useMiniWindow(true, undefined, { initialMini: true }))
    await waitFor(() => expect(mocks.win.setPosition).toHaveBeenCalledTimes(1))
    expect(mocks.win.center).toHaveBeenCalledTimes(1)
    const pos = mocks.win.setPosition.mock.calls[0][0] as PhysicalPosition
    expect({ x: pos.x, y: pos.y }).toEqual({ x: 720, y: 330 })
  })

  it('启动即 Mini 时，隐藏窗口冻结 requestAnimationFrame 也会在超时后放行首帧', async () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1)
    try {
      const { result } = renderHook(() => useMiniWindow(true, undefined, { initialMini: true }))
      expect(result.current.initialMiniFrameReady).toBe(false)
      await waitFor(() => expect(result.current.initialMiniFrameReady).toBe(true), {
        timeout: 1000,
      })
    } finally {
      rafSpy.mockRestore()
    }
  })

  it('非启动即 Mini 且无保存位置：保持主窗口原左上角，不强制居中', async () => {
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    expect(mocks.win.center).not.toHaveBeenCalled()
    expect(mocks.win.setPosition).not.toHaveBeenCalled()
  })

  it('进入 mini：缩成正方形窗口并监听 resize 保持 1:1（不再调用系统宽高比 API）', async () => {
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })

    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    expect(document.documentElement).toHaveClass('mini-mode')

    const setSizeCalls = mocks.win.setSize.mock.calls
    const size = setSizeCalls[setSizeCalls.length - 1]?.[0] as LogicalSize
    expect(size).toBeInstanceOf(LogicalSize)
    expect({ width: size.width, height: size.height }).toEqual({
      width: MINI_WINDOW_SIZE,
      height: MINI_WINDOW_SIZE,
    })
    const setMinSizeCalls = mocks.win.setMinSize.mock.calls
    const minSize = setMinSizeCalls[setMinSizeCalls.length - 1]?.[0] as LogicalSize
    expect({ width: minSize.width, height: minSize.height }).toEqual({
      width: MINI_MIN_WINDOW_SIZE,
      height: MINI_MIN_WINDOW_SIZE,
    })
    const maxSizeCalls = mocks.win.setMaxSize.mock.calls
    const maxSize = maxSizeCalls[maxSizeCalls.length - 1]?.[0] as LogicalSize
    expect({ width: maxSize.width, height: maxSize.height }).toEqual({
      width: MINI_MAX_WINDOW_SIZE,
      height: MINI_MAX_WINDOW_SIZE + MINI_QUEUE_EXTENT,
    })
    expect(mocks.win.setResizable).toHaveBeenLastCalledWith(false)
    expect(mocks.win.setMaximizable).toHaveBeenLastCalledWith(false)
  })

  it('进入 mini 缩窗前开启 Windows 透明表面，退出时先恢复表面再恢复窗口尺寸', async () => {
    const order: string[] = []
    mocks.invoke.mockImplementation(async (cmd: string, args?: { active?: boolean }) => {
      if (cmd === 'set_windows_mini_surface') order.push(`surface:${args?.active}`)
      return false
    })
    mocks.win.setSize.mockImplementation(async () => {
      order.push('setSize')
    })

    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())

    const enterSurface = order.indexOf('surface:true')
    expect(enterSurface).toBeGreaterThanOrEqual(0)
    expect(enterSurface).toBeLessThan(order.indexOf('setSize'))

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    const exitSurface = order.lastIndexOf('surface:false')
    expect(exitSurface).toBeGreaterThanOrEqual(0)
    expect(exitSurface).toBeLessThan(order.lastIndexOf('setSize'))
  })

  it('Windows 透明表面切换失败不阻塞进入 mini', async () => {
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'set_windows_mini_surface') throw new Error('surface switch failed')
      return false
    })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    expect(document.documentElement).toHaveClass('mini-mode')
    errorSpy.mockRestore()
  })

  it('退出 mini：恢复进入前的尺寸和正常模式最小尺寸约束', async () => {
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))

    const restored = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: restored.width, height: restored.height }).toEqual({
      width: 1200,
      height: 750,
    })
    const minSizeCalls = mocks.win.setMinSize.mock.calls
    const normalMin = minSizeCalls[minSizeCalls.length - 1]?.[0] as LogicalSize
    expect({ width: normalMin.width, height: normalMin.height }).toEqual({
      width: 1080,
      height: 700,
    })
    expect(mocks.win.setMaxSize).toHaveBeenLastCalledWith(null)
    expect(mocks.win.setResizable).toHaveBeenLastCalledWith(true)
    expect(mocks.win.setMaximizable).toHaveBeenLastCalledWith(true)
    expect(document.documentElement).not.toHaveClass('mini-mode')
  })

  it('mini 模式 resize 后自动拉回 1:1 正方形（macOS 与 Windows 统一逻辑）', async () => {
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })

    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void

    // 物理像素 800×1200，scaleFactor=2 → 逻辑 400×600，应拉成 600×600
    handler({ payload: { width: 800, height: 1200 } })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    const square = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: square.width, height: square.height }).toEqual({ width: 600, height: 600 })
  })

  it('正方形校正的静默期内收到的新 resize 会在静默期结束后补拉回正方形', async () => {
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void

    // 第一次 400×600 → 拉成 600×600；紧接着静默期内来一个 1000×600 → 排队，推成 500×500
    handler({ payload: { width: 800, height: 1200 } })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    handler({ payload: { width: 1000, height: 600 } })
    expect(mocks.win.setSize).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(3))
    const queued = mocks.win.setSize.mock.calls[2][0] as LogicalSize
    expect({ width: queued.width, height: queued.height }).toEqual({ width: 500, height: 500 })
  })

  it('启动、进入和退出 mini 时都会调用窗口缩放状态自检', async () => {
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith('ensure_window_resizable_state'))
    const afterStartup = mocks.invoke.mock.calls.filter(
      (c) => c[0] === 'ensure_window_resizable_state'
    ).length
    expect(afterStartup).toBe(1)

    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    await waitFor(() =>
      expect(
        mocks.invoke.mock.calls.filter((c) => c[0] === 'ensure_window_resizable_state').length
      ).toBe(2)
    )

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(
        mocks.invoke.mock.calls.filter((c) => c[0] === 'ensure_window_resizable_state').length
      ).toBe(3)
    )
  })

  it('进入 mini 中途退出时，迟到的缩小 setSize 不会覆盖已恢复的窗口尺寸', async () => {
    let resolveMiniMin!: () => void
    const miniMinPending = new Promise<void>((resolve) => {
      resolveMiniMin = resolve
    })
    mocks.win.setMinSize.mockImplementationOnce(() => miniMinPending)

    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.setMinSize).toHaveBeenCalledTimes(1))

    // 此时进入流程卡在 setMinSize；立刻退出 mini
    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(1))
    const restored = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: restored.width, height: restored.height }).toEqual({
      width: 1200,
      height: 750,
    })

    // 旧的进入流程随后才从 setMinSize 返回：不得再调用 setSize(320, 320)，也不得挂 resize 监听
    resolveMiniMin()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mocks.win.setSize).toHaveBeenCalledTimes(1)
    expect(mocks.win.onResized).not.toHaveBeenCalled()
  })

  it('进入 mini 前先退出全屏/最大化，再读取窗口尺寸并缩小窗口', async () => {
    const order: string[] = []
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'prepare_mini_window') order.push('prepare_mini_window')
      return false
    })
    mocks.win.innerSize.mockImplementation(async () => {
      order.push('innerSize')
      return { width: 2400, height: 1500 }
    })
    mocks.win.setSize.mockImplementation(async () => {
      order.push('setSize')
    })

    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())

    expect(order.indexOf('prepare_mini_window')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('prepare_mini_window')).toBeLessThan(order.indexOf('innerSize'))
    expect(order.indexOf('innerSize')).toBeLessThan(order.indexOf('setSize'))
  })

  it('prepare_mini_window 失败时不阻塞进入 mini', async () => {
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'prepare_mini_window') throw new Error('fullscreen exit failed')
      return false
    })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const size = mocks.win.setSize.mock.calls[0]?.[0] as LogicalSize
    expect({ width: size.width, height: size.height }).toEqual({
      width: MINI_WINDOW_SIZE,
      height: MINI_WINDOW_SIZE,
    })
    errorSpy.mockRestore()
  })

  it('退出全屏等待期间用户取消 mini，不再继续读取尺寸或缩小窗口', async () => {
    let resolvePrepare!: () => void
    const preparePending = new Promise<void>((resolve) => {
      resolvePrepare = resolve
    })
    mocks.invoke.mockImplementation((cmd: string) =>
      cmd === 'prepare_mini_window' ? preparePending : Promise.resolve(false)
    )

    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() =>
      expect(mocks.invoke.mock.calls.some((c) => c[0] === 'prepare_mini_window')).toBe(true)
    )

    rerender({ mini: false })
    resolvePrepare()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mocks.win.innerSize).not.toHaveBeenCalled()
    expect(mocks.win.setResizable).not.toHaveBeenCalled()
    expect(mocks.win.setSize).not.toHaveBeenCalled()
    expect(mocks.win.onResized).not.toHaveBeenCalled()
  })

  it('setResizable(false) 尚未返回时退出 mini，迟到的进入流程不会覆盖恢复后的约束', async () => {
    let resolveDisableResizable!: () => void
    const disablePending = new Promise<void>((resolve) => {
      resolveDisableResizable = resolve
    })
    mocks.win.setResizable.mockImplementationOnce(() => disablePending)

    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.setResizable).toHaveBeenCalledWith(false))

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(1))

    resolveDisableResizable()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mocks.win.setSize).toHaveBeenCalledTimes(1)
    const minCalls = mocks.win.setMinSize.mock.calls
    const lastMin = minCalls[minCalls.length - 1]?.[0] as LogicalSize
    expect({ width: lastMin.width, height: lastMin.height }).toEqual({ width: 1080, height: 700 })
    expect(mocks.win.onResized).not.toHaveBeenCalled()
  })

  it('scaleFactor 异常时不会把 NaN / Infinity 传给 setSize，退出时使用兜底尺寸', async () => {
    mocks.win.scaleFactor.mockResolvedValue(0)
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())

    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void
    handler({ payload: { width: 800, height: 1200 } })
    await new Promise((resolve) => setTimeout(resolve, 20))
    // 只有进入 mini 时的固定 240×240，一次带异常缩放系数的 setSize 都没有发出
    expect(mocks.win.setSize).toHaveBeenCalledTimes(1)

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    const restored = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: restored.width, height: restored.height }).toEqual({
      width: 1200,
      height: 750,
    })
  })
  it('用户调整 mini 正方形尺寸后不再写入已废弃的尺寸缓存；下次进入 mini 仍从最小 240 打开', async () => {
    const { rerender, unmount } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void

    // 物理 760×760 / scale 2 → 逻辑 380×380，形状正确不触发校正
    handler({ payload: { width: 760, height: 760 } })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(1))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(localStorage.getItem('jlocal:mini-window-size')).toBeNull()

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    unmount()

    // 模拟重新打开 mini：每次进入都先回到最小 240，用户可自行拉大
    mocks.win.setSize.mockClear()
    const second = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    second.rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const entered = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: entered.width, height: entered.height }).toEqual({
      width: MINI_MIN_WINDOW_SIZE,
      height: MINI_MIN_WINDOW_SIZE,
    })
  })

  it('非正方形调整会被拉回正方形，不再读写已废弃的尺寸缓存', async () => {
    localStorage.removeItem('jlocal:mini-window-size')
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const firstEnter = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: firstEnter.width, height: firstEnter.height }).toEqual({
      width: MINI_WINDOW_SIZE,
      height: MINI_WINDOW_SIZE,
    })
    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void
    // 逻辑 450×520 → 拉成 520×520（不再写入 localStorage）
    handler({ payload: { width: 900, height: 1040 } })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    const corrected = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: corrected.width, height: corrected.height }).toEqual({
      width: 520,
      height: 520,
    })
    expect(localStorage.getItem('jlocal:mini-window-size')).toBeNull()
    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(3))
  })

  it('miniReady / normalReady 在窗口尺寸真正生效后才变为 true，避免超大封面与窗口恢复时提前动画', async () => {
    let resolveMini!: () => void
    mocks.win.setSize.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveMini = resolve
        })
    )
    const { result, rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    expect(result.current.miniReady).toBe(false)
    expect(result.current.normalReady).toBe(true)

    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(1))
    expect(result.current.miniReady).toBe(false)
    expect(document.documentElement).not.toHaveClass('mini-mode')

    await act(async () => {
      resolveMini()
    })
    await waitFor(() => expect(result.current.miniReady).toBe(true))
    expect(document.documentElement).toHaveClass('mini-mode')

    let resolveRestore!: () => void
    mocks.win.setSize.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveRestore = resolve
        })
    )
    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    expect(result.current.normalReady).toBe(false)
    expect(result.current.miniReady).toBe(false)
    expect(document.documentElement).not.toHaveClass('mini-mode')

    await act(async () => {
      resolveRestore()
    })
    await waitFor(() => expect(result.current.normalReady).toBe(true))
  })

  it('mini 进入从 240 开始；拖拽超出上限时会被钳制为 800', async () => {
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const entered = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: entered.width, height: entered.height }).toEqual({
      width: MINI_MIN_WINDOW_SIZE,
      height: MINI_MIN_WINDOW_SIZE,
    })

    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void
    // 物理 3000×3000 / scale 2 → 逻辑 1500×1500，应钳制到 800×800
    handler({ payload: { width: 3000, height: 3000 } })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    const clamped = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: clamped.width, height: clamped.height }).toEqual({
      width: 800,
      height: 800,
    })
    expect(localStorage.getItem('jlocal:mini-window-size')).toBeNull()
  })

  it('mini 期间被系统最大化 / 全屏（即使小屏逻辑宽度小于 800）会自动调用退出回调', async () => {
    const onAutoExit = vi.fn()
    mocks.invoke.mockImplementation(
      async (cmd: string) => cmd === 'is_window_fullscreen_or_maximized'
    )
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini, onAutoExit), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    expect(mocks.win.setSize).toHaveBeenCalledTimes(1)

    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void
    // 逻辑 800×600（高缩放的 1366 屏幕最大化场景）：非正方形即检查全屏/最大化状态
    handler({ payload: { width: 1600, height: 1200 } })

    await waitFor(() => expect(onAutoExit).toHaveBeenCalledTimes(1))
    expect(mocks.invoke.mock.calls.some((c) => c[0] === 'is_window_fullscreen_or_maximized')).toBe(
      true
    )
    // 自动退出时不要继续强行把被最大化的窗口改回正方形
    expect(mocks.win.setSize).toHaveBeenCalledTimes(1)
  })

  it('退出 mini 时先调用 prepare_mini_window 退出全屏/最大化，再恢复窗口尺寸', async () => {
    const order: string[] = []
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'prepare_mini_window') order.push('prepare')
      return false
    })
    mocks.win.setSize.mockImplementation(async () => {
      order.push('setSize')
    })
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    order.length = 0

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    expect(order[0]).toBe('prepare')
    expect(order).toContain('setSize')
  })

  it('记住 mini 的停靠位置并在下次进入时恢复，拖动后同步更新记忆', async () => {
    localStorage.setItem(MINI_POSITION_STORAGE_KEY, JSON.stringify({ x: 300, y: 180 }))
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onMoved).toHaveBeenCalled())

    expect(mocks.win.setPosition).toHaveBeenCalledTimes(1)
    const pos = mocks.win.setPosition.mock.calls[0][0] as PhysicalPosition
    expect(pos).toBeInstanceOf(PhysicalPosition)
    expect({ x: pos.x, y: pos.y }).toEqual({ x: 300, y: 180 })

    const movedHandler = mocks.win.onMoved.mock.calls[0][0] as (e: {
      payload: { x: number; y: number }
    }) => void
    movedHandler({ payload: { x: 880, y: 420 } })
    await waitFor(
      () => expect(localStorage.getItem(MINI_POSITION_STORAGE_KEY)).toBe('{"x":880,"y":420}'),
      { timeout: 800 }
    )
  })

  it('进入 mini 恢复保存位置时按多显示器工作区与目标副屏 DPI 夹回', async () => {
    mocks.win.scaleFactor.mockResolvedValue(2)
    mocks.availableMonitors.mockResolvedValue([
      {
        workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } },
        scaleFactor: 2,
      },
      {
        workArea: { position: { x: 1920, y: 0 }, size: { width: 2560, height: 1440 } },
        scaleFactor: 1.5,
      },
    ])
    localStorage.setItem(MINI_POSITION_STORAGE_KEY, JSON.stringify({ x: 4450, y: 100 }))
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    await waitFor(() => expect(mocks.win.setPosition).toHaveBeenCalledTimes(1))

    // 副屏 1.5x：240 逻辑边 = 360 物理像素，x 最大 1920 + 2560 - 360 = 4120
    const pos = mocks.win.setPosition.mock.calls[0][0] as PhysicalPosition
    expect({ x: pos.x, y: pos.y }).toEqual({ x: 4120, y: 100 })
  })

  it('副屏高 DPI 全屏尺寸（2560×1440 @1.5x）会调用自动退出，且不再强行改回正方形', async () => {
    mocks.win.scaleFactor.mockResolvedValue(1.5)
    const onAutoExit = vi.fn()
    mocks.invoke.mockImplementation(
      async (cmd: string) => cmd === 'is_window_fullscreen_or_maximized'
    )
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini, onAutoExit), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())

    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void
    handler({ payload: { width: 2560, height: 1440 } })
    await waitFor(() => expect(onAutoExit).toHaveBeenCalledTimes(1))
    expect(mocks.win.setSize).toHaveBeenCalledTimes(1)
  })

  it('退出 mini 先把大窗口移回主界面原位置再放大，避免 mini 在右侧时大窗口被系统挤左', async () => {
    const order: string[] = []
    mocks.win.setPosition.mockImplementation(async () => {
      order.push('setPosition')
    })
    mocks.win.setSize.mockImplementation(async () => {
      order.push('setSize')
    })
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    // 没有历史 mini 位置时，进入阶段不应移动窗口
    expect(mocks.win.setPosition).not.toHaveBeenCalled()

    order.length = 0
    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))

    expect(order).toEqual(['setPosition', 'setSize'])
    const restoredPos = mocks.win.setPosition.mock.calls[0][0] as PhysicalPosition
    expect({ x: restoredPos.x, y: restoredPos.y }).toEqual({ x: 2000, y: 300 })
    const restoredSize = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: restoredSize.width, height: restoredSize.height }).toEqual({
      width: 1200,
      height: 750,
    })
  })

  it('clampPositionToWorkAreas：完全离屏夹回最近显示器，仍可见时保持原位', () => {
    const areas = [{ position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } }]
    expect(clampPositionToWorkAreas({ x: 5000, y: 5000 }, 640, 640, areas)).toEqual({
      x: 1280,
      y: 440,
    })
    expect(clampPositionToWorkAreas({ x: 300, y: 180 }, 640, 640, areas)).toEqual({
      x: 300,
      y: 180,
    })
    expect(clampPositionToWorkAreas({ x: 300, y: 180 }, 640, 640, [])).toEqual({
      x: 300,
      y: 180,
    })
  })

  it('进入 mini 时若正在播放列表已开启，窗口高度增加下方列表面板区域', async () => {
    useMiniQueueStore.setState({ open: true })
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })

    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const size = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: size.width, height: size.height }).toEqual({
      width: MINI_WINDOW_SIZE,
      height: MINI_WINDOW_SIZE + MINI_QUEUE_EXTENT,
    })
    // Windows 不再开启整窗 DWM 亚克力：否则透明间隙与卡片圆角外会被磨砂底填平
    expect(mocks.invoke).not.toHaveBeenCalledWith('set_windows_mini_queue_blur', expect.anything())
  })

  it('运行中切换正在播放列表只增减窗口高度，专辑框宽度不变', async () => {
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    // 进入 mini 后窗口实际尺寸：240×240 逻辑 = 480×480 物理
    mocks.win.innerSize.mockResolvedValue({ width: 480, height: 480 })
    mocks.win.setSize.mockClear()

    act(() => {
      useMiniQueueStore.setState({ open: true })
    })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(1))
    const expanded = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: expanded.width, height: expanded.height }).toEqual({
      width: MINI_WINDOW_SIZE,
      height: MINI_WINDOW_SIZE + MINI_QUEUE_EXTENT,
    })

    mocks.win.innerSize.mockResolvedValue({
      width: MINI_WINDOW_SIZE * 2,
      height: (MINI_WINDOW_SIZE + MINI_QUEUE_EXTENT) * 2,
    })
    act(() => {
      useMiniQueueStore.setState({ open: false })
    })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    const collapsed = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: collapsed.width, height: collapsed.height }).toEqual({
      width: MINI_WINDOW_SIZE,
      height: MINI_WINDOW_SIZE,
    })
  })

  it('原生 Mini 不缩主窗口；运行期回退到 React Mini 时才接管窗口尺寸', async () => {
    const { result, rerender } = renderHook(
      ({ mini, nativeMode }) => useMiniWindow(mini, undefined, { nativeMode }),
      { initialProps: { mini: true, nativeMode: true } }
    )

    await waitFor(() => expect(result.current.miniReady).toBe(true))
    expect(mocks.win.setSize).not.toHaveBeenCalled()
    expect(mocks.win.setResizable).not.toHaveBeenCalled()
    expect(mocks.invoke).not.toHaveBeenCalledWith('prepare_mini_window')
    expect(document.documentElement).not.toHaveClass('mini-mode')

    rerender({ mini: true, nativeMode: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalled())
    const size = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: size.width, height: size.height }).toEqual({
      width: MINI_WINDOW_SIZE,
      height: MINI_WINDOW_SIZE,
    })
    await waitFor(() => expect(document.documentElement).toHaveClass('mini-mode'))
    expect(mocks.invoke).toHaveBeenCalledWith('prepare_mini_window')
  })

  it('展开的队列窗口探出工作区底部时向上夹回，宽度保持在工作区内', () => {
    const area = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1040 } }
    const totalHeight = 640 + MINI_QUEUE_EXTENT
    const shifted = clampExpandedWindowToWorkAreas({ x: 1500, y: 700 }, 640, totalHeight, [area])
    expect(shifted.x).toBe(1280)
    expect(shifted.y).toBe(1040 - totalHeight)
    expect(shifted.y + totalHeight).toBe(1040)
  })
})
