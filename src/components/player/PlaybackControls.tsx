import { memo } from 'react'
import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat } from 'lucide-react'
import type { PlayMode } from '../../types'
import { useThemeStore } from '../../stores/themeStore'
import { THEMES, getOnPrimary } from '../../config/themes'
import Tooltip from '../Tooltip'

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

const ICON_BTN =
  'm3-state w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white'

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

  return (
    <div className="flex items-center gap-1">
      {/* 模式切换：只留图标，文字说明放在悬停提示里 */}
      <Tooltip label={`${meta.label} · 点击切换为${meta.nextLabel}`}>
        <button
          onClick={onCycleMode}
          className="m3-state w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
          style={{
            backgroundColor: isActive ? 'var(--primary-container)' : 'transparent',
            color: isActive ? primaryColor : '#a1a1aa',
          }}
          aria-label={`${meta.label}，点击切换为${meta.nextLabel}`}
        >
          {playMode === 'shuffle' ? <Shuffle size={16} /> : <Repeat size={16} />}
        </button>
      </Tooltip>

      <Tooltip label="上一首">
        <button onClick={onPlayPrev} className={ICON_BTN} aria-label="上一首">
          <SkipBack size={19} />
        </button>
      </Tooltip>

      {/* 播放键：圆形 FAB —— 主题色投影 + 按压回弹 */}
      <Tooltip label={isPlaying ? '暂停' : '播放'}>
        <button
          onClick={onTogglePlay}
          className="m3-state w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 active:scale-90"
          style={{
            backgroundColor: primaryColor,
            color: getOnPrimary(primaryColor),
            boxShadow: `0 10px 24px -10px ${primaryColor}`,
          }}
          aria-label={isPlaying ? '暂停' : '播放'}
        >
          {isPlaying ? (
            <Pause size={20} fill="currentColor" />
          ) : (
            <Play size={20} fill="currentColor" className="ml-0.5" />
          )}
        </button>
      </Tooltip>

      <Tooltip label="下一首">
        <button onClick={onPlayNext} className={ICON_BTN} aria-label="下一首">
          <SkipForward size={19} />
        </button>
      </Tooltip>
    </div>
  )
}

export default memo(PlaybackControls)
