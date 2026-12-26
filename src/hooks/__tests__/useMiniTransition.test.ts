import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useMiniTransition, MINI_SWAP_MS } from '../useMiniTransition'

describe('useMiniTransition', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('进入 mini：先淡出正常界面，换层后 mini 才接管窗口', () => {
    const { result } = renderHook(() => useMiniTransition())
    expect(result.current.phase).toBe('normal')
    expect(result.current.showMini).toBe(false)
    expect(result.current.windowMini).toBe(false)

    act(() => result.current.enterMini())
    expect(result.current.phase).toBe('entering-mini')
    expect(result.current.showMini).toBe(false)
    expect(result.current.windowMini).toBe(false)
    expect(result.current.isMiniActive).toBe(true)

    act(() => {
      vi.advanceTimersByTime(MINI_SWAP_MS)
    })
    expect(result.current.phase).toBe('mini')
    expect(result.current.showMini).toBe(true)
    expect(result.current.windowMini).toBe(true)
  })

  it('退出 mini：先淡出 mini，随后恢复窗口并触发正常界面入场动画', () => {
    const { result } = renderHook(() => useMiniTransition())
    act(() => result.current.enterMini())
    act(() => {
      vi.advanceTimersByTime(MINI_SWAP_MS)
    })

    act(() => result.current.exitMini())
    expect(result.current.phase).toBe('exiting-mini')
    // 退场淡出期间仍然保持 mini 窗口与透明背景，避免方角闪现
    expect(result.current.windowMini).toBe(true)
    expect(result.current.showMini).toBe(true)

    act(() => {
      vi.advanceTimersByTime(MINI_SWAP_MS)
    })
    expect(result.current.phase).toBe('normal')
    expect(result.current.windowMini).toBe(false)
    expect(result.current.enteringNormal).toBe(true)

    act(() => result.current.finishNormalEnter())
    expect(result.current.enteringNormal).toBe(false)
  })

  it('进入淡出途中取消：直接回到正常模式并清除定时器，不会稍后误进 mini', () => {
    const { result } = renderHook(() => useMiniTransition())
    act(() => result.current.enterMini())
    expect(result.current.phase).toBe('entering-mini')

    act(() => result.current.exitMini())
    expect(result.current.phase).toBe('normal')
    expect(result.current.showMini).toBe(false)

    act(() => {
      vi.advanceTimersByTime(MINI_SWAP_MS * 2)
    })
    expect(result.current.phase).toBe('normal')
  })

  it('切换视图 / 设置时 cancelToNormal 立刻恢复', () => {
    const { result } = renderHook(() => useMiniTransition())
    act(() => result.current.enterMini())
    act(() => {
      vi.advanceTimersByTime(MINI_SWAP_MS)
    })
    act(() => result.current.exitMini())
    act(() => result.current.cancelToNormal())
    expect(result.current.phase).toBe('normal')
    expect(result.current.showMini).toBe(false)
    expect(result.current.enteringNormal).toBe(false)
  })

  it('系统开启「减少动态效果」时跳过换层延迟，直接切换', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true }) as MediaQueryList)
    )
    const { result } = renderHook(() => useMiniTransition())

    act(() => result.current.enterMini())
    expect(result.current.phase).toBe('mini')
    expect(result.current.showMini).toBe(true)

    act(() => result.current.exitMini())
    expect(result.current.phase).toBe('normal')
    expect(result.current.enteringNormal).toBe(false)
  })

  it('原生模式立即进入 / 退出：跳过 CSS 换层定时器并清除旧定时器', () => {
    const { result } = renderHook(() => useMiniTransition())

    act(() => result.current.enterMiniImmediate())
    expect(result.current.phase).toBe('mini')
    expect(result.current.showMini).toBe(true)
    expect(result.current.enteringNormal).toBe(false)

    act(() => result.current.exitMiniImmediate())
    expect(result.current.phase).toBe('normal')
    expect(result.current.showMini).toBe(false)
    expect(result.current.enteringNormal).toBe(false)

    // 若在普通进入淡出途中切到原生立即进入，旧定时器不能再触发额外状态变化
    act(() => result.current.enterMini())
    expect(result.current.phase).toBe('entering-mini')
    act(() => result.current.enterMiniImmediate())
    expect(result.current.phase).toBe('mini')
    act(() => {
      vi.advanceTimersByTime(MINI_SWAP_MS * 2)
    })
    expect(result.current.phase).toBe('mini')
  })
})
