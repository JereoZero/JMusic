import { colord } from 'colord'

/** 缓入缓出（cubic in-out）：起止都慢，中段略快，切歌底色过渡更柔和，不会一上来就猛跳 */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/** 缓出（cubic out）：起步即走、尾段收得干净，主题色切换与背景节奏同步 */
export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

/** 判断一个字符串能否被 colord 解析成合法颜色 */
export function isValidColor(value: string): boolean {
  return colord(value).isValid()
}

/** 在两个 hex 颜色之间按 eased 进度插值，返回混合后的 hex */
export function mixColor(fromHex: string, toHex: string, eased: number): string {
  const from = colord(fromHex).toRgb()
  const to = colord(toHex).toRgb()
  return colord({
    r: Math.round(from.r + (to.r - from.r) * eased),
    g: Math.round(from.g + (to.g - from.g) * eased),
    b: Math.round(from.b + (to.b - from.b) * eased),
  }).toHex()
}

/** 系统是否开启「减少动态效果」；非浏览器环境按 false 处理 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)')?.matches === true
  )
}

/** 统一的 RAF 调度：环境缺 rAF 时回退 16ms 定时器，保证动画仍可推进 */
export function scheduleFrame(callback: () => void): number {
  return typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame(callback)
    : (setTimeout(callback, 16) as unknown as number)
}

/** 与 scheduleFrame 配对的取消逻辑，rAF / 定时器两种回退都能清理 */
export function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id)
  else clearTimeout(id)
}

/** 低饱和端点（灰阶 / 近灰）的色相不稳定，低于此饱和度时回退 RGB 插值 */
const LOW_SATURATION_HSL_THRESHOLD = 8

/**
 * 在 HSL 空间沿最短色相弧插值，用于主色切换的「滑动色轴」过渡。
 * - 色相走最短弧（例如 350° → 10° 经过 0°，而不是绕 180° 大半圈）
 * - 饱和度 / 亮度线性插值
 * - 任一端低于灰阶阈值时退回 RGB mixColor，避免灰阶附近色相抖动
 */
export function mixColorHsl(fromHex: string, toHex: string, eased: number): string {
  const from = colord(fromHex)
  const to = colord(toHex)
  if (!from.isValid() || !to.isValid()) return mixColor(fromHex, toHex, eased)
  if (eased <= 0) return from.toHex()
  if (eased >= 1) return to.toHex()

  const fromHsl = from.toHsl()
  const toHsl = to.toHsl()
  if (
    fromHsl.s < LOW_SATURATION_HSL_THRESHOLD ||
    toHsl.s < LOW_SATURATION_HSL_THRESHOLD ||
    fromHsl.l <= 1 ||
    fromHsl.l >= 99 ||
    toHsl.l <= 1 ||
    toHsl.l >= 99
  ) {
    return mixColor(fromHex, toHex, eased)
  }

  let delta = toHsl.h - fromHsl.h
  if (delta > 180) delta -= 360
  if (delta < -180) delta += 360
  const h = (((fromHsl.h + delta * eased) % 360) + 360) % 360
  const s = fromHsl.s + (toHsl.s - fromHsl.s) * eased
  const l = fromHsl.l + (toHsl.l - fromHsl.l) * eased
  return colord({ h, s, l }).toHex()
}
