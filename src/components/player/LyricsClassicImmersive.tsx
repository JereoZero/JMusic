import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { Pause, Play } from 'lucide-react'
import { colord } from 'colord'
import { cn } from '../../utils/cn'
import ProgressBar from './ProgressBar'
import Tooltip from '../Tooltip'
import LyricsCoverArt from './lyrics/LyricsCoverArt'
import LyricsCoverHoverBadge from './lyrics/LyricsCoverHoverBadge'
import LyricsSkipIcon from './lyrics/LyricsSkipIcon'
import { useLyricsSkipRoll } from './lyrics/useLyricsSkipRoll'

export type LyricsImmersiveStageVariant = 'classic' | 'lightfield' | 'vinyl'

export interface LyricsClassicImmersiveProps {
  /** 10 系舞台变体：classic=旧版保留分支（现样式 1 已转到 lightfield）；lightfield=光场版（暂停光盘弹出）；vinyl=12 黑胶舞台版（整盘旋转） */
  variant?: LyricsImmersiveStageVariant
  accent: string
  accentGlow: string
  accentSoft: string
  /** 兼容旧布局参数；P4 布局不再渲染底部播放条 */
  playBg?: string
  styleVars: CSSProperties
  /** 未平滑的专辑强调色，用于构建稳定的光场背景并在切歌时交叉淡入 */
  fieldAccent?: string
  bgColor: string
  coverSrc: string | null
  title: string
  album: string
  albumRaw: string
  artist: string
  artistNames: string[]
  isPlaying: boolean
  isPaused: boolean
  duration: number
  leaving: boolean
  suppressEnter?: boolean
  closing: boolean
  onExit?: () => void
  /** 底栏封面缩略图退出按钮文案（旧布局参数，保留以兼容调用方） */
  dockExitLabel?: string
  dockExitAriaLabel?: string
  onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void
  onCoverClick: () => void
  onOpenAlbum: (e: MouseEvent) => void
  onOpenArtist: (name: string) => (e: MouseEvent) => void
  onPrev: () => void
  onNext: () => void
  onSeek: (time: number) => void | Promise<void>
  lyricsPane: ReactNode
  /** 旧布局字号按钮 / 喜欢与随机按钮；P4 不再渲染，字号仍可在整窗右键菜单调整 */
  controls?: ReactNode
  actions?: ReactNode
  topControls: ReactNode
  fontMenuPortal: ReactNode
}

/**
 * P4 光场背景（对齐设计稿 bg-a）：暖色侧光 + 专辑强调色冷光 + 深色渐变底 + 柔光纱幕。
 * 切歌时用两层背景做 900ms 透明度交叉淡入，颜色只在切歌时切一次，不做逐帧大面积重绘。
 */
const P4_FIELD_CROSSFADE_MS = 900
const P4_COVER_CROSSFADE_MS = 560
const P4_FIELD_DEFAULT_ACCENT = '#7acbe8'

interface P4FieldPalette {
  accent: string
  warm: string
  /** 左上主侧光：设计稿中青/紫轨用暖侧光，蓝轨改用浅蓝侧光，避免蓝底叠暖桃发脏 */
  key: string
  /** 深色底光：用于底部光池与深色渐变底，避免整屏被亮强调色洗成一片 */
  deep: string
}

/**
 * 对齐设计稿 bg-a 的三组色板关系：
 * - 冷光保持高饱和的专辑色相（紫/蓝/青分别对应设计稿 track2/3/1 的亮度）；
 * - 底部光池与渐变底用同色相的深色，而不是亮色叠加，保证画面底部与边角足够深；
 * - 暖光按冷光色相配对：紫配暖橙、青配暖桃；蓝轨按设计稿 track3 改用浅蓝主侧光 + 暖杏底光，
 *   避免蓝底顶部覆盖大面积暖桃发灰。
 */
function buildP4FieldPalette(input?: string): P4FieldPalette {
  let base = colord(input ?? P4_FIELD_DEFAULT_ACCENT)
  if (!base.isValid()) base = colord(P4_FIELD_DEFAULT_ACCENT)
  let hsl = base.toHsl()
  if (hsl.s < 8) {
    base = colord(P4_FIELD_DEFAULT_ACCENT)
    hsl = base.toHsl()
  }
  let glowHue = hsl.h
  if (glowHue < 85 || glowHue >= 315) {
    // 暖色封面用蓝紫冷光做对比，避免整屏只剩同色系
    glowHue = (glowHue + 205) % 360
  } else if (glowHue < 160) {
    glowHue = (glowHue + 35) % 360
  }
  const isViolet = glowHue >= 245 && glowHue < 315
  const isBlue = glowHue >= 200 && glowHue < 245
  const accent = colord({
    h: glowHue,
    s: isViolet ? 96 : isBlue ? 94 : Math.min(88, Math.max(78, hsl.s)),
    l: isViolet ? 80 : isBlue ? 70 : 68,
  }).toHex()
  const deep = colord({
    h: glowHue,
    s: isViolet ? 46 : isBlue ? 68 : Math.min(68, Math.max(54, hsl.s * 0.85)),
    l: isViolet ? 34 : 29,
  }).toHex()
  const warm = isViolet ? '#ffaa69' : isBlue ? '#ffd0aa' : '#ffba96'
  const key = isBlue ? '#82c6ff' : warm
  return { accent, warm, key, deep }
}

/** 沉浸歌词 · 样式 1（P4 光场主控前置：封面 / 标题信息 / 大播放主控 / 进度与时间收尾 + 右侧歌词） */
export default function LyricsClassicImmersive({
  variant = 'classic',
  accent,
  accentGlow,
  accentSoft,
  styleVars,
  fieldAccent,
  bgColor,
  coverSrc,
  title,
  album,
  albumRaw,
  artist,
  artistNames,
  isPlaying,
  isPaused,
  duration,
  leaving,
  suppressEnter = false,
  closing,
  onContextMenu,
  onCoverClick,
  onOpenAlbum,
  onOpenArtist,
  onPrev,
  onNext,
  onSeek,
  lyricsPane,
  topControls,
  fontMenuPortal,
}: LyricsClassicImmersiveProps) {
  const fieldPalette = useMemo(
    () => buildP4FieldPalette(fieldAccent ?? accent),
    [fieldAccent, accent]
  )
  const fieldAccentColor = fieldPalette.accent
  const fieldWarmColor = fieldPalette.warm
  const fieldKeyColor = fieldPalette.key
  const fieldDeepColor = fieldPalette.deep
  const [fieldLayers, setFieldLayers] = useState<Array<P4FieldPalette & { id: number }>>(() => [
    {
      id: 0,
      accent: fieldAccentColor,
      warm: fieldWarmColor,
      key: fieldKeyColor,
      deep: fieldDeepColor,
    },
  ])
  const fieldLayerIdRef = useRef(1)

  // 10 系上一首 / 下一首复用样式 6 的双层左右滚动反馈
  const [skipFlash, triggerSkipRoll] = useLyricsSkipRoll()

  // 12 黑胶悬停：不出现暂停按钮，只让唱片明显降速；移走后平滑恢复
  const vinylDiscRef = useRef<HTMLDivElement | null>(null)
  const vinylRateRafRef = useRef<number | null>(null)

  const setVinylHoverSlow = useCallback((slow: boolean) => {
    const el = vinylDiscRef.current
    if (!el || typeof el.getAnimations !== 'function') return
    const animations = el.getAnimations()
    if (animations.length === 0) return
    const anim =
      animations.find((item) => (item as CSSAnimation).animationName === 'lyrics-10-vinyl-spin') ??
      animations[0]
    const from = anim.playbackRate
    // 12 黑胶悬停：目标速度不过慢，起手和收尾都更柔，避免一碰就急刹
    const to = slow ? 0.45 : 1
    if (Math.abs(from - to) < 0.01 && vinylRateRafRef.current === null) return
    if (vinylRateRafRef.current !== null) {
      cancelAnimationFrame(vinylRateRafRef.current)
      vinylRateRafRef.current = null
    }
    const startedAt = performance.now()
    const durationMs = slow ? 760 : 620
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / durationMs)
      // smoothstep：开始阶段速度变化很小，中段再顺滑降下去，末尾不拖泥带水
      const eased = progress * progress * (3 - 2 * progress)
      const rate = from + (to - from) * eased
      if (typeof anim.updatePlaybackRate === 'function') anim.updatePlaybackRate(rate)
      else anim.playbackRate = rate
      if (progress < 1) {
        vinylRateRafRef.current = requestAnimationFrame(tick)
      } else {
        vinylRateRafRef.current = null
      }
    }
    vinylRateRafRef.current = requestAnimationFrame(tick)
  }, [])

  useEffect(
    () => () => {
      if (vinylRateRafRef.current !== null) {
        cancelAnimationFrame(vinylRateRafRef.current)
        vinylRateRafRef.current = null
      }
    },
    []
  )

  // 切歌换色：保留旧背景层在底部，新背景层在上方淡入；快速连切最多保留新旧两层
  useLayoutEffect(() => {
    setFieldLayers((prev) => {
      const active = prev[prev.length - 1]
      if (
        active.accent === fieldAccentColor &&
        active.warm === fieldWarmColor &&
        active.key === fieldKeyColor &&
        active.deep === fieldDeepColor
      ) {
        return prev
      }
      const next = {
        id: fieldLayerIdRef.current++,
        accent: fieldAccentColor,
        warm: fieldWarmColor,
        key: fieldKeyColor,
        deep: fieldDeepColor,
      }
      return [...prev.slice(-1), next]
    })
  }, [fieldAccentColor, fieldWarmColor, fieldKeyColor, fieldDeepColor])

  useEffect(() => {
    if (fieldLayers.length <= 1) return
    const timer = window.setTimeout(() => {
      setFieldLayers((prev) => prev.slice(-1))
    }, P4_FIELD_CROSSFADE_MS + 80)
    return () => window.clearTimeout(timer)
  }, [fieldLayers])

  // 切歌时标题 / 歌手 / 专辑通过 key 重挂载，触发短距离上浮淡入；同曲内状态变化不重播
  const infoSwapKey = `${title}\u0000${artist}\u0000${album}`
  const isLightfield = variant === 'lightfield'
  const isVinyl = variant === 'vinyl'
  const isTenSeries = isLightfield || isVinyl

  const renderTitleMeta = () => (
    <>
      <h2 key={`title-${infoSwapKey}`} className="lyrics-classic-title" title={title}>
        {title}
      </h2>
      <div key={`meta-${infoSwapKey}`} className="lyrics-classic-meta">
        {artistNames.length > 0 ? (
          artistNames.map((name, index) => (
            <span key={`${name}-${index}`} className="lyrics-classic-meta-item">
              <button
                type="button"
                data-no-drag
                onClick={onOpenArtist(name)}
                aria-label={`查看歌手 ${name}`}
                title={`查看歌手「${name}」`}
                className="lyrics-classic-meta-link"
              >
                {name}
              </button>
              {index < artistNames.length - 1 && (
                <span aria-hidden="true" className="lyrics-classic-meta-slash">
                  /
                </span>
              )}
            </span>
          ))
        ) : (
          <span className="lyrics-classic-meta-text">{artist}</span>
        )}
        <span aria-hidden="true" className="lyrics-classic-meta-dot">
          ·
        </span>
        {albumRaw ? (
          <button
            type="button"
            data-no-drag
            onClick={onOpenAlbum}
            aria-label={`查看专辑 ${album}`}
            title={`查看专辑「${album}」`}
            className="lyrics-classic-meta-link"
          >
            专辑 {album}
          </button>
        ) : (
          <span className="lyrics-classic-meta-text">专辑 {album}</span>
        )}
      </div>
    </>
  )

  const renderPlayButton = () => (
    <Tooltip label={isPlaying ? '暂停' : '播放'}>
      <button
        type="button"
        data-no-drag
        data-playing={isPlaying ? 'true' : 'false'}
        aria-label={isPlaying ? '暂停播放' : '继续播放'}
        onClick={onCoverClick}
        className="lyrics-classic-play dock-hover-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.92]"
      >
        {isPlaying ? (
          <Pause
            className="lyrics-classic-play-icon"
            size={22}
            strokeWidth={1.6}
            fill="currentColor"
          />
        ) : (
          <Play
            className="lyrics-classic-play-icon ml-0.5"
            size={22}
            strokeWidth={1.6}
            fill="currentColor"
          />
        )}
      </button>
    </Tooltip>
  )

  const renderSkipButton = (direction: 'prev' | 'next') => {
    const label = direction === 'prev' ? '上一首' : '下一首'
    const skipFlashId = isTenSeries && skipFlash?.direction === direction ? skipFlash.id : undefined
    return (
      <Tooltip label={label}>
        <button
          type="button"
          data-no-drag
          aria-label={label}
          data-skip-flash={skipFlashId}
          data-skip-direction={skipFlashId ? direction : undefined}
          onClick={() => {
            if (isTenSeries) triggerSkipRoll(direction)
            if (direction === 'prev') onPrev()
            else onNext()
          }}
          className="lyrics-apple-skip lyrics-classic-skip-btn dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]"
        >
          {isTenSeries ? (
            <span className="lyrics-apple-skip-glyph" aria-hidden="true">
              <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-current">
                <LyricsSkipIcon direction={direction} size={27} />
              </span>
              <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-next">
                <LyricsSkipIcon direction={direction} size={27} />
              </span>
            </span>
          ) : (
            <LyricsSkipIcon direction={direction} size={18} />
          )}
        </button>
      </Tooltip>
    )
  }

  return (
    <div
      data-lyrics-mode="immersive"
      data-lyrics-style={variant}
      data-lyrics-variant={variant}
      data-lyrics-playing={isPlaying ? 'true' : 'false'}
      data-drag-region
      data-context-hint
      onContextMenu={onContextMenu}
      className={cn(
        'fixed inset-0 z-[90] overflow-hidden select-none',
        !suppressEnter &&
          'transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.3,0,0.8,0.15)]',
        leaving ? 'lyrics-immersive-leave' : suppressEnter ? undefined : 'lyrics-immersive-enter',
        closing && 'opacity-0 pointer-events-none'
      )}
      style={styleVars}
    >
      {isVinyl ? (
        <>
          {/* 1. 12 黑胶舞台版：黄昏暖金 L4 固定背景（不随专辑色变化，无左侧白光带、无椭圆底座） */}
          <div
            aria-hidden="true"
            className="lyrics-10-l4-field pointer-events-none absolute inset-0"
          />
          <div aria-hidden="true" className="lyrics-10-l4-rim pointer-events-none absolute" />
          <div
            aria-hidden="true"
            className="lyrics-grain lyrics-10-grain pointer-events-none absolute inset-0"
          />
        </>
      ) : (
        <>
          {/* 1. 专辑主色底（平滑过渡）+ P4 光场背景（对齐设计稿 bg-a，按曲目双层交叉淡入） */}
          <div className="absolute inset-0" style={{ backgroundColor: bgColor }} />
          <div
            aria-hidden="true"
            className="lyrics-classic-field-stack pointer-events-none absolute inset-0"
          >
            {fieldLayers.map((layer, index) => {
              const active = index === fieldLayers.length - 1
              return (
                <div
                  key={layer.id}
                  data-p4-field-layer={active ? 'active' : 'previous'}
                  className={cn(
                    'lyrics-classic-field absolute inset-0',
                    active && fieldLayers.length > 1 && 'lyrics-classic-field-enter'
                  )}
                  style={
                    {
                      '--p4-accent': layer.accent,
                      '--p4-warm': layer.warm,
                      '--p4-key': layer.key,
                      '--p4-deep': layer.deep,
                    } as CSSProperties
                  }
                >
                  <div className="lyrics-classic-field-veil" />
                  <div className="lyrics-classic-field-veil lyrics-classic-field-veil-2" />
                  <div className="lyrics-classic-field-floor-pool" />
                </div>
              )
            })}
          </div>

          {/* 2. 克制的建筑线条 + 胶片颗粒：两道远景弧线 + 颗粒（对齐设计稿 bg-a） */}
          <div
            aria-hidden="true"
            className="lyrics-classic-field-arc pointer-events-none absolute rounded-full"
          />
          <div
            aria-hidden="true"
            className="lyrics-classic-field-arc lyrics-classic-field-arc-2 pointer-events-none absolute rounded-full"
          />
          <div
            aria-hidden="true"
            className={cn(
              'lyrics-grain pointer-events-none absolute inset-0',
              isTenSeries && 'lyrics-10-grain'
            )}
          />
        </>
      )}

      {/* 11 不再显示左上角歌名（主控台已有大标题）；12 保留左上角圆润玻璃胶囊 */}
      {!isLightfield && (
        <div className="lyrics-classic-badge pointer-events-none absolute left-[5vw] z-20 flex items-center gap-2 pr-24">
          <div className="lyrics-classic-badge-pill relative flex h-8 min-w-0 items-center gap-2 rounded-full pl-3 pr-3.5">
            <span
              aria-hidden="true"
              className="relative flex h-1.5 w-1.5 shrink-0 items-center justify-center"
            >
              <span
                className="lyrics-top-dot-pulse lg-live-dot absolute inset-[-4px] rounded-full"
                style={{ backgroundColor: accentSoft }}
              />
              <span
                className="relative h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: accent,
                  boxShadow: `0 0 8px ${accent}`,
                }}
              />
            </span>
            <span className="max-w-[28vw] truncate text-xs font-medium tracking-[0.01em] text-white/80">
              {title}
            </span>
          </div>
        </div>
      )}

      {/* 主体：左侧封面 + P4 主控台（标题 / 信息 / 播控 / 进度时间），右侧歌词玻璃面板 */}
      <div className="lyrics-classic-layout relative z-10 flex h-full items-center">
        <div className="lyrics-classic-stage flex shrink-0 flex-col items-center justify-center">
          <div
            className={cn(
              isVinyl
                ? 'lyrics-10-vinyl-wrap relative shrink-0'
                : isLightfield
                  ? 'lyrics-classic-cover lyrics-10-cover relative shrink-0'
                  : 'lyrics-classic-cover relative shrink-0'
            )}
            data-lyrics-cover-stage
          >
            {isVinyl ? (
              <>
                {/* 12 黑胶舞台版：整张黑胶作为主视觉，播放即旋转、暂停停在当前角度 */}
                <div
                  aria-hidden="true"
                  className="lyrics-10-vinyl-deck pointer-events-none absolute"
                />
                <div
                  aria-hidden="true"
                  className="lyrics-10-vinyl-halo pointer-events-none absolute rounded-full"
                />
                <button
                  type="button"
                  onClick={onCoverClick}
                  onPointerEnter={() => setVinylHoverSlow(true)}
                  onPointerLeave={() => setVinylHoverSlow(false)}
                  onPointerCancel={() => setVinylHoverSlow(false)}
                  data-no-drag
                  data-lyrics-cover-target
                  aria-label={isPaused ? '播放' : '暂停'}
                  data-lyrics-10-cover="vinyl"
                  data-paused={isPaused ? 'true' : 'false'}
                  className="lyrics-10-vinyl-button group"
                >
                  <div
                    ref={vinylDiscRef}
                    className={cn('lyrics-10-vinyl-disc', isPlaying ? 'is-spinning' : 'is-paused')}
                    data-vinyl-spinning={isPlaying ? 'true' : 'false'}
                    style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                  >
                    <div className="lyrics-10-vinyl-label">
                      <LyricsCoverArt
                        coverSrc={coverSrc}
                        title={title}
                        fadeMs={P4_COVER_CROSSFADE_MS}
                        imageClassName="absolute inset-0 h-full w-full object-cover"
                        placeholderIconClassName="w-8 h-8 text-white/25"
                      />
                    </div>
                  </div>
                  <span aria-hidden="true" className="lyrics-10-vinyl-gloss" />
                </button>
                <span aria-hidden="true" className="lyrics-10-vinyl-tonearm">
                  <svg viewBox="0 0 96 236" fill="none" focusable="false" aria-hidden="true">
                    <defs>
                      <linearGradient
                        id="vinyl-arm-metal"
                        x1="46"
                        y1="74"
                        x2="54"
                        y2="202"
                        gradientUnits="userSpaceOnUse"
                      >
                        <stop offset="0" stopColor="#ece8e0" />
                        <stop offset="0.26" stopColor="#b8b2a8" />
                        <stop offset="0.56" stopColor="#777169" />
                        <stop offset="0.82" stopColor="#d3cdc2" />
                        <stop offset="1" stopColor="#8b8378" />
                      </linearGradient>
                      <radialGradient
                        id="vinyl-arm-pivot"
                        cx="0"
                        cy="0"
                        r="1"
                        gradientUnits="userSpaceOnUse"
                        gradientTransform="translate(38 44) rotate(52) scale(34)"
                      >
                        <stop offset="0" stopColor="#dcd5c9" />
                        <stop offset="0.36" stopColor="#746e65" />
                        <stop offset="0.78" stopColor="#26221e" />
                        <stop offset="1" stopColor="#0d0b0a" />
                      </radialGradient>
                      <linearGradient
                        id="vinyl-arm-head"
                        x1="38"
                        y1="184"
                        x2="63"
                        y2="228"
                        gradientUnits="userSpaceOnUse"
                      >
                        <stop offset="0" stopColor="#c4beb4" />
                        <stop offset="0.34" stopColor="#7d776f" />
                        <stop offset="0.7" stopColor="#403b35" />
                        <stop offset="1" stopColor="#1e1b18" />
                      </linearGradient>
                      <linearGradient
                        id="vinyl-arm-cart"
                        x1="43"
                        y1="207"
                        x2="57"
                        y2="225"
                        gradientUnits="userSpaceOnUse"
                      >
                        <stop offset="0" stopColor="#e4ddd2" />
                        <stop offset="0.45" stopColor="#a9a297" />
                        <stop offset="1" stopColor="#59534c" />
                      </linearGradient>
                      <linearGradient
                        id="vinyl-arm-weight"
                        x1="42"
                        y1="0"
                        x2="58"
                        y2="32"
                        gradientUnits="userSpaceOnUse"
                      >
                        <stop offset="0" stopColor="#7f786e" />
                        <stop offset="0.32" stopColor="#3a3530" />
                        <stop offset="0.7" stopColor="#171412" />
                        <stop offset="1" stopColor="#2d2824" />
                      </linearGradient>
                    </defs>

                    {/* 配重锤：短圆柱 + 亮边环，位于枢轴后上方 */}
                    <rect
                      x="47.5"
                      y="24"
                      width="5"
                      height="24"
                      rx="2.5"
                      fill="url(#vinyl-arm-metal)"
                    />
                    <rect
                      x="40.5"
                      y="0.8"
                      width="19"
                      height="34"
                      rx="9.5"
                      fill="#000"
                      opacity="0.5"
                    />
                    <rect
                      x="41.5"
                      y="0"
                      width="17"
                      height="33"
                      rx="8.5"
                      fill="url(#vinyl-arm-weight)"
                    />
                    <path
                      d="M42.5 9.5H57.5"
                      stroke="#f4eee4"
                      strokeOpacity="0.3"
                      strokeWidth="1.4"
                    />
                    <path
                      d="M42.5 23.5H57.5"
                      stroke="#070605"
                      strokeOpacity="0.55"
                      strokeWidth="1.2"
                    />
                    <rect
                      x="45"
                      y="3"
                      width="2.2"
                      height="26"
                      rx="1.1"
                      fill="#fff"
                      opacity="0.18"
                    />

                    {/* 轴承底座：深色底环 + 金属枢轴，直径比旧版更大更稳 */}
                    <circle cx="50" cy="58" r="24" fill="#000" opacity="0.34" />
                    <circle
                      cx="50"
                      cy="58"
                      r="21"
                      fill="#14110e"
                      stroke="rgba(255,236,214,0.16)"
                      strokeWidth="1"
                    />
                    <circle cx="50" cy="58" r="17" fill="url(#vinyl-arm-pivot)" />
                    <circle
                      cx="50"
                      cy="58"
                      r="17"
                      stroke="rgba(255,248,236,0.42)"
                      strokeWidth="0.9"
                    />
                    <circle
                      cx="50"
                      cy="58"
                      r="10.5"
                      fill="#171310"
                      stroke="rgba(255,244,230,0.22)"
                      strokeWidth="0.9"
                    />
                    <circle cx="50" cy="58" r="4.4" fill="#ded7ca" />
                    <circle cx="48.6" cy="56.6" r="1.2" fill="#fff" opacity="0.7" />

                    {/* 唱臂直管：哑光金属加一侧高光 */}
                    <path
                      d="M51.4 75V196"
                      stroke="#060504"
                      strokeWidth="5.8"
                      strokeLinecap="round"
                      opacity="0.5"
                    />
                    <path
                      d="M50 74V199"
                      stroke="url(#vinyl-arm-metal)"
                      strokeWidth="3.8"
                      strokeLinecap="round"
                    />
                    <path
                      d="M48.9 79V190"
                      stroke="#fff"
                      strokeOpacity="0.36"
                      strokeWidth="0.9"
                      strokeLinecap="round"
                    />

                    {/* 唱头组件：更接近真实唱机的金属唱头壳 + 深色唱头 */}
                    <g transform="rotate(-12 50 200)">
                      <path
                        d="M38 190C31 188 27 184 24.5 177"
                        stroke="#16120f"
                        strokeWidth="4.4"
                        strokeLinecap="round"
                        opacity="0.6"
                      />
                      <path
                        d="M38 188.5C31 186.5 27 182.5 24.5 176"
                        stroke="url(#vinyl-arm-metal)"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                      <path
                        d="M40 185H60C64 185 66.4 188 65.6 192L61.8 220C61 225.6 56.5 229 50.8 229H49.2C43.5 229 39 225.6 38.2 220L34.4 192C33.6 188 36 185 40 185Z"
                        fill="#000"
                        opacity="0.36"
                        transform="translate(1.4 1.8)"
                      />
                      <path
                        d="M40 184H60C64 184 66.4 187 65.6 191L61.8 219C61 224.6 56.5 228 50.8 228H49.2C43.5 228 39 224.6 38.2 219L34.4 191C33.6 187 36 184 40 184Z"
                        fill="url(#vinyl-arm-head)"
                        stroke="rgba(255,248,238,0.36)"
                        strokeWidth="0.9"
                      />
                      <rect
                        x="43.5"
                        y="207"
                        width="13"
                        height="17"
                        rx="2.2"
                        fill="url(#vinyl-arm-cart)"
                        stroke="rgba(255,248,238,0.34)"
                        strokeWidth="0.7"
                      />
                      <path
                        d="M45.5 211.5H54.5"
                        stroke="#2b2722"
                        strokeOpacity="0.55"
                        strokeWidth="0.9"
                      />
                      <path
                        d="M47 224.5V228.5"
                        stroke="#e8e2d8"
                        strokeOpacity="0.75"
                        strokeWidth="1.1"
                        strokeLinecap="round"
                      />
                      <circle
                        cx="50"
                        cy="196.5"
                        r="2.2"
                        fill="#d9d2c5"
                        stroke="rgba(24,20,17,0.7)"
                        strokeWidth="0.7"
                      />
                      <circle cx="49.3" cy="195.8" r="0.7" fill="#fff" opacity="0.8" />
                    </g>

                    {/* 升降杆：枢轴右侧的小拨杆 */}
                    <path
                      d="M75 80L87 101"
                      stroke="#090706"
                      strokeWidth="4.2"
                      strokeLinecap="round"
                      opacity="0.5"
                    />
                    <path
                      d="M75 80L86 100"
                      stroke="url(#vinyl-arm-metal)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="86.5"
                      cy="101"
                      r="3.4"
                      fill="#211c18"
                      stroke="rgba(240,228,212,0.42)"
                      strokeWidth="0.8"
                    />
                  </svg>
                </span>
              </>
            ) : isLightfield ? (
              <>
                {/* 11 光场版：播放为方形封面；暂停时封面缩小并向右弹出光盘（光盘直径小于播放封面，弹出后不放大） */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[-16%] rounded-full"
                  style={{
                    background: `radial-gradient(circle, rgba(255,186,152,0.46) 0%, ${accentGlow} 40%, transparent 68%)`,
                    opacity: 0.75,
                  }}
                />
                <div
                  aria-hidden="true"
                  className={cn(
                    'lyrics-10-cd pointer-events-none absolute rounded-full',
                    isPaused && 'is-popped'
                  )}
                  data-lyrics-10-cd="true"
                  style={
                    {
                      '--cd-warm': fieldWarmColor,
                      '--cd-key': fieldKeyColor,
                      '--cd-accent': fieldAccentColor,
                      '--cd-deep': fieldDeepColor,
                    } as CSSProperties
                  }
                />
                <button
                  type="button"
                  onClick={onCoverClick}
                  data-no-drag
                  data-lyrics-cover-target
                  aria-label={isPaused ? '播放' : '暂停'}
                  data-lyrics-10-cover="lightfield"
                  data-paused={isPaused ? 'true' : 'false'}
                  className={cn('lyrics-10-cover-button group', isPaused && 'is-paused')}
                >
                  <LyricsCoverArt
                    coverSrc={coverSrc}
                    title={title}
                    fadeMs={P4_COVER_CROSSFADE_MS}
                    imageClassName="absolute inset-0 h-full w-full object-cover"
                    placeholderIconClassName="w-20 h-20 text-white/20"
                  />
                  <span aria-hidden="true" className="lyrics-10-cover-highlight" />
                  <LyricsCoverHoverBadge
                    isPaused={isPaused}
                    iconSize={38}
                    overlayClassName="lyrics-10-cover-hover pointer-events-none absolute inset-0 flex items-center justify-center"
                    badgeClassName="lyrics-10-cover-hover-icon flex items-center justify-center text-white"
                  />
                </button>
              </>
            ) : (
              <>
                {/* 封面背后的光晕（对齐设计稿 bg-a：内圈暖、外圈冷，随专辑强调色缓变） */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[-16%] rounded-full"
                  style={{
                    background: `radial-gradient(circle, rgba(255,186,152,0.46) 0%, ${accentGlow} 40%, transparent 68%)`,
                    opacity: 0.75,
                  }}
                />

                {/* 黑胶唱片：从封面右侧露出一弯，播放时极慢旋转；暂停时由外层壳向右弹出并停转 */}
                <div
                  aria-hidden="true"
                  className={cn(
                    'lyrics-vinyl-shell pointer-events-none absolute left-[19.5%] top-[1.5%] h-[97%] w-[97%]',
                    isPaused && 'is-paused'
                  )}
                >
                  <div
                    className="lyrics-vinyl-disc h-full w-full"
                    style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                  />
                </div>

                <div
                  className={cn(
                    'relative z-10 h-full w-full',
                    isPaused ? 'lg-cover-pop-pause' : 'lg-cover-pop-play'
                  )}
                >
                  <button
                    type="button"
                    onClick={onCoverClick}
                    data-no-drag
                    data-lyrics-cover-target
                    aria-label={isPaused ? '播放' : '暂停'}
                    className={cn(
                      'lg-cover-glass group relative h-full w-full rounded-[36px] overflow-hidden bg-white/[0.06]',
                      'flex items-center justify-center cursor-pointer select-none p-0',
                      'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70'
                    )}
                    style={{
                      transform: `scale(${isPaused ? 0.85 : 1}) rotate(${isPaused ? -2.2 : 0}deg)`,
                      transformOrigin: 'center',
                      filter: isPaused
                        ? 'saturate(0.68) brightness(0.8)'
                        : 'saturate(1) brightness(1)',
                      willChange: 'transform, filter',
                      boxShadow: isPaused
                        ? 'inset 0 1px 1px rgba(255,255,255,0.4), 0 22px 54px -28px rgba(0,0,0,0.58), 0 0 26px -22px rgba(0,0,0,0.3)'
                        : `inset 0 1px 1px rgba(255,255,255,0.52), 0 36px 84px -30px rgba(0,0,0,0.6), 0 0 68px -26px ${accentGlow}`,
                      transition:
                        'transform 640ms cubic-bezier(0.22, 1.6, 0.36, 1), box-shadow 560ms cubic-bezier(0.22, 1, 0.36, 1), filter 460ms cubic-bezier(0.25, 1, 0.3, 1)',
                    }}
                  >
                    <LyricsCoverArt
                      coverSrc={coverSrc}
                      title={title}
                      fadeMs={P4_COVER_CROSSFADE_MS}
                      imageClassName="absolute inset-0 h-full w-full object-cover"
                      placeholderIconClassName="w-20 h-20 text-white/20"
                    />
                    {/* 玻璃白高光 + 缓慢扫过的细光带（transform / opacity） */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[34px] bg-[linear-gradient(140deg,rgba(255,255,255,0.24),rgba(255,255,255,0.03)_36%,transparent_58%,rgba(255,255,255,0.06)_100%)]"
                    />
                    <span
                      aria-hidden="true"
                      className="lg-cover-sheen pointer-events-none absolute -inset-y-12 left-[-45%] w-[36%] bg-white/[0.2]"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[36px] shadow-[inset_0_1px_0_rgba(255,255,255,0.55),inset_0_0_0_1px_rgba(255,255,255,0.16)]"
                    />
                    {/* 悬停 / 键盘聚焦时浮出播放/暂停图标 */}
                    <LyricsCoverHoverBadge isPaused={isPaused} iconSize={24} />
                  </button>
                </div>
              </>
            )}
          </div>

          {/* 无框主控台：10 系为标题 / 信息 / 进度条 / 下方播控（按键在进度下面）；样式 1 保持原布局 */}
          <div
            className={cn('lyrics-classic-console', isTenSeries && 'lyrics-10-console')}
            data-no-drag
          >
            {renderTitleMeta()}

            {isTenSeries ? (
              <>
                <div className="lyrics-classic-progress-wrap">
                  <ProgressBar
                    variant="classic-console"
                    duration={duration}
                    onSeek={onSeek}
                    accentColor="rgba(255,255,255,0.92)"
                    tone="light"
                  />
                </div>

                <div className="lyrics-classic-controls-row">
                  {renderSkipButton('prev')}
                  {renderPlayButton()}
                  {renderSkipButton('next')}
                </div>
              </>
            ) : (
              <>
                <div className="lyrics-classic-controls-row">
                  {renderSkipButton('prev')}
                  {renderPlayButton()}
                  {renderSkipButton('next')}
                </div>

                <div className="lyrics-classic-progress-wrap">
                  <ProgressBar
                    variant="classic-console"
                    duration={duration}
                    onSeek={onSeek}
                    accentColor="rgba(255,255,255,0.92)"
                    tone="light"
                  />
                </div>
              </>
            )}
          </div>
        </div>

        <div className="lyrics-classic-pane-slot">{lyricsPane}</div>
      </div>

      {/* 右上角：所有样式共用的固定退出按钮；歌词样式统一在右键菜单切换 */}
      {topControls}

      {fontMenuPortal}
    </div>
  )
}
