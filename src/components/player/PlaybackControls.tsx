import { memo, type MouseEvent } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { Play, Pause, SkipBack, SkipForward } from 'lucide-react'
import type { PlayMode } from '../../types'
import { usePressFlash } from '../../hooks/usePressFlash'
import Tooltip from '../Tooltip'
import PlayModeIcon from './PlayModeIcon'
import { cn } from '../../utils/cn'

interface PlaybackControlsProps {
  isPlaying: boolean
  playMode: PlayMode
  onTogglePlay: () => void
  onPlayPrev: () => void
  onPlayNext: () => void
  // 合并档位：点击循环切换 list → loop → shuffle → hot → list
  onCycleMode: () => void
  /** Pro 版右键播放模式按钮：打开播放模式/制作人模式菜单 */
  onModeContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void
}

/**
 * 播放模式元数据。
 *
 * 提示文字**只说明当前是什么状态**，不再预告「点击会变成什么」——
 * 预告既冗余，又会在用户只想确认现状时制造噪音。
 *
 * `list` 显示为「顺序播放」并改用三横线图标：原先的循环箭头和单曲循环
 * 长得太像，两者只能靠是否高亮区分。三横线与其他音乐软件一致，更符合直觉。
 */
const MODE_META: Record<PlayMode, { label: string; description?: string }> = {
  list: { label: '顺序播放' },
  loop: { label: '单曲循环' },
  shuffle: { label: '随机播放' },
  hot: { label: '随机热播', description: '增加高播放次数歌曲的权重' },
}

const ICON_BTN = 'pb-btn w-9 h-9 rounded-full flex items-center justify-center text-zinc-400'

function PlaybackControls({
  isPlaying,
  playMode,
  onTogglePlay,
  onPlayPrev,
  onPlayNext,
  onCycleMode,
  onModeContextMenu,
}: PlaybackControlsProps) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  // 顺序播放是默认档，不需要高亮；只有用户主动切到单曲循环/随机才强调
  const isActive = playMode !== 'list'
  const meta = MODE_META[playMode]
  const { flashClass, flashStyle, trigger } = usePressFlash()

  return (
    <div className="flex items-center gap-1">
      {/* 模式切换：只留图标，文字说明放在悬停提示里 */}
      <Tooltip label={meta.label} description={meta.description}>
        <button
          onClick={() => {
            trigger('mode')
            onCycleMode()
          }}
          className={cn(
            'pb-btn w-9 h-9 rounded-full flex items-center justify-center shrink-0',
            flashClass('mode')
          )}
          style={{
            // 激活态只切换图标强调色，不铺常驻圆底；悬停/按压圆底沿用 .pb-btn::before，与右侧按钮一致
            color: isActive ? primaryColor : '#a1a1aa',
            ...flashStyle,
          }}
          aria-label={meta.label}
          onContextMenu={onModeContextMenu}
        >
          <span aria-hidden="true" className="hit-proxy [--hit-expand:2px]" />
          <PlayModeIcon mode={playMode} size={16} />
        </button>
      </Tooltip>

      <Tooltip label="上一首">
        <button
          onClick={() => {
            trigger('prev')
            onPlayPrev()
          }}
          className={cn(ICON_BTN, flashClass('prev'))}
          style={flashStyle}
          aria-label="上一首"
        >
          <span aria-hidden="true" className="hit-proxy [--hit-expand:2px]" />
          <SkipBack size={17} fill="currentColor" strokeWidth={2.2} />
        </button>
      </Tooltip>

      {/* 播放键：圆形 FAB —— 主题色投影 + 按压回弹。
          尺寸 44px：底栏只有 76px 高，播放键 48px + 间距 + 进度条会顶到上下边线 */}
      <Tooltip label={isPlaying ? '暂停' : '播放'}>
        <button
          onClick={() => {
            trigger('play')
            onTogglePlay()
          }}
          className={cn(
            'pb-btn pb-btn-play w-11 h-11 rounded-full flex items-center justify-center shrink-0',
            flashClass('play')
          )}
          style={{
            backgroundColor: primaryColor,
            color: '#ffffff',
            ...flashStyle,
          }}
          aria-label={isPlaying ? '暂停' : '播放'}
        >
          <span className="play-icon-hover" aria-hidden="true">
            <span className="play-icon-pop">
              {isPlaying ? (
                <Pause size={18} fill="currentColor" />
              ) : (
                <Play size={18} fill="currentColor" className="ml-0.5" />
              )}
            </span>
          </span>
        </button>
      </Tooltip>

      <Tooltip label="下一首">
        <button
          onClick={() => {
            trigger('next')
            onPlayNext()
          }}
          className={cn(ICON_BTN, flashClass('next'))}
          style={flashStyle}
          aria-label="下一首"
        >
          <span aria-hidden="true" className="hit-proxy [--hit-expand:2px]" />
          <SkipForward size={17} fill="currentColor" strokeWidth={2.2} />
        </button>
      </Tooltip>
    </div>
  )
}

export default memo(PlaybackControls)
