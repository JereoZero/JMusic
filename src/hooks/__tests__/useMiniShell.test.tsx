import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { MINI_SWAP_MS } from '../useMiniTransition'
import type { AnimationEvent } from 'react'
import { useMiniShell } from '../useMiniShell'

const mocks = vi.hoisted(() => ({
  loadMiniPlayerView: vi.fn().mockResolvedValue({}),
  restoreMiniPanels: vi.fn(),
  suspendMiniPanels: vi.fn(),
}))

vi.mock('../../app/viewLoaders', () => ({
  loadMiniPlayerView: (...args: unknown[]) => mocks.loadMiniPlayerView(...args),
}))
vi.mock('../useMiniWindow', () => ({
  useMiniWindow: () => ({ miniReady: true, normalReady: true }),
}))
vi.mock('../../stores/miniPanels', () => ({
  restoreMiniPanels: (...args: unknown[]) => mocks.restoreMiniPanels(...args),
  suspendMiniPanels: (...args: unknown[]) => mocks.suspendMiniPanels(...args),
}))
vi.mock('../../stores/uiStore', () => ({
  useUiStore: { getState: () => ({ setQueuePanelOpen: vi.fn() }) },
}))
vi.mock('../../stores/operationLogStore', () => ({
  useOperationLogStore: { getState: () => ({ log: vi.fn() }) },
}))

describe('useMiniShell - 原生 Mini 路径与回退', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('原生 Mini 立即进入、不预热 React Mini chunk，并保持正常外壳挂载与内容退场动画', () => {
    const closeLyrics = vi.fn()
    const { result, rerender } = renderHook(
      ({ nativeMiniMode }) => useMiniShell({ closeLyrics, nativeMiniMode }),
      { initialProps: { nativeMiniMode: true } }
    )

    act(() => result.current.handleToggleMini())
    expect(closeLyrics).toHaveBeenCalledTimes(1)
    expect(mocks.loadMiniPlayerView).not.toHaveBeenCalled()
    expect(result.current.nativeMiniMode).toBe(true)
    // 不再等待 CSS 换层定时器；主窗口正常层保持挂载并播 180ms 内容缩退场，透明度由原生窗口驱动
    expect(result.current.miniPhase).toBe('mini')
    expect(result.current.showMiniLayer).toBe(true)
    expect(result.current.showNormalShell).toBe(true)
    expect(result.current.normalShellMotion).toBe('native-mini-shell-out')

    // 运行期原生失败：即使本次 Mini 已经锁定原生路径，也允许 true → false 立即回退
    rerender({ nativeMiniMode: false })
    expect(result.current.nativeMiniMode).toBe(false)
    expect(result.current.showMiniLayer).toBe(true)
    expect(result.current.showNormalShell).toBe(false)
  })

  it('原生 Mini 退出立即回到正常模式，并触发正常层弹性归位动画', () => {
    const { result } = renderHook(() =>
      useMiniShell({ closeLyrics: vi.fn(), nativeMiniMode: true })
    )

    act(() => result.current.handleToggleMini())
    expect(result.current.miniPhase).toBe('mini')
    expect(result.current.normalShellMotion).toBe('native-mini-shell-out')

    act(() => result.current.handleExitMini())
    expect(result.current.miniPhase).toBe('normal')
    expect(result.current.enteringNormal).toBe(true)
    expect(result.current.showMiniLayer).toBe(false)
    expect(result.current.showNormalShell).toBe(true)
    expect(result.current.normalShellMotion).toBe('mode-enter-native')
    expect(result.current.normalShellPreparing).toBe(false)

    // 原生入场动画结束后清除入场状态，避免类名常驻
    const shellNode = {} as EventTarget
    act(() =>
      result.current.handleNormalShellAnimationEnd({
        target: shellNode,
        currentTarget: shellNode,
        animationName: 'native-normal-mode-enter',
      } as unknown as AnimationEvent<HTMLDivElement>)
    )
    expect(result.current.enteringNormal).toBe(false)
    expect(result.current.normalShellMotion).toBe('')
  })

  it('React Mini 路径保留 chunk 预热与收口清理', () => {
    const closeLyrics = vi.fn()
    const { result } = renderHook(() => useMiniShell({ closeLyrics, nativeMiniMode: false }))

    act(() => result.current.handleToggleMini())
    expect(mocks.loadMiniPlayerView).toHaveBeenCalledTimes(1)
    expect(result.current.nativeMiniMode).toBe(false)

    act(() => vi.advanceTimersByTime(MINI_SWAP_MS))
    expect(result.current.miniPhase).toBe('mini')

    act(() => result.current.handleExitMini())
    expect(result.current.miniPhase).toBe('exiting-mini')
    act(() => vi.advanceTimersByTime(MINI_SWAP_MS))
    expect(result.current.miniPhase).toBe('normal')
  })

  it('按 React 路径进入 Mini 后，原生能力异步返回可用也不会中途切换路径', () => {
    const { result, rerender } = renderHook(
      ({ nativeMiniMode }) => useMiniShell({ closeLyrics: vi.fn(), nativeMiniMode }),
      { initialProps: { nativeMiniMode: false } }
    )

    act(() => result.current.handleToggleMini())
    expect(result.current.nativeMiniMode).toBe(false)
    expect(mocks.loadMiniPlayerView).toHaveBeenCalledTimes(1)

    rerender({ nativeMiniMode: true })
    expect(result.current.nativeMiniMode).toBe(false)
    act(() => vi.advanceTimersByTime(MINI_SWAP_MS))
    expect(result.current.miniPhase).toBe('mini')
    expect(result.current.nativeMiniMode).toBe(false)

    act(() => result.current.handleExitMini())
    act(() => vi.advanceTimersByTime(MINI_SWAP_MS))
    expect(result.current.miniPhase).toBe('normal')
    // 回到正常模式后解除锁定，下次进入才采用最新原生能力
    expect(result.current.nativeMiniMode).toBe(true)
  })

  it('原生 Mini 退出携带方向性锚点时写入主壳 CSS 变量，默认回落居中', () => {
    const { result } = renderHook(() =>
      useMiniShell({ closeLyrics: vi.fn(), nativeMiniMode: true })
    )
    expect(result.current.normalShellStyle).toMatchObject({
      '--mini-origin-x': '50.00%',
      '--mini-origin-y': '50.00%',
      '--mini-shift-x': '0.00px',
      '--mini-shift-y': '8.00px',
    })

    act(() => result.current.handleToggleMini())
    act(() =>
      result.current.handleExitMini({
        originX: 0.12,
        originY: 0.18,
        shiftX: -6.5,
        shiftY: -4.25,
      })
    )
    expect(result.current.normalShellMotion).toBe('mode-enter-native')
    expect(result.current.normalShellStyle).toMatchObject({
      '--mini-origin-x': '12.00%',
      '--mini-origin-y': '18.00%',
      '--mini-shift-x': '-6.50px',
      '--mini-shift-y': '-4.25px',
    })
  })
})
