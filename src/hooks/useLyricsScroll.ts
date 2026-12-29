import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { useOperationLogStore } from '../stores/operationLogStore'
import { createErrorHandler } from '../utils/errorHandler'
import { computeLyricsViewportAnchor, isWinLyricsStyle } from '../utils/lyricsLayout'
import {
  createWheelScrollScheduler,
  computeManualOffsetLimits,
  applyWheelWithRubberBand,
  getOverscrollReboundTarget,
  RUBBER_BAND_REBOUND_DELAY_MS,
  RUBBER_BAND_REBOUND_TRANSITION,
  RUBBER_BAND_FOLLOW_TRANSITION,
  accumulateLyricsWheelInertia,
  createLyricsWheelInertiaState,
  stepLyricsWheelInertia,
  type LyricsWheelInertiaState,
  type WheelScrollScheduler,
  type ManualOffsetLimits,
  type OverscrollSide,
} from '../utils/lyricsWheel'
import { getLyricsLocateTransition, prefersReducedLyricsMotion } from '../utils/lyricsLocateMotion'
import { isLowPerformanceDevice } from '../utils/performance'
import type { LyricLine } from '../utils/lyricsParser'
import type { ImmersiveLyricsStyle } from '../utils/lyricsStyle'
import type { Song } from '../types'

/** 手动滚轮浏览时的短过渡：跟手性优先；只在滚动起止时设置，不在每个 wheel 事件重置 */
const WHEEL_SCROLL_TRANSITION = 'transform 0.1s ease-out'
/** 样式 2（flat-fx）当前句滚动也走短过渡，避免切歌时整屏背景被拉长 */
const FX_LYRIC_SCROLL_TRANSITION = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1)'

interface UseLyricsScrollOptions {
  lyricLinesRef: RefObject<LyricLine[]>
  lineIndexRef: RefObject<number>
  focusLineIndexRef: RefObject<number>
  focusLockedRef: RefObject<boolean>
  activeFocusIndex: number
  releaseFocusLock: () => void
  setFocusLineIndex: (idx: number) => void
  setFocusLocked: (locked: boolean) => void
  lyricLines: LyricLine[]
  /** 歌词缓存刷新代际：同一歌曲刷新为非空歌词时也需复位手动浏览/焦点锁定 */
  lyricsRevision: number
  lineIndex: number
  lyricOffsetMs: number
  immersiveStyleRef: RefObject<ImmersiveLyricsStyle>
  isImmersiveRef: RefObject<boolean>
  immersiveStyle: ImmersiveLyricsStyle
  isImmersive: boolean
  currentSong: Song | null
  seek: (time: number) => Promise<void>
  lyricFontSize: number
}

/**
 * 歌词滚动 / 居中引擎：DOM 引用、手动偏移 ref、rAF 合帧调度器、橡皮筋越界回弹、
 * 锚点对齐、滚轮浏览、点击定位播放与「回到当前播放」。
 *
 * 保留 #153 的 rAF 合帧调度、#180 的越界弹性回弹、#181 的样式 2/3/4 固定外壳滚动与点击锁定；
 * 偏移累计在 ref 上，DOM 写入由调度器合并到下一帧。
 */
export function useLyricsScroll(options: UseLyricsScrollOptions) {
  const {
    lyricLinesRef,
    lineIndexRef,
    focusLineIndexRef,
    focusLockedRef,
    activeFocusIndex,
    releaseFocusLock,
    setFocusLineIndex,
    setFocusLocked,
    lyricLines,
    lyricsRevision,
    lineIndex,
    lyricOffsetMs,
    immersiveStyleRef,
    isImmersiveRef,
    immersiveStyle,
    isImmersive,
    currentSong,
    seek,
    lyricFontSize,
  } = options

  // 歌词平移模式：高亮固定在中间，内容用 transform 流动。
  // 直接用 ref + DOM 操作，避免 React state 渲染时序导致 transition/transform 不生效
  const lyricsContainerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const currentLineRef = useRef<HTMLDivElement>(null)

  const autoOffsetRef = useRef(0) // 自动偏移（让当前行到容器中间）
  const manualOffsetRef = useRef(0) // 用户滚轮手动偏移（临时浏览）
  const overscrollRef = useRef<OverscrollSide>('none') // 当前是否处于橡皮筋越界状态
  const reboundTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null) // 越界回弹定时器
  const reboundRafRef = useRef<number | null>(null) // 越界回弹 transition 写入帧（需与定时器一起取消）
  // 视口 / 内容高度缓存：滚轮高频事件不每次读 DOM 触发布局抖动，尺寸在同步定位时刷新
  const sizeCacheRef = useRef({ containerHeight: 0, contentHeight: 0 })
  const lastSyncedSongPathRef = useRef<string | null>(null)
  // 歌词刷新代际：初值取挂载时的 revision，避免首次提交被误判为刷新
  const lastSyncedLyricsRevisionRef = useRef(lyricsRevision)
  // 刷新代际变化后，旧歌词数组在异步重载完成前不再重新对齐；等新数组到达再恢复自动跟随
  const pendingReloadLyricLinesRef = useRef<LyricLine[] | null>(null)
  // 用户点击「回到当前播放 / 点击正在播放」时暂存定位过渡，等焦点解锁后的 React 提交再一次性应用
  const locateTransitionRef = useRef<string | null>(null)
  // 行中心点缓存：滚轮每帧只算最近行，不再对全部歌词行读取 offsetTop/offsetHeight 触发布局抖动
  const lineMetricsRef = useRef<Array<{ index: number; center: number }>>([])
  const prevRenderedFocusRef = useRef(-1)
  // 滚轮浏览状态的 ref 镜像：wheel 回调只在 false→true 时 setState，避免高频事件重复入队渲染
  const isUserScrollingRef = useRef(false)
  // 歌词滚轮轻惯性：停下后按最近滚动速度继续滑一小段，快滚多滑一点
  const wheelInertiaStateRef = useRef<LyricsWheelInertiaState>(createLyricsWheelInertiaState())
  const wheelInertiaRafRef = useRef<number | null>(null)
  const wheelInertiaLastFrameRef = useRef(0)

  const [isUserScrolling, setIsUserScrolling] = useState(false)
  // 样式3 当前歌词字号按字数 + 歌词可用视口尺寸估算；只随窗口尺寸变化更新（style2Viewport 为历史字段名）
  const [style2Viewport, setStyle2Viewport] = useState({ width: 0, height: 0 })

  // 直接操作 DOM 应用 transform，绕过 React state 渲染时序
  const applyTransform = useCallback((transition: string) => {
    const el = contentRef.current
    if (!el) return
    el.style.transition = transition
    el.style.transform = `translateY(${autoOffsetRef.current + manualOffsetRef.current}px)`
  }, [])

  // 刷新视口 / 内容高度缓存（在已读 DOM 的定位流程里调用，避免 wheel 事件高频触发布局抖动）
  const refreshSizeCache = useCallback(() => {
    const container = lyricsContainerRef.current
    const content = contentRef.current
    sizeCacheRef.current = {
      containerHeight: container?.clientHeight ?? 0,
      contentHeight: content?.offsetHeight ?? 0,
    }
  }, [])

  // 仅在 DOM 提交/布局变化时测量一次每行中心；滚轮合帧里改用缓存，避免每帧强制同步布局
  const measureLineMetrics = useCallback(() => {
    const container = lyricsContainerRef.current
    if (!container) {
      lineMetricsRef.current = []
      return
    }
    const rows = container.querySelectorAll<HTMLElement>('[data-line-index]')
    const metrics: Array<{ index: number; center: number }> = []
    rows.forEach((el) => {
      const index = Number(el.dataset.lineIndex)
      if (!Number.isFinite(index)) return
      metrics.push({ index, center: el.offsetTop + el.offsetHeight / 2 })
    })
    metrics.sort((a, b) => a.index - b.index)
    lineMetricsRef.current = metrics
  }, [])

  // 歌词行 DOM / 字号 / 焦点改变后统一重测行中心与内容高度（每次提交一次，替代滚轮每帧读取）。
  // 样式 2/3/4 点击锁定后继续滚动时，焦点行切换会改变 hero 行高：在绘制前补偿 manualOffset，
  // 保持被聚焦行在屏幕上的视觉位置不跳，避免手动浏览时出现“空一块”/顶跳。
  useLayoutEffect(() => {
    const previousFocus = prevRenderedFocusRef.current
    const oldMetrics = lineMetricsRef.current
    const oldCenter =
      previousFocus !== activeFocusIndex
        ? oldMetrics.find((metric) => metric.index === activeFocusIndex)?.center
        : undefined
    measureLineMetrics()
    refreshSizeCache()
    if (
      previousFocus !== -1 &&
      activeFocusIndex !== previousFocus &&
      isUserScrollingRef.current &&
      oldCenter !== undefined
    ) {
      const newCenter = lineMetricsRef.current.find(
        (metric) => metric.index === activeFocusIndex
      )?.center
      if (newCenter !== undefined) {
        const layoutShift = oldCenter - newCenter
        if (Math.abs(layoutShift) > 0.5) {
          manualOffsetRef.current += layoutShift
          applyTransform('none')
        }
      }
    }
    prevRenderedFocusRef.current = activeFocusIndex
  }, [
    measureLineMetrics,
    refreshSizeCache,
    applyTransform,
    lyricLines,
    lyricFontSize,
    activeFocusIndex,
    immersiveStyle,
    isImmersive,
    style2Viewport.width,
    style2Viewport.height,
  ])

  const clearReboundTimer = useCallback(() => {
    if (reboundTimerRef.current !== null) {
      clearTimeout(reboundTimerRef.current)
      reboundTimerRef.current = null
    }
    if (reboundRafRef.current !== null) {
      cancelAnimationFrame(reboundRafRef.current)
      reboundRafRef.current = null
    }
  }, [])

  const stopWheelInertia = useCallback(() => {
    if (wheelInertiaRafRef.current !== null) {
      cancelAnimationFrame(wheelInertiaRafRef.current)
      wheelInertiaRafRef.current = null
    }
    wheelInertiaStateRef.current = createLyricsWheelInertiaState()
  }, [])

  // 读取当前手动偏移边界；缓存尺寸缺失时直接读一次 DOM 兜底
  const readManualLimits = useCallback((): ManualOffsetLimits => {
    if (sizeCacheRef.current.containerHeight === 0 || sizeCacheRef.current.contentHeight === 0) {
      refreshSizeCache()
    }
    return computeManualOffsetLimits({
      autoOffset: autoOffsetRef.current,
      containerHeight: sizeCacheRef.current.containerHeight,
      contentHeight: sizeCacheRef.current.contentHeight,
    })
  }, [refreshSizeCache])

  // 滚轮停止后：若仍处于越界状态，短延迟后弹性回弹到边界
  const scheduleRebound = useCallback(() => {
    clearReboundTimer()
    reboundTimerRef.current = setTimeout(() => {
      reboundTimerRef.current = null
      const limits = readManualLimits()
      const target = getOverscrollReboundTarget(manualOffsetRef.current, limits)
      if (target === null) return
      manualOffsetRef.current = target
      overscrollRef.current = 'none'
      // 下一帧写入回弹过渡 + transform，避免与当前帧的越界过度冲突；
      // 保存 rAF 以便用户点击「回到当前播放」时一起取消，避免旧回弹覆盖弹簧定位
      reboundRafRef.current = requestAnimationFrame(() => {
        reboundRafRef.current = null
        applyTransform(RUBBER_BAND_REBOUND_TRANSITION)
      })
    }, RUBBER_BAND_REBOUND_DELAY_MS)
  }, [applyTransform, clearReboundTimer, readManualLimits])

  // 滚轮浏览帧内：读取锚点附近的真实行，把浏览焦点对齐到锚点行（仅样式 2/3/4）。
  // 未锁定浏览时高亮仍跟随播放行 lineIndex，更新隐藏的 focusLineIndex 只会触发无效重渲染。
  const syncFocusFromDom = useCallback(() => {
    if (!isWinLyricsStyle(immersiveStyleRef.current) || !focusLockedRef.current) return
    const container = lyricsContainerRef.current
    if (!container) return
    const anchorY = computeLyricsViewportAnchor(
      container.clientHeight,
      true,
      immersiveStyleRef.current
    )
    // 流内位置 = 视觉位置 - autoOffset - manualOffset；用缓存行中心找最接近锚点的行
    let metrics = lineMetricsRef.current
    if (metrics.length === 0) {
      measureLineMetrics()
      metrics = lineMetricsRef.current
    }
    if (metrics.length === 0) return
    const targetFlow = anchorY - autoOffsetRef.current - manualOffsetRef.current
    let best = focusLineIndexRef.current ?? -1
    let bestDist = Infinity
    for (const metric of metrics) {
      const d = Math.abs(metric.center - targetFlow)
      if (d < bestDist) {
        bestDist = d
        best = metric.index
      }
    }
    if (best !== focusLineIndexRef.current) {
      focusLineIndexRef.current = best
      setFocusLineIndex(best)
    }
  }, [focusLockedRef, focusLineIndexRef, immersiveStyleRef, measureLineMetrics, setFocusLineIndex])

  // 滚轮手动浏览调度：rAF 合帧写 transform + 恢复跟随防抖；
  // 高频 wheel 事件只累计偏移，DOM 写入合并到下一帧，避免每事件主线程写 style / 重建定时器
  const wheelSchedulerRef = useRef<WheelScrollScheduler | null>(null)
  if (wheelSchedulerRef.current === null) {
    wheelSchedulerRef.current = createWheelScrollScheduler({
      applyFrame: () => {
        applyTransform(
          overscrollRef.current !== 'none'
            ? RUBBER_BAND_FOLLOW_TRANSITION
            : wheelInertiaRafRef.current !== null
              ? 'none'
              : WHEEL_SCROLL_TRANSITION
        )
        if (isUserScrollingRef.current) syncFocusFromDom()
      },
      onResumeFollow: () => {
        clearReboundTimer()
        overscrollRef.current = 'none'
        releaseFocusLock()
        isUserScrollingRef.current = false
        setIsUserScrolling(false)
        useOperationLogStore
          .getState()
          .log('歌词滚动', '恢复自动跟随', `lineIndex=${lineIndexRef.current}`)
      },
    })
  }

  const startWheelInertia = useCallback(() => {
    if (wheelInertiaRafRef.current !== null) return
    wheelInertiaLastFrameRef.current = performance.now()
    const tick = () => {
      const now = performance.now()
      const dt = now - wheelInertiaLastFrameRef.current
      wheelInertiaLastFrameRef.current = now
      const step = stepLyricsWheelInertia(wheelInertiaStateRef.current, dt)
      wheelInertiaStateRef.current = {
        ...wheelInertiaStateRef.current,
        velocity: step.velocity,
      }
      if (step.deltaY !== 0) {
        const limits = readManualLimits()
        const result = applyWheelWithRubberBand(manualOffsetRef.current, step.deltaY, limits)
        manualOffsetRef.current = result.offset
        overscrollRef.current = result.overscroll
        wheelSchedulerRef.current?.requestFrame()
      }
      if (step.active) {
        wheelInertiaRafRef.current = requestAnimationFrame(tick)
        return
      }
      wheelInertiaRafRef.current = null
      wheelInertiaStateRef.current = createLyricsWheelInertiaState()
      scheduleRebound()
    }
    wheelInertiaRafRef.current = requestAnimationFrame(tick)
  }, [readManualLimits, scheduleRebound])

  // 复位滚动引擎的临时状态：切歌 / 歌词清空或加载失败时，手动偏移、滚轮回弹调度、
  // 焦点锁定与行中心测量缓存都必须清空，不能带到下一份歌词。
  const resetScrollSession = useCallback(() => {
    locateTransitionRef.current = null
    wheelSchedulerRef.current?.cancel()
    stopWheelInertia()
    clearReboundTimer()
    autoOffsetRef.current = 0
    manualOffsetRef.current = 0
    overscrollRef.current = 'none'
    isUserScrollingRef.current = false
    setIsUserScrolling(false)
    releaseFocusLock()
    focusLockedRef.current = false
    setFocusLocked(false)
    focusLineIndexRef.current = -1
    setFocusLineIndex(-1)
    lineMetricsRef.current = []
    prevRenderedFocusRef.current = -1
    sizeCacheRef.current = { containerHeight: 0, contentHeight: 0 }
    // 切歌 / 清空后先把位移清掉，避免从上一份歌词的滚动位置滑到新歌词当前位置
    const content = contentRef.current
    if (content) {
      content.style.transition = 'none'
      content.style.transform = 'translateY(0px)'
    }
  }, [
    clearReboundTimer,
    focusLineIndexRef,
    focusLockedRef,
    releaseFocusLock,
    stopWheelInertia,
    setFocusLineIndex,
    setFocusLocked,
  ])

  // 把焦点行重新对齐到视口锚点，并应用到内容容器
  const syncCurrentLineTransform = useCallback(
    (transition: string, resetManual: boolean) => {
      const container = lyricsContainerRef.current
      if (!container) return
      refreshSizeCache()

      // 优先用 ref 读取最新焦点（点击/回到当前播放的同步调用可能早于 React 状态提交）
      const anchorIdx = isWinLyricsStyle(immersiveStyle)
        ? focusLockedRef.current
          ? focusLineIndexRef.current
          : lineIndexRef.current
        : lineIndexRef.current

      // 还没有当前行（未开始播放 / 第一句时间戳之前）：把已渲染歌词整块居中，
      // 避免残留上一首的位移把开头几行顶出可视区。
      if (anchorIdx < 0) {
        const content = contentRef.current
        const contentHeight = content?.offsetHeight ?? 0
        autoOffsetRef.current = Math.max(0, (container.clientHeight - contentHeight) / 2)
        if (resetManual) {
          manualOffsetRef.current = 0
          overscrollRef.current = 'none'
        }
        applyTransform(transition)
        return
      }

      // 优先用已缓存行中心；缓存缺失时再读 DOM，避免每次自动跟随都触发布局读取
      const cachedMetric = lineMetricsRef.current.find((metric) => metric.index === anchorIdx)
      let lineCenter: number
      if (cachedMetric) {
        lineCenter = cachedMetric.center
      } else {
        // ref 可能因 motion.div 设置时机问题为 null，用 querySelector 兜底
        let line: HTMLElement | null = currentLineRef.current
        if (!line) {
          line = container.querySelector(`[data-line-index="${anchorIdx}"]`)
        }
        if (!line) return
        // offsetTop 是布局位置，不受 transform 影响（transform 是视觉变换）
        lineCenter = line.offsetTop + line.offsetHeight / 2
      }
      // 样式2（flat-fx）当前句锚定在视口约 30% 处，样式3（Windows 适配版）锚定在约 47%；其余模式保持垂直居中
      const anchorY = computeLyricsViewportAnchor(
        container.clientHeight,
        isImmersiveRef.current,
        immersiveStyle
      )
      autoOffsetRef.current = anchorY - lineCenter
      if (resetManual) {
        manualOffsetRef.current = 0
        overscrollRef.current = 'none'
      }
      applyTransform(transition)
    },
    [
      applyTransform,
      refreshSizeCache,
      immersiveStyle,
      isImmersiveRef,
      focusLockedRef,
      focusLineIndexRef,
      lineIndexRef,
    ]
  )

  // 自动平移歌词内容：让当前行按样式锚点固定（样式2 约 30%、样式3 约 47%；高亮不动，内容流动）
  useEffect(() => {
    const currentPath = currentSong?.path ?? null
    const songChanged = lastSyncedSongPathRef.current !== currentPath
    const lyricsReloaded = lastSyncedLyricsRevisionRef.current !== lyricsRevision
    if (lyricsReloaded) lastSyncedLyricsRevisionRef.current = lyricsRevision
    // 更慢、无回弹的平滑滑动：切行 / 调字号 / 切歌后歌词流顺滑归位；
    // 样式 2（flat-fx）走短过渡，切歌和切行都接近快切，不再被长动画拖住
    const transition =
      immersiveStyle === 'flat-fx'
        ? FX_LYRIC_SCROLL_TRANSITION
        : 'transform 0.95s cubic-bezier(0.22, 1, 0.36, 1)'
    // 切歌复位必须早于 isUserScrolling 提前返回：用户正在滚轮浏览或焦点锁定时切歌，
    // 旧的手动偏移 / 恢复跟随定时器 / 焦点锁定不能带到新歌上。
    if (songChanged) {
      lastSyncedSongPathRef.current = currentPath
      pendingReloadLyricLinesRef.current = null
      resetScrollSession()
      const rafId = requestAnimationFrame(() => {
        syncCurrentLineTransform(transition, true)
      })
      return () => cancelAnimationFrame(rafId)
    }
    // 同一歌曲手动刷新歌词并返回非空歌词时，旧的手动偏移 / 焦点锁定 / 恢复定时器同样不能残留；
    // 新歌词异步到达前先完整复位并冻结对齐，避免旧歌词先被重新居中再跳一次。
    if (lyricsReloaded) {
      pendingReloadLyricLinesRef.current = lyricLines
      resetScrollSession()
      return
    }
    if (pendingReloadLyricLinesRef.current !== null) {
      if (lyricLines === pendingReloadLyricLinesRef.current) return
      pendingReloadLyricLinesRef.current = null
    }
    // 歌词加载失败 / 刷新清空（或切换到无歌词歌曲）时同样复位滚动状态；
    // 必须先于 isUserScrolling 判断，否则手动浏览中的旧偏移与定时器会残留。
    if (lyricLines.length === 0) {
      resetScrollSession()
      return
    }
    if (isUserScrolling) return
    // 「回到当前播放 / 点击正在播放」：先消费用户动作请求的弹簧定位过渡，
    // 避免被随后的自动跟随 effect 用默认 0.95s 过渡覆盖
    const pendingLocateTransition = locateTransitionRef.current
    if (pendingLocateTransition) {
      locateTransitionRef.current = null
      syncCurrentLineTransform(pendingLocateTransition, true)
      return
    }
    syncCurrentLineTransform(transition, true)
  }, [
    lineIndex,
    isUserScrolling,
    lyricLines,
    lyricsRevision,
    lyricFontSize,
    isImmersive,
    immersiveStyle,
    style2Viewport.width,
    style2Viewport.height,
    currentSong?.path,
    syncCurrentLineTransform,
    resetScrollSession,
  ])

  // 监听歌词可用视口尺寸：样式3/4 用于按字数估算 hero 字号，所有布局用于翻译行字号/截断策略
  //（仅在尺寸变化时更新 state，普通歌词页与经典布局不参与 hero 字号计算）
  useEffect(() => {
    const el = lyricsContainerRef.current
    if (!el) return
    const update = () => {
      const width = el.clientWidth
      const height = el.clientHeight
      setStyle2Viewport((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      )
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    if (typeof observer.observe !== 'function') return
    observer.observe(el)
    return () => observer.disconnect()
  }, [isImmersive, immersiveStyle])

  // 窗口尺寸变化 / 切换 immersive 布局时重新居中对齐，避免高亮行被挤出可视区
  useEffect(() => {
    const container = lyricsContainerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    let rafId = 0
    const observer = new ResizeObserver(() => {
      if (isUserScrolling || lyricLinesRef.current.length === 0) return
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        measureLineMetrics()
        syncCurrentLineTransform('transform 0.2s ease-out', false)
      })
    })
    // 测试环境的 ResizeObserver 桩可能不完整
    if (typeof observer?.observe !== 'function') return
    observer.observe(container)
    return () => {
      cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [
    isUserScrolling,
    isImmersive,
    immersiveStyle,
    lyricLines.length,
    lyricFontSize,
    syncCurrentLineTransform,
    lyricLinesRef,
    measureLineMetrics,
  ])

  // 事件委托：单一 onClick 处理所有歌词行点击
  const handleLyricClick = useCallback(
    (e: React.MouseEvent) => {
      const target = e.currentTarget as HTMLElement
      const timeStr = target.dataset.time
      const rawIdx = Number(target.dataset.lineIndex)
      const clickedIndex = Number.isFinite(rawIdx) ? rawIdx : -1
      // 任意歌词样式下点击某行都先结束滚轮惯性：否则非 Win 歌词样式在 seek 后仍会继续滑行一小段
      stopWheelInertia()
      const lockFocus =
        isWinLyricsStyle(immersiveStyleRef.current) &&
        clickedIndex >= 0 &&
        !!lyricLinesRef.current[clickedIndex]

      if (lockFocus) {
        // 样式 2/3/4：点击后焦点/选中行固定在被点击行，hero 与可见范围按该行渲染；
        // 播放行后续追上时不触发范围重算 / hero 跳变 / 位置回弹；6s 或手动归位后焦点回到播放行。
        focusLockedRef.current = true
        setFocusLocked(true)
        focusLineIndexRef.current = clickedIndex
        setFocusLineIndex(clickedIndex)
        isUserScrollingRef.current = true
        setIsUserScrolling(true)
        locateTransitionRef.current = null
        const locateMotion = getLyricsLocateTransition(
          manualOffsetRef.current,
          prefersReducedLyricsMotion(),
          isLowPerformanceDevice()
        )
        requestAnimationFrame(() => {
          syncCurrentLineTransform(locateMotion.transition, true)
        })
        wheelSchedulerRef.current?.scheduleResume()
      }

      if (timeStr) {
        // clamp 到 [0, duration]，防止异常 LRC 时间戳 seek 到无效位置
        // 跳转时间要把歌词偏移补回来：延后 N ms 时实际应 seek 到 时间戳 + 偏移量
        const rawTime = Number(timeStr) / 1000 + lyricOffsetMs / 1000
        const maxTime = currentSong?.duration ?? 0
        const clampedTime =
          maxTime > 0 ? Math.max(0, Math.min(maxTime, rawTime)) : Math.max(0, rawTime)
        seek(clampedTime).catch(createErrorHandler('歌词跳转'))
        useOperationLogStore.getState().log('歌词跳转', `→ ${clampedTime.toFixed(1)}s`)
      }
    },
    [
      seek,
      currentSong,
      lyricOffsetMs,
      syncCurrentLineTransform,
      immersiveStyleRef,
      lyricLinesRef,
      focusLockedRef,
      focusLineIndexRef,
      setFocusLocked,
      setFocusLineIndex,
      stopWheelInertia,
    ]
  )

  // 用户滚轮：临时手动浏览歌词（调整 manualOffset），停下后带一点滑行惯性，6 秒后恢复自动跟随
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      locateTransitionRef.current = null
      const limits = readManualLimits()
      const result = applyWheelWithRubberBand(manualOffsetRef.current, e.deltaY, limits)
      manualOffsetRef.current = result.offset
      overscrollRef.current = result.overscroll
      if (!isUserScrollingRef.current) {
        isUserScrollingRef.current = true
        setIsUserScrolling(true)
        // 仅在滚动开始时记录一次，避免日志爆炸
        useOperationLogStore
          .getState()
          .log('歌词滚动', '用户手动浏览', `lineIndex=${lineIndexRef.current}`)
      }
      wheelSchedulerRef.current?.requestFrame()
      wheelSchedulerRef.current?.scheduleResume()
      const allowInertia =
        e.deltaY !== 0 && !prefersReducedLyricsMotion() && !isLowPerformanceDevice()
      if (allowInertia) {
        wheelInertiaStateRef.current = accumulateLyricsWheelInertia(
          wheelInertiaStateRef.current,
          e.deltaY,
          performance.now()
        )
        // 惯性期间由滑行帧负责把偏移写回 DOM，滚轮停下并回弹后再调度越界回弹
        clearReboundTimer()
        startWheelInertia()
      } else {
        wheelInertiaStateRef.current = createLyricsWheelInertiaState()
        scheduleRebound()
      }
    },
    [readManualLimits, scheduleRebound, clearReboundTimer, startWheelInertia, lineIndexRef]
  )

  // 手动回到当前播放行：清除手动偏移，取消回弹/帧/恢复定时器，恢复自动跟随；
  // 按当前手动偏移距离生成的弹簧过渡（减速刹车 + 轻微过冲回弹）由自动跟随 effect 消费
  const handleResumeFollow = useCallback(() => {
    const distance = manualOffsetRef.current
    wheelSchedulerRef.current?.cancel()
    stopWheelInertia()
    clearReboundTimer()
    locateTransitionRef.current = getLyricsLocateTransition(
      distance,
      prefersReducedLyricsMotion(),
      isLowPerformanceDevice()
    ).transition
    manualOffsetRef.current = 0
    overscrollRef.current = 'none'
    releaseFocusLock()
    isUserScrollingRef.current = false
    setIsUserScrolling(false)
    useOperationLogStore.getState().log('歌词滚动', '手动归位', `lineIndex=${lineIndexRef.current}`)
  }, [clearReboundTimer, releaseFocusLock, lineIndexRef, stopWheelInertia])

  // 卸载时清理调度器与回弹定时器
  useEffect(() => {
    const scheduler = wheelSchedulerRef.current
    return () => {
      scheduler?.dispose()
      clearReboundTimer()
      if (wheelInertiaRafRef.current !== null) {
        cancelAnimationFrame(wheelInertiaRafRef.current)
        wheelInertiaRafRef.current = null
      }
    }
  }, [clearReboundTimer])

  return {
    lyricsContainerRef,
    contentRef,
    currentLineRef,
    isUserScrolling,
    style2Viewport,
    handleWheel,
    handleLyricClick,
    handleResumeFollow,
  }
}
