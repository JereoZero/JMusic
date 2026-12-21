import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { colord } from 'colord'
import { Minimize2, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { cn } from '../../utils/cn'
import { getOnPrimary } from '../../config/themes'
import { formatDuration } from '../../utils/format'
import Tooltip from '../Tooltip'
import ProgressBar from './ProgressBar'
import type { FlatLyricsPalette } from '../../utils/lyricsPalette'
import CrossfadeImage from '../CrossfadeImage'

export interface LyricsFlatImmersiveProps {
  palette: FlatLyricsPalette
  accent: string
  styleVars: CSSProperties
  coverSrc: string | null
  title: string
  album: string
  albumRaw: string
  artist: string
  artistNames: string[]
  isPlaying: boolean
  duration: number
  leaving: boolean
  closing: boolean
  onExit: () => void
  onCoverClick: () => void
  onOpenAlbum: (e: MouseEvent) => void
  onOpenArtist: (name: string) => (e: MouseEvent) => void
  onPrev: () => void
  onNext: () => void
  onSeek: (time: number) => void | Promise<void>
  lyricsPane: ReactNode
  controls: ReactNode
  actions?: ReactNode
  styleSwitcher?: ReactNode
  fontMenuPortal: ReactNode
}

/**
 * 沉浸歌词 · 样式2（平面海报风格）
 *
 * 设计约束：
 * - 纯平面：不使用 backdrop-filter / 模糊光斑 / 液态球 / 玻璃高光，只用纯色块、细描边与斜切几何色面
 * - 背景保留专辑色渐变（canvas → band → panel），随 useSmoothedColor 逐帧缓入缓出过渡
 * - 左侧封面保留独立按压弹性动画（lg-cover-pop-*），信息卡与播放条为不透明色块
 * - 右侧歌词由 LyricsView.renderLyricsPane 渲染：当前句为打包字体 + 大小/位置/倾斜变化的平面海报字
 */
export default function LyricsFlatImmersive({
  palette,
  accent,
  styleVars,
  coverSrc,
  title,
  album,
  albumRaw,
  artist,
  artistNames,
  isPlaying,
  duration,
  leaving,
  closing,
  onExit,
  onCoverClick,
  onOpenAlbum,
  onOpenArtist,
  onPrev,
  onNext,
  onSeek,
  lyricsPane,
  controls,
  actions,
  styleSwitcher,
  fontMenuPortal,
}: LyricsFlatImmersiveProps) {
  const isPaused = !isPlaying
  const coverSize = 'clamp(150px, 29vh, 300px)'
  const accentSoft = colord(accent).alpha(0.28).toRgbString()
  const accentBorder = colord(accent).alpha(0.3).toRgbString()
  const accentText = colord(accent).lighten(0.34).saturate(0.06).toHex()
  const playAccent = colord(accent).lighten(0.26).saturate(0.12).toHex()
  const coverPlate = colord(accent).alpha(0.3).toRgbString()
  const cardBg = colord(palette.band).darken(0.04).toHex()
  const heroLabelColor = accentText

  return (
    <div
      data-lyrics-mode="immersive"
      data-lyrics-style="windows"
      data-lyrics-playing={isPlaying ? 'true' : 'false'}
      data-drag-region
      className={cn(
        'fixed inset-0 z-[90] overflow-hidden select-none',
        leaving ? 'lyrics-win-leave' : 'lyrics-win-enter',
        closing && 'opacity-0 pointer-events-none'
      )}
      style={{
        ...styleVars,
        backgroundColor: palette.canvas,
        backgroundImage: `radial-gradient(78% 86% at 100% 0%, ${accentSoft} 0%, transparent 60%), radial-gradient(70% 78% at 0% 100%, ${colord(palette.panel).alpha(0.72).toRgbString()} 0%, transparent 64%), linear-gradient(135deg, ${palette.canvas} 0%, ${palette.band} 48%, ${palette.panel} 100%)`,
      }}
    >
      {/* 0. 平面几何色面：纯色斜切色块 + 细网格，无模糊、无玻璃质感 */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -right-[9vw] top-[8vh] h-[38vw] w-[38vw] rotate-[18deg] opacity-[0.12]"
          style={{ backgroundColor: accent }}
        />
        <div
          className="absolute -left-[7vw] bottom-[6vh] h-[30vw] w-[30vw] -rotate-[14deg] opacity-[0.09]"
          style={{ backgroundColor: accent }}
        />
        <div
          className="absolute inset-0 opacity-[0.045]"
          style={{
            backgroundImage: 'repeating-linear-gradient(90deg, #fff 0 1px, transparent 1px 92px)',
          }}
        />
      </div>

      <div className="relative z-10 flex h-full flex-col px-6 pb-4 pt-4">
        {/* 1. 平面顶栏：细描边底边，胶囊按钮不使用玻璃模糊 */}
        <header className="relative flex h-11 flex-shrink-0 items-center justify-between gap-4 border-b border-white/15">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 flex-shrink-0"
              style={{ backgroundColor: accent }}
            />
            <span className="whitespace-nowrap text-[11px] font-black tracking-[0.16em] text-white/88">
              沉浸歌词
            </span>
            <span aria-hidden="true" className="h-3.5 w-px flex-shrink-0 bg-white/20" />
            <span className="truncate text-xs text-white/62">{title}</span>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2.5">
            {styleSwitcher}
            <Tooltip label="退出全屏歌词 (Esc)" side="bottom" align="right">
              <button
                type="button"
                data-no-drag
                onClick={onExit}
                aria-label="退出全屏歌词"
                className="flex h-8 items-center gap-1.5 rounded-[8px] border border-white/20 bg-black/15 px-3 text-[11px] font-medium text-white/80 transition-[background-color,transform] duration-150 hover:bg-white/15 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <Minimize2 size={14} />
                退出
              </button>
            </Tooltip>
          </div>
        </header>

        {/* 2. 主体：左侧平面封面 + 平面信息卡，右侧海报式歌词舞台 */}
        <div className="mt-4 grid min-h-0 flex-1 grid-cols-[minmax(230px,29%)_minmax(0,1fr)] gap-5">
          <div className="flex min-h-0 flex-col items-center justify-center gap-3.5">
            <div className="relative flex-shrink-0" style={{ width: coverSize, height: coverSize }}>
              {/* 斜切纯色背板：替代玻璃底片与柔光轨道 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-3 -top-3 h-full w-full rounded-[26px]"
                style={{
                  backgroundColor: coverPlate,
                  transform: 'rotate(-3.5deg)',
                }}
              />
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
                    'group relative flex h-full w-full cursor-pointer select-none items-center justify-center overflow-hidden rounded-[26px] border-2 bg-black/20 p-0',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
                  )}
                  style={{
                    borderColor: colord(accent).alpha(0.42).toRgbString(),
                    transform: `scale(${isPaused ? 0.84 : 1}) rotate(${isPaused ? -1.8 : 0}deg)`,
                    transformOrigin: 'center',
                    filter: isPaused
                      ? 'saturate(0.68) brightness(0.8)'
                      : 'saturate(1) brightness(1)',
                    willChange: 'transform, filter',
                    transition:
                      'transform 480ms cubic-bezier(0.34, 1.56, 0.64, 1), filter 320ms ease-out',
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
                    <svg
                      className="h-16 w-16 text-white/20"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                    </svg>
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 ease-out',
                      'group-hover:opacity-100 group-focus-visible:opacity-100'
                    )}
                    style={{ backgroundColor: palette.overlay }}
                  >
                    <span
                      className="relative flex h-12 w-12 items-center justify-center rounded-[14px]"
                      style={{ backgroundColor: playAccent, color: getOnPrimary(playAccent) }}
                    >
                      {isPaused ? (
                        <Play size={20} fill="currentColor" className="ml-0.5" />
                      ) : (
                        <Pause size={20} />
                      )}
                    </span>
                  </span>
                  {/* 平面状态角标 */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-3 left-3 rounded-[4px] px-2 py-1 text-[9px] font-black tracking-[0.18em]"
                    style={{ backgroundColor: playAccent, color: getOnPrimary(playAccent) }}
                  >
                    {isPaused ? 'PAUSED' : 'PLAYING'}
                  </span>
                </button>
              </div>
            </div>

            {/* 平面信息卡：不透明纯色块 + 1px 描边 */}
            <div
              className="relative w-full max-w-[360px] overflow-hidden rounded-[20px] border px-4 pb-3.5 pt-3.5"
              style={{
                backgroundColor: cardBg,
                borderColor: 'rgba(255, 255, 255, 0.15)',
              }}
            >
              <div
                className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em]"
                style={{ color: heroLabelColor }}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 flex-shrink-0"
                  style={{ backgroundColor: accent }}
                />
                <span>{isPlaying ? 'NOW PLAYING' : 'PAUSED'}</span>
                <span aria-hidden="true" className="text-white/25">
                  /
                </span>
                <span className="tabular-nums tracking-[0.12em] text-white/50">
                  {formatDuration(duration)}
                </span>
              </div>

              <h2 className="mt-1.5 line-clamp-2 break-words text-[clamp(20px,2vw,30px)] font-black leading-[1.08] tracking-[-0.025em] text-white">
                {title}
              </h2>

              <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-[12.5px] font-medium text-white/72">
                {artistNames.length > 0 ? (
                  artistNames.map((name, index) => (
                    <span
                      key={`${name}-${index}`}
                      className="inline-flex min-w-0 items-center gap-1"
                    >
                      <button
                        type="button"
                        data-no-drag
                        onClick={onOpenArtist(name)}
                        aria-label={`查看歌手 ${name}`}
                        title={`查看歌手「${name}」`}
                        className="max-w-[160px] truncate rounded-[4px] underline-offset-4 transition-colors duration-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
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
                  <span className="truncate">{artist}</span>
                )}
              </div>

              <div className="mt-2 flex min-w-0 items-center gap-2">
                <span
                  className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-[6px] border border-white/15 bg-black/15 px-3 text-[11px] text-white/62"
                  style={{ borderColor: accentBorder }}
                >
                  <span className="flex-shrink-0 tracking-[0.14em] text-white/40">专辑</span>
                  <span aria-hidden="true" className="h-3 w-px flex-shrink-0 bg-white/18" />
                  {albumRaw ? (
                    <button
                      type="button"
                      data-no-drag
                      onClick={onOpenAlbum}
                      aria-label={`查看专辑 ${album}`}
                      title={`查看专辑「${album}」`}
                      className="max-w-[200px] truncate text-left underline-offset-4 transition-colors duration-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    >
                      {album}
                    </button>
                  ) : (
                    <span className="truncate">{album}</span>
                  )}
                </span>
              </div>

              {actions && <div className="mt-2.5 flex justify-start">{actions}</div>}

              <div className="mt-2.5 flex items-center gap-2 border-t border-white/12 pt-2">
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
                        height: i === 0 || i === 3 ? 7 : 11,
                        backgroundColor: accent,
                        opacity: isPlaying ? 0.95 : 0.35,
                        animationPlayState: isPlaying ? 'running' : 'paused',
                      }}
                    />
                  ))}
                </span>
                <span className="text-[10px] font-bold tracking-[0.18em] text-white/55">
                  {isPlaying ? '播放中' : '已暂停'}
                </span>
                <span aria-hidden="true" className="text-white/22">
                  ·
                </span>
                <span className="text-[10px] tabular-nums tracking-[0.08em] text-white/45">
                  {formatDuration(duration)}
                </span>
              </div>
            </div>
          </div>

          <div className="h-full min-h-0 min-w-0">{lyricsPane}</div>
        </div>

        {/* 3. 底部：平面播放条 + 字号控制 */}
        <footer data-no-drag className="mt-3 flex h-14 flex-shrink-0 items-center gap-3">
          <div
            className="lyrics-flat-dock relative flex h-full min-w-0 flex-1 items-center gap-3 rounded-[16px] border border-white/15 px-3 pr-5"
            style={{ backgroundColor: palette.dock }}
          >
            <Tooltip label="返回普通歌词页" side="top">
              <button
                type="button"
                data-no-drag
                onClick={onExit}
                aria-label="退出全屏歌词，返回普通歌词页"
                className="group relative flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-white/25 p-0 transition-transform duration-200 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:scale-95"
              >
                {coverSrc ? (
                  <CrossfadeImage
                    src={`data:image/jpeg;base64,${coverSrc}`}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-full w-full items-center justify-center bg-white/[0.12]"
                  >
                    <svg className="h-4 w-4 text-white/60" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                    </svg>
                  </span>
                )}
              </button>
            </Tooltip>
            <div className="flex flex-shrink-0 items-center gap-0.5">
              <Tooltip label="上一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="上一首"
                  onClick={onPrev}
                  className="flex h-8 w-8 items-center justify-center rounded-[8px] text-white/85 transition-[color,background-color,transform] duration-150 hover:bg-white/12 hover:text-white active:scale-90"
                >
                  <SkipBack size={16} />
                </button>
              </Tooltip>
              <Tooltip label={isPlaying ? '暂停' : '播放'}>
                <button
                  type="button"
                  data-no-drag
                  aria-label={isPlaying ? '暂停播放' : '继续播放'}
                  onClick={onCoverClick}
                  className="flex h-9 w-9 items-center justify-center rounded-[10px] transition-transform duration-150 hover:scale-105 active:scale-95"
                  style={{
                    backgroundColor: playAccent,
                    color: getOnPrimary(playAccent),
                  }}
                >
                  {isPlaying ? (
                    <Pause size={16} strokeWidth={2.4} />
                  ) : (
                    <Play size={16} strokeWidth={2.4} className="ml-0.5" />
                  )}
                </button>
              </Tooltip>
              <Tooltip label="下一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="下一首"
                  onClick={onNext}
                  className="flex h-8 w-8 items-center justify-center rounded-[8px] text-white/85 transition-[color,background-color,transform] duration-150 hover:bg-white/12 hover:text-white active:scale-90"
                >
                  <SkipForward size={16} />
                </button>
              </Tooltip>
            </div>
            <span aria-hidden="true" className="h-6 w-px flex-shrink-0 bg-white/15" />
            <div className="lyrics-dock-progress min-w-0 flex-1">
              <ProgressBar duration={duration} onSeek={onSeek} accentColor={playAccent} />
            </div>
          </div>

          <div className="flex flex-shrink-0 items-center justify-end">{controls}</div>
        </footer>
      </div>

      {fontMenuPortal}
    </div>
  )
}
