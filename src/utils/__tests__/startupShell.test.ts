import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  setStartupScaleTask,
  notifyAppInteractive,
  hideStartupSplashForMiniPopup,
  __resetStartupShellForTests,
} from '../startupShell'
import { __resetStartupMetricsForTests } from '../startupMetrics'

function mountDom(options?: { reducedMotion?: boolean }): HTMLElement {
  document.documentElement.className = 'startup-booting startup-splash-enabled'
  document.body.innerHTML = '<div id="startup-splash"></div><div id="root"></div>'
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn(() => ({ matches: options?.reducedMotion === true })),
  })
  return document.getElementById('startup-splash') as HTMLElement
}

beforeEach(() => {
  vi.useFakeTimers()
  __resetStartupShellForTests()
  __resetStartupMetricsForTests()
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  document.documentElement.className = ''
})

describe('startupShell（S5-21）', () => {
  it('React 已挂载但 UI 缩放未落定时保留启动壳，缩放完成后再淡出移除', async () => {
    const splash = mountDom()
    let resolveScale!: () => void
    setStartupScaleTask(
      new Promise<void>((resolve) => {
        resolveScale = resolve
      })
    )

    notifyAppInteractive()
    expect(document.documentElement.classList.contains('startup-booting')).toBe(true)
    expect(splash.isConnected).toBe(true)
    expect(splash.classList.contains('startup-splash--leaving')).toBe(false)

    resolveScale()
    await Promise.resolve()
    await Promise.resolve()
    expect(document.documentElement.classList.contains('startup-booting')).toBe(false)
    expect(splash.classList.contains('startup-splash--leaving')).toBe(true)
    expect(splash.isConnected).toBe(true)

    vi.advanceTimersByTime(199)
    expect(splash.isConnected).toBe(true)
    vi.advanceTimersByTime(1)
    expect(splash.isConnected).toBe(false)
  })

  it('缩放先完成、React 后挂载时，挂载后立即开始退场', async () => {
    const splash = mountDom()
    setStartupScaleTask(Promise.resolve())
    await Promise.resolve()
    await Promise.resolve()
    expect(splash.isConnected).toBe(true)

    notifyAppInteractive()
    expect(splash.classList.contains('startup-splash--leaving')).toBe(true)
    vi.advanceTimersByTime(200)
    expect(splash.isConnected).toBe(false)
  })

  it('系统要求减少动效时直接移除启动壳，不等待淡出', async () => {
    const splash = mountDom({ reducedMotion: true })
    setStartupScaleTask(Promise.resolve())
    notifyAppInteractive()
    await Promise.resolve()
    await Promise.resolve()
    expect(splash.isConnected).toBe(false)
    expect(document.documentElement.classList.contains('startup-booting')).toBe(false)
  })

  it('mini 弹窗入口立即移除启动壳与启动期背景 class', () => {
    const splash = mountDom()
    hideStartupSplashForMiniPopup()
    expect(splash.isConnected).toBe(false)
    expect(document.documentElement.classList.contains('startup-booting')).toBe(false)
  })

  it('没有启动壳节点时也正常完成退场（单测/异常 DOM 不抛错）', async () => {
    document.documentElement.className = 'startup-booting'
    document.body.innerHTML = '<div id="root"></div>'
    setStartupScaleTask(Promise.resolve())
    notifyAppInteractive()
    await Promise.resolve()
    await Promise.resolve()
    expect(document.documentElement.classList.contains('startup-booting')).toBe(false)
  })
})
