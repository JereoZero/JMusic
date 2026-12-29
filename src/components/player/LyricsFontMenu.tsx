import { useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react'
import Tooltip from '../Tooltip'
import LyricsFullscreenIcon from './lyrics/LyricsFullscreenIcon'
import { cn } from '../../utils/cn'
import {
  formatLyricOffset,
  LYRIC_OFFSET_STEP_OPTIONS_MS,
  MAX_LYRIC_OFFSET_MS,
  MIN_LYRIC_OFFSET_MS,
  setLyricOffsetMs as changeLyricOffsetMs,
  type LyricOffsetStepMs,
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

const OFFSET_STEP_STORAGE_KEY = 'jlocal:lyrics-offset-step-ms'
const DEFAULT_OFFSET_STEP_MS: LyricOffsetStepMs = 50
const OFFSET_STEP_LABELS: Record<LyricOffsetStepMs, string> = {
  500: '0.5s',
  50: '50ms',
  1: '1ms',
}
const OFFSET_STEP_ARIA_LABELS: Record<LyricOffsetStepMs, string> = {
  500: '0.5 秒',
  50: '50 毫秒',
  1: '1 毫秒',
}

function isOffsetStepMs(value: number): value is LyricOffsetStepMs {
  return (LYRIC_OFFSET_STEP_OPTIONS_MS as readonly number[]).includes(value)
}

function readOffsetStepMs(): LyricOffsetStepMs {
  try {
    const stored = Number(localStorage.getItem(OFFSET_STEP_STORAGE_KEY))
    if (isOffsetStepMs(stored)) return stored
  } catch {
    // localStorage 不可用时退回默认 50ms
  }
  return DEFAULT_OFFSET_STEP_MS
}

interface LyricsFontMenuProps {
  menu: { x: number; y: number } | null
  menuRef: RefObject<HTMLDivElement | null>
  isImmersive: boolean
  immersiveStyle: ImmersiveLyricsStyle
  styleVars: CSSProperties
  useFlatBg: boolean
  playerBarSurface: string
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
  lyricFontSize,
  lyricOffsetMs,
  songPath,
  onClose,
  onExitImmersive,
  onEnterImmersive,
  onChangeStyle,
  onChangeFontSize,
}: LyricsFontMenuProps) {
  const [offsetStepMs, setOffsetStepMs] = useState<LyricOffsetStepMs>(readOffsetStepMs)

  if (!menu) return null

  const stepAriaLabel = OFFSET_STEP_ARIA_LABELS[offsetStepMs]
  const chooseOffsetStep = (step: LyricOffsetStepMs) => {
    setOffsetStepMs(step)
    try {
      localStorage.setItem(OFFSET_STEP_STORAGE_KEY, String(step))
    } catch {
      // 持久化失败不影响本次会话内调节
    }
  }

  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-label="歌词字号与偏移调整"
      data-no-drag
      className={cn(
        'theme-overlay lyrics-font-menu fixed z-[130] w-[240px] max-w-[calc(100vw-16px)] p-2 select-none animate-menu-in',
        'rounded-[16px] border border-[color:var(--hairline)]',
        'shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_16px_40px_-16px_rgba(0,0,0,0.78)]'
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
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose()
            onExitImmersive()
          }}
          className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.02] [--dock-press-scale:0.98] flex h-8 w-full items-center gap-2 rounded-[9px] px-2 text-left text-[12px] font-medium text-white/90 hover:bg-white/[0.08] hover:text-white"
        >
          <LyricsFullscreenIcon direction="exit" size={14} />
          返回主界面
        </button>
      ) : (
        <button
          type="button"
          role="menuitem"
          onClick={onEnterImmersive}
          className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.02] [--dock-press-scale:0.98] flex h-8 w-full items-center gap-2 rounded-[9px] px-2 text-left text-[12px] font-medium text-white/90 hover:bg-white/[0.08] hover:text-white"
        >
          <LyricsFullscreenIcon direction="enter" size={14} />
          进入全屏歌词
        </button>
      )}

      {isImmersive && (
        <div className="mt-1.5 px-0.5">
          <div className="mb-1 text-[11px] font-medium text-white/60">歌词样式</div>
          <div
            role="group"
            aria-label="切换歌词样式"
            className="flex flex-wrap items-center gap-0.5 rounded-[9px] bg-white/[0.055] p-0.5"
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
                      'm3-state flex h-6 min-w-[34px] flex-1 items-center justify-center whitespace-nowrap rounded-[7px] px-1.5 py-0 text-[10.5px] font-semibold transition-colors duration-150',
                      active
                        ? 'bg-white/[0.18] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                        : 'text-white/60 hover:bg-white/[0.07] hover:text-white'
                    )}
                  >
                    {option.label}
                  </button>
                </Tooltip>
              )
            })}
          </div>
        </div>
      )}

      <div className="mt-2 border-t border-white/[0.08] px-0.5 pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-white/60">歌词字号</span>
          <button
            type="button"
            onClick={() => onChangeFontSize(DEFAULT_LYRIC_FONT_SIZE)}
            disabled={lyricFontSize === DEFAULT_LYRIC_FONT_SIZE}
            aria-label="重置歌词字号"
            className="hit-expand-y [--hit-expand:8px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex h-4 items-center rounded-md px-1 text-[10px] leading-none text-white/60 hover:bg-white/[0.10] hover:text-white disabled:pointer-events-none disabled:opacity-30"
          >
            重置
          </button>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <Tooltip label="减小歌词字号" side="top" className="contents">
            <button
              type="button"
              onClick={() => onChangeFontSize(lyricFontSize - 2)}
              disabled={lyricFontSize <= MIN_LYRIC_FONT_SIZE}
              className="hit-expand [--hit-expand:3px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.07] text-white/80 hover:bg-white/[0.13] hover:text-white disabled:pointer-events-none disabled:opacity-30"
              aria-label="减小歌词字号"
            >
              <Minus size={13} />
            </button>
          </Tooltip>
          <span className="flex items-baseline justify-center gap-0.5 text-white tabular-nums">
            <span className="text-[15px] font-semibold leading-none">{lyricFontSize}</span>
            <span className="text-[10px] font-medium leading-none text-white/50">px</span>
          </span>
          <Tooltip label="增大歌词字号" side="top" className="contents">
            <button
              type="button"
              onClick={() => onChangeFontSize(lyricFontSize + 2)}
              disabled={lyricFontSize >= MAX_LYRIC_FONT_SIZE}
              className="hit-expand [--hit-expand:3px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.07] text-white/80 hover:bg-white/[0.13] hover:text-white disabled:pointer-events-none disabled:opacity-30"
              aria-label="增大歌词字号"
            >
              <Plus size={13} />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="mt-2 border-t border-white/[0.08] px-0.5 pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-white/60">歌词偏移</span>
          <div className="flex items-center gap-1">
            <span className="min-w-[42px] text-right text-[11px] font-medium text-white/70 tabular-nums">
              {formatLyricOffset(lyricOffsetMs)}
            </span>
            <button
              type="button"
              onClick={() => changeLyricOffsetMs(songPath, 0)}
              disabled={lyricOffsetMs === 0}
              aria-label="重置歌词偏移"
              className="hit-expand-y [--hit-expand:8px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex h-4 items-center rounded-md px-1 text-[10px] leading-none text-white/60 hover:bg-white/[0.10] hover:text-white disabled:pointer-events-none disabled:opacity-30"
            >
              重置
            </button>
          </div>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="whitespace-nowrap text-[11px] font-medium text-white/60">
              每次步进
            </span>
            <div
              role="group"
              aria-label="每次步进"
              className="flex items-center gap-0.5 rounded-[8px] bg-white/[0.055] p-0.5"
            >
              {LYRIC_OFFSET_STEP_OPTIONS_MS.map((step) => {
                const active = offsetStepMs === step
                const stepLabel = OFFSET_STEP_LABELS[step]
                const ariaLabel = `步进 ${OFFSET_STEP_ARIA_LABELS[step]}`
                return (
                  <button
                    key={step}
                    type="button"
                    aria-pressed={active}
                    aria-label={ariaLabel}
                    onClick={() => chooseOffsetStep(step)}
                    className={cn(
                      'm3-state h-6 min-w-[32px] rounded-[6px] px-1.5 text-[10px] font-semibold tabular-nums transition-colors duration-150',
                      active
                        ? 'bg-white/[0.18] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                        : 'text-white/60 hover:bg-white/[0.07] hover:text-white'
                    )}
                  >
                    {stepLabel}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-1">
            <Tooltip label="提前：歌词整体向上移" side="top" className="contents">
              <button
                type="button"
                onClick={() => changeLyricOffsetMs(songPath, lyricOffsetMs - offsetStepMs)}
                disabled={lyricOffsetMs <= MIN_LYRIC_OFFSET_MS}
                className="m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-6 w-8 items-center justify-center rounded-[8px] border border-white/[0.09] bg-white/[0.065] text-white/80 hover:bg-white/[0.12] hover:text-white disabled:pointer-events-none disabled:opacity-30"
                aria-label={`歌词提前 ${stepAriaLabel}`}
              >
                <ChevronUp size={14} strokeWidth={2.4} />
              </button>
            </Tooltip>
            <Tooltip label="延后：歌词整体向下移" side="top" className="contents">
              <button
                type="button"
                onClick={() => changeLyricOffsetMs(songPath, lyricOffsetMs + offsetStepMs)}
                disabled={lyricOffsetMs >= MAX_LYRIC_OFFSET_MS}
                className="m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-6 w-8 items-center justify-center rounded-[8px] border border-white/[0.09] bg-white/[0.065] text-white/80 hover:bg-white/[0.12] hover:text-white disabled:pointer-events-none disabled:opacity-30"
                aria-label={`歌词延后 ${stepAriaLabel}`}
              >
                <ChevronDown size={14} strokeWidth={2.4} />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
