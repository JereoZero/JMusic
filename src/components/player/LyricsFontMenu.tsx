import type { CSSProperties, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react'
import Tooltip from '../Tooltip'
import LyricsFullscreenIcon from './lyrics/LyricsFullscreenIcon'
import { cn } from '../../utils/cn'
import { getOnPrimary } from '../../config/themes'
import {
  formatLyricOffset,
  LYRIC_OFFSET_FINE_STEP_MS,
  LYRIC_OFFSET_STEP_MS,
  MAX_LYRIC_OFFSET_MS,
  MIN_LYRIC_OFFSET_MS,
  setLyricOffsetMs as changeLyricOffsetMs,
} from '../../hooks/useLyricOffset'
import { IMMERSIVE_STYLE_OPTIONS, type ImmersiveLyricsStyle } from '../../utils/lyricsStyle'
import {
  DEFAULT_LYRIC_FONT_SIZE,
  MIN_LYRIC_FONT_SIZE,
  MAX_LYRIC_FONT_SIZE,
} from '../../utils/lyricsFontSize'

const STYLE_OPTION_HINTS: Partial<Record<ImmersiveLyricsStyle, string>> = {
  'apple-css': '克制逐字上浮',
  'apple-css-611': '背景平面倾斜，扫光逐字扶正',
  'apple-css-612': '背景轻 3D 后仰，扫光逐字扶正',
  'apple-css-2': '字体端正，纯白光扫过',
  'apple-token-71': '整行柔光扫过',
  'apple-token-72': '整行柔和渐亮轻浮',
}

interface LyricsFontMenuProps {
  menu: { x: number; y: number } | null
  menuRef: RefObject<HTMLDivElement | null>
  isImmersive: boolean
  immersiveStyle: ImmersiveLyricsStyle
  styleVars: CSSProperties
  useFlatBg: boolean
  playerBarSurface: string
  playBg: string
  lyricFontSize: number
  lyricOffsetMs: number
  songPath?: string
  onClose: () => void
  onExitImmersive: () => void
  onEnterImmersive: () => void
  onChangeStyle: (style: ImmersiveLyricsStyle) => void
  onChangeFontSize: (next: number) => void
}

export default function LyricsFontMenu({
  menu,
  menuRef,
  isImmersive,
  immersiveStyle,
  styleVars,
  useFlatBg,
  playerBarSurface,
  playBg,
  lyricFontSize,
  lyricOffsetMs,
  songPath,
  onClose,
  onExitImmersive,
  onEnterImmersive,
  onChangeStyle,
  onChangeFontSize,
}: LyricsFontMenuProps) {
  if (!menu) return null
  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-label="歌词字号与偏移调整"
      data-no-drag
      className={cn(
        'theme-overlay lyrics-font-menu fixed z-[130] w-60 p-2 rounded-[16px] select-none animate-menu-in',
        'border border-[color:var(--hairline)]',
        'shadow-[0_16px_40px_-20px_rgba(0,0,0,0.72)]'
      )}
      style={{
        left: menu.x,
        top: menu.y,
        ...styleVars,
        // 平面主题保持底边栏同源不透明表面；渐变 / 模糊 / 玻璃主题由主题表面变量接管
        ...(useFlatBg ? { backgroundColor: playerBarSurface } : {}),
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {isImmersive ? (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose()
              onExitImmersive()
            }}
            className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.02] [--dock-press-scale:0.98] flex h-8 w-full items-center gap-2 rounded-[10px] bg-white/[0.10] px-2.5 text-left text-[12px] font-semibold text-white hover:bg-white/[0.18]"
          >
            <LyricsFullscreenIcon direction="exit" size={13} />
            返回主界面
          </button>
          <div className="mt-1.5 px-1">
            <span className="text-[11px] font-medium">切换歌词样式（开发中）</span>
            <div
              role="group"
              aria-label="切换歌词样式"
              className="mt-1.5 flex flex-wrap items-center gap-1"
            >
              {IMMERSIVE_STYLE_OPTIONS.map((option) => {
                const active = immersiveStyle === option.value
                const hint = STYLE_OPTION_HINTS[option.value]
                const tooltipLabel = hint
                  ? `切换歌词样式 ${option.label}（${hint}）`
                  : `切换歌词样式 ${option.label}`
                return (
                  <Tooltip key={option.value} label={tooltipLabel} side="top" className="contents">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      aria-label={`切换歌词样式 ${option.label}`}
                      onClick={() => onChangeStyle(option.value)}
                      className={cn(
                        'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-7 min-w-[28px] items-center justify-center whitespace-nowrap rounded-full px-1.5 py-0 text-[11px] font-semibold transition-colors duration-150',
                        active
                          ? 'text-white'
                          : 'bg-white/[0.06] hover:bg-white/[0.12] hover:text-white'
                      )}
                      style={
                        active
                          ? {
                              backgroundColor: playBg,
                              color: getOnPrimary(playBg),
                            }
                          : undefined
                      }
                    >
                      {option.label}
                    </button>
                  </Tooltip>
                )
              })}
            </div>
          </div>
          <div className="my-1.5 h-px bg-white/10" />
        </>
      ) : (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={onEnterImmersive}
            className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.02] [--dock-press-scale:0.98] flex h-8 w-full items-center gap-2 rounded-[10px] bg-white/[0.10] px-2.5 text-left text-[12px] font-semibold text-white hover:bg-white/[0.18]"
          >
            <LyricsFullscreenIcon direction="enter" size={13} />
            进入全屏歌词
          </button>
          <div className="my-1.5 h-px bg-white/10" />
        </>
      )}
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold">歌词字号</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="w-7 text-right text-[11px] text-white/60 tabular-nums">
            {lyricFontSize}px
          </span>
          <button
            type="button"
            onClick={() => onChangeFontSize(DEFAULT_LYRIC_FONT_SIZE)}
            className="hit-expand-y [--hit-expand:8px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex h-5 w-[38px] items-center justify-end rounded-full px-0 text-right text-[10px] leading-none text-white/60 hover:bg-white/[0.10] hover:text-white"
          >
            重置
          </button>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <Tooltip label="减小歌词字号" side="top" className="contents">
          <button
            type="button"
            onClick={() => onChangeFontSize(lyricFontSize - 2)}
            disabled={lyricFontSize <= MIN_LYRIC_FONT_SIZE}
            className="hit-expand [--hit-expand:3px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.10] text-white/80 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
            aria-label="减小歌词字号"
          >
            <Minus size={13} />
          </button>
        </Tooltip>
        <input
          type="range"
          min={MIN_LYRIC_FONT_SIZE}
          max={MAX_LYRIC_FONT_SIZE}
          step={1}
          value={lyricFontSize}
          onChange={(e) => onChangeFontSize(Number(e.target.value))}
          className="h-1 flex-1 cursor-pointer"
          style={{ accentColor: playBg }}
          aria-label="歌词字号"
          aria-valuetext={`${lyricFontSize}px`}
        />
        <Tooltip label="增大歌词字号" side="top" className="contents">
          <button
            type="button"
            onClick={() => onChangeFontSize(lyricFontSize + 2)}
            disabled={lyricFontSize >= MAX_LYRIC_FONT_SIZE}
            className="hit-expand [--hit-expand:3px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.10] text-white/80 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
            aria-label="增大歌词字号"
          >
            <Plus size={13} />
          </button>
        </Tooltip>
      </div>

      <div className="my-1.5 h-px bg-white/10" />
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold">歌词偏移</span>
        <span className="w-[38px] text-right text-[11px] text-white/60 tabular-nums">
          {formatLyricOffset(lyricOffsetMs)}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <Tooltip label="提前：歌词整体向上移" side="top" className="contents">
          <button
            type="button"
            onClick={() => changeLyricOffsetMs(songPath, lyricOffsetMs - LYRIC_OFFSET_STEP_MS)}
            disabled={lyricOffsetMs <= MIN_LYRIC_OFFSET_MS}
            className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] flex h-7 min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full bg-white/[0.10] text-[10.5px] text-white/80 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
            aria-label="歌词提前 0.5 秒"
          >
            <ChevronUp size={12} />
            0.5s
          </button>
        </Tooltip>
        <button
          type="button"
          onClick={() => changeLyricOffsetMs(songPath, 0)}
          disabled={lyricOffsetMs === 0}
          aria-label="归零"
          className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] h-7 shrink-0 rounded-full bg-white/[0.10] px-2 text-[10.5px] hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
        >
          归零
        </button>
        <Tooltip label="延后：歌词整体向下移" side="top" className="contents">
          <button
            type="button"
            onClick={() => changeLyricOffsetMs(songPath, lyricOffsetMs + LYRIC_OFFSET_STEP_MS)}
            disabled={lyricOffsetMs >= MAX_LYRIC_OFFSET_MS}
            className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] flex h-7 min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full bg-white/[0.10] text-[10.5px] text-white/80 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
            aria-label="歌词延后 0.5 秒"
          >
            <ChevronDown size={12} />
            0.5s
          </button>
        </Tooltip>
      </div>
      <div className="mt-1 flex items-center gap-1">
        <Tooltip label="精细提前：每次 0.1 秒" side="top" className="contents">
          <button
            type="button"
            onClick={() => changeLyricOffsetMs(songPath, lyricOffsetMs - LYRIC_OFFSET_FINE_STEP_MS)}
            disabled={lyricOffsetMs <= MIN_LYRIC_OFFSET_MS}
            className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] flex h-6 min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full bg-white/[0.06] text-[10px] text-white/70 hover:bg-white/[0.14] hover:text-white disabled:pointer-events-none disabled:opacity-30"
            aria-label="歌词提前 0.1 秒"
          >
            <ChevronUp size={11} />
            0.1s
          </button>
        </Tooltip>
        <Tooltip label="精细延后：每次 0.1 秒" side="top" className="contents">
          <button
            type="button"
            onClick={() => changeLyricOffsetMs(songPath, lyricOffsetMs + LYRIC_OFFSET_FINE_STEP_MS)}
            disabled={lyricOffsetMs >= MAX_LYRIC_OFFSET_MS}
            className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] flex h-6 min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full bg-white/[0.06] text-[10px] text-white/70 hover:bg-white/[0.14] hover:text-white disabled:pointer-events-none disabled:opacity-30"
            aria-label="歌词延后 0.1 秒"
          >
            <ChevronDown size={11} />
            0.1s
          </button>
        </Tooltip>
      </div>
    </div>,
    document.body
  )
}
