import type { CSSProperties } from 'react'
import { cn } from '../../utils/cn'
import {
  computeLyricTranslationFontSize,
  computeStyle4HeroLayout,
  getWildCharScale,
  WILD_HERO_VARIANTS,
} from '../../utils/lyricsLayout'
import type { WildLyricsLineProps } from '../../editions/lyricsWildTypes'

interface WildHeroToken {
  kind: 'word' | 'char' | 'space'
  text: string
  start: number
}

// 样式4 当前句分词：英文 / 数字单词（含内部撇号、连字符）保持为一个不可断开的整体，
// 中文与标点仍逐字做大小微扰，空白保留为可换行间隔。
function tokenizeWildHeroText(text: string): WildHeroToken[] {
  const re = /[\p{Script=Latin}\p{N}]+(?:['’-][\p{Script=Latin}\p{N}]+)*|\s+|./gsu
  const tokens: WildHeroToken[] = []
  let start = 0
  for (const match of text.matchAll(re)) {
    const raw = match[0]
    let kind: WildHeroToken['kind'] = 'char'
    if (/^\s+$/u.test(raw)) kind = 'space'
    else if (/^[\p{Script=Latin}\p{N}]/u.test(raw)) kind = 'word'
    tokens.push({ kind, text: raw, start })
    start += Array.from(raw).length
  }
  return tokens
}

/** 沉浸歌词 · 样式4（狂野平面）的单行渲染（仅 Pro 构建打包） */
export default function WildLyricsLine({
  line,
  index,
  heroIndex,
  isCurrent,
  isPlaying,
  lyricFontSize,
  viewport,
  currentLineRef,
  onLyricClick,
  translationClampLines: _translationClampLines,
  translationClampedClass,
  translationClampAttr,
  translationTitle,
}: WildLyricsLineProps) {
  const idleSize = Math.max(11, Math.round(lyricFontSize * 0.5))
  const wildVariant = WILD_HERO_VARIANTS[index % WILD_HERO_VARIANTS.length]
  const heroLayout = isCurrent
    ? computeStyle4HeroLayout(line.text, viewport.width, viewport.height)
    : null
  const heroSize = heroLayout?.fontSize ?? idleSize

  return (
    <div
      key={`${line.time}-${index}`}
      data-time={line.time}
      data-line-index={index}
      data-playing={isCurrent ? isPlaying : undefined}
      data-hero-variant={isCurrent ? wildVariant.key : undefined}
      ref={isCurrent ? currentLineRef : null}
      onClick={onLyricClick}
      data-no-drag
      className={cn(
        'relative cursor-pointer group',
        isCurrent
          ? 'lyrics-wild-hero-line pb-10 pt-2'
          : heroIndex >= 0 && index === heroIndex + 1
            ? 'px-0 pb-1.5 pt-7'
            : 'px-0 py-1'
      )}
      style={{
        fontSize: heroSize,
      }}
    >
      {isCurrent ? (
        <div className="relative flex w-full flex-col items-center justify-center">
          <span
            className="lyrics-wild-hero relative inline-block max-w-full whitespace-pre-wrap break-normal text-center"
            style={
              {
                '--hero-font': wildVariant.font,
                '--hero-rotate': `${wildVariant.rotate}deg`,
                // 双重约束：既按行数控制宽度，也绝不超过视口两侧留白，避免旋转后右侧出界
                maxWidth: heroLayout
                  ? `min(${heroLayout.maxWidthEm}em, calc(100vw - 2.5rem))`
                  : undefined,
              } as CSSProperties
            }
          >
            <span className="lyrics-wild-hero-main relative z-10 block whitespace-pre-wrap break-normal">
              {tokenizeWildHeroText(line.text).map((token, tokenIndex) => {
                if (token.kind === 'space') {
                  return (
                    <span key={tokenIndex} className="whitespace-normal">
                      {token.text}
                    </span>
                  )
                }
                if (token.kind === 'word') {
                  return (
                    <span
                      key={tokenIndex}
                      className="inline-block whitespace-nowrap align-baseline"
                    >
                      {Array.from(token.text).map((ch, offset) => (
                        <span
                          key={offset}
                          className="inline-block"
                          style={{
                            fontSize: `${getWildCharScale(ch, token.start + offset, index)}em`,
                          }}
                        >
                          {ch}
                        </span>
                      ))}
                    </span>
                  )
                }
                return (
                  <span
                    key={tokenIndex}
                    className="inline-block"
                    style={{
                      fontSize: `${getWildCharScale(token.text, token.start, index)}em`,
                    }}
                  >
                    {token.text}
                  </span>
                )
              })}
            </span>
          </span>
          {line.translation && (
            <span
              title={translationTitle}
              data-clamp-lines={translationClampAttr}
              className={cn(
                'lyrics-translation relative z-10 mt-2 block max-w-full whitespace-pre-wrap break-words text-center font-medium leading-snug tracking-normal',
                translationClampedClass
              )}
              style={{
                fontSize: computeLyricTranslationFontSize(heroSize, viewport.width, 0.26),
              }}
            >
              {line.translation}
            </span>
          )}
        </div>
      ) : (
        <span className="inline-flex max-w-full flex-col items-center gap-0.5">
          <span className="inline-block max-w-full whitespace-pre-wrap break-normal font-normal leading-none tracking-[-0.02em] transition-colors duration-300">
            {line.text}
          </span>
          {line.translation && (
            <span
              title={translationTitle}
              data-clamp-lines={translationClampAttr}
              className={cn(
                'lyrics-translation inline-block max-w-full whitespace-pre-wrap break-words text-center font-normal leading-snug tracking-normal',
                translationClampedClass
              )}
              style={{ fontSize: '0.62em' }}
            >
              {line.translation}
            </span>
          )}
        </span>
      )}
    </div>
  )
}
