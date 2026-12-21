import { Flame, List, Repeat1, Shuffle } from 'lucide-react'
import type { PlayMode } from '../../types'

interface PlayModeIconProps {
  mode: PlayMode
  size?: number
}

/**
 * 播放模式图标：
 * - list：三横线顺序播放
 * - loop：循环箭头 + 1 单曲循环
 * - shuffle：随机交叉箭头
 * - hot：火苗（随机热播，独立图标避免与随机交叉箭头叠在一起显乱）
 */
export default function PlayModeIcon({ mode, size = 16 }: PlayModeIconProps) {
  if (mode === 'hot') {
    return (
      <Flame
        size={size}
        strokeWidth={2.2}
        fill="currentColor"
        data-mode-icon="hot"
        aria-hidden="true"
      />
    )
  }
  if (mode === 'shuffle') return <Shuffle size={size} aria-hidden="true" />
  if (mode === 'loop') return <Repeat1 size={size} aria-hidden="true" />
  return <List size={size} aria-hidden="true" />
}
