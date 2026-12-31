import { useLayoutEffect, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronUp, Minus, Plus, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import Tooltip from '../Tooltip'
import { useOverlayPresence } from '../../hooks/useOverlayPresence'
import LyricsFullscreenIcon from './lyrics/LyricsFullscreenIcon'
import { IS_PRO_EDITION } from '../../config/edition'
import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { usePlayerStore } from '../../stores/playerStore'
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
  'apple-css': '轻 3D 后仰扶正，扫光边带起字顶微涌',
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

const metricLabelClass = 'text-[10.5px] font-medium text-white/60'
const DENSE_STYLE_LAYOUT = IMMERSIVE_STYLE_OPTIONS.length > 2
const stepperShellClass = 'flex shrink-0 flex-col overflow-hidden rounded-[6px] bg-white/[0.07]'
const segmentTrackClass = 'flex items-center gap-0.5 rounded-[7px] bg-white/[0.06] p-0.5'
const segmentActiveClass =
  'bg-white/[0.18] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
const segmentIdleClass = 'text-white/60 hover:bg-white/[0.07] hover:text-white'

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
  const producerMode = usePlayerStore((s) => s.producerMode)
  const [producerPending, setProducerPending] = useState(false)
  const { value: visibleMenu, leaving } = useOverlayPresence(menu)

  // 打开后按真实渲染尺寸把菜单夹回视口内，避免 Pro 多歌词样式换行或窄窗口时被底边裁切。
  useLayoutEffect(() => {
    if (!visibleMenu) return
    const element = menuRef.current
    if (!element) return
    const margin = 8
    const rect = element.getBoundingClientRect()
    const x = Math.max(margin, Math.min(visibleMenu.x, window.innerWidth - rect.width - margin))
    const y = Math.max(margin, Math.min(visibleMenu.y, window.innerHeight - rect.height - margin))
    element.style.left = `${x}px`
    element.style.top = `${y}px`
  }, [visibleMenu, menuRef, isImmersive, immersiveStyle])

  if (!visibleMenu) return null

  const stepAriaLabel = OFFSET_STEP_ARIA_LABELS[offsetStepMs]
  const chooseOffsetStep = (step: LyricOffsetStepMs) => {
    setOffsetStepMs(step)
    try {
      localStorage.setItem(OFFSET_STEP_STORAGE_KEY, String(step))
    } catch {
      // 持久化失败不影响本次会话内调节
    }
  }

  const handleToggleProducerMode = async () => {
    if (producerPending) return
    const next = !usePlayerStore.getState().producerMode
    setProducerPending(true)
    try {
      await usePlayerStore.getState().setProducerMode(next)
      toast.success(next ? '制作人模式已开启' : '制作人模式已关闭')
    } catch (error) {
      console.error('[切换制作人模式]', error)
      toast.error('切换制作人模式失败')
    } finally {
      setProducerPending(false)
    }
  }

  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-label="歌词字号与偏移调整"
      data-no-drag
      data-state={leaving ? 'closing' : 'open'}
      className={cn(
        'theme-overlay lyrics-font-menu fixed z-[130] w-[228px] max-w-[calc(100vw-16px)] p-2 select-none animate-menu-in',
        'rounded-[16px] border border-[color:var(--hairline)]',
        'shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_18px_44px_-18px_rgba(0,0,0,0.78)]'
      )}
      style={{
        left: visibleMenu.x,
        top: visibleMenu.y,
        ...styleVars,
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
          className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.02] [--dock-press-scale:0.98] flex h-7 w-full items-center gap-1.5 rounded-[8px] px-1.5 text-left text-[12px] font-medium text-white/90 hover:bg-white/[0.08] hover:text-white"
        >
          <LyricsFullscreenIcon direction="exit" size={13} />
          返回主界面
        </button>
      ) : (
        <button
          type="button"
          role="menuitem"
          onClick={onEnterImmersive}
          className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.02] [--dock-press-scale:0.98] flex h-7 w-full items-center gap-1.5 rounded-[8px] px-1.5 text-left text-[12px] font-medium text-white/90 hover:bg-white/[0.08] hover:text-white"
        >
          <LyricsFullscreenIcon direction="enter" size={13} />
          进入全屏歌词
        </button>
      )}

      <div className="mt-1.5 border-t border-white/[0.08] pt-1.5">
        <div
          className={cn(
            'px-1',
            DENSE_STYLE_LAYOUT ? 'pt-0.5' : 'flex h-7 items-center justify-between gap-2'
          )}
        >
          <span
            className={cn(
              'text-[11.5px] font-medium text-white/60',
              DENSE_STYLE_LAYOUT && 'block leading-4'
            )}
          >
            歌词样式
          </span>
          <div
            role="group"
            aria-label="切换歌词样式"
            className={cn(segmentTrackClass, DENSE_STYLE_LAYOUT && 'mt-1 flex-wrap')}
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
                      'm3-state flex h-5 min-w-[32px] items-center justify-center whitespace-nowrap rounded-[5px] px-1.5 text-[10px] font-semibold transition-colors duration-150',
                      DENSE_STYLE_LAYOUT && 'flex-1',
                      active ? segmentActiveClass : segmentIdleClass
                    )}
                  >
                    {option.label}
                  </button>
                </Tooltip>
              )
            })}
          </div>
        </div>

        <div className="my-1.5 grid grid-cols-2 border-y border-white/[0.08] py-2">
          <div className="border-r border-white/[0.08] pr-2 pl-1">
            <div className="flex h-4 items-center justify-between">
              <span className={metricLabelClass}>歌词字号</span>
              <Tooltip label="重置歌词字号" side="top" className="contents">
                <button
                  type="button"
                  onClick={() => onChangeFontSize(DEFAULT_LYRIC_FONT_SIZE)}
                  disabled={lyricFontSize === DEFAULT_LYRIC_FONT_SIZE}
                  aria-label="重置歌词字号"
                  className="hit-expand-y [--hit-expand:8px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-white/40 hover:bg-white/[0.10] hover:text-white disabled:pointer-events-none disabled:invisible"
                >
                  <RotateCcw size={10} />
                </button>
              </Tooltip>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1">
              <span className="flex items-baseline pl-0.5 text-white tabular-nums">
                <span className="text-[20px] font-semibold leading-none">{lyricFontSize}</span>
                <span className="ml-0.5 text-[9.5px] font-medium leading-none text-white/50">
                  px
                </span>
              </span>
              <div className="flex items-center gap-1">
                <Tooltip label="减小歌词字号" side="top" className="contents">
                  <button
                    type="button"
                    onClick={() => onChangeFontSize(lyricFontSize - 2)}
                    disabled={lyricFontSize <= MIN_LYRIC_FONT_SIZE}
                    className="hit-expand [--hit-expand:3px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.075] text-white/80 hover:bg-white/[0.14] hover:text-white disabled:pointer-events-none disabled:opacity-30"
                    aria-label="减小歌词字号"
                  >
                    <Minus size={11} />
                  </button>
                </Tooltip>
                <Tooltip label="增大歌词字号" side="top" className="contents">
                  <button
                    type="button"
                    onClick={() => onChangeFontSize(lyricFontSize + 2)}
                    disabled={lyricFontSize >= MAX_LYRIC_FONT_SIZE}
                    className="hit-expand [--hit-expand:3px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.075] text-white/80 hover:bg-white/[0.14] hover:text-white disabled:pointer-events-none disabled:opacity-30"
                    aria-label="增大歌词字号"
                  >
                    <Plus size={11} />
                  </button>
                </Tooltip>
              </div>
            </div>
          </div>

          <div className="pl-2 pr-1">
            <div className="flex h-4 items-center justify-between">
              <span className={metricLabelClass}>歌词偏移</span>
              <Tooltip label="重置歌词偏移" side="top" className="contents">
                <button
                  type="button"
                  onClick={() => changeLyricOffsetMs(songPath, 0)}
                  disabled={lyricOffsetMs === 0}
                  aria-label="重置歌词偏移"
                  className="hit-expand-y [--hit-expand:8px] m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-white/40 hover:bg-white/[0.10] hover:text-white disabled:pointer-events-none disabled:invisible"
                >
                  <RotateCcw size={10} />
                </button>
              </Tooltip>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-1">
              <span className="min-w-0 truncate pl-0.5 text-[17px] font-semibold leading-none text-white tabular-nums">
                {formatLyricOffset(lyricOffsetMs)}
              </span>
              <div className={stepperShellClass}>
                <Tooltip label="提前：歌词整体向上移" side="top" className="contents">
                  <button
                    type="button"
                    onClick={() => changeLyricOffsetMs(songPath, lyricOffsetMs - offsetStepMs)}
                    disabled={lyricOffsetMs <= MIN_LYRIC_OFFSET_MS}
                    className="hit-expand [--hit-expand:3px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-[18px] w-[24px] items-center justify-center text-white/70 hover:bg-white/[0.12] hover:text-white disabled:pointer-events-none disabled:opacity-25"
                    aria-label={`歌词提前 ${stepAriaLabel}`}
                  >
                    <ChevronUp size={12} strokeWidth={2.4} />
                  </button>
                </Tooltip>
                <Tooltip label="延后：歌词整体向下移" side="top" className="contents">
                  <button
                    type="button"
                    onClick={() => changeLyricOffsetMs(songPath, lyricOffsetMs + offsetStepMs)}
                    disabled={lyricOffsetMs >= MAX_LYRIC_OFFSET_MS}
                    className="hit-expand [--hit-expand:3px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-[18px] w-[24px] items-center justify-center border-t border-white/[0.08] text-white/70 hover:bg-white/[0.12] hover:text-white disabled:pointer-events-none disabled:opacity-25"
                    aria-label={`歌词延后 ${stepAriaLabel}`}
                  >
                    <ChevronDown size={12} strokeWidth={2.4} />
                  </button>
                </Tooltip>
              </div>
            </div>
          </div>
        </div>

        <div className="flex h-7 items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-medium text-white/60">每次步进</span>
          <div role="group" aria-label="每次步进" className={segmentTrackClass}>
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
                    'm3-state h-5 min-w-[38px] rounded-[5px] px-1.5 text-[10px] font-semibold tabular-nums transition-colors duration-150',
                    active ? segmentActiveClass : segmentIdleClass
                  )}
                >
                  {stepLabel}
                </button>
              )
            })}
          </div>
        </div>

        {IS_PRO_EDITION && (
          <div className="mt-1.5 flex h-8 items-center justify-between gap-2 border-t border-white/[0.08] pl-1 pt-1.5">
            <span className="min-w-0 truncate text-[11px] font-medium text-white/70">
              制作人模式（beta）
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={producerMode}
              aria-label="制作人模式（beta）"
              onClick={() => void handleToggleProducerMode()}
              disabled={producerPending}
              className={cn(
                'relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50',
                !producerMode && 'bg-white/20'
              )}
              style={producerMode ? { backgroundColor: PRIMARY_COLOR_CSS_VAR } : undefined}
            >
              <span
                className={cn(
                  'absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                  producerMode && 'translate-x-4'
                )}
              />
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
