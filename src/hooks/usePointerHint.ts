import { useEffect, useRef, useState } from 'react'
import { isImeComposing } from '../utils/keyboard'
import {
  HOVER_HINT_SHOW_DELAY_MS,
  clampPointerHintPosition,
  registerActiveHoverHint,
} from '../components/hoverHintShared'

export interface PointerHintPosition {
  x: number
  y: number
}

/**
 * 指针上下文提示的共享行为 hook：
 * - 只在 `resolveTarget` 判定允许的非交互表面上，鼠标停留 350ms 后在指针旁显示；
 * - 位置随指针用 rAF 合帧更新，按共享偏移与边缘留白夹回视口；
 * - 与标准锚定 Tooltip 共用全局单实例注册，不叠层；
 * - 统一隐藏时机：pointerleave / 失焦、pointerdown、wheel、scroll(capture)、resize、
 *   contextmenu、Escape、窗口失焦。
 *
 * 目标区域判断（data-context-hint / data-fun-context-hint / 全屏顶栏等）由调用方
 * 通过 `resolveTarget` 各自保留，hook 不关心具体业务。
 */
export function usePointerHint(
  resolveTarget: (event: PointerEvent) => Element | null,
  enabled = true
): PointerHintPosition | null {
  const [position, setPosition] = useState<PointerHintPosition | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rafRef = useRef<number | null>(null)
  const targetRef = useRef<Element | null>(null)
  const pointerRef = useRef<PointerHintPosition>({ x: 0, y: 0 })
  const visibleRef = useRef(false)
  const resolveRef = useRef(resolveTarget)
  resolveRef.current = resolveTarget

  useEffect(() => {
    if (!enabled) return

    let unregisterActive: (() => void) | null = null

    const clearTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
    const cancelRaf = () => {
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
    const hide = () => {
      clearTimer()
      cancelRaf()
      targetRef.current = null
      visibleRef.current = false
      unregisterActive?.()
      unregisterActive = null
      setPosition(null)
    }
    const scheduleShow = (target: Element) => {
      clearTimer()
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        if (targetRef.current !== target) return
        visibleRef.current = true
        unregisterActive?.()
        unregisterActive = registerActiveHoverHint(hide)
        setPosition(clampPointerHintPosition(pointerRef.current.x, pointerRef.current.y))
      }, HOVER_HINT_SHOW_DELAY_MS)
    }
    const schedulePositionUpdate = () => {
      if (!visibleRef.current || rafRef.current !== null) return
      if (typeof requestAnimationFrame !== 'function') {
        setPosition(clampPointerHintPosition(pointerRef.current.x, pointerRef.current.y))
        return
      }
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null
        if (visibleRef.current) {
          setPosition(clampPointerHintPosition(pointerRef.current.x, pointerRef.current.y))
        }
      })
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType && event.pointerType !== 'mouse') return
      pointerRef.current = { x: event.clientX, y: event.clientY }
      const target = resolveRef.current(event)
      if (target !== targetRef.current) {
        clearTimer()
        cancelRaf()
        targetRef.current = target
        visibleRef.current = false
        unregisterActive?.()
        unregisterActive = null
        setPosition(null)
        if (target) scheduleShow(target)
        return
      }
      schedulePositionUpdate()
    }
    const onPointerOut = (event: PointerEvent) => {
      if (event.relatedTarget === null) hide()
    }
    const onPointerDown = () => hide()
    const onWheel = () => hide()
    const onScroll = () => hide()
    const onResize = () => hide()
    const onContextMenu = () => hide()
    const onBlur = () => hide()
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') hide()
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerout', onPointerOut)
    window.addEventListener('wheel', onWheel, { passive: true, capture: true })
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKeyDown)

    return () => {
      hide()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerout', onPointerOut)
      window.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [enabled])

  return position
}
