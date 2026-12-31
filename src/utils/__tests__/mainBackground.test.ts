import { describe, it, expect } from 'vitest'
import { IS_PRO_EDITION } from '../../config/edition'
import {
  BLUR_BACKGROUND_PRESETS,
  DEFAULT_MAIN_BACKGROUND_MODE,
  MAIN_BACKGROUND_OPTIONS,
  buildGradientBackground,
  buildPlaneBackgroundColor,
  estimateBackgroundLightness,
  getBackgroundTone,
  getBlurPreset,
  getMainBackgroundKind,
  isGlassBackgroundMode,
  isMainBackgroundMode,
} from '../mainBackground'

describe('mainBackground', () => {
  it('基础背景只保留「渐变」「模糊」，隐藏平面 1/2 保持原样，仅 Pro 版额外保留 Mac 液态玻璃', () => {
    expect(MAIN_BACKGROUND_OPTIONS.map((o) => o.id)).toEqual(
      IS_PRO_EDITION
        ? ['plane-1', 'plane-2', 'gradient', 'blur', 'liquid-glass']
        : ['plane-1', 'plane-2', 'gradient', 'blur']
    )
    expect(
      MAIN_BACKGROUND_OPTIONS.filter((o) => o.group === 'gradient').map((o) => o.label)
    ).toEqual(['渐变'])
    expect(MAIN_BACKGROUND_OPTIONS.filter((o) => o.group === 'blur').map((o) => o.label)).toEqual([
      '模糊',
    ])
    expect(DEFAULT_MAIN_BACKGROUND_MODE).toBe('gradient')
    expect(isMainBackgroundMode('plane-1')).toBe(true)
    expect(isMainBackgroundMode('plane-2')).toBe(true)
    expect(isMainBackgroundMode('gradient')).toBe(true)
    expect(isMainBackgroundMode('blur')).toBe(true)
    expect(isMainBackgroundMode('liquid-glass')).toBe(IS_PRO_EDITION)
    expect(isGlassBackgroundMode('liquid-glass')).toBe(IS_PRO_EDITION)
    // 已删除的旧档位与编号 id 不再是有效选项
    expect(isMainBackgroundMode('gradient-1')).toBe(false)
    expect(isMainBackgroundMode('gradient-2')).toBe(false)
    expect(isMainBackgroundMode('gradient-3')).toBe(false)
    expect(isMainBackgroundMode('blur-1')).toBe(false)
    expect(isMainBackgroundMode('blur-2')).toBe(false)
    expect(isMainBackgroundMode('blur-3')).toBe(false)
    expect(isMainBackgroundMode('default')).toBe(false)
    expect(getMainBackgroundKind('plane-1')).toBe('plane')
    expect(getMainBackgroundKind('gradient')).toBe('gradient')
    expect(getMainBackgroundKind('blur')).toBe('blur')
    expect(getMainBackgroundKind('liquid-glass')).toBe('glass')
  })

  it('平面 2 比平面 1 更亮，平面 1 直接沿用专辑底色', () => {
    expect(buildPlaneBackgroundColor('#ff3355', '#121212', 'plane-1')).toBeUndefined()
    const bright = buildPlaneBackgroundColor('#ff3355', '#121212', 'plane-2')
    expect(bright).toBeTruthy()
    expect(bright).not.toBe('#121212')
    expect(buildPlaneBackgroundColor('#ff3355', '#121212', 'gradient')).toBeUndefined()
  })

  it('渐变只保留原第一档视觉：左上暗部 64%，整体 135deg 连续过渡', () => {
    const gradient = buildGradientBackground('#ff3355', '#121212', 'gradient')
    expect(gradient).toContain('linear-gradient(135deg')
    expect(gradient).toContain('color-mix')
    expect(gradient).not.toContain('50%,')
    expect(gradient).toContain(' 64%,')
    expect(buildGradientBackground('#ff3355', '#121212', 'gradient-2' as never)).toBeUndefined()
    expect(buildGradientBackground('#ff3355', '#121212', 'gradient-3' as never)).toBeUndefined()
    expect(buildGradientBackground('#ff3355', '#121212', 'plane-1')).toBeUndefined()
    expect(buildGradientBackground('#ff3355', '#121212', 'blur')).toBeUndefined()
  })

  it('模糊只保留原界面「模糊 1」（旧内部 id blur-2）的重压暗预设', () => {
    const blur = getBlurPreset('blur')
    expect(blur).not.toBeNull()
    expect(blur!.blur).toBe(92)
    expect(blur!.scale).toBe(1.66)
    expect(blur!.saturation).toBe(1.32)
    expect(blur!.brightness).toBe(0.7)
    expect(blur!.overlayTop).toBe(0.58)
    expect(blur!.overlayBottom).toBe(0.78)
    expect(blur!.tint).toBe(52)
    expect(getBlurPreset('blur-1' as never)).toBeNull()
    expect(getBlurPreset('blur-2' as never)).toBeNull()
    expect(getBlurPreset('blur-3' as never)).toBeNull()
    expect(Object.keys(BLUR_BACKGROUND_PRESETS)).toEqual(['blur'])
  })

  it('低性能设备使用降载模糊预设：保留压暗与色调，只降低模糊半径和放大倍率', () => {
    const normal = getBlurPreset('blur')!
    const low = getBlurPreset('blur', true)!
    expect(low.blur).toBeLessThan(normal.blur)
    expect(low.scale).toBeLessThan(normal.scale)
    expect(low.brightness).toBe(normal.brightness)
    expect(low.overlayTop).toBe(normal.overlayTop)
    expect(low.overlayBottom).toBe(normal.overlayBottom)
    expect(low.tint).toBe(normal.tint)
  })

  it('文字提亮档位按保留主题与真实表面亮度估算，bright 可达', () => {
    const base = '#1a1512'
    const accent = '#ffd400'

    const gradient = estimateBackgroundLightness({ mode: 'gradient', base, accent })!
    expect(gradient).toBeGreaterThan(0)
    expect(getBackgroundTone({ mode: 'gradient', base: '#f0f0f0', accent: '#ffffff' })).toBe(
      'bright'
    )
    expect(getBackgroundTone({ mode: 'gradient', base, accent })).toBe('mid')
    expect(getBackgroundTone({ mode: 'gradient', base: '#08090b', accent: '#101010' })).toBe('dark')

    expect(getBackgroundTone({ mode: 'blur', base, accent, coverLuma: 100 })).toBe('mid')
    expect(getBackgroundTone({ mode: 'blur', base, accent, coverLuma: 80 })).toBe('mid')
    expect(getBackgroundTone({ mode: 'blur', base, accent, coverLuma: 5 })).toBe('dark')

    // 平面主题本身透出深色纯底：固定 dark
    expect(getBackgroundTone({ mode: 'plane-1', base, accent })).toBe('dark')

    // 无封面 / 采样不可用的模糊主题走保留的渐变兜底估算，不因缺值抛错
    expect(getBackgroundTone({ mode: 'blur', base, accent })).toBe(
      getBackgroundTone({ mode: 'gradient', base, accent })
    )
    // Mac 液态玻璃主题按深色透光罩层估算，不因缺 blur preset 掉成默认 dark 而抛错
    expect(['bright', 'mid', 'dark']).toContain(
      getBackgroundTone({ mode: 'liquid-glass', base, accent })
    )
    // 非法颜色回退无封面兜底色
    expect(['bright', 'mid', 'dark']).toContain(
      getBackgroundTone({ mode: 'gradient', base: 'not-a-color', accent: 'bad' })
    )
  })
})
