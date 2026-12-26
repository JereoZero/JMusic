import type { RefObject } from 'react'
import { ListMusic, Play, X } from 'lucide-react'
import type { Song } from '../../types'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import { MINI_QUEUE_GAP, MINI_QUEUE_PANEL_HEIGHT } from '../../utils/miniWindowGeometry'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'

interface MiniQueuePanelProps {
  queue: Song[]
  queueIndex: number
  currentSong: Song | null
  primaryColor: string
  macWindowInactive: boolean
  listRef: RefObject<HTMLDivElement | null>
  onPlayIndex: (index: number) => void
}

export default function MiniQueuePanel({
  queue,
  queueIndex,
  currentSong,
  primaryColor,
  macWindowInactive,
  listRef: queueListRef,
  onPlayIndex: playSongAtIndex,
}: MiniQueuePanelProps) {
  return (
    <div
      data-no-drag
      data-mini-queue-panel
      className="theme-overlay flex w-full flex-shrink-0 flex-col overflow-hidden rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)]"
      style={{
        height: MINI_QUEUE_PANEL_HEIGHT,
        marginTop: MINI_QUEUE_GAP,
        textShadow: '0 1px 2px rgba(0, 0, 0, 0.55), 0 2px 6px rgba(0, 0, 0, 0.35)',
      }}
    >
      <div className="flex h-9 flex-shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-white/85">
          <ListMusic size={13} className="flex-shrink-0 text-white/60" />
          <span className="truncate">正在播放列表</span>
          <span className="flex-shrink-0 text-[10px] font-medium tabular-nums text-white/58">
            {queue.length} 首
          </span>
        </div>
        <Tooltip label="隐藏正在播放列表" side="top" align="right" disabled={macWindowInactive}>
          <button
            type="button"
            data-no-drag
            onClick={() => useMiniQueueStore.getState().setOpen(false)}
            aria-label="隐藏正在播放列表"
            className="hit-expand [--hit-expand:4px] flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <X size={13} />
          </button>
        </Tooltip>
      </div>
      <div
        ref={queueListRef}
        role="list"
        aria-label="正在播放列表"
        data-mini-queue-list
        className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2"
      >
        {queue.length === 0 ? (
          <p className="px-2 py-5 text-center text-[11px] text-white/62">播放队列为空</p>
        ) : (
          queue.map((song, index) => {
            const active =
              index === queueIndex || (queueIndex < 0 && song.path === currentSong?.path)
            return (
              <button
                key={`${song.path}-${index}`}
                type="button"
                role="listitem"
                data-no-drag
                data-queue-current={active ? 'true' : undefined}
                onClick={() => void playSongAtIndex(index)}
                aria-current={active ? 'true' : undefined}
                className={cn(
                  'flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
                  active ? 'text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
                )}
                style={
                  active
                    ? {
                        backgroundColor:
                          'color-mix(in srgb, var(--primary-color) 20%, rgba(255,255,255,0.10))',
                      }
                    : undefined
                }
              >
                <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-[10px] font-semibold tabular-nums text-white/58">
                  {active ? (
                    <Play
                      size={9}
                      fill="currentColor"
                      style={{ color: primaryColor }}
                      aria-hidden="true"
                    />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block truncate text-[11.5px] leading-tight',
                      active ? 'font-semibold text-white' : 'font-medium text-white/78'
                    )}
                  >
                    {song.title}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] leading-tight text-white/58">
                    {song.artist || '未知歌手'}
                  </span>
                </span>
                {active && (
                  <span
                    className="flex-shrink-0 text-[9px] font-bold tracking-[0.08em]"
                    style={{ color: primaryColor }}
                  >
                    播放中
                  </span>
                )}
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
