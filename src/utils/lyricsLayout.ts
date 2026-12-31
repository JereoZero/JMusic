import type { ImmersiveLyricsStyle } from './lyricsStyle'

/** 官方编号：样式 1 = classic，样式 2 = flat-fx（平面特效），样式 3 = windows（Windows 适配版），样式 4 = wild（狂野平面） */

/** 样式 2（flat-fx 平面特效）当前歌词锚点：位于歌词视口自上而下约 30% 处 */
export const STYLE2_LYRICS_FOCUS_RATIO = 0.3

/** 样式 3（Windows 适配版）当前歌词锚点：中间偏上约 47%，在 42% 基础上下移 5% */
export const STYLE3_LYRICS_FOCUS_RATIO = 0.47

/** 样式4（狂野平面）当前歌词锚点：居中略偏下，避免超大当前句过于靠上 */
export const STYLE4_LYRICS_FOCUS_RATIO = 0.51

export function isWinLyricsStyle(style: ImmersiveLyricsStyle): boolean {
  return style === 'windows' || style === 'flat-fx' || style === 'wild'
}

/**
 * 计算当前歌词行在视口中的目标纵向位置（px）。
 * - 样式 2（flat-fx）：锚定在视口上部约 30%
 * - 样式 3（Windows 适配版）：锚定在视口中上约 47%
 * - 样式 1 与普通歌词页：保持垂直居中
 */
export function computeLyricsViewportAnchor(
  containerHeight: number,
  immersive: boolean,
  style: ImmersiveLyricsStyle
): number {
  if (immersive && style === 'windows') {
    return containerHeight * STYLE3_LYRICS_FOCUS_RATIO
  }
  if (immersive && style === 'flat-fx') {
    return containerHeight * STYLE2_LYRICS_FOCUS_RATIO
  }
  if (immersive && style === 'wild') {
    return containerHeight * STYLE4_LYRICS_FOCUS_RATIO
  }
  return containerHeight / 2
}

export interface FlatHeroVariant {
  key: string
  font: string
  rotate: number
}

/**
 * 样式3（Windows 适配版）当前歌词字族：直接使用系统无衬线展示字体。
 * macOS 落到 SF Pro + 苹方，Windows 落到 Segoe UI + 微软雅黑，两端字形与排版一致；
 * 不再使用打包的得意黑（斜体字形在 Windows 上字面偏挤、与 macOS 观感差异明显）。
 */
export const STYLE3_HERO_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI Variable Display', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif"

/** 样式3 当前歌词的微倾角随行号轮换；字号由字数与视口大小决定，不再随机乘倍数 */
export const FLAT_HERO_VARIANTS: readonly FlatHeroVariant[] = [
  { key: 'a', font: STYLE3_HERO_FONT_FAMILY, rotate: -1.6 },
  { key: 'b', font: STYLE3_HERO_FONT_FAMILY, rotate: 1.2 },
  { key: 'c', font: STYLE3_HERO_FONT_FAMILY, rotate: 1.8 },
  { key: 'd', font: STYLE3_HERO_FONT_FAMILY, rotate: -1.1 },
]

/** 样式3 当前歌词字号下限 / 上限（px） */
export const STYLE3_HERO_FONT_MIN = 34
export const STYLE3_HERO_FONT_MAX = 720
/**
 * 样式3（Windows 适配版）当前句的短句保护：无空格且估算宽度不超过 2.4 个全角字宽的单字 / 单个短词
 * （如 “Wu” / “Woo” / “Yeah” / 单个汉字），按至少 6 个字宽估算字号，避免被高度上限拉到接近半屏；
 * 其余短句与长句仍按原宽度自适应，保留正常 4–6 字歌词的满宽观感。
 */
export const STYLE3_HERO_SHORT_LINE_MIN_UNITS = 6
export const STYLE3_HERO_SHORT_WORD_UNIT_LIMIT = 2.4

/** 估算一行歌词的显示宽度（以中日韩全角字为 1em），只做一次字符扫描，开销可忽略 */
export function estimateLyricUnits(text: string): number {
  let units = 0
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    if (ch === '\t' || ch === ' ') units += 0.28
    else if (cp >= 0x2e80) units += 1
    else if (cp >= 0x41 && cp <= 0x5a) units += 0.64
    else if (cp >= 0x61 && cp <= 0x7a) units += 0.54
    else if (cp >= 0x30 && cp <= 0x39) units += 0.58
    else units += 0.36
  }
  return Math.max(units, 1)
}

const classicTextUnitsCache = new Map<string, number>()
let classicMeasureCtx: CanvasRenderingContext2D | null | undefined

/** 画布测宽不可用（如 jsdom）时回退到估算，真实 WebView 用同一字体精确量宽 */
function getClassicMeasureCtx(): CanvasRenderingContext2D | null {
  if (classicMeasureCtx) return classicMeasureCtx
  if (
    typeof document === 'undefined' ||
    typeof navigator === 'undefined' ||
    /jsdom/i.test(navigator.userAgent)
  ) {
    return null
  }
  try {
    classicMeasureCtx = document.createElement('canvas').getContext('2d')
  } catch {
    classicMeasureCtx = null
  }
  return classicMeasureCtx ?? null
}

/** 按实际渲染字体测量整行英文/中文宽度（含 0.01em 字距），避免估算低估宽字母与粗体导致胶囊溢出 */
function measureClassicP4TextUnits(
  text: string,
  isCurrent: boolean,
  fontFamily: string
): number | null {
  if (!fontFamily) return null
  const weight = isCurrent ? 680 : 500
  const key = `${weight}|${fontFamily}|${text}`
  const cached = classicTextUnitsCache.get(key)
  if (cached !== undefined) return cached
  const ctx = getClassicMeasureCtx()
  if (!ctx) return null
  ctx.font = `${weight} 100px ${fontFamily}`
  const units = ctx.measureText(text).width / 100 + [...text].length * 0.01
  if (!Number.isFinite(units) || units <= 0) return null
  if (classicTextUnitsCache.size > 4000) classicTextUnitsCache.clear()
  classicTextUnitsCache.set(key, units)
  return units
}

/**
 * 歌词一 P4 行字号：按设计稿 1600×1000 的「普通句 35px / 当前句 43px」随面板宽度等比缩放，
 * 再乘用户字号倍率；单句优先缩小到一行内显示（设计稿是 nowrap 单行），
 * 只有极长句才允许降级换行，避免真实歌词里常见的长英文句把胶囊撑成两三行的大色块。
 */
export function computeClassicP4Line(
  text: string,
  isCurrent: boolean,
  viewportWidth: number,
  lyricFontSize: number,
  fontFamily: string
) {
  const paneWidth = viewportWidth > 0 ? viewportWidth : 848
  const fontScale = Math.max(0.6, lyricFontSize / 24)
  const desiredIdle = Math.min(36, Math.max(19, paneWidth * 0.0413)) * fontScale
  const desiredCurrent = Math.min(44, Math.max(24, paneWidth * 0.0507)) * fontScale
  const listWidth = paneWidth * 0.888 // 列表左右 5.6% 留白
  const available = Math.max(160, isCurrent ? listWidth - 58 : listWidth - 8)
  const measuredUnits = measureClassicP4TextUnits(text, isCurrent, fontFamily)
  const units = measuredUnits ?? estimateLyricUnits(text)
  // 画布实测已包含真实字体宽度与字距；估算路径保留原有安全系数
  const widthFactor = measuredUnits !== null ? 1 : isCurrent ? 1.04 : 1.01
  const fit = available / (Math.max(units, 1) * widthFactor)
  const desired = isCurrent ? desiredCurrent : desiredIdle
  if (fit < desired * 0.62) {
    return {
      fontSize: Math.max(15, Math.round(Math.min(desired * 0.7, Math.max(18, fit * 1.08)))),
      wrap: true,
    }
  }
  return { fontSize: Math.max(12, Math.floor(Math.min(desired, fit))), wrap: false }
}

/**
 * 样式3（Windows 适配版）当前歌词的基础字号：
 * 按歌词字数 + 可用视口宽高做一次简单估算；短句 / 长句尽可能占满宽度（受高度上限约束），
 * 单字 / 短词按至少 6 字宽保护，长句自动缩小；不做循环测量 / 二分，低 CPU 开销。
 */
export function computeStyle3HeroFontSize(
  text: string,
  viewportWidth: number,
  viewportHeight: number
): number {
  const width = viewportWidth > 0 ? viewportWidth : 1200
  const height = viewportHeight > 0 ? viewportHeight : 720
  const rawUnits = estimateLyricUnits(text)
  const compact = text.trim()
  const isShortWord =
    compact.length > 0 && !/\s/.test(compact) && rawUnits <= STYLE3_HERO_SHORT_WORD_UNIT_LIMIT
  const units = isShortWord ? Math.max(rawUnits, STYLE3_HERO_SHORT_LINE_MIN_UNITS) : rawUnits
  // 左右留白后按可用宽度约 90% 铺排；0.94 预留逐字缩放造成的宽度波动
  const byWidth = (Math.max(160, width - 48) * 0.9) / (units * 0.94)
  // 高度上限约 62%：短句可以顶满画面，同时配合 47% 锚点仍能完整显示
  const byHeight = height * 0.62
  const size = Math.min(byWidth, byHeight)
  return Math.round(Math.max(STYLE3_HERO_FONT_MIN, Math.min(STYLE3_HERO_FONT_MAX, size)))
}

const NO_SCALE_CHAR = /[\s，。！？、；：,.!?;:"'“”‘’（）()—\-…]/

/**
 * 样式3 逐字大小微扰：完全确定性的轻量哈希（同一字同一位置不会跳变），
 * 范围约 0.94x – 1.084x，避免每个字一样大；空格与标点不缩放。
 */
export function getHeroCharScale(char: string, charIndex: number, lineIndex: number): number {
  if (NO_SCALE_CHAR.test(char)) return 1
  const cp = char.codePointAt(0) ?? 0
  const bucket = (cp * 31 + charIndex * 17 + lineIndex * 13) % 17
  return 0.94 + bucket * 0.009
}

/** 样式3（Windows 适配版）同屏上下文行数：前 3 句 + 当前句 + 后 5 句，填满上下空间同时保持当前句焦点 */
export const STYLE3_PREV_LINES = 3
export const STYLE3_NEXT_LINES = 5

/** 样式3 尚无当前行（未开始播放 / 首句时间戳之前）时的初始同屏行数 */
export const STYLE3_IDLE_LINES = 12

/**
 * 样式3（Windows 适配版）的「焦点附近窗口」定义（前 3 句 + 当前句 + 后 5 句）。
 * 说明：当前 LyricsPane 为支持滚轮手滚全曲与点击任意行，样式 2/3/4 均全量渲染所有行，
 * 本函数未被运行时消费；保留用于窗口语义/测试基准，未来若做虚拟列表须保证全行可达。
 */
export function getStyle3VisibleRange(
  lineIndex: number,
  total: number
): { start: number; end: number } {
  if (total <= 0) return { start: 0, end: -1 }
  if (lineIndex < 0) return { start: 0, end: Math.min(total - 1, STYLE3_IDLE_LINES - 1) }
  return {
    start: Math.max(0, lineIndex - STYLE3_PREV_LINES),
    end: Math.min(total - 1, lineIndex + STYLE3_NEXT_LINES),
  }
}

/** 样式2（flat-fx 平面特效）：上一句 + 当前句 + 下面 7 句，填满当前句下方的空白舞台 */
export const STYLE2_PREV_LINES = 1
export const STYLE2_NEXT_LINES = 7
/** 样式2 初始无当前行时的同屏行数 */
export const STYLE2_IDLE_LINES = 8

/**
 * 样式2（flat-fx）的「焦点附近窗口」定义（上一句 + 当前句 + 后 7 句）。
 * 说明：当前未启用窗口裁剪，样式 2/3/4 全量渲染以保留手滚全行浏览，见 LyricsPane。
 */
export function getStyle2VisibleRange(
  lineIndex: number,
  total: number
): { start: number; end: number } {
  if (total <= 0) return { start: 0, end: -1 }
  if (lineIndex < 0) return { start: 0, end: Math.min(total - 1, STYLE2_IDLE_LINES - 1) }
  return {
    start: Math.max(0, lineIndex - STYLE2_PREV_LINES),
    end: Math.min(total - 1, lineIndex + STYLE2_NEXT_LINES),
  }
}

/**
 * 样式4（狂野平面）比样式3更聚焦：不保留上一句，只保留当前句 + 后 2 句。
 * 同 getStyle4VisibleRange 当前仅作为窗口语义/测试基准，运行时未做裁剪。
 */
export const STYLE4_PREV_LINES = 0
export const STYLE4_NEXT_LINES = 2
export const STYLE4_IDLE_LINES = 6

/**
 * 样式4 的焦点窗口范围（当前句 + 后 2 句）。
 * 说明：当前未启用窗口裁剪，样式 2/3/4 全量渲染所有行以支持手滚全曲与点击任意行。
 */
export function getStyle4VisibleRange(
  lineIndex: number,
  total: number
): { start: number; end: number } {
  if (total <= 0) return { start: 0, end: -1 }
  if (lineIndex < 0) return { start: 0, end: Math.min(total - 1, STYLE4_IDLE_LINES - 1) }
  return {
    start: Math.max(0, lineIndex - STYLE4_PREV_LINES),
    end: Math.min(total - 1, lineIndex + STYLE4_NEXT_LINES),
  }
}

/** 翻译行字号上下限（px）：窄窗口按视口宽度收缩，避免挤压主歌词行 */
export const LYRIC_TRANSLATION_FONT_MIN = 12
export const LYRIC_TRANSLATION_FONT_MAX = 28
/** 低于该视口宽度（px）视为窄窗口：翻译行限制行数并省略，hover title 保留全文 */
export const LYRIC_TRANSLATION_NARROW_WIDTH = 720
/** 当前句翻译最多 3 行、上下文翻译最多 2 行 */
export const LYRIC_TRANSLATION_HERO_MAX_LINES = 3
export const LYRIC_TRANSLATION_IDLE_MAX_LINES = 2
const LYRIC_TRANSLATION_HERO_LONG_CHARS = 72
const LYRIC_TRANSLATION_IDLE_LONG_CHARS = 48

/**
 * 计算翻译行字号：随主歌词字号按比例缩放，并受 [12, 28]px 与视口宽度（约 3.2vw）三重约束。
 * viewportWidth <= 0 时（如尚未测量/测试默认）不启用宽度上限，只保留固定上下限。
 */
export function computeLyricTranslationFontSize(
  baseFontSize: number,
  viewportWidth: number,
  ratio: number
): number {
  const scaled = Math.round(baseFontSize * ratio)
  const widthCap =
    viewportWidth > 0
      ? Math.max(LYRIC_TRANSLATION_FONT_MIN, Math.floor(viewportWidth * 0.032))
      : LYRIC_TRANSLATION_FONT_MAX
  return Math.max(
    LYRIC_TRANSLATION_FONT_MIN,
    Math.min(scaled, LYRIC_TRANSLATION_FONT_MAX, widthCap)
  )
}

/**
 * 返回翻译行应截断到的行数；0 表示完整展示（仅普通换行）。
 * 触发条件：窄窗口（<720px）、超长文本（当前句 >72 字符 / 上下文 >48 字符）或显式换行超限。
 */
export function getLyricTranslationClampLines(
  text: string,
  viewportWidth: number,
  role: 'hero' | 'idle'
): number {
  const compact = text.replace(/\s+/g, ' ').trim()
  if (!compact) return 0
  const explicitLines = text.split(/\r\n|\n|\r/).filter((line) => line.trim().length > 0).length
  const maxLines =
    role === 'hero' ? LYRIC_TRANSLATION_HERO_MAX_LINES : LYRIC_TRANSLATION_IDLE_MAX_LINES
  const longChars =
    role === 'hero' ? LYRIC_TRANSLATION_HERO_LONG_CHARS : LYRIC_TRANSLATION_IDLE_LONG_CHARS
  const narrow = viewportWidth > 0 && viewportWidth < LYRIC_TRANSLATION_NARROW_WIDTH
  const tooLong = Array.from(compact).length > longChars
  if (!narrow && !tooLong && explicitLines <= maxLines) return 0
  return maxLines
}

export interface WildHeroVariant {
  key: string
  font: string
  rotate: number
}

/** 样式4 当前歌词的字体 / 倾角：比样式3更夸张，正负大角度交替 */
export const WILD_HERO_VARIANTS: readonly WildHeroVariant[] = [
  // 样式4 固定单字族（得意黑），避免中英文两种字体来回跳造成版面杂乱
  { key: 'a', font: "'JLocal Smiley Sans', sans-serif", rotate: -3.6 },
  { key: 'b', font: "'JLocal Smiley Sans', sans-serif", rotate: 2.8 },
  { key: 'c', font: "'JLocal Smiley Sans', sans-serif", rotate: 3.8 },
  { key: 'd', font: "'JLocal Smiley Sans', sans-serif", rotate: -2.6 },
]

export const STYLE4_HERO_FONT_MIN = 46
export const STYLE4_HERO_FONT_MAX = 920

export interface Style4HeroLayout {
  fontSize: number
  /** 当前句的最大宽度（em）：让 CSS 按 1–3 行折叠，而不是被压成一行小字 */
  maxWidthEm: number
  lines: number
}

/**
 * 样式4 当前歌词的排版：短句 1 行、中句 2 行、长句 3 行折叠，
 * 按「每行字数 + 可用高度」共同决定字号，让当前句比旧版更大、更充分地占满舞台。
 */
export function computeStyle4HeroLayout(
  text: string,
  viewportWidth: number,
  viewportHeight: number
): Style4HeroLayout {
  const width = viewportWidth > 0 ? viewportWidth : 1200
  const height = viewportHeight > 0 ? viewportHeight : 720
  const units = estimateLyricUnits(text)
  let lines = 1
  if (units > 2.6) lines = 2
  if (units > 7.5) lines = 3
  const perLine = Math.max(1, Math.ceil(units / lines))
  // 横向预留两侧装饰与旋转溢出空间（96px），并预留逐字缩放造成的宽度波动，
  // 避免样式4 的长英文 / 倾斜句在右侧被裁切出界
  const byWidth = (Math.max(180, width - 96) * 0.84) / (perLine * 0.94)
  // 纵向占约 74% 舞台高度，给上下各留一行极小的上下文
  const byHeight = (height * 0.74) / (lines * 0.92)
  const size = Math.min(byWidth, byHeight)
  const fontSize = Math.round(Math.max(STYLE4_HERO_FONT_MIN, Math.min(STYLE4_HERO_FONT_MAX, size)))
  return {
    fontSize,
    maxWidthEm: Number((perLine + 0.35).toFixed(2)),
    lines,
  }
}

/** 样式4 当前歌词字号（兼容旧调用）：取折叠排版的字号 */
export function computeStyle4HeroFontSize(
  text: string,
  viewportWidth: number,
  viewportHeight: number
): number {
  return computeStyle4HeroLayout(text, viewportWidth, viewportHeight).fontSize
}

/** 样式4 逐字大小扰动范围比样式3略宽（约 0.94x – 1.076x），保留错落感同时避免字形过大压住邻字 */
export function getWildCharScale(char: string, charIndex: number, lineIndex: number): number {
  if (NO_SCALE_CHAR.test(char)) return 1
  const cp = char.codePointAt(0) ?? 0
  const bucket = (cp * 37 + charIndex * 19 + lineIndex * 17) % 17
  return 0.94 + bucket * 0.0085
}
