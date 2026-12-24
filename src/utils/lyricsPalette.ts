import { colord } from 'colord'
import { calmLyricsAccent } from './lyricsAccent'

/**
 * 平面歌词 / 平面特效歌词的专辑色板（0.15.1.8）
 *
 * 第二版（平面）之前使用近黑底色；现在所有底色都从专辑封面主色提亮并混入强调色，
 * 保证面板、顶栏、底栏、播放条都有可辨认的专辑色，而不是纯黑。
 */
export interface FlatLyricsPalette {
  /** 外层画布 / 左侧封面区底色 */
  canvas: string
  /** 右侧歌词舞台底色（比画布略亮，形成平面色块分区） */
  panel: string
  /** 歌词舞台顶栏 / 底栏 / 左侧分栏色带 */
  band: string
  /** 底部播放条底色 */
  dock: string
  /** 封面 hover 遮罩（同色系深色半透明，避免纯黑） */
  overlay: string
}

function mixHex(from: string, to: string, ratio: number): string {
  const a = colord(from).toRgb()
  const b = colord(to).toRgb()
  return colord({
    r: Math.round(a.r * (1 - ratio) + b.r * ratio),
    g: Math.round(a.g * (1 - ratio) + b.g * ratio),
    b: Math.round(a.b * (1 - ratio) + b.b * ratio),
  }).toHex()
}

function isUsableColor(value: string): boolean {
  return colord(value).isValid()
}

/**
 * 从专辑封面提取的 bgColor 与派生强调色 accent 生成平面色板。
 * - 非法 / 缺失颜色回退到深蓝灰，不会返回纯黑
 * - 专辑底色过暗时把 HSL 明度抬到至少 20%，确保底色是可辨认的专辑色
 * - 过亮时压低到 45%，避免白字歌词对比度不足
 */
export function buildFlatLyricsPalette(
  bgColor: string,
  accent: string,
  options?: { maxSaturation?: number }
): FlatLyricsPalette {
  const maxSaturation = options?.maxSaturation
  const calm = (color: string) =>
    typeof maxSaturation === 'number' ? calmLyricsAccent(color, maxSaturation) : color
  const safeAccent = calm(isUsableColor(accent) ? accent : '#4aa3b8')
  let base = colord(calm(isUsableColor(bgColor) ? bgColor : '#1c2d36'))
  const rawLightness = base.toHsl().l / 100
  if (rawLightness < 0.2) {
    base = base.lighten(0.2 - rawLightness)
  } else if (rawLightness > 0.45) {
    base = base.darken(rawLightness - 0.45)
  }

  const lifted = base.toHex()
  return {
    canvas: mixHex(lifted, safeAccent, 0.1),
    panel: mixHex(base.lighten(0.025).toHex(), safeAccent, 0.14),
    band: mixHex(base.darken(0.035).toHex(), safeAccent, 0.08),
    dock: mixHex(base.lighten(0.005).toHex(), safeAccent, 0.12),
    overlay: base.darken(0.12).alpha(0.62).toRgbString(),
  }
}
