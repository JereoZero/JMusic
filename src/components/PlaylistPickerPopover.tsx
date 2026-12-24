import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import AddToPlaylistPanel from './playlist/AddToPlaylistPanel'
import AddSongsToPlaylistPanel from './playlist/AddSongsToPlaylistPanel'
import Tooltip from './Tooltip'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'

const POPOVER_WIDTH = 280
const ADD_SONGS_WIDTH = 420
const GAP = 8
const EDGE = 8

/**
 * 歌单相关浮层（加入歌单 / 往歌单添加歌曲）：
 *
 * 贴在触发按钮附近弹出，**不带全屏遮罩，不压暗其他区域**。
 * 位置按锚点矩形计算：默认在按钮下方左对齐；右侧/下方放不下时夹到视口内，
 * 下方放不下则翻到按钮上方。没有锚点时退化为视口中央的小面板（仍然不遮罩）。
 */
export default function PlaylistPickerPopover() {
  const dialog = usePlaylistDialogStore((s) => s.dialog)
  const close = usePlaylistDialogStore((s) => s.close)

  const kind = dialog?.kind === 'add' || dialog?.kind === 'addSongs' ? dialog.kind : null
  const anchor =
    dialog && (dialog.kind === 'add' || dialog.kind === 'addSongs') ? dialog.anchor : undefined
  const isAddSongs = kind === 'addSongs'
  const availableWidth =
    typeof window !== 'undefined' ? Math.max(160, window.innerWidth - EDGE * 2) : 1024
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
      const viewportH = window.innerHeight
      const maxViewportH = Math.max(120, viewportH - EDGE * 2)

      if (!anchor) {
        // 没有锚点：视口中央的小面板，不铺满屏幕、不带遮罩
        const h = Math.min(naturalH, maxViewportH)
        setPosition({
          left: Math.max(EDGE, (window.innerWidth - w) / 2),
          top: Math.max(EDGE, (viewportH - h) / 2),
          maxHeight: maxViewportH,
        })
        return
      }

      let left = anchor.left
      if (left + w > window.innerWidth - EDGE) {
        // 右对齐到按钮右边；仍放不下就贴视口右边缘
        left = Math.max(EDGE, Math.min(anchor.right - w, window.innerWidth - w - EDGE))
      }
      left = Math.max(EDGE, left)

      const belowTop = anchor.bottom + GAP
      const spaceBelow = viewportH - EDGE - belowTop
      const spaceAbove = anchor.top - GAP - EDGE
      const fitsBelow = naturalH <= spaceBelow
      const fitsAbove = naturalH <= spaceAbove
      // 优先在按钮下方展开；下方不够且上方也不够时，选空间更大的一侧并限制浮层高度
      // （而不是把浮层甩到视口最顶部/最底部，看起来远离点击位置）
      const placeBelow = fitsBelow || (!fitsAbove && spaceBelow >= spaceAbove)
      const available = Math.max(0, placeBelow ? spaceBelow : spaceAbove)
      const maxHeight = Math.min(maxViewportH, Math.max(140, available))
      const renderedHeight = Math.min(naturalH, maxHeight)
      let top = placeBelow ? belowTop : anchor.top - GAP - renderedHeight
      // 用实际渲染高度（renderedHeight）而不是 maxHeight 做边界钳制：
      // maxHeight 是「可用的最大空间」，当浮层内容比它矮时用 maxHeight 计算会把浮层
      // 推到视口顶部/底部，看起来像远离点击位置（例如底栏按钮的浮层跑到上面）。
      if (top + renderedHeight > viewportH - EDGE) {
        top = Math.max(EDGE, viewportH - EDGE - renderedHeight)
      }
      if (top < EDGE) top = EDGE

      setPosition({ left, top, maxHeight })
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

  useEscapeLayer(Boolean(kind), close)

  useEffect(() => {
    if (!kind) return

    const onPointerDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return
      close()
    }
    // 只有浮层外的滚动才关闭；浮层内部列表滚动不能被误关
    const onScroll = (e: Event) => {
      const target = e.target
      if (target instanceof Node && ref.current?.contains(target)) return
      close()
    }
    const onResize = () => close()

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [kind, close])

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

  const surfaceVars = usePlayerBarSurfaceVars()

  if (!dialog || (dialog.kind !== 'add' && dialog.kind !== 'addSongs')) return null

  const title = dialog.kind === 'addSongs' ? `添加歌曲到「${dialog.playlistName}」` : '添加到歌单'
  const left = position?.left ?? anchor?.left ?? EDGE
  const top = position?.top ?? (anchor ? anchor.bottom + GAP : EDGE)

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      style={{
        ...surfaceVars,
        position: 'fixed',
        left,
        top,
        width: `${width}px`,
        maxHeight: `${position?.maxHeight ?? Math.max(120, (typeof window !== 'undefined' ? window.innerHeight : 800) - 16)}px`,
        visibility: position ? 'visible' : 'hidden',
      }}
      className="theme-overlay z-[110] p-2.5 overflow-y-auto overscroll-contain rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] animate-card-in"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex items-center justify-between gap-3 px-1 pb-1.5">
        <span className="text-[13px] font-semibold text-white truncate" title={title}>
          {title}
        </span>
        <Tooltip label="关闭" side="bottom" align="right">
          <button
            type="button"
            onClick={close}
            className="hit-expand m3-state p-1 rounded-full text-zinc-500 hover:text-white flex-shrink-0"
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
        />
      )}
    </div>,
    document.body
  )
}
