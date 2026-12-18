import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import AddToPlaylistPanel from './playlist/AddToPlaylistPanel'

const POPOVER_WIDTH = 280
const GAP = 8
const EDGE = 8

/**
 * 「加入歌单」小浮层：贴在触发按钮附近弹出，不遮挡整屏。
 *
 * 位置按锚点矩形计算：默认在按钮下方左对齐；右侧/下方放不下时夹到视口内，
 * 下方放不下则翻到按钮上方。没有锚点时本组件不渲染（由 `PlaylistDialogs` 兜底居中弹窗）。
 */
export default function PlaylistPickerPopover() {
  const dialog = usePlaylistDialogStore((s) => s.dialog)
  const close = usePlaylistDialogStore((s) => s.close)
  const anchor = dialog?.kind === 'add' ? dialog.anchor : undefined
  const paths = dialog?.kind === 'add' ? dialog.paths : []

  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    if (!anchor) {
      setPosition(null)
      return
    }
    const el = ref.current
    const width = el?.offsetWidth || POPOVER_WIDTH
    const height = el?.offsetHeight || 240

    let left = anchor.left
    if (left + width > window.innerWidth - EDGE) {
      // 右对齐到按钮右边；仍放不下就贴视口右边缘
      left = Math.max(EDGE, Math.min(anchor.right - width, window.innerWidth - width - EDGE))
    }
    left = Math.max(EDGE, left)

    let top = anchor.bottom + GAP
    if (top + height > window.innerHeight - EDGE) {
      const above = anchor.top - GAP - height
      top = above >= EDGE ? above : Math.max(EDGE, window.innerHeight - height - EDGE)
    }

    setPosition({ left, top })
  }, [anchor])

  useEffect(() => {
    if (!anchor) return

    const onPointerDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return
      close()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      // capture 阶段吞掉：避免同时触发全局 ESC（清空搜索 / 详情页返回）
      e.stopImmediatePropagation()
      close()
    }
    const onDismiss = () => close()

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onDismiss, true)
    window.addEventListener('resize', onDismiss)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', onDismiss, true)
      window.removeEventListener('resize', onDismiss)
    }
  }, [anchor, close])

  if (!anchor || dialog?.kind !== 'add') return null

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label="添加到歌单"
      style={{
        position: 'fixed',
        left: position?.left ?? anchor.left,
        top: position?.top ?? anchor.bottom + GAP,
        width: POPOVER_WIDTH,
        visibility: position ? 'visible' : 'hidden',
      }}
      className="z-[110] p-2.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] animate-card-in"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex items-center justify-between px-1 pb-1.5">
        <span className="text-[13px] font-semibold text-white">添加到歌单</span>
        <button
          type="button"
          onClick={close}
          className="m3-state p-1 rounded-full text-zinc-500 hover:text-white"
          aria-label="关闭"
        >
          <X size={14} />
        </button>
      </div>
      <AddToPlaylistPanel paths={paths} onClose={close} />
    </div>,
    document.body
  )
}
