import { prefersReducedMotionNow } from './accessibilityPreferences'
import { GRAVITY_EASE } from './motion'

/**
 * 切页方向语义（按入场起点 / 最终运动描述）：
 * - left：新视图从右侧入、向左推（正常歌单 / 专辑一级列表，以及退出歌词 / 设置回歌单 / 专辑）
 * - right：新视图从左侧入、向右推（目标歌单 / 专辑已有二级详情或即将打开二级详情）
 * - up：新视图从上方入、从上到下落入（主动点击所有上下方向视图：喜欢 / 本地 / 历史 / 隐藏 / 设置）
 * - down：新视图从下方入、从下到上滑入（退出歌词 / 设置回到上下方向视图）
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

/** 横向最终参数（3A1A 轻快）：正常一级向左推与二级详情向右推共用 */
export const HORIZONTAL_VIEW_ENTER_MOTION: ViewEnterMotionSpec = {
  distanceX: 18,
  distanceY: 0,
  scaleFrom: 0.995,
  opacityFrom: 0,
  durationMs: 300,
  easing: 'cubic-bezier(0.27, 1, 0.45, 1)',
}

/** 纵向最终参数（6A2A 远长）：从上到下与从下到上共用 */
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
 * 根据方向语义生成入场关键帧：
 * - 横向从左 / 向右推共用同一套横向参数，方向由关键帧起点符号区分；
 * - 纵向从上到下 / 从下到上共用同一套纵向参数，方向由关键帧起点符号区分。
 */
export function buildViewEnterKeyframes(
  direction: ViewEnterDirection,
  motion: ViewEnterMotionSpec = getViewEnterMotion(axisForViewEnterDirection(direction))
): Keyframe[] {
  let x = 0
  let y = 0
  if (direction === 'left') x = motion.distanceX
  else if (direction === 'right') x = -motion.distanceX
  else if (direction === 'down') y = motion.distanceY
  else if (direction === 'up') y = -motion.distanceY

  const px = (value: number) => (value === 0 ? '0' : `${value}px`)
  const startTransform = `translate3d(${px(x)}, ${px(y)}, 0)${
    motion.scaleFrom === 1 ? '' : ` scale(${motion.scaleFrom})`
  }`
  const endTransform =
    motion.scaleFrom === 1 ? 'translate3d(0, 0, 0)' : 'translate3d(0, 0, 0) scale(1)'
  return [
    {
      opacity: motion.opacityFrom,
      transform: startTransform,
    },
    {
      opacity: 1,
      transform: endTransform,
    },
  ]
}

/**
 * 仅对「刚刚重新变为激活」的常驻视图播放一次性方向入场。
 * 只跑 transform / opacity，结束后取消 fill 并清理引用，不改变原有布局与滚动状态。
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
