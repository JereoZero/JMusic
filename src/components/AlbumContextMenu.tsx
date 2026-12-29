import { EyeOff, ListPlus, Play, Plus } from 'lucide-react'
import { useAnchoredOverlay } from '../hooks/useAnchoredOverlay'
import { useOverlayPresence } from '../hooks/useOverlayPresence'
import OverlayShell from './OverlayShell'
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

const MENU_CLASS =
  'theme-overlay z-[120] w-56 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in'

/**
 * 专辑卡片右键菜单：播放整个专辑 / 添加到播放列表（队列）/ 加入歌单 / 隐藏整张专辑。
 * 与歌手右键菜单一致，portal 挂到 body 并按光标位置夹到视口内。
 */
export default function AlbumContextMenu({
  menu: activeMenu,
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
  const { value: menu, leaving } = useOverlayPresence(activeMenu)
  const { ref, position } = useAnchoredOverlay({
    open: Boolean(menu),
    point: menu,
    onClose,
    estimate: { width: 216, height: 168 },
  })

  if (!menu) return null

  const run = (action: () => void) => {
    onClose()
    action()
  }

  return (
    <OverlayShell
      ref={ref}
      role="menu"
      ariaLabel="专辑操作"
      className={MENU_CLASS}
      leaving={leaving}
      style={{
        left: position?.left ?? menu.x,
        top: position?.top ?? menu.y,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onPlayAll(menu.album))}
      >
        <Play size={15} fill="currentColor" className="text-zinc-400 shrink-0" />
        <span>播放整个专辑</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onAddToQueue(menu.album))}
      >
        <ListPlus size={15} className="text-zinc-400 shrink-0" />
        <span>添加到播放列表</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={(e) => run(() => onAddToPlaylist(menu.album, anchorFromElement(e.currentTarget)))}
      >
        <Plus size={15} className="text-zinc-400 shrink-0" />
        <span>加入歌单…</span>
      </button>
      <div className={SEPARATOR_CLASS} role="separator" />
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => onHide(menu.album))}
      >
        <EyeOff size={15} className="text-zinc-400 shrink-0" />
        <span>隐藏该专辑的全部歌曲</span>
      </button>
    </OverlayShell>
  )
}
