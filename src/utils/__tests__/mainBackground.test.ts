import { describe, it, expect } from 'vitest'
import {
  MAIN_BACKGROUND_OPTIONS,
  buildGradientBackground,
  getBlurPreset,
  getMainBackgroundKind,
  isMainBackgroundMode,
  BLUR_BACKGROUND_PRESETS,
} from '../mainBackground'

describe('mainBackground', () => {
  it('提供默认 + 3 档渐变 + 3 档模糊共 7 个档位', () => {
    expect(MAIN_BACKGROUND_OPTIONS.map((o) => o.id)).toEqual([
      'default',
      'gradient-1',
      'gradient-2',
      'gradient-3',
      'blur-1',
      'blur-2',
      'blur-3',
    ])
    expect(isMainBackgroundMode('gradient-3')).toBe(true)
    expect(isMainBackgroundMode('blur-3')).toBe(true)
    expect(isMainBackgroundMode('unknown')).toBe(false)
    expect(getMainBackgroundKind('default')).toBe('default')
    expect(getMainBackgroundKind('gradient-2')).toBe('gradient')
    expect(getMainBackgroundKind('blur-1')).toBe('blur')
  })

  it('渐变用专辑色与底色叠加，模糊档位的放大与模糊强度逐档递增', () => {
    const g1 = buildGradientBackground('#ff3355', '#121212', 'gradient-1')
    const g3 = buildGradientBackground('#ff3355', '#121212', 'gradient-3')
    expect(g1).toContain('linear-gradient')
    expect(g1).toContain('color-mix')
    expect(g1).not.toBe(g3)
    expect(buildGradientBackground('#ff3355', '#121212', 'default')).toBeUndefined()
    expect(buildGradientBackground('#ff3355', '#121212', 'blur-1')).toBeUndefined()

    const p1 = getBlurPreset('blur-1')
    const p2 = getBlurPreset('blur-2')
    const p3 = getBlurPreset('blur-3')
    expect(p1 && p2 && p3).toBeTruthy()
    expect(p1!.blur).toBeLessThan(p2!.blur)
    expect(p2!.blur).toBeLessThan(p3!.blur)
    expect(p1!.scale).toBeLessThan(p2!.scale)
    expect(p2!.scale).toBeLessThan(p3!.scale)
    expect(Object.keys(BLUR_BACKGROUND_PRESETS)).toHaveLength(3)
  })
})
