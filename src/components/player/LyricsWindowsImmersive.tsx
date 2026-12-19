import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { Minimize2, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { cn } from '../../utils/cn'
import { getOnPrimary } from '../../config/themes'
import { formatDuration } from '../../utils/format'
import Tooltip from '../Tooltip'
import ProgressBar from './ProgressBar'

export interface LyricsWindowsImmersiveProps {
  bgColor: string
  accent: string
  accentSoft: string
  accentGlow: string
  accentBorder: string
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
  fontMenuPortal: ReactNode
}

/**
 * 沉浸歌词 · Windows 适配版
 *
 * 与 macOS 原版（黑胶舞台 / 斜切玻璃 / 光晕）分开渲染：
 * - 适配 Windows 原生标题栏：不依赖无边框全屏舞台，顶部保留克制的内容头部
 * - Fluent 风格：专辑色暗底 + 静态模糊封面 + 干净的圆角亚克力面板，没有旋转黑胶与斜切光带
 * - 全 flex 布局（头部 / 主体 / 底部播放条），避免绝对定位在 900×600 最小窗口下互相遮挡
 * - 动效只用 opacity / transform，静态模糊图不参与动画
 */
export default function LyricsWindowsImmersive({
  bgColor,
  accent,
  accentSoft,
  accentGlow,
  accentBorder,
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
  fontMenuPortal,
}: LyricsWindowsImmersiveProps) {
  const isPaused = !isPlaying
  const coverSize = 'clamp(190px, 34vh, 330px)'
  const onPrimary = getOnPrimary(accent)

  return (
    <div
      data-lyrics-mode="immersive"
      data-lyrics-style="windows"
      data-drag-region
      className={cn(
        'fixed inset-0 z-[90] overflow-hidden select-none',
        leaving ? 'lyrics-win-leave' : 'lyrics-win-enter',
        closing && 'opacity-0 pointer-events-none'
      )}
      style={styleVars}
    >
      {/* 1. 深色底 + 专辑主色斜向渐变 */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[#080a0f]" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-colors duration-700"
        style={{
          background: `linear-gradient(132deg, ${bgColor} 0%, #0b0e15 48%, #07090d 100%)`,
          opacity: 0.94,
        }}
      />

      {/* 2. 封面静态模糊：只做一次滤镜成像，不参与逐帧动画 */}
      {coverSrc && (
        <img
          key={`win-${title}`}
          src={`data:image/jpeg;base64,${coverSrc}`}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="lyrics-win-bg pointer-events-none absolute inset-[-14%] h-[128%] w-[128%] object-cover"
        />
      )}

      {/* 3. 压暗遮罩 + 左上角专辑色柔光（静态） */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(56% 68% at 8% 10%, ${accentGlow} 0%, transparent 62%), linear-gradient(180deg, rgba(5, 7, 11, 0.34) 0%, rgba(5, 7, 11, 0.62) 100%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/[0.10]"
      />

      <div className="relative z-10 flex h-full flex-col px-7 pb-4 pt-3">
        {/* 顶部头部：替代原版悬浮胶囊，和 Windows 原生标题栏自然衔接 */}
        <header className="flex h-9 flex-shrink-0 items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-2 w-2 flex-shrink-0 rounded-[3px]"
              style={{ backgroundColor: accent, boxShadow: `0 0 8px ${accentGlow}` }}
            />
            <span className="whitespace-nowrap text-[11px] font-semibold tracking-[0.08em] text-white/85">
              沉浸歌词
            </span>
            <span aria-hidden="true" className="h-3.5 w-px flex-shrink-0 bg-white/15" />
            <span className="truncate text-xs text-white/50">{title}</span>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2.5">
            <span className="hidden text-[10px] font-medium tracking-[0.08em] text-white/35 sm:inline">
              Windows 适配
            </span>
            <Tooltip label="退出全屏歌词 (Esc)" side="bottom" align="right">
              <button
                type="button"
                data-no-drag
                onClick={onExit}
                aria-label="退出全屏歌词"
                className="flex h-8 items-center gap-1.5 rounded-[10px] border border-white/10 bg-white/[0.06] px-3 text-[11px] font-medium text-white/70 transition-[color,background-color,transform] duration-200 hover:bg-white/10 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <Minimize2 size={14} />
                退出
              </button>
            </Tooltip>
          </div>
        </header>

        {/* 主体：左侧专辑 + 信息，右侧歌词面板 */}
        <div className="mt-2 grid min-h-0 flex-1 grid-cols-[minmax(250px,32%)_minmax(0,1fr)] gap-5">
          <div className="flex min-h-0 flex-col items-center justify-center gap-4 overflow-hidden">
            <div className="relative flex-shrink-0" style={{ width: coverSize, height: coverSize }}>
              <button
                type="button"
                onClick={onCoverClick}
                data-no-drag
                aria-label={isPaused ? '播放' : '暂停'}
                className={cn(
                  'group relative z-10 flex h-full w-full cursor-pointer select-none items-center justify-center overflow-hidden rounded-[20px] border border-white/[0.14] bg-white/[0.05] p-0',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
                )}
                style={{
                  transform: `scale(${isPaused ? 0.92 : 1})`,
                  transformOrigin: 'center',
                  willChange: 'transform',
                  boxShadow: isPaused
                    ? '0 18px 42px -22px rgba(0,0,0,0.85)'
                    : `0 24px 56px -22px rgba(0,0,0,0.85), 0 0 36px -14px ${accentGlow}`,
                  transition:
                    'transform 380ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 380ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              >
                {coverSrc ? (
                  <img
                    src={`data:image/jpeg;base64,${coverSrc}`}
                    alt={title}
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                ) : (
                  <svg className="h-16 w-16 text-white/20" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                  </svg>
                )}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[linear-gradient(150deg,rgba(255,255,255,0.14),transparent_42%)]"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity duration-200 ease-out',
                    'group-hover:opacity-100 group-focus-visible:opacity-100'
                  )}
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 text-white shadow-lg">
                    {isPaused ? (
                      <Play size={20} fill="currentColor" className="ml-0.5" />
                    ) : (
                      <Pause size={20} />
                    )}
                  </span>
                </span>
              </button>
            </div>

            {/* 歌曲信息：扁平亚克力卡片，歌手 / 专辑可点击跳转 */}
            <div
              className="w-full max-w-[360px] rounded-[16px] border px-5 pb-3 pt-3.5 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.10)]"
              style={{
                background: `linear-gradient(180deg, ${accentSoft} 0%, rgba(255,255,255,0.045) 52%)`,
                borderColor: accentBorder,
              }}
            >
              <h2 className="truncate text-[clamp(18px,1.7vw,25px)] font-bold leading-tight text-white">
                {title}
              </h2>
              <div className="mt-1.5 flex min-w-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[13px] text-white/65">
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
                        className="max-w-[160px] truncate rounded-sm underline-offset-2 transition-colors duration-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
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

              <div className="mt-2 flex justify-center">
                <span className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-[8px] border border-white/[0.08] bg-white/[0.04] px-2.5 text-[11px] text-white/50">
                  <span className="flex-shrink-0 text-white/35">专辑</span>
                  <span aria-hidden="true" className="h-3 w-px flex-shrink-0 bg-white/12" />
                  {albumRaw ? (
                    <button
                      type="button"
                      data-no-drag
                      onClick={onOpenAlbum}
                      aria-label={`查看专辑 ${album}`}
                      title={`查看专辑「${album}」`}
                      className="max-w-[200px] truncate rounded-sm underline-offset-2 transition-colors duration-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    >
                      {album}
                    </button>
                  ) : (
                    <span className="truncate">{album}</span>
                  )}
                </span>
              </div>

              <div className="mt-2.5 flex items-center justify-center gap-2 border-t border-white/[0.07] pt-2">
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
                        height: i === 0 || i === 3 ? 7 : 10,
                        backgroundColor: accent,
                        opacity: isPlaying ? 0.95 : 0.35,
                        animationPlayState: isPlaying ? 'running' : 'paused',
                      }}
                    />
                  ))}
                </span>
                <span className="text-[10px] font-medium tracking-[0.12em] text-white/50">
                  {isPlaying ? '播放中' : '已暂停'}
                </span>
                <span aria-hidden="true" className="text-white/20">
                  ·
                </span>
                <span className="text-[10px] tabular-nums tracking-[0.08em] text-white/40">
                  {formatDuration(duration)}
                </span>
              </div>
            </div>
          </div>

          <div className="h-full min-h-0 min-w-0">{lyricsPane}</div>
        </div>

        {/* 底部：内嵌播放条 + 右侧字号 / 风格切换（不再用绝对定位浮在歌词上） */}
        <footer data-no-drag className="mt-3 flex h-[58px] flex-shrink-0 items-center gap-3">
          <div className="lyrics-win-panel lyrics-win-dock flex h-full min-w-0 flex-1 items-center gap-3 rounded-[16px] border border-white/[0.10] bg-[#11141b]/75 pl-3 pr-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_16px_36px_-24px_rgba(0,0,0,0.85)]">
            {coverSrc ? (
              <img
                src={`data:image/jpeg;base64,${coverSrc}`}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="h-9 w-9 flex-shrink-0 rounded-[8px] border border-white/10 object-cover"
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[8px] border border-white/10 bg-white/[0.05]"
              >
                <svg className="h-4 w-4 text-white/35" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                </svg>
              </div>
            )}
            <div className="flex flex-shrink-0 items-center gap-0.5">
              <Tooltip label="上一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="上一首"
                  onClick={onPrev}
                  className="flex h-8 w-8 items-center justify-center rounded-[8px] text-white/60 transition-[color,background-color,transform] duration-200 hover:bg-white/10 hover:text-white active:scale-90"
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
                  className="flex h-9 w-9 items-center justify-center rounded-[10px] transition-transform duration-200 hover:scale-105 active:scale-90"
                  style={{ backgroundColor: accent, color: onPrimary }}
                >
                  {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
                </button>
              </Tooltip>
              <Tooltip label="下一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="下一首"
                  onClick={onNext}
                  className="flex h-8 w-8 items-center justify-center rounded-[8px] text-white/60 transition-[color,background-color,transform] duration-200 hover:bg-white/10 hover:text-white active:scale-90"
                >
                  <SkipForward size={16} />
                </button>
              </Tooltip>
            </div>
            <span aria-hidden="true" className="h-6 w-px flex-shrink-0 bg-white/10" />
            <div className="lyrics-dock-progress min-w-0 flex-1">
              <ProgressBar duration={duration} onSeek={onSeek} accentColor={accent} />
            </div>
          </div>

          <div className="flex flex-shrink-0 items-center justify-end">{controls}</div>
        </footer>
      </div>

      {fontMenuPortal}
    </div>
  )
}
