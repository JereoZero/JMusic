import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { colord } from 'colord'
import { Heart } from 'lucide-react'
import ProgressBar from '../../../components/player/ProgressBar'
import LyricsCoverArt from '../../../components/player/lyrics/LyricsCoverArt'
import Tooltip from '../../../components/Tooltip'
import PlayModeIcon from '../../../components/player/PlayModeIcon'
import AppleSkipIcon from './AppleSkipIcon'
import { useApplePlayBounce } from './applePlayBounce'
import { useAppleSkipRoll } from './appleSkipRoll'
import { usePlayerStore } from '../../../stores/playerStore'
import { cn } from '../../../utils/cn'
import type { PlayMode } from '../../../types'
import type { LyricsAppleImmersiveProps } from '../../lyricsAppleTypes'
import {
  APPLE_BROWSE_RESUME_MS,
  APPLE_CSS_FOCUS_RATIO,
  clampAppleBrowseTarget,
  computeAppleRowDepth,
  getAppleSpringParams,
  type AppleSpringParams,
} from './appleCssMotion'
import {
  buildAppleTokenTimeline,
  computeAppleTokenGlow,
  computeAppleTokenProgress,
} from './appleTokenMotion'

interface RowMetric {
  top: number
  height: number
}

const APPLE_PLAY_MODE_META: Record<PlayMode, { label: string; description?: string }> = {
  list: { label: '顺序播放' },
  loop: { label: '单曲循环' },
  shuffle: { label: '随机播放' },
  hot: { label: '随机热播', description: '增加高播放次数歌曲的权重' },
}

/**
 * 样式 7 · Apple 原生歌词 · DOM 逐词 Token 版
 *
 * 技术路线：
 * - 当前句按词拆成独立 DOM Token（增强 LRC `<mm:ss.xx>` 词级时间），每个词按真实词时间
 *   独立完成从半透明白到纯白的点亮并叠加柔光，不再用整行水平 mask 扫光；
 * - 普通行级 LRC 没有词时间时回退为整行单 Token，只按整行真实句长进度整体点亮，
 *   不按字数猜逐字时间；
 * - 滚动弹簧、上下文景深、背景与左侧播控沿用 Apple 系共通舞台；
 * - 所有 Token 的每帧进度直接写 CSS 变量，不触发 React 重渲染。
 */
export default function AppleTokenLyrics({
  palette,
  accent,
  styleVars,
  coverSrc,
  title,
  album,
  artist,
  artistNames,
  isPlaying,
  duration,
  leaving,
  suppressEnter = false,
  closing,
  lyricLines,
  lineIndex,
  lyricOffsetMs,
  isLoading,
  lyricsFading,
  lyricFontSize,
  onContextMenu,
  onCoverClick,
  onOpenAlbum,
  onOpenArtist,
  onPrev,
  onNext,
  playMode,
  onCyclePlayMode,
  isLiked,
  onToggleLike,
  onSeek,
  controls,
  actions,
  topControls,
  fontMenuPortal,
}: LyricsAppleImmersiveProps) {
  // 本地点击焦点：点击远处歌词后立即高亮目标行，等播放器 seek 回流 lineIndex 后自然交还
  const [localFocusIndex, setLocalFocusIndex] = useState<number | null>(null)
  const [isBrowsing, setIsBrowsing] = useState(false)
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
  const [playFlash, triggerPlayBounce, playAction] = useApplePlayBounce(isPlaying)
  const [skipFlash, triggerSkipRoll] = useAppleSkipRoll()

  const activeIndex =
    localFocusIndex !== null && localFocusIndex >= 0 && localFocusIndex < lyricLines.length
      ? localFocusIndex
      : lineIndex
  const hasActive = activeIndex >= 0 && activeIndex < lyricLines.length
  const focusIndex = hasActive ? activeIndex : lyricLines.length > 0 ? 0 : -1
  const basePx = Math.max(22, Math.min(42, Math.round(lyricFontSize * 1.38)))
  const playModeMeta = APPLE_PLAY_MODE_META[playMode]
  const likedColor = (() => {
    const parsed = colord(accent)
    if (!parsed.isValid()) return '#ffffff'
    const hsl = parsed.toHsl()
    if (hsl.s < 12) return '#ffffff'
    return colord({ h: hsl.h, s: Math.max(hsl.s, 86), l: 68 }).toHex()
  })()
  const activeLine = hasActive ? lyricLines[activeIndex] : undefined
  const activeTokens = useMemo(
    () =>
      buildAppleTokenTimeline(
        activeLine,
        activeIndex >= 0 ? lyricLines[activeIndex + 1] : undefined
      ),
    [activeLine, lyricLines, activeIndex]
  )

  const stageHeight = viewportSize.height > 0 ? viewportSize.height : 620
  const focusY = stageHeight * APPLE_CSS_FOCUS_RATIO

  const rootRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef<Array<HTMLDivElement | null>>([])
  const tokenRefsRef = useRef<Array<HTMLSpanElement | null>>([])
  const metricsRef = useRef<RowMetric[]>([])
  const maxScrollRef = useRef(0)
  const autoTargetRef = useRef(0)
  const targetRef = useRef(0)
  const scrollRef = useRef(0)
  const velocityRef = useRef(0)
  const settledRef = useRef(true)
  const springRef = useRef<AppleSpringParams>(getAppleSpringParams(null))
  const rafRef = useRef<number | null>(null)
  const lastFramePerfRef = useRef(0)
  const tickRef = useRef<(now: number) => void>(() => {})
  const isBrowsingRef = useRef(false)
  const browseTimerRef = useRef<number | null>(null)
  const localFocusTimerRef = useRef<number | null>(null)
  const reducedMotionRef = useRef(false)

  // 每帧动画读取最新 props / 播放时间的镜像，不依赖闭包
  const activeIndexRef = useRef(activeIndex)
  const linesRef = useRef(lyricLines)
  const offsetMsRef = useRef(lyricOffsetMs)
  const isPlayingRef = useRef(isPlaying)
  const stageHeightRef = useRef(stageHeight)
  const focusYRef = useRef(focusY)
  activeIndexRef.current = activeIndex
  linesRef.current = lyricLines
  offsetMsRef.current = lyricOffsetMs
  isPlayingRef.current = isPlaying
  stageHeightRef.current = stageHeight
  focusYRef.current = focusY

  // 逐词 Token 时间线与帧内进度缓存：后端 currentTime 4Hz 更新，帧内用 performance.now 补间
  const activeTokensRef = useRef(activeTokens)
  activeTokensRef.current = activeTokens
  const lastRawTimeRef = useRef<number | null>(null)
  const timeAnchorRef = useRef({ time: 0, perf: 0 })
  const lastTokenProgressRef = useRef<number[]>([])

  const prevLayoutRef = useRef<{
    lines: typeof lyricLines
    width: number
    height: number
    basePx: number
  } | null>(null)

  const clearBrowseTimer = useCallback(() => {
    if (browseTimerRef.current !== null) {
      window.clearTimeout(browseTimerRef.current)
      browseTimerRef.current = null
    }
  }, [])

  const clearLocalFocusTimer = useCallback(() => {
    if (localFocusTimerRef.current !== null) {
      window.clearTimeout(localFocusTimerRef.current)
      localFocusTimerRef.current = null
    }
  }, [])

  const applyScrollTransform = useCallback(() => {
    const el = contentRef.current
    if (el) {
      el.style.transform = `translate3d(0, ${(-scrollRef.current).toFixed(2)}px, 0)`
    }
  }, [])

  /** 读取播放器时间；播放中在 250ms 样本之间外推，暂停 / seek 时直接回落到真实时间 */
  const samplePlaybackTime = useCallback((now: number): number => {
    const state = usePlayerStore.getState()
    const raw = Number.isFinite(state.currentTime) ? state.currentTime : 0
    if (lastRawTimeRef.current === null || Math.abs(raw - lastRawTimeRef.current) > 1e-4) {
      lastRawTimeRef.current = raw
      timeAnchorRef.current = { time: raw, perf: now }
    }
    if (!state.isPlaying) {
      return raw
    }
    const elapsed = Math.max(0, (now - timeAnchorRef.current.perf) / 1000)
    return Math.min(timeAnchorRef.current.time + elapsed, raw + 0.35)
  }, [])

  const syncActiveTokens = useCallback(
    (now: number, force = false) => {
      const tokens = activeTokensRef.current
      if (tokens.length === 0) return
      const time = samplePlaybackTime(now)
      const last = lastTokenProgressRef.current
      for (let i = 0; i < tokens.length; i += 1) {
        const el = tokenRefsRef.current[i]
        if (!el) continue
        const progress = computeAppleTokenProgress(tokens[i], time, offsetMsRef.current)
        const previous = last[i]
        if (!force && previous !== undefined && Math.abs(progress - previous) < 0.004) continue
        last[i] = progress
        el.style.setProperty('--apple-token-progress', progress.toFixed(3))
        el.style.setProperty('--apple-token-glow', computeAppleTokenGlow(progress).toFixed(3))
      }
    },
    [samplePlaybackTime]
  )

  const ensureLoop = useCallback(() => {
    if (rafRef.current !== null) return
    if (typeof requestAnimationFrame !== 'function') return
    lastFramePerfRef.current = performance.now()
    rafRef.current = requestAnimationFrame((now) => tickRef.current(now))
  }, [])

  // 每帧：先推进滚动物理弹簧，再同步当前句扫光；暂停且弹簧稳定后自动停表
  tickRef.current = (now: number) => {
    rafRef.current = null
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFramePerfRef.current) / 1000))
    lastFramePerfRef.current = now

    if (!settledRef.current) {
      const params = springRef.current
      const target = targetRef.current
      const displacement = scrollRef.current - target
      const force = -params.stiffness * displacement - params.damping * velocityRef.current
      velocityRef.current += (force / params.mass) * dt
      scrollRef.current += velocityRef.current * dt
      if (Math.abs(scrollRef.current - target) < 0.25 && Math.abs(velocityRef.current) < 3) {
        scrollRef.current = target
        velocityRef.current = 0
        settledRef.current = true
      }
      applyScrollTransform()
    }

    syncActiveTokens(now, false)

    if (isPlayingRef.current || !settledRef.current) {
      lastFramePerfRef.current = now
      rafRef.current = requestAnimationFrame((nextNow) => tickRef.current(nextNow))
    }
  }

  const scheduleScroll = useCallback(
    (target: number, options?: { immediate?: boolean; gapMs?: number | null; fast?: boolean }) => {
      const clamped = clampAppleBrowseTarget(target, 0, maxScrollRef.current)
      targetRef.current = clamped
      if (options?.immediate || reducedMotionRef.current) {
        scrollRef.current = clamped
        velocityRef.current = 0
        settledRef.current = true
        applyScrollTransform()
        return
      }
      velocityRef.current = 0
      springRef.current = getAppleSpringParams(options?.fast ? 240 : (options?.gapMs ?? null))
      settledRef.current = false
      ensureLoop()
    },
    [applyScrollTransform, ensureLoop]
  )

  // 视口尺寸监听：供滚动目标与内容上下留白计算
  useLayoutEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const measure = () => {
      const width = el.clientWidth
      const height = el.clientHeight
      setViewportSize((prev) =>
        Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
          ? prev
          : { width, height }
      )
    }
    measure()
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null
    observer?.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  // 初始与系统「减少动态效果」监听
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      reducedMotionRef.current = media.matches
      if (media.matches && !settledRef.current) {
        scrollRef.current = targetRef.current
        velocityRef.current = 0
        settledRef.current = true
        applyScrollTransform()
      }
    }
    sync()
    media.addEventListener?.('change', sync)
    return () => media.removeEventListener?.('change', sync)
  }, [applyScrollTransform])

  useEffect(() => {
    if (isPlaying) ensureLoop()
  }, [isPlaying, ensureLoop])

  // 清理全部定时器与动画帧
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      clearBrowseTimer()
      clearLocalFocusTimer()
    }
  }, [clearBrowseTimer, clearLocalFocusTimer])

  // 歌词替换（切歌 / 刷新）时退出点击焦点与浏览态，避免旧行号落到新歌词上
  useEffect(() => {
    setLocalFocusIndex(null)
    clearLocalFocusTimer()
    setIsBrowsing(false)
    isBrowsingRef.current = false
    clearBrowseTimer()
  }, [lyricLines, clearBrowseTimer, clearLocalFocusTimer])

  // 点击行后 seek 回流：lineIndex 追到点击行时把本地焦点自然交还
  useEffect(() => {
    if (localFocusIndex !== null && localFocusIndex === lineIndex) {
      setLocalFocusIndex(null)
      clearLocalFocusTimer()
    }
  }, [lineIndex, localFocusIndex, clearLocalFocusTimer])

  // 测量所有歌词行并更新自动跟随目标；只有行集合 / 尺寸 / 字号变化时才直接吸附，
  // 换行只改目标，由弹簧把新旧当前句平滑送到焦点锚点。
  useLayoutEffect(() => {
    const metrics: RowMetric[] = []
    for (let i = 0; i < lyricLines.length; i += 1) {
      const el = rowRefs.current[i]
      metrics.push(el ? { top: el.offsetTop, height: el.offsetHeight } : { top: 0, height: 0 })
    }
    metricsRef.current = metrics

    const last =
      metrics.length > 0 ? metrics[metrics.length - 1].top + metrics[metrics.length - 1].height : 0
    const currentFocusY = stageHeightRef.current * APPLE_CSS_FOCUS_RATIO
    const maxScroll = Math.max(0, last - currentFocusY)
    maxScrollRef.current = maxScroll

    const targetIdx = focusIndex >= 0 && focusIndex < lyricLines.length ? focusIndex : -1
    const metric = targetIdx >= 0 ? metrics[targetIdx] : undefined
    const target = clampAppleBrowseTarget(metric ? metric.top - currentFocusY : 0, 0, maxScroll)
    autoTargetRef.current = target

    const prev = prevLayoutRef.current
    const structural =
      !prev ||
      prev.lines !== lyricLines ||
      prev.width !== viewportSize.width ||
      prev.height !== viewportSize.height ||
      prev.basePx !== basePx
    prevLayoutRef.current = {
      lines: lyricLines,
      width: viewportSize.width,
      height: viewportSize.height,
      basePx,
    }

    if (!isBrowsingRef.current) {
      const currentLine = activeIndex >= 0 ? lyricLines[activeIndex] : undefined
      const nextLine = activeIndex >= 0 ? lyricLines[activeIndex + 1] : lyricLines[0] // 前奏阶段参考第一句
      const gapMs = currentLine && nextLine ? nextLine.time - currentLine.time : null
      const farJump = Math.abs(target - scrollRef.current) > stageHeightRef.current * 1.35
      if (structural) {
        scheduleScroll(target, { immediate: true })
      } else {
        scheduleScroll(target, { gapMs, fast: farJump })
      }
    }

    syncActiveTokens(performance.now(), true)
  }, [
    lyricLines,
    activeIndex,
    focusIndex,
    activeTokens,
    viewportSize.width,
    viewportSize.height,
    basePx,
    scheduleScroll,
    syncActiveTokens,
  ])

  // 歌词视口滚轮浏览：停止 4 秒后弹簧回到当前句；使用非 passive 监听阻止页面滚动
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const delta = e.deltaMode === 1 ? e.deltaY * 36 : e.deltaY
      if (!Number.isFinite(delta) || delta === 0) return
      e.preventDefault()

      if (!isBrowsingRef.current) {
        isBrowsingRef.current = true
        setIsBrowsing(true)
        // 从当前视觉位置接管，避免弹簧还没收敛时跳回上一目标
        targetRef.current = scrollRef.current
      }
      const next = clampAppleBrowseTarget(targetRef.current + delta * 1.08, 0, maxScrollRef.current)
      targetRef.current = next
      if (reducedMotionRef.current) {
        scrollRef.current = next
        velocityRef.current = 0
        settledRef.current = true
        applyScrollTransform()
      } else {
        springRef.current = getAppleSpringParams(480)
        settledRef.current = false
        ensureLoop()
      }

      clearBrowseTimer()
      browseTimerRef.current = window.setTimeout(() => {
        browseTimerRef.current = null
        isBrowsingRef.current = false
        setIsBrowsing(false)
        const target = autoTargetRef.current
        targetRef.current = target
        velocityRef.current = 0
        if (reducedMotionRef.current) {
          scrollRef.current = target
          settledRef.current = true
          applyScrollTransform()
        } else {
          springRef.current = getAppleSpringParams(900)
          settledRef.current = false
          ensureLoop()
        }
      }, APPLE_BROWSE_RESUME_MS)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [applyScrollTransform, clearBrowseTimer, ensureLoop])

  const handleLineClick = useCallback(
    (index: number) => {
      const line = lyricLines[index]
      if (!line) return
      clearBrowseTimer()
      isBrowsingRef.current = false
      setIsBrowsing(false)
      setLocalFocusIndex(index)
      clearLocalFocusTimer()
      localFocusTimerRef.current = window.setTimeout(() => {
        localFocusTimerRef.current = null
        setLocalFocusIndex(null)
      }, APPLE_BROWSE_RESUME_MS)

      const metric = metricsRef.current[index]
      if (metric) {
        const target = clampAppleBrowseTarget(
          metric.top - focusYRef.current,
          0,
          maxScrollRef.current
        )
        scheduleScroll(target, { gapMs: 260 })
      }
      try {
        const pending = onSeek(line.time / 1000)
        if (pending && typeof (pending as Promise<void>).catch === 'function') {
          void (pending as Promise<void>).catch(() => {})
        }
      } catch {
        // seek 失败时保留当前歌词状态，不打断交互
      }
    },
    [lyricLines, clearBrowseTimer, clearLocalFocusTimer, scheduleScroll, onSeek]
  )

  const coverWash = useMemo(() => {
    const safeAccent = colord(accent).isValid() ? accent : '#7fb4ff'
    return {
      primary: colord(safeAccent).alpha(0.68).toRgbString(),
      secondary: colord(safeAccent).rotate(48).lighten(0.18).alpha(0.48).toRgbString(),
      deep: colord(palette.canvas).darken(0.12).alpha(0.46).toRgbString(),
    }
  }, [accent, palette.canvas])

  const handleContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    onContextMenu?.(e)
  }

  // 播放键与专辑封面点击：立即触发播放/暂停弹动反馈，不等异步播放状态回流
  const handlePlayPause = useCallback(() => {
    triggerPlayBounce()
    onCoverClick()
  }, [onCoverClick, triggerPlayBounce])

  return (
    <div
      ref={rootRef}
      data-lyrics-mode="immersive"
      data-lyrics-style="apple-token"
      data-apple-lyrics="token"
      data-lyrics-playing={isPlaying ? 'true' : 'false'}
      data-play-flash={playFlash ?? undefined}
      data-play-action={playAction ?? undefined}
      data-drag-region
      data-context-hint
      onContextMenu={handleContextMenu}
      className={cn(
        'lyrics-apple-root fixed inset-0 z-[90] overflow-hidden select-none',
        leaving ? 'lyrics-apple-leave' : suppressEnter ? undefined : 'lyrics-apple-enter',
        closing && 'pointer-events-none opacity-0'
      )}
      style={
        {
          ...styleVars,
          '--apple-base': `${basePx}px`,
          backgroundColor: palette.canvas,
        } as CSSProperties
      }
    >
      {/* 流体背景：封面模糊底图 + 专辑色流动色团 + 上下/左右暗角 */}
      <div aria-hidden="true" className="lyrics-apple-backdrop">
        {coverSrc ? (
          <LyricsCoverArt
            coverSrc={coverSrc}
            title=""
            imageClassName="lyrics-apple-backdrop-cover"
            placeholderIconClassName="lyrics-apple-backdrop-icon"
          />
        ) : null}
        <div
          className="lyrics-apple-backdrop-wash"
          style={{
            backgroundImage: `radial-gradient(72% 82% at 16% 28%, ${coverWash.primary} 0%, transparent 64%), radial-gradient(64% 72% at 84% 74%, ${coverWash.secondary} 0%, transparent 68%), linear-gradient(118deg, ${coverWash.deep} 0%, transparent 46%, ${colord(palette.panel).alpha(0.42).toRgbString()} 100%)`,
          }}
        />
        <div
          className="lyrics-apple-backdrop-blob lyrics-apple-backdrop-blob-a"
          style={{ backgroundColor: coverWash.primary }}
        />
        <div
          className="lyrics-apple-backdrop-blob lyrics-apple-backdrop-blob-b"
          style={{ backgroundColor: coverWash.secondary }}
        />
        <div className="lyrics-apple-backdrop-vignette" />
      </div>

      <div className="lyrics-apple-stage relative z-10 flex h-full w-full">
        <aside className="lyrics-apple-left">
          <div className="lyrics-apple-left-main">
            <button
              type="button"
              data-no-drag
              onClick={handlePlayPause}
              aria-label={isPlaying ? '暂停播放' : '继续播放'}
              className="lyrics-apple-cover dock-hover-scale [--dock-hover-scale:1.018] [--dock-press-scale:0.975]"
            >
              <LyricsCoverArt
                coverSrc={coverSrc}
                title={title}
                imageClassName="lyrics-apple-cover-img"
                placeholderIconClassName="lyrics-apple-cover-icon"
              />
            </button>

            <div className="lyrics-apple-meta">
              <div className="lyrics-apple-title" title={title}>
                {title || '未知歌曲'}
              </div>
              {artistNames.length > 0 ? (
                <div className="lyrics-apple-artists">
                  {artistNames.map((name, index) => (
                    <span key={name}>
                      {index > 0 ? <span className="lyrics-apple-meta-sep"> & </span> : null}
                      <button
                        type="button"
                        data-no-drag
                        onClick={onOpenArtist(name)}
                        className="lyrics-apple-meta-link"
                      >
                        {name}
                      </button>
                    </span>
                  ))}
                </div>
              ) : artist ? (
                <div className="lyrics-apple-artists">
                  <button
                    type="button"
                    data-no-drag
                    onClick={onOpenArtist(artist)}
                    className="lyrics-apple-meta-link"
                  >
                    {artist}
                  </button>
                </div>
              ) : null}
              {album ? (
                <button
                  type="button"
                  data-no-drag
                  onClick={onOpenAlbum}
                  className="lyrics-apple-album lyrics-apple-meta-link"
                  title={album}
                >
                  {album}
                </button>
              ) : null}
            </div>
          </div>

          <div className="lyrics-apple-left-dock">
            <div className="lyrics-apple-transport">
              <Tooltip label={playModeMeta.label} description={playModeMeta.description} side="top">
                <button
                  type="button"
                  data-no-drag
                  aria-label={playModeMeta.label}
                  onClick={onCyclePlayMode}
                  className="lyrics-apple-transport-aux lyrics-apple-mode dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]"
                >
                  <PlayModeIcon mode={playMode} size={20} strokeWidth={2.15} />
                </button>
              </Tooltip>
              <Tooltip label="上一首" side="top">
                <button
                  type="button"
                  data-no-drag
                  aria-label="上一首"
                  data-skip-flash={skipFlash?.direction === 'prev' ? skipFlash.id : undefined}
                  data-skip-direction={skipFlash?.direction === 'prev' ? 'prev' : undefined}
                  onClick={() => {
                    triggerSkipRoll('prev')
                    onPrev()
                  }}
                  className="lyrics-apple-skip dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]"
                >
                  <span className="lyrics-apple-skip-glyph" aria-hidden="true">
                    <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-current">
                      <AppleSkipIcon direction="prev" />
                    </span>
                    <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-next">
                      <AppleSkipIcon direction="prev" />
                    </span>
                  </span>
                </button>
              </Tooltip>
              <Tooltip label={isPlaying ? '暂停' : '播放'} side="top">
                <button
                  type="button"
                  data-no-drag
                  data-playing={isPlaying ? 'true' : 'false'}
                  aria-label={isPlaying ? '暂停播放' : '继续播放'}
                  onClick={handlePlayPause}
                  className="lyrics-apple-play dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.92]"
                >
                  <span className="lyrics-apple-play-glyph" aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip label="下一首" side="top">
                <button
                  type="button"
                  data-no-drag
                  aria-label="下一首"
                  data-skip-flash={skipFlash?.direction === 'next' ? skipFlash.id : undefined}
                  data-skip-direction={skipFlash?.direction === 'next' ? 'next' : undefined}
                  onClick={() => {
                    triggerSkipRoll('next')
                    onNext()
                  }}
                  className="lyrics-apple-skip dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]"
                >
                  <span className="lyrics-apple-skip-glyph" aria-hidden="true">
                    <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-current">
                      <AppleSkipIcon direction="next" />
                    </span>
                    <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-next">
                      <AppleSkipIcon direction="next" />
                    </span>
                  </span>
                </button>
              </Tooltip>
              <Tooltip label={isLiked ? '取消喜欢' : '添加到喜欢'} side="top">
                <button
                  type="button"
                  data-no-drag
                  aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
                  aria-pressed={isLiked}
                  onClick={onToggleLike}
                  className={cn(
                    'lyrics-apple-transport-aux lyrics-apple-like dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]',
                    isLiked && 'is-active'
                  )}
                  style={isLiked ? { color: likedColor } : undefined}
                >
                  <Heart
                    className="lyrics-apple-like-icon"
                    size={isLiked ? 20 : 19}
                    strokeWidth={isLiked ? 2.4 : 2.05}
                    fill={isLiked ? 'currentColor' : 'none'}
                  />
                </button>
              </Tooltip>
            </div>

            <div className="lyrics-apple-progress">
              <ProgressBar
                duration={duration}
                onSeek={(time) => {
                  const pending = onSeek(time)
                  if (pending && typeof (pending as Promise<void>).catch === 'function') {
                    return (pending as Promise<void>).catch(() => {})
                  }
                  return pending
                }}
                accentColor="#ffffff"
                tone="light"
              />
            </div>

            <div className="lyrics-apple-utility" data-no-drag>
              <div className="lyrics-apple-utility-actions">{actions}</div>
              <div className="lyrics-apple-utility-controls">{controls}</div>
            </div>
          </div>
        </aside>

        <section
          aria-label="歌词"
          className={cn(
            'lyrics-apple-right',
            isBrowsing && 'is-browsing',
            lyricsFading && 'is-swapping'
          )}
        >
          <div ref={viewportRef} className="lyrics-apple-lyrics" data-apple-lyrics-viewport>
            {lyricLines.length === 0 ? (
              <div className="lyrics-apple-empty">{isLoading ? '正在加载歌词…' : '暂无歌词'}</div>
            ) : (
              <div
                ref={contentRef}
                className="lyrics-apple-content"
                style={{
                  paddingTop: Math.round(focusY),
                  paddingBottom: Math.round(stageHeight * 0.62),
                }}
              >
                {lyricLines.map((line, index) => {
                  const isActive = hasActive && index === activeIndex
                  const direction: 'past' | 'future' | 'active' = isActive
                    ? 'active'
                    : hasActive
                      ? index < activeIndex
                        ? 'past'
                        : 'future'
                      : 'future'
                  const distance = isActive
                    ? 0
                    : hasActive
                      ? Math.abs(index - activeIndex)
                      : Math.abs(index - focusIndex) + 1
                  const depth = computeAppleRowDepth(distance, direction)
                  const rowStyle = {
                    '--apple-blur': depth.filtered ? `${depth.blur}px` : '0px',
                    '--apple-opacity': depth.opacity,
                    '--apple-scale': depth.scale,
                  } as CSSProperties

                  return (
                    <div
                      key={`${line.time}-${index}`}
                      ref={(el) => {
                        rowRefs.current[index] = el
                      }}
                      data-line-index={index}
                      data-apple-line-index={index}
                      data-apple-line-state={
                        isActive ? 'active' : direction === 'past' ? 'past' : 'future'
                      }
                      onClick={() => handleLineClick(index)}
                      className={cn(
                        'lyrics-apple-line',
                        isActive && 'is-active',
                        direction === 'past' && 'is-past',
                        direction === 'future' && 'is-future'
                      )}
                      style={rowStyle}
                    >
                      <div className="lyrics-apple-line-main">
                        {isActive ? (
                          <span className="lyrics-apple-line-text lyrics-apple-token-line">
                            {activeTokens.map((token, tokenIndex) => (
                              <span
                                key={`${token.startMs}-${tokenIndex}`}
                                ref={(el) => {
                                  tokenRefsRef.current[tokenIndex] = el
                                }}
                                data-apple-token
                                data-apple-token-index={tokenIndex}
                                className="lyrics-apple-token"
                              >
                                {token.text}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="lyrics-apple-line-text lyrics-apple-line-text-base">
                            {line.text}
                          </span>
                        )}
                      </div>
                      {line.translation ? (
                        <div className="lyrics-apple-line-translation">{line.translation}</div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {topControls}
      {fontMenuPortal}
    </div>
  )
}
