import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { prefersReducedMotionNow } from '../utils/accessibilityPreferences'

export const SKELETON_CROSSFADE_MS = 160
/** 动画结束事件未触发时的兜底清理，避免浮层常驻；动画正常完成时由 animationend 提前卸载 */
export const SKELETON_CROSSFADE_FALLBACK_MS = 600

function shouldAnimateSkeletonCrossfade(): boolean {
  if (
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('low-performance')
  ) {
    return false
  }
  return !prefersReducedMotionNow()
}

export interface SkeletonCrossfadeState {
  leaving: boolean
  finish: () => void
}

/**
 * 骨架屏 → 真实内容短交叉淡入：
 * 冷启动骨架屏消失且内容就绪后，保留旧骨架浮层淡出（不延后真实内容挂载与首屏计算），
 * 淡出完成由浮层 animationend 通知卸载；减少动态效果或低性能模式直接跳过。
 */
export function useSkeletonCrossfade(
  showSkeleton: boolean,
  hasContent: boolean
): SkeletonCrossfadeState {
  const [leaving, setLeaving] = useState(false)
  const previousShowSkeletonRef = useRef(showSkeleton)
  const timerRef = useRef<number | null>(null)

  const finish = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setLeaving(false)
  }, [])

  useLayoutEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const wasSkeleton = previousShowSkeletonRef.current
    previousShowSkeletonRef.current = showSkeleton
    if (showSkeleton) {
      setLeaving(false)
      return
    }
    if (!wasSkeleton || !hasContent || !shouldAnimateSkeletonCrossfade()) {
      setLeaving(false)
      return
    }
    setLeaving(true)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setLeaving(false)
    }, SKELETON_CROSSFADE_FALLBACK_MS)
  }, [showSkeleton, hasContent])

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    },
    []
  )

  return { leaving, finish }
}
