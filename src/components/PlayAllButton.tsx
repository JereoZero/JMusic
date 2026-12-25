import { Play } from 'lucide-react'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { getOnPrimary } from '../config/themes'
import { cn } from '../utils/cn'
import Tooltip from './Tooltip'

interface PlayAllButtonProps {
  /** 点击播放全部；具体起始歌曲与队列方式由当前播放模式决定 */
  onPlayAll: () => void
  disabled?: boolean
  label?: string
  /** 无障碍名称（覆盖默认的「播放全部」，让上下文更明确） */
  ariaLabel?: string
  size?: 'md' | 'lg'
  className?: string
}

/**
 * 「播放全部」单按钮：
 * - 保持常亮主题色胶囊（沿用原主按钮亮度）；
 * - 去掉右侧下拉箭头、分隔线与播放方式菜单，也不再用 Shift 点击切换；
 * - 点击行为由当前播放模式决定。
 */
export default function PlayAllButton({
  onPlayAll,
  disabled = false,
  label = '播放全部',
  ariaLabel,
  size = 'lg',
  className,
}: PlayAllButtonProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)

  const sizeClass = size === 'lg' ? 'h-11 px-5' : 'h-10 px-4'

  return (
    <Tooltip label="按当前播放模式播放全部" side="bottom" disabled={disabled}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        onClick={onPlayAll}
        className={cn(
          'm3-state play-all-pill inline-flex items-center gap-2 rounded-full text-[13px] font-semibold active:scale-[0.98] disabled:pointer-events-none',
          sizeClass,
          className
        )}
        style={{
          backgroundColor: disabled ? undefined : primaryColor,
          color: disabled ? undefined : getOnPrimary(primaryColor),
          boxShadow: disabled ? undefined : `0 10px 24px -12px ${primaryColor}`,
          textShadow: disabled
            ? undefined
            : '0 1px 2px rgba(0, 0, 0, 0.42), 0 2px 6px rgba(0, 0, 0, 0.24)',
          opacity: disabled ? 0.4 : 1,
        }}
      >
        <Play size={16} fill="currentColor" className="flex-shrink-0" />
        <span>{label}</span>
      </button>
    </Tooltip>
  )
}
