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
  it('提供默认 + 5 档渐变 + 5 档模糊共 11 个档位', () => {
    expect(MAIN_BACKGROUND_OPTIONS.map((o) => o.id)).toEqual([
      'default',
      'gradient-1',
      'gradient-2',
      'gradient-3',
      'gradient-4',
      'gradient-5',
      'blur-1',
      'blur-2',
      'blur-3',
      'blur-4',
      'blur-5',
    ])
    expect(isMainBackgroundMode('gradient-5')).toBe(true)
    expect(isMainBackgroundMode('blur-5')).toBe(true)
    expect(isMainBackgroundMode('unknown')).toBe(false)
    expect(getMainBackgroundKind('default')).toBe('default')
    expect(getMainBackgroundKind('gradient-2')).toBe('gradient')
    expect(getMainBackgroundKind('blur-1')).toBe('blur')
  })

  it('渐变用专辑色与底色叠加，模糊档位的放大与模糊强度逐档递增', () => {
    const g1 = buildGradientBackground('#ff3355', '#121212', 'gradient-1')
    const g3 = buildGradientBackground('#ff3355', '#121212', 'gradient-3')
    expect(g1).toContain('linear-gradient(135deg')
    expect(g1).toContain('color-mix')
    expect(g1).not.toBe(g3)
    // 不再在 50% 处放居中暗色 stop：整条渐变从左上暗部连续过渡到右下专辑色
    expect(g1).not.toContain('50%,')
    // 档位越高，左上暗部收得越紧（暗部终点 52% → 34% → 24% → 14% → 6%）
    expect(g1).toContain(' 52%,')
    const g2 = buildGradientBackground('#ff3355', '#121212', 'gradient-2')
    const g3b = buildGradientBackground('#ff3355', '#121212', 'gradient-3')
    const g4 = buildGradientBackground('#ff3355', '#121212', 'gradient-4')
    const g5 = buildGradientBackground('#ff3355', '#121212', 'gradient-5')
    expect(g2).toContain(' 34%,')
    expect(g3b).toContain(' 24%,')
    expect(g4).toContain(' 14%,')
    expect(g5).toContain(' 6%,')
    expect(buildGradientBackground('#ff3355', '#121212', 'default')).toBeUndefined()
    expect(buildGradientBackground('#ff3355', '#121212', 'blur-1')).toBeUndefined()

    const presets = [1, 2, 3, 4, 5].map((n) => getBlurPreset(`blur-${n}` as never))
    expect(presets.every(Boolean)).toBe(true)
    for (let i = 1; i < presets.length; i += 1) {
      expect(presets[i]!.blur).toBeGreaterThan(presets[i - 1]!.blur)
      expect(presets[i]!.scale).toBeGreaterThan(presets[i - 1]!.scale)
    }
    // 封面 1 也必须已经是明显模糊档（高于旧版 24px）
    expect(presets[0]!.blur).toBeGreaterThanOrEqual(30)
    expect(Object.keys(BLUR_BACKGROUND_PRESETS)).toHaveLength(5)
  })
})
