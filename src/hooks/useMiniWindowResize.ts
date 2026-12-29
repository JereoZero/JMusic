import { useCallback, useEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalSize } from '@tauri-apps/api/dpi'
import {
  MINI_MAX_WINDOW_SIZE,
  MINI_MIN_WINDOW_SIZE,
  MINI_QUEUE_EXTENT,
} from '../utils/miniWindowGeometry'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { computeMiniResizeFrame, setMiniResizeCursor } from '../utils/miniWindowResize'

interface DragState {
  pointerId: number
  startScreenX: number
  startScreenY: number
  lastX: number
  lastY: number
  /** 初始窗口边长（逻辑像素） */
  startSide: number
  scale: number
  ready: boolean
  disposed: boolean
  applying: boolean
  pendingSide: number | null
  /** 只有真正发生拖动后才切换缩放光标，单击热区不闪光标 */
  hasMoved: boolean
  dispose: () => void
}

async function flush(state: DragState): Promise<void> {
  if (state.applying || state.disposed || !state.ready) return
  const win = getCurrentWindow()
  state.applying = true
  try {
    while (!state.disposed && state.pendingSide != null) {
      const side = state.pendingSide
      state.pendingSide = null
      if (Number.isFinite(side) && side > 0) {
        const extent = useMiniQueueStore.getState().open ? MINI_QUEUE_EXTENT : 0
        await win.setSize(new LogicalSize(side, side + extent))
      }
    }
  } catch (e) {
    console.error('[mini] 右下角缩放窗口失败:', e)
  } finally {
    state.applying = false
    if (!state.disposed && state.pendingSide != null) void flush(state)
  }
}

function schedule(state: DragState, screenX: number, screenY: number): void {
  if (state.disposed || !state.ready) return
  const frame = computeMiniResizeFrame({
    startSide: state.startSide,
    dx: screenX - state.startScreenX,
    dy: screenY - state.startScreenY,
    minSide: MINI_MIN_WINDOW_SIZE,
    maxSide: MINI_MAX_WINDOW_SIZE,
  })
  state.pendingSide = frame.side
  void flush(state)
}

/**
 * mini 模式仅右下角的方形等比缩放。
 *
 * 系统原生边缘缩放会先拖成长方形再被 resize 事件拉回，观感是「弹一下」；
 * 这里在 mini 模式下关闭原生缩放（见 useMiniWindow），只由右下角透明热区接管拖拽：
 * 固定左上角、全程用 setSize(side, side) 实时保持 1:1；其他方向不提供缩放。
 */
export function useMiniWindowResize() {
  const dragRef = useRef<DragState | null>(null)

  useEffect(() => {
    return () => {
      dragRef.current?.dispose()
      dragRef.current = null
    }
  }, [])

  const startResize = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    dragRef.current?.dispose()

    const target = event.currentTarget
    const pointerId = event.pointerId
    const win = getCurrentWindow()
    try {
      target.setPointerCapture(pointerId)
    } catch {
      // 某些环境不支持 pointer capture，仍可通过 window 监听继续拖拽
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || state.disposed) return
      if (
        !state.hasMoved &&
        (ev.screenX !== state.startScreenX || ev.screenY !== state.startScreenY)
      ) {
        state.hasMoved = true
        setMiniResizeCursor(true)
      }
      state.lastX = ev.screenX
      state.lastY = ev.screenY
      if (state.ready) schedule(state, ev.screenX, ev.screenY)
    }
    const onBlur = () => finish()
    const cleanupListeners = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('blur', onBlur)
      target.removeEventListener('lostpointercapture', onUp)
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      finish()
    }
    const finish = () => {
      if (state.disposed) return
      state.disposed = true
      cleanupListeners()
      setMiniResizeCursor(false)
      state.pendingSide = null
      try {
        if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
      } catch {
        // 忽略释放失败
      }
      if (dragRef.current === state) dragRef.current = null
    }

    const state: DragState = {
      pointerId,
      startScreenX: event.screenX,
      startScreenY: event.screenY,
      lastX: event.screenX,
      lastY: event.screenY,
      startSide: MINI_MIN_WINDOW_SIZE,
      scale: 1,
      ready: false,
      disposed: false,
      applying: false,
      pendingSide: null,
      hasMoved: false,
      dispose: finish,
    }
    dragRef.current = state

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('blur', onBlur)
    target.addEventListener('lostpointercapture', onUp)

    void (async () => {
      try {
        const [size, scale] = await Promise.all([win.innerSize(), win.scaleFactor()])
        if (state.disposed) return
        if (!(scale > 0) || !Number.isFinite(scale) || !(size.width > 0) || !(size.height > 0)) {
          finish()
          return
        }
        state.scale = scale
        // 队列打开时窗口高度 = 专辑边长 + 列表面板高度，因此以宽度作为专辑边长
        state.startSide = Math.min(
          MINI_MAX_WINDOW_SIZE,
          Math.max(MINI_MIN_WINDOW_SIZE, Math.round(size.width / scale))
        )
        state.ready = true
        schedule(state, state.lastX, state.lastY)
      } catch (e) {
        console.error('[mini] 读取窗口尺寸失败:', e)
        finish()
      }
    })()
  }, [])

  return { startResize }
}
