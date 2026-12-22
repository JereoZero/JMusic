import { colord } from 'colord'

/** 沉浸歌词强调色的饱和度上限：避免高饱和专辑色派生出发荧光、刺眼的歌词颜色 */
export const MAX_LYRICS_ACCENT_SATURATION = 0.6
const MAX_GOLDEN_ANGLE_SATURATION = 0.48

/** 把颜色的 HSL 饱和度压到上限以内，保留色相与明度；非法色原样返回 */
export function calmLyricsAccent(color: string, maxSaturation: number): string {
  const parsed = colord(color)
  if (!parsed.isValid()) return color
  // colord 的 toHsl() 与 { h, s, l } 入参都使用 0-100 的百分比刻度
  const hsl = parsed.toHsl()
  const saturationPercent = maxSaturation * 100
  if (hsl.s <= saturationPercent) return parsed.toHex()
  return colord({ h: hsl.h, s: saturationPercent, l: hsl.l }).toHex()
}

/** 风格 3 的副色（旋转色相）同样压低饱和度，避免黄色 / 绿色副色变成荧光色 */
export function calmLyricsSecondaryAccent(color: string): string {
  return calmLyricsAccent(color, MAX_GOLDEN_ANGLE_SATURATION)
}
