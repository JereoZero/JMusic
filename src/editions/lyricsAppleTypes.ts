import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import type { LyricLine } from '../utils/lyricsParser'
import type { PlayMode } from '../types'
import type { FlatLyricsPalette } from '../utils/lyricsPalette'

/** Apple 原生风格歌词的 5 个代号（6–10；6 标准版/Pro 可用，7–10 仅 Pro）；5 号保留不复用 */
export type LyricsAppleStyleNumber = 6 | 7 | 8 | 9 | 10

/**
 * 样式 6 的变体：`6-1-2b6` 为正式定稿（60 系列 62B6：6.8° 后仰 + 0.8% 字顶微涌 + 3 字小黏带）；
 * 其余为历史内部变体，不再对用户开放，仅保留给旧测试/兼容路径。
 */
export type AppleCssVariant = '6-1' | '6-1-1' | '6-1-2' | '6-1-2b6' | '6-2' | '6-2-clean'
/** 样式 7 的分档：7-1 整行柔光扫过 / 7-2 整行柔和渐亮轻浮 */
export type AppleTokenVariant = '7-1' | '7-2'

export interface LyricsAppleImmersiveProps {
  styleNumber: LyricsAppleStyleNumber
  /** 样式 6 的变体；省略时按正式定稿 6-1-2b6 */
  appleCssVariant?: AppleCssVariant
  /** 样式 7 的分档；省略时按 7-1 */
  appleTokenVariant?: AppleTokenVariant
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
