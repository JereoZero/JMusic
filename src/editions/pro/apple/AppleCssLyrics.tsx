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
import AppleBackdrop from './AppleBackdrop'
import { useApplePlayBounce } from './applePlayBounce'
import { useAppleSkipRoll } from './appleSkipRoll'
import { handleAppleControlClickCapture } from './applePressFeedback'
import { usePlayerStore } from '../../../stores/playerStore'
import { cn } from '../../../utils/cn'
import type { PlayMode } from '../../../types'
import type { LyricsAppleImmersiveProps } from '../../lyricsAppleTypes'
import {
  APPLE_BROWSE_RESUME_MS,
  APPLE_CSS_FOCUS_RATIO,
  APPLE_CSS_TILT_DEPTH_PROFILE,
  APPLE_CSS_TILT_PLANE_PROFILE,
  APPLE_TOKEN_MOTION_PROFILE,
  APPLE_TOKEN_MOTION_PROFILE_STRONG,
  appleSweepMaskPercent,
  appleTokenTransform,
  clampAppleBrowseTarget,
  computeAppleGlyphSweepFractions,
  computeAppleLineProgress,
  computeAppleRowDepth,
  computeAppleRowSweeps,
  computeAppleTiltMotion,
  computeAppleTokenMotion,
  createApplePlaybackClock,
  getAppleLineGlyphs,
  getAppleSpringParams,
  groupAppleVisualRowWidths,
  type AppleTiltMotionProfile,
  type AppleSweepGlyph,
  type ApplePlaybackClock,
  type AppleSpringParams,
  type AppleVisualTokenBox,
} from './appleCssMotion'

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

const MAX_MASK_ROWS = 4

/** 读取当前句实际折行后的视觉行宽度（以字形盒为基准，与 mask 和逐字时序共用同一组盒子） */
function measureActiveVisualRowWeights(lineEl: HTMLElement): number[] {
  const base = lineEl.querySelector<HTMLElement>('.lyrics-apple-line-text-base')
  if (!base) return [1]
  const glyphs = Array.from(base.querySelectorAll<HTMLElement>('.lyrics-apple-glyph'))
  if (glyphs.length === 0) return [1]
  const boxes: AppleVisualTokenBox[] = glyphs.map((glyph) => ({
    top: glyph.offsetTop,
    left: glyph.offsetLeft,
    width: glyph.offsetWidth,
  }))
  const computedLineHeight = Number.parseFloat(window.getComputedStyle(base).lineHeight)
  const lineHeight =
    Number.isFinite(computedLineHeight) && computedLineHeight > 0 ? computedLineHeight : 32
  const rowWidths = groupAppleVisualRowWidths(boxes, Math.max(4, lineHeight * 0.45))
  return rowWidths.length > 0 && rowWidths.length <= MAX_MASK_ROWS ? rowWidths : [1]
}

/**
 * 用真实布局后的字形盒子重算逐字过光起止时间：与 mask 前沿完全同一坐标系
 * （行前缀 + 字在视觉行内的位置 / 全部视觉行宽之和），避免用文本估算宽度或原始
 * 词时长导致的「光已经过去、字还没被拉起 / 光没到字先动」。无布局（jsdom）时回退节拍。
 */
function buildMeasuredAppleGlyphs(
  lineEl: HTMLElement,
  glyphs: AppleSweepGlyph[]
): AppleSweepGlyph[] {
  if (glyphs.length === 0) return glyphs
  const base = lineEl.querySelector<HTMLElement>('.lyrics-apple-line-text-base')
  if (!base) return glyphs
  const els = Array.from(base.querySelectorAll<HTMLElement>('.lyrics-apple-glyph'))
  if (els.length !== glyphs.length) return glyphs
  const boxes: AppleVisualTokenBox[] = els.map((el) => ({
    top: el.offsetTop,
    left: el.offsetLeft,
    width: el.offsetWidth,
  }))
  const computedLineHeight = Number.parseFloat(window.getComputedStyle(base).lineHeight)
  const lineHeight =
    Number.isFinite(computedLineHeight) && computedLineHeight > 0 ? computedLineHeight : 32
  const fractions = computeAppleGlyphSweepFractions(boxes, Math.max(4, lineHeight * 0.45))
  if (!fractions) return glyphs
  const lineStartMs = glyphs[0].startMs
  const durationMs = Math.max(1, glyphs[glyphs.length - 1].endMs - lineStartMs)
  return glyphs.map((glyph, index) => ({
    ...glyph,
    startMs: lineStartMs + durationMs * fractions[index].startFraction,
    endMs: lineStartMs + durationMs * fractions[index].endFraction,
  }))
}

function renderAppleLineContent(text: string, glyphs: AppleSweepGlyph[] | null) {
  if (!glyphs || glyphs.length === 0) return text
  // 外层按词块包成不折行的 .lyrics-apple-token（保留原来的词宽测量与英文不拆词换行），
  // 内层每个字形各自是一块 .lyrics-apple-glyph，由 rAF 分别写入拉扯 transform。
  const groups: Array<{ beadIndex: number; glyphs: AppleSweepGlyph[] }> = []
  for (const glyph of glyphs) {
    const last = groups[groups.length - 1]
    if (last && last.beadIndex === glyph.beadIndex) {
      last.glyphs.push(glyph)
    } else {
      groups.push({ beadIndex: glyph.beadIndex, glyphs: [glyph] })
    }
  }
  let glyphIndex = 0
  return groups.map((group) => (
    <span
      key={`${group.beadIndex}-${group.glyphs[0].startMs}`}
      className="lyrics-apple-token"
      data-apple-token={group.beadIndex}
      data-apple-token-emphasis={group.glyphs.some((glyph) => glyph.emphasis) ? '1' : undefined}
    >
      {group.glyphs.map((glyph) => {
        const index = glyphIndex
        glyphIndex += 1
        return (
          <span
            key={`${index}-${glyph.startMs}`}
            className={cn('lyrics-apple-glyph', glyph.emphasis && 'is-emphasis')}
            data-apple-glyph={index}
            data-apple-token-emphasis={glyph.emphasis ? '1' : undefined}
          >
            {glyph.text}
          </span>
        )
      })}
    </span>
  ))
}

/**
 * 样式 6 · Apple 原生歌词 · DOM + CSS Mask 扫光
 *
 * 技术路线：
 * - 文本完全走 DOM 排版，当前句用「底层半透明白字 + 上层纯白字 + 水平 CSS mask」做连续扫光；
 * - 当前行滚动用 rAF 物理弹簧直接写 transform，不触发逐帧 React 重渲染；
 * - 上下文行用距离计算 blur / opacity / scale 景深，换行时由 CSS transition 平滑收敛；
 * - 背景使用封面模糊图 + 专辑色流动色团，形成 Apple Music 的流体感；
 * - 扫光每帧直接读 playerStore 时间并在 250ms 样本之间线性外推，避免跟随后端 4Hz 跳动。
 *
 * 与后续 7–10 号的区别：本版是纯 DOM + CSS mask 的基准实现，不引入逐字节点、Canvas、SVG 或 WebGL。
 */
export default function AppleCssLyrics({
  appleCssVariant = '6-1',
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
  const tokenMotionProfile =
    appleCssVariant === '6-2' ? APPLE_TOKEN_MOTION_PROFILE_STRONG : APPLE_TOKEN_MOTION_PROFILE
  const tiltProfile: AppleTiltMotionProfile | null =
    appleCssVariant === '6-1-1'
      ? APPLE_CSS_TILT_PLANE_PROFILE
      : appleCssVariant === '6-1-2'
        ? APPLE_CSS_TILT_DEPTH_PROFILE
        : null
  const cssMotionMode: 'stretch' | 'tilt' | 'clean' = tiltProfile
    ? 'tilt'
    : appleCssVariant === '6-2-clean'
      ? 'clean'
      : 'stretch'
  const dataLyricsStyle =
    appleCssVariant === '6-2' || appleCssVariant === '6-2-clean'
      ? 'apple-css-2'
      : appleCssVariant === '6-1-1'
        ? 'apple-css-611'
        : appleCssVariant === '6-1-2'
          ? 'apple-css-612'
          : 'apple-css'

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

  const activeLine =
    activeIndex >= 0 && activeIndex < lyricLines.length ? lyricLines[activeIndex] : undefined
  const activeNextLine = activeIndex >= 0 ? lyricLines[activeIndex + 1] : undefined
  const activeGlyphs = useMemo(() => {
    if (!activeLine) return null
    const glyphs = getAppleLineGlyphs(activeLine, activeNextLine)
    if (glyphs.length === 0) return null
    return glyphs.map((glyph) => glyph.text).join('') === activeLine.text ? glyphs : null
  }, [activeLine, activeNextLine])

  const stageHeight = viewportSize.height > 0 ? viewportSize.height : 620
  const focusY = stageHeight * APPLE_CSS_FOCUS_RATIO

  const rootRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef<Array<HTMLDivElement | null>>([])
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

  // 播放时间平滑时钟：后端 currentTime 约 5Hz 更新，帧内按真实帧间隔推进，
  // 并把每次进度事件的微小误差平滑吸收，避免每 200ms 硬重置锚点造成微抖
  const playbackClockRef = useRef<ApplePlaybackClock | null>(null)
  if (playbackClockRef.current === null) {
    playbackClockRef.current = createApplePlaybackClock()
  }
  const lastSweepIndexRef = useRef(-1)
  const lastSweepPercentRef = useRef(-999)
  const tokenElsRef = useRef<{
    index: number
    base: HTMLElement[]
    sweep: HTMLElement[]
  }>({ index: -1, base: [], sweep: [] })
  const tokenMotionProfileRef = useRef(tokenMotionProfile)
  tokenMotionProfileRef.current = tokenMotionProfile
  const tiltProfileRef = useRef<AppleTiltMotionProfile | null>(tiltProfile)
  tiltProfileRef.current = tiltProfile
  const cssMotionModeRef = useRef(cssMotionMode)
  cssMotionModeRef.current = cssMotionMode
  const activeRowWeightsRef = useRef<{ index: number; weights: number[] }>({
    index: -1,
    weights: [1],
  })
  const activeGlyphMotionRef = useRef<{ index: number; glyphs: AppleSweepGlyph[] }>({
    index: -1,
    glyphs: [],
  })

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

  const applySweep = useCallback((index: number, progress: number) => {
    const row = rowRefs.current[index]
    if (row) {
      const layout = activeRowWeightsRef.current
      const weights =
        layout.index === index &&
        layout.weights.length > 0 &&
        layout.weights.length <= MAX_MASK_ROWS
          ? layout.weights
          : [1]
      const rowSweeps = computeAppleRowSweeps(weights, progress)
      const main = row.querySelector<HTMLElement>('.lyrics-apple-line-main')
      const mainHeight = main?.clientHeight ?? 0
      const rowHeight = weights.length > 0 ? mainHeight / weights.length : mainHeight
      for (let i = 0; i < MAX_MASK_ROWS; i += 1) {
        const active = i < weights.length
        row.style.setProperty(`--apple-mask-row${i}`, active ? '1' : '0')
        row.style.setProperty(`--apple-mask-h${i}`, active ? `${rowHeight.toFixed(2)}px` : '0px')
        row.style.setProperty(
          `--apple-mask-y${i}`,
          active ? `${(rowHeight * i).toFixed(2)}px` : '0px'
        )
        if (active) {
          row.style.setProperty(
            `--apple-sweep-${i}`,
            `${appleSweepMaskPercent(rowSweeps[i] ?? 0).toFixed(2)}%`
          )
        }
      }
    }
    lastSweepIndexRef.current = index
    lastSweepPercentRef.current = progress * 100
  }, [])

  /** 读取播放器时间；播放中按真实帧间隔平滑推进并吸收后端进度误差，暂停 / 明显 seek 直接对齐 */
  const samplePlaybackTime = useCallback((now: number): number => {
    const state = usePlayerStore.getState()
    const raw = Number.isFinite(state.currentTime) ? state.currentTime : 0
    const clock = playbackClockRef.current
    if (!clock) return raw
    return clock.sample(now, raw, state.isPlaying)
  }, [])

  const syncActiveTokenMotion = useCallback((time: number, idx: number, force = false) => {
    const tokenEls = tokenElsRef.current
    if (idx < 0 || tokenEls.index !== idx || tokenEls.base.length === 0) return
    const lines = linesRef.current
    const line = lines[idx]
    if (!line) return

    const clearMotionStyles = () => {
      for (const el of tokenEls.base) {
        if (el.style.transform) el.style.transform = ''
        if (el.style.textShadow) el.style.textShadow = ''
        delete el.dataset.appleTokenMotion
      }
      for (const el of tokenEls.sweep) {
        if (el.style.transform) el.style.transform = ''
        if (el.style.textShadow) el.style.textShadow = ''
        delete el.dataset.appleTokenMotion
      }
    }

    // 降低动态效果与 6-2 纯白光扫档：当前句字形不做任何形变/辉光，只保留扫光
    if (reducedMotionRef.current || cssMotionModeRef.current === 'clean') {
      clearMotionStyles()
      return
    }

    const scheduledGlyphs = getAppleLineGlyphs(line, lines[idx + 1])
    const measured = activeGlyphMotionRef.current
    const glyphs =
      measured.index === idx && measured.glyphs.length === scheduledGlyphs.length
        ? measured.glyphs
        : scheduledGlyphs
    const effectiveMs = time * 1000 - offsetMsRef.current
    const tiltProfileNow = tiltProfileRef.current
    const states =
      cssMotionModeRef.current === 'tilt' && tiltProfileNow
        ? computeAppleTiltMotion(glyphs, effectiveMs, tiltProfileNow)
        : computeAppleTokenMotion(glyphs, effectiveMs, tokenMotionProfileRef.current)
    const count = Math.min(states.length, tokenEls.base.length, tokenEls.sweep.length)
    for (let i = 0; i < count; i += 1) {
      const state = states[i]
      const skew = state.skewDeg ?? 0
      const rotateX = state.rotateXDeg ?? 0
      const motionKey = `${state.liftEm.toFixed(4)}|${state.scale.toFixed(4)}|${(state.scaleY ?? state.scale).toFixed(4)}|${state.glow.toFixed(3)}|${skew.toFixed(3)}|${rotateX.toFixed(3)}`
      const base = tokenEls.base[i]
      const sweep = tokenEls.sweep[i]
      const baseChanged = base && (force || base.dataset.appleTokenMotion !== motionKey)
      const sweepChanged = sweep && (force || sweep.dataset.appleTokenMotion !== motionKey)
      if (!baseChanged && !sweepChanged) continue
      const transform = appleTokenTransform(state, glyphs[i]?.text ?? '')
      // 白色光晕挂在未遮罩的 base 字形上；sweep 层有行矩形 mask，text-shadow 会被硬裁成直边背景板
      const glowShadow =
        state.glow > 0.005
          ? `0 2px 20px rgba(0, 0, 0, 0.36), 0 0 0.34em rgba(255, 255, 255, ${state.glow.toFixed(3)})`
          : ''
      if (baseChanged) {
        base.style.transform = transform
        base.style.textShadow = glowShadow
        base.dataset.appleTokenMotion = motionKey
      }
      if (sweepChanged) {
        sweep.style.transform = transform
        sweep.style.textShadow = ''
        sweep.dataset.appleTokenMotion = motionKey
      }
    }
  }, [])

  const syncActiveSweep = useCallback(
    (now: number, force = false) => {
      const lines = linesRef.current
      const idx = activeIndexRef.current
      if (idx < 0 || idx >= lines.length) {
        lastSweepIndexRef.current = -1
        return
      }
      const time = samplePlaybackTime(now)
      const progress = computeAppleLineProgress(
        lines[idx],
        lines[idx + 1],
        time,
        offsetMsRef.current
      )
      if (
        force ||
        lastSweepIndexRef.current !== idx ||
        Math.abs(progress * 100 - lastSweepPercentRef.current) > 0.06
      ) {
        applySweep(idx, progress)
      }
      syncActiveTokenMotion(time, idx, force)
    },
    [applySweep, samplePlaybackTime, syncActiveTokenMotion]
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

    syncActiveSweep(now, false)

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
      // 开启时清掉逐字位移/柔光；关闭时即使当前暂停，也立刻按真实播放时间补一帧逐字状态
      syncActiveSweep(performance.now(), true)
    }
    sync()
    media.addEventListener?.('change', sync)
    return () => media.removeEventListener?.('change', sync)
  }, [applyScrollTransform, syncActiveSweep])

  useEffect(() => {
    if (isPlaying) ensureLoop()
  }, [isPlaying, ensureLoop])

  // 暂停状态在同一句内拖动进度条时也要即时更新扫光与逐字状态（rAF 在暂停后会停表）
  useEffect(() => {
    const unsubscribe = usePlayerStore.subscribe((state, prev) => {
      if (!state.isPlaying && Math.abs(state.currentTime - prev.currentTime) > 1e-4) {
        syncActiveSweep(performance.now(), true)
      }
    })
    return unsubscribe
  }, [syncActiveSweep])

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

    const activeRow = activeIndex >= 0 ? rowRefs.current[activeIndex] : null
    tokenElsRef.current = activeRow
      ? {
          index: activeIndex,
          base: Array.from(
            activeRow.querySelectorAll<HTMLElement>(
              '.lyrics-apple-line-text-base .lyrics-apple-glyph'
            )
          ),
          sweep: Array.from(
            activeRow.querySelectorAll<HTMLElement>(
              '.lyrics-apple-line-text-sweep .lyrics-apple-glyph'
            )
          ),
        }
      : { index: -1, base: [], sweep: [] }
    activeRowWeightsRef.current = activeRow
      ? { index: activeIndex, weights: measureActiveVisualRowWeights(activeRow) }
      : { index: -1, weights: [1] }
    const activeLineForMeasure =
      activeIndex >= 0 && activeIndex < lyricLines.length ? lyricLines[activeIndex] : undefined
    activeGlyphMotionRef.current =
      activeRow && activeLineForMeasure
        ? {
            index: activeIndex,
            glyphs: buildMeasuredAppleGlyphs(
              activeRow,
              getAppleLineGlyphs(activeLineForMeasure, lyricLines[activeIndex + 1])
            ),
          }
        : { index: -1, glyphs: [] }

    syncActiveSweep(performance.now(), true)
  }, [
    lyricLines,
    activeIndex,
    focusIndex,
    viewportSize.width,
    viewportSize.height,
    basePx,
    scheduleScroll,
    syncActiveSweep,
  ])

  // 暂停状态下切换 6-1 / 6-2 或调整歌词偏移后，立即用新参数重算当前句逐字状态
  useLayoutEffect(() => {
    syncActiveSweep(performance.now(), true)
  }, [appleCssVariant, lyricOffsetMs, syncActiveSweep])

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
      data-lyrics-style={dataLyricsStyle}
      data-apple-lyrics="css"
      data-apple-css-variant={appleCssVariant}
      data-lyrics-playing={isPlaying ? 'true' : 'false'}
      data-play-flash={playFlash ?? undefined}
      data-play-action={playAction ?? undefined}
      data-drag-region
      data-context-hint
      onContextMenu={handleContextMenu}
      onClickCapture={handleAppleControlClickCapture}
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
      {/* 流体背景：封面模糊底图 + 专辑色流动色团 + 上下/左右暗角，切歌整幕交叉淡化 */}
      <AppleBackdrop coverSrc={coverSrc} coverWash={coverWash} panelColor={palette.panel} />

      <div className="lyrics-apple-stage relative z-10 flex h-full w-full">
        <aside className="lyrics-apple-left">
          <div className="lyrics-apple-left-main">
            <button
              type="button"
              data-no-drag
              onClick={handlePlayPause}
              aria-label={isPlaying ? '暂停播放' : '继续播放'}
              className="lyrics-apple-cover"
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
                    size={isLiked ? 22 : 21}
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
                        <span className="lyrics-apple-line-text lyrics-apple-line-text-base">
                          {renderAppleLineContent(line.text, isActive ? activeGlyphs : null)}
                        </span>
                        {isActive ? (
                          <span
                            aria-hidden="true"
                            className="lyrics-apple-line-text lyrics-apple-line-text-sweep"
                          >
                            {renderAppleLineContent(line.text, activeGlyphs)}
                          </span>
                        ) : null}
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
