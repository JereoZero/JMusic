import type { CSSProperties } from 'react'
import { Pause, Play } from 'lucide-react'

interface LyricsCoverHoverBadgeProps {
  isPaused: boolean
  /** 外层遮罩（hover / 聚焦时浮现）的附加类名 */
  overlayClassName?: string
  /** 外层遮罩附加内联样式（如各布局按专辑色叠半透明底） */
  overlayStyle?: CSSProperties
  /** 圆形徽章容器附加类名 */
  badgeClassName?: string
  iconSize: number
}

/**
 * 封面按钮悬停 / 键盘聚焦时浮现的播放 / 暂停图标徽章。
 * 与封面按钮本体解耦：各布局保留自己的封面尺寸、圆角与动效，只复用这层提示结构。
 */
export default function LyricsCoverHoverBadge({
  isPaused,
  overlayClassName,
  overlayStyle,
  badgeClassName,
  iconSize,
}: LyricsCoverHoverBadgeProps) {
  return (
    <span
      aria-hidden="true"
      data-lyrics-cover-badge={isPaused ? 'play' : 'pause'}
      style={overlayStyle}
      className={
        overlayClassName ??
        'pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity duration-300 ease-out group-hover:opacity-100 group-focus-visible:opacity-100'
      }
    >
      <span
        className={
          badgeClassName ??
          'flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white shadow-lg backdrop-blur-md'
        }
      >
        {isPaused ? (
          <Play size={iconSize} fill="currentColor" className="ml-0.5" />
        ) : (
          <Pause size={iconSize} />
        )}
      </span>
    </span>
  )
}
