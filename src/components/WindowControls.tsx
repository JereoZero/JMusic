import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Copy, Minus, Square, X } from 'lucide-react'
import { isMacOS, isWindows } from '../utils/platform'
import { cn } from '../utils/cn'

const BUTTON_CLASS =
  'flex h-8 w-8 items-center justify-center rounded-[8px] text-zinc-300 transition-colors duration-150 hover:bg-white/10 hover:text-white active:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/40'

/**
 * Windows 去掉原生标题栏后，右上角的自绘窗口控制按钮（最小化 / 最大化还原 / 关闭）。
 * 固定悬浮在窗口右上角（贴近右上角，符合 Windows 标题栏直觉），
 * 各视图顶栏通过 `.window-controls-safe` + Windows 专用顶栏高度把内容行移到按钮下方；
 * mini 模式不渲染本组件。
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
      className="fixed right-1.5 top-1 z-[110] flex items-center gap-1"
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

/**
 * macOS 原生三个交通灯按钮不能被 DOM 覆盖，这里在窗口层（不在侧栏 overflow-hidden 内）
 * 用固定定位悬浮胶囊把它们圈起来；主界面准备 / mini 模式由调用方条件控制，全屏时 CSS 隐藏。
 */
function MacTrafficPill({
  backgroundColor,
  visible,
}: {
  backgroundColor?: string
  visible: boolean
}) {
  return (
    <div
      aria-hidden="true"
      data-mac-traffic-pill
      data-visible={visible ? 'true' : 'false'}
      className={cn(
        'pointer-events-none fixed left-0 top-0 z-[95] h-8 w-[88px] rounded-tl-2xl rounded-tr-none rounded-br-2xl rounded-bl-none border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_3px_10px_rgba(0,0,0,0.35)]',
        'transition-opacity duration-200 ease-out',
        visible ? 'opacity-100' : 'opacity-0'
      )}
      style={{ backgroundColor: backgroundColor ?? 'var(--surface-1)' }}
    />
  )
}

export default function WindowControls({
  backgroundColor,
  showMacTrafficPill = true,
  keepMacTrafficPillMounted = false,
}: {
  backgroundColor?: string
  showMacTrafficPill?: boolean
  /** 让胶囊在侧栏展开时也保留 DOM，靠 opacity 过渡淡出，而不是瞬间卸载 */
  keepMacTrafficPillMounted?: boolean
} = {}) {
  if (isMacOS) {
    if (!showMacTrafficPill && !keepMacTrafficPillMounted) return null
    return <MacTrafficPill backgroundColor={backgroundColor} visible={showMacTrafficPill} />
  }
  if (!isWindows) return null
  return <WindowsWindowControls />
}
