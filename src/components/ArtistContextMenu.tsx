import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Image as ImageIcon } from 'lucide-react'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'
import type { Artist } from '../utils/artists'

export interface ArtistContextMenuState {
  artist: Artist
  x: number
  y: number
}

const ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'

/**
 * 歌手卡片 / 歌手详情头像右键菜单：选择专辑封面替换歌手头像。
 * 与歌单右键菜单一致，portal 挂到 body 并按光标位置夹到视口内。
 */
export default function ArtistContextMenu({
  menu,
  onClose,
  onChooseCover,
}: {
  menu: ArtistContextMenuState | null
  onClose: () => void
  onChooseCover: (artist: Artist) => void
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
    const height = el?.offsetHeight || 52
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
      className="z-[120] w-52 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in"
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => {
          const artist = menu.artist
          onClose()
          onChooseCover(artist)
        }}
      >
        <ImageIcon size={15} className="text-zinc-400 flex-shrink-0" />
        <span>更换歌手头像封面…</span>
      </button>
    </div>,
    document.body
  )
}
