import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import type { LyricLine } from '../utils/lyricsParser'
import type { PlayMode } from '../types'
import type { FlatLyricsPalette } from '../utils/lyricsPalette'

/** Apple 原生风格歌词的 5 个代号（6–10；6 标准版/Pro 可用，7–10 仅 Pro）；5 号保留不复用 */
export type LyricsAppleStyleNumber = 6 | 7 | 8 | 9 | 10

export interface LyricsAppleImmersiveProps {
  styleNumber: LyricsAppleStyleNumber
  /** 样式 6 的两个临时对比档：6-1 克制、6-2 强化逐字；省略时按 6-1 */
  appleCssVariant?: '6-1' | '6-2'
  palette: FlatLyricsPalette
  accent: string
  styleVars: CSSProperties
  coverSrc: string | null
  title: string
  album: string
  albumRaw: string
  artist: string
  artistNames: string[]
  isPlaying: boolean
  duration: number
  leaving: boolean
  /** 沉浸样式互切时跳过根节点入场淡入 */
  suppressEnter?: boolean
  closing: boolean
  lyricLines: LyricLine[]
  lineIndex: number
  lyricOffsetMs: number
  isLoading: boolean
  lyricsFading: boolean
  lyricFontSize: number
  onExit: () => void
  onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void
  onCoverClick: () => void
  onOpenAlbum: (e: MouseEvent) => void
  onOpenArtist: (name: string) => (e: MouseEvent) => void
  onPrev: () => void
  onNext: () => void
  playMode: PlayMode
  onCyclePlayMode: () => void
  isLiked: boolean
  onToggleLike: () => void
  onSeek: (time: number) => void | Promise<void>
  controls: ReactNode
  actions?: ReactNode
  /** 由 LyricsView 统一渲染的右上角退出按钮 */
  topControls?: ReactNode
  fontMenuPortal: ReactNode
}
