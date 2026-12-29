import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Copy, Minus, Square, X } from 'lucide-react'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'

const BUTTON_CLASS =
  'flex h-8 w-8 items-center justify-center rounded-[8px] text-zinc-300 transition-colors duration-150 hover:bg-white/10 hover:text-white active:bg-white/[0.14] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/40'

/**
 * Windows 去掉原生标题栏后，右上角的自绘窗口控制按钮（最小化 / 最大化还原 / 关闭）。
 * 固定悬浮在窗口右上角（贴近右上角，符合 Windows 标题栏直觉），
 * 各视图顶栏通过 `.window-controls-safe` + Windows 专用顶栏高度把内容行移到按钮下方；
 * 标准版与 Aura 的 Mini 都不渲染本组件（Aura Mini 走自带展开键进入歌词），Aura 只在歌词态挂载。
 */
export default function WindowsWindowControls({ onMaximize }: { onMaximize?: () => void } = {}) {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    let disposed = false
    let unlisten: (() => void) | undefined
    const win = getCurrentWindow()
    const syncMaximized = () => {
      void win
        .isMaximized()
        .then((value) => {
          if (!disposed) setMaximized(value)
        })
        .catch(() => {})
    }
    syncMaximized()
    void win
      .onResized(syncMaximized)
      .then((fn) => {
        if (disposed) fn()
        else unlisten = fn
      })
      .catch(() => {})
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  const run = (action: () => Promise<void>, label: string) => {
    void action().catch((err) => {
      console.error(`[window] ${label}失败:`, err)
    })
  }

  const handleMaximize = () => {
    if (onMaximize) {
      try {
        onMaximize()
      } catch (err) {
        console.error('[window] 最大化窗口失败:', err)
      }
      return
    }
    run(() => getCurrentWindow().toggleMaximize(), '最大化 / 还原窗口')
  }

  return (
    <div
      role="group"
      aria-label="窗口控制"
      data-no-drag
      data-window-controls
      className="fixed right-1.5 top-1 z-[110] flex items-center gap-1"
    >
      <Tooltip label="最小化" side="bottom" align="right">
        <button
          type="button"
          aria-label="最小化"
          onClick={() => run(() => getCurrentWindow().minimize(), '最小化窗口')}
          className={BUTTON_CLASS}
        >
          <Minus size={15} strokeWidth={1.8} />
        </button>
      </Tooltip>
      <Tooltip label={maximized ? '还原窗口' : '最大化'} side="bottom" align="right">
        <button
          type="button"
          aria-label={maximized ? '还原窗口' : '最大化'}
          onClick={handleMaximize}
          className={BUTTON_CLASS}
        >
          {maximized && !onMaximize ? (
            <Copy size={12} strokeWidth={1.8} />
          ) : (
            <Square size={11} strokeWidth={1.8} />
          )}
        </button>
      </Tooltip>
      <Tooltip label="关闭窗口" side="bottom" align="right">
        <button
          type="button"
          aria-label="关闭窗口"
          onClick={() => run(() => getCurrentWindow().close(), '关闭窗口')}
          className={cn(
            BUTTON_CLASS,
            'hover:bg-[#c42b1c] hover:text-white active:bg-[#b0261a] focus-visible:bg-[#c42b1c]'
          )}
        >
          <X size={16} strokeWidth={1.9} />
        </button>
      </Tooltip>
    </div>
  )
}
