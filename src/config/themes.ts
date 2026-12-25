import { colord } from 'colord'

/**
 * 预设主题色。顺序即设置页里的展示顺序：蓝色 → 橙色 → 青绿 → 自定义。
 */
/** 全局主色 CSS 变量：组件内联样式统一消费它，随根节点平滑过渡与自由选色预览即时变化 */
export const PRIMARY_COLOR_CSS_VAR = 'var(--primary-color)'

export const THEMES = {
  blue: {
    id: 'blue',
    name: '蓝色',
    // Logo 源文件是 Display P3（主像素 #47A9FF），经色彩管理换算到 sRGB 约为 #00ACFF；
    // 主题色用这个 sRGB 等价值，才会和屏幕上实际显示的 Logo 蓝一致，
    // 直接写 P3 原始数值 #47A9FF 会发灰。
    primary: '#00acff',
  },
  orange: {
    id: 'orange',
    name: '橙色',
    primary: '#fc554c',
  },
  neonGreen: {
    id: 'neonGreen',
    name: '青绿',
    // 与橙色同一明度档，白字可读性接近默认蓝
    primary: '#3bb2bf',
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

/** 相对亮度（WCAG 2.x）：用于判断白字落在主题色上的可读性 */
function relativeLuminance(hex: string): number {
  const rgb = colord(hex).toRgb()
  const channel = (value: number) => {
    const s = value / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b)
}

/** 白色前景与主题色背景的对比度（1 ~ 21） */
export function whiteContrastRatio(hex: string): number {
  if (!colord(hex).isValid()) return 1
  return 1.05 / (relativeLuminance(hex) + 0.05)
}

/**
 * 白字在主题色上的最低可读基线：对齐现有预设里最低的蓝色（#00acff ≈ 2.52）。
 * 预设色本身已在这个基线之上，保持原色不变；只压暗过亮的自定义色 / 封面色。
 */
export const MIN_WHITE_ACCENT_CONTRAST = 2.5

/**
 * 保证主题色填充上的白色前景可读。
 * 仅当颜色过亮（与白色对比度低于基线）时，保持色相与饱和度不变、逐步压低 HSL 亮度，
 * 找到仍满足基线的最亮值；预设色与正常偏暗的颜色原样返回。
 */
export function ensureReadableAccent(hex: string): string {
  const parsed = colord(hex)
  if (!parsed.isValid()) return hex
  const normalized = parsed.toHex()
  if (whiteContrastRatio(normalized) >= MIN_WHITE_ACCENT_CONTRAST) return normalized

  const { h, s, l } = parsed.toHsl()
  let lo = 0
  let hi = l
  let best = colord({ h, s, l: 0 }).toHex()
  // 二分寻找「仍满足白字对比度」的最大亮度，保住颜色的鲜亮感
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    const candidate = colord({ h, s, l: mid }).toHex()
    if (whiteContrastRatio(candidate) >= MIN_WHITE_ACCENT_CONTRAST) {
      best = candidate
      lo = mid
    } else {
      hi = mid
    }
  }
  return best
}

/**
 * 把封面主色压成「亮而纯」的主题色。
 *
 * 三个预设的 HSL 都落在 L≈50%、S 66%~100% 这一档，
 * 适配色只保留封面的色相，饱和度与亮度对齐同一档，风格才统一；
 * 若该色相在 L≈52% 时过亮（黄 / 青等极限色），自动压暗到白字可读基线。
 *
 * @param h 封面主色的色相（0-360）
 * @param s 封面主色的饱和度（0-100，与 colord 的 `toHsl()` 一致）
 * @returns 亮而纯的强调色；灰阶封面（几乎无色相）返回 null，由调用方回退默认蓝色
 */
export function vividAccent(h: number, s: number): string | null {
  // 灰阶封面没有可用色相，强行提饱和只会得到发脏的颜色
  if (!Number.isFinite(h) || !Number.isFinite(s) || s < 12) return null
  return ensureReadableAccent(colord({ h, s: Math.min(Math.max(s, 66), 95), l: 52 }).toHex())
}

/** 规范化用户输入的颜色，非法值返回 null */
export function normalizeHex(value: string | null | undefined): string | null {
  if (!value) return null
  const parsed = colord(value)
  if (!parsed.isValid()) return null
  return parsed.toHex()
}

/**
 * 主题色填充按钮 / 角标上的前景色：一律白色。
 * 不再根据底色亮度切深色（--surface-0）或透明，深色前景在蓝 / 橙 / 荧光绿主题上
 * 会显得发脏，统一白色最干净；过亮的主题色会在 ensureReadableAccent 中自动压暗。
 */
export function getOnPrimary(_hex: string): string {
  return '#ffffff'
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
