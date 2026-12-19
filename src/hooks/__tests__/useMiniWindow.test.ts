import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { LogicalSize } from '@tauri-apps/api/dpi'
import { useMiniWindow, MINI_WINDOW_SIZE, MINI_MIN_WINDOW_SIZE } from '../useMiniWindow'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  win: {
    innerSize: vi.fn(),
    scaleFactor: vi.fn(),
    setMinSize: vi.fn(),
    setSize: vi.fn(),
    onResized: vi.fn(),
  },
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mocks.invoke(...args),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => mocks.win,
}))

describe('useMiniWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.invoke.mockResolvedValue(false)
    mocks.win.innerSize.mockResolvedValue({ width: 2400, height: 1500 })
    mocks.win.scaleFactor.mockResolvedValue(2)
    mocks.win.setMinSize.mockResolvedValue(undefined)
    mocks.win.setSize.mockResolvedValue(undefined)
    mocks.win.onResized.mockResolvedValue(vi.fn())
    document.documentElement.classList.remove('mini-mode')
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
})
