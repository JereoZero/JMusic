import {
  memo,
  type CSSProperties,
  type MouseEventHandler,
  type RefObject,
  type WheelEventHandler,
} from 'react'
import { ChevronDown } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { colord } from 'colord'
import { cn } from '../../utils/cn'
import { getOnPrimary } from '../../config/themes'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../../utils/motion'
import {
  computeLyricTranslationFontSize,
  computeStyle2HeroFontSize,
  computeStyle4HeroLayout,
  FLAT_HERO_VARIANTS,
  getHeroCharScale,
  getLyricTranslationClampLines,
  getWildCharScale,
  WILD_HERO_VARIANTS,
} from '../../utils/lyricsLayout'
import { buildFlatLyricsPalette } from '../../utils/lyricsPalette'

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

/** 全屏歌词当前高亮行相对普通行的放大倍率（保持与原先 30/24 的视觉比例一致） */
const CURRENT_LINE_SCALE = 1.25
/** 正常歌词页当前行相对普通行的放大倍率：与上下歌词接近、只略大一点即可 */
const NORMAL_CURRENT_LINE_SCALE = 1.18

export type LyricsPaneVariant = 'normal' | 'classic' | 'windows' | 'flat-fx' | 'wild'

interface LyricsPaneProps {
  variant: LyricsPaneVariant
  lyricsContainerRef: RefObject<HTMLDivElement | null>
  contentRef: RefObject<HTMLDivElement | null>
  currentLineRef: RefObject<HTMLDivElement | null>
  lineIndex: number
  /** 样式 2/3/4 的浏览焦点行（hero / 上下文排版跟随它）；样式 1 与主界面不使用 */
  focusLineIndex: number
  lyricLines: Array<{ time: number; text: string; translation?: string }>
  lyricsFading: boolean
  isLoading: boolean
  isUserScrolling: boolean
  isPlaying: boolean
  lyricFontSize: number
  style2Viewport: { width: number; height: number }
  flatPalette: ReturnType<typeof buildFlatLyricsPalette>
  immersiveAccent: string
  immersiveAccentGlow: string
  immersiveAccentText: string
  primaryColor: string
  onContextMenu: MouseEventHandler<HTMLDivElement>
  onWheel: WheelEventHandler<HTMLDivElement>
  onLyricClick: MouseEventHandler<HTMLDivElement>
  onResumeFollow: () => void
}

function LyricsPane({
  variant,
  lyricsContainerRef,
  contentRef,
  currentLineRef,
  lineIndex,
  focusLineIndex,
  lyricLines,
  lyricsFading,
  isLoading,
  isUserScrolling,
  isPlaying,
  lyricFontSize,
  style2Viewport,
  flatPalette,
  immersiveAccent,
  immersiveAccentGlow,
  immersiveAccentText,
  primaryColor,
  onContextMenu: handleLyricsContextMenu,
  onWheel: handleWheel,
  onLyricClick: handleLyricClick,
  onResumeFollow: handleResumeFollow,
}: LyricsPaneProps) {
  const immersive = variant !== 'normal'
  const fxStyle = variant === 'flat-fx'
  const wildStyle = variant === 'wild'
  const winStyle = variant === 'windows' || fxStyle || wildStyle
  // 样式 2/3/4 的 hero 行跟随浏览焦点行；样式 1 / 主界面仍绑定播放行
  const heroIndex = winStyle ? focusLineIndex : lineIndex
  return (
    <div
      className={cn(
        'relative h-full min-w-0 flex-1 flex flex-col',
        winStyle
          ? wildStyle
            ? 'lyrics-flat-lyrics lyrics-wild-lyrics lyrics-style4-pane'
            : fxStyle
              ? 'lyrics-flat-lyrics lyrics-liquid-lyrics lg-glass rounded-[32px] overflow-hidden lyrics-liquid-fx'
              : 'lyrics-flat-lyrics lyrics-style2-pane'
          : immersive
            ? 'lyrics-immersive-panel lg-glass rounded-[38px] overflow-hidden'
            : 'py-8 z-10'
      )}
      style={
        winStyle
          ? fxStyle
            ? {
                backgroundColor: colord(flatPalette.panel).alpha(0.18).toRgbString(),
                backgroundImage: `radial-gradient(110% 100% at 0% 0%, ${colord(immersiveAccent).alpha(0.09).toRgbString()} 0%, transparent 52%), linear-gradient(180deg, rgba(255,255,255,0.065) 0%, rgba(255,255,255,0.024) 100%)`,
                borderColor: colord(immersiveAccent).alpha(0.24).toRgbString(),
                boxShadow: `inset 0 1px 0 rgba(255,255,255,0.62), inset 0 -1px 0 rgba(255,255,255,0.08), 0 28px 64px -30px rgba(0,0,0,0.5), 0 0 56px -40px ${immersiveAccentGlow}`,
              }
            : undefined
          : immersive
            ? {
                backgroundColor: 'rgba(255,255,255,0.035)',
                backgroundImage: `radial-gradient(90% 70% at 92% 0%, ${colord(immersiveAccent).alpha(0.1).toRgbString()} 0%, transparent 56%), radial-gradient(70% 65% at 0% 100%, ${colord(immersiveAccent).alpha(0.06).toRgbString()} 0%, transparent 52%), linear-gradient(180deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0.026) 100%)`,
                borderColor: 'rgba(255,255,255,0.16)',
                boxShadow: `inset 0 1px 0 rgba(255,255,255,0.6), inset 0 -1px 0 rgba(255,255,255,0.08), 0 30px 72px -32px rgba(0,0,0,0.52), 0 0 84px -56px ${immersiveAccentGlow}`,
              }
            : undefined
      }
      onContextMenu={handleLyricsContextMenu}
      data-context-hint
      data-lyrics-scrolling={isUserScrolling ? 'true' : 'false'}
    >
      {fxStyle && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* 液态特效：焦散光斑 + 漂浮棱彩玻璃带 + 折射光丝 */}
          <div
            className="lg-caustic lg-caustic-b"
            style={{ left: '82%', top: '30%', width: '34vw', height: '34vw' }}
          />
          <div
            className="lg-ribbon lg-ribbon-b"
            style={{ top: '38%', left: '-42%', opacity: 0.22 }}
          />
          <div className="lg-light-streak" style={{ left: '71%', top: '-25%', height: '150%' }} />
          <div
            className="lg-droplet"
            style={{ right: '8%', top: '18%', width: 74, height: 74, animationDelay: '-3s' }}
          />
        </div>
      )}
      {immersive && !winStyle && (
        <>
          {/* 玻璃白细线：顶部回光 + 左侧专辑色光丝 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-16 bottom-0 h-px bg-gradient-to-r from-transparent via-white/12 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-10 bottom-10 w-px"
            style={{
              background: `linear-gradient(to bottom, transparent, ${immersiveAccent}, transparent)`,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-14 h-28 w-[2px]"
            style={{
              background: `linear-gradient(to bottom, transparent, ${immersiveAccent}, transparent)`,
              boxShadow: `0 0 20px ${immersiveAccentGlow}`,
            }}
          />
        </>
      )}

      <div
        ref={lyricsContainerRef}
        data-lyrics-scroll=""
        className={cn(
          'flex-1 min-h-0 overflow-hidden relative',
          fxStyle
            ? 'px-2 sm:px-3'
            : winStyle
              ? 'px-0'
              : immersive
                ? 'px-4 sm:px-[4.5vw]'
                : 'px-4 sm:px-8'
        )}
        onWheel={handleWheel}
      >
        {/* 歌词视口：沉浸模式下用静态 mask 上下渐隐，避免边缘出现"硬切"的歌词行；
            回到当前播放按钮放在视口外，不会被 mask 影响 */}
        <div
          className={cn(
            'h-full overflow-hidden transition-opacity',
            lyricsFading
              ? fxStyle
                ? 'opacity-0 duration-200 ease-out'
                : 'opacity-0 duration-200 ease-out'
              : fxStyle
                ? 'opacity-100 duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
                : 'opacity-100 duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
            fxStyle
              ? 'lyrics-flat-fade'
              : wildStyle
                ? 'lyrics-wild-fade'
                : winStyle
                  ? 'lyrics-style2-fade'
                  : immersive
                    ? 'lyrics-immersive-fade'
                    : 'lyrics-normal-fade'
          )}
        >
          {isLoading && lyricLines.length === 0 ? (
            <div className="flex items-center justify-center h-full">
              <div
                className={cn(
                  'flex items-center gap-2',
                  immersive ? 'text-white/72' : 'text-zinc-600'
                )}
              >
                {/* H4 修复：用 Tailwind animate-spin 替代 motion.div，零 JS 开销 */}
                <div
                  className={cn(
                    'w-4 h-4 border-2 border-t-transparent rounded-full animate-spin',
                    immersive ? 'border-white/40' : 'border-zinc-600'
                  )}
                />
                <p className="text-sm">加载歌词中...</p>
              </div>
            </div>
          ) : lyricLines.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full">
              <p className={cn('text-sm', immersive ? 'text-white/62' : 'text-zinc-600')}>
                暂无歌词
              </p>
              <p className={cn('text-xs mt-2', immersive ? 'text-white/50' : 'text-zinc-700')}>
                可将 .lrc 歌词文件放在歌曲同目录下
              </p>
            </div>
          ) : (
            <div
              ref={contentRef}
              data-lyrics-content=""
              // 歌词内容整体由 transform 平移：提示浏览器为其提升合成层，滚动时避免主线程重排/重绘
              style={{ willChange: 'transform' }}
              className={
                wildStyle
                  ? 'px-4 py-6 text-center sm:pl-8 sm:pr-20'
                  : winStyle
                    ? fxStyle
                      ? 'pl-3 pr-6 pt-6 pb-6 text-left sm:pl-5 sm:pr-14 sm:pt-8'
                      : 'px-4 py-8 text-center sm:pl-8 sm:pr-16 sm:py-10'
                    : immersive
                      ? 'py-24 text-center'
                      : 'py-32 text-center'
              }
            >
              {lyricLines.map((line, index) => {
                const isCurrent = index === heroIndex
                const isPast = index < heroIndex
                const translationClampLines = line.translation
                  ? getLyricTranslationClampLines(
                      line.translation,
                      style2Viewport.width,
                      isCurrent ? 'hero' : 'idle'
                    )
                  : 0
                const translationClampedClass =
                  translationClampLines > 0 ? 'lyrics-translation-clamped' : undefined
                const translationClampAttr = translationClampLines || undefined
                const translationTitle = translationClampLines > 0 ? line.translation : undefined

                // 样式3：平面特效，正在播放的歌词是绝对核心；下方保留 7 句上下文填满舞台空白
                if (fxStyle) {
                  const heroSize = Math.max(48, Math.min(132, Math.round(lyricFontSize * 3.35)))
                  const idleSize = Math.max(12, Math.round(lyricFontSize * 0.6))
                  const lineNo = String(index + 1).padStart(2, '0')
                  const totalNo = String(Math.max(1, lyricLines.length)).padStart(2, '0')

                  return (
                    <div
                      key={`${line.time}-${index}`}
                      data-time={line.time}
                      data-line-index={index}
                      data-playing={isCurrent ? isPlaying : undefined}
                      ref={isCurrent ? currentLineRef : null}
                      onClick={handleLyricClick}
                      data-no-drag
                      className={cn(
                        'relative cursor-pointer group',
                        isCurrent ? 'lyrics-fx-hero-line py-2' : 'lyrics-fx-idle-line px-0 py-1'
                      )}
                      style={{
                        fontSize: isCurrent ? heroSize : idleSize,
                      }}
                    >
                      {isCurrent ? (
                        <div className="relative">
                          <span
                            aria-hidden="true"
                            className="lg-current-halo"
                            style={{
                              background: `radial-gradient(ellipse at center, ${immersiveAccentGlow}, transparent 72%)`,
                            }}
                          />
                          <span className="lg-hero-label relative mb-3 inline-flex items-center gap-2.5 rounded-full px-3 py-1.5 text-[10px] font-black tracking-[0.24em] text-white/75">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 flex-shrink-0 rounded-full border border-white/50"
                              style={{
                                backgroundColor: immersiveAccent,
                                boxShadow: `0 0 12px ${immersiveAccentGlow}, inset 0 1px 1px rgba(255,255,255,0.8)`,
                              }}
                            />
                            <span style={{ color: immersiveAccentText }}>NOW SINGING</span>
                            <span aria-hidden="true" className="text-white/30">
                              /
                            </span>
                            <span className="tabular-nums tracking-[0.14em] text-white/60">
                              {lineNo} — {totalNo}
                            </span>
                          </span>
                          <span className="lyrics-fx-hero relative block max-w-full whitespace-pre-wrap break-words font-black leading-[1.05] tracking-[-0.035em]">
                            <span
                              aria-hidden="true"
                              className="lyrics-fx-ghost lyrics-fx-ghost-a absolute inset-0 whitespace-pre-wrap break-words"
                            >
                              {line.text}
                            </span>
                            <span
                              aria-hidden="true"
                              className="lyrics-fx-ghost lyrics-fx-ghost-b absolute inset-0 whitespace-pre-wrap break-words"
                            >
                              {line.text}
                            </span>
                            <span className="lyrics-fx-main relative z-10 whitespace-pre-wrap break-words">
                              {line.text}
                            </span>{' '}
                          </span>
                          {line.translation && (
                            <span
                              title={translationTitle}
                              data-clamp-lines={translationClampAttr}
                              className={cn(
                                'lyrics-translation relative z-10 mt-3 block max-w-full whitespace-pre-wrap break-words text-center font-medium leading-snug tracking-normal text-white/72',
                                translationClampedClass
                              )}
                              style={{
                                fontSize: computeLyricTranslationFontSize(
                                  heroSize,
                                  style2Viewport.width,
                                  0.24
                                ),
                              }}
                            >
                              {line.translation}
                            </span>
                          )}
                          <span
                            aria-hidden="true"
                            className="lg-glass relative mt-4 flex h-2.5 w-full max-w-[320px] items-stretch gap-1.5 rounded-full p-0.5"
                          >
                            <span
                              className="lg-underline-seg w-14 flex-shrink-0"
                              style={{
                                backgroundColor: immersiveAccent,
                                boxShadow: `0 0 14px ${immersiveAccentGlow}`,
                              }}
                            />
                            <span className="lg-underline-seg w-4 flex-shrink-0 bg-white/85" />
                            <span className="lg-underline-seg min-w-0 flex-1 bg-white/15" />
                          </span>
                        </div>
                      ) : (
                        <span className="flex items-start gap-3">
                          <span
                            aria-hidden="true"
                            className={cn(
                              'lg-index-pill mt-[0.05em] flex-shrink-0',
                              isPast ? 'text-white/48' : 'text-white/72'
                            )}
                          >
                            {lineNo}
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col items-start">
                            <span
                              className={cn(
                                'inline-block max-w-full whitespace-pre-wrap break-words font-medium leading-[1.5] transition-colors duration-300',
                                isPast
                                  ? 'text-white/44 group-hover:text-white/76'
                                  : 'text-white/78 group-hover:text-white/96'
                              )}
                            >
                              {line.text}
                            </span>
                            {line.translation && (
                              <span
                                title={translationTitle}
                                data-clamp-lines={translationClampAttr}
                                className={cn(
                                  'lyrics-translation mt-0.5 inline-block max-w-full whitespace-pre-wrap break-words font-medium leading-snug text-white/50',
                                  translationClampedClass
                                )}
                                style={{ fontSize: '0.55em' }}
                              >
                                {line.translation}
                              </span>
                            )}
                          </span>
                        </span>
                      )}
                    </div>
                  )
                }

                // 样式4：狂野平面。当前句按 1–3 行折叠并占满舞台；上下文只留极少行且非常小
                if (wildStyle) {
                  const idleSize = Math.max(11, Math.round(lyricFontSize * 0.5))
                  const wildVariant = WILD_HERO_VARIANTS[index % WILD_HERO_VARIANTS.length]
                  const heroLayout = isCurrent
                    ? computeStyle4HeroLayout(
                        line.text,
                        style2Viewport.width,
                        style2Viewport.height
                      )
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
                      onClick={handleLyricClick}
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
                                'lyrics-translation relative z-10 mt-2 block max-w-full whitespace-pre-wrap break-words text-center font-medium leading-snug tracking-normal text-white/72',
                                translationClampedClass
                              )}
                              style={{
                                fontSize: computeLyricTranslationFontSize(
                                  heroSize,
                                  style2Viewport.width,
                                  0.26
                                ),
                              }}
                            >
                              {line.translation}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex max-w-full flex-col items-center gap-0.5">
                          <span
                            className={cn(
                              'inline-block max-w-full whitespace-pre-wrap break-normal font-normal leading-none tracking-[-0.02em] transition-colors duration-300',
                              isPast
                                ? 'text-white/42 group-hover:text-white/72'
                                : 'text-white/56 group-hover:text-white/88'
                            )}
                          >
                            {line.text}
                          </span>
                          {line.translation && (
                            <span
                              title={translationTitle}
                              data-clamp-lines={translationClampAttr}
                              className={cn(
                                'lyrics-translation inline-block max-w-full whitespace-pre-wrap break-words text-center font-normal leading-snug tracking-normal text-white/45',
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

                // 样式2：全屏平面歌词。当前句按字数与可用空间自适应超大字号 + 逐字大小微扰；
                // 为保证滚轮手滚全曲与点击任意行，这里与样式3/4一样全量渲染所有行（不启用 VisibleRange 裁剪），
                // 其余行只弱化颜色突出当前句，并给当前句下方留出呼吸间距
                if (variant === 'windows') {
                  const idleSize = Math.max(14, Math.round(lyricFontSize * 0.72))
                  const flatVariant = FLAT_HERO_VARIANTS[index % FLAT_HERO_VARIANTS.length]
                  const heroSize = isCurrent
                    ? computeStyle2HeroFontSize(
                        line.text,
                        style2Viewport.width,
                        style2Viewport.height
                      )
                    : idleSize

                  return (
                    <div
                      key={`${line.time}-${index}`}
                      data-time={line.time}
                      data-line-index={index}
                      data-playing={isCurrent ? isPlaying : undefined}
                      data-hero-variant={isCurrent ? flatVariant.key : undefined}
                      ref={isCurrent ? currentLineRef : null}
                      onClick={handleLyricClick}
                      data-no-drag
                      className={cn(
                        'relative cursor-pointer group',
                        isCurrent ? 'lyrics-style2-hero-line pt-2 pb-7' : 'px-0 py-2'
                      )}
                      style={{
                        fontSize: heroSize,
                      }}
                    >
                      {isCurrent ? (
                        <div className="relative flex w-full flex-col items-center justify-center">
                          <span
                            className="lyrics-style2-hero relative inline-block max-w-full whitespace-pre-wrap break-words text-center"
                            style={
                              {
                                '--hero-font': flatVariant.font,
                                '--hero-rotate': `${flatVariant.rotate}deg`,
                                '--hero-y': '0px',
                              } as CSSProperties
                            }
                          >
                            <span aria-hidden="true" className="lyrics-style2-hero-backdrop" />
                            {(() => {
                              // 回声层必须套用与主句完全相同的逐字字号，否则未缩小的回声会换行成第二行大描边
                              const chars = Array.from(line.text).map((ch, charIndex) =>
                                /\s/.test(ch) ? (
                                  ch
                                ) : (
                                  <span
                                    key={charIndex}
                                    className="inline-block"
                                    style={{
                                      fontSize: `${getHeroCharScale(ch, charIndex, index)}em`,
                                    }}
                                  >
                                    {ch}
                                  </span>
                                )
                              )
                              return (
                                <>
                                  <span
                                    aria-hidden="true"
                                    className="lyrics-style2-hero-echo absolute inset-0 whitespace-pre-wrap break-words"
                                  >
                                    {chars}
                                  </span>
                                  <span className="lyrics-style2-hero-main relative z-10 block whitespace-pre-wrap break-words">
                                    {chars}
                                  </span>
                                </>
                              )
                            })()}
                          </span>
                          {line.translation && (
                            <span
                              title={translationTitle}
                              data-clamp-lines={translationClampAttr}
                              className={cn(
                                'lyrics-translation relative z-10 mt-2.5 block max-w-full whitespace-pre-wrap break-words text-center font-medium leading-snug tracking-normal text-white/72',
                                translationClampedClass
                              )}
                              style={{
                                fontSize: computeLyricTranslationFontSize(
                                  heroSize,
                                  style2Viewport.width,
                                  0.25
                                ),
                              }}
                            >
                              {line.translation}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex max-w-full flex-col items-center gap-0.5">
                          <span
                            className={cn(
                              'inline-block max-w-full whitespace-pre-wrap break-words font-medium leading-[1.45] transition-colors duration-300',
                              isPast
                                ? 'text-white/44 group-hover:text-white/74'
                                : 'text-white/58 group-hover:text-white/86'
                            )}
                          >
                            {line.text}
                          </span>
                          {line.translation && (
                            <span
                              title={translationTitle}
                              data-clamp-lines={translationClampAttr}
                              className={cn(
                                'lyrics-translation inline-block max-w-full whitespace-pre-wrap break-words text-center font-medium leading-snug tracking-normal text-white/50',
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

                // C1 修复：motion.div 改 div + CSS transition，避免长歌词每个 motion 注册订阅
                // H14 修复：移除 filter: blur，仅保留 opacity 渐变，减少 GPU 合成层
                const lineFontSize = Math.round(
                  lyricFontSize *
                    (isCurrent ? (immersive ? CURRENT_LINE_SCALE : NORMAL_CURRENT_LINE_SCALE) : 1) *
                    (immersive ? 1.14 : 1)
                )
                return (
                  <div
                    key={`${line.time}-${index}`}
                    data-time={line.time}
                    data-line-index={index}
                    ref={isCurrent ? currentLineRef : null}
                    onClick={handleLyricClick}
                    data-no-drag
                    className={cn(
                      'relative mb-1 py-1.5 cursor-pointer group',
                      // 沉浸模式左右留出内边距，当前胶囊 scale 放大后边框不会被视口裁掉；窄窗口收窄
                      immersive ? 'px-3 sm:px-7' : 'px-2'
                    )}
                    style={{
                      fontSize: lineFontSize,
                    }}
                  >
                    {/* 高亮胶囊贴合歌词文字宽度，而不是整行铺满；文字太长时仍会自动换行 */}
                    <span
                      className={cn(
                        'relative inline-block max-w-full whitespace-pre-wrap break-words',
                        immersive
                          ? 'rounded-[24px] px-6 py-3 leading-[1.42]'
                          : 'rounded-[26px] px-6 py-3',
                        // 沉浸模式的颜色由 useSmoothedColor 逐帧插值，CSS 只负责文字与缩放，避免颜色二次滞后
                        immersive
                          ? 'transition-[color,transform] duration-500 ease-[cubic-bezier(0.2,0,0,1)]'
                          : 'transition-[color,transform,background-color] duration-300 ease-[cubic-bezier(0.2,0,0,1)]',
                        immersive
                          ? isCurrent
                            ? 'lg-lyric-capsule text-white font-semibold border scale-[1.06]'
                            : isPast
                              ? 'text-white/[0.42] group-hover:text-white/68 border border-transparent group-hover:border-white/[0.05]'
                              : 'text-white/[0.7] group-hover:text-white/94 group-hover:bg-white/[0.045] border border-transparent'
                          : isCurrent
                            ? 'text-white font-medium scale-105'
                            : isPast
                              ? 'text-zinc-600 group-hover:text-zinc-400'
                              : 'text-zinc-500 group-hover:text-zinc-300 group-hover:bg-white/[0.04]'
                      )}
                      style={
                        immersive && isCurrent
                          ? {
                              backgroundColor: colord(immersiveAccent).alpha(0.16).toRgbString(),
                              backgroundImage: `radial-gradient(120% 150% at 8% 0%, rgba(255,255,255,0.3) 0%, rgba(255,255,255,0.06) 34%, transparent 58%), linear-gradient(135deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.055) 42%, rgba(255,255,255,0.1) 100%)`,
                              borderColor: 'rgba(255,255,255,0.34)',
                              boxShadow: `0 24px 54px -28px rgba(0,0,0,0.72), 0 0 50px -14px ${immersiveAccentGlow}, inset 0 1.5px 0 rgba(255,255,255,0.6), inset 0 -1px 0 rgba(255,255,255,0.14)`,
                              textShadow: `0 2px 20px rgba(0,0,0,0.3), 0 0 30px ${immersiveAccentGlow}`,
                            }
                          : undefined
                      }
                    >
                      <span className="relative z-10 flex flex-col items-center">
                        <span>{line.text}</span>
                        {line.translation && (
                          <span
                            title={translationTitle}
                            data-clamp-lines={translationClampAttr}
                            className={cn(
                              'lyrics-translation mt-1 max-w-full whitespace-pre-wrap break-words text-center font-medium leading-snug tracking-normal',
                              immersive
                                ? isCurrent
                                  ? 'text-white/75'
                                  : isPast
                                    ? 'text-white/35'
                                    : 'text-white/55'
                                : isCurrent
                                  ? 'text-zinc-400'
                                  : 'text-zinc-500/80',
                              translationClampedClass
                            )}
                            style={{
                              fontSize: computeLyricTranslationFontSize(
                                lineFontSize,
                                style2Viewport.width,
                                0.58
                              ),
                            }}
                          >
                            {line.translation}
                          </span>
                        )}
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* 用户手动滚动时显示"回到当前播放"浮动按钮 */}
        <AnimatePresence>
          {isUserScrolling && (
            <motion.button
              type="button"
              data-no-drag
              initial={{ opacity: 0, y: 14, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{
                opacity: 0,
                y: 10,
                scale: 0.96,
                transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
              }}
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              transition={{ duration: 0.34, ease: GRAVITY_EASE }}
              onClick={handleResumeFollow}
              aria-label="回到当前播放"
              className={cn(
                // 不要加 m3-state：它的 position: relative 在样式表后部会覆盖 Tailwind 的 absolute，
                // 导致按钮掉回文档流、在歌词视口下方被 overflow-hidden 裁掉半截
                'absolute z-30 flex items-center gap-1.5 whitespace-nowrap px-4 h-9 text-xs font-semibold rounded-full cursor-pointer hover:brightness-110 active:brightness-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70',
                fxStyle
                  ? 'right-6 bottom-12 lg-glass'
                  : winStyle
                    ? 'right-6 bottom-12 border border-white/15 bg-black/25'
                    : 'shadow-[0_12px_28px_-12px_rgba(0,0,0,0.75)]',
                // 右下角有字号控制组（z-20）；经典版浮动按钮抬到控制组上方并提高层级。
                immersive ? (winStyle ? '' : 'right-8 bottom-28') : 'right-28 bottom-6'
              )}
              style={{
                backgroundColor: immersive ? immersiveAccent : primaryColor,
                color: getOnPrimary(immersive ? immersiveAccent : primaryColor),
              }}
            >
              <ChevronDown size={14} />
              回到当前播放
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

// props 均为稳定引用（refs / 状态数组 / 原始值）或 useMemo 色板，
// memo 阻断 LyricsView 无关重渲染（颜色缓动、hover、滚轮起止）向下传导到整行列表
export default memo(LyricsPane)
