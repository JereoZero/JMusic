import { Eye, EyeOff, Heart, ListPlus } from 'lucide-react'
import Tooltip from '../../Tooltip'
import { cn } from '../../../utils/cn'
import { anchorFromElement } from '../../../utils/anchor'
import { toggleSongLike, toggleSongHidden, openAddSongsDialog } from '../../../utils/songActions'

interface LyricsActionButtonsProps {
  songPath: string
  isLiked: boolean
  isHidden: boolean
  /** 喜欢态使用的专辑强调色 */
  accent: string
  /** 紧凑尺寸（沉浸底栏 / 信息卡内联使用） */
  compact?: boolean
  /** 平面配色：去掉玻璃底，使用半透明白边框 */
  flat?: boolean
  /** 是否渲染喜欢按钮（Apple 6/7 将喜欢按钮放在右侧播控区，避免重复） */
  showLike?: boolean
}

/**
 * 沉浸歌词快捷操作：喜欢 / 隐藏 / 加入歌单。
 * 四套沉浸布局与主界面歌词面板共用同一组按钮结构，样式差异通过 `compact` / `flat` 变体传入。
 */
export default function LyricsActionButtons({
  songPath,
  isLiked,
  isHidden,
  accent,
  compact = false,
  flat = false,
  showLike = true,
}: LyricsActionButtonsProps) {
  const btnClass = cn(
    'm3-state gravity-press flex items-center justify-center rounded-full transition-colors duration-200',
    compact ? 'h-7 w-7' : 'h-8 w-8',
    flat
      ? 'border bg-white/[0.06] hover:bg-white/[0.16]'
      : 'lg-glass relative border border-white/20 hover:bg-white/[0.08]'
  )
  const iconSize = compact ? 13 : 15
  const idleClass = 'hover:text-white'

  return (
    <div className="flex items-center justify-center gap-1.5" data-no-drag>
      {showLike ? (
        <Tooltip label={isLiked ? '取消喜欢' : '添加到喜欢'} side="top">
          <button
            type="button"
            data-no-drag
            onClick={() => {
              // 与底栏一致：隐藏歌曲点喜欢时一并取消隐藏（toggleSongLike 默认 unhideWhenLiked=true）
              void toggleSongLike(songPath)
            }}
            aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
            aria-pressed={isLiked}
            className={cn(btnClass, isLiked ? 'text-white' : idleClass)}
            style={isLiked ? { color: accent } : undefined}
          >
            <Heart size={iconSize} fill={isLiked ? 'currentColor' : 'none'} />
          </button>
        </Tooltip>
      ) : null}
      <Tooltip label={isHidden ? '取消隐藏' : '隐藏歌曲'} side="top">
        <button
          type="button"
          data-no-drag
          onClick={() => {
            void toggleSongHidden(songPath)
          }}
          aria-label={isHidden ? '取消隐藏' : '隐藏歌曲'}
          aria-pressed={isHidden}
          className={cn(btnClass, isHidden ? 'text-white' : idleClass)}
        >
          {isHidden ? <EyeOff size={iconSize} /> : <Eye size={iconSize} />}
        </button>
      </Tooltip>
      <Tooltip label="加入歌单" side="top">
        <button
          type="button"
          data-no-drag
          onClick={(e) => {
            openAddSongsDialog([songPath], anchorFromElement(e.currentTarget))
          }}
          aria-label="把当前歌曲加入歌单"
          className={cn(btnClass, idleClass)}
        >
          <ListPlus size={iconSize} className="translate-x-[0.5px]" />
        </button>
      </Tooltip>
    </div>
  )
}
