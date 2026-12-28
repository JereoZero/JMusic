import {
  useCallback,
  useEffect,
  useRef,
  type FocusEventHandler,
  type PointerEventHandler,
  type RefObject,
} from 'react'

interface CrispHoverCoverOptions {
  hoverScale?: number
  pressScale?: number
}

interface CrispHoverCoverResult<T extends HTMLElement> {
  ref: RefObject<T | null>
  handlers: {
    onPointerEnter: PointerEventHandler<T>
    onPointerLeave: PointerEventHandler<T>
    onPointerDown: PointerEventHandler<T>
    onPointerUp: PointerEventHandler<T>
    onPointerCancel: PointerEventHandler<T>
    onBlur: FocusEventHandler<T>
  }
}

const ENTER_MS = 260
const LEAVE_MS = 560
const PRESS_MS = 100
const GRAVITY_X1 = 0.22
const GRAVITY_Y1 = 1
const GRAVITY_X2 = 0.36
const GRAVITY_Y2 = 1

function sampleBezier(t: number, p1: number, p2: number): number {
  const inv = 1 - t
  return 3 * inv * inv * t * p1 + 3 * inv * t * t * p2 + t * t * t
}

/** 与 --md-ease-gravity 一致的 cubic-bezier(0.22, 1, 0.36, 1) 求值（x 二分反求 t）。 */
function gravityEase(x: number): number {
  if (x <= 0) return 0
  if (x >= 1) return 1
  let low = 0
  let high = 1
  let t = x
  for (let i = 0; i < 12; i += 1) {
    t = (low + high) / 2
    const cx = sampleBezier(t, GRAVITY_X1, GRAVITY_X2)
    if (cx < x) low = t
    else high = t
  }
  return sampleBezier(t, GRAVITY_Y1, GRAVITY_Y2)
}

/**
 * 封面外框的清晰悬停缩放：过渡帧用连续亚像素布局宽高逐帧推进，避免 125%/150% 缩放下
 * 被量化成整像素台阶；仅在停稳后按设备像素对齐，并按当前尺寸重排重绘封面图，
 * 避免合成层把 48px 栅格位图直接放大导致悬停时短暂发虚。
 * 调用方需在按钮外提供固定尺寸的居中容器，防止尺寸变化推挤相邻控件。
 */
export function useCrispHoverCover<T extends HTMLElement>(
  options: CrispHoverCoverOptions = {}
): CrispHoverCoverResult<T> {
  const { hoverScale = 1.06, pressScale = 0.94 } = options
  const ref = useRef<T | null>(null)
  const hoveredRef = useRef(false)
  const pressedRef = useRef(false)
  const sizeRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)
  const hoverScaleRef = useRef(hoverScale)
  const pressScaleRef = useRef(pressScale)
  hoverScaleRef.current = hoverScale
  pressScaleRef.current = pressScale

  const applySize = useCallback((size: number, snapToDevicePixel = false) => {
    const el = ref.current
    if (!el) return
    const dpr =
      typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
    // 只有停稳后的最终尺寸按设备像素对齐，保证清晰度；
    // 过渡帧若也逐帧取整，4.8px 的伸缩行程在 125% 缩放下只剩 6 个整像素台阶，
    // 560ms 回缩会呈逐格跳动/抖动，因此中间帧保留亚像素尺寸连续推进。
    const value = snapToDevicePixel ? Math.round(size * dpr) / dpr : Math.round(size * 1000) / 1000
    el.style.setProperty('--crisp-cover-size', `${value}px`)
  }, [])

  const getBaseSize = useCallback((): number => {
    const el = ref.current
    if (!el) return 0
    const parentWidth = el.parentElement?.getBoundingClientRect().width ?? 0
    return parentWidth > 0 ? parentWidth : el.getBoundingClientRect().width
  }, [])

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const animateTo = useCallback(
    (target: number, duration: number) => {
      const el = ref.current
      if (!el || target <= 0) return
      if (
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ) {
        stopAnimation()
        sizeRef.current = null
        el.style.removeProperty('--crisp-cover-size')
        return
      }
      const from = sizeRef.current ?? getBaseSize()
      stopAnimation()
      if (Math.abs(target - from) < 0.05) {
        const base = getBaseSize()
        if (Math.abs(target - base) < 0.05) {
          sizeRef.current = null
          el.style.removeProperty('--crisp-cover-size')
        } else {
          sizeRef.current = target
          applySize(target, true)
        }
        return
      }
      const startAt = performance.now()
      const tick = (now: number) => {
        const progress = Math.min(1, (now - startAt) / duration)
        const next = from + (target - from) * gravityEase(progress)
        sizeRef.current = next
        if (progress >= 1) {
          rafRef.current = null
          const base = getBaseSize()
          if (Math.abs(target - base) < 0.05) {
            sizeRef.current = null
            el.style.removeProperty('--crisp-cover-size')
          } else {
            sizeRef.current = target
            applySize(target, true)
          }
          return
        }
        applySize(next)
        rafRef.current = requestAnimationFrame(tick)
      }
      rafRef.current = requestAnimationFrame(tick)
    },
    [applySize, getBaseSize, stopAnimation]
  )

  const resolveTarget = useCallback(() => {
    const base = getBaseSize()
    if (!base) return 0
    if (pressedRef.current) return base * pressScaleRef.current
    if (hoveredRef.current) return base * hoverScaleRef.current
    return base
  }, [getBaseSize])

  useEffect(() => stopAnimation, [stopAnimation])

  const onPointerEnter = useCallback<PointerEventHandler<T>>(
    (event) => {
      if (event.pointerType === 'touch') return
      hoveredRef.current = true
      animateTo(resolveTarget(), ENTER_MS)
    },
    [animateTo, resolveTarget]
  )

  const onPointerLeave = useCallback<PointerEventHandler<T>>(() => {
    hoveredRef.current = false
    pressedRef.current = false
    animateTo(resolveTarget(), LEAVE_MS)
  }, [animateTo, resolveTarget])

  const onPointerDown = useCallback<PointerEventHandler<T>>(
    (event) => {
      if (event.pointerType === 'touch') return
      pressedRef.current = true
      animateTo(resolveTarget(), PRESS_MS)
    },
    [animateTo, resolveTarget]
  )

  const onPointerUp = useCallback<PointerEventHandler<T>>(() => {
    pressedRef.current = false
    animateTo(resolveTarget(), ENTER_MS)
  }, [animateTo, resolveTarget])

  const onPointerCancel = useCallback<PointerEventHandler<T>>(() => {
    hoveredRef.current = false
    pressedRef.current = false
    animateTo(resolveTarget(), LEAVE_MS)
  }, [animateTo, resolveTarget])

  const onBlur = useCallback<FocusEventHandler<T>>(() => {
    hoveredRef.current = false
    pressedRef.current = false
    animateTo(resolveTarget(), LEAVE_MS)
  }, [animateTo, resolveTarget])

  return {
    ref,
    handlers: {
      onPointerEnter,
      onPointerLeave,
      onPointerDown,
      onPointerUp,
      onPointerCancel,
      onBlur,
    },
  }
}
