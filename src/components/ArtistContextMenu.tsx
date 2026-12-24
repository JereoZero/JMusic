import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EyeOff, Image as ImageIcon, ListPlus, Play, Plus } from 'lucide-react'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'
import type { Artist } from '../utils/artists'
import { anchorFromElement, type AnchorRect } from '../utils/anchor'

export interface ArtistContextMenuState {
  artist: Artist
  x: number
  y: number
}

const ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'

const SEPARATOR_CLASS = 'my-1 h-px bg-[color:var(--hairline)]'

/**
 * 歌手卡片 / 歌手详情头像右键菜单：
 * 播放该歌手全部歌曲 / 添加到播放列表（队列）/ 加入歌单 / 更换歌手头像封面 / 隐藏该歌手全部歌曲。
 * 与歌单右键菜单一致，portal 挂到 body 并按光标位置夹到视口内。
 */
export default function ArtistContextMenu({
  menu,
  onClose,
  onPlayAll,
  onAddToQueue,
  onAddToPlaylist,
  onChooseCover,
  onHide,
}: {
  menu: ArtistContextMenuState | null
  onClose: () => void
  onPlayAll?: (artist: Artist) => void
  onAddToQueue?: (artist: Artist) => void
  onAddToPlaylist?: (artist: Artist, anchor?: AnchorRect) => void
  onChooseCover: (artist: Artist) => void
  onHide?: (artist: Artist) => void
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
    const width = el?.offsetWidth || 232
    const height = el?.offsetHeight || 224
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
      aria-label="歌手操作"
      style={{
        ...surfaceVars,
        position: 'fixed',
        left: position?.left ?? menu.x,
        top: position?.top ?? menu.y,
        visibility: position ? 'visible' : 'hidden',
      }}
      className="theme-overlay z-[120] w-60 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in"
      onContextMenu={(e) => e.preventDefault()}
    >
      {onPlayAll && (
        <button
          type="button"
          role="menuitem"
          className={ITEM_CLASS}
          onClick={() => run(() => onPlayAll(menu.artist))}
        >
          <Play size={15} fill="currentColor" className="text-zinc-400 flex-shrink-0" />
          <span>播放该歌手全部歌曲</span>
        </button>
      )}
      {onAddToQueue && (
        <button
          type="button"
          role="menuitem"
          className={ITEM_CLASS}
          onClick={() => run(() => onAddToQueue(menu.artist))}
        >
          <ListPlus size={15} className="text-zinc-400 flex-shrink-0" />
          <span>添加到播放列表</span>
        </button>
      )}
      {onAddToPlaylist && (
        <button
          type="button"
          role="menuitem"
          className={ITEM_CLASS}
          onClick={(e) =>
            run(() => onAddToPlaylist(menu.artist, anchorFromElement(e.currentTarget)))
          }
        >
          <Plus size={15} className="text-zinc-400 flex-shrink-0" />
          <span>加入歌单…</span>
        </button>
      )}
      <div className={SEPARATOR_CLASS} role="separator" />
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onChooseCover(menu.artist))}
      >
        <ImageIcon size={15} className="text-zinc-400 flex-shrink-0" />
        <span>更换歌手头像封面…</span>
      </button>
      {onHide && (
        <>
          <div className={SEPARATOR_CLASS} role="separator" />
          <button
            type="button"
            role="menuitem"
            className={ITEM_CLASS}
            onClick={() => run(() => onHide(menu.artist))}
          >
            <EyeOff size={15} className="text-zinc-400 flex-shrink-0" />
            <span>隐藏该歌手的全部歌曲</span>
          </button>
        </>
      )}
    </div>,
    document.body
  )
}
