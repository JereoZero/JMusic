import { describe, it, expect, vi } from 'vitest'
import {
  computeClassicP4Line,
  computeLyricTranslationFontSize,
  computeLyricsViewportAnchor,
  computeStyle3HeroFontSize,
  computeStyle4HeroFontSize,
  computeStyle4HeroLayout,
  estimateLyricUnits,
  FLAT_HERO_VARIANTS,
  getHeroCharScale,
  getLyricTranslationClampLines,
  getStyle2VisibleRange,
  getStyle3VisibleRange,
  getStyle4VisibleRange,
  getWildCharScale,
  isWinLyricsStyle,
  LYRIC_TRANSLATION_FONT_MAX,
  LYRIC_TRANSLATION_FONT_MIN,
  LYRIC_TRANSLATION_NARROW_WIDTH,
  STYLE3_HERO_FONT_MAX,
  STYLE3_HERO_FONT_MIN,
  STYLE3_HERO_SHORT_LINE_MIN_UNITS,
  STYLE3_HERO_SHORT_WORD_UNIT_LIMIT,
  STYLE2_IDLE_LINES,
  STYLE2_LYRICS_FOCUS_RATIO,
  STYLE3_LYRICS_FOCUS_RATIO,
  STYLE2_NEXT_LINES,
  STYLE2_PREV_LINES,
  STYLE3_IDLE_LINES,
  STYLE3_NEXT_LINES,
  STYLE3_PREV_LINES,
  STYLE4_HERO_FONT_MAX,
  STYLE4_HERO_FONT_MIN,
  STYLE4_IDLE_LINES,
  STYLE4_LYRICS_FOCUS_RATIO,
  STYLE4_NEXT_LINES,
  STYLE4_PREV_LINES,
  WILD_HERO_VARIANTS,
} from '../lyricsLayout'

describe('lyricsLayout', () => {
  it('样式2 锚定在 30%，样式3 锚定在 47%，其余模式居中', () => {
    expect(STYLE2_LYRICS_FOCUS_RATIO).toBeCloseTo(0.3)
    expect(STYLE3_LYRICS_FOCUS_RATIO).toBeCloseTo(0.47)
    expect(isWinLyricsStyle('windows')).toBe(true)
    expect(isWinLyricsStyle('flat-fx')).toBe(true)
    expect(isWinLyricsStyle('wild')).toBe(true)
    expect(isWinLyricsStyle('classic')).toBe(false)

    // 600px 高的歌词视口：样式3 当前句落在 282px，样式2 落在 180px
    expect(computeLyricsViewportAnchor(600, true, 'windows')).toBeCloseTo(282)
    expect(computeLyricsViewportAnchor(600, true, 'flat-fx')).toBeCloseTo(180)
    expect(computeLyricsViewportAnchor(600, true, 'wild')).toBeCloseTo(
      600 * STYLE4_LYRICS_FOCUS_RATIO
    )
    // 样式1、普通歌词页仍为垂直居中
    expect(computeLyricsViewportAnchor(600, true, 'classic')).toBe(300)
    expect(computeLyricsViewportAnchor(600, false, 'windows')).toBe(300)
  })

  it('样式3（Windows 适配版）当前歌词固定使用系统展示字族（macOS 苹方 / Windows 微软雅黑），倾角仍随变体轮换', () => {
    expect(FLAT_HERO_VARIANTS.length).toBeGreaterThanOrEqual(4)
    const fonts = new Set(FLAT_HERO_VARIANTS.map((v) => v.font))
    const rotations = new Set(FLAT_HERO_VARIANTS.map((v) => v.rotate))
    expect(fonts.size).toBe(1)
    expect(rotations.size).toBeGreaterThanOrEqual(3)
    for (const variant of FLAT_HERO_VARIANTS) {
      expect(variant.font).toContain('-apple-system')
      expect(variant.font).toContain('Microsoft YaHei UI')
      expect(variant.font).not.toContain('JLocal Smiley Sans')
    }
  })

  it('样式3 字号按字数与视口自适应：短句大、长句小，并受上下限约束', () => {
    const short = computeStyle3HeroFontSize('你好', 1400, 900)
    const medium = computeStyle3HeroFontSize('环太平洋四周的风', 1400, 900)
    const long = computeStyle3HeroFontSize(
      '这是一句非常非常长的歌词用来测试字号自动缩小',
      1400,
      900
    )

    expect(short).toBeGreaterThan(medium)
    expect(medium).toBeGreaterThan(long)
    expect(short).toBeLessThanOrEqual(STYLE3_HERO_FONT_MAX)
    expect(long).toBeGreaterThanOrEqual(STYLE3_HERO_FONT_MIN)

    // 宽度受限时，估算宽度接近可用宽度的 90%（留出逐字缩放余量）
    const width = 1400
    const units = estimateLyricUnits('环太平洋四周的风')
    expect(((width - 48) * 0.9) / (units * 0.94)).toBeCloseTo(medium, 0)

    // 视口为 0（jsdom 等）时使用 fallback 尺寸，不会返回 NaN / 0
    expect(computeStyle3HeroFontSize('环太平洋四周', 0, 0)).toBeGreaterThan(0)
    expect(Number.isFinite(computeStyle3HeroFontSize('', 0, 0))).toBe(true)
  })

  it('样式3 单字 / 单个短词按 6 字宽封顶，不再被拉到半屏高，且普通短句仍保持满宽动态', () => {
    const width = 1657
    const height = 997
    const singleChar = computeStyle3HeroFontSize('舞', width, height)
    const singleWord = computeStyle3HeroFontSize('Wu', width, height)
    const interjection = computeStyle3HeroFontSize('Yeah', width, height)
    const sixChars = computeStyle3HeroFontSize('环太平洋四周', width, height)
    const fourChars = computeStyle3HeroFontSize('天涯过客', width, height)
    const long = computeStyle3HeroFontSize('这是一句比较长的歌词用来测试字号', width, height)

    expect(STYLE3_HERO_SHORT_LINE_MIN_UNITS).toBe(6)
    expect(STYLE3_HERO_SHORT_WORD_UNIT_LIMIT).toBe(2.4)
    // 单字 / 单个短词与 6 字歌词同宽，不再触及 62% 视口高度上限
    expect(singleChar).toBe(sixChars)
    expect(singleWord).toBe(sixChars)
    expect(interjection).toBe(sixChars)
    expect(singleWord).toBeLessThanOrEqual(260)
    // 普通 4 字歌词仍按自身宽度放大到满宽，长句继续缩小
    expect(fourChars).toBeGreaterThan(singleWord)
    expect(long).toBeLessThan(singleWord)
  })

  it('样式3（Windows 适配版）逐字大小在可控范围内确定性微扰，标点与空格不缩放', () => {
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

  it('样式3（Windows 适配版）显示前 3 句 + 当前句 + 后 5 句，初始无当前行时显示 12 行', () => {
    expect(STYLE3_PREV_LINES).toBe(3)
    expect(STYLE3_NEXT_LINES).toBe(5)
    expect(STYLE3_IDLE_LINES).toBe(12)
    expect(getStyle3VisibleRange(0, 20)).toEqual({ start: 0, end: 5 })
    expect(getStyle3VisibleRange(8, 20)).toEqual({ start: 5, end: 13 })
    expect(getStyle3VisibleRange(19, 20)).toEqual({ start: 16, end: 19 })
    expect(getStyle3VisibleRange(-1, 20)).toEqual({ start: 0, end: 11 })
    expect(getStyle3VisibleRange(-1, 8)).toEqual({ start: 0, end: 7 })
    expect(getStyle3VisibleRange(0, 0)).toEqual({ start: 0, end: -1 })
  })
})

describe('样式2 / 样式4 聚焦布局', () => {
  it('样式2（flat-fx）保留上一句 + 当前句 + 下面 7 句填满舞台，初始为 8 行', () => {
    expect(STYLE2_PREV_LINES).toBe(1)
    expect(STYLE2_NEXT_LINES).toBe(7)
    expect(STYLE2_IDLE_LINES).toBe(8)
    expect(getStyle2VisibleRange(8, 20)).toEqual({ start: 7, end: 15 })
    expect(getStyle2VisibleRange(0, 20)).toEqual({ start: 0, end: 7 })
    expect(getStyle2VisibleRange(19, 20)).toEqual({ start: 18, end: 19 })
    expect(getStyle2VisibleRange(-1, 20)).toEqual({ start: 0, end: 7 })
    expect(getStyle2VisibleRange(0, 0)).toEqual({ start: 0, end: -1 })
  })

  it('样式4 比样式3更聚焦：不显示上一句 + 当前句 + 后 2 句，初始 6 行', () => {
    expect(STYLE4_PREV_LINES).toBe(0)
    expect(STYLE4_NEXT_LINES).toBe(2)
    expect(STYLE4_IDLE_LINES).toBe(6)
    expect(getStyle4VisibleRange(8, 20)).toEqual({ start: 8, end: 10 })
    expect(getStyle4VisibleRange(0, 20)).toEqual({ start: 0, end: 2 })
    expect(getStyle4VisibleRange(19, 20)).toEqual({ start: 19, end: 19 })
    expect(getStyle4VisibleRange(-1, 20)).toEqual({ start: 0, end: 5 })
  })

  it('样式4 当前歌词字号比样式3更大，并受上下限约束', () => {
    const short4 = computeStyle4HeroFontSize('你好', 1400, 900)
    const short2 = computeStyle3HeroFontSize('你好', 1400, 900)
    expect(short4).toBeGreaterThan(short2)
    expect(short4).toBeLessThanOrEqual(STYLE4_HERO_FONT_MAX)
    expect(computeStyle4HeroFontSize('很长的歌词'.repeat(20), 800, 400)).toBeGreaterThanOrEqual(
      STYLE4_HERO_FONT_MIN
    )
    expect(Number.isFinite(computeStyle4HeroFontSize('', 0, 0))).toBe(true)
  })

  it('样式4 当前句按 1–3 行折叠并限制行宽，字号比旧单行估算更大', () => {
    const short = computeStyle4HeroLayout('你好', 1400, 768)
    expect(short.lines).toBe(1)
    expect(short.maxWidthEm).toBeCloseTo(2.35, 1)

    const medium = computeStyle4HeroLayout('你幸福就好', 1400, 768)
    expect(medium.lines).toBe(2)
    expect(medium.maxWidthEm).toBeGreaterThanOrEqual(3)
    expect(medium.maxWidthEm).toBeLessThan(4)

    const long = computeStyle4HeroLayout('这是一句比较长的歌词用来测试折叠', 1400, 768)
    expect(long.lines).toBe(3)
    expect(long.maxWidthEm).toBeLessThanOrEqual(7)

    // 与旧版单行公式对比：同样 5 字在 1400×768 下应明显更大
    const oldSingleLine = Math.round(Math.min(((1400 - 32) * 0.96) / (5 * 0.88), 768 * 0.76))
    expect(medium.fontSize).toBeGreaterThan(oldSingleLine)
  })

  it('样式4 使用更夸张的字体倾角与逐字缩放范围', () => {
    expect(WILD_HERO_VARIANTS.length).toBeGreaterThanOrEqual(4)
    for (const variant of WILD_HERO_VARIANTS) {
      expect(variant.font).toMatch(/^'JLocal (Smiley Sans|ZCOOL KuaiLe)'/)
      expect(Math.abs(variant.rotate)).toBeGreaterThanOrEqual(2.5)
    }
    const scales = Array.from('环太平洋四周').map((ch, i) => getWildCharScale(ch, i, 0))
    for (const scale of scales) {
      expect(scale).toBeGreaterThanOrEqual(0.94)
      expect(scale).toBeLessThanOrEqual(1.08)
    }
    expect(new Set(scales).size).toBeGreaterThan(1)
    expect(getWildCharScale(' ', 1, 0)).toBe(1)
  })
})

describe('翻译行字号与截断策略（S3-06）', () => {
  it('翻译字号随主行比例缩放，受 12–28px 与视口宽度上限约束', () => {
    expect(LYRIC_TRANSLATION_FONT_MIN).toBe(12)
    expect(LYRIC_TRANSLATION_FONT_MAX).toBe(28)
    expect(LYRIC_TRANSLATION_NARROW_WIDTH).toBe(720)
    // 窄窗口 360px：3.2vw≈11.5 → 下限 12px
    expect(computeLyricTranslationFontSize(132, 360, 0.25)).toBe(12)
    expect(computeLyricTranslationFontSize(220, 360, 0.25)).toBe(12)
    // 500px：上限 16px，阻止超大主句把翻译撑大
    expect(computeLyricTranslationFontSize(132, 500, 0.25)).toBe(16)
    // 宽窗口 1200px：按比例后受 28px 上限约束
    expect(computeLyricTranslationFontSize(132, 1200, 0.25)).toBe(28)
    expect(computeLyricTranslationFontSize(40, 1200, 0.58)).toBe(23)
    // 未测量（0）时不启用宽度上限，仍保证下限与上限
    expect(computeLyricTranslationFontSize(132, 0, 0.25)).toBe(28)
    expect(computeLyricTranslationFontSize(10, 0, 0.25)).toBe(12)
  })

  it('窄窗口、超长文本或显式多行超限时截断（主句 3 行 / 上下文 2 行），否则完整展示', () => {
    const short = '翻译一句'
    // 宽窗口 + 短文本 → 不截断，支持完整换行
    expect(getLyricTranslationClampLines(short, 1200, 'hero')).toBe(0)
    expect(getLyricTranslationClampLines(short, 1200, 'idle')).toBe(0)
    // 窄窗口 → 当前句 3 行、上下文 2 行
    expect(getLyricTranslationClampLines(short, 360, 'hero')).toBe(3)
    expect(getLyricTranslationClampLines(short, 360, 'idle')).toBe(2)
    // 宽窗口 + 超长单行文本
    expect(getLyricTranslationClampLines('长'.repeat(73), 1200, 'hero')).toBe(3)
    expect(getLyricTranslationClampLines('长'.repeat(49), 1200, 'idle')).toBe(2)
    expect(getLyricTranslationClampLines('长'.repeat(72), 1200, 'hero')).toBe(0)
    // 显式多行：当前句 4 行截断、3 行不截断；上下文 3 行截断
    expect(getLyricTranslationClampLines('一\n二\n三', 1200, 'hero')).toBe(0)
    expect(getLyricTranslationClampLines('一\n二\n三\n四', 1200, 'hero')).toBe(3)
    expect(getLyricTranslationClampLines('一\n二\n三', 1200, 'idle')).toBe(2)
    // 空文本不截断
    expect(getLyricTranslationClampLines('   ', 360, 'hero')).toBe(0)
  })
})

describe('歌词一 P4 长英文行字号', () => {
  it('当前长英文行按画布实测字体宽度收敛字号，胶囊内左右留白不再溢出', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          font: '',
          measureText: () => ({ width: 1994.24 }),
        }) as unknown as CanvasRenderingContext2D
    )
    const uaSpy = vi
      .spyOn(window.navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 JLocalMusicTest')
    try {
      const text = "Don't ask why why why why why why why"
      const measured = computeClassicP4Line(text, true, 846, 24, 'Test Sans Metric')
      const fallback = computeClassicP4Line(text, true, 846, 24, '')
      // 实测字宽 20.3124em（含 0.01em 字距），846px 面板当前句取 34px；估算路径旧值 37px 会横向冲出胶囊
      expect(fallback.fontSize).toBe(37)
      expect(measured).toEqual({ fontSize: 34, wrap: false })
      expect(measured.fontSize * 20.3124 + 52).toBeLessThanOrEqual(846 * 0.888)
    } finally {
      getContextSpy.mockRestore()
      uaSpy.mockRestore()
    }
  })
})
