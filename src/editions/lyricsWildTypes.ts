import type { MouseEventHandler, RefObject } from 'react'
import type { LyricsFlatImmersiveProps } from '../components/player/LyricsFlatImmersive'

export interface LyricsWildImmersiveProps extends LyricsFlatImmersiveProps {
  /** 当前句对应的狂野版面编号：驱动背景色块构图随歌词变化 */
  variantKey?: string
}

export interface WildLyricsLineProps {
  line: { time: number; text: string; translation?: string }
  index: number
  heroIndex: number
  isCurrent: boolean
  isPlaying: boolean
  lyricFontSize: number
  viewport: { width: number; height: number }
  currentLineRef: RefObject<HTMLDivElement | null>
  onLyricClick: MouseEventHandler<HTMLDivElement>
  translationClampLines: number
  translationClampedClass?: string
  translationClampAttr?: number
  translationTitle?: string
}
