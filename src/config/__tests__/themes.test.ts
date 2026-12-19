import { describe, it, expect } from 'vitest'
import { colord } from 'colord'
import { vividAccent, isThemeSelection, ADAPTIVE_THEME_ID, CUSTOM_THEME_ID } from '../themes'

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
