import '../../styles/lyrics/apple-css.css'
import '../../styles/lyrics/apple-token.css'
import type { LyricsAppleImmersiveProps } from '../lyricsAppleTypes'
import AppleCssLyrics from './apple/AppleCssLyrics'
import AppleTokenLyrics from './apple/AppleTokenLyrics'

/**
 * Pro 版 Apple 原生歌词入口：样式 6–10 逐个落到不同渲染路线。
 * 标准构建通过 Vite 别名指向 standard/lyricsApple.tsx（返回 null），
 * 因此本文件引用的组件与 CSS 都不会进入普通版包体。
 */
export function LyricsAppleImmersive(props: LyricsAppleImmersiveProps) {
  switch (props.styleNumber) {
    case 6:
      return <AppleCssLyrics {...props} />
    case 7:
      return <AppleTokenLyrics {...props} />
    default:
      return null
  }
}
