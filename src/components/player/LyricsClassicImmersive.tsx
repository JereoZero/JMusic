import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { colord } from 'colord'
import { cn } from '../../utils/cn'
import { getOnPrimary } from '../../config/themes'
import { formatDuration } from '../../utils/format'
import ProgressBar from './ProgressBar'
import Tooltip from '../Tooltip'
import CrossfadeImage from '../CrossfadeImage'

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

      {/* 2. 专辑封面放大 + 模糊：静态滤镜一次成像，不参与动画、不逐帧重绘；切歌时新旧封面淡入过渡 */}
      {coverSrc && (
        <CrossfadeImage
          src={`data:image/jpeg;base64,${coverSrc}`}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="lyrics-immersive-bg pointer-events-none absolute inset-[-12%] w-[124%] h-[124%] object-cover"
        />
      )}

      {/* 3. 压暗 + 专辑色氛围光：压暗遮罩保证歌词对比度，柔光让画面更通透 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(72% 84% at 72% 24%, ${accentSoft} 0%, transparent 62%), linear-gradient(116deg, rgba(4,8,16,0.56) 0%, rgba(5,9,17,0.18) 42%, rgba(4,8,16,0.48) 100%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-black/40 via-black/8 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/52 via-black/12 to-transparent"
      />

      {/* 4. 专辑色双层呼吸光晕：左下 + 右上错峰，只动 opacity / transform */}
      <div
        aria-hidden="true"
        className="lyrics-immersive-orb pointer-events-none absolute -left-[10%] bottom-[-22%] w-[52vw] h-[52vw] rounded-full"
        style={{
          background: `radial-gradient(circle, ${accentGlow} 0%, transparent 64%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="lyrics-immersive-orb-b pointer-events-none absolute right-[-14%] top-[-24%] w-[46vw] h-[46vw] rounded-full"
        style={{
          background: `radial-gradient(circle, ${accentGlow} 0%, transparent 66%)`,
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
        className="pointer-events-none absolute right-[24vw] -top-[12%] h-[128%] w-px rotate-[20deg] bg-gradient-to-b from-transparent via-white/[0.12] to-transparent"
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
            background: `radial-gradient(circle at 32% 26%, rgba(255,255,255,0.2), ${colord(accent).alpha(0.2).toRgbString()} 44%, transparent 72%)`,
          }}
        />
        <div
          className="lg-blob lg-blob-b"
          style={{
            right: '-10%',
            bottom: '-12%',
            width: '36vw',
            height: '36vw',
            background: `radial-gradient(circle at 36% 28%, rgba(255,255,255,0.16), ${colord(accent).alpha(0.16).toRgbString()} 46%, transparent 73%)`,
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
            background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.26), ${colord(accent).alpha(0.16).toRgbString()} 46%, transparent 72%)`,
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

      {/* 顶部左侧：玻璃胶囊模式标识 */}
      <div className="lyrics-classic-badge pointer-events-none absolute left-[5vw] z-20 flex items-center gap-3 pr-24">
        <div className="lg-glass relative flex h-10 min-w-0 items-center gap-3 rounded-full pl-4 pr-4">
          <span
            aria-hidden="true"
            className="relative flex h-2 w-2 flex-shrink-0 items-center justify-center"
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
          <span className="whitespace-nowrap text-[10px] font-semibold tracking-[0.26em] text-white/72">
            LIQUID LYRICS
          </span>
          <span aria-hidden="true" className="h-3.5 w-px flex-shrink-0 bg-white/15" />
          <span className="max-w-[28vw] truncate text-xs font-medium text-white/75">{title}</span>
        </div>
      </div>

      {/* 主体：左侧专辑封面舞台 + 玻璃信息卡，右侧玻璃歌词卡 */}
      <div className="relative z-10 flex h-full items-center gap-[4vw] pb-20 pl-[5vw] pr-[max(5.5vw,88px)] pt-16">
        <div className="flex w-[34%] max-w-[460px] flex-shrink-0 flex-col items-center justify-center gap-5">
          <div className="relative flex-shrink-0" style={{ width: coverSize, height: coverSize }}>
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
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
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
                {coverSrc ? (
                  <CrossfadeImage
                    src={`data:image/jpeg;base64,${coverSrc}`}
                    alt={title}
                    className="absolute inset-0 h-full w-full object-cover"
                    draggable={false}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <svg
                      className="w-20 h-20 text-white/20"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                    </svg>
                  </div>
                )}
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
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute inset-0 flex items-center justify-center',
                    'bg-black/25 opacity-0 transition-opacity duration-300 ease-out',
                    'group-hover:opacity-100 group-focus-visible:opacity-100'
                  )}
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white shadow-lg backdrop-blur-md">
                    {isPaused ? (
                      <Play size={24} fill="currentColor" className="ml-0.5" />
                    ) : (
                      <Pause size={24} />
                    )}
                  </span>
                </span>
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
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent"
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
            <div className="mt-2 flex min-w-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[13.5px] text-white/72">
              {artistNames.length > 0 ? (
                artistNames.map((name, index) => (
                  <span key={`${name}-${index}`} className="inline-flex min-w-0 items-center gap-1">
                    <button
                      type="button"
                      data-no-drag
                      onClick={onOpenArtist(name)}
                      aria-label={`查看歌手 ${name}`}
                      title={`查看歌手「${name}」`}
                      className="max-w-[180px] truncate rounded-sm transition-colors duration-200 cursor-pointer hover:text-white hover:underline underline-offset-2 decoration-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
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
              <span className="lg-glass-soft inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-white/[0.2] bg-white/[0.055] px-3 text-[11px] text-white/65">
                <span className="flex-shrink-0 tracking-[0.14em] text-white/58">专辑</span>
                <span aria-hidden="true" className="h-3 w-px flex-shrink-0 bg-white/15" />
                {albumRaw ? (
                  <button
                    type="button"
                    data-no-drag
                    onClick={onOpenAlbum}
                    aria-label={`查看专辑 ${album}`}
                    title={`查看专辑「${album}」`}
                    className="max-w-[220px] truncate rounded-sm transition-colors duration-200 cursor-pointer hover:text-white hover:underline underline-offset-2 decoration-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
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
              <span className="text-[10px] font-semibold tracking-[0.24em] text-white/55">
                {isPlaying ? 'PLAYING' : 'PAUSED'}
              </span>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span className="text-[10px] tabular-nums tracking-[0.18em] text-white/58">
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
            className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-white/16 to-transparent"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-16 bottom-0 h-px bg-gradient-to-r from-transparent via-white/8 to-transparent"
          />
          <Tooltip label="返回普通歌词页" side="top">
            <button
              type="button"
              data-no-drag
              onClick={onExit}
              aria-label="退出全屏歌词，返回普通歌词页"
              className="group relative flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-[13px] border border-white/40 p-0 transition-[transform,border-color] duration-200 hover:scale-105 hover:border-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:scale-95"
            >
              {coverSrc ? (
                <CrossfadeImage
                  src={`data:image/jpeg;base64,${coverSrc}`}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="absolute inset-0 h-full w-full object-cover shadow-[0_6px_16px_rgba(0,0,0,0.4)]"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-full w-full items-center justify-center bg-white/[0.14]"
                >
                  <svg className="h-4 w-4 text-white/60" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                  </svg>
                </span>
              )}
            </button>
          </Tooltip>
          <span aria-hidden="true" className="h-6 w-px flex-shrink-0 bg-white/10" />
          <div className="flex flex-shrink-0 items-center gap-1">
            <Tooltip label="上一首">
              <button
                type="button"
                data-no-drag
                aria-label="上一首"
                onClick={() => {
                  onPrev()
                }}
                className="hit-expand [--hit-expand:2px] flex h-8 w-8 items-center justify-center rounded-full text-white/85 transition-[color,background-color,transform] duration-150 hover:scale-110 hover:bg-white/20 hover:text-white active:scale-[0.86] active:bg-white/25"
              >
                <SkipBack size={17} />
              </button>
            </Tooltip>
            <Tooltip label={isPlaying ? '暂停' : '播放'}>
              <button
                type="button"
                data-no-drag
                aria-label={isPlaying ? '暂停播放' : '继续播放'}
                onClick={() => {
                  void onCoverClick()
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/35 transition-[transform,filter,box-shadow] duration-150 hover:scale-110 hover:brightness-110 active:scale-[0.88] active:brightness-95"
                style={{
                  backgroundColor: playBg,
                  backgroundImage:
                    'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.04) 44%, rgba(255,255,255,0) 100%)',
                  color: getOnPrimary(playBg),
                  boxShadow: `inset 0 1.5px 0 rgba(255,255,255,0.4), 0 0 24px -4px ${accentGlow}, 0 10px 24px -8px rgba(0,0,0,0.5)`,
                }}
              >
                {isPlaying ? (
                  <Pause size={17} strokeWidth={2.4} />
                ) : (
                  <Play size={17} strokeWidth={2.4} className="ml-0.5" />
                )}
              </button>
            </Tooltip>
            <Tooltip label="下一首">
              <button
                type="button"
                data-no-drag
                aria-label="下一首"
                onClick={() => {
                  onNext()
                }}
                className="hit-expand [--hit-expand:2px] flex h-8 w-8 items-center justify-center rounded-full text-white/85 transition-[color,background-color,transform] duration-150 hover:scale-110 hover:bg-white/20 hover:text-white active:scale-[0.86] active:bg-white/25"
              >
                <SkipForward size={17} />
              </button>
            </Tooltip>
          </div>
          <div className="lyrics-dock-progress min-w-0 flex-1">
            <ProgressBar duration={duration} onSeek={onSeek} accentColor={playBg} />
          </div>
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
