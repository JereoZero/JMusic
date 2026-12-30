import {
  memo,
  useLayoutEffect,
  useState,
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
  computeStyle3HeroFontSize,
  estimateLyricUnits,
  FLAT_HERO_VARIANTS,
  getHeroCharScale,
  getLyricTranslationClampLines,
} from '../../utils/lyricsLayout'
import { buildFlatLyricsPalette } from '../../utils/lyricsPalette'
import { WildLyricsLine } from '@lyrics-wild'

/** 全屏歌词当前高亮行相对普通行的放大倍率（保持与原先 30/24 的视觉比例一致） */
const CURRENT_LINE_SCALE = 1.25
/** 正常歌词页当前行相对普通行的放大倍率：与上下歌词接近、只略大一点即可 */
const NORMAL_CURRENT_LINE_SCALE = 1.18

/**
 * 歌词一 P4 行字号：按设计稿 1600×1000 的「普通句 35px / 当前句 43px」随面板宽度等比缩放，
 * 再乘用户字号倍率；单句优先缩小到一行内显示（设计稿是 nowrap 单行），
 * 只有极长句才允许降级换行，避免真实歌词里常见的长英文句把胶囊撑成两三行的大色块。
 */
function computeClassicP4Line(
  text: string,
  isCurrent: boolean,
  viewportWidth: number,
  lyricFontSize: number
) {
  const paneWidth = viewportWidth > 0 ? viewportWidth : 848
  const fontScale = Math.max(0.6, lyricFontSize / 24)
  const desiredIdle = Math.min(36, Math.max(19, paneWidth * 0.0413)) * fontScale
  const desiredCurrent = Math.min(44, Math.max(24, paneWidth * 0.0507)) * fontScale
  const listWidth = paneWidth * 0.888 // 列表左右 5.6% 留白
  const available = Math.max(160, isCurrent ? listWidth - 58 : listWidth - 8)
  const units = estimateLyricUnits(text)
  const fit = available / (Math.max(units, 1) * (isCurrent ? 1.04 : 1.01))
  const desired = isCurrent ? desiredCurrent : desiredIdle
  if (fit < desired * 0.62) {
    return {
      fontSize: Math.max(15, Math.round(Math.min(desired * 0.7, Math.max(18, fit * 1.08)))),
      wrap: true,
    }
  }
  return { fontSize: Math.max(12, Math.round(Math.min(desired, fit))), wrap: false }
}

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
  /** 无时间轴歌词的纯文本行，仅静态展示 */
  unsyncedLyrics?: string[]
  /** 歌词读取/解析失败的可见原因；无则显示默认空状态 */
  lyricNotice?: string | null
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
  unsyncedLyrics = [],
  lyricNotice,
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
  // P4 行字号按右侧歌词面板实际宽度缩放：全屏切入时 useLyricsScroll 的视口宽度可能尚未回填，
  // 这里直接量歌词容器宽度兜底，避免在 1200 宽窗口仍按 1600 设计的 848px 面板出 35px 字号而横向溢出。
  const [classicPaneWidth, setClassicPaneWidth] = useState(0)
  useLayoutEffect(() => {
    if (variant !== 'classic') return
    const el = lyricsContainerRef.current
    if (!el) return
    const update = () => {
      const width = el.clientWidth
      if (width > 0) setClassicPaneWidth((prev) => (prev === width ? prev : width))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    if (typeof observer.observe !== 'function') return
    observer.observe(el)
    return () => observer.disconnect()
  }, [variant, lyricsContainerRef, lyricLines.length, isLoading])
  const classicViewportWidth =
    classicPaneWidth ||
    style2Viewport.width ||
    (typeof window !== 'undefined' ? Math.max(320, Math.round(window.innerWidth * 0.51)) : 848)
  // 逐帧颜色由 LyricsView 根节点的 CSS 变量驱动，让本组件的 props 在颜色过渡期间保持稳定，
  // memo 才能真正阻断整棵歌词行列表重渲染；props 里的颜色仅作为变量缺失时的回退值。
  const accent = `var(--lyrics-accent, ${immersiveAccent})`
  const accentGlow = `var(--lyrics-accent-glow, ${immersiveAccentGlow})`
  const accentText = `var(--lyrics-accent-text, ${immersiveAccentText})`
  const accent09 = `var(--lyrics-accent-09, ${colord(immersiveAccent).alpha(0.09).toRgbString()})`
  const accent16 = `var(--lyrics-accent-16, ${colord(immersiveAccent).alpha(0.16).toRgbString()})`
  const accent24 = `var(--lyrics-accent-24, ${colord(immersiveAccent).alpha(0.24).toRgbString()})`
  const panel18 = `var(--lyrics-panel-18, ${colord(flatPalette.panel).alpha(0.18).toRgbString()})`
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
            ? 'lyrics-immersive-panel lg-glass rounded-[36px] overflow-hidden'
            : 'py-8 z-10'
      )}
      style={
        winStyle
          ? fxStyle
            ? {
                backgroundColor: panel18,
                backgroundImage: `radial-gradient(110% 100% at 0% 0%, ${accent09} 0%, transparent 52%), linear-gradient(180deg, rgba(255,255,255,0.065) 0%, rgba(255,255,255,0.024) 100%)`,
                borderColor: accent24,
                boxShadow: `inset 0 1px 0 rgba(255,255,255,0.62), inset 0 -1px 0 rgba(255,255,255,0.08), 0 28px 64px -30px rgba(0,0,0,0.5), 0 0 56px -40px ${accentGlow}`,
              }
            : undefined
          : immersive
            ? {
                // 歌词一 P4 玻璃面板（对齐设计稿 bg-a .lyrics-pane）：
                // 深色半透明底压住后方光场，顶部左侧微亮边，让歌词和当前胶囊成为主角
                backgroundColor: 'transparent',
                backgroundImage:
                  'radial-gradient(90% 70% at 92% 0%, rgba(114,223,242,0.055) 0%, transparent 56%), radial-gradient(70% 65% at 0% 100%, rgba(255,191,160,0.055) 0%, transparent 52%), linear-gradient(180deg, rgba(9,15,23,0.38) 0%, rgba(6,10,16,0.23) 100%)',
                borderColor: 'rgba(255,255,255,0.14)',
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.44), inset 0 -1px 0 rgba(255,255,255,0.06), 0 30px 72px -32px rgba(0,0,0,0.52)',
              }
            : undefined
      }
      onContextMenu={handleLyricsContextMenu}
      data-context-hint
      data-lyrics-pane={variant}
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
                ? variant === 'classic'
                  ? 'px-0'
                  : 'px-4 sm:px-[4.5vw]'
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
                    ? variant === 'classic'
                      ? 'lyrics-immersive-fade lyrics-p4-fade'
                      : 'lyrics-immersive-fade'
                    : 'lyrics-normal-fade'
          )}
        >
          {isLoading && lyricLines.length === 0 && unsyncedLyrics.length === 0 ? (
            <div className="flex items-center justify-center h-full">
              <div className={cn('flex items-center gap-2', !immersive && 'text-zinc-600')}>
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
          ) : lyricLines.length === 0 && unsyncedLyrics.length > 0 ? (
            <div
              data-lyrics-unsynced=""
              data-no-drag
              className={cn(
                'h-full overflow-y-auto overscroll-contain',
                immersive ? 'px-4 py-16 sm:px-10' : 'px-4 py-12 sm:px-8'
              )}
              onWheel={(e) => e.stopPropagation()}
            >
              <div className="mx-auto flex max-w-3xl flex-col items-center gap-2.5 text-center">
                <p
                  className={cn(
                    'mb-3 text-[11px] tracking-wide',
                    immersive ? 'text-white/50' : 'text-zinc-500'
                  )}
                >
                  无时间轴歌词 · 静态显示
                </p>
                <div
                  className={cn(
                    'flex flex-col items-center gap-2.5',
                    immersive ? 'text-white/80' : 'text-zinc-600'
                  )}
                  style={{ fontSize: lyricFontSize }}
                >
                  {unsyncedLyrics.map((line, index) => (
                    <p
                      key={`${index}-${line}`}
                      className="max-w-full whitespace-pre-wrap break-words leading-[1.6]"
                    >
                      {line}
                    </p>
                  ))}
                </div>
              </div>
            </div>
          ) : lyricLines.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full px-4 text-center">
              <p className={cn('text-sm', !immersive && 'text-zinc-600')}>
                {lyricNotice ? '歌词暂无法显示' : '暂无歌词'}
              </p>
              <p
                className={cn(
                  'mt-2 max-w-md text-xs',
                  immersive ? 'text-white/50' : 'text-zinc-700'
                )}
              >
                {lyricNotice || '可将 .lrc 歌词文件放在歌曲同目录或 JlocalData/lyrics 下'}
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
                      ? variant === 'classic'
                        ? 'lyrics-p4-list py-24 text-center'
                        : 'py-24 text-center'
                      : 'py-32 text-center'
              }
            >
              {lyricLines.map((line, index) => {
                const isCurrent = index === heroIndex
                const isPast = index < heroIndex
                const translationClampLines = line.translation
                  ? getLyricTranslationClampLines(
                      line.translation,
                      variant === 'classic' ? classicViewportWidth : style2Viewport.width,
                      isCurrent ? 'hero' : 'idle'
                    )
                  : 0
                const translationClampedClass =
                  translationClampLines > 0 ? 'lyrics-translation-clamped' : undefined
                const translationClampAttr = translationClampLines || undefined
                const translationTitle = translationClampLines > 0 ? line.translation : undefined

                // 歌词一 P4：对齐设计稿的歌词排版——普通句 35/当前句 43 随面板缩放、
                // 单行 nowrap 优先自动缩放收进面板，当前句是轻玻璃胶囊（不整体放大），
                // 不再沿用旧版大圆角 + 大内边距 + 自动换行的通用沉浸行。
                if (variant === 'classic') {
                  const { fontSize, wrap } = computeClassicP4Line(
                    line.text,
                    isCurrent,
                    classicViewportWidth,
                    lyricFontSize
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
                        'lyrics-p4-line',
                        isCurrent ? 'is-current' : isPast ? 'is-past' : 'is-future'
                      )}
                      style={{ fontSize }}
                    >
                      <span
                        className={cn(
                          'lyrics-p4-line-inner',
                          isCurrent && 'lg-lyric-capsule is-current',
                          wrap && 'is-wrap'
                        )}
                      >
                        <span className="lyrics-p4-line-text">{line.text}</span>
                        {line.translation && (
                          <span
                            title={translationTitle}
                            data-clamp-lines={translationClampAttr}
                            className={cn(
                              'lyrics-translation lyrics-p4-line-trans',
                              translationClampedClass
                            )}
                            style={{
                              fontSize: Math.max(
                                isCurrent ? 12 : 11,
                                Math.round(fontSize * (isCurrent ? 0.32 : 0.42))
                              ),
                            }}
                          >
                            {line.translation}
                          </span>
                        )}
                      </span>
                    </div>
                  )
                }

                // 样式2（flat-fx）：平面特效，正在播放的歌词是绝对核心；下方保留 7 句上下文填满舞台空白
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
                              background: `radial-gradient(ellipse at center, ${accentGlow}, transparent 72%)`,
                            }}
                          />
                          <span className="lg-hero-label relative mb-3 inline-flex items-center gap-2.5 rounded-full px-3 py-1.5 text-[10px] font-black tracking-[0.24em] text-white/75">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 shrink-0 rounded-full border border-white/50"
                              style={{
                                backgroundColor: accent,
                                boxShadow: `0 0 12px ${accentGlow}, inset 0 1px 1px rgba(255,255,255,0.8)`,
                              }}
                            />
                            <span style={{ color: accentText }}>NOW SINGING</span>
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
                                'lyrics-translation relative z-10 mt-3 block max-w-full whitespace-pre-wrap break-words text-center font-medium leading-snug tracking-normal',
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
                              className="lg-underline-seg w-14 shrink-0"
                              style={{
                                backgroundColor: accent,
                                boxShadow: `0 0 14px ${accentGlow}`,
                              }}
                            />
                            <span className="lg-underline-seg w-4 shrink-0" />
                            <span className="lg-underline-seg min-w-0 flex-1" />
                          </span>
                        </div>
                      ) : (
                        <span className="flex items-start gap-3">
                          <span aria-hidden="true" className="lg-index-pill mt-[0.05em] shrink-0">
                            {lineNo}
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col items-start">
                            <span className="inline-block max-w-full whitespace-pre-wrap break-words font-medium leading-[1.5] transition-colors duration-300">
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

                // 样式4：狂野平面。当前句按 1–3 行折叠并占满舞台；上下文只留极少行且非常小（仅 Pro 构建）
                if (wildStyle) {
                  return (
                    <WildLyricsLine
                      key={`${line.time}-${index}`}
                      line={line}
                      index={index}
                      heroIndex={heroIndex}
                      isCurrent={isCurrent}
                      isPlaying={isPlaying}
                      lyricFontSize={lyricFontSize}
                      viewport={style2Viewport}
                      currentLineRef={currentLineRef}
                      onLyricClick={handleLyricClick}
                      translationClampLines={translationClampLines}
                      translationClampedClass={translationClampedClass}
                      translationClampAttr={translationClampAttr}
                      translationTitle={translationTitle}
                    />
                  )
                }

                // 样式3（Windows 适配版）：全屏平面歌词。当前句按字数与可用空间自适应超大字号 + 逐字大小微扰；
                // 为保证滚轮手滚全曲与点击任意行，这里与样式2/4一样全量渲染所有行（不启用 VisibleRange 裁剪），
                // 其余行只弱化颜色突出当前句，并给当前句下方留出呼吸间距
                if (variant === 'windows') {
                  const idleSize = Math.max(14, Math.round(lyricFontSize * 0.72))
                  const flatVariant = FLAT_HERO_VARIANTS[index % FLAT_HERO_VARIANTS.length]
                  const heroSize = isCurrent
                    ? computeStyle3HeroFontSize(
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
                                'lyrics-translation relative z-10 mt-2.5 block max-w-full whitespace-pre-wrap break-words text-center font-medium leading-snug tracking-normal',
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
                          <span className="inline-block max-w-full whitespace-pre-wrap break-words font-medium leading-[1.45] transition-colors duration-300">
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
                            ? 'lg-lyric-capsule text-white font-semibold border scale-[1.05]'
                            : isPast
                              ? 'text-white/[0.42] border border-transparent group-hover:border-white/[0.05]'
                              : 'text-white/[0.7] group-hover:bg-white/[0.045] border border-transparent'
                          : isCurrent
                            ? 'text-white font-medium scale-105'
                            : isPast
                              ? 'text-zinc-600 group-hover:text-zinc-400'
                              : 'text-zinc-500 group-hover:text-zinc-300 group-hover:bg-white/[0.04]'
                      )}
                      style={
                        immersive && isCurrent
                          ? {
                              backgroundColor: accent16,
                              backgroundImage:
                                'linear-gradient(180deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.035) 48%, rgba(255,255,255,0.06) 100%)',
                              borderColor: 'rgba(255,255,255,0.2)',
                              boxShadow: `0 12px 30px -24px rgba(0,0,0,0.55), 0 0 22px -16px ${accentGlow}, inset 0 1px 0 rgba(255,255,255,0.26)`,
                              textShadow: `0 1px 10px rgba(0,0,0,0.2), 0 0 18px ${accentGlow}`,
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
                                  : undefined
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
              transition={{ duration: 0.34, ease: GRAVITY_EASE }}
              onClick={handleResumeFollow}
              aria-label="回到当前播放"
              className={cn(
                // 不要加 m3-state：它的 position: relative 在样式表后部会覆盖 Tailwind 的 absolute，
                // 导致按钮掉回文档流、在歌词视口下方被 overflow-hidden 裁掉半截。
                // Framer Motion 用 transform 负责进场/退场，悬停与按压缩放交给独立 scale 属性的 Dock。
                'dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] absolute z-30 flex items-center gap-1.5 whitespace-nowrap px-4 h-9 text-xs font-semibold rounded-full cursor-pointer hover:brightness-110 active:brightness-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70',
                fxStyle
                  ? 'lg-glass'
                  : winStyle
                    ? 'border bg-black/25'
                    : 'shadow-[0_12px_28px_-12px_rgba(0,0,0,0.75)]',
                winStyle || (fxStyle && !immersive)
                  ? 'right-6 bottom-12'
                  : immersive
                    ? 'right-8 bottom-28'
                    : 'right-28 bottom-6'
              )}
              style={{
                backgroundColor: immersive ? accent : primaryColor,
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
