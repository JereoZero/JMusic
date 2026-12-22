import { describe, it, expect } from 'vitest'
import {
  computeLyricsViewportAnchor,
  computeStyle2HeroFontSize,
  estimateLyricUnits,
  FLAT_HERO_VARIANTS,
  getHeroCharScale,
  getStyle2VisibleRange,
  isWinLyricsStyle,
  STYLE2_HERO_FONT_MAX,
  STYLE2_HERO_FONT_MIN,
  STYLE2_IDLE_LINES,
  STYLE2_LYRICS_FOCUS_RATIO,
  STYLE2_NEXT_LINES,
  STYLE2_PREV_LINES,
  WIN_LYRICS_FOCUS_RATIO,
} from '../lyricsLayout'

describe('lyricsLayout', () => {
  it('样式2 锚定在视口中部偏上，样式3 保持 30%，其余模式居中', () => {
    expect(WIN_LYRICS_FOCUS_RATIO).toBeCloseTo(0.3)
    expect(STYLE2_LYRICS_FOCUS_RATIO).toBeCloseTo(0.42)
    expect(isWinLyricsStyle('windows')).toBe(true)
    expect(isWinLyricsStyle('flat-fx')).toBe(true)
    expect(isWinLyricsStyle('classic')).toBe(false)

    // 600px 高的歌词视口：样式2 当前句落在 252px，样式3 落在 180px
    expect(computeLyricsViewportAnchor(600, true, 'windows')).toBeCloseTo(252)
    expect(computeLyricsViewportAnchor(600, true, 'flat-fx')).toBeCloseTo(180)
    // 样式1、普通歌词页仍为垂直居中
    expect(computeLyricsViewportAnchor(600, true, 'classic')).toBe(300)
    expect(computeLyricsViewportAnchor(600, false, 'windows')).toBe(300)
  })

  it('样式2 当前歌词的字体 / 倾斜随变体轮换，字体全部来自打包字族', () => {
    expect(FLAT_HERO_VARIANTS.length).toBeGreaterThanOrEqual(4)
    const fonts = new Set(FLAT_HERO_VARIANTS.map((v) => v.font))
    const rotations = new Set(FLAT_HERO_VARIANTS.map((v) => v.rotate))
    expect(fonts.size).toBe(2)
    expect(rotations.size).toBeGreaterThanOrEqual(3)
    for (const variant of FLAT_HERO_VARIANTS) {
      expect(variant.font).toMatch(/^'JLocal (Smiley Sans|ZCOOL KuaiLe)'/)
    }
  })

  it('样式2 字号按字数与视口自适应：短句大、长句小，并受上下限约束', () => {
    const short = computeStyle2HeroFontSize('你好', 1400, 900)
    const medium = computeStyle2HeroFontSize('环太平洋四周', 1400, 900)
    const long = computeStyle2HeroFontSize(
      '这是一句非常非常长的歌词用来测试字号自动缩小',
      1400,
      900
    )

    expect(short).toBeGreaterThan(medium)
    expect(medium).toBeGreaterThan(long)
    expect(short).toBeLessThanOrEqual(STYLE2_HERO_FONT_MAX)
    expect(long).toBeGreaterThanOrEqual(STYLE2_HERO_FONT_MIN)

    // 宽度受限时，估算宽度接近可用宽度的 90%（留出逐字缩放余量）
    const width = 1400
    const units = estimateLyricUnits('环太平洋四周')
    expect(((width - 48) * 0.9) / (units * 0.94)).toBeCloseTo(medium, 0)

    // 视口为 0（jsdom 等）时使用 fallback 尺寸，不会返回 NaN / 0
    expect(computeStyle2HeroFontSize('环太平洋四周', 0, 0)).toBeGreaterThan(0)
    expect(Number.isFinite(computeStyle2HeroFontSize('', 0, 0))).toBe(true)
  })

  it('样式2 逐字大小在可控范围内确定性微扰，标点与空格不缩放', () => {
    const text = '环太平洋四周'
    const scales = Array.from(text).map((ch, i) => getHeroCharScale(ch, i, 0))
    for (const scale of scales) {
      expect(scale).toBeGreaterThanOrEqual(0.94)
      expect(scale).toBeLessThanOrEqual(1.084)
    }
    expect(new Set(scales).size).toBeGreaterThan(1)
    // 确定性：同一字符同一位置每次结果一致
    expect(getHeroCharScale('环', 0, 0)).toBe(scales[0])
    expect(getHeroCharScale(' ', 1, 0)).toBe(1)
    expect(getHeroCharScale('，', 2, 0)).toBe(1)
  })

  it('样式2 显示前 3 句 + 当前句 + 后 5 句，初始无当前行时显示 12 行', () => {
    expect(STYLE2_PREV_LINES).toBe(3)
    expect(STYLE2_NEXT_LINES).toBe(5)
    expect(STYLE2_IDLE_LINES).toBe(12)
    expect(getStyle2VisibleRange(0, 20)).toEqual({ start: 0, end: 5 })
    expect(getStyle2VisibleRange(8, 20)).toEqual({ start: 5, end: 13 })
    expect(getStyle2VisibleRange(19, 20)).toEqual({ start: 16, end: 19 })
    expect(getStyle2VisibleRange(-1, 20)).toEqual({ start: 0, end: 11 })
    expect(getStyle2VisibleRange(-1, 8)).toEqual({ start: 0, end: 7 })
    expect(getStyle2VisibleRange(0, 0)).toEqual({ start: 0, end: -1 })
  })
})
