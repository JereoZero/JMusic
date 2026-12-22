import { describe, it, expect } from 'vitest'
import {
  MAIN_BACKGROUND_OPTIONS,
  buildGradientBackground,
  getBlurPreset,
  getMainBackgroundKind,
  isMainBackgroundMode,
  migrateLegacyMainBackgroundMode,
  BLUR_BACKGROUND_PRESETS,
} from '../mainBackground'

describe('mainBackground', () => {
  it('提供默认 + 3 档渐变 + 4 档模糊共 8 个档位', () => {
    expect(MAIN_BACKGROUND_OPTIONS.map((o) => o.id)).toEqual([
      'default',
      'gradient-1',
      'gradient-2',
      'gradient-3',
      'blur-1',
      'blur-2',
      'blur-3',
      'blur-4',
    ])
    expect(isMainBackgroundMode('gradient-3')).toBe(true)
    expect(isMainBackgroundMode('gradient-4')).toBe(false)
    expect(isMainBackgroundMode('blur-4')).toBe(true)
    expect(isMainBackgroundMode('blur-5')).toBe(false)
    expect(isMainBackgroundMode('unknown')).toBe(false)
    expect(getMainBackgroundKind('default')).toBe('default')
    expect(getMainBackgroundKind('gradient-2')).toBe('gradient')
    expect(getMainBackgroundKind('blur-1')).toBe('blur')
  })

  it('渐变用专辑色与底色叠加，档位越深左上暗部越宽', () => {
    const g1 = buildGradientBackground('#ff3355', '#121212', 'gradient-1')
    const g2 = buildGradientBackground('#ff3355', '#121212', 'gradient-2')
    const g3 = buildGradientBackground('#ff3355', '#121212', 'gradient-3')
    expect(g1).toContain('linear-gradient(135deg')
    expect(g1).toContain('color-mix')
    expect(g1).not.toBe(g3)
    // 不再在 50% 处放居中暗色 stop：整条渐变从左上暗部连续过渡到右下专辑色
    expect(g1).not.toContain('50%,')
    // 渐变 1 最深（暗部到 64%），渐变 2 沿用原渐变 1（52%），渐变 3 沿用原渐变 3（24%）
    expect(g1).toContain(' 64%,')
    expect(g2).toContain(' 52%,')
    expect(g3).toContain(' 24%,')
    expect(buildGradientBackground('#ff3355', '#121212', 'default')).toBeUndefined()
    expect(buildGradientBackground('#ff3355', '#121212', 'blur-1')).toBeUndefined()
  })

  it('封面保留原封面 4/5 的模糊强度并新增更高亮的两档', () => {
    const presets = [1, 2, 3, 4].map((n) => getBlurPreset(`blur-${n}` as never))
    expect(presets.every(Boolean)).toBe(true)
    const [b1, b2, b3, b4] = presets
    // 封面 1/2 与封面 3/4 的模糊参数分别对应原封面 4/5，仅遮罩提亮
    expect(b1!.blur).toBe(b3!.blur)
    expect(b1!.scale).toBe(b3!.scale)
    expect(b2!.blur).toBe(b4!.blur)
    expect(b2!.scale).toBe(b4!.scale)
    // 同一模糊强度下封面 1/2 更亮：遮罩透明度更低、封面亮度更高
    expect(b1!.brightness).toBeGreaterThan(b3!.brightness)
    expect(b1!.overlayTop).toBeLessThan(b3!.overlayTop)
    expect(b2!.brightness).toBeGreaterThan(b4!.brightness)
    expect(b2!.overlayTop).toBeLessThan(b4!.overlayTop)
    // 整体从亮到暗排列
    expect(b1!.brightness).toBeGreaterThanOrEqual(b2!.brightness)
    expect(b2!.brightness).toBeGreaterThanOrEqual(b3!.brightness)
    expect(b3!.brightness).toBeGreaterThanOrEqual(b4!.brightness)
    expect(Object.keys(BLUR_BACKGROUND_PRESETS)).toHaveLength(4)
  })

  it('旧版 5+5 档背景设置迁移到新版 3+4 档', () => {
    expect(migrateLegacyMainBackgroundMode('default')).toBe('default')
    expect(migrateLegacyMainBackgroundMode('gradient-1')).toBe('gradient-2')
    expect(migrateLegacyMainBackgroundMode('gradient-2')).toBe('gradient-2')
    expect(migrateLegacyMainBackgroundMode('gradient-3')).toBe('gradient-3')
    expect(migrateLegacyMainBackgroundMode('gradient-4')).toBe('gradient-3')
    expect(migrateLegacyMainBackgroundMode('gradient-5')).toBe('gradient-3')
    expect(migrateLegacyMainBackgroundMode('blur-1')).toBe('blur-1')
    expect(migrateLegacyMainBackgroundMode('blur-2')).toBe('blur-1')
    expect(migrateLegacyMainBackgroundMode('blur-4')).toBe('blur-3')
    expect(migrateLegacyMainBackgroundMode('blur-5')).toBe('blur-4')
    expect(migrateLegacyMainBackgroundMode('unknown')).toBe('default')
    expect(migrateLegacyMainBackgroundMode(null)).toBe('default')
  })
})
