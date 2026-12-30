import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { createPortal } from 'react-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useShallow } from 'zustand/shallow'
import { motion, AnimatePresence } from 'framer-motion'
import { X, ListMusic } from 'lucide-react'
import type { Song } from '../../types'
import { usePlayQueueStore, type QueueSnapshot } from '../../stores/playQueueStore'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { anchorFromElement } from '../../utils/anchor'
import { confirmDialog } from '../../stores/dialogStore'
import { useEscapeLayer } from '../../hooks/useEscapeLayer'
import { prefersReducedMotionNow } from '../../utils/accessibilityPreferences'
import Tooltip from '../Tooltip'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../../utils/motion'
import { toast } from 'sonner'
import { QueueItem, QUEUE_ROW_HEIGHT } from './QueueItem'
import { QueueMoreMenu } from './QueueMoreMenu'
import QueueEmptyGuide from './QueueEmptyGuide'
import QueueNoMatchState from './QueueNoMatchState'
import QueueFilterBar from './QueueFilterBar'
import QueueClearButton from './QueueClearButton'

interface QueuePanelProps {
  open: boolean
  onClose: () => void
}

function shouldReduceQueueMotion(): boolean {
  if (
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('low-performance')
  ) {
    return true
  }
  return prefersReducedMotionNow()
}

/** 队列行稳定 key：同一首歌按出现顺序追加 #n，删掉其他行时其余行的 key 不变，便于 FLIP 补间 */
function buildQueueRowKeys(entries: { song: Song; index: number }[]): string[] {
  const occurrences = new Map<string, number>()
  return entries.map(({ song }) => {
    const occurrence = occurrences.get(song.path) ?? 0
    occurrences.set(song.path, occurrence + 1)
    return occurrence === 0 ? song.path : `${song.path}#${occurrence}`
  })
}

/** 删除行在重新排布前克隆一层轻量浮层退场，不阻塞队列 store 更新与虚拟列表重算 */
function spawnQueueRowGhost(row: HTMLElement): void {
  if (shouldReduceQueueMotion()) return
  const rect = row.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return

  const ghost = document.createElement('div')
  ghost.className = 'queue-row-ghost'
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.left = `${rect.left}px`
  ghost.style.top = `${rect.top}px`
  ghost.style.width = `${rect.width}px`
  ghost.style.height = `${rect.height}px`

  const clone = row.cloneNode(true) as HTMLElement
  clone.removeAttribute('data-queue-row-index')
  clone.removeAttribute('data-queue-row-key')
  clone.style.position = 'relative'
  clone.style.top = '0'
  clone.style.left = '0'
  clone.style.width = '100%'
  clone.style.height = '100%'
  clone.style.transform = 'none'
  ghost.appendChild(clone)
  document.body.appendChild(ghost)

  const cleanup = () => ghost.remove()
  ghost.addEventListener('animationend', cleanup, { once: true })
  window.setTimeout(cleanup, 240)
}

function QueuePanel({ open, onClose }: QueuePanelProps) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR

  const { queue, currentIndex, removeFromQueue, clearQueue } = usePlayQueueStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      removeFromQueue: s.removeFromQueue,
      clearQueue: s.clearQueue,
    }))
  )
  const playSongAtIndex = usePlayerStore((s) => s.playSongAtIndex)
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const openSongMenu = useSongMenuStore((s) => s.open)

  const scrollRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const [filterQuery, setFilterQuery] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)

  // Esc 分层栈：队列面板打开时关闭面板，不会穿透到详情返回 / 清空搜索
  useEscapeLayer(open, onClose)
  useEscapeLayer(moreOpen, () => setMoreOpen(false))

  const normalizedFilter = filterQuery.trim().toLowerCase()
  const filteredEntries = useMemo(() => {
    const entries = queue.map((song, index) => ({ song, index }))
    if (!normalizedFilter) return entries
    return entries.filter(({ song }) =>
      [song.title, song.artist, song.album].some((value) =>
        (value ?? '').toLowerCase().includes(normalizedFilter)
      )
    )
  }, [queue, normalizedFilter])

  const currentDisplayIndex = useMemo(() => {
    if (currentIndex < 0) return -1
    return filteredEntries.findIndex((entry) => entry.index === currentIndex)
  }, [filteredEntries, currentIndex])

  // 菜单操作禁用条件：无当前曲，或已处于队列最后一首/仅剩一首
  const hasCurrentSong = currentIndex >= 0
  const disabledClearUpcoming = !hasCurrentSong || currentIndex >= queue.length - 1
  const disabledKeepCurrentOnly = !hasCurrentSong || queue.length <= 1

  const virtualizer = useVirtualizer({
    count: filteredEntries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => QUEUE_ROW_HEIGHT,
    overscan: 8,
  })

  // 队列增删 / 顺序变化时的轻量位移：只对可见行做一次 WAAPI transform 补间，不常驻 transform transition，
  // 避免虚拟滚动时行位移被拖慢；筛选切换由列表容器淡入负责，不叠加逐行 FLIP。
  const rowKeys = useMemo(() => buildQueueRowKeys(filteredEntries), [filteredEntries])
  const previousRowLayoutRef = useRef<Map<string, number> | null>(null)
  const previousFilterRef = useRef(normalizedFilter)
  useLayoutEffect(() => {
    if (!open) {
      previousRowLayoutRef.current = null
      previousFilterRef.current = normalizedFilter
      return
    }
    const nextLayout = new Map<string, number>()
    filteredEntries.forEach((_entry, displayIndex) => {
      const key = rowKeys[displayIndex]
      if (key) nextLayout.set(key, displayIndex * QUEUE_ROW_HEIGHT)
    })
    const previousLayout = previousRowLayoutRef.current
    const filterChanged = previousFilterRef.current !== normalizedFilter
    previousRowLayoutRef.current = nextLayout
    previousFilterRef.current = normalizedFilter
    if (!previousLayout || filterChanged || shouldReduceQueueMotion()) return

    const scroller = scrollRef.current
    if (!scroller) return
    scroller.querySelectorAll<HTMLElement>('[data-queue-row-index]').forEach((row) => {
      const key = row.dataset.queueRowKey
      if (!key) return
      const newTop = nextLayout.get(key)
      if (newTop === undefined) return
      const oldTop = previousLayout.get(key)
      if (oldTop === newTop) return
      if (typeof row.animate !== 'function') return

      const isNewRow = oldTop === undefined
      const from = isNewRow
        ? { opacity: 0, transform: `translateY(${newTop + 6}px)` }
        : { opacity: 1, transform: `translateY(${oldTop}px)` }
      const to = { opacity: 1, transform: `translateY(${newTop}px)` }
      const animation = row.animate([from, to], {
        duration: isNewRow ? 220 : 180,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      })
      animation.addEventListener('finish', () => animation.cancel(), { once: true })
    })
  }, [filteredEntries, normalizedFilter, open, rowKeys])

  // 打开面板、切歌或筛选时滚动到当前播放项，长队列不再需要手动找
  useEffect(() => {
    if (!open) return
    if (filteredEntries.length === 0 || currentDisplayIndex < 0) return
    const frame = requestAnimationFrame(() => {
      virtualizer.scrollToIndex(currentDisplayIndex, { align: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [open, currentIndex, currentDisplayIndex, filteredEntries.length, virtualizer])

  useEffect(() => {
    if (!open) {
      setFilterQuery('')
      setMoreOpen(false)
    }
  }, [open])

  // 队列头部「更多」菜单：点击外部关闭
  useEffect(() => {
    if (!moreOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (moreRef.current?.contains(e.target as Node)) return
      setMoreOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [moreOpen])

  interface QueueCapture {
    snapshot: QueueSnapshot
    wasPlaying: boolean
  }

  const captureQueue = useCallback((): QueueCapture => {
    return {
      snapshot: usePlayQueueStore.getState().getQueueSnapshot(),
      wasPlaying: usePlayerStore.getState().isPlaying,
    }
  }, [])

  const restoreCapturedQueue = useCallback(async (captured: QueueCapture) => {
    const snapshot = captured.snapshot
    usePlayQueueStore.getState().restoreQueueSnapshot(snapshot)
    const targetSong =
      snapshot.currentIndex >= 0 ? snapshot.queue[snapshot.currentIndex] : undefined
    if (targetSong) {
      const currentSong = usePlayerStore.getState().currentSong
      if (!currentSong || currentSong.path !== targetSong.path) {
        const restorePromise = usePlayerStore.getState().playSongAtIndex(snapshot.currentIndex)
        if (!captured.wasPlaying) {
          // playSongAtIndex 已同步进入加载态：立即 togglePlay 走加载中暂停意图（S5-21），
          // 后端提交新曲时直接落定 Paused，避免“先出声再 pause”的短暂播放
          await usePlayerStore.getState().togglePlay()
        }
        await restorePromise
      }
    }
    toast.success('已恢复播放队列')
  }, [])

  const showQueueUndo = useCallback(
    (message: string, captured: QueueCapture) => {
      toast.success(message, {
        duration: 5000,
        action: {
          label: '撤销',
          onClick: () => void restoreCapturedQueue(captured),
        },
      })
    },
    [restoreCapturedQueue]
  )

  // 批量清空 / 仅保留当前：先按将被移除的队列下标克隆可见行浮层，再更新 store，
  // 避免多行在同一帧一起消失；面板空态由 .queue-empty-state-in 短淡入接管。
  const spawnQueueRowGhosts = useCallback((shouldRemove: (index: number) => boolean) => {
    const scroller = scrollRef.current
    if (!scroller) return
    scroller.querySelectorAll<HTMLElement>('[data-queue-row-index]').forEach((row) => {
      const index = Number(row.dataset.queueRowIndex)
      if (!Number.isFinite(index) || !shouldRemove(index)) return
      spawnQueueRowGhost(row)
    })
  }, [])

  const handleClearUpcoming = useCallback(() => {
    setMoreOpen(false)
    const captured = captureQueue()
    if (
      captured.snapshot.currentIndex < 0 ||
      captured.snapshot.currentIndex >= captured.snapshot.queue.length - 1
    ) {
      toast('当前已是队列最后一首')
      return
    }
    const current = captured.snapshot.currentIndex
    spawnQueueRowGhosts((index) => index > current)
    const remaining = captured.snapshot.queue.length - current - 1
    usePlayQueueStore.getState().clearUpcoming()
    showQueueUndo(`已清空接下来 ${remaining} 首`, captured)
  }, [captureQueue, showQueueUndo, spawnQueueRowGhosts])

  const handleKeepCurrentOnly = useCallback(() => {
    setMoreOpen(false)
    const captured = captureQueue()
    if (captured.snapshot.currentIndex < 0 || captured.snapshot.queue.length <= 1) return
    const current = captured.snapshot.currentIndex
    spawnQueueRowGhosts((index) => index !== current)
    const removed = captured.snapshot.queue.length - 1
    usePlayQueueStore.getState().keepCurrentOnly()
    showQueueUndo(`已仅保留当前歌曲（移除 ${removed} 首）`, captured)
  }, [captureQueue, showQueueUndo, spawnQueueRowGhosts])

  const handleClearQueue = useCallback(async () => {
    if (
      await confirmDialog({
        title: '清空播放队列？',
        variant: 'danger',
        confirmText: '清空',
      })
    ) {
      const captured = captureQueue()
      spawnQueueRowGhosts(() => true)
      clearQueue()
      showQueueUndo('已清空播放队列', captured)
    }
  }, [captureQueue, clearQueue, showQueueUndo, spawnQueueRowGhosts])

  // 稳定引用，避免破坏 QueueItem 的 memo
  const handleAddToPlaylist = useCallback(
    (song: Song, anchorEl: HTMLElement) =>
      openAddToPlaylist([song.path], anchorFromElement(anchorEl)),
    [openAddToPlaylist]
  )
  const handleContextMenu = useCallback(
    (song: Song, e: React.MouseEvent) =>
      openSongMenu({ songs: [song], x: e.clientX, y: e.clientY }),
    [openSongMenu]
  )
  const handleRemoveFromQueue = useCallback(
    (index: number) => {
      const row = scrollRef.current?.querySelector<HTMLElement>(`[data-queue-row-index="${index}"]`)
      if (row) spawnQueueRowGhost(row)
      removeFromQueue(index)
    },
    [removeFromQueue]
  )

  // 挂到 body：PlayerBar 在主题壳层内带 backdrop-filter，会成为 fixed 包含块，
  // 把队列面板压成底栏高度；用 portal 脱离后恢复整窗右侧浮层。
  return createPortal(
    <AnimatePresence>
      {/* 注意：遮罩与面板必须是两个带独立 key 的 motion 直接子节点。
          AnimatePresence 不接管 Fragment：此前包在 <>…</> 里时退出动画不执行，
          关闭队列后节点永远滞留 DOM（面板关不掉）。 */}
      {open && (
        <motion.div
          key="queue-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 bg-[var(--scrim)] z-40"
          onClick={onClose}
        />
      )}
      {open && (
        <motion.div
          key="queue-panel"
          role="dialog"
          aria-modal="true"
          aria-label="播放队列"
          initial={{ x: '100%', opacity: 0.5 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: '100%', opacity: 0.5, transition: { duration: 0.22, ease: GRAVITY_IN_EASE } }}
          transition={{ duration: 0.42, ease: GRAVITY_EASE }}
          style={{ textShadow: '0 1px 2px rgba(0, 0, 0, 0.55), 0 2px 6px rgba(0, 0, 0, 0.35)' }}
          className="theme-overlay fixed right-2 top-2 bottom-2 w-96 max-w-[calc(100vw-16px)] bg-[var(--surface-1)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.75)] z-50 flex flex-col overflow-hidden"
        >
          {/* 头部 */}
          <div className="flex items-center justify-between px-5 py-4 hairline-b">
            <div className="flex items-center gap-2">
              <ListMusic size={17} style={{ color: primaryColor }} />
              <span className="text-[15px] font-semibold text-white">播放队列</span>
              <span className="text-[11px] text-zinc-500 tabular-nums">{queue.length} 首</span>
            </div>
            <div className="flex items-center gap-1">
              {queue.length > 0 && (
                <QueueMoreMenu
                  open={moreOpen}
                  containerRef={moreRef}
                  onToggle={() => setMoreOpen((v) => !v)}
                  onClearUpcoming={handleClearUpcoming}
                  onKeepCurrentOnly={handleKeepCurrentOnly}
                  disabledClearUpcoming={disabledClearUpcoming}
                  disabledKeepCurrentOnly={disabledKeepCurrentOnly}
                />
              )}
              {queue.length > 0 && <QueueClearButton onClear={handleClearQueue} />}
              <Tooltip label="关闭播放队列 (Esc)" align="right">
                <button
                  onClick={onClose}
                  className="hit-expand [--hit-expand:4px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-2 rounded-full text-zinc-400 hover:text-white"
                  aria-label="关闭"
                >
                  <X size={16} />
                </button>
              </Tooltip>
            </div>
          </div>

          {/* 队列筛选 */}
          {queue.length > 0 && (
            <QueueFilterBar
              value={filterQuery}
              onChange={setFilterQuery}
              onClear={() => setFilterQuery('')}
            />
          )}

          {/* 队列列表：虚拟滚动，不再限制 200 首 */}
          <div
            ref={scrollRef}
            data-testid="queue-scroll"
            className="flex-1 overflow-y-auto overscroll-contain"
          >
            <div key={normalizedFilter} className="queue-list-swap h-full">
              {queue.length === 0 ? (
                <div className="queue-empty-state-in h-full">
                  <QueueEmptyGuide />
                </div>
              ) : filteredEntries.length === 0 ? (
                <div className="queue-empty-state-in h-full">
                  <QueueNoMatchState
                    filterQuery={filterQuery}
                    onClearFilter={() => setFilterQuery('')}
                  />
                </div>
              ) : (
                <div
                  style={{
                    height: `${virtualizer.getTotalSize()}px`,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  {virtualizer.getVirtualItems().map((virtualRow) => {
                    const entry = filteredEntries[virtualRow.index]
                    if (!entry) return null
                    const { song, index } = entry
                    const rowKey = rowKeys[virtualRow.index] ?? `${song.path}-${index}`
                    return (
                      <div
                        key={rowKey}
                        data-index={index}
                        data-queue-row-index={index}
                        data-queue-row-key={rowKey}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: virtualRow.size,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                        className="px-2 py-1"
                      >
                        <QueueItem
                          song={song}
                          index={index}
                          isCurrent={index === currentIndex}
                          primaryColor={primaryColor}
                          onPlay={playSongAtIndex}
                          onRemove={handleRemoveFromQueue}
                          onAddToPlaylist={handleAddToPlaylist}
                          onContextMenu={handleContextMenu}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}

// H1 修复：memo 包裹，配合 PlayerBar 稳定的 onClose 引用避免不必要重渲染
export default memo(QueuePanel)
