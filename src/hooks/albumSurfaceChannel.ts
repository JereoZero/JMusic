import { useEffect, useSyncExternalStore } from 'react'
import { colord } from 'colord'
import { useCoverStore } from '../stores/coverStore'
import { DEFAULT_PLAYER_BAR_SURFACE } from './playerBarSurfaceDefaults'
import { subscribeReducedMotionChange } from '../utils/accessibilityPreferences'
import {
  cancelFrame,
  easeInOutCubic,
  isValidColor,
  mixColor,
  prefersReducedMotion,
  scheduleFrame,
} from './colorTransition'

/** 全局专辑表面色的默认过渡时长；各调用方传入的 duration 作为最新值覆盖它 */
const DEFAULT_TRANSITION_MS = 320

// ---- 单例状态：全局只有一份专辑表面色平滑驱动器，不再每个调用方各自跑 RAF ----

/** 当前显示色（已插值到中途或落定）；空字符串表示尚未完成首次初始化 */
let current = ''
/** 解析不出可用颜色时的回退表面色 */
let fallback = DEFAULT_PLAYER_BAR_SURFACE
/** 当前过渡时长（最新挂载调用方传入的值） */
let duration = DEFAULT_TRANSITION_MS

let rafId: number | null = null
let startTime = 0
let fromHex = ''
let toHex = ''
let stopReducedMotionWatch: (() => void) | null = null

const listeners = new Set<() => void>()
let boundToCoverStore = false

function notify(): void {
  for (const listener of listeners) listener()
}

function cancelActiveFrame(): void {
  if (rafId !== null) {
    cancelFrame(rafId)
    rafId = null
  }
  stopReducedMotionWatch?.()
  stopReducedMotionWatch = null
}

/** 从 coverStore 解析当前底栏同源目标色：与旧 usePlayerBarSurface 解析口径一致 */
function resolveTarget(): string | null {
  const state = useCoverStore.getState()
  if (state.colors.playerBar) return state.colors.playerBar
  // 没有当前歌曲（清空队列 / 播放异常）时明确回落默认表面色，不能把上一首的颜色留在全局根变量里
  if (state.path === null) return fallback
  // 新歌取色尚未完成（colorsPath 仍为 null）时返回 null，让驱动器保持上一首显示色
  return state.colorsPath === state.path ? fallback : null
}

function jumpTo(next: string): void {
  cancelActiveFrame()
  current = next
  notify()
}

function updateTarget(
  next: string | null | undefined,
  nextFallback: string,
  nextDuration: number
): void {
  fallback = nextFallback
  duration = nextDuration
  // 目标为 null / undefined：新颜色还没准备好，保持当前显示色不动；
  // 但尚未完成首次初始化时要落到 fallback，避免首帧拿到空串
  if (next == null) {
    if (current === '') {
      current = fallback
      notify()
    }
    return
  }

  // 非法颜色直接落到目标值（旧实现的回退口径）
  if (!isValidColor(next)) {
    jumpTo(next)
    return
  }
  // 首次渲染直接使用目标色，不做无意义的淡入
  if (current === '') {
    current = next
    notify()
    return
  }
  if (!isValidColor(current)) {
    jumpTo(next)
    return
  }
  if (colord(current).toHex() === colord(next).toHex()) return

  // 减少动态效果 / 时长 <= 0：立即切换
  if (prefersReducedMotion() || duration <= 0) {
    jumpTo(next)
    return
  }

  fromHex = current
  toHex = next
  startTime = performance.now()
  cancelActiveFrame()
  // 运行中系统开启「减少动态效果」：立即中止过渡并通知订阅者落到最终色
  stopReducedMotionWatch = subscribeReducedMotionChange((reduced) => {
    if (!reduced || !toHex) return
    jumpTo(toHex)
  })

  const tick = () => {
    const t = Math.min(1, Math.max(0, (performance.now() - startTime) / duration))
    const eased = easeInOutCubic(t)
    if (t >= 1) {
      rafId = null
      jumpTo(toHex)
      return
    }
    current = mixColor(fromHex, toHex, eased)
    notify()
    rafId = scheduleFrame(tick)
  }
  rafId = scheduleFrame(tick)
}

/** 订阅 coverStore，封面取色结果变化时刷新目标色；只绑定一次 */
function ensureBoundToCoverStore(): void {
  if (boundToCoverStore) return
  boundToCoverStore = true
  useCoverStore.subscribe(() => {
    updateTarget(resolveTarget(), fallback, duration)
  })
}

function subscribe(listener: () => void): () => void {
  ensureBoundToCoverStore()
  // 首次订阅时同步一次当前目标色，保证首帧拿到的是目标色而不是占位空串
  if (current === '') updateTarget(resolveTarget(), fallback, duration)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): string {
  return current
}

/**
 * 订阅全局专辑表面色（底栏同源专辑色）。
 * 整个应用共享同一个单例平滑驱动器：只有一份 RAF 循环，颜色变化直接驱动
 * CSS 变量与订阅快照，不再每个调用方各自跑 RAF + setState 每帧重渲染。
 *
 * @param duration 过渡时长；保留旧签名兼容。共享驱动器以最新挂载调用方传入的值为准。
 */
export function useAlbumSurfaceBase(durationMs = DEFAULT_TRANSITION_MS): string {
  useEffect(() => {
    duration = durationMs
  }, [durationMs])
  return useSyncExternalStore(subscribe, getSnapshot)
}

/**
 * 测试专用：重置单例状态。coverStore 订阅保持绑定，避免重复叠加监听；
 * 快照、RAF 与订阅列表全部清空，供用例间隔离。
 */
export function __resetAlbumSurfaceChannelForTests(): void {
  cancelActiveFrame()
  current = ''
  fallback = DEFAULT_PLAYER_BAR_SURFACE
  duration = DEFAULT_TRANSITION_MS
  fromHex = ''
  toHex = ''
  listeners.clear()
}
