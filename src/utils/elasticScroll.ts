import { cancelFrame, prefersReducedMotion, scheduleFrame } from '../hooks/colorTransition'
import { isLowPerformanceDevice } from './performance'
import { resolveScrollMotion, type ScrollMotionPresetName } from './scrollMotion'

/**
 * 弹性滚动定位驱动器（S1-12）。
 *
 * 复用 S2-10 的共享弹簧求解器，把「正在播放 / 回到正在播放 / 二级菜单选中项」
 * 从瞬间跳转或原生 smooth 改为：接近目标先减速、轻微过冲再回弹落定。
 * - 用户滚轮 / 触摸 / 按下滚动条或列表项时立刻中断，不跟用户抢滚动权
 * - prefers-reduced-motion / 低性能设备直接落位
 * - 同一元素同时只保留一个动画，连续点击新目标会从当前位置续接
 */
export interface ElasticScrollOptions {
  preset?: ScrollMotionPresetName
  /** false 时直接落位（用于打开详情等必须立刻定位的场景） */
  animate?: boolean
  onDone?: () => void
  onCancel?: () => void
}

interface ActiveAnimation {
  cancel: () => void
}

const activeAnimations = new WeakMap<HTMLElement, ActiveAnimation>()

function maxScrollTop(el: HTMLElement): number {
  const scrollHeight = el.scrollHeight || 0
  const clientHeight = el.clientHeight || 0
  // 无布局尺寸（测试 DOM / 隐藏元素）不设上限，保留调用方算出的目标值以便状态同步
  if (scrollHeight <= 0) return Number.POSITIVE_INFINITY
  return Math.max(0, scrollHeight - clientHeight)
}

function writeScrollTop(el: HTMLElement, top: number): void {
  const next = Math.max(0, Math.min(top, maxScrollTop(el)))
  // 直接写 scrollTop 保证 jsdom / 无布局环境也能同步状态；浏览器里再调用 scrollTo
  // 保持与既有测试和平台滚动行为一致（同值调用无额外滚动）。
  el.scrollTop = next
  if (typeof el.scrollTo === 'function') {
    el.scrollTo({ top: next, behavior: 'auto' })
  }
}

export function shouldAnimateElasticScroll(el: HTMLElement | null | undefined): boolean {
  if (!el) return false
  return (
    (el.clientHeight || 0) > 0 &&
    (el.scrollHeight || 0) > 0 &&
    !prefersReducedMotion() &&
    !isLowPerformanceDevice()
  )
}

export function animateElasticScroll(
  el: HTMLElement | null | undefined,
  targetTop: number,
  options: ElasticScrollOptions = {}
): () => void {
  if (!el) return () => {}
  const target = Math.max(0, Math.min(targetTop, maxScrollTop(el)))
  const from = el.scrollTop || 0
  const preset = options.preset ?? 'rail'
  // 无布局尺寸的环境（首帧隐藏 / 测试 DOM）、减少动效或低性能设备直接写值，避免空 rAF 循环
  const reduce = options.animate === false || !shouldAnimateElasticScroll(el)

  const previous = activeAnimations.get(el)
  if (previous) {
    activeAnimations.delete(el)
    previous.cancel()
  }

  const plan = resolveScrollMotion(from, target, preset, { reducedMotion: reduce })
  if (plan.durationMs <= 0) {
    writeScrollTop(el, target)
    options.onDone?.()
    return () => {}
  }

  let rafId: number | null = null
  let cancelled = false
  const startTime = performance.now()

  const cleanup = () => {
    if (rafId !== null) {
      cancelFrame(rafId)
      rafId = null
    }
    el.removeEventListener('wheel', handleUserInterrupt)
    el.removeEventListener('touchstart', handleUserInterrupt)
    el.removeEventListener('pointerdown', handleUserInterrupt)
  }

  const finish = () => {
    cleanup()
    if (cancelled) return
    activeAnimations.delete(el)
    writeScrollTop(el, target)
    options.onDone?.()
  }

  function handleUserInterrupt() {
    if (cancelled) return
    cancelled = true
    cleanup()
    activeAnimations.delete(el!)
    options.onCancel?.()
  }

  const tick = () => {
    if (cancelled) return
    const elapsed = performance.now() - startTime
    writeScrollTop(el, plan.positionAt(elapsed))
    if (plan.isDone(elapsed)) {
      finish()
      return
    }
    rafId = scheduleFrame(tick)
  }

  el.addEventListener('wheel', handleUserInterrupt, { passive: true })
  el.addEventListener('touchstart', handleUserInterrupt, { passive: true })
  el.addEventListener('pointerdown', handleUserInterrupt, { passive: true })

  const active: ActiveAnimation = {
    cancel: () => {
      cancelled = true
      cleanup()
    },
  }
  activeAnimations.set(el, active)
  rafId = scheduleFrame(tick)

  return () => {
    if (cancelled) return
    cancelled = true
    cleanup()
    if (activeAnimations.get(el) === active) activeAnimations.delete(el)
  }
}
