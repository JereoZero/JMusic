import { APP_CONFIG } from '../../config'
import { cn } from '../../utils/cn'
import { getSongListGridColumns, type SongListColumnConfig } from '../songListColumns'

const SKELETON_ROWS = 12

// 加载骨架屏：首屏 IPC 拉取歌曲期间避免闪现“暂无歌曲”。
// 用与真实行完全相同的网格（列宽 + mx-2 + song-item 内边距），加载完成时内容不会横向跳动。
export function SongListSkeleton({
  showHeader,
  columnConfig,
}: {
  showHeader?: boolean
  columnConfig: SongListColumnConfig
}) {
  return (
    <div className="h-full flex flex-col overflow-hidden">
      {showHeader && <div className="h-10 border-b border-[color:var(--hairline)] flex-shrink-0" />}
      <div className="flex-1 overflow-y-auto">
        {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
          <div
            key={i}
            className="song-item grid items-center mx-2"
            style={{
              height: APP_CONFIG.ui.songItemHeight,
              gridTemplateColumns: getSongListGridColumns(columnConfig),
              gap: '16px',
            }}
          >
            <div className="flex justify-center">
              <div className="skeleton w-4 h-3 rounded flex-shrink-0" />
            </div>
            <div className="flex items-center gap-3 min-w-0">
              <div className="skeleton w-10 h-10 rounded-[12px] flex-shrink-0" />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="skeleton h-3 w-2/5 rounded" />
                <div className="skeleton h-3 w-1/4 rounded" />
              </div>
            </div>
            <div className="hidden md:block">
              <div className="skeleton h-3 w-2/3 rounded" />
            </div>
            {columnConfig.showPlayCount && (
              <div className="flex justify-center">
                <div className="skeleton w-8 h-3 rounded" />
              </div>
            )}
            {columnConfig.showAddToPlaylist && <div />}
            {columnConfig.showLike && <div />}
            {columnConfig.showHide && <div />}
            {columnConfig.showRemove && <div />}
            <div className="flex justify-center">
              <div className="skeleton w-8 h-3 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ClockIcon({ size }: { size: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10"></circle>
      <polyline points="12 6 12 12 16 14"></polyline>
    </svg>
  )
}

export function SortButton({
  children,
  onClick,
  disabled,
  className,
  ariaLabel,
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  className?: string
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      className={cn(
        'flex items-center gap-1.5 text-left transition-colors duration-200 gravity-press-soft',
        'hover:text-zinc-300',
        disabled && 'cursor-default opacity-50',
        className
      )}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}
