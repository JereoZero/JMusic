import { describe, it, expect } from 'vitest'
import { colord } from 'colord'
import {
  calmLyricsAccent,
  calmLyricsSecondaryAccent,
  MAX_LYRICS_ACCENT_SATURATION,
} from '../lyricsAccent'

describe('lyricsAccent', () => {
  it('高饱和颜色会被压到上限，保留色相与明度', () => {
    const raw = '#00ff44'
    const rawHsl = colord(raw).toHsl()
    const softened = colord(calmLyricsAccent(raw, MAX_LYRICS_ACCENT_SATURATION)).toHsl()
    expect(softened.s).toBeLessThanOrEqual(MAX_LYRICS_ACCENT_SATURATION * 100 + 0.5)
    expect(Math.abs(softened.h - rawHsl.h)).toBeLessThan(2)
    expect(Math.abs(softened.l - rawHsl.l)).toBeLessThan(1)
  })

  it('本就在上限内的颜色保持不变，非法颜色原样返回', () => {
    expect(calmLyricsAccent('#a07860', 0.6)).toBe(colord('#a07860').toHex())
    expect(calmLyricsAccent('not-a-color', 0.6)).toBe('not-a-color')
  })

  it('副色使用更低饱和度上限', () => {
    const secondary = colord(calmLyricsSecondaryAccent('#ff00ff')).toHsl()
    expect(secondary.s).toBeLessThanOrEqual(48.5)
  })
})
