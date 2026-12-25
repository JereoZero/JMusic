import type { CSSProperties } from 'react'
import { colord } from 'colord'
import { ensureReadableAccent } from '../../config/themes'
import { cn } from '../../utils/cn'
import type { LyricsFlatImmersiveProps } from './LyricsFlatImmersive'
import LyricsDockControls from './lyrics/LyricsDockControls'

export interface LyricsWildImmersiveProps extends LyricsFlatImmersiveProps {
  /** 当前句对应的狂野版面编号：驱动背景色块构图随歌词变化 */
  variantKey?: string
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
  title,
  artist,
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
  variantKey = 'a',
}: LyricsWildImmersiveProps) {
  const playAccent = ensureReadableAccent(colord(accent).lighten(0.22).saturate(0.18).toHex())
  const deepBlock = colord(palette.panel).lighten(0.06).toHex()
  const accentHsl = colord(accent).toHsl()
  const shadowHue = accentHsl.s < 12 ? 214 : accentHsl.h
  const shadowDeep = colord({
    h: shadowHue,
    s: Math.max(20, Math.min(46, accentHsl.s * 0.5)),
    l: 5,
  }).toHex()
  const rootStyle = {
    ...styleVars,
    backgroundColor: palette.canvas,
    '--wild-shadow-deep': shadowDeep,
  } as CSSProperties

  return (
    <div
      data-lyrics-mode="immersive"
      data-lyrics-style="wild"
      data-wild-variant={variantKey}
      data-lyrics-playing={isPlaying ? 'true' : 'false'}
      data-drag-region
      data-context-hint
      onContextMenu={onContextMenu}
      className={cn(
        'fixed inset-0 z-[90] overflow-hidden select-none',
        leaving ? 'lyrics-win-leave' : suppressEnter ? undefined : 'lyrics-win-enter',
        closing && 'opacity-0 pointer-events-none'
      )}
      style={rootStyle}
    >
      {/* 0. 狂野平面背景：斜切大色块 + 粗描边圆环，去掉右上锐角三角与细碎装饰 */}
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
        {/* 只保留左上大方形与右下大圆环两块主图形，其余碎装饰移除 */}
        <div
          className="lyrics-wild-geo lyrics-wild-geo-tl"
          style={{
            borderColor: colord(accent).alpha(0.55).toRgbString(),
            boxShadow: `0.5rem 0.5rem 0 ${colord(playAccent).alpha(0.34).toRgbString()}`,
          }}
        />
        <div
          className="lyrics-wild-geo lyrics-wild-geo-br"
          style={{
            borderColor: colord(accent).alpha(0.42).toRgbString(),
            backgroundColor: 'rgba(255,255,255,0.04)',
          }}
        />
      </div>

      <div className="relative z-10 flex h-full flex-col px-5 pb-3 pt-4">
        {topControls}

        {/* 左上角海报式 NOW SINGING 标识 + 当前曲目信息，填补留白并避开 macOS 交通灯 */}
        <div className="lyrics-wild-stamp" aria-hidden="true">
          <span
            className="lyrics-wild-stamp-mark"
            style={{
              backgroundColor: playAccent,
              boxShadow: `0.16rem 0.16rem 0 ${shadowDeep}`,
            }}
          />
          <div className="min-w-0 leading-none">
            <p className="text-[13px] font-black uppercase tracking-[0.34em] text-white/92">
              NOW SINGING
            </p>
            <p className="mt-2.5 max-w-[42vw] truncate text-[15px] font-semibold tracking-[0.02em] text-white/82">
              {title}
              <span className="mx-1.5 text-white/38">/</span>
              {artist}
            </p>
          </div>
        </div>

        {/* 1. 歌词舞台：整块留给超大当前句；暂停时整体缩小 20% 并带过渡 */}
        <div className={cn('lyrics-pause-scale min-h-0 min-w-0 flex-1', !isPlaying && 'is-paused')}>
          {lyricsPane}
        </div>

        {/* 2. 狂野底部控制条：无外边框的斜切色块，左侧封面/切歌/播放/进度，右侧字号控件 */}
        <footer className="lyrics-wild-dock mt-3 flex h-24 flex-shrink-0 items-stretch gap-3">
          <div
            className="lyrics-wild-dock-main relative flex min-w-0 flex-1 items-center gap-3 pl-5 pr-9"
            style={{ backgroundColor: colord(palette.band).alpha(0.86).toRgbString() }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1.5"
              style={{ backgroundColor: playAccent }}
            />
            <LyricsDockControls
              variant="wild"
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
