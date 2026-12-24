import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { colord } from 'colord'
import { ensureReadableAccent } from '../../config/themes'
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { cn } from '../../utils/cn'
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
  /** 沉浸样式互切时跳过根节点入场淡入，防止主界面闪现 */
  suppressEnter?: boolean
  closing: boolean
  onExit: () => void
  /** 整块沉浸歌词舞台右键（含底栏空白区）统一打开歌词字号菜单 */
  onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void
  onCoverClick: () => void
  onOpenAlbum: (e: MouseEvent) => void
  onOpenArtist: (name: string) => (e: MouseEvent) => void
  onPrev: () => void
  onNext: () => void
  onSeek: (time: number) => void | Promise<void>
  lyricsPane: ReactNode
  controls: ReactNode
  actions?: ReactNode
  /** 由 LyricsView 统一渲染的右上角退出按钮，确保所有样式位置一致 */
  topControls?: ReactNode
  fontMenuPortal: ReactNode
}

/**
 * 沉浸歌词 · 样式2（全屏平面海报）
 *
 * 设计约束：
 * - 纯平面：不使用 backdrop-filter / 模糊光斑 / 液态球 / 玻璃高光，只用纯色块与斜切几何色面
 * - 去掉左侧封面 / 信息栏与歌词区上下边框栏，让当前歌词占据整个窗口主舞台
 * - 底部只保留平面化的大号播放控制和一条线进度条；右上角为统一悬浮切换 / 退出控件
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
  suppressEnter = false,
  closing,
  onExit,
  onContextMenu,
  onCoverClick,
  onPrev,
  onNext,
  onSeek,
  lyricsPane,
  controls,
  topControls,
  fontMenuPortal,
}: LyricsFlatImmersiveProps) {
  const playAccent = ensureReadableAccent(colord(accent).lighten(0.26).saturate(0.12).toHex())

  return (
    <div
      data-lyrics-mode="immersive"
      data-lyrics-style="windows"
      data-lyrics-playing={isPlaying ? 'true' : 'false'}
      data-drag-region
      data-context-hint
      onContextMenu={onContextMenu}
      className={cn(
        'fixed inset-0 z-[90] overflow-hidden select-none',
        leaving ? 'lyrics-win-leave' : suppressEnter ? undefined : 'lyrics-win-enter',
        closing && 'opacity-0 pointer-events-none'
      )}
      style={{
        ...styleVars,
        backgroundColor: palette.canvas,
        backgroundImage: `radial-gradient(74% 86% at 100% 0%, ${colord(accent).alpha(0.42).toRgbString()} 0%, transparent 62%), radial-gradient(70% 78% at 0% 100%, ${colord(palette.panel).alpha(0.82).toRgbString()} 0%, transparent 66%), linear-gradient(135deg, ${palette.canvas} 0%, ${palette.band} 46%, ${palette.panel} 100%)`,
      }}
    >
      {/* 0. 动态平面背景：极光色团 + 旋转双环 + 漂移斜切光带 + 点阵，让样式2不再是一张静态海报 */}
      <div
        aria-hidden="true"
        className="lyrics-style2-bg pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="lyrics-style2-aurora lyrics-style2-aurora-a"
          style={{
            background: `radial-gradient(circle at 34% 30%, ${colord(accent).lighten(0.14).alpha(0.56).toRgbString()} 0%, ${colord(accent).alpha(0.26).toRgbString()} 34%, transparent 68%)`,
          }}
        />
        <div
          className="lyrics-style2-aurora lyrics-style2-aurora-b"
          style={{
            background: `radial-gradient(circle at 60% 42%, ${colord(accent).alpha(0.44).toRgbString()} 0%, ${colord(accent).darken(0.08).alpha(0.2).toRgbString()} 40%, transparent 70%)`,
          }}
        />
        <div
          className="lyrics-style2-aurora lyrics-style2-aurora-c"
          style={{
            background: `radial-gradient(circle at 50% 50%, ${colord(palette.panel).lighten(0.16).alpha(0.72).toRgbString()} 0%, transparent 70%)`,
          }}
        />
        <div
          className="lyrics-style2-ring lyrics-style2-ring-a"
          style={{ borderColor: colord(accent).alpha(0.38).toRgbString() }}
        />
        <div
          className="lyrics-style2-ring lyrics-style2-ring-b"
          style={{ borderColor: colord(accent).alpha(0.24).toRgbString() }}
        />
        <div
          className="lyrics-style2-ring lyrics-style2-ring-c"
          style={{ borderColor: 'rgba(255,255,255,0.10)' }}
        />
        <div
          className="lyrics-style2-beam lyrics-style2-beam-a"
          style={{ backgroundColor: accent }}
        />
        <div
          className="lyrics-style2-beam lyrics-style2-beam-b"
          style={{ backgroundColor: accent }}
        />
        <div
          className="lyrics-style2-beam lyrics-style2-beam-c"
          style={{ backgroundColor: colord(accent).lighten(0.22).toRgbString() }}
        />
        <div className="lyrics-style2-dots" />
        <div className="lyrics-style2-vignette" />
      </div>

      <div className="relative z-10 flex h-full flex-col px-5 pb-3 pt-3">
        {/* 1. 右上角：与样式1 / 样式3 共用的统一样式切换 + 退出控件（位置和尺寸完全一致） */}
        {topControls}

        {/* 2. 全屏歌词舞台：无左侧信息栏、无上下边框，整块区域全部留给歌词 */}
        <div className={cn('lyrics-pause-scale min-h-0 min-w-0 flex-1', !isPlaying && 'is-paused')}>
          {lyricsPane}
        </div>

        {/* 3. 底部平面控制条：去掉玻璃底框、放大播放 / 暂停与专辑，进度条只留一条线 */}
        <footer className="lyrics-flat-dock mt-2 flex h-16 flex-shrink-0 items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Tooltip label="返回普通歌词页" side="top">
              <button
                type="button"
                data-no-drag
                onClick={onExit}
                aria-label="退出全屏歌词，返回普通歌词页"
                className="group relative flex h-12 w-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-[12px] border-0 bg-white/[0.08] p-0 transition-[transform,opacity] duration-150 hover:scale-105 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:scale-[0.9] active:opacity-70"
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
                    <svg className="h-5 w-5 text-white/50" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                    </svg>
                  </span>
                )}
              </button>
            </Tooltip>
            <div className="flex flex-shrink-0 items-center gap-1">
              <Tooltip label="上一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="上一首"
                  onClick={onPrev}
                  className="flex h-10 w-10 items-center justify-center rounded-[6px] text-white/75 transition-[color,background-color,transform] duration-150 hover:scale-110 hover:bg-white/10 hover:text-white active:scale-[0.86] active:bg-white/20"
                >
                  <SkipBack size={18} />
                </button>
              </Tooltip>
              <Tooltip label={isPlaying ? '暂停' : '播放'}>
                <button
                  type="button"
                  data-no-drag
                  aria-label={isPlaying ? '暂停播放' : '继续播放'}
                  onClick={onCoverClick}
                  className="flex h-12 w-12 items-center justify-center rounded-full transition-[transform,filter,opacity] duration-150 hover:scale-[1.08] hover:brightness-110 hover:opacity-95 active:scale-[0.88] active:brightness-95 active:opacity-80"
                  style={{
                    backgroundColor: playAccent,
                    color: '#ffffff',
                  }}
                >
                  {isPlaying ? (
                    <Pause size={20} fill="currentColor" strokeWidth={1.8} />
                  ) : (
                    <Play size={20} fill="currentColor" strokeWidth={1.8} className="ml-0.5" />
                  )}
                </button>
              </Tooltip>
              <Tooltip label="下一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="下一首"
                  onClick={onNext}
                  className="flex h-10 w-10 items-center justify-center rounded-[6px] text-white/75 transition-[color,background-color,transform] duration-150 hover:scale-110 hover:bg-white/10 hover:text-white active:scale-[0.86] active:bg-white/20"
                >
                  <SkipForward size={18} />
                </button>
              </Tooltip>
            </div>
            <span aria-hidden="true" className="mx-0.5 h-6 w-px flex-shrink-0 bg-white/12" />
            <div className="lyrics-dock-progress min-w-0 flex-1">
              <ProgressBar
                duration={duration}
                onSeek={onSeek}
                accentColor={playAccent}
                tone="light"
              />
            </div>
          </div>

          <div className="flex flex-shrink-0 items-center justify-end">{controls}</div>
        </footer>
      </div>

      {fontMenuPortal}
    </div>
  )
}
