import { useEffect, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Pause, Play } from 'lucide-react'
import { coverDataUrl } from '../../utils/coverImage'
import { getCachedPreblurredCover, preblurCover } from '../../utils/coverPreblur'
import type { BlurBackgroundPreset } from '../../utils/mainBackground'
import { cn } from '../../utils/cn'
import CrossfadeImage from '../CrossfadeImage'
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
 * 样式 1 的背景视觉参数：与原整屏 CSS `filter: blur(72px) saturate(1.45) brightness(0.52)` 对应。
 * 通过 coverPreblur 预先烘焙成 192×108 小图，切歌时不再对整屏双图层做实时高斯模糊。
 */
const CLASSIC_BG_PREBLUR_PRESET: BlurBackgroundPreset = {
  scale: 1.16,
  blur: 72,
  saturation: 1.45,
  brightness: 0.52,
  overlayTop: 0,
  overlayBottom: 0,
  tint: 0,
}

/** 沉浸歌词 · 样式 1（P4 光场主控前置：封面 / 标题信息 / 大播放主控 / 进度与时间收尾 + 右侧歌词） */
export default function LyricsClassicImmersive({
  accent,
  accentGlow,
  accentSoft,
  styleVars,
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
  const [preblur, setPreblur] = useState<{ cover: string; url: string } | null>(() => {
    if (!coverSrc) return null
    const cached = getCachedPreblurredCover(coverSrc, CLASSIC_BG_PREBLUR_PRESET)
    return cached ? { cover: coverSrc, url: cached } : null
  })
  const [preblurFailedFor, setPreblurFailedFor] = useState<string | null>(null)

  useEffect(() => {
    if (!coverSrc) return
    const cached = getCachedPreblurredCover(coverSrc, CLASSIC_BG_PREBLUR_PRESET)
    if (cached) {
      setPreblur({ cover: coverSrc, url: cached })
      setPreblurFailedFor(null)
      return
    }
    let cancelled = false
    void preblurCover(coverSrc, CLASSIC_BG_PREBLUR_PRESET).then((url) => {
      if (cancelled) return
      if (url) {
        setPreblur({ cover: coverSrc, url })
        setPreblurFailedFor(null)
      } else {
        // 预烘焙不可用时保留原整屏 CSS 模糊兜底
        setPreblurFailedFor(coverSrc)
      }
    })
    return () => {
      cancelled = true
    }
  }, [coverSrc])

  const showPreblur = Boolean(preblur && preblurFailedFor !== coverSrc)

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
      {/* 1. 专辑主色底：颜色已由 useSmoothedColor 逐帧插值，这里不再叠 CSS transition 造成二次滞后 */}
      <div className="absolute inset-0" style={{ backgroundColor: bgColor }} />

      {/* 2. 专辑封面放大 + 模糊：优先使用预烘焙小图（普通 img 淡入，零实时高斯模糊）；
             预烘焙尚未完成/不可用时才回退到原整屏 CSS blur。 */}
      {coverSrc &&
        (showPreblur && preblur ? (
          <CrossfadeImage
            src={preblur.url}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="lyrics-immersive-bg-preblur pointer-events-none absolute inset-[-12%] h-[124%] w-[124%] max-w-none object-cover"
          />
        ) : (
          <CrossfadeImage
            src={coverDataUrl(coverSrc) ?? ''}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="lyrics-immersive-bg pointer-events-none absolute inset-[-12%] h-[124%] w-[124%] max-w-none object-cover"
          />
        ))}

      {/* 3. 压暗 + 专辑色氛围光：压暗遮罩保证歌词对比度，柔光让画面更通透 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(72% 84% at 72% 24%, var(--lyrics-accent-soft-decor, ${accentSoft}) 0%, transparent 62%), linear-gradient(116deg, rgba(4,8,16,0.56) 0%, rgba(5,9,17,0.18) 42%, rgba(4,8,16,0.48) 100%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-linear-to-b from-black/40 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-linear-to-t to-transparent"
      />

      {/* 4. 专辑色双层呼吸光晕：左下 + 右上错峰，只动 opacity / transform */}
      <div
        aria-hidden="true"
        className="lyrics-immersive-orb pointer-events-none absolute -left-[10%] bottom-[-22%] w-[52vw] h-[52vw] rounded-full"
        style={{
          background: `radial-gradient(circle, var(--lyrics-accent-glow-decor, ${accentGlow}) 0%, transparent 64%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="lyrics-immersive-orb-b pointer-events-none absolute right-[-14%] top-[-24%] w-[46vw] h-[46vw] rounded-full"
        style={{
          background: `radial-gradient(circle, var(--lyrics-accent-glow-decor, ${accentGlow}) 0%, transparent 66%)`,
        }}
      />

      {/* 5. 克制的建筑线条 + 胶片颗粒：只保留两道远景圆弧，避免与歌词抢注意力 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-[-16vw] top-[-36vw] h-[76vw] w-[76vw] rounded-full border border-white/[0.05]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-[-6vw] top-[-18vw] h-[44vw] w-[44vw] rounded-full border border-white/[0.035]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-[24vw] -top-[12%] h-[128%] w-px rotate-[20deg] bg-linear-to-b from-transparent via-white/[0.12] to-transparent"
      />
      <div aria-hidden="true" className="lyrics-grain pointer-events-none absolute inset-0" />

      {/* 4.5 液态玻璃场景：焦散光斑 + 漂移液体球 + 玻璃棱彩带 */}
      <div aria-hidden="true" className="lg-liquid-scene">
        <div
          className="lg-caustic"
          style={{ left: '78%', top: '20%', width: '46vw', height: '46vw' }}
        />
        <div
          className="lg-caustic lg-caustic-b lg-caustic-soft"
          style={{ left: '14%', top: '80%', width: '40vw', height: '40vw' }}
        />
        <div className="lg-ribbon" style={{ top: '56%', left: '-30%' }} />
        <div className="lg-ribbon lg-ribbon-b" style={{ top: '12%', left: '12%' }} />
        <div
          className="lg-blob lg-blob-a"
          style={{
            left: '-9%',
            top: '10%',
            width: '30vw',
            height: '30vw',
            background:
              'radial-gradient(circle at 32% 26%, rgba(255,255,255,0.2), color-mix(in srgb, var(--lyrics-accent-decor, var(--lyrics-accent)) 20%, transparent) 44%, transparent 72%)',
          }}
        />
        <div
          className="lg-blob lg-blob-b"
          style={{
            right: '-10%',
            bottom: '-12%',
            width: '36vw',
            height: '36vw',
            background:
              'radial-gradient(circle at 36% 28%, rgba(255,255,255,0.16), color-mix(in srgb, var(--lyrics-accent-decor, var(--lyrics-accent)) 16%, transparent) 46%, transparent 73%)',
          }}
        />
        <div
          className="lg-blob lg-blob-c"
          style={{
            right: '28%',
            top: '16%',
            width: '15vw',
            height: '15vw',
            opacity: 0.4,
            background:
              'radial-gradient(circle at 34% 28%, rgba(255,255,255,0.26), color-mix(in srgb, var(--lyrics-accent-decor, var(--lyrics-accent)) 16%, transparent) 46%, transparent 72%)',
          }}
        />
        <div className="lg-droplet" style={{ left: '38%', top: '17%', width: 88, height: 88 }} />
        <div
          className="lg-droplet"
          style={{ left: '43%', top: '24%', width: 34, height: 34, animationDelay: '-4s' }}
        />
        <div className="lg-light-streak" style={{ left: '57%' }} />
        <div className="lg-light-streak" style={{ left: '86%', opacity: 0.32 }} />
      </div>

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
          <div className="lyrics-classic-cover relative shrink-0">
            {/* 封面背后的专辑色光晕 */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-[-28%] rounded-full"
              style={{
                background: `radial-gradient(circle, ${accentGlow} 0%, transparent 62%)`,
                opacity: 0.66,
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
            <h2 className="lyrics-classic-title" title={title}>
              {title}
            </h2>
            <div className="lyrics-classic-meta">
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
