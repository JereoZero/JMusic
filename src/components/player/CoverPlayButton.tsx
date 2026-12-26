import { Play } from 'lucide-react'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../../config/themes'
import { usePressFlash } from '../../hooks/usePressFlash'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'

interface CoverPlayButtonProps {
  /** 悬停提示文案 */
  tooltipLabel: string
  /** 无障碍名称 */
  ariaLabel: string
  /** 点击封面播放（组件会先触发封面脉冲反馈） */
  onPlay: () => void
  /** 封面图形（CoverArt / PlaylistCoverArt 等），尺寸与圆角由调用方设置 */
  children: React.ReactNode
  /** 与封面一致的圆角类，作用于按钮与悬停遮罩 */
  shapeClassName?: string
  disabled?: boolean
  /** 右键封面菜单（歌手头像更换封面） */
  onContextMenu?: (e: React.MouseEvent) => void
}

/**
 * 专辑 / 歌手详情与歌单详情共用的封面播放触发器：
 * 悬停提示 + 缩放父按钮 + 遮罩 + 主题色播放圆 + 点击脉冲环。
 */
function CoverPlayButton({
  tooltipLabel,
  ariaLabel,
  onPlay,
  children,
  shapeClassName = 'rounded-[24px]',
  disabled = false,
  onContextMenu,
}: CoverPlayButtonProps) {
  const { flashClass, flashStyle, trigger } = usePressFlash()
  const primaryColor = PRIMARY_COLOR_CSS_VAR

  return (
    <Tooltip label={tooltipLabel} side="bottom" align="left">
      <button
        type="button"
        onClick={() => {
          trigger('cover-play')
          onPlay()
        }}
        disabled={disabled}
        aria-label={ariaLabel}
        onContextMenu={onContextMenu}
        data-context-hint={onContextMenu ? 'true' : undefined}
        className={cn(
          'play-cover-trigger group relative flex-shrink-0 cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)] hover:scale-[1.035] active:scale-[0.94] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/50 disabled:cursor-default disabled:hover:scale-100',
          shapeClassName
        )}
      >
        {children}
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-300 group-hover:bg-black/30 group-focus-visible:bg-black/30 group-active:bg-black/40',
            shapeClassName
          )}
        >
          <span
            className={cn(
              'play-cover-orb flex h-12 w-12 translate-y-1 scale-75 items-center justify-center rounded-full opacity-0 shadow-[0_10px_26px_-8px_rgba(0,0,0,0.65)] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)] group-hover:translate-y-0 group-hover:scale-[1.04] group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:scale-[1.04] group-focus-visible:opacity-100 group-active:scale-[0.88]',
              flashClass('cover-play')
            )}
            style={{
              backgroundColor: primaryColor,
              color: getOnPrimary(primaryColor),
              ...flashStyle,
            }}
          >
            <Play size={20} fill="currentColor" className="translate-x-[1px]" />
          </span>
        </span>
      </button>
    </Tooltip>
  )
}

export default CoverPlayButton
