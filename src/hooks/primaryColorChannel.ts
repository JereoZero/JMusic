import { writePrimaryColorToRoot } from '../utils/themeRootWriter'
import { subscribeReducedMotionChange } from '../utils/accessibilityPreferences'
import {
  cancelFrame,
  easeOutCubic,
  isValidColor,
  mixColorHsl,
  prefersReducedMotion,
  scheduleFrame,
} from './colorTransition'

/**
 * 全局主色（--primary-color）平滑过渡单例驱动器。
 *
 * - 只有一份 RAF：所有主题切换来源只更新目标色，不各自启动动画
 * - 默认时长与背景 / 专辑表面过渡一致（320ms），easeOutCubic + HSL 最短色相弧
 * - 首次应用（启动 / 尚无显示色）直接落值，不做无意义淡入
 * - 连续目标变化时从当前显示色重新起步，绝不跳回旧起点；最终停在最后一次目标
 * - 自由选色拖动期间用 applyPrimaryColorImmediate 即时写根变量并同步内部当前色，
 *   松手提交时不会从旧颜色再补一段过渡
 */
export const DEFAULT_PRIMARY_COLOR_TRANSITION_MS = 320

let current = ''
let rafId: number | null = null
let startTime = 0
let fromHex = ''
let toHex = ''
/** rAF 在隐藏窗口 / 原生 Mini 期间可能停摆：兜底定时器保证过渡结束后 CSS 变量仍落到目标色 */
let fallbackTimer: ReturnType<typeof setTimeout> | null = null
let transitionSeq = 0
let stopReducedMotionWatch: (() => void) | null = null

function writeRoot(color: string): void {
  if (typeof document === 'undefined') return
  writePrimaryColorToRoot(document.documentElement, color)
}

function clearFallbackTimer(): void {
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer)
    fallbackTimer = null
  }
}

function cancelActiveFrame(): void {
  transitionSeq += 1
  if (rafId !== null) {
    cancelFrame(rafId)
    rafId = null
  }
  clearFallbackTimer()
  stopReducedMotionWatch?.()
  stopReducedMotionWatch = null
}

function jumpTo(next: string): void {
  cancelActiveFrame()
  current = next
  toHex = next
  writeRoot(next)
}

/** 立即应用主色（不走过渡），并同步单例当前显示色；供拖动预览 / 启动同步 / 减少动效使用 */
export function applyPrimaryColorImmediate(color: string): void {
  if (!color) return
  jumpTo(color)
}

/** 立刻把正在过渡的主色落定到最终目标（供窗口恢复可见 / 退出原生 Mini 时兜底） */
export function flushPrimaryColorTarget(): void {
  if (!toHex) return
  jumpTo(toHex)
}

export interface PrimaryColorTransitionOptions {
  duration?: number
  immediate?: boolean
}

/**
 * 更新主色目标：从当前显示色平滑过渡到目标；同色 / 首次 / 减少动态效果则直接落值。
 * 支持在动画中途反复调用——每次都从当前显示色出发，只保留最后一次目标作为终点。
 */
export function setPrimaryColorTarget(
  color: string,
  options?: PrimaryColorTransitionOptions
): void {
  if (!color) return
  const duration =
    typeof options?.duration === 'number' && options.duration >= 0
      ? options.duration
      : DEFAULT_PRIMARY_COLOR_TRANSITION_MS

  const pageHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'

  // 窗口不可见时 rAF 不会出帧：直接落最终色，避免主窗口重新出现时还停在旧色 / 默认蓝
  if (
    options?.immediate ||
    pageHidden ||
    current === '' ||
    !isValidColor(color) ||
    !isValidColor(current)
  ) {
    jumpTo(color)
    return
  }
  // 显示色已经是目标色：若同时存在向其他目标的在途过渡，必须取消它，
  // 否则“清除封面→恢复取色”在首帧前进出时，动画会继续跑到旧目标（如默认蓝）
  if (current.toLowerCase() === color.toLowerCase()) {
    if (toHex.toLowerCase() !== color.toLowerCase()) jumpTo(color)
    return
  }
  if (prefersReducedMotion() || duration <= 0) {
    jumpTo(color)
    return
  }

  // 已经在向同一目标过渡时不重复起步，避免每次重渲染重置进度
  if (rafId !== null && toHex.toLowerCase() === color.toLowerCase()) return

  fromHex = current
  toHex = color
  startTime = performance.now()
  cancelActiveFrame()
  // 运行中系统开启「减少动态效果」：立即中止过渡并落定到最终主色
  stopReducedMotionWatch = subscribeReducedMotionChange((reduced) => {
    if (!reduced || !toHex) return
    jumpTo(toHex)
  })
  const seq = transitionSeq

  const tick = () => {
    const t = Math.min(1, Math.max(0, (performance.now() - startTime) / duration))
    if (t >= 1) {
      rafId = null
      jumpTo(toHex)
      return
    }
    current = mixColorHsl(fromHex, toHex, easeOutCubic(t))
    writeRoot(current)
    rafId = scheduleFrame(tick)
  }
  rafId = scheduleFrame(tick)
  // 隐藏 / 后台 WebView 里 rAF 可能停摆：按过渡时长兜底直接落最终目标
  fallbackTimer = setTimeout(() => {
    fallbackTimer = null
    if (seq !== transitionSeq) return
    jumpTo(toHex)
  }, duration + 80)
}

/** 仅供测试读取当前显示色 / 重置模块状态 */
export function __getPrimaryColorChannelForTests(): string {
  return current
}

export function __resetPrimaryColorChannelForTests(): void {
  cancelActiveFrame()
  current = ''
  startTime = 0
  fromHex = ''
  toHex = ''
}
