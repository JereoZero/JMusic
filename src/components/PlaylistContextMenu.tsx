import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Image as ImageIcon,
  ListPlus,
  Pencil,
  Play,
  Trash2,
  Upload,
} from 'lucide-react'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'
import { cn } from '../utils/cn'
import type { PlaylistSummary } from '../types'

export interface PlaylistContextMenuState {
  playlist: PlaylistSummary
  x: number
  y: number
}

const ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'

const SEPARATOR_CLASS = 'my-1 h-px bg-[color:var(--hairline)]'

/**
 * 歌单卡片右键菜单：播放整个歌单 / 添加到播放列表（队列）/ 切换封面 / 重命名 / 复制 / 导入 M3U / 删除。
 * 菜单通过 portal 挂到 body，并按光标位置夹到视口内。
 */
export default function PlaylistContextMenu({
  menu,
  onClose,
  onSetCover,
  onRename,
  onDelete,
  onDuplicate,
  onImportM3u,
  onPlayAll,
  onAddToQueue,
  onMoveBefore,
  onMoveAfter,
  canMoveBefore = true,
  canMoveAfter = true,
}: {
  menu: PlaylistContextMenuState | null
  onClose: () => void
  onPlayAll?: (playlist: PlaylistSummary) => void
  onAddToQueue?: (playlist: PlaylistSummary) => void
  onSetCover: (playlist: PlaylistSummary) => void
  onRename: (playlist: PlaylistSummary) => void
  onDelete: (playlist: PlaylistSummary) => void
  onDuplicate?: (playlist: PlaylistSummary) => void
  onImportM3u?: () => void
  onMoveBefore?: (playlist: PlaylistSummary) => void
  onMoveAfter?: (playlist: PlaylistSummary) => void
  canMoveBefore?: boolean
  canMoveAfter?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  // 与歌曲右键菜单一致：表面色对齐底边栏的专辑色深度
  const surfaceVars = usePlayerBarSurfaceVars()

  useLayoutEffect(() => {
    if (!menu) {
      setPosition(null)
      return
    }
    const el = ref.current
    const width = el?.offsetWidth || 208
    const height = el?.offsetHeight || 260
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - width - 8))
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - height - 8))
    setPosition({ left, top })
  }, [menu])

  useEscapeLayer(Boolean(menu), onClose)

  useEffect(() => {
    if (!menu) return
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return
      onClose()
    }
    const onDismiss = () => onClose()
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('scroll', onDismiss, true)
    window.addEventListener('resize', onDismiss)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('scroll', onDismiss, true)
      window.removeEventListener('resize', onDismiss)
    }
  }, [menu, onClose])

  if (!menu) return null

  const run = (action: () => void) => {
    onClose()
    action()
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="歌单操作"
      style={{
        ...surfaceVars,
        position: 'fixed',
        left: position?.left ?? menu.x,
        top: position?.top ?? menu.y,
        visibility: position ? 'visible' : 'hidden',
      }}
      className="theme-overlay z-[120] w-48 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in"
      onContextMenu={(e) => e.preventDefault()}
    >
      {onPlayAll && (
        <button
          type="button"
          role="menuitem"
          className={ITEM_CLASS}
          onClick={() => run(() => onPlayAll(menu.playlist))}
        >
          <Play size={15} fill="currentColor" className="text-zinc-400 flex-shrink-0" />
          <span>播放整个歌单</span>
        </button>
      )}
      {onAddToQueue && (
        <button
          type="button"
          role="menuitem"
          className={ITEM_CLASS}
          onClick={() => run(() => onAddToQueue(menu.playlist))}
        >
          <ListPlus size={15} className="text-zinc-400 flex-shrink-0" />
          <span>添加到播放列表</span>
        </button>
      )}
      {(onPlayAll || onAddToQueue) && <div className={SEPARATOR_CLASS} role="separator" />}
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onSetCover(menu.playlist))}
      >
        <ImageIcon size={15} className="text-zinc-400 flex-shrink-0" />
        <span>切换歌单封面…</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onRename(menu.playlist))}
      >
        <Pencil size={15} className="text-zinc-400 flex-shrink-0" />
        <span>重命名歌单</span>
      </button>
      {onDuplicate && (
        <button
          type="button"
          role="menuitem"
          className={ITEM_CLASS}
          onClick={() => run(() => onDuplicate(menu.playlist))}
        >
          <Copy size={15} className="text-zinc-400 flex-shrink-0" />
          <span>复制歌单</span>
        </button>
      )}
      {onImportM3u && (
        <button
          type="button"
          role="menuitem"
          className={ITEM_CLASS}
          onClick={() => run(onImportM3u)}
        >
          <Upload size={15} className="text-zinc-400 flex-shrink-0" />
          <span>导入 M3U</span>
        </button>
      )}
      {(onMoveBefore || onMoveAfter) && (
        <>
          <div className={SEPARATOR_CLASS} role="separator" />
          {onMoveBefore && (
            <button
              type="button"
              role="menuitem"
              disabled={!canMoveBefore}
              className={cn(ITEM_CLASS, 'disabled:pointer-events-none disabled:opacity-35')}
              onClick={() => run(() => onMoveBefore(menu.playlist))}
            >
              <ArrowLeft size={15} className="text-zinc-400 flex-shrink-0" />
              <span>前移一位</span>
            </button>
          )}
          {onMoveAfter && (
            <button
              type="button"
              role="menuitem"
              disabled={!canMoveAfter}
              className={cn(ITEM_CLASS, 'disabled:pointer-events-none disabled:opacity-35')}
              onClick={() => run(() => onMoveAfter(menu.playlist))}
            >
              <ArrowRight size={15} className="text-zinc-400 flex-shrink-0" />
              <span>后移一位</span>
            </button>
          )}
        </>
      )}
      <div className={SEPARATOR_CLASS} role="separator" />
      <button
        type="button"
        role="menuitem"
        className={cn(ITEM_CLASS, 'text-red-300 hover:text-red-200')}
        onClick={() => run(() => onDelete(menu.playlist))}
      >
        <Trash2 size={15} className="flex-shrink-0" />
        <span>删除歌单</span>
      </button>
    </div>,
    document.body
  )
}
