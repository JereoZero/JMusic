import type { MouseEventHandler } from 'react'
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import Tooltip from '../../Tooltip'
import ProgressBar from '../ProgressBar'
import { cn } from '../../../utils/cn'
import { getOnPrimary } from '../../../config/themes'
import { useCrispHoverCover } from '../../../hooks/useCrispHoverCover'
import LyricsCoverArt from './LyricsCoverArt'
import LyricsSkipIcon from './LyricsSkipIcon'
import { useLyricsSkipRoll } from './useLyricsSkipRoll'

/** 沉浸底栏播放控制变体：对应四套歌词布局 */
export type DockVariant = 'classic' | 'windows' | 'flat' | 'wild'

interface DockVariantConfig {
  exit: {
    sizeClass: string
    radiusClass: string
    extraClass: string
    borderClass: string
    bgClass: string
    imageClass: string
    placeholderBgClass: string
    iconClass: string
  }
  prevNext: {
    sizeClass: string
    radiusClass: string
    textClass: string
    hoverClass: string
    hitExpandClass: string
    iconSize: number
  }
  play: {
    sizeClass: string
    radiusClass: string
    borderClass: string
    bgClass: string
    /** 播放按钮文字 / 图标颜色；null 表示按 getOnPrimary(bg) 推导 */
    color: string | null
    iconSize: number
    filled: boolean
    strokeWidth: number
    extraClass?: string
    transitionClass: string
    dropShadow?: string
    glow: boolean
    /** 播放按钮是否填充底色；样式4 为透明底（只保留图标与投影） */
    solidBg: boolean
  }
  dividerClass: string
  /** 分隔线位于退出缩略图与切歌按钮之间（样式1）；否则位于切歌按钮与进度条之间 */
  dividerAfterExit: boolean
}

const VARIANT_CONFIG: Record<DockVariant, DockVariantConfig> = {
  classic: {
    exit: {
      sizeClass: 'h-9 w-9',
      radiusClass: 'rounded-[16px]',
      extraClass: 'hover:border-white/70',
      borderClass: 'border border-white/40',
      bgClass: '',
      imageClass: 'absolute inset-0 h-full w-full object-cover shadow-[0_6px_16px_rgba(0,0,0,0.4)]',
      placeholderBgClass: 'bg-white/[0.14]',
      iconClass: 'h-4 w-4 text-white/60',
    },
    prevNext: {
      sizeClass: 'h-8 w-8',
      radiusClass: 'rounded-full',
      textClass: '',
      hoverClass: 'hover:bg-white/20 hover:text-white active:bg-white/25',
      hitExpandClass: 'hit-expand [--hit-expand:2px]',
      iconSize: 17,
    },
    play: {
      sizeClass: 'h-9 w-9',
      radiusClass: 'rounded-full',
      borderClass: 'border border-white/20',
      bgClass: '',
      color: '#ffffff',
      iconSize: 16,
      filled: true,
      strokeWidth: 1.6,
      extraClass: 'lyrics-classic-play lg-glass relative',
      transitionClass:
        'transition-[transform,background-color,border-color,box-shadow] duration-150',
      glow: false,
      solidBg: false,
    },
    dividerClass: 'h-6 w-px shrink-0 bg-white/10',
    dividerAfterExit: true,
  },
  windows: {
    exit: {
      sizeClass: 'h-9 w-9',
      radiusClass: 'rounded-[16px]',
      extraClass: 'hover:border-white/70',
      borderClass: 'border border-white/40',
      bgClass: '',
      imageClass: 'absolute inset-0 h-full w-full object-cover shadow-[0_6px_16px_rgba(0,0,0,0.4)]',
      placeholderBgClass: 'bg-white/[0.14]',
      iconClass: 'h-4 w-4 text-white/60',
    },
    prevNext: {
      sizeClass: 'h-8 w-8',
      radiusClass: 'rounded-full',
      textClass: '',
      hoverClass: 'hover:bg-white/20 hover:text-white active:bg-white/25',
      hitExpandClass: 'hit-expand [--hit-expand:2px]',
      iconSize: 16,
    },
    play: {
      sizeClass: 'h-9 w-9',
      radiusClass: 'rounded-full',
      borderClass: 'border',
      bgClass: '',
      color: '#ffffff',
      iconSize: 16,
      filled: false,
      strokeWidth: 2.4,
      transitionClass: 'transition-[transform,filter] duration-150',
      glow: true,
      solidBg: true,
    },
    dividerClass: 'h-6 w-px shrink-0',
    dividerAfterExit: false,
  },
  flat: {
    exit: {
      sizeClass: 'h-12 w-12',
      radiusClass: 'rounded-[8px]',
      extraClass: 'hover:opacity-90 active:opacity-70',
      borderClass: 'border-0',
      bgClass: 'bg-white/[0.08]',
      imageClass: 'absolute inset-0 h-full w-full object-cover',
      placeholderBgClass: 'bg-white/[0.10]',
      iconClass: 'h-5 w-5 text-white/50',
    },
    prevNext: {
      sizeClass: 'h-10 w-10',
      radiusClass: 'rounded-[6px]',
      textClass: 'text-white/75',
      hoverClass: 'hover:bg-white/10 hover:text-white active:bg-white/20',
      hitExpandClass: '',
      iconSize: 18,
    },
    play: {
      sizeClass: 'h-12 w-12',
      radiusClass: 'rounded-full',
      borderClass: 'border-0',
      bgClass: '',
      color: '#ffffff',
      iconSize: 20,
      filled: true,
      strokeWidth: 1.8,
      transitionClass: 'transition-[transform,filter,opacity] duration-150',
      glow: false,
      solidBg: true,
    },
    dividerClass: 'mx-0.5 h-6 w-px shrink-0',
    dividerAfterExit: false,
  },
  wild: {
    exit: {
      sizeClass: 'h-[68px] w-[68px]',
      radiusClass: '',
      extraClass: 'transition-opacity duration-150 hover:opacity-85 active:opacity-70',
      borderClass: 'border-0',
      bgClass: 'bg-white/[0.10]',
      imageClass: 'absolute inset-0 h-full w-full object-cover',
      placeholderBgClass: 'bg-white/[0.10]',
      iconClass: 'h-6 w-6 text-white/50',
    },
    prevNext: {
      sizeClass: 'h-11 w-11',
      radiusClass: '',
      textClass: 'text-white/75',
      hoverClass: 'hover:text-white active:bg-white/20',
      hitExpandClass: '',
      iconSize: 24,
    },
    play: {
      sizeClass: 'h-[72px] w-[72px]',
      radiusClass: '',
      borderClass: 'border-0',
      bgClass: '',
      color: '#ffffff',
      iconSize: 46,
      filled: true,
      strokeWidth: 2,
      extraClass: 'lyrics-wild-play',
      transitionClass: 'transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
      dropShadow: 'drop-shadow(0 2px 8px rgba(0,0,0,0.38))',
      glow: false,
      solidBg: false,
    },
    dividerClass: 'mx-1 h-10 w-[3px] shrink-0 bg-white/20',
    dividerAfterExit: false,
  },
}

interface LyricsDockControlsProps {
  variant: DockVariant
  coverSrc: string | null
  isPlaying: boolean
  duration: number
  /** 播放主按钮底色（classic / windows 用） */
  playBg: string
  /** 播放按钮光晕色（classic / windows 用） */
  accentGlow?: string
  onExit: () => void
  /** 底栏封面缩略图退出按钮的 tooltip / aria 文案（缺省沿用标准“返回普通歌词页”） */
  exitLabel?: string
  exitAriaLabel?: string
  onPrev: () => void
  onNext: () => void
  onTogglePlay: () => void
  onSeek: (time: number) => void | Promise<void>
  tone?: 'default' | 'light'
  thumbGlow?: boolean
  onContextMenu?: MouseEventHandler<HTMLButtonElement>
}

/**
 * 沉浸底栏播放控制簇：退出封面缩略图 + 上一首 / 播放暂停 / 下一首 + 进度条。
 * 四套布局共用同一 DOM 结构，尺寸 / 圆角 / 配色由变体配置驱动；底栏外壳（背景、定位、宽度）
 * 仍由各布局自行包裹。
 */
export default function LyricsDockControls({
  variant,
  coverSrc,
  isPlaying,
  duration,
  playBg,
  accentGlow,
  onExit,
  exitLabel = '返回普通歌词页',
  exitAriaLabel = '退出全屏歌词，返回普通歌词页',
  onPrev,
  onNext,
  onTogglePlay,
  onSeek,
  tone = 'default',
  thumbGlow = false,
  onContextMenu,
}: LyricsDockControlsProps) {
  const cfg = VARIANT_CONFIG[variant]
  const [skipFlash, triggerSkipRoll] = useLyricsSkipRoll()
  const { ref: exitCoverRef, handlers: exitCoverHandlers } = useCrispHoverCover<HTMLButtonElement>({
    hoverScale: 1.05,
    pressScale: 0.95,
  })
  const playColor = cfg.play.color ?? getOnPrimary(playBg)
  const playStyle: React.CSSProperties = {
    color: playColor,
    ...(cfg.play.solidBg ? { backgroundColor: cfg.play.bgClass || playBg } : {}),
    ...(cfg.play.dropShadow ? { filter: cfg.play.dropShadow } : {}),
  }
  if (cfg.play.glow) {
    playStyle.backgroundImage =
      'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.04) 44%, rgba(255,255,255,0) 100%)'
    playStyle.boxShadow = `inset 0 1.5px 0 rgba(255,255,255,0.4), 0 0 24px -4px ${accentGlow ?? playBg}, 0 10px 24px -8px rgba(0,0,0,0.5)`
  }

  return (
    <>
      <Tooltip label={exitLabel} side="top">
        <span
          className={cn(
            'relative inline-flex shrink-0 items-center justify-center',
            cfg.exit.sizeClass
          )}
        >
          <button
            ref={variant === 'wild' ? undefined : exitCoverRef}
            type="button"
            data-no-drag
            data-lyrics-cover-target
            {...(variant === 'wild' ? {} : exitCoverHandlers)}
            onClick={onExit}
            aria-label={exitAriaLabel}
            onContextMenu={onContextMenu}
            className={cn(
              'group relative flex items-center justify-center overflow-hidden p-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70',
              variant !== 'wild' ? 'crisp-cover-scale' : 'h-full w-full',
              cfg.exit.radiusClass,
              cfg.exit.extraClass,
              cfg.exit.borderClass,
              cfg.exit.bgClass
            )}
          >
            {coverSrc ? (
              <LyricsCoverArt
                coverSrc={coverSrc}
                title=""
                imageClassName={cfg.exit.imageClass}
                placeholderIconClassName={cfg.exit.iconClass}
              />
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-full w-full items-center justify-center',
                  cfg.exit.placeholderBgClass
                )}
              >
                <svg className={cfg.exit.iconClass} fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                </svg>
              </span>
            )}
          </button>
        </span>
      </Tooltip>

      <div className="flex shrink-0 items-center gap-1">
        {cfg.dividerAfterExit && <span aria-hidden="true" className={cfg.dividerClass} />}

        <Tooltip label="上一首">
          <button
            type="button"
            data-no-drag
            aria-label="上一首"
            data-skip-flash={
              variant === 'classic' && skipFlash?.direction === 'prev' ? skipFlash.id : undefined
            }
            data-skip-direction={
              variant === 'classic' && skipFlash?.direction === 'prev' ? 'prev' : undefined
            }
            onClick={() => {
              if (variant === 'classic') triggerSkipRoll('prev')
              onPrev()
            }}
            className={cn(
              'dock-hover-scale flex items-center justify-center',
              variant === 'classic'
                ? 'lyrics-apple-skip lyrics-classic-skip hit-expand [--hit-expand:2px] [--dock-hover-scale:1.08] [--dock-press-scale:0.9]'
                : [
                    '[--dock-hover-scale:1.06] [--dock-press-scale:0.92]',
                    cfg.prevNext.hitExpandClass,
                    cfg.prevNext.sizeClass,
                    cfg.prevNext.radiusClass,
                    cfg.prevNext.textClass,
                    cfg.prevNext.hoverClass,
                  ]
            )}
          >
            {variant === 'classic' ? (
              <span className="lyrics-apple-skip-glyph" aria-hidden="true">
                <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-current">
                  <LyricsSkipIcon direction="prev" />
                </span>
                <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-next">
                  <LyricsSkipIcon direction="prev" />
                </span>
              </span>
            ) : (
              <SkipBack size={cfg.prevNext.iconSize} />
            )}
          </button>
        </Tooltip>

        <Tooltip label={isPlaying ? '暂停' : '播放'}>
          <button
            type="button"
            data-no-drag
            data-playing={isPlaying ? 'true' : 'false'}
            aria-label={isPlaying ? '暂停播放' : '继续播放'}
            onClick={onTogglePlay}
            className={cn(
              'dock-hover-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.92] flex items-center justify-center',
              variant !== 'classic' && 'hover:brightness-110 active:brightness-95',
              cfg.play.sizeClass,
              cfg.play.radiusClass,
              cfg.play.borderClass,
              cfg.play.extraClass,
              cfg.play.transitionClass
            )}
            style={playStyle}
          >
            {variant === 'wild' ? (
              <span
                key={isPlaying ? 'playing' : 'paused'}
                className="lyrics-wild-play-icon inline-flex items-center justify-center"
              >
                {isPlaying ? (
                  <Pause
                    size={cfg.play.iconSize}
                    fill="currentColor"
                    strokeWidth={cfg.play.strokeWidth}
                  />
                ) : (
                  <Play
                    size={cfg.play.iconSize}
                    fill="currentColor"
                    strokeWidth={cfg.play.strokeWidth}
                    className="ml-1.5"
                  />
                )}
              </span>
            ) : isPlaying ? (
              <Pause
                size={cfg.play.iconSize}
                strokeWidth={cfg.play.strokeWidth}
                fill={cfg.play.filled ? 'currentColor' : 'none'}
              />
            ) : (
              <Play
                size={cfg.play.iconSize}
                strokeWidth={cfg.play.strokeWidth}
                fill={cfg.play.filled ? 'currentColor' : 'none'}
                className="ml-0.5"
              />
            )}
          </button>
        </Tooltip>

        <Tooltip label="下一首">
          <button
            type="button"
            data-no-drag
            aria-label="下一首"
            data-skip-flash={
              variant === 'classic' && skipFlash?.direction === 'next' ? skipFlash.id : undefined
            }
            data-skip-direction={
              variant === 'classic' && skipFlash?.direction === 'next' ? 'next' : undefined
            }
            onClick={() => {
              if (variant === 'classic') triggerSkipRoll('next')
              onNext()
            }}
            className={cn(
              'dock-hover-scale flex items-center justify-center',
              variant === 'classic'
                ? 'lyrics-apple-skip lyrics-classic-skip hit-expand [--hit-expand:2px] [--dock-hover-scale:1.08] [--dock-press-scale:0.9]'
                : [
                    '[--dock-hover-scale:1.06] [--dock-press-scale:0.92]',
                    cfg.prevNext.hitExpandClass,
                    cfg.prevNext.sizeClass,
                    cfg.prevNext.radiusClass,
                    cfg.prevNext.textClass,
                    cfg.prevNext.hoverClass,
                  ]
            )}
          >
            {variant === 'classic' ? (
              <span className="lyrics-apple-skip-glyph" aria-hidden="true">
                <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-current">
                  <LyricsSkipIcon direction="next" />
                </span>
                <span className="lyrics-apple-skip-layer lyrics-apple-skip-layer-next">
                  <LyricsSkipIcon direction="next" />
                </span>
              </span>
            ) : (
              <SkipForward size={cfg.prevNext.iconSize} />
            )}
          </button>
        </Tooltip>
      </div>

      {!cfg.dividerAfterExit && <span aria-hidden="true" className={cfg.dividerClass} />}

      <div className="lyrics-dock-progress min-w-0 flex-1">
        <ProgressBar
          duration={duration}
          onSeek={onSeek}
          accentColor={variant === 'classic' ? 'rgba(255,255,255,0.92)' : playBg}
          tone={tone}
          thumbGlow={thumbGlow}
        />
      </div>
    </>
  )
}
