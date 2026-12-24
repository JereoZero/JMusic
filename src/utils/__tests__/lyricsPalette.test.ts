import { describe, it, expect } from 'vitest'
import { colord } from 'colord'
import { buildFlatLyricsPalette } from '../lyricsPalette'

describe('平面歌词专辑色板', () => {
  it('暗色专辑底会提亮并混入强调色，不会退化为纯黑', () => {
    const palette = buildFlatLyricsPalette('#12262e', '#3aa0b5')
    for (const value of [palette.canvas, palette.panel, palette.band, palette.dock]) {
      expect(colord(value).isValid()).toBe(true)
      expect(colord(value).toHsl().l).toBeGreaterThanOrEqual(15)
      expect(value.toLowerCase()).not.toBe('#000000')
    }
    expect(palette.panel).not.toBe(palette.canvas)
    expect(palette.band).not.toBe(palette.panel)
    expect(colord(palette.overlay).alpha()).toBeGreaterThan(0)
  })

  it('高饱和专辑色传入 maxSaturation 后，画布与面板都压到指定饱和度以内', () => {
    const palette = buildFlatLyricsPalette('#ff1616', '#ff2020', { maxSaturation: 0.34 })
    for (const value of [palette.canvas, palette.panel, palette.band, palette.dock]) {
      expect(colord(value).toHsl().s).toBeLessThanOrEqual(35)
    }
    const raw = buildFlatLyricsPalette('#ff1616', '#ff2020')
    expect(colord(raw.panel).toHsl().s).toBeGreaterThan(60)
  })

  it('非法颜色回退到有效色板，浅色专辑底会压低明度保证白字可读', () => {
    const invalid = buildFlatLyricsPalette('not-a-color', 'also-bad')
    expect(colord(invalid.canvas).isValid()).toBe(true)
    expect(invalid.panel).not.toBe(invalid.canvas)

    const light = buildFlatLyricsPalette('#f4e8c8', '#c88b3a')
    expect(colord(light.panel).toHsl().l).toBeLessThanOrEqual(50)
  })
})
