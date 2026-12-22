import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { colord } from 'colord'
import { Minimize2, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { cn } from '../../utils/cn'
import { getOnPrimary } from '../../config/themes'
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
 * 沉浸歌词 · 样式2（全屏平面海报）
 *
 * 设计约束：
 * - 纯平面：不使用 backdrop-filter / 模糊光斑 / 液态球 / 玻璃高光，只用纯色块与斜切几何色面
 * - 去掉左侧封面 / 信息栏与歌词区上下边框栏，让当前歌词占据整个窗口主舞台
 * - 只保留弱化的底部播放条与右上角悬浮切换 / 退出控件
 * - 歌词字号 / 逐字大小 / 同屏行数由 LyricsView 的 renderLyricsPane 计算并渲染
 */
export default function LyricsFlatImmersive({
  palette,
  accent,
  styleVars,
  coverSrc,
  isPlaying,
  duration,
  leaving,
  closing,
  onExit,
  onCoverClick,
  onPrev,
  onNext,
  onSeek,
  lyricsPane,
  controls,
  styleSwitcher,
  fontMenuPortal,
}: LyricsFlatImmersiveProps) {
  const accentSoft = colord(accent).alpha(0.28).toRgbString()
  const playAccent = colord(accent).lighten(0.26).saturate(0.12).toHex()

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

      <div className="relative z-10 flex h-full flex-col px-5 pb-2.5 pt-3">
        {/* 1. 右上角悬浮控件：不再占一整条顶栏，给歌词留出完整高度 */}
        <div
          data-no-drag
          className="lyrics-flat-top-controls absolute right-5 top-3 z-30 flex items-center gap-2"
        >
          <span className="text-[9px] font-bold tracking-[0.20em] text-white/32">FLAT</span>
          {styleSwitcher}
          <Tooltip label="退出全屏歌词 (Esc)" side="bottom" align="right">
            <button
              type="button"
              data-no-drag
              onClick={onExit}
              aria-label="退出全屏歌词"
              className="flex h-8 items-center gap-1.5 rounded-[8px] border border-white/15 bg-black/15 px-2.5 text-[11px] font-medium text-white/70 transition-[background-color,transform] duration-150 hover:bg-white/12 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <Minimize2 size={14} />
              退出
            </button>
          </Tooltip>
        </div>

        {/* 2. 全屏歌词舞台：无左侧信息栏、无上下边框，整块区域全部留给歌词 */}
        <div className="min-h-0 min-w-0 flex-1">{lyricsPane}</div>

        {/* 3. 底部播放条：保留可用控制，但整体弱化存在感 */}
        <footer
          data-no-drag
          className="mt-1.5 flex h-10 flex-shrink-0 items-center gap-2 opacity-60 transition-opacity duration-200 hover:opacity-100"
        >
          <div
            className="relative flex h-full min-w-0 flex-1 items-center gap-2 rounded-[12px] border border-white/10 px-2 pr-4"
            style={{ backgroundColor: colord(palette.dock).alpha(0.42).toRgbString() }}
          >
            <Tooltip label="返回普通歌词页" side="top">
              <button
                type="button"
                data-no-drag
                onClick={onExit}
                aria-label="退出全屏歌词，返回普通歌词页"
                className="group relative flex h-7 w-7 flex-shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-white/15 p-0 transition-transform duration-200 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:scale-95"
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
                    className="flex h-full w-full items-center justify-center bg-white/[0.10]"
                  >
                    <svg
                      className="h-3.5 w-3.5 text-white/50"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                    >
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
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] text-white/65 transition-[color,background-color,transform] duration-150 hover:bg-white/10 hover:text-white active:scale-90"
                >
                  <SkipBack size={14} />
                </button>
              </Tooltip>
              <Tooltip label={isPlaying ? '暂停' : '播放'}>
                <button
                  type="button"
                  data-no-drag
                  aria-label={isPlaying ? '暂停播放' : '继续播放'}
                  onClick={onCoverClick}
                  className="flex h-8 w-8 items-center justify-center rounded-[8px] opacity-85 transition-[opacity,transform] duration-150 hover:scale-105 hover:opacity-100 active:scale-95"
                  style={{
                    backgroundColor: playAccent,
                    color: getOnPrimary(playAccent),
                  }}
                >
                  {isPlaying ? (
                    <Pause size={14} strokeWidth={2.4} />
                  ) : (
                    <Play size={14} strokeWidth={2.4} className="ml-0.5" />
                  )}
                </button>
              </Tooltip>
              <Tooltip label="下一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="下一首"
                  onClick={onNext}
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] text-white/65 transition-[color,background-color,transform] duration-150 hover:bg-white/10 hover:text-white active:scale-90"
                >
                  <SkipForward size={14} />
                </button>
              </Tooltip>
            </div>
            <span aria-hidden="true" className="h-5 w-px flex-shrink-0 bg-white/10" />
            <div className="lyrics-dock-progress min-w-0 flex-1">
              <ProgressBar duration={duration} onSeek={onSeek} accentColor={playAccent} />
            </div>
          </div>

          <div className="flex flex-shrink-0 items-center justify-end opacity-75">{controls}</div>
        </footer>
      </div>

      {fontMenuPortal}
    </div>
  )
}
