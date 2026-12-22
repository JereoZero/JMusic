import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const HINT_DELAY_MS = 420
const HINT_OFFSET_X = 14
const HINT_OFFSET_Y = 18
const HINT_EST_WIDTH = 96
const HINT_EST_HEIGHT = 32
const HINT_EDGE_GAP = 8

interface HintPosition {
  x: number
  y: number
}

function clampHintPosition(x: number, y: number): HintPosition {
  const maxX = Math.max(HINT_EDGE_GAP, window.innerWidth - HINT_EST_WIDTH - HINT_EDGE_GAP)
  const maxY = Math.max(HINT_EDGE_GAP, window.innerHeight - HINT_EST_HEIGHT - HINT_EDGE_GAP)
  return {
    x: Math.round(Math.max(HINT_EDGE_GAP, Math.min(x + HINT_OFFSET_X, maxX))),
    y: Math.round(Math.max(HINT_EDGE_GAP, Math.min(y + HINT_OFFSET_Y, maxY))),
  }
}

/**
 * 给带有 `data-context-hint` 的元素提供统一的悬停提示：
 * 鼠标停留约 0.4 秒后在指针旁显示「试一下右键」，提醒这里支持右键菜单。
 * 通过 Portal 挂到 body，且 pointer-events-none，不会挡住鼠标事件。
 */
export default function ContextMenuHoverHint() {
  const [position, setPosition] = useState<HintPosition | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const targetRef = useRef<Element | null>(null)
  const pointerRef = useRef<HintPosition>({ x: 0, y: 0 })
  const visibleRef = useRef(false)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
    const cancelRaf = () => {
      if (rafRef.current !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
    const hide = () => {
      clearTimer()
      cancelRaf()
      targetRef.current = null
      visibleRef.current = false
      setPosition(null)
    }
    const findTarget = (event: PointerEvent): Element | null => {
      if (event.pointerType && event.pointerType !== 'mouse') return null
      const target = event.target
      if (!(target instanceof Element)) return null
      return target.closest('[data-context-hint]')
    }
    const schedulePositionUpdate = () => {
      if (!visibleRef.current) return
      if (rafRef.current !== null) return
      if (typeof window.requestAnimationFrame !== 'function') {
        setPosition(clampHintPosition(pointerRef.current.x, pointerRef.current.y))
        return
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null
        if (visibleRef.current) {
          setPosition(clampHintPosition(pointerRef.current.x, pointerRef.current.y))
        }
      })
    }
    const onPointerMove = (event: PointerEvent) => {
      pointerRef.current = { x: event.clientX, y: event.clientY }
      const target = findTarget(event)
      if (target !== targetRef.current) {
        clearTimer()
        cancelRaf()
        targetRef.current = target
        visibleRef.current = false
        setPosition(null)
        if (target) {
          timerRef.current = setTimeout(() => {
            timerRef.current = null
            if (targetRef.current !== target) return
            const current = pointerRef.current
            visibleRef.current = true
            setPosition(clampHintPosition(current.x, current.y))
          }, HINT_DELAY_MS)
        }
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

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerout', onPointerOut)
    window.addEventListener('wheel', onWheel, { passive: true, capture: true })
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('contextmenu', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      hide()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerout', onPointerOut)
      window.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('contextmenu', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  if (!position) return null

  return createPortal(
    <div
      role="tooltip"
      aria-label="试一下右键"
      className="pointer-events-none fixed z-[160] whitespace-nowrap rounded-full border border-white/15 bg-black/75 px-2.5 py-1 text-[10px] font-medium text-white/85 shadow-[0_8px_22px_-10px_rgba(0,0,0,0.9)] backdrop-blur-md animate-menu-in"
      style={{ left: position.x, top: position.y }}
    >
      试一下右键
    </div>,
    document.body
  )
}
