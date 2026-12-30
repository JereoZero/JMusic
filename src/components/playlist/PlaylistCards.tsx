import { memo } from 'react'
import { createPortal } from 'react-dom'
import { Plus } from 'lucide-react'
import { cn } from '../../utils/cn'
import OneShotEntranceDiv from '../OneShotEntranceDiv'
import type { PlaylistSummary } from '../../types'
import { PlaylistCoverArt } from './PlaylistCovers'

interface PlaylistCardProps {
  playlist: PlaylistSummary
  isLocateTarget?: boolean
  /** 高亮动画变体：连续定位同一卡片时在 A/B 动画间切换以重启脉冲 */
  locatePulseAlt?: boolean
  preload?: boolean
  onOpen: (playlist: PlaylistSummary) => void
  onContextMenu: (playlist: PlaylistSummary, x: number, y: number) => void
  reorderEnabled?: boolean
  /** 正在拖动排序：所有卡片暂停 hover / 指针交互，由网格的预览 transform 负责让位 */
  dragActive?: boolean
  /** 拖动中的源卡片：在原位显示虚线占位框（实际位置由网格的预览 transform 平滑移动） */
  isPlaceholder?: boolean
  onReorderPointerDown?: (playlist: PlaylistSummary, e: React.PointerEvent<HTMLElement>) => void
}

const PlaylistCard = memo(function PlaylistCard({
  playlist,
  isLocateTarget = false,
  locatePulseAlt = false,
  preload = false,
  onOpen,
  onContextMenu,
  reorderEnabled = false,
  dragActive = false,
  isPlaceholder = false,
  onReorderPointerDown,
}: PlaylistCardProps) {
  return (
    <div
      className={cn(
        'group relative rounded-[16px] transition-[opacity,transform] duration-150 ease-out',
        reorderEnabled && 'touch-none',
        (dragActive || isPlaceholder) && 'pointer-events-none',
        isLocateTarget && cn('song-locate-pulse', locatePulseAlt && 'song-locate-pulse-alt')
      )}
      data-playlist-id={playlist.id}
      data-motion-card={isPlaceholder ? undefined : ''}
      data-motion-key={isPlaceholder ? undefined : `playlist:${playlist.id}`}
      data-playlist-dragging={isPlaceholder ? 'true' : undefined}
      data-context-hint
      onPointerDown={reorderEnabled ? (e) => onReorderPointerDown?.(playlist, e) : undefined}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onContextMenu(playlist, e.clientX, e.clientY)
      }}
    >
      <div className="card-press-scale">
        <div className="relative">
          {isPlaceholder ? (
            <div className="aspect-square w-full rounded-[16px] border-2 border-dashed border-white/25 bg-white/[0.04]" />
          ) : (
            <>
              <PlaylistCoverArt
                coverPath={playlist.cover_path}
                preload={preload}
                className={cn(
                  'aspect-square w-full rounded-[16px]',
                  'border border-[color:var(--hairline)] shadow-[0_12px_28px_-18px_rgba(0,0,0,0.85)]',
                  'dock-hover-group-scale grid-neighbor-cover [--dock-hover-scale:1.05] [--dock-press-scale:0.98]',
                  'group-hover:border-white/15 group-hover:shadow-[0_20px_40px_-18px_rgba(0,0,0,0.8)]'
                )}
              />

              {/* 与专辑卡保持一致的悬停反馈：只放大封面，不叠播放按钮
                  （右下角那个圆形播放 FAB 会盖住封面一角，想播放整张歌单进详情用「播放全部」） */}
            </>
          )}
        </div>

        <div className={cn('mt-2.5 px-2 pb-1.5', isPlaceholder && 'opacity-0')}>
          <p
            className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words min-h-[36px]"
            title={playlist.name}
          >
            {playlist.name}
          </p>
          <p className="text-[11px] text-zinc-500 truncate mt-1 tabular-nums">
            {playlist.song_count} 首
          </p>
        </div>
      </div>

      {/* 整卡点击打开歌单详情 */}
      {!isPlaceholder && (
        <button
          type="button"
          onClick={() => onOpen(playlist)}
          className={cn(
            'absolute inset-0 z-0 rounded-[16px] focus-visible:outline-2 focus-visible:outline-offset-2',
            reorderEnabled ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
          )}
          aria-label={`查看歌单 ${playlist.name}`}
        />
      )}
    </div>
  )
})

/** 歌单网格末尾的「新建歌单」占位卡：虚线画出一个封面位置，中间放加号，点击打开新建对话框 */
const PlaylistCreatePlaceholder = memo(function PlaylistCreatePlaceholder({
  onCreate,
}: {
  onCreate: () => void
}) {
  return (
    <div className="group">
      <button
        type="button"
        onClick={onCreate}
        aria-label="新建歌单"
        className={cn(
          'relative flex aspect-square w-full items-center justify-center rounded-[16px]',
          'border-2 border-dashed border-white/20 bg-white/[0.025] text-zinc-500',
          'dock-hover-scale [--dock-hover-scale:1.03] [--dock-press-scale:0.98]',
          'hover:border-white/40 hover:bg-white/[0.06] hover:text-white',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/50'
        )}
      >
        <span className="dock-hover-group-scale [--dock-hover-scale:1.04] flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/[0.05]">
          <Plus size={22} strokeWidth={1.8} />
        </span>
      </button>
      <div className="mt-2.5">
        <p className="text-[13px] font-medium text-zinc-500 leading-snug line-clamp-2 break-words min-h-[36px] transition-colors duration-200 group-hover:text-zinc-300">
          新建歌单
        </p>
      </div>
    </div>
  )
})

interface PlaylistDragPreviewProps {
  playlist: PlaylistSummary
  width: number
  left: number
  top: number
  ghostRef: React.RefObject<HTMLDivElement | null>
}

/** 手机 App 式「拿起来」的悬浮预览卡：fixed 跟随指针，由 pointermove 直接改 transform，不触发 React 重渲染 */
const PlaylistDragPreview = memo(function PlaylistDragPreview({
  playlist,
  width,
  left,
  top,
  ghostRef,
}: PlaylistDragPreviewProps) {
  return createPortal(
    <div
      ref={ghostRef}
      data-playlist-drag-ghost
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 z-[120]"
      style={{
        width,
        transform: `translate3d(${left}px, ${top}px, 0)`,
      }}
    >
      <div className="playlist-drag-lift origin-center will-change-transform">
        <PlaylistCoverArt
          coverPath={playlist.cover_path}
          eager
          className="aspect-square w-full rounded-[16px] border border-white/25 shadow-[0_28px_64px_-18px_rgba(0,0,0,0.92)]"
        />
        <div className="mt-2.5 px-0.5">
          <p className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words min-h-[36px]">
            {playlist.name}
          </p>
          <p className="text-[11px] text-zinc-400 truncate mt-1 tabular-nums">
            {playlist.song_count} 首
          </p>
        </div>
      </div>
    </div>,
    document.body
  )
})

function PlaylistsEmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string
  description: string
  icon: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <OneShotEntranceDiv className="flex-1 flex flex-col items-center justify-center px-6 text-center">
      <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] flex items-center justify-center text-zinc-500 mb-5">
        {icon}
      </div>
      <p className="text-[15px] font-medium text-zinc-300">{title}</p>
      {description && <p className="text-[12px] text-zinc-600 mt-1.5">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </OneShotEntranceDiv>
  )
}

export { PlaylistCard, PlaylistCreatePlaceholder, PlaylistDragPreview, PlaylistsEmptyState }
export type { PlaylistCardProps }
