import type { LyricsAppleImmersiveProps } from '../lyricsAppleTypes'

/**
 * 标准版占位：样式 6–10（Apple 原生歌词）只在 Pro 构建中启用。
 * Vite 的 @lyrics-apple 别名在标准构建中解析到本文件，因此 5 套 Apple 歌词组件、
 * 引擎与 CSS 都不会进入标准包体。
 */
export function LyricsAppleImmersive(_: LyricsAppleImmersiveProps) {
  return null
}
