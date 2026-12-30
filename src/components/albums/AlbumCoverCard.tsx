import { memo } from 'react'
import type { MouseEvent } from 'react'
import { Play } from 'lucide-react'
import { cn } from '../../utils/cn'
import type { Song } from '../../types'
import { CoverArt } from './AlbumCovers'

interface CoverCardProps {
  title: string
  subtitle: string
  ariaLabel: string
  coverSong: Song
  fallbackIcon: React.ReactNode
  /** 歌手卡传入歌手名：头像优先在线歌手图，缺图回退专辑封面 */
  artistName?: string
  /** 歌手自定义头像封面曲目路径（用专辑封面替换头像） */
  customCoverSongPath?: string
  /** 虚拟网格中位于视口附近时提前加载封面 / 头像 */
  preload?: boolean
  /** 卡片右键菜单（歌手 / 专辑） */
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void
  /** 歌手卡用圆形头像，与专辑卡的圆角方图区分开 */
  round: boolean
  isCurrent: boolean
  isPlaying: boolean
  primaryColor: string
  /** 用于「正在播放」定位的实体 key（专辑 / 歌手） */
  locateKey?: string
  /** 列表 ↔ 详情共享封面过渡 key（如 `album:xxx` / `artist:xxx`） */
  motionKey?: string
  /** 被「正在播放」定位后短暂高亮 */
  isLocateTarget?: boolean
  /** 高亮动画变体：连续定位同一卡片时在 A/B 动画间切换以重启脉冲 */
  locatePulseAlt?: boolean
  onOpen: () => void
}

const CoverCard = memo(function CoverCard({
  title,
  subtitle,
  ariaLabel,
  coverSong,
  fallbackIcon,
  artistName,
  customCoverSongPath,
  preload = false,
  onContextMenu,
  round,
  isCurrent,
  isPlaying,
  primaryColor,
  locateKey,
  motionKey,
  isLocateTarget = false,
  locatePulseAlt = false,
  onOpen,
}: CoverCardProps) {
  const shapeClass = round ? 'rounded-full' : 'rounded-[16px]'

  return (
    <div
      className={cn(
        'group relative rounded-[18px]',
        isLocateTarget && cn('song-locate-pulse', locatePulseAlt && 'song-locate-pulse-alt')
      )}
      data-entity-key={locateKey}
      data-motion-card={motionKey ? '' : undefined}
      data-motion-key={motionKey}
      data-context-hint={onContextMenu ? 'true' : undefined}
      onContextMenu={onContextMenu}
    >
      <div className="card-press-scale">
        <div className="relative">
          {/* hover 反馈只保留「封面放大」：原先右下角的圆形播放 FAB 会盖住封面一角，
              显得突兀；想播放整张专辑点进详情用「播放全部」即可 */}
          <CoverArt
            song={coverSong}
            fallbackIcon={fallbackIcon}
            artistName={artistName}
            customCoverSongPath={customCoverSongPath}
            preload={preload}
            className={cn(
              'aspect-square w-full',
              shapeClass,
              'border border-[color:var(--hairline)] shadow-[0_12px_28px_-18px_rgba(0,0,0,0.85)]',
              'dock-hover-group-scale grid-neighbor-cover [--dock-hover-scale:1.05] [--dock-press-scale:0.98]',
              'group-hover:border-white/15 group-hover:shadow-[0_20px_40px_-18px_rgba(0,0,0,0.8)]',
              isCurrent && 'border-white/20'
            )}
          />

          {/* 当前播放徽标 */}
          {isCurrent && (
            <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5 h-6 pl-2 pr-2.5 rounded-full bg-[var(--scrim)] backdrop-blur-xs border border-white/10 text-[10px] font-semibold text-white pointer-events-none">
              {isPlaying ? (
                <span className="flex items-end gap-[2px] h-3">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className={cn(
                        'eq-bar',
                        i === 1 && 'eq-bar-delay-1',
                        i === 2 && 'eq-bar-delay-2'
                      )}
                      style={{ backgroundColor: primaryColor }}
                    />
                  ))}
                </span>
              ) : (
                <Play size={10} fill="currentColor" style={{ color: primaryColor }} />
              )}
              正在播放
            </div>
          )}
        </div>

        <div className={cn('mt-2.5 px-2 pb-1.5', round && 'text-center')}>
          <p
            className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words min-h-[36px]"
            title={title}
          >
            {title}
          </p>
          <p className="text-[11px] text-zinc-500 truncate mt-1" title={subtitle}>
            {subtitle}
          </p>
        </div>
      </div>

      {/* 整卡点击打开详情（覆盖在内容之上、播放按钮之下） */}
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          'absolute inset-0 z-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2',
          shapeClass
        )}
        aria-label={ariaLabel}
      />
    </div>
  )
})

export default CoverCard
