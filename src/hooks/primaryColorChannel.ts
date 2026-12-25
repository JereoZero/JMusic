import { writePrimaryColorToRoot } from '../utils/themeRootWriter'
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

function writeRoot(color: string): void {
  if (typeof document === 'undefined') return
  writePrimaryColorToRoot(document.documentElement, color)
}

function cancelActiveFrame(): void {
  if (rafId !== null) {
    cancelFrame(rafId)
    rafId = null
  }
}

function jumpTo(next: string): void {
  cancelActiveFrame()
  current = next
  writeRoot(next)
}

/** 立即应用主色（不走过渡），并同步单例当前显示色；供拖动预览 / 启动同步 / 减少动效使用 */
export function applyPrimaryColorImmediate(color: string): void {
  if (!color) return
  jumpTo(color)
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

  if (options?.immediate || current === '' || !isValidColor(color) || !isValidColor(current)) {
    jumpTo(color)
    return
  }
  if (current.toLowerCase() === color.toLowerCase()) return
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
