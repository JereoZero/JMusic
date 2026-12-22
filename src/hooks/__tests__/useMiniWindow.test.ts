import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { LogicalSize } from '@tauri-apps/api/dpi'
import {
  useMiniWindow,
  MINI_WINDOW_SIZE,
  MINI_MIN_WINDOW_SIZE,
  MINI_MAX_WINDOW_SIZE,
  MINI_SIZE_STORAGE_KEY,
} from '../useMiniWindow'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  win: {
    innerSize: vi.fn(),
    scaleFactor: vi.fn(),
    setMinSize: vi.fn(),
    setMaxSize: vi.fn(),
    setSize: vi.fn(),
    setResizable: vi.fn(),
    setDecorations: vi.fn(),
    onResized: vi.fn(),
  },
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mocks.invoke(...args),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => mocks.win,
}))

// 当前测试环境模拟 Windows：额外验证 mini 隐藏 / 恢复原生标题栏
vi.mock('../../utils/platform', () => ({
  isWindows: true,
  isMacOS: false,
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
    mocks.win.setDecorations.mockResolvedValue(undefined)
    mocks.win.onResized.mockResolvedValue(vi.fn())
    document.documentElement.classList.remove('mini-mode')
    localStorage.clear()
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
      height: MINI_MAX_WINDOW_SIZE,
    })
    expect(mocks.win.setResizable).toHaveBeenLastCalledWith(false)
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
      width: 900,
      height: 600,
    })
    expect(mocks.win.setMaxSize).toHaveBeenLastCalledWith(null)
    expect(mocks.win.setResizable).toHaveBeenLastCalledWith(true)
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
    expect({ width: lastMin.width, height: lastMin.height }).toEqual({ width: 900, height: 600 })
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
    // 只有进入 mini 时的固定 320×320，一次带异常缩放系数的 setSize 都没有发出
    expect(mocks.win.setSize).toHaveBeenCalledTimes(1)

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    const restored = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: restored.width, height: restored.height }).toEqual({
      width: 1200,
      height: 750,
    })
  })
  it('用户调整 mini 正方形尺寸后会记住，下次进入 mini 沿用上次边长', async () => {
    const { rerender, unmount } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void

    // 物理 760×760 / scale 2 → 逻辑 380×380
    handler({ payload: { width: 760, height: 760 } })
    await waitFor(() => expect(localStorage.getItem(MINI_SIZE_STORAGE_KEY)).toBe('380'))

    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    unmount()

    // 模拟重新打开 mini：应直接使用保存的 380×380，而不是默认 320
    mocks.win.setSize.mockClear()
    const second = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    second.rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const entered = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: entered.width, height: entered.height }).toEqual({ width: 380, height: 380 })
  })

  it('非正方形调整后保存校正用的边长，非法存储值回退默认尺寸', async () => {
    localStorage.setItem(MINI_SIZE_STORAGE_KEY, 'not-a-number')
    const { rerender, unmount } = renderHook(({ mini }) => useMiniWindow(mini), {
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
    // 逻辑 450×520 → 拉成 520×520 并记住 520
    handler({ payload: { width: 900, height: 1040 } })
    await waitFor(() => expect(localStorage.getItem(MINI_SIZE_STORAGE_KEY)).toBe('520'))
    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    unmount()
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

  it('mini 边长上限 1000：历史超大存储值与拖拽超出都会被钳制并保存 1000', async () => {
    localStorage.setItem(MINI_SIZE_STORAGE_KEY, '2500')
    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    const entered = mocks.win.setSize.mock.calls[0][0] as LogicalSize
    expect({ width: entered.width, height: entered.height }).toEqual({
      width: MINI_MAX_WINDOW_SIZE,
      height: MINI_MAX_WINDOW_SIZE,
    })

    const handler = mocks.win.onResized.mock.calls[0][0] as (e: {
      payload: { width: number; height: number }
    }) => void
    // 物理 3000×3000 / scale 2 → 逻辑 1500×1500，应钳制到 1000×1000
    handler({ payload: { width: 3000, height: 3000 } })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    const clamped = mocks.win.setSize.mock.calls[1][0] as LogicalSize
    expect({ width: clamped.width, height: clamped.height }).toEqual({
      width: 1000,
      height: 1000,
    })
    await waitFor(() => expect(localStorage.getItem(MINI_SIZE_STORAGE_KEY)).toBe('1000'))
  })

  it('mini 期间被系统最大化 / 全屏（即使小屏逻辑宽度小于 1000）会自动调用退出回调', async () => {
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

  it('Windows mini：进入时隐藏原生标题栏，退出时在恢复尺寸前恢复标题栏', async () => {
    const order: string[] = []
    mocks.win.setDecorations.mockImplementation(async (enabled: boolean) => {
      order.push(`decorations:${enabled}`)
    })
    mocks.win.setSize.mockImplementation(async () => {
      order.push('setSize')
    })

    const { rerender } = renderHook(({ mini }) => useMiniWindow(mini), {
      initialProps: { mini: false },
    })
    rerender({ mini: true })
    await waitFor(() => expect(mocks.win.onResized).toHaveBeenCalled())
    expect(mocks.win.setDecorations).toHaveBeenLastCalledWith(false)
    expect(order.indexOf('decorations:false')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('decorations:false')).toBeLessThan(order.indexOf('setSize'))

    order.length = 0
    rerender({ mini: false })
    await waitFor(() => expect(mocks.win.setSize).toHaveBeenCalledTimes(2))
    expect(mocks.win.setDecorations).toHaveBeenLastCalledWith(true)
    expect(order.indexOf('decorations:true')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('decorations:true')).toBeLessThan(order.indexOf('setSize'))
  })
})
