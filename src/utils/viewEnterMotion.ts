import { prefersReducedMotionNow } from './accessibilityPreferences'
import { GRAVITY_EASE } from './motion'

/**
 * 切页方向语义（按入场起点 / 最终运动描述）：
 * - left：新视图从右侧入、向左推（正常歌单 / 专辑一级列表，以及退出歌词 / 设置回歌单 / 专辑）
 * - right：新视图从左侧入、向右推（目标歌单 / 专辑已有二级详情或即将打开二级详情）
 * - up：新视图从上方入、从上到下落入（主动点击所有上下方向视图：喜欢 / 本地 / 历史 / 隐藏 / 设置）
 * - down：新视图从下方入、从下到上滑入（退出歌词 / 设置回到上下方向视图）
 *
 * 顶层一级视图切换不再做位移：只保留透明度淡入，标题 / 列表 / 文字全程固定在原位置。
 * 下面的距离 / 缩放常量仅继续供二级详情面板进入（DetailMotionStage）使用。
 */
export type ViewEnterDirection = 'left' | 'right' | 'up' | 'down'
export type ViewEnterAxis = 'horizontal' | 'vertical'

export interface ViewEnterMotionSpec {
  distanceX: number
  distanceY: number
  scaleFrom: number
  opacityFrom: number
  durationMs: number
  easing: string
}

const GRAVITY_EASE_CSS = `cubic-bezier(${GRAVITY_EASE.join(', ')})`

/** 二级详情面板进入使用的横向轻快参数 */
export const HORIZONTAL_VIEW_ENTER_MOTION: ViewEnterMotionSpec = {
  distanceX: 18,
  distanceY: 0,
  scaleFrom: 0.995,
  opacityFrom: 0,
  durationMs: 300,
  easing: 'cubic-bezier(0.27, 1, 0.45, 1)',
}

/** 顶层上下方向视图的淡入节奏参数（不产生纵向位移） */
export const VERTICAL_VIEW_ENTER_MOTION: ViewEnterMotionSpec = {
  distanceX: 0,
  distanceY: 26,
  scaleFrom: 1,
  opacityFrom: 0,
  durationMs: 400,
  easing: GRAVITY_EASE_CSS,
}

function axisForViewEnterDirection(direction: ViewEnterDirection): ViewEnterAxis {
  return direction === 'left' || direction === 'right' ? 'horizontal' : 'vertical'
}

function getViewEnterMotion(axis: ViewEnterAxis): ViewEnterMotionSpec {
  return axis === 'horizontal' ? HORIZONTAL_VIEW_ENTER_MOTION : VERTICAL_VIEW_ENTER_MOTION
}

/** 减少动态效果或低性能模式下跳过顶层视图切换动画，直接显示目标视图 */
export function canAnimateViewEnter(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (prefersReducedMotionNow()) return false
  if (document.documentElement.classList.contains('low-performance')) return false
  return typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function'
}

/**
 * 顶层视图入场关键帧：只做透明度淡入，不写 transform，避免切页结束后标题和文字“补滑一下”。
 * direction 仍用于挑选横 / 纵两套淡入时长与曲线。
 */
export function buildViewEnterKeyframes(
  direction: ViewEnterDirection,
  motion: ViewEnterMotionSpec = getViewEnterMotion(axisForViewEnterDirection(direction))
): Keyframe[] {
  return [
    {
      opacity: motion.opacityFrom,
    },
    {
      opacity: 1,
    },
  ]
}

/**
 * 仅对「刚刚重新变为激活」的常驻视图播放一次性淡入。
 * 只跑 opacity，结束后取消 fill 并清理引用；不触碰 transform / 布局 / 滚动位置，
 * 确保文字从头到尾固定原位，不出现切页时的整体位移。
 */
export function playViewEnterMotion(
  element: HTMLElement,
  direction: ViewEnterDirection
): Animation | null {
  if (!canAnimateViewEnter()) return null
  const motion = getViewEnterMotion(axisForViewEnterDirection(direction))

  const animation = element.animate(buildViewEnterKeyframes(direction, motion), {
    duration: motion.durationMs,
    easing: motion.easing,
    fill: 'backwards',
  })

  animation.addEventListener('finish', () => animation.cancel(), { once: true })
  return animation
}
