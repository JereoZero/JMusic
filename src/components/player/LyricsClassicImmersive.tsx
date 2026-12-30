import {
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

export interface LyricsClassicImmersiveProps {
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

  const renderSkipButton = (direction: 'prev' | 'next') => {
    const label = direction === 'prev' ? '上一首' : '下一首'
    return (
      <Tooltip label={label}>
        <button
          type="button"
          data-no-drag
          aria-label={label}
          onClick={() => {
            if (direction === 'prev') onPrev()
            else onNext()
          }}
          className="lyrics-apple-skip lyrics-classic-skip-btn dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]"
        >
          <LyricsSkipIcon direction={direction} size={18} />
        </button>
      </Tooltip>
    )
  }

  return (
    <div
      data-lyrics-mode="immersive"
      data-lyrics-style="classic"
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
      <div aria-hidden="true" className="lyrics-grain pointer-events-none absolute inset-0" />

      {/* 顶部左侧：低干扰的正在播放模式标识（弱化英文装饰标签与厚重玻璃胶囊，保留强调点与曲名） */}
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

      {/* 主体：左侧封面 + P4 主控台（标题 / 信息 / 播控 / 进度时间），右侧歌词玻璃面板 */}
      <div className="lyrics-classic-layout relative z-10 flex h-full items-center">
        <div className="lyrics-classic-stage flex shrink-0 flex-col items-center justify-center">
          <div className="lyrics-classic-cover relative shrink-0" data-lyrics-cover-stage>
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
                  filter: isPaused ? 'saturate(0.68) brightness(0.8)' : 'saturate(1) brightness(1)',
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
          </div>

          {/* P4 无框主控台：标题 / 歌手与专辑（可点击）/ 上一首-播放-下一首 / 进度条与下方两端时间 */}
          <div className="lyrics-classic-console" data-no-drag>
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

            <div className="lyrics-classic-controls-row">
              {renderSkipButton('prev')}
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
