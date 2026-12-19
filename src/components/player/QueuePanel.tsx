import { memo, useCallback, useMemo } from 'react'
import { useShallow } from 'zustand/shallow'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Trash2, ListMusic, Play, Plus } from 'lucide-react'
import type { Song } from '../../types'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useThemeStore, selectPrimaryColor } from '../../stores/themeStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { anchorFromElement } from '../../utils/anchor'
import { confirmDialog } from '../../stores/dialogStore'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../../utils/motion'

interface QueuePanelProps {
  open: boolean
  onClose: () => void
}

interface QueueItemProps {
  song: Song
  index: number
  isCurrent: boolean
  primaryColor: string
  onPlay: (index: number) => void
  onRemove: (index: number) => void
  onAddToPlaylist: (song: Song, anchorEl: HTMLElement) => void
  onContextMenu: (song: Song, e: React.MouseEvent) => void
}

// H5 修复：抽 QueueItem 组件并 memo，避免 200 项列表全量重渲染
const QueueItem = memo(function QueueItem({
  song,
  index,
  isCurrent,
  primaryColor,
  onPlay,
  onRemove,
  onAddToPlaylist,
  onContextMenu,
}: QueueItemProps) {
  return (
    <div
      onClick={() => onPlay(index)}
      onContextMenu={(e) => {
        e.preventDefault()
        onContextMenu(song, e)
      }}
      className={cn(
        'm3-state group mx-2 my-0.5 flex items-center gap-3 px-3 py-2.5 cursor-pointer rounded-[16px]',
        isCurrent ? 'text-white' : 'hover:text-white'
      )}
      style={isCurrent ? { backgroundColor: 'var(--primary-container)' } : undefined}
    >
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

  const { queue, removeFromQueue, clearQueue } = usePlayQueueStore(
    useShallow((s) => ({
      queue: s.queue,
      removeFromQueue: s.removeFromQueue,
      clearQueue: s.clearQueue,
    }))
  )
  const playSongAtIndex = usePlayerStore((s) => s.playSongAtIndex)
  const currentSongPath = usePlayerStore((s) => s.currentSong?.path)
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const openSongMenu = useSongMenuStore((s) => s.open)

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

  // 当前面板中需要展示的歌曲（最多 200 首，避免大队列卡顿）
  const displayQueue = useMemo(() => queue.slice(0, 200), [queue])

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
          className="fixed inset-0 bg-black/50 z-40"
          onClick={onClose}
        />
      )}
      {open && (
        <motion.div
          key="queue-panel"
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
                        clearQueue()
                      }
                    }}
                    className="m3-state gravity-press p-2 rounded-full text-zinc-400 hover:text-red-400"
                    aria-label="清空队列"
                  >
                    <Trash2 size={16} />
                  </button>
                </Tooltip>
              )}
              <Tooltip label="关闭播放队列" align="right">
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

          {/* 队列列表 */}
          <div className="flex-1 overflow-y-auto">
            {displayQueue.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full">
                <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-2)] flex items-center justify-center text-zinc-500 mb-4">
                  <ListMusic size={22} />
                </div>
                <p className="text-[13px] font-medium text-zinc-300">队列为空</p>
                <p className="text-[11px] mt-1 text-zinc-600">点击歌曲将自动加入队列</p>
              </div>
            ) : (
              displayQueue.map((song, index) => (
                <QueueItem
                  key={`${song.path}-${index}`}
                  song={song}
                  index={index}
                  isCurrent={song.path === currentSongPath}
                  primaryColor={primaryColor}
                  onPlay={playSongAtIndex}
                  onRemove={removeFromQueue}
                  onAddToPlaylist={handleAddToPlaylist}
                  onContextMenu={handleContextMenu}
                />
              ))
            )}
            {queue.length > 200 && (
              <div className="px-4 py-2 text-center text-[11px] text-zinc-600">
                仅显示前 200 首，共 {queue.length} 首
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
