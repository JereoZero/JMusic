import { describe, it, expect } from 'vitest'
import {
  computeLyricsViewportAnchor,
  FLAT_HERO_VARIANTS,
  isWinLyricsStyle,
  WIN_LYRICS_FOCUS_RATIO,
} from '../lyricsLayout'

describe('lyricsLayout', () => {
  it('样式2 / 样式3 将当前歌词锚定在视口约 30% 处，其余模式保持居中', () => {
    expect(WIN_LYRICS_FOCUS_RATIO).toBeCloseTo(0.3)
    expect(isWinLyricsStyle('windows')).toBe(true)
    expect(isWinLyricsStyle('flat-fx')).toBe(true)
    expect(isWinLyricsStyle('classic')).toBe(false)

    // 600px 高的歌词视口：样式2 / 3 当前句落在 180px，而不是 300px
    expect(computeLyricsViewportAnchor(600, true, 'windows')).toBeCloseTo(180)
    expect(computeLyricsViewportAnchor(600, true, 'flat-fx')).toBeCloseTo(180)
    // 样式1、普通歌词页仍为垂直居中
    expect(computeLyricsViewportAnchor(600, true, 'classic')).toBe(300)
    expect(computeLyricsViewportAnchor(600, false, 'windows')).toBe(300)
  })

  it('样式2 当前歌词的字体 / 字号 / 位置 / 倾斜随变体轮换', () => {
    expect(FLAT_HERO_VARIANTS.length).toBeGreaterThanOrEqual(4)
    const fonts = new Set(FLAT_HERO_VARIANTS.map((v) => v.font))
    const scales = new Set(FLAT_HERO_VARIANTS.map((v) => v.scale))
    const indents = new Set(FLAT_HERO_VARIANTS.map((v) => v.indent))
    const rotations = new Set(FLAT_HERO_VARIANTS.map((v) => v.rotate))
    // 至少使用两款打包字体；字号、横向缩进、倾角都要有变化，不能每句一个样
    expect(fonts.size).toBe(2)
    expect(scales.size).toBeGreaterThanOrEqual(3)
    expect(indents.size).toBeGreaterThanOrEqual(3)
    expect(rotations.size).toBeGreaterThanOrEqual(3)
    // 字体全部来自随应用打包的 JLocal 字族，避免切电脑缺字
    for (const variant of FLAT_HERO_VARIANTS) {
      expect(variant.font).toMatch(/^'JLocal (Smiley Sans|ZCOOL KuaiLe)'/)
    }
  })
})
