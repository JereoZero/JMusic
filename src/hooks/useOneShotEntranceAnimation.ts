import { useLayoutEffect, useRef, useState } from 'react'

/** 与入场动画（最长 380ms）对齐的兜底清理时间，覆盖 prefers-reduced-motion 无动画事件的场景 */
const ENTRANCE_FALLBACK_MS = 500

/**
 * 只播放一次的入场动画类。
 *
 * React Activity 隐藏视图时会保留 DOM，恢复显示时 `display: none` -> `block`
 * 会让仍在元素上的 CSS 动画类从头重播。这里在首次挂载时保留动画类：
 * - 正常结束 / 动画被取消 / 无动画事件时通过 animationend、animationcancel 或兜底定时器移除；
 * - Activity 隐藏后恢复时，在恢复绘制前直接摘掉动画类；
 * - StrictMode 的挂载-清理-重挂发生在首帧之前（rAF 尚未触发），不误伤首次入场动画。
 */
export function useOneShotEntranceAnimation<T extends HTMLElement = HTMLElement>(
  activeClassName = 'animate-card-in'
) {
  const ref = useRef<T>(null)
  const [finished, setFinished] = useState(false)
  const mountCountRef = useRef(0)
  const renderedFrameRef = useRef(false)

  useLayoutEffect(() => {
    if (finished) return
    const el = ref.current
    if (!el) return

    if (mountCountRef.current > 0 && renderedFrameRef.current) {
      // 已经展示过首帧后再次挂载 effect：来自 Activity 隐藏后的恢复。
      el.classList.remove(activeClassName)
      setFinished(true)
      return
    }
    mountCountRef.current += 1

    const markRendered = () => {
      renderedFrameRef.current = true
    }
    const rafId = window.requestAnimationFrame(markRendered)
    const markFinished = () => {
      setFinished(true)
    }

    el.addEventListener('animationend', markFinished)
    el.addEventListener('animationcancel', markFinished)
    // prefers-reduced-motion 或动画被浏览器跳过时兜底保证动画类不会常驻。
    const fallbackTimer = window.setTimeout(markFinished, ENTRANCE_FALLBACK_MS)

    return () => {
      window.cancelAnimationFrame(rafId)
      el.removeEventListener('animationend', markFinished)
      el.removeEventListener('animationcancel', markFinished)
      window.clearTimeout(fallbackTimer)
    }
  }, [activeClassName, finished])

  return {
    ref,
    className: finished ? undefined : activeClassName,
  }
}
