import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isMacOS } from '../utils/platform'
import {
  isMacFullscreenExitHintTarget,
  MAC_FULLSCREEN_ATTR,
  MAC_FULLSCREEN_EXIT_HINT_TEXT,
} from '../utils/fullscreenExit'

interface HintPosition {
  x: number
  y: number
}

/**
 * macOS 全屏时的顶栏退出提示：
 * - 鼠标移到顶栏空白处（非按钮 / 输入框）时，在光标附近显示「双击退出全屏」
 * - 双击同一空白处调用系统 setFullscreen(false) 退出全屏（等同于 Esc 退出全屏）
 *
 * 通过 <html data-mac-fullscreen> 把状态同步给 useDragRegion，
 * 全屏时跳过窗口拖动，避免按下即拖动吞掉双击。
 */
export default function MacFullscreenExitHint() {
  const [fullscreen, setFullscreen] = useState(false)
  const [hint, setHint] = useState<HintPosition | null>(null)
  const fullscreenRef = useRef(false)
  const exitingRef = useRef(false)

  useEffect(() => {
    if (!isMacOS) return
    const root = document.documentElement
    const win = getCurrentWindow()
    let disposed = false
    let unlistenResize: (() => void) | undefined
    let syncSeq = 0

    const applyFullscreen = (value: boolean) => {
      if (disposed) return
      fullscreenRef.current = value
      setFullscreen(value)
      if (value) {
        root.dataset[MAC_FULLSCREEN_ATTR] = 'true'
      } else {
        delete root.dataset[MAC_FULLSCREEN_ATTR]
        setHint(null)
        exitingRef.current = false
      }
    }

    // 全屏切换动画期间可能连续触发多次 resize：只采纳最后一次查询结果
    const syncFullscreen = () => {
      const seq = ++syncSeq
      void win
        .isFullscreen()
        .then((value) => {
          if (disposed || seq !== syncSeq) return
          applyFullscreen(value)
        })
        .catch((err) => {
          console.error('[MacFullscreenExitHint] 查询全屏状态失败:', err)
        })
    }

    syncFullscreen()
    void win
      .onResized(syncFullscreen)
      .then((unlisten) => {
        if (disposed) unlisten()
        else unlistenResize = unlisten
      })
      .catch((err) => {
        console.error('[MacFullscreenExitHint] 监听窗口尺寸失败:', err)
      })
    window.addEventListener('resize', syncFullscreen)
    window.addEventListener('focus', syncFullscreen)

    const clearHint = () => {
      setHint((prev) => (prev === null ? prev : null))
    }

    const handleMouseMove = (event: MouseEvent) => {
      if (!fullscreenRef.current) return
      const eligible = isMacFullscreenExitHintTarget(event.target, event.clientY)
      if (!eligible) {
        clearHint()
        return
      }
      const x = Math.round(event.clientX)
      const y = Math.round(event.clientY)
      setHint((prev) => (prev && prev.x === x && prev.y === y ? prev : { x, y }))
    }

    const handleDoubleClick = (event: MouseEvent) => {
      if (!fullscreenRef.current || exitingRef.current) return
      if (!isMacFullscreenExitHintTarget(event.target, event.clientY)) return
      event.preventDefault()
      exitingRef.current = true
      clearHint()
      void win
        .setFullscreen(false)
        .then(() => {
          applyFullscreen(false)
          syncFullscreen()
        })
        .catch((err) => {
          exitingRef.current = false
          console.error('[MacFullscreenExitHint] 退出全屏失败:', err)
          syncFullscreen()
        })
    }

    const handleMouseOut = (event: MouseEvent) => {
      if (!event.relatedTarget) clearHint()
    }
    const handleBlur = () => clearHint()

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('dblclick', handleDoubleClick, true)
    window.addEventListener('mouseout', handleMouseOut)
    window.addEventListener('blur', handleBlur)

    return () => {
      disposed = true
      unlistenResize?.()
      window.removeEventListener('resize', syncFullscreen)
      window.removeEventListener('focus', syncFullscreen)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('dblclick', handleDoubleClick, true)
      window.removeEventListener('mouseout', handleMouseOut)
      window.removeEventListener('blur', handleBlur)
      delete root.dataset[MAC_FULLSCREEN_ATTR]
    }
  }, [])

  if (!isMacOS || !fullscreen || !hint) return null

  const left = Math.max(8, Math.min(hint.x + 14, window.innerWidth - 112))
  const top = Math.max(8, Math.min(hint.y + 18, window.innerHeight - 36))

  return createPortal(
    <span
      role="tooltip"
      data-testid="mac-fullscreen-exit-hint"
      style={{ position: 'fixed', left, top }}
      className="theme-overlay pointer-events-none fixed z-[9999] rounded-[8px] border border-[color:var(--hairline)] bg-[var(--surface-3)] px-2 py-1 text-[11px] font-medium whitespace-nowrap text-zinc-200 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.8)]"
    >
      {MAC_FULLSCREEN_EXIT_HINT_TEXT}
    </span>,
    document.body
  )
}
