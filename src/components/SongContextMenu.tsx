import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Eye, EyeOff, Heart, ListPlus, ListStart, Plus, X } from 'lucide-react'
import { useSongMenuStore } from '../stores/songMenuStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { anchorFromElement } from '../utils/anchor'
import { cn } from '../utils/cn'

const ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'

const SEPARATOR_CLASS = 'my-1 h-px bg-[color:var(--hairline)]'

/**
 * 歌曲右键菜单：在任意歌曲行上右键即可「加入歌单 / 加入队列 / 喜欢 / 隐藏」。
 *
 * 菜单内容按 `songs` 批量生效（多选时作用于整个选区），并复用了已有的
 * 批量接口与歌单对话框，不新增后端能力。
 */
export default function SongContextMenu() {
  const menu = useSongMenuStore((s) => s.menu)
  const close = useSongMenuStore((s) => s.close)

  const likedPaths = useLibraryStore((s) => s.likedPaths)
  const hiddenPaths = useLibraryStore((s) => s.hiddenPaths)
  const batchToggleLike = useLibraryStore((s) => s.batchToggleLike)
  const batchToggleHidden = useLibraryStore((s) => s.batchToggleHidden)
  const addBatchToQueue = usePlayQueueStore((s) => s.addBatchToQueue)
  const addToQueueNext = usePlayQueueStore((s) => s.addToQueueNext)
  const openAdd = usePlaylistDialogStore((s) => s.openAdd)

  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)

  // 夹到视口内：右键靠近屏幕右/下边缘时菜单不能被裁掉。
  // 位置必须在 layout effect 里算（paint 之前），不能拆成「先隐藏再测量」两个 effect：
  // passive effect 晚于 layout effect 执行，会把刚算好的位置覆盖回隐藏。
  useLayoutEffect(() => {
    if (!menu) {
      setPosition(null)
      return
    }
    const el = ref.current
    const width = el?.offsetWidth || 208
    const height = el?.offsetHeight || 220
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - width - 8))
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - height - 8))
    setPosition({ left, top })
  }, [menu])

  // 点击外部 / Esc / 滚动 / 窗口尺寸变化都关闭
  useEffect(() => {
    if (!menu) return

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
  }, [menu, close])

  if (!menu) return null

  const { songs } = menu
  const paths = songs.map((song) => song.path)
  const count = songs.length
  const suffix = count > 1 ? `（${count} 首）` : ''
  const allLiked = paths.every((path) => likedPaths.has(path))
  const allHidden = paths.every((path) => hiddenPaths.has(path))

  const run = (action: () => void) => {
    close()
    action()
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="歌曲操作"
      style={{
        position: 'fixed',
        left: position?.left ?? menu.x,
        top: position?.top ?? menu.y,
        visibility: position ? 'visible' : 'hidden',
      }}
      className="z-[120] w-52 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in"
      onContextMenu={(e) => e.preventDefault()}
    >
      {count === 1 && (
        <button
          type="button"
          role="menuitem"
          className={ITEM_CLASS}
          onClick={() => run(() => addToQueueNext(songs[0]))}
        >
          <ListStart size={15} className="text-zinc-400 flex-shrink-0" />
          <span>下一首播放</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => addBatchToQueue(songs))}
      >
        <ListPlus size={15} className="text-zinc-400 flex-shrink-0" />
        <span>加入播放队列{suffix}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => {
          // 菜单自身即将卸载，先取它的位置，浮层贴着菜单弹出
          const anchor = anchorFromElement(ref.current)
          close()
          openAdd(paths, anchor)
        }}
      >
        <Plus size={15} className="text-zinc-400 flex-shrink-0" />
        <span>加入歌单…{suffix}</span>
      </button>

      <div className={SEPARATOR_CLASS} role="separator" />

      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => void batchToggleLike(paths, !allLiked))}
      >
        <Heart
          size={15}
          className={cn(
            'flex-shrink-0',
            allLiked ? 'text-[var(--primary-color)]' : 'text-zinc-400'
          )}
          fill={allLiked ? 'currentColor' : 'none'}
        />
        <span>{allLiked ? '取消喜欢' : '喜欢'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => run(() => void batchToggleHidden(paths, !allHidden))}
      >
        {allHidden ? (
          <Eye size={15} className="text-zinc-400 flex-shrink-0" />
        ) : (
          <EyeOff size={15} className="text-zinc-400 flex-shrink-0" />
        )}
        <span>{allHidden ? '取消隐藏' : '隐藏'}</span>
      </button>

      {menu.onRemoveFromPlaylist && (
        <>
          <div className={SEPARATOR_CLASS} role="separator" />
          <button
            type="button"
            role="menuitem"
            className={cn(ITEM_CLASS, 'text-red-300 hover:text-red-200')}
            onClick={() => run(() => menu.onRemoveFromPlaylist?.(paths))}
          >
            <X size={15} className="flex-shrink-0" />
            <span>从歌单移除{suffix}</span>
          </button>
        </>
      )}
    </div>,
    document.body
  )
}
