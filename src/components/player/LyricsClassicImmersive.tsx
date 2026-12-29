import { useEffect, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { coverDataUrl } from '../../utils/coverImage'
import { getCachedPreblurredCover, preblurCover } from '../../utils/coverPreblur'
import type { BlurBackgroundPreset } from '../../utils/mainBackground'
import { colord } from 'colord'
import { cn } from '../../utils/cn'
import { formatDuration } from '../../utils/format'
import CrossfadeImage from '../CrossfadeImage'
import LyricsDockControls from './lyrics/LyricsDockControls'
import LyricsCoverArt from './lyrics/LyricsCoverArt'
import LyricsCoverHoverBadge from './lyrics/LyricsCoverHoverBadge'

export interface LyricsClassicImmersiveProps {
  accent: string
  accentGlow: string
  accentSoft: string
  playBg: string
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
  onExit: () => void
  /** 底栏封面缩略图退出按钮文案（Aura 回到 Mini 时覆盖缺省的“返回普通歌词页”） */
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
  controls: ReactNode
  actions: ReactNode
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

/** 沉浸歌词 · 样式 1（经典液态玻璃全屏） */
export default function LyricsClassicImmersive({
  accent,
  accentGlow,
  accentSoft,
  playBg,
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
  onExit,
  dockExitLabel,
  dockExitAriaLabel,
  onContextMenu,
  onCoverClick,
  onOpenAlbum,
  onOpenArtist,
  onPrev,
  onNext,
  onSeek,
  lyricsPane,
  controls,
  actions,
  topControls,
  fontMenuPortal,
}: LyricsClassicImmersiveProps) {
  const coverSize = 'clamp(220px, 37vh, 360px)'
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

      {/* 右侧大圆弧切口：保留切掉一块的层次感，但用大半径弧线 + 柔和渐变替代背景图被 max-width 裁出的直线硬边 */}
      <div aria-hidden="true" className="lyrics-classic-edge-cut" />

      {/* 顶部左侧：玻璃胶囊模式标识 */}
      <div className="lyrics-classic-badge pointer-events-none absolute left-[5vw] z-20 flex items-center gap-3 pr-24">
        <div className="lg-glass relative flex h-10 min-w-0 items-center gap-3 rounded-full pl-4 pr-4">
          <span
            aria-hidden="true"
            className="relative flex h-2 w-2 shrink-0 items-center justify-center"
          >
            <span
              className="lyrics-top-dot-pulse lg-live-dot absolute inset-[-4px] rounded-full"
              style={{ backgroundColor: accentSoft }}
            />
            <span
              className="relative h-2 w-2 rounded-full"
              style={{
                backgroundColor: accent,
                boxShadow: `0 0 12px ${accent}`,
              }}
            />
          </span>
          <span className="whitespace-nowrap text-[10px] font-semibold tracking-[0.26em]">
            LIQUID LYRICS
          </span>
          <span aria-hidden="true" className="h-3.5 w-px shrink-0" />
          <span className="max-w-[28vw] truncate text-xs font-medium text-white/75">{title}</span>
        </div>
      </div>

      {/* 主体：左侧专辑封面舞台 + 玻璃信息卡，右侧玻璃歌词卡 */}
      <div className="relative z-10 flex h-full items-center gap-[4vw] pb-20 pl-[5vw] pr-[max(5.5vw,88px)] pt-16">
        <div className="flex w-[34%] max-w-[460px] shrink-0 flex-col items-center justify-center gap-5">
          <div className="relative shrink-0" style={{ width: coverSize, height: coverSize }}>
            {/* 封面背后的专辑色光晕 */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-[-28%] rounded-full"
              style={{
                background: `radial-gradient(circle, ${accentGlow} 0%, transparent 62%)`,
                opacity: 0.66,
              }}
            />

            {/* 单层错位玻璃方片：给封面一个克制的"陈列底座"层次 */}
            <div
              aria-hidden="true"
              className="lyrics-cover-slab lg-glass pointer-events-none"
              style={{
                transform: 'translate(-9px, 9px) rotate(-4deg)',
                backgroundColor: colord(accent).alpha(0.06).toRgbString(),
                backgroundImage:
                  'linear-gradient(140deg, rgba(255,255,255,0.1), rgba(255,255,255,0.015) 52%, rgba(255,255,255,0.05))',
                borderColor: colord(accent).alpha(0.22).toRgbString(),
              }}
            />

            {/* 液态玻璃光学环：静态柔环 + 缓慢旋转的棱彩折射环 */}
            <div aria-hidden="true" className="lg-orbit-soft" />
            <div
              aria-hidden="true"
              className="lg-prism-ring lg-prism-ring-spin pointer-events-none absolute left-1/2 top-1/2 h-[136%] w-[136%] -translate-x-1/2 -translate-y-1/2"
            />
            <div
              aria-hidden="true"
              className="lyrics-immersive-ring pointer-events-none absolute left-[-14%] top-[-14%] h-[128%] w-[128%] rounded-full border border-dashed border-white/[0.16]"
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

          {/* 歌曲信息液态玻璃卡（歌手 / 专辑可点击跳转对应详情） */}
          <div
            className="lyrics-track-card lg-glass relative w-full max-w-[420px] overflow-hidden rounded-[30px] px-6 pb-4 pt-5 text-center"
            style={{
              backgroundColor: colord(accent).alpha(0.055).toRgbString(),
              backgroundImage: `radial-gradient(95% 125% at 50% 0%, ${colord(accent).alpha(0.12).toRgbString()} 0%, transparent 56%), linear-gradient(180deg, rgba(255,255,255,0.075) 0%, rgba(255,255,255,0.028) 100%)`,
              borderColor: 'rgba(255,255,255,0.18)',
              boxShadow: `inset 0 1px 0 rgba(255,255,255,0.6), inset 0 -1px 0 rgba(255,255,255,0.08), 0 24px 56px -30px rgba(0,0,0,0.48), 0 0 44px -30px ${accentGlow}`,
            }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-linear-to-r from-transparent via-white/50 to-transparent"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-0 h-[2px] w-24 -translate-x-1/2 rounded-full"
              style={{
                background: `linear-gradient(90deg, transparent, ${accent}, transparent)`,
                boxShadow: `0 0 16px ${accentGlow}`,
              }}
            />
            <h2
              className="truncate text-[clamp(20px,2vw,28px)] font-bold leading-tight tracking-[-0.01em] text-white"
              style={{ textShadow: '0 2px 18px rgba(0,0,0,0.35)' }}
            >
              {title}
            </h2>
            <div className="mt-2 flex min-w-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[13.5px]">
              {artistNames.length > 0 ? (
                artistNames.map((name, index) => (
                  <span key={`${name}-${index}`} className="inline-flex min-w-0 items-center gap-1">
                    <button
                      type="button"
                      data-no-drag
                      onClick={onOpenArtist(name)}
                      aria-label={`查看歌手 ${name}`}
                      title={`查看歌手「${name}」`}
                      className="max-w-[180px] truncate rounded-xs transition-colors duration-200 cursor-pointer hover:text-white hover:underline underline-offset-2 decoration-white/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60"
                    >
                      {name}
                    </button>
                    {index < artistNames.length - 1 && (
                      <span aria-hidden="true" className="text-white/25">
                        /
                      </span>
                    )}
                  </span>
                ))
              ) : (
                <span>{artist}</span>
              )}
            </div>

            <div className="mt-2.5 flex justify-center">
              <span className="lg-glass-soft inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-white/[0.2] bg-white/[0.055] px-3 text-[11px]">
                <span className="shrink-0 tracking-[0.14em]">专辑</span>
                <span aria-hidden="true" className="h-3 w-px shrink-0" />
                {albumRaw ? (
                  <button
                    type="button"
                    data-no-drag
                    onClick={onOpenAlbum}
                    aria-label={`查看专辑 ${album}`}
                    title={`查看专辑「${album}」`}
                    className="max-w-[220px] truncate rounded-xs transition-colors duration-200 cursor-pointer hover:text-white hover:underline underline-offset-2 decoration-white/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60"
                  >
                    {album}
                  </button>
                ) : (
                  <span className="truncate">{album}</span>
                )}
              </span>
            </div>

            <div className="mt-2.5 flex justify-center">{actions}</div>

            <div className="mt-3.5 flex items-center justify-center gap-2.5 border-t border-white/[0.09] pt-2.5">
              <span aria-hidden="true" className="flex h-3 items-center gap-[3px]">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={cn(
                      'eq-bar',
                      i === 1 && 'eq-bar-delay-1',
                      i === 2 && 'eq-bar-delay-2'
                    )}
                    style={{
                      height: i === 0 || i === 3 ? 8 : 12,
                      backgroundColor: accent,
                      opacity: isPlaying ? 0.95 : 0.35,
                      animationPlayState: isPlaying ? 'running' : 'paused',
                    }}
                  />
                ))}
              </span>
              <span className="text-[10px] font-semibold tracking-[0.24em]">
                {isPlaying ? 'PLAYING' : 'PAUSED'}
              </span>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span className="text-[10px] tabular-nums tracking-[0.18em]">
                {formatDuration(duration)}
              </span>
            </div>
          </div>
        </div>

        <div className="h-[min(68vh,640px)] min-w-0 flex-1">{lyricsPane}</div>
      </div>

      {/* 底部迷你玻璃播放条：小封面 + 切歌 / 播放 + 进度 */}
      <div
        className="absolute bottom-5 left-1/2 z-20 w-[min(740px,54vw)] -translate-x-1/2"
        data-no-drag
      >
        <div
          className="lyrics-immersive-dock lg-glass relative flex h-[60px] items-center gap-3 rounded-full pl-3.5 pr-6"
          style={{ backgroundColor: 'rgba(255,255,255,0.065)' }}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-12 top-0 h-px bg-linear-to-r from-transparent to-transparent"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-16 bottom-0 h-px bg-linear-to-r from-transparent to-transparent"
          />
          <LyricsDockControls
            variant="classic"
            coverSrc={coverSrc}
            isPlaying={isPlaying}
            duration={duration}
            playBg={playBg}
            accentGlow={accentGlow}
            onExit={onExit}
            exitLabel={dockExitLabel}
            exitAriaLabel={dockExitAriaLabel}
            onPrev={onPrev}
            onNext={onNext}
            onTogglePlay={onCoverClick}
            onSeek={onSeek}
          />
        </div>
      </div>

      {/* 右下角：风格切换（原版 / Win 版）+ 字号减 / 加；矮窗口时由 CSS 挪到左下角避让歌词卡 */}
      <div className="lyrics-classic-controls absolute bottom-6 right-[4.5vw] z-20" data-no-drag>
        {controls}
      </div>

      {/* 右上角：所有样式共用的固定退出按钮；歌词样式统一在右键菜单切换 */}
      {topControls}

      {fontMenuPortal}
    </div>
  )
}
