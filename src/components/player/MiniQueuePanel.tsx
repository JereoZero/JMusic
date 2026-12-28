import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { ListMusic, Play, X } from 'lucide-react'
import type { Song } from '../../types'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import { MINI_QUEUE_GAP, MINI_QUEUE_PANEL_HEIGHT } from '../../utils/miniWindowGeometry'
import {
  clampMiniQueueScrollTop,
  isMiniQueueScrollSettled,
  normalizeMiniQueueWheelDelta,
  stepMiniQueueScroll,
} from '../../utils/miniQueueScroll'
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
/** 位移超过该阈值才显示滚动条；初始定位与静态布局变化不弹出（对齐 macOS 原生 Mini） */
export const MINI_QUEUE_SCROLLBAR_OFFSET_EPSILON = 0.35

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
  const lastOffsetRef = useRef<number | null>(null)
  const scrollbarBaselineReadyRef = useRef(false)
  const thumbRef = useRef<HTMLDivElement>(null)
  const thumbGeometryRef = useRef<QueueThumbGeometry>({ top: 0, height: 0 })
  const hideTimerRef = useRef<number | null>(null)
  /** 滚轮惯性滚动：wheel 累加 target，rAF 用指数缓动推进浮点 position，避免回读设备像素量化后的 scrollTop */
  const scrollAnimationRef = useRef<{
    position: number
    target: number
    rafId: number | null
    lastTime: number
  }>({ position: 0, target: 0, rafId: null, lastTime: 0 })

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
    const metrics = readQueueScrollMetrics(queueListRef.current)
    const overflow = syncScrolledState(metrics)
    if (!overflow) {
      clearHideTimer()
      if (visibleRef.current) hideScrollbar()
      lastOffsetRef.current = metrics.scrollTop
    }
  }, [clearHideTimer, hideScrollbar, queueListRef, syncScrolledState])

  const scheduleHideScrollbar = useCallback(() => {
    clearHideTimer()
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null
      hideScrollbar()
    }, MINI_QUEUE_SCROLLBAR_HIDE_DELAY_MS)
  }, [clearHideTimer, hideScrollbar])

  const handleScroll = useCallback(() => {
    const metrics = readQueueScrollMetrics(queueListRef.current)
    const overflow = syncScrolledState(metrics)
    if (!overflow) {
      clearHideTimer()
      if (visibleRef.current) hideScrollbar()
      lastOffsetRef.current = metrics.scrollTop
      return
    }
    const previousOffset = lastOffsetRef.current
    const offsetChanged =
      previousOffset !== null &&
      Math.abs(metrics.scrollTop - previousOffset) > MINI_QUEUE_SCROLLBAR_OFFSET_EPSILON
    lastOffsetRef.current = metrics.scrollTop
    // 列表刚打开时父组件会把当前歌曲定位到中间，首帧基线建立前不因这次定位弹出滚动条
    if (!scrollbarBaselineReadyRef.current) return
    if (visibleRef.current) {
      scheduleHideScrollbar()
      return
    }
    if (!offsetChanged) return
    // 只在开始滚动时切换一次显隐状态，滚动过程中的位置更新直接写 DOM，
    // 避免队列很长时每个 scroll 事件都让整个列表重渲染一遍。
    visibleRef.current = true
    setScrollbarVisible(true)
    scheduleHideScrollbar()
  }, [clearHideTimer, hideScrollbar, queueListRef, scheduleHideScrollbar, syncScrolledState])

  const cancelInertiaScroll = useCallback(() => {
    const state = scrollAnimationRef.current
    if (state.rafId !== null) {
      window.cancelAnimationFrame(state.rafId)
      state.rafId = null
    }
    const current = queueListRef.current?.scrollTop ?? 0
    state.lastTime = 0
    state.position = current
    state.target = current
  }, [queueListRef])

  // 列表挂载并完成父组件的初始居中定位后，再记录滚动条比较基线；
  // 与 macOS 原生 Mini 一样，初始布局/自动定位不触发滚动条弹出。
  useEffect(() => {
    scrollbarBaselineReadyRef.current = false
    lastOffsetRef.current = null
    let firstFrame = 0
    let secondFrame = 0
    const captureBaseline = () => {
      const el = queueListRef.current
      if (!el) return
      lastOffsetRef.current = el.scrollTop
      scrollbarBaselineReadyRef.current = true
      syncMetrics()
    }
    if (typeof window.requestAnimationFrame === 'function') {
      firstFrame = window.requestAnimationFrame(() => {
        secondFrame = window.requestAnimationFrame(captureBaseline)
      })
    } else {
      captureBaseline()
    }
    return () => {
      if (firstFrame) window.cancelAnimationFrame(firstFrame)
      if (secondFrame) window.cancelAnimationFrame(secondFrame)
      scrollbarBaselineReadyRef.current = false
    }
  }, [queueListRef, syncMetrics])

  // 队列回写（切歌 / 队列长度变化时父组件会 scrollIntoView）前先停掉旧滑行，避免两边抢 scrollTop
  useEffect(() => {
    cancelInertiaScroll()
  }, [queueIndex, queue.length, cancelInertiaScroll])

  // 播放列表滚轮惯性：React 的 onWheel 是 passive，不能 preventDefault 接管原生跳步滚动，
  // 这里显式挂 non-passive 原生监听，把滚轮增量累加到目标位置后由 rAF 平滑滑行。
  useEffect(() => {
    const el = queueListRef.current
    if (!el) return
    const state = scrollAnimationRef.current

    const step = (timestamp: number) => {
      state.rafId = null
      const list = queueListRef.current
      if (!list) return
      const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight)
      state.target = clampMiniQueueScrollTop(state.target, maxScroll)
      state.position = clampMiniQueueScrollTop(state.position, maxScroll)
      const dt = state.lastTime > 0 ? timestamp - state.lastTime : 0
      state.lastTime = timestamp
      const next = stepMiniQueueScroll(state.position, state.target, dt)
      state.position = next
      if (isMiniQueueScrollSettled(next, state.target)) {
        state.position = state.target
        list.scrollTop = state.target
        state.lastTime = 0
        return
      }
      list.scrollTop = next
      state.rafId = window.requestAnimationFrame(step)
    }

    const onWheel = (event: WheelEvent) => {
      const list = queueListRef.current
      if (!list || event.ctrlKey) return
      if (event.deltaY === 0 && event.deltaX === 0) return
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
      const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight)
      if (maxScroll <= 1) return
      const delta = normalizeMiniQueueWheelDelta(event.deltaY, event.deltaMode, list.clientHeight)
      if (delta === 0) return
      event.preventDefault()
      event.stopPropagation()
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (prefersReducedMotion) {
        if (state.rafId !== null) {
          window.cancelAnimationFrame(state.rafId)
          state.rafId = null
        }
        state.lastTime = 0
        state.position = clampMiniQueueScrollTop(list.scrollTop + delta, maxScroll)
        state.target = state.position
        list.scrollTop = state.position
        return
      }
      if (state.rafId === null) {
        state.position = list.scrollTop
        state.target = clampMiniQueueScrollTop(state.position + delta, maxScroll)
        state.lastTime = performance.now()
        state.rafId = window.requestAnimationFrame(step)
      } else {
        state.target = clampMiniQueueScrollTop(state.target + delta, maxScroll)
      }
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId)
        state.rafId = null
      }
      state.lastTime = 0
    }
  }, [queueListRef])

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
      className="theme-overlay relative flex w-full shrink-0 flex-col overflow-hidden rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)]"
      style={{
        height: MINI_QUEUE_PANEL_HEIGHT,
        marginTop: MINI_QUEUE_GAP,
      }}
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-white/85">
          <ListMusic size={11} className="shrink-0 text-white/60" />
          <span className="truncate">正在播放列表</span>
          <span className="shrink-0 text-[10px] font-medium tabular-nums text-white/58">
            {queue.length} 首
          </span>
        </div>
        <Tooltip label="隐藏正在播放列表" side="top" align="right" disabled={macWindowInactive}>
          <button
            type="button"
            data-no-drag
            onClick={() => useMiniQueueStore.getState().setOpen(false)}
            aria-label="隐藏正在播放列表"
            className="hit-expand [--hit-expand:4px] flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/65 transition-[scale,filter] duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 active:scale-[0.88] active:brightness-95"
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
                  active ? 'text-white' : 'text-white/80'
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
                  className="flex h-4 shrink-0 items-center justify-center text-[10px] font-semibold tabular-nums text-white/58"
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
                {active && <span className="shrink-0 text-[9px] font-bold text-white">播放中</span>}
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
                'linear-gradient(180deg, rgba(255, 255, 255, 0.64) 0%, rgba(255, 255, 255, 0.40) 100%)',
              boxShadow: '0 1px 2px rgba(0, 0, 0, 0.28)',
              transition:
                'top 160ms cubic-bezier(0.22, 1.32, 0.36, 1), height 160ms cubic-bezier(0.22, 1.32, 0.36, 1)',
            }}
          />
        </div>
      )}
    </div>
  )
}
