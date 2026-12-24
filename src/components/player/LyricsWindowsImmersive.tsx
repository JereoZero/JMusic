import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { colord } from 'colord'
import { ensureReadableAccent } from '../../config/themes'
import { Minimize2, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { cn } from '../../utils/cn'
import { formatDuration } from '../../utils/format'
import Tooltip from '../Tooltip'
import ProgressBar from './ProgressBar'
import type { FlatLyricsPalette } from '../../utils/lyricsPalette'
import CrossfadeImage from '../CrossfadeImage'

export type FlatLyricsVariant = 'flat' | 'fx'

export interface LyricsWindowsImmersiveProps {
  /** flat = Win 版 · 液态玻璃；fx = 液态玻璃特效 */
  variant?: FlatLyricsVariant
  /** 由专辑封面主色 + 强调色派生的专辑色板（作为液态玻璃底层的染色） */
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
  styleSwitcher?: ReactNode
  /** 由 LyricsView 统一渲染的右上角退出按钮，确保所有样式位置一致 */
  topControls?: ReactNode
  fontMenuPortal: ReactNode
}

/**
 * 沉浸歌词 · Win 版 / 液态特效（0.15.1.10 液态玻璃重设计）
 *
 * 设计方向：
 * - flat：结构清晰的左侧液态玻璃封面 + 信息卡 + 右侧整块弧形玻璃歌词舞台 + 底部玻璃胶囊播放条；
 *   背景用专辑色渐变 + 缓慢漂移的液体光球 / 焦散，不再使用实色平涂色块
 * - fx：在同一套玻璃版式上叠加棱彩折射环、流动玻璃色带、棱镜色散文字回声与液态铬面扫光
 * - 当前歌词由 renderLyricsPane 渲染成超大字；其余歌词保持小而克制
 * - 右上角玻璃小圆点切换歌词格式；暂停时冻结全部背景动效
 */
export default function LyricsWindowsImmersive({
  variant = 'flat',
  palette,
  accent,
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
  suppressEnter = false,
  closing,
  onExit,
  onContextMenu,
  onCoverClick,
  onOpenAlbum,
  onOpenArtist,
  onPrev,
  onNext,
  onSeek,
  lyricsPane,
  controls,
  actions,
  styleSwitcher,
  topControls,
  fontMenuPortal,
}: LyricsWindowsImmersiveProps) {
  const isFx = variant === 'fx'
  const isPaused = !isPlaying
  const coverSize = isFx ? 'clamp(140px, 24vh, 250px)' : 'clamp(150px, 29vh, 300px)'
  const accentSoft = colord(accent).alpha(0.26).toRgbString()
  const accentGlow = colord(accent).alpha(0.36).toRgbString()
  const accentBorder = colord(accent).alpha(0.28).toRgbString()
  const accentText = colord(accent).lighten(0.34).saturate(0.06).toRgbString()
  // 播放主按钮在专辑色基础上再提亮一档，避免深色专辑下按钮发暗
  const playAccent = ensureReadableAccent(colord(accent).lighten(0.06).saturate(0.22).toHex())
  const panelGlass = colord(palette.panel)
    .alpha(isFx ? 0.2 : 0.16)
    .toRgbString()
  const dockGlass = colord(palette.dock).alpha(0.24).toRgbString()

  return (
    <div
      data-lyrics-mode="immersive"
      data-lyrics-style={isFx ? 'flat-fx' : 'windows'}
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
        // 样式3 切歌时需要逐帧重算底色：只保留一层轻量渐变，避免全屏多层渐变与模糊叠加掉帧
        backgroundImage: isFx
          ? `radial-gradient(70% 80% at 84% 12%, ${accentSoft} 0%, transparent 62%), linear-gradient(135deg, ${palette.canvas} 0%, ${palette.band} 48%, ${palette.panel} 100%)`
          : `radial-gradient(82% 90% at 6% 8%, ${colord(palette.panel).alpha(0.72).toRgbString()} 0%, transparent 58%), radial-gradient(76% 86% at 98% 2%, ${accentSoft} 0%, transparent 56%), linear-gradient(135deg, ${palette.canvas} 0%, ${palette.band} 46%, ${palette.panel} 100%)`,
      }}
    >
      {/* 0. 模糊封面环境光：样式2 使用；样式3 的封面已在左侧，不再叠一层 136% 全屏模糊图拖慢切歌 */}
      {!isFx && coverSrc && (
        <CrossfadeImage
          aria-hidden="true"
          src={`data:image/jpeg;base64,${coverSrc}`}
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-[-18%] h-[136%] w-[136%] object-cover opacity-[0.46] blur-[78px] saturate-[1.35]"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `linear-gradient(125deg, ${colord(palette.canvas).alpha(0.64).toRgbString()} 0%, ${colord(palette.band).alpha(0.4).toRgbString()} 48%, ${colord(palette.panel).alpha(0.52).toRgbString()} 100%)`,
        }}
      />

      {/* 1. 液态玻璃场景：唱片色渐变底 + 漂移液体球 + 焦散光斑。
          样式3 去掉强模糊旋转焦散与色带，改用无滤镜的静态光晕 + 轻量光球，切歌过渡更跟手 */}
      <div aria-hidden="true" className="lg-liquid-scene">
        {isFx ? (
          <>
            <div
              className="lg-fx-glow"
              style={{
                left: '60%',
                top: '4%',
                width: '48vw',
                height: '48vw',
                background: `radial-gradient(circle, ${colord(accent).alpha(0.18).toRgbString()} 0%, transparent 68%)`,
              }}
            />
            <div
              className="lg-fx-glow"
              style={{
                left: '-10%',
                bottom: '-18%',
                width: '42vw',
                height: '42vw',
                background: `radial-gradient(circle, ${colord(accent).alpha(0.12).toRgbString()} 0%, transparent 70%)`,
              }}
            />
          </>
        ) : (
          <>
            <div
              className="lg-caustic lg-caustic-soft"
              style={{ left: '76%', top: '18%', width: '46vw', height: '46vw' }}
            />
            <div
              className="lg-caustic lg-caustic-soft"
              style={{ left: '8%', top: '86%', width: '40vw', height: '40vw' }}
            />
          </>
        )}
        <div
          className="lg-blob lg-blob-a"
          style={{
            left: '-10%',
            top: '8%',
            width: '32vw',
            height: '32vw',
            background: `radial-gradient(circle at 32% 26%, rgba(255,255,255,0.2), ${colord(accent).alpha(0.2).toRgbString()} 44%, transparent 72%)`,
          }}
        />
        <div
          className="lg-blob lg-blob-b"
          style={{
            right: '-13%',
            bottom: '-18%',
            width: '42vw',
            height: '42vw',
            background: `radial-gradient(circle at 36% 28%, rgba(255,255,255,0.16), ${colord(accent).alpha(0.16).toRgbString()} 46%, transparent 73%)`,
          }}
        />
        <div
          className="lg-blob lg-blob-c"
          style={{
            right: '27%',
            top: '12%',
            width: isFx ? '18vw' : '15vw',
            height: isFx ? '18vw' : '15vw',
            opacity: isFx ? 0.46 : 0.38,
            background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.26), ${colord(accent).alpha(0.16).toRgbString()} 46%, transparent 72%)`,
          }}
        />
        <div
          className="lg-droplet"
          style={{
            left: '35%',
            top: '13%',
            width: isFx ? 94 : 76,
            height: isFx ? 94 : 76,
            animationDelay: '-2s',
          }}
        />
        <div
          className="lg-droplet"
          style={{
            right: '16%',
            bottom: '19%',
            width: 40,
            height: 40,
            animationDelay: '-5s',
          }}
        />
        {isFx && (
          <>
            <div
              className="lg-droplet"
              style={{ left: '58%', bottom: '12%', width: 28, height: 28, animationDelay: '-6.5s' }}
            />
            {/* 样式3 右上角常驻漂浮水珠：比通用水珠位移更大，给歌词区右上留出活气 */}
            <div
              className="lg-droplet lg-droplet-drift"
              style={{ right: '9%', top: '16%', width: 58, height: 58 }}
            />
            <div
              className="lg-droplet lg-droplet-drift-reverse"
              style={{ right: '17%', top: '29%', width: 24, height: 24, opacity: 0.5 }}
            />
          </>
        )}
        <div className="lg-light-streak" style={{ left: '33%' }} />
        <div className="lg-light-streak" style={{ left: '71%', opacity: 0.34 }} />
        <div className="lyrics-grain absolute inset-0" />
      </div>

      {/* 样式3（flat-fx）：去掉顶栏，避免和 macOS 左上角红黄绿系统按钮重叠；
          样式切换与退出按钮改用与样式1 / 样式2 相同的固定位置控件组 */}
      {isFx && topControls}

      <div
        className={cn(
          'relative z-10 flex h-full flex-col',
          isFx ? 'px-5 pb-3 pt-3' : 'px-6 pb-4 pt-4'
        )}
      >
        {/* 2. 样式2 的液态玻璃顶栏；样式3 已用右上角悬浮控件替代 */}
        {!isFx && (
          <header
            className="lyrics-windows-header lg-glass relative flex h-11 flex-shrink-0 items-center justify-between gap-4 rounded-[22px] px-4"
            style={{ borderColor: isFx ? accentBorder : undefined }}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="lg-live-dot h-2.5 w-2.5 flex-shrink-0 rounded-full border border-white/50"
                style={{
                  backgroundColor: accent,
                  boxShadow: `0 0 12px ${accentGlow}, inset 0 1px 1px rgba(255,255,255,0.8)`,
                }}
              />
              <span className="whitespace-nowrap text-[11px] font-black tracking-[0.14em] text-white/88">
                沉浸歌词
              </span>
              <span aria-hidden="true" className="h-3.5 w-px flex-shrink-0 bg-white/18" />
              <span className="truncate text-xs text-white/62">{title}</span>
            </div>
            <div className="flex flex-shrink-0 items-center gap-2.5">
              {styleSwitcher}
              <Tooltip label="退出全屏歌词 (Esc)" side="bottom" align="right">
                <button
                  type="button"
                  data-no-drag
                  onClick={onExit}
                  aria-label="退出全屏歌词"
                  className="flex h-8 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 text-[11px] font-medium text-white/80 transition-[background-color,transform] duration-150 hover:bg-white/20 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                >
                  <Minimize2 size={14} />
                  退出
                </button>
              </Tooltip>
            </div>
          </header>
        )}

        {/* 3. 主体：左侧液态玻璃封面 + 信息卡，右侧超大字玻璃歌词舞台 */}
        <div
          className={cn(
            'grid min-h-0 flex-1',
            isFx
              ? 'grid-cols-[minmax(190px,23%)_minmax(0,1fr)] gap-4'
              : 'grid-cols-[minmax(230px,29%)_minmax(0,1fr)] gap-5',
            !isFx && 'mt-3'
          )}
        >
          <div className="flex min-h-0 flex-col items-center justify-center gap-3">
            <div className="relative flex-shrink-0" style={{ width: coverSize, height: coverSize }}>
              {/* 折射光环：特效版是旋转棱镜环 + 柔环，Win 版保留柔和玻璃光晕环 */}
              <div aria-hidden="true" className="lg-orbit-soft" />
              <div
                aria-hidden="true"
                className={cn(
                  'lg-prism-ring pointer-events-none absolute left-1/2 top-1/2 h-[144%] w-[144%] -translate-x-1/2 -translate-y-1/2',
                  isFx ? 'lg-prism-ring-spin' : 'opacity-45'
                )}
              />
              {/* 旋转的玻璃底片：替代阴影与平涂色块 */}
              <div
                aria-hidden="true"
                className="lg-glass pointer-events-none absolute -left-3 -top-3 h-full w-full rounded-[38px]"
                style={{
                  backgroundColor: colord(accent)
                    .alpha(isFx ? 0.09 : 0.05)
                    .toRgbString(),
                  backgroundImage:
                    'linear-gradient(140deg, rgba(255,255,255,0.1), rgba(255,255,255,0.015) 52%, rgba(255,255,255,0.05))',
                  borderColor: colord(accent).alpha(0.2).toRgbString(),
                  transform: isFx ? 'rotate(-5deg)' : 'rotate(-4deg)',
                }}
              />
              <div
                className={cn(
                  'lg-glass lg-cover-lens lg-cover-glass relative z-10 h-full w-full',
                  isPaused ? 'lg-cover-pop-pause' : 'lg-cover-pop-play'
                )}
                style={{ backgroundColor: 'rgba(255,255,255,0.045)' }}
              >
                <button
                  type="button"
                  onClick={onCoverClick}
                  data-no-drag
                  aria-label={isPaused ? '播放' : '暂停'}
                  className={cn(
                    'group relative flex h-full w-full cursor-pointer select-none items-center justify-center overflow-hidden rounded-[32px] bg-white/[0.04] p-0',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
                  )}
                  style={{
                    transform: `scale(${isPaused ? 0.82 : 1}) rotate(${isPaused ? -2.2 : 0}deg)`,
                    transformOrigin: 'center',
                    filter: isPaused
                      ? 'saturate(0.68) brightness(0.8)'
                      : 'saturate(1) brightness(1)',
                    willChange: 'transform, filter',
                    transition:
                      'transform 480ms cubic-bezier(0.34, 1.56, 0.64, 1), filter 380ms ease-out',
                  }}
                >
                  {coverSrc ? (
                    <CrossfadeImage
                      src={`data:image/jpeg;base64,${coverSrc}`}
                      alt={title}
                      className="absolute inset-0 h-full w-full object-cover"
                      draggable={false}
                    />
                  ) : (
                    <svg
                      className="h-16 w-16 text-white/20"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                    </svg>
                  )}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[32px] bg-[linear-gradient(140deg,rgba(255,255,255,0.34),rgba(255,255,255,0.04)_32%,transparent_58%,rgba(255,255,255,0.14)_100%)]"
                  />
                  <span
                    aria-hidden="true"
                    className="lg-cover-sheen pointer-events-none absolute -inset-y-12 left-[-45%] w-[36%] bg-white/[0.2]"
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 ease-out',
                      'group-hover:opacity-100 group-focus-visible:opacity-100'
                    )}
                    style={{ backgroundColor: colord(palette.band).alpha(0.42).toRgbString() }}
                  >
                    <span className="lg-glass relative flex h-12 w-12 items-center justify-center rounded-full text-white">
                      {isPaused ? (
                        <Play size={20} fill="currentColor" className="ml-0.5" />
                      ) : (
                        <Pause size={20} />
                      )}
                    </span>
                  </span>
                </button>
              </div>
              <span
                aria-hidden="true"
                className="lg-droplet pointer-events-none absolute -right-5 -top-5 z-20"
                style={{ width: 54, height: 54, animationDelay: '-1.5s' }}
              />
            </div>

            {/* 液态玻璃信息卡 */}
            <div
              className="lg-glass relative w-full max-w-[360px] overflow-hidden rounded-[26px] px-4 pb-3.5 pt-3.5"
              style={{
                backgroundColor: panelGlass,
                backgroundImage: `radial-gradient(100% 120% at 8% 0%, ${colord(accent).alpha(0.1).toRgbString()} 0%, transparent 54%), linear-gradient(180deg, rgba(255,255,255,0.075) 0%, rgba(255,255,255,0.028) 100%)`,
                borderColor: isFx ? colord(accent).alpha(0.28).toRgbString() : undefined,
              }}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent"
              />
              <div
                className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em]"
                style={{ color: accentText }}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 flex-shrink-0 rounded-full border border-white/50"
                  style={{
                    backgroundColor: accent,
                    boxShadow: `0 0 10px ${accentGlow}, inset 0 1px 1px rgba(255,255,255,0.8)`,
                  }}
                />
                <span>{isPlaying ? 'NOW PLAYING' : 'PAUSED'}</span>
                <span aria-hidden="true" className="text-white/25">
                  /
                </span>
                <span className="tabular-nums tracking-[0.12em] text-white/50">
                  {formatDuration(duration)}
                </span>
              </div>

              <h2 className="mt-1.5 line-clamp-2 break-words text-[clamp(20px,2vw,30px)] font-black leading-[1.08] tracking-[-0.025em] text-white">
                {title}
              </h2>

              <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-[12.5px] font-medium text-white/72">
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
                        className="max-w-[160px] truncate rounded-full underline-offset-4 transition-colors duration-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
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

              <div className="mt-2 flex min-w-0 items-center gap-2">
                <span className="lg-glass-soft inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-white/[0.18] bg-white/[0.035] px-3 text-[11px] text-white/62">
                  <span className="flex-shrink-0 tracking-[0.14em] text-white/58">专辑</span>
                  <span aria-hidden="true" className="h-3 w-px flex-shrink-0 bg-white/18" />
                  {albumRaw ? (
                    <button
                      type="button"
                      data-no-drag
                      onClick={onOpenAlbum}
                      aria-label={`查看专辑 ${album}`}
                      title={`查看专辑「${album}」`}
                      className="max-w-[200px] truncate text-left underline-offset-4 transition-colors duration-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    >
                      {album}
                    </button>
                  ) : (
                    <span className="truncate">{album}</span>
                  )}
                </span>
              </div>

              {actions && <div className="mt-2.5 flex justify-start">{actions}</div>}

              <div className="mt-2.5 flex items-center gap-2 border-t border-white/[0.14] pt-2">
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
                        height: i === 0 || i === 3 ? 7 : 11,
                        backgroundColor: accent,
                        opacity: isPlaying ? 0.95 : 0.35,
                        animationPlayState: isPlaying ? 'running' : 'paused',
                      }}
                    />
                  ))}
                </span>
                <span className="text-[10px] font-bold tracking-[0.18em] text-white/55">
                  {isPlaying ? '播放中' : '已暂停'}
                </span>
                <span aria-hidden="true" className="text-white/22">
                  ·
                </span>
                <span className="text-[10px] tabular-nums tracking-[0.08em] text-white/60">
                  {formatDuration(duration)}
                </span>
              </div>
            </div>
          </div>

          <div className="h-full min-h-0 min-w-0">{lyricsPane}</div>
        </div>

        {/* 4. 底部：液态玻璃胶囊播放条 + 右侧玻璃字号控制 */}
        <footer className="mt-3 flex h-14 flex-shrink-0 items-center gap-3">
          <div
            className="lyrics-flat-dock lg-glass relative flex h-full min-w-0 flex-1 items-center gap-3 rounded-full pl-3 pr-5"
            style={{ backgroundColor: dockGlass }}
          >
            <Tooltip label="返回普通歌词页" side="top">
              <button
                type="button"
                data-no-drag
                onClick={onExit}
                aria-label="退出全屏歌词，返回普通歌词页"
                className="group relative flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/40 p-0 transition-[transform,border-color] duration-150 hover:scale-110 hover:border-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:scale-[0.88]"
              >
                {coverSrc ? (
                  <CrossfadeImage
                    src={`data:image/jpeg;base64,${coverSrc}`}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="absolute inset-0 h-full w-full object-cover shadow-[0_6px_16px_rgba(0,0,0,0.4)]"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-full w-full items-center justify-center bg-white/[0.14]"
                  >
                    <svg className="h-4 w-4 text-white/60" fill="currentColor" viewBox="0 0 24 24">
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
                  className="hit-expand [--hit-expand:2px] flex h-8 w-8 items-center justify-center rounded-full text-white/85 transition-[color,background-color,transform] duration-150 hover:scale-110 hover:bg-white/20 hover:text-white active:scale-[0.86] active:bg-white/25"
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
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/35 transition-[transform,filter] duration-150 hover:scale-110 hover:brightness-110 active:scale-[0.88] active:brightness-95"
                  style={{
                    backgroundColor: playAccent,
                    backgroundImage:
                      'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.04) 44%, rgba(255,255,255,0) 100%)',
                    color: '#ffffff',
                    boxShadow: `inset 0 1.5px 0 rgba(255,255,255,0.4), 0 0 24px -4px ${accentGlow}, 0 10px 24px -8px rgba(0,0,0,0.5)`,
                  }}
                >
                  {isPlaying ? (
                    <Pause size={16} strokeWidth={2.4} />
                  ) : (
                    <Play size={16} strokeWidth={2.4} className="ml-0.5" />
                  )}
                </button>
              </Tooltip>
              <Tooltip label="下一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="下一首"
                  onClick={onNext}
                  className="hit-expand [--hit-expand:2px] flex h-8 w-8 items-center justify-center rounded-full text-white/85 transition-[color,background-color,transform] duration-150 hover:scale-110 hover:bg-white/20 hover:text-white active:scale-[0.86] active:bg-white/25"
                >
                  <SkipForward size={16} />
                </button>
              </Tooltip>
            </div>
            <span aria-hidden="true" className="h-6 w-px flex-shrink-0 bg-white/15" />
            <div className="lyrics-dock-progress min-w-0 flex-1">
              <ProgressBar
                duration={duration}
                onSeek={onSeek}
                accentColor={playAccent}
                tone="light"
                hideEndIndicator={isFx}
                thumbGlow={isFx}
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
