import { colord } from 'colord'

/**
 * 预设主题色。顺序即设置页里的展示顺序：蓝色 → 橙色 → 荧光绿 → 自定义。
 */
export const THEMES = {
  blue: {
    id: 'blue',
    name: '蓝色',
    // 与侧栏 Logo 主蓝保持一致（#44A8FC）
    primary: '#44A8FC',
  },
  orange: {
    id: 'orange',
    name: '橙色',
    primary: '#f97316',
  },
  neonGreen: {
    id: 'neonGreen',
    name: '荧光绿',
    // 比原 #2DD32A 略压暗一档，保留荧光感但不再刺眼
    primary: '#2AB52D',
  },
} as const

export type ThemeId = keyof typeof THEMES
export type Theme = (typeof THEMES)[ThemeId]

/** 预设主题的展示顺序（设置页按此顺序渲染） */
export const THEME_ORDER: ThemeId[] = ['blue', 'orange', 'neonGreen']

/** 「自定义」不是预设主题，只是一个选择项 */
export const CUSTOM_THEME_ID = 'custom' as const

/** 「随专辑」：主题色跟随当前播放歌曲的封面主色，没有封面时回退默认蓝色 */
export const ADAPTIVE_THEME_ID = 'adaptive' as const

export type ThemeSelection = ThemeId | typeof CUSTOM_THEME_ID | typeof ADAPTIVE_THEME_ID

export const DEFAULT_THEME_ID: ThemeId = 'blue'

/** 自定义色的初始值（用户第一次点开取色器时看到的就是这个） */
export const DEFAULT_CUSTOM_COLOR = '#8b5cf6'

/** 判断一个值是否是有效的预设主题 id（用于兜底旧持久化数据） */
export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEMES, value)
}

/** 判断一个值是否是有效的选择项（预设 / 自定义 / 随专辑） */
export function isThemeSelection(value: unknown): value is ThemeSelection {
  return value === CUSTOM_THEME_ID || value === ADAPTIVE_THEME_ID || isThemeId(value)
}

/**
 * 把封面主色压成「亮而纯」的主题色。
 *
 * 三个预设的 HSL 都落在 L≈50%、S 66%~100% 这一档（#00A8FF / #f97316 / #2DD32A），
 * 适配色只保留封面的色相，饱和度与亮度对齐同一档，风格才统一。
 *
 * @param h 封面主色的色相（0-360）
 * @param s 封面主色的饱和度（0-100，与 colord 的 `toHsl()` 一致）
 * @returns 亮而纯的强调色；灰阶封面（几乎无色相）返回 null，由调用方回退默认蓝色
 */
export function vividAccent(h: number, s: number): string | null {
  // 灰阶封面没有可用色相，强行提饱和只会得到发脏的颜色
  if (!Number.isFinite(h) || !Number.isFinite(s) || s < 12) return null
  return colord({ h, s: Math.min(Math.max(s, 66), 95), l: 52 }).toHex()
}

/** 规范化用户输入的颜色，非法值返回 null */
export function normalizeHex(value: string | null | undefined): string | null {
  if (!value) return null
  const parsed = colord(value)
  if (!parsed.isValid()) return null
  return parsed.toHex()
}

/**
 * 主题色块上的前景色：亮色底用近黑、暗色底用白。
 * 平面设计偏爱整块实色，前景必须按底色亮度选，否则浅色主题会「白字糊在亮色上」。
 */
export function getOnPrimary(hex: string): string {
  return colord(hex).brightness() > 0.4 ? '#0b0b0d' : '#ffffff'
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.substring(0, 2), 16)
  const g = parseInt(clean.substring(2, 4), 16)
  const b = parseInt(clean.substring(4, 6), 16)
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(0, 0, 0, ${alpha})`
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
