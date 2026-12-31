import '../../styles/lyrics/apple-css.css'
import type { LyricsAppleImmersiveProps } from '../lyricsAppleTypes'
import AppleCssLyrics from '../../components/player/lyrics/apple/AppleCssLyrics'

/**
 * 标准版 Apple 原生歌词入口：样式 6（DOM + CSS Mask）已下沉到标准版。
 * 样式 7（逐词 Token）与 8–10 仍只在 Pro 构建启用；这里不引入 apple-token.css
 * 与 AppleTokenLyrics，避免 Pro 专属样式进入标准包体。
 */
export function LyricsAppleImmersive(props: LyricsAppleImmersiveProps) {
  return props.styleNumber === 6 ? <AppleCssLyrics {...props} /> : null
}
