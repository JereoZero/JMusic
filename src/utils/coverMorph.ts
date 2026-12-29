/**
 * 列表 ↔ 二级详情共享封面 FLIP 动效的纯计算与 DOM 辅助。
 *
 * - 所有 API 都是可选的：jsdom、旧 WebView、减少动态效果或低性能模式下
 *   `canUseCoverMorph()` 返回 false，调用方应直接走无共享封面的普通切换；
 * - 坐标统一使用视口坐标系（getBoundingClientRect），overlay 以 top-left 为原点做
 *   translate + scale，避免逐帧改 left/top/width/height 触发布局。
 */

export interface RectLike {
  left: number
  top: number
  width: number
  height: number
}

export interface CoverMorphMetrics {
  dx: number
  dy: number
  scaleX: number
  scaleY: number
}

export interface CoverSnapshot {
  rect: RectLike
  /** 封面根节点内部内容（img 或占位图）的克隆，固定为 100% 填充 overlay */
  content: HTMLElement
  backgroundColor: string
  backgroundImage: string
  borderRadius: string
}

/** 安全读取计算样式：无 window / 测试环境的兜底空样式，供快照与动效来源抓取共用 */
export function getComputedStyleSafe(element: Element): CSSStyleDeclaration {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return {
      borderRadius: '',
      backgroundColor: '',
      backgroundImage: '',
      color: '',
    } as unknown as CSSStyleDeclaration
  }
  return window.getComputedStyle(element)
}

export function toRectLike(rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>): RectLike {
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  }
}

/** 目标封面至少 35% 面积落在网格滚动视口内才执行返回 FLIP，避免飞向虚拟列表屏外的占位行 */
export function isRectVisibleWithin(target: RectLike, viewport: RectLike): boolean {
  if (viewport.width <= 0 || viewport.height <= 0) return false
  const overlapX =
    Math.min(target.left + target.width, viewport.left + viewport.width) -
    Math.max(target.left, viewport.left)
  const overlapY =
    Math.min(target.top + target.height, viewport.top + viewport.height) -
    Math.max(target.top, viewport.top)
  if (overlapX <= 0 || overlapY <= 0) return false
  return overlapX * overlapY >= target.width * target.height * 0.35
}

export function computeCoverMorph(source: RectLike, target: RectLike): CoverMorphMetrics {
  const scaleX = source.width > 0 ? target.width / source.width : 1
  const scaleY = source.height > 0 ? target.height / source.height : 1
  return {
    dx: target.left - source.left,
    dy: target.top - source.top,
    scaleX,
    scaleY,
  }
}

/** 用户是否允许界面过渡（减少动态效果或低性能模式下降级为无动效） */
export function shouldAnimateDetailMotion(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  if (media?.matches) return false
  return !document.documentElement.classList.contains('low-performance')
}

/** Web Animations API 是否可用于共享封面覆盖层；不可用时直接跳过 overlay，避免留下半透明残影 */
export function canUseCoverMorph(): boolean {
  return (
    shouldAnimateDetailMotion() &&
    typeof Element !== 'undefined' &&
    typeof Element.prototype.animate === 'function'
  )
}

/** transform: scale 会同比缩放 border-radius；终点按 scale 反向补偿，落位时视觉圆角才等于目标值 */
export function compensateScaledRadius(radius: string, scale: number): string {
  if (!Number.isFinite(scale) || scale <= 0) return radius
  return radius.replace(/(\d*\.?\d+)px/g, (_, value: string) => {
    const adjusted = Number(value) / scale
    return `${Number(adjusted.toFixed(3))}px`
  })
}

/** 抓取封面当前视觉快照：矩形、内部图片/占位内容克隆、背景色与圆角 */
export function captureCoverSnapshot(visual: Element): CoverSnapshot | null {
  if (typeof window === 'undefined') return null
  if (!visual.firstElementChild) return null
  const rect = visual.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null

  const innerSource = visual.firstElementChild
  const innerStyles = window.getComputedStyle(innerSource)
  const content = innerSource.cloneNode(true) as HTMLElement
  content.style.width = '100%'
  content.style.height = '100%'
  content.style.pointerEvents = 'none'
  content.removeAttribute('id')
  // 占位图的渐变/图标颜色依赖主题 CSS 变量；overlay 挂在 shell 内时变量可用，但仍固化计算值
  // 防止跨层级或 portal 容器变化后丢失主题色。
  const innerInline = innerSource instanceof HTMLElement ? innerSource.style : null
  content.style.color = innerStyles.color || innerInline?.color || ''
  const computedInnerBackground = innerStyles.backgroundImage
  const backgroundImage =
    computedInnerBackground && computedInnerBackground !== 'none'
      ? computedInnerBackground
      : (innerInline?.backgroundImage ?? '')
  if (backgroundImage) {
    content.style.backgroundImage = 'none'
    content.style.backgroundColor = 'transparent'
  }

  const styles = window.getComputedStyle(visual)
  const inlineStyle = visual instanceof HTMLElement ? visual.style : null
  const computedBackground = styles.backgroundColor
  const backgroundColor =
    computedBackground && computedBackground !== 'transparent'
      ? computedBackground
      : inlineStyle?.backgroundColor || computedBackground || 'transparent'
  return {
    rect: toRectLike(rect),
    content,
    backgroundColor,
    backgroundImage,
    borderRadius: styles.borderRadius || inlineStyle?.borderRadius || '0px',
  }
}
