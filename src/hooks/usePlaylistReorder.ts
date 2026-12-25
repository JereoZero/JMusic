import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import type { VirtualCoverGridHandle } from '../components/VirtualCoverGrid'
import { handleError } from '../utils/errorHandler'
import type { PlaylistSummary } from '../types'
import { isImeComposing } from '../utils/keyboard'

export interface PlaylistDragState {
  playlist: PlaylistSummary
  /** 拖动中的预览顺序（歌单 id 列表），松手时按此顺序持久化 */
  previewOrder: string[]
  /** 悬浮预览卡的初始位置与宽度（fixed 坐标） */
  left: number
  top: number
  width: number
  grabOffsetX: number
  grabOffsetY: number
}

interface UsePlaylistReorderOptions {
  /** 当前完整歌单列表（未搜索过滤） */
  playlists: PlaylistSummary[]
  /** 当前搜索过滤后的歌单列表 */
  filteredPlaylists: PlaylistSummary[]
  /** 当前搜索词；搜索过滤时禁用拖拽排序，避免顺序歧义 */
  searchQuery: string
  /** 持久化新顺序的 store action */
  reorderPlaylists: (orderedIds: string[]) => Promise<void>
  /** 网格 ref：槽位定位 / 边缘自动滚动；由视图挂载到 VirtualCoverGrid */
  gridRef: RefObject<VirtualCoverGridHandle | null>
}

/**
 * 歌单网格卡片的拖拽排序与右键前移 / 后移逻辑。
 * 拖拽预览卡的 JSX 仍由视图负责渲染，本 hook 只维护拖拽状态、事件监听与持久化回调。
 */
export function usePlaylistReorder({
  playlists,
  filteredPlaylists,
  searchQuery,
  reorderPlaylists,
  gridRef,
}: UsePlaylistReorderOptions) {
  const [dragState, setDragState] = useState<PlaylistDragState | null>(null)
  const ghostRef = useRef<HTMLDivElement | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  // 非二级菜单状态（歌单网格）下允许拖动卡片调整歌单相对位置；搜索过滤时禁用避免顺序歧义
  const canReorderPlaylists =
    playlists.length > 1 && filteredPlaylists.length === playlists.length && !searchQuery.trim()

  // 卸载时释放仍在进行的拖拽监听与点击抑制
  useEffect(() => {
    return () => {
      dragCleanupRef.current?.()
      dragCleanupRef.current = null
    }
  }, [])

  const handlePlaylistReorderPointerDown = useCallback(
    (playlist: PlaylistSummary, e: ReactPointerEvent<HTMLElement>) => {
      if (!canReorderPlaylists || (e.button !== undefined && e.button !== 0)) return
      const origin = e.target as HTMLElement | null
      // 右上角重命名 / 删除按钮不触发卡片拖动
      if (origin?.closest('[data-card-action]')) return
      const cardEl = origin?.closest('[data-playlist-id]') as HTMLElement | null
      const baseIds = playlists.map((item) => item.id)
      const fromIndex = baseIds.indexOf(playlist.id)
      if (!cardEl || fromIndex < 0) return

      const startX = e.clientX
      const startY = e.clientY
      let lastX = startX
      let lastY = startY
      let active = false
      let currentOverIndex = fromIndex
      let currentOrder = baseIds.slice()
      let grabOffsetX = 0
      let grabOffsetY = 0
      let autoScrollRaf: number | null = null
      let suppressClickCleanup: (() => void) | null = null
      let dispose = () => {}

      // 拖动松手后浏览器还会补发一次 click；用捕获阶段吞掉它，避免误打开歌单详情
      const suppressNextClick = (ev: MouseEvent) => {
        ev.preventDefault()
        ev.stopPropagation()
      }
      const armClickSuppression = () => {
        suppressClickCleanup?.()
        window.addEventListener('click', suppressNextClick, true)
        const timer = setTimeout(() => {
          window.removeEventListener('click', suppressNextClick, true)
          suppressClickCleanup = null
        }, 0)
        suppressClickCleanup = () => {
          clearTimeout(timer)
          window.removeEventListener('click', suppressNextClick, true)
          suppressClickCleanup = null
        }
      }

      const previousUserSelect = document.body.style.userSelect
      const previousCursor = document.body.style.cursor

      const stopAutoScroll = () => {
        if (autoScrollRaf !== null) {
          cancelAnimationFrame(autoScrollRaf)
          autoScrollRaf = null
        }
      }

      const positionGhost = (x: number, y: number) => {
        const ghost = ghostRef.current
        if (!ghost) return
        ghost.style.transform = `translate3d(${x - grabOffsetX}px, ${y - grabOffsetY}px, 0)`
      }

      // 指针所在槽位 = 预览里的目标索引；只更新预览顺序，原网格 DOM 顺序保持不变
      const updatePreviewFromPointer = () => {
        const targetIndex = gridRef.current?.getSlotIndexAtPoint(lastX, lastY, baseIds.length)
        if (typeof targetIndex !== 'number' || !Number.isFinite(targetIndex)) return
        if (targetIndex === currentOverIndex) return
        currentOverIndex = targetIndex
        const next = baseIds.slice()
        next.splice(fromIndex, 1)
        next.splice(targetIndex, 0, playlist.id)
        currentOrder = next
        setDragState((prev) => (prev ? { ...prev, previewOrder: next } : prev))
      }

      const runAutoScroll = () => {
        autoScrollRaf = null
        if (!active) return
        const scrollEl = gridRef.current?.getScrollElement()
        if (!scrollEl) return
        const rect = scrollEl.getBoundingClientRect()
        // jsdom 等无布局环境下 rect 高度为 0，跳过自动滚动
        if (rect.height <= 0) return
        const edge = 64
        let delta = 0
        if (lastY < rect.top + edge) {
          const strength = Math.min(1, (rect.top + edge - lastY) / edge)
          delta = -Math.ceil(4 + strength * 14)
        } else if (lastY > rect.bottom - edge) {
          const strength = Math.min(1, (lastY - (rect.bottom - edge)) / edge)
          delta = Math.ceil(4 + strength * 14)
        }
        if (delta === 0) return
        const beforeTop = scrollEl.scrollTop
        scrollEl.scrollBy(0, delta)
        const scrolled = scrollEl.scrollTop !== beforeTop
        if (scrolled) updatePreviewFromPointer()
        const atBoundary =
          (delta < 0 && scrollEl.scrollTop <= 0) ||
          (delta > 0 && scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 1)
        if (active && !atBoundary) autoScrollRaf = requestAnimationFrame(runAutoScroll)
      }

      const ensureAutoScrollForPointer = () => {
        const scrollEl = gridRef.current?.getScrollElement()
        if (!scrollEl) return
        const rect = scrollEl.getBoundingClientRect()
        if (rect.height <= 0) return
        const edge = 64
        if (lastY < rect.top + edge || lastY > rect.bottom - edge) {
          if (autoScrollRaf === null) autoScrollRaf = requestAnimationFrame(runAutoScroll)
        } else {
          stopAutoScroll()
        }
      }

      const cleanup = () => {
        stopAutoScroll()
        document.body.style.userSelect = previousUserSelect
        document.body.style.cursor = previousCursor
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
        window.removeEventListener('blur', onCancel)
        window.removeEventListener('keydown', onKeyDown)
        setDragState(null)
        if (dragCleanupRef.current === dispose) dragCleanupRef.current = null
      }

      const onMove = (ev: PointerEvent) => {
        if (!active) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return
          active = true
          document.body.style.userSelect = 'none'
          document.body.style.cursor = 'grabbing'
          const rect = cardEl.getBoundingClientRect()
          grabOffsetX = ev.clientX - rect.left
          grabOffsetY = ev.clientY - rect.top
          setDragState({
            playlist,
            previewOrder: baseIds.slice(),
            left: rect.left,
            top: rect.top,
            width: rect.width,
            grabOffsetX,
            grabOffsetY,
          })
        }
        ev.preventDefault()
        lastX = ev.clientX
        lastY = ev.clientY
        positionGhost(lastX, lastY)
        updatePreviewFromPointer()
        ensureAutoScrollForPointer()
      }

      const onUp = () => {
        const wasActive = active
        const finalOrder = currentOrder.slice()
        cleanup()
        if (!wasActive) return
        armClickSuppression()
        const changed = finalOrder.some((id, index) => id !== baseIds[index])
        if (!changed) return
        void reorderPlaylists(finalOrder).catch((error) => handleError(error, '调整歌单顺序'))
      }

      const onCancel = () => {
        const wasActive = active
        cleanup()
        if (wasActive) armClickSuppression()
      }

      const onKeyDown = (ev: KeyboardEvent) => {
        if (isImeComposing(ev)) return
        if (ev.key !== 'Escape' || !active) return
        ev.preventDefault()
        cleanup()
        // 用户还按着指针就取消了拖动：等这次 pointerup 后再吞掉可能补发的 click
        const suppressUp = () => {
          window.removeEventListener('pointerup', suppressUp, true)
          armClickSuppression()
        }
        window.addEventListener('pointerup', suppressUp, true)
      }

      dispose = () => {
        cleanup()
        suppressClickCleanup?.()
      }
      dragCleanupRef.current = dispose

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('blur', onCancel)
      window.addEventListener('keydown', onKeyDown)
    },
    [canReorderPlaylists, playlists, reorderPlaylists, gridRef]
  )

  const movePlaylistBy = useCallback(
    async (playlist: PlaylistSummary, delta: number) => {
      const ids = playlists.map((item) => item.id)
      const from = ids.indexOf(playlist.id)
      const to = from + delta
      if (from < 0 || to < 0 || to >= ids.length) return
      ids.splice(from, 1)
      ids.splice(to, 0, playlist.id)
      try {
        await reorderPlaylists(ids)
      } catch (error) {
        handleError(error, '调整歌单顺序')
      }
    },
    [playlists, reorderPlaylists]
  )

  return {
    dragState,
    ghostRef,
    canReorderPlaylists,
    handlePlaylistReorderPointerDown,
    movePlaylistBy,
  }
}
