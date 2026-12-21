import type { ImmersiveLyricsStyle } from './lyricsStyle'

/** 样式 2 / 样式 3 的当前歌词锚点：位于歌词视口自上而下约 30% 处（其余模式保持居中） */
export const WIN_LYRICS_FOCUS_RATIO = 0.3

export function isWinLyricsStyle(style: ImmersiveLyricsStyle): boolean {
  return style === 'windows' || style === 'flat-fx'
}

/**
 * 计算当前歌词行在视口中的目标纵向位置（px）。
 * - 样式 2 / 样式 3：上移到视口 30% 左右，减少视线向下找当前句的负担
 * - 样式 1 与普通歌词页：保持垂直居中
 */
export function computeLyricsViewportAnchor(
  containerHeight: number,
  immersive: boolean,
  style: ImmersiveLyricsStyle
): number {
  if (immersive && isWinLyricsStyle(style)) {
    return containerHeight * WIN_LYRICS_FOCUS_RATIO
  }
  return containerHeight / 2
}

export interface FlatHeroVariant {
  key: string
  font: string
  scale: number
  indent: string
  rotate: number
  y: number
}

/** 样式2 当前歌词的平面海报式变体：字体 / 字号 / 横向位置 / 倾斜角度随行号轮换，避免每句长得一样 */
export const FLAT_HERO_VARIANTS: readonly FlatHeroVariant[] = [
  {
    key: 'a',
    font: "'JLocal Smiley Sans', sans-serif",
    scale: 1.1,
    indent: '0%',
    rotate: -2.6,
    y: 2,
  },
  {
    key: 'b',
    font: "'JLocal ZCOOL KuaiLe', sans-serif",
    scale: 1.24,
    indent: '7%',
    rotate: 1.8,
    y: 8,
  },
  {
    key: 'c',
    font: "'JLocal Smiley Sans', sans-serif",
    scale: 0.94,
    indent: '21%',
    rotate: 2.4,
    y: -2,
  },
  {
    key: 'd',
    font: "'JLocal ZCOOL KuaiLe', sans-serif",
    scale: 1.16,
    indent: '3%',
    rotate: -1.4,
    y: 7,
  },
]
