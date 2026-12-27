import { useEffect, useRef } from 'react'
import { invokeRaw } from '../api/core'
import { isMacOS } from '../utils/platform'
import {
  NATIVE_GLASS_HOVER_SELECTOR,
  NATIVE_GLASS_TARGET_SELECTOR,
  buildNativeGlassSnapshot,
  collectNativeGlassItemInputs,
  readNativeGlassAccent,
  type NativeGlassSnapshot,
} from '../utils/nativeGlass'

const RESIZE_HOLD_MS = 160
const TRANSITION_HOLD_MS = 360
const INTERACTION_HOLD_MS = 120
const ANIMATION_HOLD_MS = 320
// 兜底低频采样：常规几何/遮罩变化由事件触发，避免常驻逐帧读取布局
const SAFETY_SAMPLE_MS = 800

const GEOMETRY_TRANSITION_PROPERTIES = new Set([
  'transform',
  'translate',
  'scale',
  'width',
  'height',
  'top',
  'left',
  'right',
  'bottom',
  'flex-basis',
])

function isGeometryTransition(event: Event): boolean {
  const propertyName = (event as TransitionEvent).propertyName?.toLowerCase() ?? ''
  return (
    GEOMETRY_TRANSITION_PROPERTIES.has(propertyName) ||
    propertyName.startsWith('margin-') ||
    propertyName.startsWith('padding-')
  )
}

/**
 * 同步 macOS 原生按钮玻璃高光/描边覆盖层：
 * - 仅在 macOS + 「液态玻璃质感」开关开启 + 正常主界面且非 Mini 时运行；
 * - 事件驱动采样关键控件（主播放键、播放全部、侧栏激活项、底栏控制键、搜索/正在播放胶囊）
 *   的几何、悬停态与主题色（窗口缩放、滚动、几何过渡、交互/可见性变化），空闲时不跑 rAF；
 * - 卡片与弹层由 CSS 玻璃表面处理，不参与原生高光采样；右键菜单遮住控件时重新采样以隐藏高光；
 * - 更新按队列串行发送并合并积压，失败时主动 hide 原生覆盖层并回退纯 CSS 外观。
 */
export default function NativeGlassOverlaySync({ enabled }: { enabled: boolean }) {
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const queuedHideRef = useRef(false)

  useEffect(() => {
    if (!isMacOS) return

    const enqueue = <T,>(task: () => Promise<T>): Promise<T> => {
      const run = queueRef.current.then(task, task)
      queueRef.current = run.then(
        () => undefined,
        () => undefined
      )
      return run
    }

    const enqueueHide = () => {
      if (queuedHideRef.current) return
      queuedHideRef.current = true
      void enqueue(() => invokeRaw<boolean>('native_glass_hide')).catch(() => {
        queuedHideRef.current = false
      })
    }

    if (!enabled) {
      enqueueHide()
      return
    }

    let cancelled = false
    let stopped = false
    let rafId: number | null = null
    let burstUntil = 0
    let lastPayload = ''
    let pendingSnapshot: NativeGlassSnapshot | null = null
    let sending = false

    const now = () =>
      typeof performance !== 'undefined' && Number.isFinite(performance.now())
        ? performance.now()
        : Date.now()

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const fail = (err?: unknown) => {
      if (stopped) return
      stopped = true
      pendingSnapshot = null
      stopLoop()
      if (err === undefined) {
        console.warn('[native-glass] 同步 macOS 原生玻璃覆盖层失败，保留 CSS 外观')
      } else {
        console.warn('[native-glass] 同步 macOS 原生玻璃覆盖层失败，保留 CSS 外观', err)
      }
      // 关键：失败时也要隐藏已经显示过的原生覆盖层，避免旧高光残留
      queuedHideRef.current = false
      enqueueHide()
    }

    const pump = () => {
      if (cancelled || stopped || sending || pendingSnapshot === null) return
      const snapshot = pendingSnapshot
      pendingSnapshot = null
      sending = true
      queuedHideRef.current = false
      void enqueue(() => invokeRaw<boolean>('native_glass_update', { snapshot }))
        .then((ok) => {
          sending = false
          if (cancelled) return
          if (!ok) {
            fail()
            return
          }
          pump()
        })
        .catch((err) => {
          sending = false
          if (cancelled) return
          fail(err)
        })
    }

    const sample = () => {
      if (cancelled || stopped) return
      const snapshot = buildNativeGlassSnapshot(
        collectNativeGlassItemInputs(document),
        window.innerWidth,
        window.innerHeight,
        readNativeGlassAccent(document)
      )
      const payload = JSON.stringify(snapshot)
      if (payload === lastPayload) return
      lastPayload = payload
      pendingSnapshot = snapshot
      pump()
    }

    const tick = () => {
      rafId = null
      if (cancelled || stopped) return
      sample()
      if (now() < burstUntil) {
        rafId = requestAnimationFrame(tick)
      }
    }

    const scheduleSample = (holdMs = 0) => {
      if (cancelled || stopped) return
      burstUntil = Math.max(burstUntil, now() + holdMs)
      if (rafId !== null) return
      rafId = requestAnimationFrame(tick)
    }

    const onResize = () => scheduleSample(RESIZE_HOLD_MS)
    const onTransition = (event: Event) => {
      if (isGeometryTransition(event)) scheduleSample(TRANSITION_HOLD_MS)
    }
    const onInteraction = () => scheduleSample(INTERACTION_HOLD_MS)
    const onScroll = () => scheduleSample(INTERACTION_HOLD_MS)
    const onPointerHover = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (!target.closest(NATIVE_GLASS_HOVER_SELECTOR)) return
      scheduleSample(INTERACTION_HOLD_MS)
    }
    // 右键菜单打开/关闭可能遮住或露出控件：重采样以隐藏被遮挡的原生高光
    const onContextMenu = () => scheduleSample(INTERACTION_HOLD_MS)
    const onTargetAnimation = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (!target.closest(NATIVE_GLASS_TARGET_SELECTOR)) return
      scheduleSample(event.type === 'animationstart' ? ANIMATION_HOLD_MS : 0)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') scheduleSample(0)
    }

    window.addEventListener('resize', onResize)
    window.addEventListener('transitionrun', onTransition, true)
    window.addEventListener('transitionstart', onTransition, true)
    window.addEventListener('transitionend', onTransition, true)
    window.addEventListener('transitioncancel', onTransition, true)
    window.addEventListener('pointerdown', onInteraction, true)
    window.addEventListener('pointerover', onPointerHover, true)
    window.addEventListener('pointerout', onPointerHover, true)
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('animationstart', onTargetAnimation, true)
    window.addEventListener('animationend', onTargetAnimation, true)
    window.addEventListener('animationcancel', onTargetAnimation, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('click', onInteraction, true)
    window.addEventListener('keydown', onInteraction, true)
    window.addEventListener('focus', onInteraction)
    document.addEventListener('visibilitychange', onVisibilityChange)
    let rootObserver: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      // 主题色经 --primary-color 过渡写入 root.style：跟随过渡刷新原生层折射色
      rootObserver = new MutationObserver(() => scheduleSample(0))
      rootObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['style', 'class', 'data-main-background-mode'],
      })
    }
    const safetyTimer = window.setInterval(() => scheduleSample(0), SAFETY_SAMPLE_MS)

    scheduleSample(0)

    return () => {
      cancelled = true
      pendingSnapshot = null
      stopLoop()
      rootObserver?.disconnect()
      window.clearInterval(safetyTimer)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('transitionrun', onTransition, true)
      window.removeEventListener('transitionstart', onTransition, true)
      window.removeEventListener('transitionend', onTransition, true)
      window.removeEventListener('transitioncancel', onTransition, true)
      window.removeEventListener('pointerdown', onInteraction, true)
      window.removeEventListener('pointerover', onPointerHover, true)
      window.removeEventListener('pointerout', onPointerHover, true)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('animationstart', onTargetAnimation, true)
      window.removeEventListener('animationend', onTargetAnimation, true)
      window.removeEventListener('animationcancel', onTargetAnimation, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('click', onInteraction, true)
      window.removeEventListener('keydown', onInteraction, true)
      window.removeEventListener('focus', onInteraction)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      // 队列保证 hide 排在已发出的 update 之后，避免迟到的 update 把覆盖层重新显示出来
      if (!queuedHideRef.current) enqueueHide()
    }
  }, [enabled])

  return null
}
