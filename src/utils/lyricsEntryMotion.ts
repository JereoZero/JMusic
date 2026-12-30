/**
 * 播放栏左下角封面 / 歌曲信息 ↔ 歌词页（普通布局）进出的共享封面参数与来源抓取。
 *
 * - 打开歌词：在切换 showLyrics 前抓取底栏封面当前视觉矩形，普通歌词页挂载后同一张封面
 *   用 FLIP overlay 从底栏位置飞到左侧 280px 封面位置；
 * - 关闭歌词：从歌词页封面反向飞回底栏封面位置，面板内容同步淡出；
 * - 沉浸歌词 / 减少动态效果 / 低性能模式 / 无 WAAPI 时退化为原有淡出，不创建 overlay。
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

export interface LyricsCoverOrigin {
  rect: RectLike
  borderRadius: string
}

export interface LyricsCoverMorphState {
  direction: 'enter' | 'leave'
  from: RectLike
  to: RectLike
  fromBorderRadius: string
  toBorderRadius: string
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
  const round = (value: number) => Number(value.toFixed(4))
  const frameFor = (rect: RectLike, borderRadius: string): LyricsCoverMorphFrame => {
    const scaleX = layout.width > 0 ? rect.width / layout.width : 1
    const scaleY = layout.height > 0 ? rect.height / layout.height : 1
    const dx = rect.left - layout.left
    const dy = rect.top - layout.top
    return {
      transform: `translate3d(${round(dx)}px, ${round(dy)}px, 0) scale(${round(scaleX)}, ${round(scaleY)})`,
      borderRadius: compensateScaledRadius(borderRadius, scaleX),
    }
  }
  return {
    layout,
    layoutBorderRadius,
    frames: [
      frameFor(morph.from, morph.fromBorderRadius),
      frameFor(morph.to, morph.toBorderRadius),
    ],
  }
}

let pendingOrigin: LyricsCoverOrigin | null = null

/** 读取元素圆角；jsdom / 样式未加载得到 0px 时退回该位置的设计圆角 */
export function resolveLyricsBorderRadius(element: Element, fallback: string): string {
  const radius = getComputedStyleSafe(element).borderRadius
  return radius && radius !== '0px' ? radius : fallback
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
