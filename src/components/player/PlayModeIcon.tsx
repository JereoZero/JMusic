import { Repeat1, Shuffle, Flame } from 'lucide-react'
import type { ReactNode } from 'react'
import type { PlayMode } from '../../types'

interface PlayModeIconProps {
  mode: PlayMode
  size?: number
  strokeWidth?: number
}

/**
 * 顺序播放图标：对齐 macOS 原生 Mini 使用的 SF Symbol `list.bullet`（semibold 视觉重量）——
 * 左侧圆点比 Lucide `list` 更实，右侧三条横线略短且更粗，避免在主界面里显得偏轻。
 * 其余播放模式仍使用主界面 Lucide 图标风格。
 */
function ListBulletIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-mode-icon="list"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <circle cx="4.5" cy="5.3" r="1.8" fill="currentColor" />
      <path d="M9.2 5.3h11.5" stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" />
      <circle cx="4.5" cy="12" r="1.8" fill="currentColor" />
      <path d="M9.2 12h11.5" stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" />
      <circle cx="4.5" cy="18.7" r="1.8" fill="currentColor" />
      <path d="M9.2 18.7h11.5" stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" />
    </svg>
  )
}

/**
 * 播放模式图标：
 * - list：三行圆点 + 横线（对齐 Mini 的 SF Symbol list.bullet 风格）
 * - loop：循环箭头 + 1 单曲循环
 * - shuffle：随机交叉箭头
 * - hot：火苗（随机热播，独立图标避免与随机交叉箭头叠在一起显乱）
 *
 * 模式切换时按 mode 重挂内层图标，用短促弹入淡入替代瞬时替换。
 */
export default function PlayModeIcon({ mode, size = 16, strokeWidth }: PlayModeIconProps) {
  let icon: ReactNode
  if (mode === 'hot') {
    icon = (
      <Flame
        size={size}
        strokeWidth={strokeWidth ?? 2.2}
        fill="currentColor"
        data-mode-icon="hot"
        aria-hidden="true"
      />
    )
  } else if (mode === 'shuffle') {
    icon = (
      <Shuffle size={size} strokeWidth={strokeWidth} data-mode-icon="shuffle" aria-hidden="true" />
    )
  } else if (mode === 'loop') {
    icon = (
      <Repeat1 size={size} strokeWidth={strokeWidth} data-mode-icon="loop" aria-hidden="true" />
    )
  } else {
    icon = <ListBulletIcon size={size} />
  }

  return (
    <span className="play-mode-icon-frame" aria-hidden="true">
      <span key={mode} className="play-mode-icon-layer">
        {icon}
      </span>
    </span>
  )
}
