import { LocateFixed } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { cn } from '../utils/cn'
import Tooltip from './Tooltip'
import { usePlayerBarSurface } from '../hooks/usePlayerBarSurface'

interface NowPlayingButtonProps {
  /** 点击后定位到当前播放的歌曲 / 专辑 / 歌手 */
  onClick: () => void
  /** 悬停提示，默认「定位到正在播放」 */
  tooltip?: string
  /** 紧凑图标按钮（用于详情页顶部栏） */
  compact?: boolean
  className?: string
}

/**
 * 「正在播放」快捷定位按钮：统一放在各视图标题栏里。
 * 没有正在播放歌曲时禁用，但仍保留 Tooltip 反馈。
 */
export default function NowPlayingButton({
  onClick,
  tooltip = '定位到正在播放',
  compact = false,
  className,
}: NowPlayingButtonProps) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const primaryColor = useThemeStore(selectPrimaryColor)
  // 与底边栏同深度、同源专辑色，而不是固定的 --surface-2
  const playerBarSurface = usePlayerBarSurface()
  const disabled = !currentSong

  return (
    <Tooltip label={disabled ? '当前没有正在播放的歌曲' : tooltip} side="bottom" align="right">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label="正在播放"
        data-testid="now-playing-locate"
        style={{ backgroundColor: playerBarSurface }}
        className={cn(
          'm3-state gravity-press-soft inline-flex items-center justify-center gap-1.5 rounded-full',
          'border border-[color:var(--hairline)] text-zinc-300',
          'hover:text-white hover:border-white/20 transition-[color,border-color] duration-200',
          'disabled:opacity-40 disabled:cursor-default disabled:hover:text-zinc-300 disabled:hover:border-[color:var(--hairline)]',
          compact ? 'w-9 h-9' : 'h-10 px-3.5 text-[12px] font-medium',
          className
        )}
      >
        <LocateFixed size={15} className="flex-shrink-0" />
        {!compact && <span className="whitespace-nowrap">正在播放</span>}
        {isPlaying && !disabled && (
          <span aria-hidden="true" className="flex items-end gap-[2px] h-3 flex-shrink-0">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={cn('eq-bar', i === 1 && 'eq-bar-delay-1', i === 2 && 'eq-bar-delay-2')}
                style={{ backgroundColor: primaryColor }}
              />
            ))}
          </span>
        )}
      </button>
    </Tooltip>
  )
}
