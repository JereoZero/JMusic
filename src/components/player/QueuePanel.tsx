import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
    const remaining = captured.snapshot.queue.length - captured.snapshot.currentIndex - 1
    usePlayQueueStore.getState().clearUpcoming()
    showQueueUndo(`已清空接下来 ${remaining} 首`, captured)
  }, [captureQueue, showQueueUndo])

  const handleKeepCurrentOnly = useCallback(() => {
    setMoreOpen(false)
    const captured = captureQueue()
    if (captured.snapshot.currentIndex < 0 || captured.snapshot.queue.length <= 1) return
    const removed = captured.snapshot.queue.length - 1
    usePlayQueueStore.getState().keepCurrentOnly()
    showQueueUndo(`已仅保留当前歌曲（移除 ${removed} 首）`, captured)
  }, [captureQueue, showQueueUndo])

  const handleClearQueue = useCallback(async () => {
    if (
      await confirmDialog({
        title: '清空播放队列？',
        variant: 'danger',
        confirmText: '清空',
      })
    ) {
      const captured = captureQueue()
      clearQueue()
      showQueueUndo('已清空播放队列', captured)
    }
  }, [captureQueue, clearQueue, showQueueUndo])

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
            {queue.length === 0 ? (
              <QueueEmptyGuide />
            ) : filteredEntries.length === 0 ? (
              <QueueNoMatchState
                filterQuery={filterQuery}
                onClearFilter={() => setFilterQuery('')}
              />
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
                  return (
                    <div
                      key={`${song.path}-${index}`}
                      data-index={index}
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
                        onRemove={removeFromQueue}
                        onAddToPlaylist={handleAddToPlaylist}
                        onContextMenu={handleContextMenu}
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}

// H1 修复：memo 包裹，配合 PlayerBar 稳定的 onClose 引用避免不必要重渲染
export default memo(QueuePanel)
