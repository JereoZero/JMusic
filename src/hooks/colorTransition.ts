import { colord } from 'colord'

/** 缓入缓出（cubic in-out）：起止都慢，中段略快，切歌底色过渡更柔和，不会一上来就猛跳 */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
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
