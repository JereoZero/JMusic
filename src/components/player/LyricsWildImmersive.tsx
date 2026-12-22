import type { ReactNode } from 'react'
import { colord } from 'colord'
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { cn } from '../../utils/cn'
import { getOnPrimary } from '../../config/themes'
import Tooltip from '../Tooltip'
import ProgressBar from './ProgressBar'
import CrossfadeImage from '../CrossfadeImage'
import type { LyricsFlatImmersiveProps } from './LyricsFlatImmersive'

export interface LyricsWildImmersiveProps extends LyricsFlatImmersiveProps {
  /** 由 LyricsView 统一渲染的右下角竖向样式切换点 */
  styleDots?: ReactNode
}

/**
 * 沉浸歌词 · 样式4（狂野平面海报）
 *
 * - 延续样式2 的纯平面语言：不透明硬色块、硬阴影、斜切色带，不使用玻璃 / 模糊 / 渐变光晕
 * - 当前歌词更大、倾角更夸张；上下文只保留前后极少数行且字号很小，尽量把空间让给当前句
 * - 底部控制条更高，播放按钮放大到 76px 见方，整体比样式2更狂野
 */
export default function LyricsWildImmersive({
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
  topControls,
  styleDots,
  fontMenuPortal,
}: LyricsWildImmersiveProps) {
  const playAccent = colord(accent).lighten(0.22).saturate(0.18).toHex()
  const deepBlock = colord(palette.panel).lighten(0.06).toHex()

  return (
    <div
      data-lyrics-mode="immersive"
      data-lyrics-style="wild"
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
      }}
    >
      {/* 0. 狂野平面背景：斜切大色块 + 粗描边圆环 + 斜条纹 + 粗点阵，仅用位移/透明度动画 */}
      <div
        aria-hidden="true"
        className="lyrics-wild-bg pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="lyrics-wild-slab lyrics-wild-slab-a"
          style={{ backgroundColor: colord(accent).alpha(0.34).toRgbString() }}
        />
        <div
          className="lyrics-wild-slab lyrics-wild-slab-b"
          style={{ backgroundColor: colord(accent).darken(0.22).alpha(0.5).toRgbString() }}
        />
        <div className="lyrics-wild-block" style={{ backgroundColor: deepBlock }} />
        <div
          className="lyrics-wild-ring"
          style={{ borderColor: colord(accent).alpha(0.5).toRgbString() }}
        />
        <div
          className="lyrics-wild-ring lyrics-wild-ring-b"
          style={{ borderColor: 'rgba(255,255,255,0.12)' }}
        />
        <div
          className="lyrics-wild-stripes"
          style={{
            backgroundImage: `repeating-linear-gradient(118deg, transparent 0 18px, ${colord(accent).alpha(0.13).toRgbString()} 18px 22px)`,
          }}
        />
        <div
          className="lyrics-wild-dots"
          style={{
            backgroundImage: `radial-gradient(rgba(255,255,255,0.18) 1.2px, transparent 1.4px)`,
          }}
        />
        <span
          className="lyrics-wild-mark"
          style={{ color: colord(accent).alpha(0.13).toRgbString() }}
        >
          JL
        </span>
      </div>

      <div className="relative z-10 flex h-full flex-col px-5 pb-3 pt-4">
        {topControls}

        {/* 1. 歌词舞台：整块留给超大当前句 */}
        <div className="min-h-0 min-w-0 flex-1">{lyricsPane}</div>

        {/* 2. 狂野底部控制条：更高、播放键更大、硬边平面块 */}
        <footer
          data-no-drag
          className="lyrics-wild-dock mt-2 flex h-24 flex-shrink-0 items-center gap-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Tooltip label="返回普通歌词页" side="top">
              <button
                type="button"
                data-no-drag
                onClick={onExit}
                aria-label="退出全屏歌词，返回普通歌词页"
                className="group relative flex h-16 w-16 flex-shrink-0 items-center justify-center overflow-hidden border-0 bg-white/[0.10] p-0 transition-opacity duration-150 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:opacity-70"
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
                    <svg className="h-6 w-6 text-white/50" fill="currentColor" viewBox="0 0 24 24">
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
                  className="flex h-12 w-12 items-center justify-center text-white/75 transition-colors duration-150 hover:bg-white/12 hover:text-white active:bg-white/20"
                >
                  <SkipBack size={24} />
                </button>
              </Tooltip>
              <Tooltip label={isPlaying ? '暂停' : '播放'}>
                <button
                  type="button"
                  data-no-drag
                  aria-label={isPlaying ? '暂停播放' : '继续播放'}
                  onClick={onCoverClick}
                  className="lyrics-wild-play flex h-[76px] w-[76px] items-center justify-center transition-transform duration-150 hover:scale-[1.04] active:scale-[0.96]"
                  style={{
                    backgroundColor: playAccent,
                    color: getOnPrimary(playAccent),
                    boxShadow: `0.22rem 0.22rem 0 ${colord(playAccent).darken(0.42).toHex()}`,
                  }}
                >
                  {isPlaying ? (
                    <Pause size={32} fill="currentColor" strokeWidth={2} />
                  ) : (
                    <Play size={32} fill="currentColor" strokeWidth={2} className="ml-1" />
                  )}
                </button>
              </Tooltip>
              <Tooltip label="下一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="下一首"
                  onClick={onNext}
                  className="flex h-12 w-12 items-center justify-center text-white/75 transition-colors duration-150 hover:bg-white/12 hover:text-white active:bg-white/20"
                >
                  <SkipForward size={24} />
                </button>
              </Tooltip>
            </div>
            <span aria-hidden="true" className="mx-1 h-10 w-[3px] flex-shrink-0 bg-white/15" />
            <div className="lyrics-dock-progress min-w-0 flex-1">
              <ProgressBar
                variant="minimal"
                duration={duration}
                onSeek={onSeek}
                accentColor={playAccent}
              />
            </div>
          </div>

          <div className="flex flex-shrink-0 items-center justify-end">{controls}</div>
        </footer>
      </div>

      {styleDots}
      {fontMenuPortal}
    </div>
  )
}
