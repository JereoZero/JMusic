import { Play } from 'lucide-react'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../config/themes'
import { cn } from '../utils/cn'
import Tooltip from './Tooltip'
import { usePressFlash } from '../hooks/usePressFlash'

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
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const { flashClass, flashStyle, trigger } = usePressFlash()

  const sizeClass = size === 'lg' ? 'h-11 px-5' : 'h-10 px-4'

  return (
    <Tooltip label="按当前播放模式播放全部" side="bottom" disabled={disabled}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        onClick={() => {
          trigger('play-all')
          onPlayAll()
        }}
        className={cn(
          'm3-state play-all-pill inline-flex items-center gap-2 rounded-full text-[13px] font-semibold disabled:pointer-events-none',
          sizeClass,
          flashClass('play-all'),
          className
        )}
        style={{
          // 文字色与阴影留在按钮本体，缩放只作用于背景胶囊，文字位置全程固定
          color: disabled ? 'inherit' : getOnPrimary(primaryColor),
          // 文字阴影更大更模糊，形成文字下方的柔和暗底而不是描边；外阴影由 --play-primary-shadow 统一提供
          textShadow: disabled
            ? undefined
            : '0 2px 6px rgba(0, 0, 0, 0.32), 0 5px 14px rgba(0, 0, 0, 0.26)',
          opacity: disabled ? 0.4 : 1,
          ...flashStyle,
        }}
      >
        <span
          aria-hidden="true"
          className="play-all-pill-bg"
          style={{
            // 禁用态显式透明，避免玻璃模式背景主题规则给禁用胶囊补上主题色底
            backgroundColor: disabled ? 'transparent' : primaryColor,
          }}
        />
        <span className="play-icon-hover relative z-10" aria-hidden="true">
          <span className="play-icon-pop">
            <Play size={16} fill="currentColor" className="flex-shrink-0" />
          </span>
        </span>
        <span className="relative z-10">{label}</span>
      </button>
    </Tooltip>
  )
}
