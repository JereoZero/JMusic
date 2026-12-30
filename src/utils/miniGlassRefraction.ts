/**
 * Windows Mini 液态玻璃圆键的折射副本对齐工具。
 *
 * WebView2 (Chromium 150) 的 backdrop-filter: url() 不会渲染 feImage 位移图，
 * 因此每个玻璃圆键内渲染一份专辑封面副本（.mini-glass-copy），
 * 用普通 SVG filter 弯折副本外圈。副本必须与背后真实封面像素对齐：
 * - 背景图尺寸 = 专辑框实际显示尺寸；
 * - 背景位置 = 专辑框左上角相对副本左上角的偏移；
 * 每次挂载、封面变化、歌词/队列/退出键布局变化与窗口缩放后重新计算。
 */
export const MINI_GLASS_COPY_PADDING = 16
export const MINI_GLASS_COPY_SELECTOR = '[data-mini-glass-copy]'

export type MiniGlassControl = 'return' | 'mode' | 'pause' | 'like'

/** 四个玻璃圆键的直径：与 MiniPlayerView 中的 h-/w- class 保持一致 */
export const MINI_GLASS_BUTTON_SIZES: Record<MiniGlassControl, number> = {
  return: 36,
  mode: 38,
  pause: 46,
  like: 38,
}

/**
 * 把所有玻璃副本的封面背景对齐到真实专辑框；返回本次同步的副本数量。
 * 无封面或元素不可见（宽高为 0）时跳过，避免写入无效的负偏移。
 */
export function syncMiniGlassCopies(
  root: HTMLElement,
  frame: HTMLElement,
  coverUrl: string | null
): number {
  if (!coverUrl) return 0
  const frameRect = frame.getBoundingClientRect()
  if (frameRect.width <= 0 || frameRect.height <= 0) return 0

  let synced = 0
  root.querySelectorAll<HTMLElement>(MINI_GLASS_COPY_SELECTOR).forEach((copy) => {
    const rect = copy.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    copy.style.backgroundImage = `url("${coverUrl}")`
    copy.style.backgroundSize = `${frameRect.width}px ${frameRect.height}px`
    copy.style.backgroundRepeat = 'no-repeat'
    copy.style.backgroundPosition = `${frameRect.left - rect.left}px ${frameRect.top - rect.top}px`
    synced += 1
  })
  return synced
}
