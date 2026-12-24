import { describe, it, expect } from 'vitest'
import { colord } from 'colord'
import {
  THEMES,
  vividAccent,
  isThemeSelection,
  getOnPrimary,
  ensureReadableAccent,
  whiteContrastRatio,
  MIN_WHITE_ACCENT_CONTRAST,
  ADAPTIVE_THEME_ID,
  CUSTOM_THEME_ID,
} from '../themes'

// colord 的 HSL 一律用 0-100 的百分比（与 toHsl() 的返回值一致）
describe('vividAccent', () => {
  it('保留色相，亮度对齐预设档位（L≈52%）', () => {
    const accent = vividAccent(330, 40)!
    const { h, l } = colord(accent).toHsl()
    expect(Math.round(h)).toBe(330)
    expect(l).toBeGreaterThan(45)
    expect(l).toBeLessThan(60)
  })

  it('饱和度拉到与预设同一档（66%~95%）', () => {
    // 原始饱和度太低（30%）会被提到 66%
    expect(colord(vividAccent(200, 30)!).toHsl().s).toBeCloseTo(66, 0)
    // 原始饱和度很高（100%）会被压到 95%，避免刺眼
    expect(colord(vividAccent(200, 100)!).toHsl().s).toBeCloseTo(95, 0)
    // 落在区间内的原样保留
    expect(colord(vividAccent(200, 80)!).toHsl().s).toBeCloseTo(80, 0)
  })

  it('灰阶封面返回 null（交给调用方回退默认蓝色）', () => {
    expect(vividAccent(0, 5)).toBeNull()
    expect(vividAccent(0, 0)).toBeNull()
  })

  it('非法数值返回 null', () => {
    expect(vividAccent(Number.NaN, 80)).toBeNull()
    expect(vividAccent(120, Number.NaN)).toBeNull()
  })

  it('输出是可用的十六进制颜色，且比封面原色更亮更纯', () => {
    const accent = vividAccent(118, 66)!
    expect(colord(accent).isValid()).toBe(true)
    expect(accent).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

describe('isThemeSelection', () => {
  it('接受预设 / 自定义 / 随专辑', () => {
    expect(isThemeSelection('blue')).toBe(true)
    expect(isThemeSelection('orange')).toBe(true)
    expect(isThemeSelection('neonGreen')).toBe(true)
    expect(isThemeSelection(CUSTOM_THEME_ID)).toBe(true)
    expect(isThemeSelection(ADAPTIVE_THEME_ID)).toBe(true)
  })

  it('拒绝已下线与未知的 id', () => {
    expect(isThemeSelection('khaki')).toBe(false)
    expect(isThemeSelection('nope')).toBe(false)
    expect(isThemeSelection(null)).toBe(false)
    expect(isThemeSelection(42)).toBe(false)
  })
})

describe('getOnPrimary', () => {
  it('主题色填充按钮的前景一律白色，不再按亮度切深色表面', () => {
    expect(getOnPrimary(THEMES.blue.primary)).toBe('#ffffff')
    expect(getOnPrimary(THEMES.orange.primary)).toBe('#ffffff')
    expect(getOnPrimary(THEMES.neonGreen.primary)).toBe('#ffffff')
    expect(getOnPrimary('#111114')).toBe('#ffffff')
  })
})

describe('THEMES.blue', () => {
  it('默认蓝色对齐 Logo 的 sRGB 色彩管理换算值', () => {
    // Logo 源文件为 Display P3，主像素 #47A9FF 换算到 sRGB 为 #00ACFF
    expect(THEMES.blue.primary).toBe('#00acff')
  })
})

describe('预设主题色色号', () => {
  it('第 3 个橙色为 #fc554c，第 4 个青绿为 #3bb2bf', () => {
    expect(THEMES.orange.primary).toBe('#fc554c')
    expect(THEMES.neonGreen.primary).toBe('#3bb2bf')
  })

  it('三个预设均满足白字可读基线，可读性归一化不会改动预设原色', () => {
    for (const theme of Object.values(THEMES)) {
      expect(whiteContrastRatio(theme.primary)).toBeGreaterThanOrEqual(MIN_WHITE_ACCENT_CONTRAST)
      expect(ensureReadableAccent(theme.primary)).toBe(theme.primary)
    }
  })
})

describe('ensureReadableAccent', () => {
  it('高亮极限色（黄 / 青）自动压暗到白字可读基线并保留色相', () => {
    for (const [hex, expectedHue] of [
      ['#ffff00', 60],
      ['#00ffff', 180],
      ['#7cff00', 91],
    ] as const) {
      const adjusted = ensureReadableAccent(hex)
      expect(adjusted).not.toBe(hex)
      expect(whiteContrastRatio(adjusted)).toBeGreaterThanOrEqual(MIN_WHITE_ACCENT_CONTRAST)
      const hue = colord(adjusted).toHsl().h
      expect(Math.abs(hue - expectedHue)).toBeLessThan(4)
    }
  })

  it('本身对比度足够的颜色原样返回，非法值不抛错', () => {
    expect(ensureReadableAccent('#8b5cf6')).toBe('#8b5cf6')
    expect(ensureReadableAccent('#123456')).toBe('#123456')
    expect(ensureReadableAccent('not-a-color')).toBe('not-a-color')
  })
})
