import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useShallow } from 'zustand/shallow'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X,
  Trash2,
  ListMusic,
  Play,
  Plus,
  GripVertical,
  MoreHorizontal,
  Search,
  CornerDownRight,
} from 'lucide-react'
import type { Song } from '../../types'
import { usePlayQueueStore, type QueueSnapshot } from '../../stores/playQueueStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useThemeStore, selectPrimaryColor } from '../../stores/themeStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { anchorFromElement } from '../../utils/anchor'
import { confirmDialog } from '../../stores/dialogStore'
import { useEscapeLayer } from '../../hooks/useEscapeLayer'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../../utils/motion'
import { toast } from 'sonner'
import { endSongDrag, hasSongDrag, resolveDraggedSongs } from '../../utils/songDrag'

interface QueuePanelProps {
  open: boolean
  onClose: () => void
}

interface QueueItemProps {
  song: Song
  index: number
  isCurrent: boolean
  isDragOver: boolean
  primaryColor: string
  onPlay: (index: number) => void
  onRemove: (index: number) => void
  onAddToPlaylist: (song: Song, anchorEl: HTMLElement) => void
  onContextMenu: (song: Song, e: React.MouseEvent) => void
  onDragStart: (index: number) => void
  onDragOver: (e: React.DragEvent, index: number) => void
  onDrop: (e: React.DragEvent, index: number) => void
  onDragEnd: () => void
  /** 搜索筛选时禁用拖拽排序，避免映射索引歧义 */
  reorderDisabled?: boolean
}

const QUEUE_ROW_HEIGHT = 62

// 抽 QueueItem 组件并 memo；虚拟列表只渲染可视区，避免大队列全量重渲染
const QueueItem = memo(function QueueItem({
  song,
  index,
  isCurrent,
  isDragOver,
  primaryColor,
  onPlay,
  onRemove,
  onAddToPlaylist,
  onContextMenu,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  reorderDisabled = false,
}: QueueItemProps) {
  return (
    <div
      onClick={() => onPlay(index)}
      onContextMenu={(e) => {
        e.preventDefault()
        onContextMenu(song, e)
      }}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={(e) => onDrop(e, index)}
      className={cn(
        'm3-state group h-full w-full flex items-center gap-3 px-3 cursor-pointer rounded-[16px]',
        isDragOver && 'ring-1 ring-white/30',
        isCurrent ? 'text-white' : 'hover:text-white'
      )}
      style={isCurrent ? { backgroundColor: 'var(--primary-container)' } : undefined}
    >
      {/* 拖动排序手柄 */}
      <span
        draggable={!reorderDisabled}
        onDragStart={(e) => {
          if (reorderDisabled) return
          e.stopPropagation()
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', String(index))
          onDragStart(index)
        }}
        onDragEnd={onDragEnd}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'flex-shrink-0 text-zinc-600 hover:text-zinc-300',
          reorderDisabled ? 'opacity-30 cursor-default' : 'cursor-grab active:cursor-grabbing'
        )}
        title={reorderDisabled ? '清空筛选后可拖动排序' : '拖动调整顺序'}
        aria-label="拖动调整顺序"
      >
        <GripVertical size={14} />
      </span>

      {/* 序号/播放图标 */}
      <div className="w-5 flex-shrink-0 flex items-center justify-center">
        {isCurrent ? (
          <Play size={14} fill={primaryColor} style={{ color: primaryColor }} />
        ) : (
          <span className="text-xs text-zinc-600 group-hover:hidden tabular-nums">{index + 1}</span>
        )}
        {!isCurrent && <Play size={12} className="hidden group-hover:block text-zinc-400" />}
      </div>

      {/* 歌曲信息 */}
      <div className="min-w-0 flex-1">
        <p
          className={cn('text-[13px] truncate', isCurrent ? 'font-semibold' : 'text-zinc-300')}
          style={isCurrent ? { color: primaryColor } : undefined}
        >
          {song.title}
        </p>
        <p className="text-[11px] text-zinc-500 truncate mt-0.5">{song.artist}</p>
      </div>

      {/* 加入歌单（悬停/聚焦时出现） */}
      <Tooltip label="加入歌单" align="right">
        <button
          onClick={(e) => {
            e.stopPropagation()
            onAddToPlaylist(song, e.currentTarget as HTMLElement)
          }}
          className="m3-state gravity-press p-1.5 rounded-full text-zinc-500 hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 flex-shrink-0"
          aria-label={`把「${song.title}」加入歌单`}
        >
          <Plus size={14} />
        </button>
      </Tooltip>

      {/* 删除按钮 */}
      <Tooltip label="从队列移除" align="right">
        <button
          onClick={(e) => {
            e.stopPropagation()
            onRemove(index)
          }}
          className="m3-state gravity-press p-1.5 rounded-full text-zinc-500 hover:text-red-400 flex-shrink-0"
          aria-label="从队列移除"
        >
          <X size={14} />
        </button>
      </Tooltip>
    </div>
  )
})

function QueuePanel({ open, onClose }: QueuePanelProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)

  const { queue, currentIndex, removeFromQueue, clearQueue, moveInQueue } = usePlayQueueStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      removeFromQueue: s.removeFromQueue,
      clearQueue: s.clearQueue,
      moveInQueue: s.moveInQueue,
    }))
  )
  const playSongAtIndex = usePlayerStore((s) => s.playSongAtIndex)
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const openSongMenu = useSongMenuStore((s) => s.open)

  const scrollRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const [filterQuery, setFilterQuery] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  const [listDragOver, setListDragOver] = useState(false)
  const [nextDragOver, setNextDragOver] = useState(false)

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
      setDragIndex(null)
      setDragOverIndex(null)
      setFilterQuery('')
      setMoreOpen(false)
      setListDragOver(false)
      setNextDragOver(false)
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
        await usePlayerStore.getState().playSongAtIndex(snapshot.currentIndex)
        if (!captured.wasPlaying) {
          await usePlayerStore.getState().pause()
        }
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

  const handleSongDragOver = useCallback((e: React.DragEvent, zone: 'list' | 'next') => {
    if (!hasSongDrag(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    if (zone === 'next') setNextDragOver(true)
    else setListDragOver(true)
  }, [])

  const handleSongsDrop = useCallback((e: React.DragEvent, zone: 'list' | 'next') => {
    if (!hasSongDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    const songs = resolveDraggedSongs(e, useLibraryStore.getState().songs)
    setNextDragOver(false)
    setListDragOver(false)
    endSongDrag()
    if (songs.length === 0) return
    if (zone === 'next') {
      usePlayQueueStore.getState().addBatchToQueueNext(songs)
      toast.success(
        songs.length === 1
          ? `「${songs[0].title}」将在下一首播放`
          : `已将 ${songs.length} 首歌曲设为下一首播放`
      )
    } else {
      usePlayQueueStore.getState().addBatchToQueue(songs)
      toast.success(
        songs.length === 1
          ? `已将「${songs[0].title}」加入队列`
          : `已将 ${songs.length} 首歌曲加入队列`
      )
    }
  }, [])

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
  const handleDragStart = useCallback((index: number) => {
    setDragIndex(index)
  }, [])
  const handleDragOver = useCallback(
    (e: React.DragEvent, index: number) => {
      if (dragIndex === null) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDragOverIndex((prev) => (prev === index ? prev : index))
    },
    [dragIndex]
  )
  const handleDrop = useCallback(
    (e: React.DragEvent, index: number) => {
      if (dragIndex === null) return
      e.preventDefault()
      if (dragIndex !== index) {
        moveInQueue(dragIndex, index)
      }
      setDragIndex(null)
      setDragOverIndex(null)
    },
    [dragIndex, moveInQueue]
  )
  const handleDragEnd = useCallback(() => {
    setDragIndex(null)
    setDragOverIndex(null)
  }, [])

  return (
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
          className="fixed right-2 top-2 bottom-2 w-96 max-w-[calc(100vw-16px)] bg-[var(--surface-1)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.75)] z-50 flex flex-col overflow-hidden"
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
                <div ref={moreRef} className="relative">
                  <Tooltip label="更多队列操作" align="right">
                    <button
                      type="button"
                      onClick={() => setMoreOpen((v) => !v)}
                      aria-label="更多队列操作"
                      aria-haspopup="menu"
                      aria-expanded={moreOpen}
                      className="m3-state gravity-press p-2 rounded-full text-zinc-400 hover:text-white"
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  </Tooltip>
                  {moreOpen && (
                    <div
                      role="menu"
                      aria-label="队列操作"
                      className="absolute right-0 top-[calc(100%+6px)] z-30 w-48 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        disabled={currentIndex < 0 || currentIndex >= queue.length - 1}
                        onClick={handleClearUpcoming}
                        className="m3-state w-full flex items-center h-9 px-3 rounded-full text-[13px] text-left text-zinc-200 hover:text-white disabled:opacity-35 disabled:pointer-events-none"
                      >
                        清空接下来
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={currentIndex < 0 || queue.length <= 1}
                        onClick={handleKeepCurrentOnly}
                        className="m3-state w-full flex items-center h-9 px-3 rounded-full text-[13px] text-left text-zinc-200 hover:text-white disabled:opacity-35 disabled:pointer-events-none"
                      >
                        仅保留当前播放
                      </button>
                    </div>
                  )}
                </div>
              )}
              {queue.length > 0 && (
                <Tooltip label="清空队列" align="right">
                  <button
                    onClick={async () => {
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
                    }}
                    className="m3-state gravity-press p-2 rounded-full text-zinc-400 hover:text-red-400"
                    aria-label="清空队列"
                  >
                    <Trash2 size={16} />
                  </button>
                </Tooltip>
              )}
              <Tooltip label="关闭播放队列 (Esc)" align="right">
                <button
                  onClick={onClose}
                  className="m3-state gravity-press p-2 rounded-full text-zinc-400 hover:text-white"
                  aria-label="关闭"
                >
                  <X size={16} />
                </button>
              </Tooltip>
            </div>
          </div>

          {/* 队列筛选 */}
          {queue.length > 0 && (
            <div className="px-4 pt-3">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none"
                />
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="筛选队列中的歌曲"
                  aria-label="筛选播放队列"
                  className="w-full h-9 pl-9 pr-8 rounded-full bg-white/[0.05] border border-[color:var(--hairline)] text-[12px] text-zinc-200 placeholder:text-zinc-600 outline-none focus:border-white/25"
                />
                {filterQuery && (
                  <button
                    type="button"
                    onClick={() => setFilterQuery('')}
                    aria-label="清空队列筛选"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-500 hover:text-white"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 歌曲拖入：下一首播放 */}
          <div
            onDragOver={(e) => handleSongDragOver(e, 'next')}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setNextDragOver(false)
              }
            }}
            onDrop={(e) => handleSongsDrop(e, 'next')}
            className={cn(
              'mx-4 mt-3 flex items-center gap-2 px-3 h-9 rounded-[12px] border border-dashed text-[11px] transition-colors',
              nextDragOver
                ? 'border-white/50 bg-white/10 text-white'
                : 'border-[color:var(--hairline)] text-zinc-500'
            )}
          >
            <CornerDownRight size={13} className="flex-shrink-0" />
            <span>拖歌曲到这里：下一首播放（拖到下方列表则加入队列末尾）</span>
          </div>

          {/* 队列列表：虚拟滚动，不再限制 200 首 */}
          <div
            ref={scrollRef}
            data-testid="queue-scroll"
            onDragOver={(e) => handleSongDragOver(e, 'list')}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setListDragOver(false)
              }
            }}
            onDrop={(e) => handleSongsDrop(e, 'list')}
            className={cn(
              'flex-1 overflow-y-auto overscroll-contain',
              listDragOver && 'ring-2 ring-inset ring-white/25'
            )}
          >
            {queue.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full">
                <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-2)] flex items-center justify-center text-zinc-500 mb-4">
                  <ListMusic size={22} />
                </div>
                <p className="text-[13px] font-medium text-zinc-300">队列为空</p>
                <p className="text-[11px] mt-1 text-zinc-600 text-center px-6">
                  右键歌曲选择「加入播放队列」或「下一首播放」
                </p>
                <p className="text-[11px] mt-1 text-zinc-600 text-center px-6">
                  也可以把歌曲拖进来，或拖到上方「下一首播放」区域
                </p>
              </div>
            ) : filteredEntries.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full px-6 text-center">
                <p className="text-[13px] font-medium text-zinc-300">没有匹配的队列歌曲</p>
                <p className="text-[11px] mt-1 text-zinc-600">
                  未找到包含「{filterQuery.trim()}」的歌曲
                </p>
                <button
                  type="button"
                  onClick={() => setFilterQuery('')}
                  className="m3-state mt-3 px-4 h-8 rounded-full text-[12px] bg-white/[0.06] text-zinc-200 hover:text-white"
                >
                  清空筛选
                </button>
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
                        isDragOver={
                          dragIndex !== null && dragOverIndex === index && dragIndex !== index
                        }
                        primaryColor={primaryColor}
                        onPlay={playSongAtIndex}
                        onRemove={removeFromQueue}
                        onAddToPlaylist={handleAddToPlaylist}
                        onContextMenu={handleContextMenu}
                        onDragStart={handleDragStart}
                        onDragOver={handleDragOver}
                        onDrop={handleDrop}
                        onDragEnd={handleDragEnd}
                        reorderDisabled={Boolean(normalizedFilter)}
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// H1 修复：memo 包裹，配合 PlayerBar 稳定的 onClose 引用避免不必要重渲染
export default memo(QueuePanel)
