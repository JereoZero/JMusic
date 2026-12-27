import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { colord } from 'colord'
import { ensureReadableAccent } from '../../config/themes'
import { cn } from '../../utils/cn'
import type { FlatLyricsPalette } from '../../utils/lyricsPalette'
import LyricsDockControls from './lyrics/LyricsDockControls'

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
 * 沉浸歌词 · 样式3（Windows 适配版 · 全屏平面海报）
 *
 * 设计约束：
 * - 纯平面：不使用 backdrop-filter / 模糊光斑 / 液态球 / 玻璃高光，只用纯色块与斜切几何色面
 * - 去掉左侧封面 / 信息栏与歌词区上下边框栏，让当前歌词占据整个窗口主舞台
 * - 底部只保留平面化的大号播放控制和一条线进度条；右上角为统一悬浮切换 / 退出控件
 * - 歌词字号 / 逐字大小 / 同屏行数由 LyricsView 的 renderLyricsPane 计算并渲染
 * - CSS 类名 lyrics-style2-* 沿用历史命名（当时 Windows 适配版为旧编号 2），仅作样式钩子保留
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
      {/* 0. 动态平面背景：极光色团 + 旋转双环 + 漂移斜切光带 + 点阵，让样式3不再是一张静态海报 */}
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
        {/* 1. 右上角：与样式1 / 样式2 共用的统一样式切换 + 退出控件（位置和尺寸完全一致） */}
        {topControls}

        {/* 2. 全屏歌词舞台：无左侧信息栏、无上下边框，整块区域全部留给歌词 */}
        <div className={cn('lyrics-pause-scale min-h-0 min-w-0 flex-1', !isPlaying && 'is-paused')}>
          {lyricsPane}
        </div>

        {/* 3. 底部平面控制条：去掉玻璃底框、放大播放 / 暂停与专辑，进度条只留一条线 */}
        <footer className="lyrics-flat-dock mt-2 flex h-16 flex-shrink-0 items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <LyricsDockControls
              variant="flat"
              coverSrc={coverSrc}
              isPlaying={isPlaying}
              duration={duration}
              playBg={playAccent}
              onExit={onExit}
              onPrev={onPrev}
              onNext={onNext}
              onTogglePlay={onCoverClick}
              onSeek={onSeek}
              tone="light"
            />
          </div>

          <div className="flex flex-shrink-0 items-center justify-end">{controls}</div>
        </footer>
      </div>

      {fontMenuPortal}
    </div>
  )
}
