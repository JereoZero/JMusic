import { describe, it, expect, vi } from 'vitest'
import { render } from '../../../test/utils'
import LyricsPane from '../LyricsPane'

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
  it('样式 2（windows）：渲染全部行，hero 跟随 focusLineIndex，可达当前行之外', () => {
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

  it('样式 3（flat-fx）：hero 跟随 focusLineIndex', () => {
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

  it('样式 4（wild）：hero 跟随 focusLineIndex', () => {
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
  it('五种布局都在主歌词行下方渲染 translation', () => {
    const translatedLines = lines.map((line, index) =>
      index === 0 ? { ...line, translation: '翻译第一句' } : line
    )
    for (const variant of ['normal', 'classic', 'windows', 'flat-fx', 'wild'] as const) {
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
})
