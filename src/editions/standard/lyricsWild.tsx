import type { LyricsWildImmersiveProps, WildLyricsLineProps } from '../lyricsWildTypes'

/**
 * 标准版占位：样式 4（狂野平面）只在 Pro 构建中启用。
 * Vite 的 @lyrics-wild 别名在标准构建中解析到本文件，因此样式 4 组件、CSS 与得意黑字体都不会进入标准包体。
 */
export function LyricsWildImmersive(_: LyricsWildImmersiveProps) {
  return null
}

export function WildLyricsLine(_: WildLyricsLineProps) {
  return null
}
