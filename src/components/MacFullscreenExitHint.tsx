import { useCallback, useEffect, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isMacOS } from '../utils/platform'
import { usePointerHint } from '../hooks/usePointerHint'
import PointerHint from './PointerHint'
import {
  isMacFullscreenExitHintTarget,
  MAC_FULLSCREEN_ATTR,
  MAC_FULLSCREEN_EXIT_HINT_TEXT,
} from '../utils/fullscreenExit'

/**
 * macOS 全屏时的顶栏退出提示：
 * - 鼠标停在顶栏空白处（非按钮 / 输入框）350ms 后，在光标附近显示「双击退出全屏」
 * - 双击同一空白处调用系统 setFullscreen(false) 退出全屏（等同于 Esc 退出全屏）
 *
 * 通过 <html data-mac-fullscreen> 把状态同步给 useDragRegion，
 * 全屏时跳过窗口拖动，避免按下即拖动吞掉双击。
 * 提示的计时 / 定位 / 显隐复用共享 `usePointerHint`，外观复用 `PointerHint`。
 */
export default function MacFullscreenExitHint() {
  const [fullscreen, setFullscreen] = useState(false)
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

    const handleDoubleClick = (event: MouseEvent) => {
      if (!fullscreenRef.current || exitingRef.current) return
      if (!isMacFullscreenExitHintTarget(event.target, event.clientY)) return
      event.preventDefault()
      exitingRef.current = true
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

    window.addEventListener('dblclick', handleDoubleClick, true)

    return () => {
      disposed = true
      unlistenResize?.()
      window.removeEventListener('resize', syncFullscreen)
      window.removeEventListener('focus', syncFullscreen)
      window.removeEventListener('dblclick', handleDoubleClick, true)
      delete root.dataset[MAC_FULLSCREEN_ATTR]
    }
  }, [])

  const resolveTarget = useCallback((event: PointerEvent): Element | null => {
    if (!isMacFullscreenExitHintTarget(event.target, event.clientY)) return null
    return event.target as Element
  }, [])

  const position = usePointerHint(resolveTarget, isMacOS && fullscreen)

  if (!isMacOS || !fullscreen) return null

  return (
    <PointerHint
      position={position}
      label={MAC_FULLSCREEN_EXIT_HINT_TEXT}
      testId="mac-fullscreen-exit-hint"
    />
  )
}
