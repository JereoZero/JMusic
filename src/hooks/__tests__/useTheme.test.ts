import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { act, render, renderHook } from '@testing-library/react'
import { PrimaryColorSync, useTheme } from '../useTheme'
import { useThemeStore } from '../../stores/themeStore'
import {
  __resetPrimaryColorChannelForTests,
  DEFAULT_PRIMARY_COLOR_TRANSITION_MS,
} from '../primaryColorChannel'

const rootVar = () => document.documentElement.style.getPropertyValue('--primary-color')

describe('useTheme 主色过渡接线', () => {
  const prevState = useThemeStore.getState()

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
    __resetPrimaryColorChannelForTests()
    document.documentElement.style.removeProperty('--primary-color')
    useThemeStore.setState({
      currentThemeId: 'blue',
      customColor: prevState.customColor,
      adaptiveColor: null,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    __resetPrimaryColorChannelForTests()
    document.documentElement.style.removeProperty('--primary-color')
    useThemeStore.setState({
      currentThemeId: prevState.currentThemeId,
      customColor: prevState.customColor,
      adaptiveColor: prevState.adaptiveColor,
    })
  })

  it('首次挂载直接写目标主色；切换主题时在 320ms 内过渡到新目标', () => {
    const { result, unmount } = renderHook(() => useTheme())
    const blue = useThemeStore.getState().getPrimaryColor()
    expect(result.current.primaryColor).toBe(blue)
    expect(rootVar()).toBe(blue)

    act(() => {
      useThemeStore.getState().setTheme('orange')
    })
    const orange = useThemeStore.getState().getPrimaryColor()
    expect(orange).not.toBe(blue)
    // 刚开始过渡，根变量尚未跳到目标
    expect(rootVar()).toBe(blue)

    act(() => {
      vi.advanceTimersByTime(160)
    })
    const mid = rootVar()
    expect(mid).not.toBe(blue)
    expect(mid).not.toBe(orange)

    act(() => {
      vi.advanceTimersByTime(DEFAULT_PRIMARY_COLOR_TRANSITION_MS)
    })
    expect(rootVar()).toBe(orange)
    unmount()
  })

  it('自适应主题连续收到多个封面色时，最后一次目标成为最终颜色', () => {
    useThemeStore.setState({ currentThemeId: 'adaptive', adaptiveColor: '#00acff' })
    const { unmount } = renderHook(() => useTheme())
    expect(rootVar()).toBe(useThemeStore.getState().getPrimaryColor())

    act(() => {
      useThemeStore.getState().setAdaptiveColor('#ff8a00')
    })
    act(() => {
      vi.advanceTimersByTime(100)
    })
    act(() => {
      useThemeStore.getState().setAdaptiveColor('#00c896')
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })
    act(() => {
      useThemeStore.getState().setAdaptiveColor('#8b5cf6')
    })
    act(() => {
      vi.advanceTimersByTime(DEFAULT_PRIMARY_COLOR_TRANSITION_MS + 20)
    })
    expect(rootVar()).toBe(useThemeStore.getState().getPrimaryColor())
    expect(rootVar()).not.toBe('#ff8a00')
    expect(rootVar()).not.toBe('#00c896')
    unmount()
  })

  it('PrimaryColorSync 可独立挂载并跟随随专辑主色（不依赖 AppContent/useTheme）', () => {
    act(() => {
      useThemeStore.setState({ currentThemeId: 'adaptive', adaptiveColor: null })
    })
    const view = render(createElement(PrimaryColorSync))
    const initial = useThemeStore.getState().getPrimaryColor()
    expect(rootVar()).toBe(initial)

    act(() => {
      useThemeStore.getState().setAdaptiveColor('#ff8a00')
    })
    const orange = useThemeStore.getState().getPrimaryColor()
    act(() => {
      vi.advanceTimersByTime(DEFAULT_PRIMARY_COLOR_TRANSITION_MS + 20)
    })
    expect(rootVar()).toBe(orange)
    expect(rootVar()).not.toBe(initial)
    view.unmount()
  })
})
