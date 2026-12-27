import { describe, it, expect, vi } from 'vitest'
import {
  REDUCED_MOTION_QUERY,
  REDUCED_TRANSPARENCY_QUERY,
  getReducedMotionPreference,
  getReducedTransparencyPreference,
  subscribeReducedMotionChange,
  subscribeReducedTransparencyChange,
} from '../accessibilityPreferences'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

describe('accessibilityPreferences 可订阅媒体查询源', () => {
  it('实时读取媒体查询，不缓存降低透明度 / 减少动态效果结果', () => {
    const media = installMatchMediaMock({
      [REDUCED_MOTION_QUERY]: false,
      [REDUCED_TRANSPARENCY_QUERY]: false,
    })
    expect(getReducedMotionPreference()).toBe(false)
    expect(getReducedTransparencyPreference()).toBe(false)

    media.setMatches(REDUCED_MOTION_QUERY, true)
    media.setMatches(REDUCED_TRANSPARENCY_QUERY, true)
    expect(getReducedMotionPreference()).toBe(true)
    expect(getReducedTransparencyPreference()).toBe(true)
  })

  it('标准 addEventListener 订阅：运行中变化通知并支持清理', () => {
    const media = installMatchMediaMock({ [REDUCED_TRANSPARENCY_QUERY]: false })
    const seen: boolean[] = []
    const stop = subscribeReducedTransparencyChange((matches) => seen.push(matches))
    expect(media.modernListenerCount(REDUCED_TRANSPARENCY_QUERY)).toBe(1)

    media.setMatches(REDUCED_TRANSPARENCY_QUERY, true)
    expect(seen).toEqual([true])
    stop()
    expect(media.modernListenerCount(REDUCED_TRANSPARENCY_QUERY)).toBe(0)

    media.setMatches(REDUCED_TRANSPARENCY_QUERY, false)
    expect(seen).toEqual([true])
  })

  it('旧 WebView 无 addEventListener 时回退 addListener / removeListener', () => {
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false }, { legacy: true })
    const listener = vi.fn()
    const stop = subscribeReducedMotionChange(listener)
    expect(media.legacyListenerCount(REDUCED_MOTION_QUERY)).toBe(1)

    media.setMatches(REDUCED_MOTION_QUERY, true)
    expect(listener).toHaveBeenCalledWith(true)
    stop()
    expect(media.legacyListenerCount(REDUCED_MOTION_QUERY)).toBe(0)
  })

  it('环境缺少 matchMedia 时安全降级为 false 与 noop 清理函数', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(() => {
      throw new Error('unsupported')
    })
    expect(getReducedMotionPreference()).toBe(false)
    const stop = subscribeReducedMotionChange(() => {})
    expect(() => stop()).not.toThrow()
  })
})
