import { describe, it, expect } from 'vitest'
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
  isMainBackgroundMode,
  migrateLegacyMainBackgroundMode,
} from '../mainBackground'

describe('mainBackground', () => {
  it('保留 7 种界面主题：平面 / 渐变 / 模糊各 2 档 + Mac 液态玻璃，首次默认渐变 1（gradient-1）', () => {
    expect(MAIN_BACKGROUND_OPTIONS.map((o) => o.id)).toEqual([
      'plane-1',
      'plane-2',
      'gradient-1',
      'gradient-2',
      'blur-2',
      'blur-1',
      'liquid-glass',
    ])
    expect(DEFAULT_MAIN_BACKGROUND_MODE).toBe('gradient-1')
    expect(isMainBackgroundMode('plane-1')).toBe(true)
    expect(isMainBackgroundMode('gradient-2')).toBe(true)
    expect(isMainBackgroundMode('gradient-3')).toBe(false)
    expect(isMainBackgroundMode('blur-2')).toBe(true)
    expect(isMainBackgroundMode('blur-3')).toBe(false)
    expect(isMainBackgroundMode('liquid-glass')).toBe(true)
    expect(isMainBackgroundMode('default')).toBe(false)
    expect(getMainBackgroundKind('plane-1')).toBe('plane')
    expect(getMainBackgroundKind('gradient-2')).toBe('gradient')
    expect(getMainBackgroundKind('blur-1')).toBe('blur')
    expect(getMainBackgroundKind('liquid-glass')).toBe('glass')
  })

  it('平面 2 比平面 1 更亮，平面 1 直接沿用专辑底色', () => {
    expect(buildPlaneBackgroundColor('#ff3355', '#121212', 'plane-1')).toBeUndefined()
    const bright = buildPlaneBackgroundColor('#ff3355', '#121212', 'plane-2')
    expect(bright).toBeTruthy()
    expect(bright).not.toBe('#121212')
    expect(buildPlaneBackgroundColor('#ff3355', '#121212', 'gradient-1')).toBeUndefined()
  })

  it('渐变只保留前两档：左上暗部 64% → 52%，整体 135deg 连续过渡', () => {
    const g1 = buildGradientBackground('#ff3355', '#121212', 'gradient-1')
    const g2 = buildGradientBackground('#ff3355', '#121212', 'gradient-2')
    expect(g1).toContain('linear-gradient(135deg')
    expect(g1).toContain('color-mix')
    expect(g1).not.toBe(g2)
    expect(g1).not.toContain('50%,')
    expect(g1).toContain(' 64%,')
    expect(g2).toContain(' 52%,')
    expect(buildGradientBackground('#ff3355', '#121212', 'gradient-3' as never)).toBeUndefined()
    expect(buildGradientBackground('#ff3355', '#121212', 'plane-1')).toBeUndefined()
    expect(buildGradientBackground('#ff3355', '#121212', 'blur-1')).toBeUndefined()
  })

  it('模糊 2 提高模糊与压暗强度，仍比模糊 1 略亮；模糊 1 再压暗一截', () => {
    const b1 = getBlurPreset('blur-1')
    const b2 = getBlurPreset('blur-2')
    expect(b1).not.toBeNull()
    expect(b2).not.toBeNull()
    expect(b1!.blur).toBe(112)
    expect(b1!.scale).toBe(1.8)
    expect(b1!.brightness).toBe(0.74)
    expect(b1!.overlayTop).toBe(0.52)
    expect(b1!.overlayBottom).toBe(0.72)
    expect(b1!.tint).toBe(45)
    expect(b2!.blur).toBe(92)
    expect(b2!.scale).toBe(1.66)
    expect(b2!.brightness).toBeLessThan(b1!.brightness)
    expect(b2!.overlayTop).toBeGreaterThan(b1!.overlayTop)
    expect(b2!.overlayBottom).toBeGreaterThan(b1!.overlayBottom)
    expect(b2!.tint).toBeGreaterThan(b1!.tint)
    expect(getBlurPreset('blur-3' as never)).toBeNull()
    expect(Object.keys(BLUR_BACKGROUND_PRESETS)).toHaveLength(2)
  })

  it('低性能设备使用降载模糊预设：保留压暗与色调，只降低模糊半径和放大倍率', () => {
    const normal = getBlurPreset('blur-1')!
    const low = getBlurPreset('blur-1', true)!
    expect(low.blur).toBeLessThan(normal.blur)
    expect(low.scale).toBeLessThan(normal.scale)
    expect(low.brightness).toBe(normal.brightness)
    expect(low.overlayTop).toBe(normal.overlayTop)
    expect(low.overlayBottom).toBe(normal.overlayBottom)
    expect(low.tint).toBe(normal.tint)
  })

  it('旧版档位迁移到当前主题集合', () => {
    expect(migrateLegacyMainBackgroundMode('default')).toBe('plane-1')
    expect(migrateLegacyMainBackgroundMode('plane-1')).toBe('plane-1')
    expect(migrateLegacyMainBackgroundMode('plane-2')).toBe('plane-2')
    expect(migrateLegacyMainBackgroundMode('gradient-1')).toBe('gradient-1')
    expect(migrateLegacyMainBackgroundMode('gradient-2')).toBe('gradient-2')
    expect(migrateLegacyMainBackgroundMode('gradient-3')).toBe('gradient-2')
    expect(migrateLegacyMainBackgroundMode('gradient-4')).toBe('gradient-2')
    expect(migrateLegacyMainBackgroundMode('gradient-5')).toBe('gradient-2')
    expect(migrateLegacyMainBackgroundMode('blur-1')).toBe('blur-1')
    expect(migrateLegacyMainBackgroundMode('blur-2')).toBe('blur-1')
    expect(migrateLegacyMainBackgroundMode('blur-3')).toBe('blur-2')
    expect(migrateLegacyMainBackgroundMode('blur-4')).toBe('blur-2')
    expect(migrateLegacyMainBackgroundMode('blur-5')).toBe('blur-2')
    expect(migrateLegacyMainBackgroundMode('liquid-glass')).toBe('liquid-glass')
    expect(migrateLegacyMainBackgroundMode('unknown')).toBe('gradient-1')
    expect(migrateLegacyMainBackgroundMode(null)).toBe('gradient-1')
  })

  it('文字提亮档位按背景档位与真实表面亮度估算，bright 可达', () => {
    const base = '#1a1512'
    const accent = '#ffd400'

    const g1 = estimateBackgroundLightness({ mode: 'gradient-1', base, accent })!
    const g2 = estimateBackgroundLightness({ mode: 'gradient-2', base, accent })!
    expect(g2).toBeGreaterThan(g1)
    expect(getBackgroundTone({ mode: 'gradient-2', base, accent })).toBe('mid')

    expect(getBackgroundTone({ mode: 'blur-1', base, accent, coverLuma: 100 })).toBe('bright')
    expect(getBackgroundTone({ mode: 'blur-1', base, accent, coverLuma: 45 })).toBe('mid')
    expect(getBackgroundTone({ mode: 'blur-1', base, accent, coverLuma: 5 })).toBe('dark')

    // 平面主题本身透出深色纯底：固定 dark
    expect(getBackgroundTone({ mode: 'plane-1', base, accent })).toBe('dark')

    // 无封面 / 采样不可用的模糊主题走 gradient-2 兜底估算，不因缺值抛错
    expect(getBackgroundTone({ mode: 'blur-1', base, accent })).toBe(
      getBackgroundTone({ mode: 'gradient-2', base, accent })
    )
    // Mac 液态玻璃主题按深色透光罩层估算，不因缺 blur preset 掉成默认 dark 而抛错
    expect(['bright', 'mid', 'dark']).toContain(
      getBackgroundTone({ mode: 'liquid-glass', base, accent })
    )
    // 非法颜色回退无封面兜底色
    expect(['bright', 'mid', 'dark']).toContain(
      getBackgroundTone({ mode: 'gradient-1', base: 'not-a-color', accent: 'bad' })
    )
  })
})
