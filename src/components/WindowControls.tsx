import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Copy, Minus, Square, X } from 'lucide-react'
import { isWindows } from '../utils/platform'
import { cn } from '../utils/cn'

const BUTTON_CLASS =
  'flex h-7 w-9 items-center justify-center rounded-[8px] text-zinc-300 transition-colors duration-150 hover:bg-white/10 hover:text-white active:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/40'

/**
 * Windows 去掉原生标题栏后，右上角的自绘窗口控制按钮（最小化 / 最大化还原 / 关闭）。
 * 不放在正常界面顶栏里，而是固定悬浮在窗口右上角，各视图顶栏通过
 * `.window-controls-safe` 留出安全间距；mini 模式不渲染本组件。
 */
function WindowsWindowControls() {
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

  return (
    <div
      role="group"
      aria-label="窗口控制"
      data-no-drag
      className="fixed right-2 top-[22px] z-[110] flex items-center gap-0.5"
    >
      <button
        type="button"
        aria-label="最小化"
        title="最小化"
        onClick={() => run(() => getCurrentWindow().minimize(), '最小化窗口')}
        className={BUTTON_CLASS}
      >
        <Minus size={15} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        aria-label={maximized ? '还原窗口' : '最大化'}
        title={maximized ? '还原' : '最大化'}
        onClick={() => run(() => getCurrentWindow().toggleMaximize(), '最大化 / 还原窗口')}
        className={BUTTON_CLASS}
      >
        {maximized ? <Copy size={12} strokeWidth={1.8} /> : <Square size={11} strokeWidth={1.8} />}
      </button>
      <button
        type="button"
        aria-label="关闭窗口"
        title="关闭"
        onClick={() => run(() => getCurrentWindow().close(), '关闭窗口')}
        className={cn(
          BUTTON_CLASS,
          'hover:bg-[#c42b1c] hover:text-white active:bg-[#b0261a] focus-visible:bg-[#c42b1c]'
        )}
      >
        <X size={16} strokeWidth={1.9} />
      </button>
    </div>
  )
}

export default function WindowControls() {
  if (!isWindows) return null
  return <WindowsWindowControls />
}
