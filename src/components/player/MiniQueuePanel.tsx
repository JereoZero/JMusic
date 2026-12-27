import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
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

interface QueueScrollMetrics {
  scrollTop: number
  contentHeight: number
  viewportHeight: number
}

interface QueueThumbGeometry {
  top: number
  height: number
}

/** 滚动条停止滚动后多久淡出（与 macOS 原生 Mini 的 0.85s 一致） */
export const MINI_QUEUE_SCROLLBAR_HIDE_DELAY_MS = 850

const EMPTY_SCROLL_METRICS: QueueScrollMetrics = {
  scrollTop: 0,
  contentHeight: 0,
  viewportHeight: 0,
}

function readQueueScrollMetrics(el: HTMLDivElement | null): QueueScrollMetrics {
  if (!el) return EMPTY_SCROLL_METRICS
  return {
    scrollTop: el.scrollTop,
    contentHeight: el.scrollHeight,
    viewportHeight: el.clientHeight,
  }
}

function computeThumbGeometry(metrics: QueueScrollMetrics): QueueThumbGeometry {
  if (metrics.contentHeight <= metrics.viewportHeight + 1) {
    return { top: 0, height: 0 }
  }
  const trackHeight = Math.max(0, metrics.viewportHeight - 16)
  const thumbHeight =
    trackHeight > 0
      ? Math.max(
          28,
          Math.min(trackHeight, (metrics.viewportHeight / metrics.contentHeight) * trackHeight)
        )
      : 0
  const scrollRange = Math.max(1, metrics.contentHeight - metrics.viewportHeight)
  const thumbTop =
    trackHeight > thumbHeight
      ? Math.min(
          trackHeight - thumbHeight,
          Math.max(0, (metrics.scrollTop / scrollRange) * (trackHeight - thumbHeight))
        )
      : 0
  return { top: thumbTop, height: thumbHeight }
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
  const [canScroll, setCanScroll] = useState(false)
  const [scrollbarVisible, setScrollbarVisible] = useState(false)
  const canScrollRef = useRef(false)
  const visibleRef = useRef(false)
  const thumbRef = useRef<HTMLDivElement>(null)
  const thumbGeometryRef = useRef<QueueThumbGeometry>({ top: 0, height: 0 })
  const hideTimerRef = useRef<number | null>(null)

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }, [])

  const applyThumbGeometry = useCallback((metrics: QueueScrollMetrics) => {
    const geometry = computeThumbGeometry(metrics)
    thumbGeometryRef.current = geometry
    const thumb = thumbRef.current
    if (thumb) {
      thumb.style.top = `${geometry.top}px`
      thumb.style.height = `${geometry.height}px`
    }
  }, [])

  const hideScrollbar = useCallback(() => {
    visibleRef.current = false
    setScrollbarVisible(false)
  }, [])

  const syncScrolledState = useCallback(
    (metrics: QueueScrollMetrics) => {
      const overflow = metrics.contentHeight > metrics.viewportHeight + 1
      if (canScrollRef.current !== overflow) {
        canScrollRef.current = overflow
        setCanScroll(overflow)
      }
      applyThumbGeometry(metrics)
      return overflow
    },
    [applyThumbGeometry]
  )

  const syncMetrics = useCallback(() => {
    const overflow = syncScrolledState(readQueueScrollMetrics(queueListRef.current))
    if (!overflow) {
      clearHideTimer()
      if (visibleRef.current) hideScrollbar()
    }
  }, [clearHideTimer, hideScrollbar, queueListRef, syncScrolledState])

  const handleScroll = useCallback(() => {
    const metrics = readQueueScrollMetrics(queueListRef.current)
    const overflow = syncScrolledState(metrics)
    if (!overflow) {
      clearHideTimer()
      if (visibleRef.current) hideScrollbar()
      return
    }
    // 只在开始滚动时切换一次显隐状态，滚动过程中的位置更新直接写 DOM，
    // 避免队列很长时每个 scroll 事件都让整个列表重渲染一遍。
    if (!visibleRef.current) {
      visibleRef.current = true
      setScrollbarVisible(true)
    }
    clearHideTimer()
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null
      hideScrollbar()
    }, MINI_QUEUE_SCROLLBAR_HIDE_DELAY_MS)
  }, [clearHideTimer, hideScrollbar, queueListRef, syncScrolledState])

  useEffect(() => {
    syncMetrics()
    const el = queueListRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncMetrics)
    observer.observe(el)
    return () => observer.disconnect()
  }, [queue.length, syncMetrics, queueListRef])

  useEffect(() => {
    return () => clearHideTimer()
  }, [clearHideTimer])

  const thumbGeometry = thumbGeometryRef.current
  const indexDigits = Math.max(1, String(Math.max(queue.length, 1)).length)
  const indexColumnWidth = Math.max(18, indexDigits * 6.5 + 4)

  return (
    <div
      data-no-drag
      data-mini-queue-panel
      className="theme-overlay relative flex w-full flex-shrink-0 flex-col overflow-hidden rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)]"
      style={{
        height: MINI_QUEUE_PANEL_HEIGHT,
        marginTop: MINI_QUEUE_GAP,
        textShadow: '0 1px 2px rgba(0, 0, 0, 0.55), 0 2px 6px rgba(0, 0, 0, 0.35)',
      }}
    >
      <div className="flex h-9 flex-shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-white/85">
          <ListMusic size={11} className="flex-shrink-0 text-white/60" />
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
            className="hit-expand [--hit-expand:4px] flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-white/65 transition-[color,background-color,scale] duration-150 hover:bg-white/15 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 active:scale-[0.88]"
          >
            <X size={10} />
          </button>
        </Tooltip>
      </div>
      <div
        ref={queueListRef}
        role="list"
        aria-label="正在播放列表"
        data-mini-queue-list
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto pb-2 pl-1.5 pr-2.5"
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
                data-mini-queue-row
                data-queue-current={active ? 'true' : undefined}
                onClick={() => void playSongAtIndex(index)}
                aria-current={active ? 'true' : undefined}
                className={cn(
                  'flex w-full items-center gap-2 rounded-[10px] px-1.5 py-1.5 text-left transition-[background-color,color,scale,filter] duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 active:scale-[0.985] active:brightness-95',
                  active ? 'text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
                )}
                style={
                  active
                    ? {
                        backgroundColor: `color-mix(in srgb, ${primaryColor} 20%, transparent)`,
                      }
                    : undefined
                }
              >
                <span
                  className="flex h-4 flex-shrink-0 items-center justify-center text-[10px] font-semibold tabular-nums text-white/58"
                  style={{ width: indexColumnWidth }}
                >
                  {active ? (
                    <Play size={8} fill="currentColor" className="text-white" aria-hidden="true" />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-px">
                  <span
                    className={cn(
                      'block truncate text-[11.5px] leading-tight',
                      active ? 'font-semibold text-white' : 'font-medium text-white/80'
                    )}
                  >
                    {song.title || '未知歌曲'}
                  </span>
                  <span className="block truncate text-[10px] leading-tight text-white/58">
                    {song.artist || '未知歌手'}
                  </span>
                </span>
                {active && (
                  <span className="flex-shrink-0 text-[9px] font-bold text-white">播放中</span>
                )}
              </button>
            )
          })
        )}
      </div>
      {/* 自绘滚动条：默认隐藏；滚动时出现并跟随，停止 0.85s 后淡出（对齐 macOS 原生 Mini） */}
      {canScroll && (
        <div
          aria-hidden="true"
          data-mini-queue-scrollbar
          data-visible={scrollbarVisible ? 'true' : 'false'}
          className="pointer-events-none absolute bottom-2 right-1 top-11 z-20 w-1 origin-right"
          style={{
            opacity: scrollbarVisible ? 1 : 0,
            transform: scrollbarVisible ? 'scaleX(1) scaleY(1)' : 'scaleX(0.45) scaleY(0.88)',
            transition: 'opacity 220ms ease-out, transform 300ms cubic-bezier(0.22, 1.35, 0.36, 1)',
          }}
        >
          <div
            ref={thumbRef}
            data-mini-queue-scroll-thumb
            className="absolute right-0 w-1 rounded-full"
            style={{
              top: thumbGeometry.top,
              height: thumbGeometry.height,
              background:
                'linear-gradient(180deg, rgba(255, 255, 255, 0.34) 0%, rgba(255, 255, 255, 0.14) 100%)',
              boxShadow:
                'inset 0 1px 0 rgba(255, 255, 255, 0.24), inset 0 -1px 0 rgba(255, 255, 255, 0.06)',
              transition:
                'top 160ms cubic-bezier(0.22, 1.32, 0.36, 1), height 160ms cubic-bezier(0.22, 1.32, 0.36, 1)',
            }}
          />
        </div>
      )}
    </div>
  )
}
