import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '../../../test/utils'
import LyricsPane from '../LyricsPane'
import { parseLrc } from '../../../utils/lyricsParser'
import { IS_PRO_EDITION } from '../../../config/edition'

const lines = Array.from({ length: 20 }, (_, i) => ({
  time: i * 1000,
  text: `第 ${i + 1} 句歌词`,
}))

function baseProps(overrides: Record<string, unknown> = {}) {
  return {
    lyricsContainerRef: { current: null },
    contentRef: { current: null },
    currentLineRef: { current: null },
    lineIndex: 0,
    focusLineIndex: 0,
    lyricLines: lines,
    lyricsFading: false,
    isLoading: false,
    isUserScrolling: false,
    isPlaying: true,
    lyricFontSize: 24,
    style2Viewport: { width: 1200, height: 720 },
    flatPalette: {
      canvas: '#111111',
      panel: '#222222',
      band: '#333333',
      dock: '#444444',
      overlay: '#555555',
    },
    immersiveAccent: '#4aa3b8',
    immersiveAccentGlow: '#4aa3b8',
    immersiveAccentText: '#ffffff',
    primaryColor: '#4aa3b8',
    onContextMenu: vi.fn(),
    onWheel: vi.fn(),
    onMouseEnter: vi.fn(),
    onMouseLeave: vi.fn(),
    onLyricClick: vi.fn(),
    onResumeFollow: vi.fn(),
    ...overrides,
  }
}

function heroRow(selector: string): HTMLElement | null {
  const hero = document.querySelector(selector)
  return hero?.closest('[data-line-index]') as HTMLElement | null
}

describe('LyricsPane 浏览焦点行（样式 2/3/4）', () => {
  it('样式 3（windows）：渲染全部行，hero 跟随 focusLineIndex，可达当前行之外', () => {
    const { rerender } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'windows', focusLineIndex: 0 })} />
    )

    expect(document.querySelectorAll('[data-line-index]')).toHaveLength(20)
    expect(heroRow('.lyrics-style2-hero-line')?.dataset.lineIndex).toBe('0')

    // 滚轮浏览 / 点击锁定到第 15 行：hero 迁移到第 15 行，第 0 行回到普通行
    rerender(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'windows', focusLineIndex: 15 })} />
    )
    expect(heroRow('.lyrics-style2-hero-line')?.dataset.lineIndex).toBe('15')
    expect(heroRow('.lyrics-style2-hero-line')?.closest('[data-line-index]')).not.toBeNull()
    const firstRow = document.querySelector('[data-line-index="0"]') as HTMLElement
    expect(firstRow.querySelector('.lyrics-style2-hero-line')).toBeNull()
  })

  it('样式 3（windows）单字当前句按 6 字宽封顶，不会撑成半屏高', () => {
    render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'windows',
          lyricLines: [{ time: 0, text: 'Wu' }],
          style2Viewport: { width: 1657, height: 997 },
        })}
      />
    )
    const hero = document.querySelector('[data-line-index="0"]') as HTMLElement
    expect(hero).toHaveClass('lyrics-style2-hero-line')
    const heroSize = Number.parseFloat(hero.style.fontSize)
    expect(heroSize).toBeGreaterThanOrEqual(48)
    expect(heroSize).toBeLessThanOrEqual(260)
  })

  it('样式 2（flat-fx）：hero 跟随 focusLineIndex', () => {
    const { rerender } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'flat-fx', focusLineIndex: 3 })} />
    )
    expect(heroRow('.lyrics-fx-hero-line')?.dataset.lineIndex).toBe('3')

    rerender(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'flat-fx', focusLineIndex: 12 })} />
    )
    expect(heroRow('.lyrics-fx-hero-line')?.dataset.lineIndex).toBe('12')
  })

  it.runIf(IS_PRO_EDITION)('样式 4（wild）：hero 跟随 focusLineIndex', () => {
    const { rerender } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'wild', focusLineIndex: 0 })} />
    )
    expect(heroRow('.lyrics-wild-hero-line')?.dataset.lineIndex).toBe('0')

    rerender(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'wild', focusLineIndex: 9 })} />
    )
    expect(heroRow('.lyrics-wild-hero-line')?.dataset.lineIndex).toBe('9')
  })

  it('主界面（normal）：hero 始终绑定播放行，focusLineIndex 被忽略', () => {
    const { rerender } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'normal', lineIndex: 0, focusLineIndex: 0 })} />
    )
    const row0 = document.querySelector('[data-line-index="0"]') as HTMLElement
    expect(row0.querySelector('.scale-105')).toBeTruthy()

    rerender(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'normal', lineIndex: 0, focusLineIndex: 15 })} />
    )
    // 焦点行被忽略：高亮仍在播放行 0，第 15 行未被高亮
    expect(row0.querySelector('.scale-105')).toBeTruthy()
    expect(document.querySelector('[data-line-index="15"]')?.querySelector('.scale-105')).toBeNull()
  })

  it('样式 1（classic）：hero 始终绑定播放行，focusLineIndex 被忽略', () => {
    const { rerender } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'classic', lineIndex: 0, focusLineIndex: 0 })} />
    )
    expect(heroRow('.lg-lyric-capsule')?.dataset.lineIndex).toBe('0')

    rerender(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'classic', lineIndex: 0, focusLineIndex: 15 })} />
    )
    expect(heroRow('.lg-lyric-capsule')?.dataset.lineIndex).toBe('0')
  })
})

describe('LyricsPane 歌词不被鼠标位置隐藏（#257）', () => {
  it('鼠标不在歌词区时，距离当前行很远的歌词也保持完整不透明度', () => {
    const { rerender } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'windows', focusLineIndex: 10 })} />
    )
    const farBefore = document.querySelector('[data-line-index="0"]') as HTMLElement
    const farAfter = document.querySelector('[data-line-index="19"]') as HTMLElement
    expect(farBefore.style.opacity).toBe('')
    expect(farAfter.style.opacity).toBe('')

    // 主界面 / 沉浸样式同样不应出现按距离隐藏
    rerender(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'classic', lineIndex: 10 })} />
    )
    expect((document.querySelector('[data-line-index="0"]') as HTMLElement).style.opacity).toBe('')
    expect((document.querySelector('[data-line-index="19"]') as HTMLElement).style.opacity).toBe('')
  })
})

describe('LyricsPane 翻译行渲染（#199）', () => {
  it('各构建支持的所有布局都在主歌词行下方渲染 translation', () => {
    const translatedLines = lines.map((line, index) =>
      index === 0 ? { ...line, translation: '翻译第一句' } : line
    )
    const variants = IS_PRO_EDITION
      ? (['normal', 'classic', 'windows', 'flat-fx', 'wild'] as const)
      : (['normal', 'classic', 'windows', 'flat-fx'] as const)
    for (const variant of variants) {
      const { unmount } = render(
        // @ts-expect-error refs 类型在 jsdom 下为 null 即可
        <LyricsPane
          {...baseProps({ variant, lyricLines: translatedLines, lineIndex: 0, focusLineIndex: 0 })}
        />
      )
      const row = document.querySelector('[data-line-index="0"]') as HTMLElement
      expect(row.textContent).toContain('翻译第一句')
      expect(row.textContent).toContain('第 1 句歌词')
      unmount()
    }
  })

  it('外挂翻译文件解析出的多行译文在同一时间戳下完整渲染', () => {
    const parsed = parseLrc(
      '[00:01.000]Hello world\n[00:02.000]Second line',
      '[00:01.000]你好世界\n[00:01.000]こんにちは世界'
    )
    render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({ variant: 'windows', lyricLines: parsed, lineIndex: 0, focusLineIndex: 0 })}
      />
    )
    const row = document.querySelector('[data-line-index="0"]') as HTMLElement
    expect(row.textContent).toContain('Hello world')
    expect(row.textContent).toContain('你好世界\nこんにちは世界')
    expect(row.querySelectorAll('.lyrics-translation')).toHaveLength(1)
  })
})

describe('LyricsPane 空状态与解析提示', () => {
  it('无歌词且无提示时显示默认空状态', () => {
    const { getByText } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'normal', lyricLines: [] })} />
    )
    expect(getByText('暂无歌词')).toBeTruthy()
    expect(getByText(/JlocalData\/lyrics/)).toBeTruthy()
  })

  it('有 lyricNotice 时显示具体原因而不是默认空状态文案', () => {
    const notice = '已读取歌词，但未找到带时间轴的歌词行（可能无时间轴或格式不支持）'
    const { getByText, queryByText } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'windows', lyricLines: [], lyricNotice: notice })} />
    )
    expect(getByText('歌词暂无法显示')).toBeTruthy()
    expect(getByText(notice)).toBeTruthy()
    expect(queryByText('暂无歌词')).toBeNull()
  })

  it('无时间轴歌词显示静态文本列表而不是空状态', () => {
    const { getByText, queryByText } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'normal',
          lyricLines: [],
          unsyncedLyrics: ['第一行纯文本', '第二行纯文本'],
        })}
      />
    )
    expect(document.querySelector('[data-lyrics-unsynced]')).not.toBeNull()
    expect(getByText('第一行纯文本')).toBeTruthy()
    expect(getByText('第二行纯文本')).toBeTruthy()
    expect(getByText('无时间轴歌词 · 静态显示')).toBeTruthy()
    expect(queryByText('暂无歌词')).toBeNull()
  })
})

describe('LyricsPane 长歌词渲染范围（S3-13）', () => {
  it('样式 2/3/4（当前构建支持的部分）对 150 行长歌词仍全量渲染', () => {
    const longLines = Array.from({ length: 150 }, (_, i) => ({
      time: i * 1000,
      text: `第 ${i + 1} 句长歌词`,
    }))
    const heroSelectors: Record<'windows' | 'flat-fx' | 'wild', string> = {
      windows: '.lyrics-style2-hero-line',
      'flat-fx': '.lyrics-fx-hero-line',
      wild: '.lyrics-wild-hero-line',
    }
    const variants = IS_PRO_EDITION
      ? (['windows', 'flat-fx', 'wild'] as const)
      : (['windows', 'flat-fx'] as const)
    for (const variant of variants) {
      const { unmount } = render(
        // @ts-expect-error refs 类型在 jsdom 下为 null 即可
        <LyricsPane
          {...baseProps({
            variant,
            lyricLines: longLines,
            lineIndex: 0,
            focusLineIndex: 0,
            style2Viewport: { width: 480, height: 720 },
          })}
        />
      )
      expect(document.querySelectorAll('[data-line-index]')).toHaveLength(150)
      expect(heroRow(heroSelectors[variant])?.dataset.lineIndex).toBe('0')
      unmount()
    }

    // 焦点切到远处第 121 行：仍全量渲染且 hero 正确切换，不因焦点窗口被裁掉
    const { rerender, unmount } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'windows',
          lyricLines: longLines,
          lineIndex: 0,
          focusLineIndex: 120,
        })}
      />
    )
    expect(document.querySelectorAll('[data-line-index]')).toHaveLength(150)
    expect(heroRow('.lyrics-style2-hero-line')?.dataset.lineIndex).toBe('120')
    rerender(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'flat-fx',
          lyricLines: longLines,
          lineIndex: 0,
          focusLineIndex: 120,
        })}
      />
    )
    expect(document.querySelectorAll('[data-line-index]')).toHaveLength(150)
    expect(heroRow('.lyrics-fx-hero-line')?.dataset.lineIndex).toBe('120')
    unmount()
  })

  it.runIf(IS_PRO_EDITION)('样式 4 对 150 行长歌词全量渲染，远处行成为 hero 仍可达', () => {
    const longLines = Array.from({ length: 150 }, (_, i) => ({
      time: i * 1000,
      text: `第 ${i + 1} 句长歌词`,
    }))
    const { unmount } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'wild',
          lyricLines: longLines,
          lineIndex: 0,
          focusLineIndex: 120,
        })}
      />
    )
    expect(document.querySelectorAll('[data-line-index]')).toHaveLength(150)
    expect(heroRow('.lyrics-wild-hero-line')?.dataset.lineIndex).toBe('120')
    unmount()
  })
})

describe('LyricsPane 四套沉浸布局翻译行窄窗/超长文本策略（S3-06）', () => {
  const LONG_HERO_TRANSLATION =
    'This is a very long translation line that should be clamped to three lines on narrow windows without breaking the hero lyric layout even when it contains an unbroken token https://example.com/a-very-long-unbroken-translation-token'
  const LONG_IDLE_TRANSLATION =
    '这是一段很长的上下文翻译行，用于验证窄窗口下最多显示两行并在超出时截断，完整文本仍保留在悬停提示中'
  const translatedLines = lines.map((line, index) =>
    index === 0
      ? { ...line, translation: LONG_HERO_TRANSLATION }
      : index === 1
        ? { ...line, translation: LONG_IDLE_TRANSLATION }
        : line
  )

  it('各构建支持的沉浸布局在 360px 窄窗口：翻译行应用断词类、主行截断 3 行、上下文截断 2 行并保留 title 全文', () => {
    const variants = IS_PRO_EDITION
      ? (['classic', 'windows', 'flat-fx', 'wild'] as const)
      : (['classic', 'windows', 'flat-fx'] as const)
    for (const variant of variants) {
      const { unmount } = render(
        // @ts-expect-error refs 类型在 jsdom 下为 null 即可
        <LyricsPane
          {...baseProps({
            variant,
            lyricLines: translatedLines,
            lineIndex: 0,
            focusLineIndex: 0,
            style2Viewport: { width: 360, height: 640 },
          })}
        />
      )
      const heroRowEl = document.querySelector('[data-line-index="0"]') as HTMLElement
      const heroTranslation = Array.from(heroRowEl.querySelectorAll('span')).find(
        (span) => span.textContent === LONG_HERO_TRANSLATION
      ) as HTMLElement
      expect(heroTranslation).toBeTruthy()
      expect(heroTranslation).toHaveClass('lyrics-translation', 'lyrics-translation-clamped')
      expect(heroTranslation).toHaveAttribute('data-clamp-lines', '3')
      expect(heroTranslation).toHaveAttribute('title', LONG_HERO_TRANSLATION)
      expect(heroTranslation.style.fontSize).toBe('12px')

      const idleRowEl = document.querySelector('[data-line-index="1"]') as HTMLElement
      const idleTranslation = Array.from(idleRowEl.querySelectorAll('span')).find(
        (span) => span.textContent === LONG_IDLE_TRANSLATION
      ) as HTMLElement
      expect(idleTranslation).toBeTruthy()
      expect(idleTranslation).toHaveClass('lyrics-translation', 'lyrics-translation-clamped')
      expect(idleTranslation).toHaveAttribute('data-clamp-lines', '2')
      expect(idleTranslation).toHaveAttribute('title', LONG_IDLE_TRANSLATION)
      unmount()
    }
  })

  it('宽窗口 + 短翻译不截断且保留完整换行；宽窗口超长/多行翻译仍按 3 行截断', () => {
    const multiLineShort = '第一行翻译\n第二行翻译\n第三行翻译'
    const multiLineLong = '第一行翻译\n第二行翻译\n第三行翻译\n第四行翻译'
    const wideLines = lines.map((line, index) => {
      if (index === 0) return { ...line, translation: multiLineShort }
      if (index === 1) return { ...line, translation: multiLineLong }
      return line
    })
    const { rerender } = render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'windows',
          lyricLines: wideLines,
          lineIndex: 0,
          focusLineIndex: 0,
          style2Viewport: { width: 1200, height: 720 },
        })}
      />
    )
    const heroTranslation = Array.from(
      (document.querySelector('[data-line-index="0"]') as HTMLElement).querySelectorAll('span')
    ).find((span) => span.textContent === multiLineShort) as HTMLElement
    expect(heroTranslation).toHaveClass('lyrics-translation')
    expect(heroTranslation).not.toHaveClass('lyrics-translation-clamped')
    expect(heroTranslation).not.toHaveAttribute('data-clamp-lines')
    expect(heroTranslation).not.toHaveAttribute('title')

    const idleTranslation = Array.from(
      (document.querySelector('[data-line-index="1"]') as HTMLElement).querySelectorAll('span')
    ).find((span) => span.textContent === multiLineLong) as HTMLElement
    expect(idleTranslation).toHaveClass('lyrics-translation', 'lyrics-translation-clamped')
    expect(idleTranslation).toHaveAttribute('data-clamp-lines', '2')
    expect(idleTranslation).toHaveAttribute('title', multiLineLong)

    // 宽窗口下的主句翻译字号不超过 28px
    const heroFontSize = Number.parseFloat(heroTranslation.style.fontSize)
    expect(heroFontSize).toBeGreaterThan(12)
    expect(heroFontSize).toBeLessThanOrEqual(28)

    rerender(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'flat-fx',
          lyricLines: wideLines,
          lineIndex: 0,
          focusLineIndex: 0,
          style2Viewport: { width: 1200, height: 720 },
        })}
      />
    )
    expect(
      Array.from(
        (document.querySelector('[data-line-index="0"]') as HTMLElement).querySelectorAll('span')
      ).some(
        (span) =>
          span.textContent === multiLineShort &&
          span.classList.contains('lyrics-translation') &&
          !span.classList.contains('lyrics-translation-clamped')
      )
    ).toBe(true)
  })
})

describe('LyricsPane 逐帧颜色 CSS 变量通道（S2-15）', () => {
  it('经典沉浸面板使用设计稿深色玻璃，当前句胶囊由 CSS 变量驱动', () => {
    render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane {...baseProps({ variant: 'classic', lineIndex: 0, focusLineIndex: 0 })} />
    )
    const capsule = document.querySelector('.lg-lyric-capsule') as HTMLElement
    expect(capsule).not.toBeNull()
    expect(capsule).toHaveClass('lyrics-p4-line-inner', 'is-current')
    // 胶囊材质走 common.css 中的 var(--lyrics-accent) / var(--lyrics-accent-glow)，不在行内写死颜色
    expect(capsule.getAttribute('style')).toBeNull()

    const panel = document.querySelector('.lyrics-immersive-panel') as HTMLElement
    expect(panel).not.toBeNull()
    expect(panel.style.backgroundImage).toContain('rgba(9, 15, 23, 0.38)')
    expect(panel.style.borderColor).toContain('rgba(255, 255, 255, 0.14)')
    expect(panel.style.boxShadow).toContain('rgba(255, 255, 255, 0.44)')
  })

  it('经典 P4 长句按右侧面板宽度自动收进面板，极长句才降级换行', () => {
    const longLines = [
      { time: 0, text: "Ugh, you're a monster" },
      { time: 1, text: "Ugh, you're a monster" },
      { time: 2, text: "I can swallow a bottle of alcohol and I'll feel like Godzilla" },
      {
        time: 3,
        text: "If they sleepin' on me, the hoes better get insomnia, ADHD, hydroxycut",
      },
    ]
    render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'classic',
          lyricLines: longLines,
          lineIndex: 0,
          focusLineIndex: 0,
          style2Viewport: { width: 612, height: 690 },
        })}
      />
    )
    const shortLine = document.querySelector('[data-line-index="1"]') as HTMLElement
    const longLine = document.querySelector('[data-line-index="2"]') as HTMLElement
    const extremeLine = document.querySelector('[data-line-index="3"]') as HTMLElement
    // 1200 宽窗口的右侧面板约 612px：普通句约 25px，长句单行缩到 18px
    expect(shortLine.style.fontSize).toBe('25px')
    expect(parseFloat(longLine.style.fontSize)).toBeLessThan(parseFloat(shortLine.style.fontSize))
    expect(longLine.querySelector('.lyrics-p4-line-inner')).not.toHaveClass('is-wrap')
    // 单行最小字号仍放不下时才允许换行，避免 Godzilla 这类长英文句横向溢出
    expect(extremeLine.querySelector('.lyrics-p4-line-inner')).toHaveClass('is-wrap')
  })

  it('平面特效面板与小节线使用 CSS 变量', () => {
    render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'flat-fx',
          lineIndex: 0,
          focusLineIndex: 0,
          style2Viewport: { width: 1200, height: 720 },
        })}
      />
    )
    const panel = document.querySelector('.lyrics-liquid-fx') as HTMLElement
    expect(panel).not.toBeNull()
    expect(panel.style.backgroundColor).toContain('var(--lyrics-panel-18')
    expect(panel.style.backgroundImage).toContain('var(--lyrics-accent-09')
    expect(panel.style.borderColor).toContain('var(--lyrics-accent-24')
    expect(panel.style.boxShadow).toContain('var(--lyrics-accent-glow')
  })
})

describe('LyricsPane 回到当前播放浮动按钮', () => {
  it('悬停/按压缩放统一走 Dock，点击仍触发恢复跟随', () => {
    const onResumeFollow = vi.fn()
    render(
      // @ts-expect-error refs 类型在 jsdom 下为 null 即可
      <LyricsPane
        {...baseProps({
          variant: 'classic',
          lyricLines: lines,
          lineIndex: 0,
          focusLineIndex: 0,
          isUserScrolling: true,
          onResumeFollow,
        })}
      />
    )

    const button = screen.getByRole('button', { name: '回到当前播放' })
    expect(button).toHaveClass(
      'dock-hover-scale',
      '[--dock-hover-scale:1.04]',
      '[--dock-press-scale:0.96]',
      'absolute',
      'z-30'
    )
    expect(button).not.toHaveClass('m3-state')
    fireEvent.click(button)
    expect(onResumeFollow).toHaveBeenCalledTimes(1)
  })
})
