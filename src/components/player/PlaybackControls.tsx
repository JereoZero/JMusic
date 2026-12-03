import { memo } from 'react'
import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat } from 'lucide-react'
import type { PlayMode } from '../../types'
import { useThemeStore } from '../../stores/themeStore'
import { THEMES, getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'

interface PlaybackControlsProps {
  isPlaying: boolean
  playMode: PlayMode
  onTogglePlay: () => void
  onPlayPrev: () => void
  onPlayNext: () => void
  // 合并档位：点击循环切换 list → loop → shuffle → list
  onCycleMode: () => void
}

// 播放模式元数据：图标 / 文案 / 高亮
const MODE_META: Record<PlayMode, { label: string; nextLabel: string }> = {
  list: { label: '列表循环', nextLabel: '单曲循环' },
  loop: { label: '单曲循环', nextLabel: '随机播放' },
  shuffle: { label: '随机播放', nextLabel: '列表循环' },
}

function PlaybackControls({
  isPlaying,
  playMode,
  onTogglePlay,
  onPlayPrev,
  onPlayNext,
  onCycleMode,
}: PlaybackControlsProps) {
  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)
  const isActive = playMode !== 'list'
  const meta = MODE_META[playMode]

  // 平面化：悬停只做底色变化，不做缩放/投影
  const iconButtonClass = cn(
    'p-2 rounded-full transition-colors duration-150',
    'text-zinc-500 hover:text-white hover:bg-white/[0.06] active:bg-white/[0.1]'
  )

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={onCycleMode}
        className={cn(iconButtonClass, isActive && 'text-white')}
        style={isActive ? { color: primaryColor } : undefined}
        title={`${meta.label}（点击切换为${meta.nextLabel}）`}
        aria-label={`${meta.label}，点击切换为${meta.nextLabel}`}
      >
        {playMode === 'shuffle' ? (
          <Shuffle size={18} />
        ) : (
          <div className="relative flex items-center justify-center">
            <Repeat size={18} />
            {playMode === 'loop' && <span className="absolute text-[7px] font-bold">1</span>}
          </div>
        )}
      </button>
      <button onClick={onPlayPrev} className={iconButtonClass} aria-label="上一首">
        <SkipBack size={20} />
      </button>
      <button
        onClick={onTogglePlay}
        className="p-3 rounded-full transition-opacity duration-150 hover:opacity-90 active:opacity-80"
        style={{ backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }}
        aria-label={isPlaying ? '暂停' : '播放'}
      >
        <span className="block w-5 h-5 flex items-center justify-center">
          {isPlaying ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
        </span>
      </button>
      <button onClick={onPlayNext} className={iconButtonClass} aria-label="下一首">
        <SkipForward size={20} />
      </button>
    </div>
  )
}

export default memo(PlaybackControls)
