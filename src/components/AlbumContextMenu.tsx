import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EyeOff, ListPlus, Play, Plus } from 'lucide-react'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'
import type { Album } from '../utils/albums'
import { anchorFromElement, type AnchorRect } from '../utils/anchor'

export interface AlbumContextMenuState {
  album: Album
  x: number
  y: number
}

const ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'

const SEPARATOR_CLASS = 'my-1 h-px bg-[color:var(--hairline)]'

/**
 * 专辑卡片右键菜单：播放整个专辑 / 添加到播放列表（队列）/ 加入歌单 / 隐藏整张专辑。
 * 与歌手右键菜单一致，portal 挂到 body 并按光标位置夹到视口内。
 */
export default function AlbumContextMenu({
  menu,
  onClose,
  onPlayAll,
  onAddToQueue,
  onAddToPlaylist,
  onHide,
}: {
  menu: AlbumContextMenuState | null
  onClose: () => void
  onPlayAll: (album: Album) => void
  onAddToQueue: (album: Album) => void
  onAddToPlaylist: (album: Album, anchor?: AnchorRect) => void
  onHide: (album: Album) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const surfaceVars = usePlayerBarSurfaceVars()

  useLayoutEffect(() => {
    if (!menu) {
      setPosition(null)
      return
    }
    const el = ref.current
    const width = el?.offsetWidth || 216
    const height = el?.offsetHeight || 168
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
      aria-label="专辑操作"
      style={{
        ...surfaceVars,
        position: 'fixed',
        left: position?.left ?? menu.x,
        top: position?.top ?? menu.y,
        visibility: position ? 'visible' : 'hidden',
      }}
      className="theme-overlay z-[120] w-56 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in"
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onPlayAll(menu.album))}
      >
        <Play size={15} fill="currentColor" className="text-zinc-400 flex-shrink-0" />
        <span>播放整个专辑</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onAddToQueue(menu.album))}
      >
        <ListPlus size={15} className="text-zinc-400 flex-shrink-0" />
        <span>添加到播放列表</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={(e) => run(() => onAddToPlaylist(menu.album, anchorFromElement(e.currentTarget)))}
      >
        <Plus size={15} className="text-zinc-400 flex-shrink-0" />
        <span>加入歌单…</span>
      </button>
      <div className={SEPARATOR_CLASS} role="separator" />
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onHide(menu.album))}
      >
        <EyeOff size={15} className="text-zinc-400 flex-shrink-0" />
        <span>隐藏该专辑的全部歌曲</span>
      </button>
    </div>,
    document.body
  )
}
