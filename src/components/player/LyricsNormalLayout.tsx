import type { CSSProperties, MouseEvent, ReactNode, RefObject } from 'react'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'
import LyricsCoverArt from './lyrics/LyricsCoverArt'
import LyricsCoverHoverBadge from './lyrics/LyricsCoverHoverBadge'
import LyricsFullscreenIcon from './lyrics/LyricsFullscreenIcon'
import {
  buildPlaneBackgroundColor,
  PLANE2_TOP_RIGHT_SHADE,
  type MainBackgroundKind,
  type MainBackgroundMode,
} from '../../utils/mainBackground'

interface LyricsNormalLayoutProps {
  rootClassName: string
  bgColor: string
  usesThemeBackground: boolean
  backgroundKind: MainBackgroundKind
  backgroundMode: MainBackgroundMode
  accent: string
  onContextMenu: (e: MouseEvent<HTMLDivElement>) => void
  onEnterImmersive: () => void
  onCoverClick: () => void
  onOpenAlbum: (e: MouseEvent) => void
  onOpenArtist: (name: string) => (e: MouseEvent) => void
  isPaused: boolean
  coverSrc: string | null
  title: string
  album: string
  albumRaw: string
  artist: string
  artistNames: string[]
  primaryColor: string
  styleVars?: CSSProperties
  /** 共享封面转场 / 高清封面就绪前禁用图片淡入，避免落点出现二次加载感 */
  coverDisableFade?: boolean
  coverButtonRef?: RefObject<HTMLButtonElement | null>
  lyricsPane: ReactNode
  fontSizeControls: ReactNode
  fontMenuPortal: ReactNode
}

/** 普通歌词页布局（左侧封面 + 歌曲信息，右侧歌词区） */
export default function LyricsNormalLayout({
  rootClassName,
  bgColor,
  usesThemeBackground,
  backgroundKind,
  backgroundMode,
  accent,
  onContextMenu,
  onEnterImmersive,
  onCoverClick,
  onOpenAlbum,
  onOpenArtist,
  isPaused,
  coverSrc,
  title,
  album,
  albumRaw,
  artist,
  artistNames,
  primaryColor,
  styleVars,
  coverDisableFade = false,
  coverButtonRef,
  lyricsPane,
  fontSizeControls,
  fontMenuPortal,
}: LyricsNormalLayoutProps) {
  return (
    <div
      className={rootClassName}
      data-drag-region
      data-lyrics-mode="normal"
      data-context-hint
      onContextMenu={onContextMenu}
      data-no-drag={undefined}
      style={styleVars}
    >
      {/* 背景色已由 useSmoothedColor 平滑插值，避免再叠加 CSS transition 造成滞后；
          渐变 / 封面模糊档位下让整屏背景穿透，仅叠一层轻量专辑色保证可读性 */}
      <div
        className="absolute inset-0"
        data-lyrics-background={usesThemeBackground ? 'theme' : 'solid'}
        style={{
          backgroundColor: usesThemeBackground
            ? `color-mix(in srgb, ${bgColor} ${backgroundKind === 'gradient' ? 26 : 42}%, transparent)`
            : (buildPlaneBackgroundColor(accent, bgColor, backgroundMode) ?? bgColor),
          backgroundImage:
            !usesThemeBackground && backgroundMode === 'plane-2'
              ? PLANE2_TOP_RIGHT_SHADE
              : undefined,
        }}
      />

      {/* 内容层 */}
      <div className="relative h-full w-full flex">
        {/* 右上角：全屏歌词（关闭歌词不再单独放 X，点侧栏其它界面即可切走） */}
        <div
          className="lyrics-normal-top-controls absolute top-8 right-8 z-30 flex items-center gap-0.5"
          data-no-drag
        >
          <Tooltip label="全屏歌词" side="bottom" align="right">
            <button
              type="button"
              onClick={onEnterImmersive}
              data-no-drag
              className="m3-state dock-hover-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.94] p-2.5 rounded-full text-zinc-400 hover:text-white"
              aria-label="全屏歌词"
            >
              <LyricsFullscreenIcon direction="enter" size={20} />
            </button>
          </Tooltip>
        </div>

        {/* 左侧专辑区域 */}
        <div className="w-[37%] min-w-[344px] shrink-0 h-full flex flex-col items-center justify-center pl-10 pr-5 z-10">
          <div className="flex flex-col items-center gap-4">
            {/* 大封面：点击切换播放 / 暂停。
                必须是真正的 <button> 并标 data-no-drag：歌词页整页是窗口拖动区，
                useDragRegion 只会放过 button 等交互元素；此前用 div 时 mousedown 被当成拖窗口，
                点击切换经常不生效。
                动画改成纯 CSS transition 的 transform: scale（不再用 framer-motion + .m3-state，
                后者的 transition: transform 会和 JS 逐帧写 transform 打架导致卡顿） */}
            <button
              ref={coverButtonRef}
              type="button"
              onClick={onCoverClick}
              data-no-drag
              data-lyrics-normal-cover
              aria-label={isPaused ? '播放' : '暂停'}
              className={cn(
                'group relative rounded-[24px] overflow-hidden bg-white/5 border border-white/10',
                'flex items-center justify-center cursor-pointer select-none p-0',
                'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70'
              )}
              style={{
                width: 280,
                height: 280,
                transform: `scale(${isPaused ? 200 / 280 : 1})`,
                transformOrigin: 'center',
                willChange: 'transform',
                boxShadow: isPaused
                  ? '0 16px 44px -24px rgba(0,0,0,0.85)'
                  : '0 24px 60px -24px rgba(0,0,0,0.8)',
                transition:
                  'transform 420ms cubic-bezier(0.26, 1.4, 0.36, 1), box-shadow 360ms var(--md-ease-gravity)',
              }}
            >
              <LyricsCoverArt
                coverSrc={coverSrc}
                title={title}
                imageClassName="absolute inset-0 h-full w-full object-cover"
                placeholderIconClassName="w-20 h-20 text-zinc-700"
                disableFade={coverDisableFade}
              />
              {/* 悬停 / 键盘聚焦时浮出播放/暂停图标，提示封面可点击 */}
              <LyricsCoverHoverBadge
                isPaused={isPaused}
                iconSize={22}
                badgeClassName="w-12 h-12 rounded-full backdrop-blur-xs flex items-center justify-center text-white shadow-lg"
              />
            </button>

            {/* 歌曲信息（歌手 / 专辑可点击跳转对应详情） */}
            <div className="text-center" style={{ width: '300px' }} data-lyrics-normal-cover-info>
              <h2 className="text-xl font-bold text-white mb-2 truncate">{title}</h2>
              <p className="text-sm text-zinc-500 mb-1 flex items-center justify-center gap-1 min-w-0">
                <span className="shrink-0">专辑：</span>
                {albumRaw ? (
                  <button
                    type="button"
                    data-no-drag
                    onClick={onOpenAlbum}
                    aria-label={`查看专辑 ${album}`}
                    title={`查看专辑「${album}」`}
                    className="truncate hover:text-white hover:underline underline-offset-2 decoration-white/40 transition-colors duration-200 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 rounded-xs"
                  >
                    {album}
                  </button>
                ) : (
                  <span className="truncate">{album}</span>
                )}
              </p>
              <div className="text-sm text-zinc-500 flex items-start justify-center gap-1 min-w-0">
                <span className="shrink-0">歌手：</span>
                <span className="flex flex-wrap justify-center gap-x-1 gap-y-0.5 min-w-0">
                  {artistNames.length > 0 ? (
                    artistNames.map((name, index) => (
                      <span
                        key={`${name}-${index}`}
                        className="inline-flex items-center gap-1 min-w-0"
                      >
                        <button
                          type="button"
                          data-no-drag
                          onClick={onOpenArtist(name)}
                          aria-label={`查看歌手 ${name}`}
                          title={`查看歌手「${name}」`}
                          className="max-w-[160px] truncate hover:text-white hover:underline underline-offset-2 decoration-white/40 transition-colors duration-200 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 rounded-xs"
                        >
                          {name}
                        </button>
                        {index < artistNames.length - 1 && (
                          <span aria-hidden="true" className="text-zinc-600">
                            /
                          </span>
                        )}
                      </span>
                    ))
                  ) : (
                    <span className="truncate">{artist}</span>
                  )}
                </span>
              </div>
              {/* 暂停指示条：常驻占位（不撑动上方布局），用 opacity + scaleX 平滑显隐；
                  显隐跟随大封面使用同一弹簧缓动，带一点欠阻尼回弹惯性 */}
              <div
                data-lyrics-pause-indicator
                aria-hidden="true"
                className="mt-4 w-12 h-0.5 mx-auto rounded-full"
                style={{
                  backgroundColor: primaryColor,
                  opacity: isPaused ? 1 : 0,
                  transform: isPaused ? 'scaleX(1)' : 'scaleX(0.2)',
                  transformOrigin: 'center',
                  transition: 'opacity 280ms ease-out, transform 480ms var(--md-ease-spring)',
                }}
              />
            </div>
          </div>
        </div>

        {/* 右侧歌词区域（右键可调节歌词字号） */}
        {lyricsPane}

        {/* 右下角：简洁的字号减 / 加 */}
        <div className="absolute bottom-6 right-5 z-30">{fontSizeControls}</div>
      </div>

      {fontMenuPortal}
    </div>
  )
}
