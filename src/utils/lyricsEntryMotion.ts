/**
 * 播放栏左下角封面 / 歌曲信息 ↔ 歌词页（普通布局）及普通歌词页 ↔ 全屏歌词进出的共享封面参数与几何抓取。
 *
 * - 打开歌词：在切换 showLyrics 前抓取底栏封面当前视觉矩形，普通歌词页挂载后同一张封面
 *   用 FLIP overlay 从底栏位置飞到左侧 280px 封面位置；
 * - 关闭歌词：从歌词页封面反向飞回底栏封面位置，面板内容同步淡出；
 * - 普通歌词页 ↔ 全屏歌词：沿用同一套覆盖层，起止点取自普通大封面与沉浸层封面（含暂停缩放/倾角），
 *   避免整页淡入淡出时封面突然换位；
 * - 减少动态效果 / 低性能模式 / 无 WAAPI 时退化为原有淡出，不创建 overlay。
 */
import {
  compensateScaledRadius,
  getComputedStyleSafe,
  toRectLike,
  type RectLike,
} from './coverMorph'

export const LYRICS_VIEW_MOTION = {
  cover: {
    enterMs: 420,
    leaveMs: 320,
    enterEasing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    leaveEasing: 'cubic-bezier(0.4, 0, 0.2, 1)',
  },
  content: {
    fadeOutMs: 150,
    enterMs: 340,
    enterDelayMs: 70,
  },
} as const

export const LYRICS_PLAYERBAR_COVER_SELECTOR = '[data-playerbar-cover]'
export const LYRICS_NORMAL_COVER_SELECTOR = '[data-lyrics-normal-cover]'
export const LYRICS_IMMERSIVE_ROOT_SELECTOR = '[data-lyrics-mode="immersive"]'
export const LYRICS_IMMERSIVE_COVER_TARGET_SELECTOR = '[data-lyrics-cover-target]'
export const LYRICS_IMMERSIVE_COVER_STAGE_SELECTOR = '[data-lyrics-cover-stage]'

export interface LyricsCoverOrigin {
  rect: RectLike
  borderRadius: string
}

/** 封面当前视觉几何：已扣除旋转造成的包围盒膨胀，rotation 为绕中心的角度（度） */
export interface LyricsCoverVisual {
  rect: RectLike
  borderRadius: string
  rotation: number
}

export interface LyricsCoverMorphState {
  direction: 'enter' | 'leave'
  from: RectLike
  to: RectLike
  fromBorderRadius: string
  toBorderRadius: string
  /** 起止封面相对中心旋转角度（度）；暂停态沉浸封面常带 -2.2deg */
  fromRotation?: number
  toRotation?: number
}

export interface LyricsCoverMorphFrame {
  transform: string
  borderRadius: string
}

export interface LyricsCoverMorphPlan {
  /** 覆盖层实际布局尺寸；取起止矩形中较大的一方，避免小尺寸布局被 transform 放大后发糊 */
  layout: RectLike
  layoutBorderRadius: string
  frames: [LyricsCoverMorphFrame, LyricsCoverMorphFrame]
}

/**
 * 规划歌词共享封面覆盖层的布局与关键帧。
 *
 * 只在「大尺寸布局」上做 <=1 倍的缩放（进入：大目标反缩到小底栏；退出：大来源缩回小底栏），
 * 避免沿用 48px 布局再放大 5.8 倍：WebView 会按 48px 栅格化后拉伸，整张大封面在飞行途中发糊，
 * 落定才切回 280px 真封面，被感知成「模糊一下」。圆角按 scale 反算，视觉圆角仍贴合起止封面。
 */
export function planLyricsCoverMorph(morph: LyricsCoverMorphState): LyricsCoverMorphPlan {
  const fromArea = morph.from.width * morph.from.height
  const toArea = morph.to.width * morph.to.height
  const layoutIsFrom = fromArea >= toArea
  const layout = layoutIsFrom ? morph.from : morph.to
  const layoutBorderRadius = layoutIsFrom ? morph.fromBorderRadius : morph.toBorderRadius
  const layoutCenterX = layout.left + layout.width / 2
  const layoutCenterY = layout.top + layout.height / 2
  const round = (value: number) => Number(value.toFixed(4))
  const frameFor = (rect: RectLike, borderRadius: string, rotation = 0): LyricsCoverMorphFrame => {
    const scaleX = layout.width > 0 ? rect.width / layout.width : 1
    const scaleY = layout.height > 0 ? rect.height / layout.height : 1
    // 覆盖层用 top/left 定位到 layout，transform-origin 居中：按中心位移 + 缩放/旋转，
    // 这样带暂停倾角的终点也能绕中心旋转，落点四角与真实封面完全重合。
    const dx = rect.left + rect.width / 2 - layoutCenterX
    const dy = rect.top + rect.height / 2 - layoutCenterY
    const normalizedRotation = Math.abs(rotation) < 0.001 ? 0 : round(rotation)
    const rotatePart = normalizedRotation !== 0 ? ` rotate(${normalizedRotation}deg)` : ''
    return {
      transform: `translate3d(${round(dx)}px, ${round(dy)}px, 0)${rotatePart} scale(${round(scaleX)}, ${round(scaleY)})`,
      borderRadius: compensateScaledRadius(borderRadius, scaleX),
    }
  }
  return {
    layout,
    layoutBorderRadius,
    frames: [
      frameFor(morph.from, morph.fromBorderRadius, morph.fromRotation),
      frameFor(morph.to, morph.toBorderRadius, morph.toRotation),
    ],
  }
}

let pendingOrigin: LyricsCoverOrigin | null = null

/** 读取元素圆角；jsdom / 样式未加载得到 0px 时退回该位置的设计圆角 */
export function resolveLyricsBorderRadius(element: Element, fallback: string): string {
  const radius = getComputedStyleSafe(element).borderRadius
  return radius && radius !== '0px' ? radius : fallback
}

interface ParsedCoverTransform {
  scaleX: number
  scaleY: number
  rotation: number
}

/** 解析 computed transform 中的缩放与平面旋转（matrix / matrix3d），失败时按无变换处理 */
function parseCoverTransform(transform: string): ParsedCoverTransform {
  const identity: ParsedCoverTransform = { scaleX: 1, scaleY: 1, rotation: 0 }
  const value = transform?.trim()
  if (!value || value === 'none') return identity
  const matrix = /^matrix\(([^)]+)\)$/.exec(value)
  const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(value)
  const numbers = (matrix?.[1] ?? matrix3d?.[1])?.split(',').map((part) => Number(part.trim()))
  if (!numbers) return identity
  const [a, b, c, d] =
    matrix && numbers.length >= 4
      ? numbers
      : matrix3d && numbers.length >= 16
        ? [numbers[0], numbers[1], numbers[4], numbers[5]]
        : []
  if (![a, b, c, d].every(Number.isFinite)) return identity
  const scaleX = Math.hypot(a, b) || 1
  const scaleY = Math.hypot(c, d) || 1
  const rotation = (Math.atan2(b, a) * 180) / Math.PI
  return {
    scaleX,
    scaleY,
    rotation: Math.abs(rotation) < 0.001 ? 0 : rotation,
  }
}

function scaleCoverBorderRadius(radius: string, scale: number): string {
  if (!Number.isFinite(scale) || scale <= 0 || scale === 1) return radius
  return radius.replace(/(\d*\.?\d+)px/g, (_, value: string) => {
    const adjusted = Number(value) * scale
    return `${Number(adjusted.toFixed(3))}px`
  })
}

/**
 * 抓取封面最终视觉几何：
 * - 旋转会把 getBoundingClientRect 撑大成轴对齐包围盒，这里按「中心 + 布局尺寸 × 缩放」还原未旋转视觉框，
 *   并单独返回旋转角，供覆盖层落定时同步倾斜；
 * - 圆角按元素自身缩放折算成视觉圆角，暂停态缩小的封面落点不会突然变圆/变尖。
 */
export function measureLyricsCoverVisual(
  element: HTMLElement,
  fallbackRadius = '32px'
): LyricsCoverVisual | null {
  if (typeof window === 'undefined') return null
  const bounding = element.getBoundingClientRect()
  if (!bounding || bounding.width <= 0 || bounding.height <= 0) return null
  const style = getComputedStyleSafe(element)
  const { scaleX, scaleY, rotation } = parseCoverTransform(style.transform ?? '')
  let rect: RectLike = toRectLike(bounding)
  if (rotation !== 0 && element.offsetWidth > 0 && element.offsetHeight > 0) {
    const width = Math.abs(element.offsetWidth * scaleX)
    const height = Math.abs(element.offsetHeight * scaleY)
    const centerX = bounding.left + bounding.width / 2
    const centerY = bounding.top + bounding.height / 2
    rect = {
      left: centerX - width / 2,
      top: centerY - height / 2,
      width,
      height,
    }
  }
  const averageScale = Math.sqrt(Math.abs(scaleX * scaleY)) || 1
  const radius = resolveLyricsBorderRadius(element, fallbackRadius)
  return {
    rect,
    borderRadius: scaleCoverBorderRadius(radius, averageScale),
    rotation,
  }
}

/** 沉浸层可能同时存在大封面与底栏缩略图（Windows 等），取可见且面积最大的那颗作为转场目标 */
export function findLyricsImmersiveCoverTarget(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      `${LYRICS_IMMERSIVE_ROOT_SELECTOR} ${LYRICS_IMMERSIVE_COVER_TARGET_SELECTOR}`
    )
  )
  let best: HTMLElement | null = null
  let bestArea = 0
  for (const candidate of candidates) {
    const rect = candidate.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) continue
    const style = getComputedStyleSafe(candidate)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    const area = rect.width * rect.height
    if (area > bestArea) {
      best = candidate
      bestArea = area
    }
  }
  return best
}

/** 找到需要整体隐藏的封面舞台（含光环/黑胶等装饰）；没有舞台标记时退回隐藏封面按钮本身 */
export function findLyricsImmersiveCoverStage(target: HTMLElement): HTMLElement {
  return target.closest<HTMLElement>(LYRICS_IMMERSIVE_COVER_STAGE_SELECTOR) ?? target
}

/** 打开歌词前抓取底栏封面视觉矩形；不存在 / 隐藏 / 无布局时清空，避免误用旧来源 */
export function captureLyricsEntryOrigin(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    pendingOrigin = null
    return
  }
  const cover = document.querySelector<HTMLElement>(LYRICS_PLAYERBAR_COVER_SELECTOR)
  if (!cover) {
    pendingOrigin = null
    return
  }
  const rect = cover.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) {
    pendingOrigin = null
    return
  }
  pendingOrigin = {
    rect: toRectLike(rect),
    borderRadius: resolveLyricsBorderRadius(cover, '12px'),
  }
}

export function consumeLyricsEntryOrigin(): LyricsCoverOrigin | null {
  const origin = pendingOrigin
  pendingOrigin = null
  return origin
}

export function clearLyricsEntryOrigin(): void {
  pendingOrigin = null
}
