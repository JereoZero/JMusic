import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { colord } from 'colord'
import {
  DEFAULT_PRIMARY_COLOR_TRANSITION_MS,
  setPrimaryColorTarget,
  applyPrimaryColorImmediate,
  __getPrimaryColorChannelForTests,
  __resetPrimaryColorChannelForTests,
  flushPrimaryColorTarget,
} from '../primaryColorChannel'
import { mixColorHsl, easeOutCubic } from '../colorTransition'

const rootVar = () => document.documentElement.style.getPropertyValue('--primary-color')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(0)
  __resetPrimaryColorChannelForTests()
  document.documentElement.style.removeProperty('--primary-color')
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  __resetPrimaryColorChannelForTests()
  document.documentElement.style.removeProperty('--primary-color')
})

describe('mixColorHsl 色轴最短弧', () => {
  it('350° → 10° 走 0° 短弧，不绕 180° 远弧', () => {
    const from = colord({ h: 350, s: 100, l: 50 }).toHex()
    const to = colord({ h: 10, s: 100, l: 50 }).toHex()
    const mid = colord(mixColorHsl(from, to, 0.5)).toHsl()
    const hueDistanceToZero = Math.min(mid.h, 360 - mid.h)
    expect(hueDistanceToZero).toBeLessThan(3)
    expect(mixColorHsl(from, to, 0)).toBe(from)
    expect(mixColorHsl(from, to, 1)).toBe(to)
  })

  it('低饱和 / 灰阶端点回退 RGB 插值且两端精确', () => {
    const from = '#777777'
    const to = '#ff0000'
    const mixed = mixColorHsl(from, to, 0.5)
    expect(mixed).toMatch(/^#[0-9a-f]{6}$/)
    expect(mixColorHsl(from, to, 0)).toBe(from)
    expect(mixColorHsl(from, to, 1)).toBe(to)
  })
})

describe('primaryColorChannel 单例主色过渡', () => {
  it('首次目标立即写根变量，不做过渡', () => {
    setPrimaryColorTarget('#00acff')
    expect(rootVar()).toBe('#00acff')
    expect(__getPrimaryColorChannelForTests()).toBe('#00acff')
  })

  it('预设切换在 320ms 内逐帧写入根变量并落定到目标色', () => {
    setPrimaryColorTarget('#00acff')
    setPrimaryColorTarget('#ff8a00')
    expect(rootVar()).toBe('#00acff')
    expect(DEFAULT_PRIMARY_COLOR_TRANSITION_MS).toBe(320)

    vi.advanceTimersByTime(160)
    const mid = rootVar()
    expect(mid).not.toBe('#00acff')
    expect(mid).not.toBe('#ff8a00')
    expect(mid).toMatch(/^#[0-9a-f]{6}$/)

    vi.advanceTimersByTime(200)
    expect(rootVar()).toBe('#ff8a00')
    expect(__getPrimaryColorChannelForTests()).toBe('#ff8a00')
  })

  it('连续切歌 / 连续目标只从当前显示色走向最终目标，不跳回旧起点', () => {
    setPrimaryColorTarget('#00acff')
    setPrimaryColorTarget('#ff8a00', { duration: 320 })
    vi.advanceTimersByTime(120)
    const displayed = __getPrimaryColorChannelForTests()
    expect(displayed).not.toBe('#00acff')

    // 中途再来两个目标：每次都从当前显示色续接，最后一次目标才是终点
    setPrimaryColorTarget('#00c896', { duration: 320 })
    vi.advanceTimersByTime(40)
    const afterSecond = __getPrimaryColorChannelForTests()
    setPrimaryColorTarget('#8b5cf6', { duration: 320 })
    vi.advanceTimersByTime(16)
    const afterThird = __getPrimaryColorChannelForTests()
    expect(afterThird).not.toBe('#00acff')
    expect(afterThird).not.toBe('#ff8a00')

    // 未到 320ms 时不应提前跳到任何中间目标
    vi.advanceTimersByTime(200)
    expect(rootVar()).not.toBe('#00c896')
    vi.advanceTimersByTime(160)
    expect(rootVar()).toBe('#8b5cf6')
    expect(afterSecond).not.toBe('#ff8a00')
  })

  it('同一目标在过渡中重复下发不会重置进度', () => {
    setPrimaryColorTarget('#00acff')
    setPrimaryColorTarget('#ff8a00', { duration: 320 })
    vi.advanceTimersByTime(240)
    const nearEnd = __getPrimaryColorChannelForTests()
    expect(nearEnd).not.toBe('#ff8a00')
    setPrimaryColorTarget('#ff8a00', { duration: 320 })
    vi.advanceTimersByTime(100)
    expect(rootVar()).toBe('#ff8a00')
  })

  it('immediate 预览即时落值并同步当前色，后续提交同色不再补过渡', () => {
    setPrimaryColorTarget('#00acff')
    applyPrimaryColorImmediate('#ff0000')
    expect(rootVar()).toBe('#ff0000')
    expect(__getPrimaryColorChannelForTests()).toBe('#ff0000')
    setPrimaryColorTarget('#ff0000')
    expect(rootVar()).toBe('#ff0000')
    vi.advanceTimersByTime(500)
    expect(rootVar()).toBe('#ff0000')
  })

  it('刷新曲库竞态：当前色未变但已有向默认蓝的在途过渡时，切回当前色会取消旧过渡', () => {
    setPrimaryColorTarget('#ff3b30')
    // 刷新清空封面缓存 → 主题短暂回退默认蓝（首帧尚未跑）
    setPrimaryColorTarget('#00acff')
    // 取色很快恢复原专辑色：显示色仍是红，但到蓝的过渡仍在途
    setPrimaryColorTarget('#ff3b30')
    expect(rootVar()).toBe('#ff3b30')

    vi.advanceTimersByTime(500)
    expect(rootVar()).toBe('#ff3b30')
    expect(__getPrimaryColorChannelForTests()).toBe('#ff3b30')
  })

  it('窗口隐藏时主色直接落最终色，不等待 rAF', () => {
    setPrimaryColorTarget('#00acff')
    const original = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    })
    try {
      setPrimaryColorTarget('#ff8a00')
      expect(rootVar()).toBe('#ff8a00')
      expect(__getPrimaryColorChannelForTests()).toBe('#ff8a00')
    } finally {
      if (original) Object.defineProperty(document, 'visibilityState', original)
      else delete (document as unknown as Record<string, unknown>).visibilityState
    }
  })

  it('rAF 停摆时兜底定时器在过渡时长后落最终色', () => {
    setPrimaryColorTarget('#00acff')
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 101)
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    setPrimaryColorTarget('#ff8a00')
    expect(rootVar()).toBe('#00acff')

    vi.advanceTimersByTime(DEFAULT_PRIMARY_COLOR_TRANSITION_MS + 79)
    expect(rootVar()).toBe('#00acff')
    vi.advanceTimersByTime(1)
    expect(rootVar()).toBe('#ff8a00')
    expect(__getPrimaryColorChannelForTests()).toBe('#ff8a00')
  })

  it('flushPrimaryColorTarget 可在窗口恢复时立刻落定正在过渡的目标色', () => {
    setPrimaryColorTarget('#00acff')
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 101)
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    setPrimaryColorTarget('#ff8a00')
    expect(rootVar()).toBe('#00acff')

    flushPrimaryColorTarget()
    expect(rootVar()).toBe('#ff8a00')
    expect(__getPrimaryColorChannelForTests()).toBe('#ff8a00')
  })

  it('缓出函数满足端点与单调性', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
  })
})
