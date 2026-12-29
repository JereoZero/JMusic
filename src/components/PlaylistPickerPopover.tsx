import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import AddToPlaylistPanel from './playlist/AddToPlaylistPanel'
import AddSongsToPlaylistPanel from './playlist/AddSongsToPlaylistPanel'
import Tooltip from './Tooltip'
import OverlayShell from './OverlayShell'
import { useOverlayDismiss } from '../hooks/useOverlayDismiss'
import { useOverlayPresence } from '../hooks/useOverlayPresence'
import { placeAnchorRect, OVERLAY_EDGE_GAP, ANCHOR_GAP } from '../utils/overlayPlacement'

const POPOVER_WIDTH = 280
const ADD_SONGS_WIDTH = 420

/**
 * 歌单相关浮层（加入歌单 / 往歌单添加歌曲）：
 *
 * 贴在触发按钮附近弹出，**不带全屏遮罩，不压暗其他区域**。
 * 位置按锚点矩形计算：默认在按钮下方左对齐；右侧/下方放不下时夹到视口内，
 * 下方放不下则翻到按钮上方。没有锚点时退化为视口中央的小面板（仍然不遮罩）。
 */
export default function PlaylistPickerPopover() {
  const activeDialog = usePlaylistDialogStore((s) => s.dialog)
  const { value: dialog, leaving } = useOverlayPresence(activeDialog)
  const close = usePlaylistDialogStore((s) => s.close)

  const kind = dialog?.kind === 'add' || dialog?.kind === 'addSongs' ? dialog.kind : null
  const anchor =
    dialog && (dialog.kind === 'add' || dialog.kind === 'addSongs') ? dialog.anchor : undefined
  const isAddSongs = kind === 'addSongs'
  const availableWidth =
    typeof window !== 'undefined' ? Math.max(160, window.innerWidth - OVERLAY_EDGE_GAP * 2) : 1024
  const width = isAddSongs
    ? Math.min(ADD_SONGS_WIDTH, availableWidth)
    : Math.min(POPOVER_WIDTH, availableWidth)

  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{
    left: number
    top: number
    maxHeight: number
  } | null>(null)

  useLayoutEffect(() => {
    if (!kind) {
      setPosition(null)
      return
    }

    const place = () => {
      const el = ref.current
      const w = el?.offsetWidth || width
      // scrollHeight 是未受 maxHeight 约束时的自然高度；offsetHeight 在高度被压缩后不再代表内容高度。
      // 仅当还没量到尺寸（如首帧 / 测试环境）时退回估算值，避免给内容很少的浮层强加最小高度。
      const measuredH = Math.max(el?.scrollHeight || 0, el?.offsetHeight || 0)
      const naturalH = measuredH > 0 ? measuredH : isAddSongs ? 480 : 260
      setPosition(
        placeAnchorRect(anchor, w, naturalH, {
          width: window.innerWidth,
          height: window.innerHeight,
        })
      )
    }

    place()

    // 内容异步加载 / 展开「新建歌单」表单导致高度变化时重新贴边
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let observer: ResizeObserver | null = null
    try {
      observer = new ResizeObserver(place)
      if (typeof observer.observe !== 'function') {
        observer = null
      } else {
        observer.observe(el)
      }
    } catch {
      // 测试环境里的 ResizeObserver 可能只是空桩；不影响首次定位
      observer = null
    }
    return () => observer?.disconnect?.()
  }, [kind, isAddSongs, width, anchor])

  useOverlayDismiss({ open: Boolean(kind), onClose: close, ref, closeOnScroll: 'outside' })

  // 浮层打开时滚轮只作用于歌单选项：无论指针在浮层标题还是选项上，
  // 都把滚轮转给选项列表，并阻止滚动链把背后的歌曲列表带着一起滚。
  useEffect(() => {
    if (!kind) return
    const el = ref.current
    if (!el) return

    const onWheel = (event: WheelEvent) => {
      const options = el.querySelector<HTMLElement>('[data-playlist-options]')
      if (!options) return
      event.preventDefault()
      event.stopPropagation()
      if (options.scrollHeight > options.clientHeight + 1) {
        const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
        options.scrollTop += delta
      }
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [kind])

  if (!dialog || (dialog.kind !== 'add' && dialog.kind !== 'addSongs')) return null

  const title = dialog.kind === 'addSongs' ? `添加歌曲到「${dialog.playlistName}」` : '添加到歌单'
  const left = position?.left ?? anchor?.left ?? OVERLAY_EDGE_GAP
  const top = position?.top ?? (anchor ? anchor.bottom + ANCHOR_GAP : OVERLAY_EDGE_GAP)

  return (
    <OverlayShell
      ref={ref}
      role="dialog"
      ariaLabel={title}
      leaving={leaving}
      className="theme-overlay z-[110] p-2.5 flex flex-col overflow-hidden overscroll-contain rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] animate-card-in"
      style={{
        left,
        top,
        width: `${width}px`,
        maxHeight: `${
          position?.maxHeight ??
          Math.max(120, (typeof window !== 'undefined' ? window.innerHeight : 800) - 16)
        }px`,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      <div className="flex items-center justify-between gap-3 px-1 pb-1.5 shrink-0">
        <span className="text-[13px] font-semibold text-white truncate" title={title}>
          {title}
        </span>
        <Tooltip label="关闭" side="bottom" align="right">
          <button
            type="button"
            onClick={close}
            className="hit-expand m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-1 rounded-full text-zinc-500 hover:text-white shrink-0"
            aria-label="关闭"
          >
            <X size={14} />
          </button>
        </Tooltip>
      </div>
      {dialog.kind === 'addSongs' ? (
        <AddSongsToPlaylistPanel
          playlistId={dialog.playlistId}
          playlistName={dialog.playlistName}
          onClose={close}
        />
      ) : (
        <AddToPlaylistPanel
          paths={dialog.paths}
          onClose={close}
          initialCreating={Boolean(dialog.startCreating)}
          sourceLabel={dialog.sourceLabel}
        />
      )}
    </OverlayShell>
  )
}
