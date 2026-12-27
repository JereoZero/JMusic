import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  getDevicePerformanceProfile,
  applyPerformanceClass,
  isLowPerformanceDevice,
  resetPerformanceProfileCache,
} from '../performance'
import { REDUCED_TRANSPARENCY_QUERY } from '../accessibilityPreferences'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

const originalHardware = Object.getOwnPropertyDescriptor(navigator, 'hardwareConcurrency')
const originalMemory = Object.getOwnPropertyDescriptor(navigator, 'deviceMemory')

function setNavigatorNumber(key: 'hardwareConcurrency' | 'deviceMemory', value: number) {
  Object.defineProperty(navigator, key, { configurable: true, value })
}

function restoreNavigatorProperty(
  key: 'hardwareConcurrency' | 'deviceMemory',
  descriptor: PropertyDescriptor | undefined
) {
  if (descriptor) Object.defineProperty(navigator, key, descriptor)
  else delete (navigator as unknown as Record<string, unknown>)[key]
}

describe('performance 低性能探测与根 class 运行期同步', () => {
  beforeEach(() => {
    resetPerformanceProfileCache()
    document.documentElement.classList.remove('low-performance')
    setNavigatorNumber('hardwareConcurrency', 8)
    setNavigatorNumber('deviceMemory', 16)
  })

  afterEach(() => {
    resetPerformanceProfileCache()
    document.documentElement.classList.remove('low-performance')
    restoreNavigatorProperty('hardwareConcurrency', originalHardware)
    restoreNavigatorProperty('deviceMemory', originalMemory)
  })

  it('运行中切换系统「降低透明度」会实时更新 profile、isLowPerformanceDevice 与 html class', () => {
    const media = installMatchMediaMock({ [REDUCED_TRANSPARENCY_QUERY]: false })
    applyPerformanceClass()
    expect(getDevicePerformanceProfile().reducedTransparency).toBe(false)
    expect(getDevicePerformanceProfile().lowPerformance).toBe(false)
    expect(isLowPerformanceDevice()).toBe(false)
    expect(document.documentElement).not.toHaveClass('low-performance')

    media.setMatches(REDUCED_TRANSPARENCY_QUERY, true)
    expect(getDevicePerformanceProfile().reducedTransparency).toBe(true)
    expect(getDevicePerformanceProfile().lowPerformance).toBe(true)
    expect(isLowPerformanceDevice()).toBe(true)
    expect(document.documentElement).toHaveClass('low-performance')

    media.setMatches(REDUCED_TRANSPARENCY_QUERY, false)
    expect(getDevicePerformanceProfile().reducedTransparency).toBe(false)
    expect(getDevicePerformanceProfile().lowPerformance).toBe(false)
    expect(document.documentElement).not.toHaveClass('low-performance')
  })

  it('重复调用 applyPerformanceClass 只保留一份监听，reset 后彻底清理', () => {
    const media = installMatchMediaMock({ [REDUCED_TRANSPARENCY_QUERY]: false })
    applyPerformanceClass()
    applyPerformanceClass()
    expect(media.modernListenerCount(REDUCED_TRANSPARENCY_QUERY)).toBe(1)

    resetPerformanceProfileCache()
    expect(media.modernListenerCount(REDUCED_TRANSPARENCY_QUERY)).toBe(0)
  })

  it('硬件低配（≤2 核）仍保持低性能，不依赖降低透明度开关', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      media: REDUCED_TRANSPARENCY_QUERY,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })
    setNavigatorNumber('hardwareConcurrency', 2)
    expect(getDevicePerformanceProfile()).toMatchObject({
      lowPerformance: true,
      cores: 2,
      reducedTransparency: false,
    })
  })
})
