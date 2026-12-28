import { memo } from 'react'
import { Play, Plus, X } from 'lucide-react'
import type { Song } from '../../types'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'

export interface QueueItemProps {
  song: Song
  index: number
  isCurrent: boolean
  primaryColor: string
  onPlay: (index: number) => void
  onRemove: (index: number) => void
  onAddToPlaylist: (song: Song, anchorEl: HTMLElement) => void
  onContextMenu: (song: Song, e: React.MouseEvent) => void
}

/** 队列行高（px）：供虚拟滚动 estimateSize 使用 */
export const QUEUE_ROW_HEIGHT = 62

// 抽 QueueItem 组件并 memo；虚拟列表只渲染可视区，避免大队列全量重渲染
export const QueueItem = memo(function QueueItem({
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
      data-context-hint
      onContextMenu={(e) => {
        e.preventDefault()
        onContextMenu(song, e)
      }}
      className={cn(
        'm3-state group h-full w-full flex items-center gap-3 px-3 cursor-pointer rounded-[16px]',
        isCurrent ? 'text-white' : 'hover:text-white'
      )}
      style={isCurrent ? { backgroundColor: 'var(--primary-container)' } : undefined}
    >
      {/* 序号/播放图标 */}
      <div className="w-5 shrink-0 flex items-center justify-center">
        {isCurrent ? (
          <div className="flex items-center justify-center gap-0.5" aria-hidden="true">
            <div className="eq-bar" style={{ backgroundColor: primaryColor }} />
            <div className="eq-bar eq-bar-delay-1" style={{ backgroundColor: primaryColor }} />
            <div className="eq-bar eq-bar-delay-2" style={{ backgroundColor: primaryColor }} />
          </div>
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
          className="hit-expand [--hit-expand:4px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-1.5 rounded-full text-zinc-500 hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 shrink-0"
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
          className="hit-expand [--hit-expand:4px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-1.5 rounded-full text-zinc-500 hover:text-red-400 shrink-0"
          aria-label="从队列移除"
        >
          <X size={14} />
        </button>
      </Tooltip>
    </div>
  )
})

export default QueueItem
