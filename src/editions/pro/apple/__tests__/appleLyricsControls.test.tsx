import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '../../../../test/utils'
import { buildFlatLyricsPalette } from '../../../../utils/lyricsPalette'
import { usePlayerStore } from '../../../../stores/playerStore'
import type { LyricsAppleImmersiveProps } from '../../../lyricsAppleTypes'
import AppleCssLyrics from '../AppleCssLyrics'
import AppleTokenLyrics from '../AppleTokenLyrics'

function createProps(
  overrides: Partial<LyricsAppleImmersiveProps> = {}
): LyricsAppleImmersiveProps {
  return {
    styleNumber: 6,
    palette: buildFlatLyricsPalette('#181818', '#7fb4ff'),
    accent: '#7fb4ff',
    styleVars: {},
    coverSrc: null,
    title: '测试歌曲',
    album: '测试专辑',
    albumRaw: '测试专辑',
    artist: '测试歌手',
    artistNames: ['测试歌手'],
    isPlaying: false,
    duration: 180,
    leaving: false,
    closing: false,
    lyricLines: [{ time: 0, text: '第一句歌词' }],
    lineIndex: 0,
    lyricOffsetMs: 0,
    isLoading: false,
    lyricsFading: false,
    lyricFontSize: 34,
    onExit: vi.fn(),
    onCoverClick: vi.fn(),
    onOpenAlbum: vi.fn(),
    onOpenArtist: vi.fn(),
    onPrev: vi.fn(),
    onNext: vi.fn(),
    playMode: 'list',
    onCyclePlayMode: vi.fn(),
    isLiked: false,
    onToggleLike: vi.fn(),
    onSeek: vi.fn(),
    controls: null,
    actions: null,
    fontMenuPortal: null,
    ...overrides,
  }
}

describe.each([
  ['样式 6 CSS 扫光', AppleCssLyrics, 6],
  ['样式 7 Token 点亮', AppleTokenLyrics, 7],
] as const)('%s 共用播控区', (_name, Component, styleNumber) => {
  it('播控顺序为 模式 / 上一首 / 播放 / 下一首 / 喜欢，模式循环与点赞回调可用', () => {
    const onCyclePlayMode = vi.fn()
    const onToggleLike = vi.fn()
    const props = createProps({
      styleNumber: styleNumber as LyricsAppleImmersiveProps['styleNumber'],
      onCyclePlayMode,
      onToggleLike,
    })
    render(<Component {...props} />)

    const transport = document.querySelector('.lyrics-apple-transport') as HTMLElement
    expect(transport).not.toBeNull()
    const buttons = Array.from(transport.querySelectorAll('button'))
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      '顺序播放',
      '上一首',
      '继续播放',
      '下一首',
      '添加到喜欢',
    ])

    for (const skip of Array.from(transport.querySelectorAll('.lyrics-apple-skip'))) {
      const layers = Array.from(skip.querySelectorAll('.lyrics-apple-skip-layer'))
      expect(layers).toHaveLength(2)
      for (const layer of layers) {
        expect(layer.querySelectorAll('path')).toHaveLength(2)
      }
    }

    const modeBtn = screen.getByRole('button', { name: '顺序播放' })
    const likeBtn = screen.getByRole('button', { name: '添加到喜欢' })
    const playBtn = transport.querySelector('.lyrics-apple-play') as HTMLElement
    // 播控键统一挂 Dock 缩放过渡，不被组件自身的 transition 覆盖 scale
    expect(modeBtn).toHaveClass(
      'lyrics-apple-transport-aux',
      'lyrics-apple-mode',
      'dock-hover-scale'
    )
    expect(likeBtn).toHaveClass(
      'lyrics-apple-transport-aux',
      'lyrics-apple-like',
      'dock-hover-scale'
    )
    expect(playBtn).toHaveClass('lyrics-apple-play', 'dock-hover-scale')
    for (const skip of Array.from(transport.querySelectorAll('.lyrics-apple-skip'))) {
      expect(skip).toHaveClass('dock-hover-scale')
    }
    fireEvent.click(modeBtn)
    expect(onCyclePlayMode).toHaveBeenCalledTimes(1)
    expect(modeBtn).toHaveAttribute('data-apple-pop', '1')
    fireEvent.click(likeBtn)
    expect(onToggleLike).toHaveBeenCalledTimes(1)
    expect(likeBtn).toHaveAttribute('data-apple-pop', '1')
  })

  it('右上角退出键点击后写一次性弹跳标记，与播放键共用 420ms 回弹节奏', () => {
    render(
      <Component
        {...createProps({
          styleNumber: styleNumber as LyricsAppleImmersiveProps['styleNumber'],
          topControls: (
            <button type="button" className="lyrics-apple-exit" aria-label="退出全屏歌词">
              退出
            </button>
          ),
        })}
      />
    )
    const exitBtn = screen.getByRole('button', { name: '退出全屏歌词' })
    fireEvent.click(exitBtn)
    expect(exitBtn).toHaveAttribute('data-apple-pop', '1')
  })

  it('底部工具按钮：60 系列（样式 6）不渲染进度条下方工具区，70 系列（样式 7）保留并写一次性微弹标记', () => {
    render(
      <Component
        {...createProps({
          styleNumber: styleNumber as LyricsAppleImmersiveProps['styleNumber'],
          actions: (
            <button type="button" aria-label="隐藏歌词">
              隐藏
            </button>
          ),
          controls: (
            <button type="button" aria-label="放大歌词">
              放大
            </button>
          ),
        })}
      />
    )
    if (styleNumber === 6) {
      expect(document.querySelector('.lyrics-apple-utility')).toBeNull()
      expect(screen.queryByRole('button', { name: '隐藏歌词' })).toBeNull()
      expect(screen.queryByRole('button', { name: '放大歌词' })).toBeNull()
      return
    }
    const hideBtn = screen.getByRole('button', { name: '隐藏歌词' })
    const fontBtn = screen.getByRole('button', { name: '放大歌词' })
    fireEvent.click(hideBtn)
    fireEvent.click(fontBtn)
    expect(hideBtn).toHaveAttribute('data-apple-pop', '1')
    expect(fontBtn).toHaveAttribute('data-apple-pop', '1')
  })

  it('上一首 / 下一首点击只给被点击按钮写对应方向滚动标记并调用回调', () => {
    const onPrev = vi.fn()
    const onNext = vi.fn()
    render(
      <Component
        {...createProps({
          styleNumber: styleNumber as LyricsAppleImmersiveProps['styleNumber'],
          onPrev,
          onNext,
        })}
      />
    )
    const root = document.querySelector('.lyrics-apple-root') as HTMLElement
    const prevBtn = screen.getByRole('button', { name: '上一首' })
    const nextBtn = screen.getByRole('button', { name: '下一首' })

    fireEvent.click(prevBtn)
    expect(onPrev).toHaveBeenCalledTimes(1)
    expect(prevBtn).toHaveAttribute('data-skip-direction', 'prev')
    expect(prevBtn).toHaveAttribute('data-skip-flash', 'a')
    expect(nextBtn).not.toHaveAttribute('data-skip-flash')
    expect(root).not.toHaveAttribute('data-skip-flash')

    fireEvent.click(nextBtn)
    expect(onNext).toHaveBeenCalledTimes(1)
    expect(nextBtn).toHaveAttribute('data-skip-direction', 'next')
    expect(nextBtn).toHaveAttribute('data-skip-flash', 'b')
    expect(prevBtn).not.toHaveAttribute('data-skip-flash')
    expect(root).not.toHaveAttribute('data-skip-direction')
  })

  it('点击播放键与封面都会触发回调并交替驱动弹动标记，播放图标使用形变字形而非旧 SVG', () => {
    const onCoverClick = vi.fn()
    const props = createProps({
      styleNumber: styleNumber as LyricsAppleImmersiveProps['styleNumber'],
      onCoverClick,
    })
    render(<Component {...props} />)
    const root = document.querySelector('.lyrics-apple-root') as HTMLElement
    const playBtn = root.querySelector('.lyrics-apple-play') as HTMLElement
    const coverBtn = root.querySelector('.lyrics-apple-cover') as HTMLElement

    expect(playBtn.querySelector('.lyrics-apple-play-glyph')).toBeInTheDocument()
    expect(playBtn.querySelector('svg')).toBeNull()

    fireEvent.click(playBtn)
    expect(onCoverClick).toHaveBeenCalledTimes(1)
    expect(root).toHaveAttribute('data-play-flash', 'a')
    expect(root).toHaveAttribute('data-play-action', 'play')

    fireEvent.click(coverBtn)
    expect(onCoverClick).toHaveBeenCalledTimes(2)
    expect(root).toHaveAttribute('data-play-flash', 'b')
    expect(root).toHaveAttribute('data-play-action', 'play')
  })

  it('暂停态点击播放键标记 play（封面放大），播放态点击标记 pause（封面缩小）', () => {
    const { unmount } = render(
      <Component
        {...createProps({
          styleNumber: styleNumber as LyricsAppleImmersiveProps['styleNumber'],
          isPlaying: false,
        })}
      />
    )
    let root = document.querySelector('.lyrics-apple-root') as HTMLElement
    expect(root).toHaveAttribute('data-lyrics-playing', 'false')
    fireEvent.click(root.querySelector('.lyrics-apple-play') as HTMLElement)
    expect(root).toHaveAttribute('data-play-action', 'play')
    unmount()

    render(
      <Component
        {...createProps({
          styleNumber: styleNumber as LyricsAppleImmersiveProps['styleNumber'],
          isPlaying: true,
        })}
      />
    )
    root = document.querySelector('.lyrics-apple-root') as HTMLElement
    fireEvent.click(root.querySelector('.lyrics-apple-play') as HTMLElement)
    expect(root).toHaveAttribute('data-play-action', 'pause')
  })

  it('4 种播放模式共用纯白图标，喜欢态加大加粗并使用鲜亮主题色', () => {
    for (const [mode, label] of [
      ['list', '顺序播放'],
      ['loop', '单曲循环'],
      ['shuffle', '随机播放'],
      ['hot', '随机热播'],
    ] as const) {
      const { unmount } = render(
        <Component
          {...createProps({
            styleNumber: styleNumber as LyricsAppleImmersiveProps['styleNumber'],
            playMode: mode,
            isLiked: true,
          })}
        />
      )
      const modeButton = screen.getByRole('button', { name: label })
      expect(modeButton.style.color).toBe('')
      expect(modeButton.querySelector(`[data-mode-icon='${mode}']`)).toBeInTheDocument()
      const likeButton = screen.getByRole('button', { name: '取消喜欢' })
      expect(likeButton).toHaveAttribute('aria-pressed', 'true')
      expect(likeButton.style.color).not.toBe('')
      expect(likeButton.style.color).not.toBe('#7fb4ff')
      const heart = likeButton.querySelector('svg')
      expect(heart).toHaveAttribute('width', '22')
      expect(heart).toHaveAttribute('stroke-width', '2.4')
      unmount()
    }
  })
})

describe('样式 6 逐字放大原型', () => {
  it('当前句按字词拆成 span，底层与扫光层节点数量一致，非当前句保持整段文本', () => {
    render(
      <AppleCssLyrics
        {...createProps({
          styleNumber: 6,
          lyricLines: [
            { time: 0, text: '一二三四' },
            { time: 4000, text: '下一句' },
          ],
          lineIndex: 0,
        })}
      />
    )

    const baseTokens = document.querySelectorAll(
      '.lyrics-apple-line.is-active .lyrics-apple-line-text-base .lyrics-apple-token'
    )
    const sweepTokens = document.querySelectorAll(
      '.lyrics-apple-line.is-active .lyrics-apple-line-text-sweep .lyrics-apple-token'
    )
    expect(baseTokens).toHaveLength(4)
    expect(sweepTokens).toHaveLength(4)
    expect(
      Array.from(baseTokens)
        .map((el) => el.textContent)
        .join('')
    ).toBe('一二三四')
    expect(baseTokens[3]).not.toHaveAttribute('data-apple-token-emphasis')
    const inactiveBase = document.querySelectorAll(
      '.lyrics-apple-line:not(.is-active) .lyrics-apple-line-text-base .lyrics-apple-token'
    )
    expect(inactiveBase).toHaveLength(0)
  })

  it('样式 6 默认即 62B6 定稿变体，与 6-2 等历史变体共用逐字 DOM，根节点标记区分当前档位', () => {
    const { unmount } = render(
      <AppleCssLyrics
        {...createProps({
          styleNumber: 6,
          lyricLines: [{ time: 0, text: '一二三四' }],
          lineIndex: 0,
        })}
      />
    )
    expect(document.querySelector('[data-lyrics-style="apple-css"]')).toBeInTheDocument()
    expect(document.querySelector('[data-apple-css-variant="6-1-2b6"]')).toBeInTheDocument()
    unmount()

    render(
      <AppleCssLyrics
        {...createProps({
          styleNumber: 6,
          appleCssVariant: '6-2',
          lyricLines: [{ time: 0, text: '一二三四' }],
          lineIndex: 0,
        })}
      />
    )
    expect(document.querySelector('[data-lyrics-style="apple-css-2"]')).toBeInTheDocument()
    expect(document.querySelector('[data-apple-css-variant="6-2"]')).toBeInTheDocument()
    expect(
      document.querySelectorAll('.lyrics-apple-line.is-active [data-apple-token]')
    ).toHaveLength(8)
    expect(document.querySelectorAll('.lyrics-apple-line-text-sweep')).toHaveLength(1)
  })

  it('样式 6 定稿（62B6）：当前行字形只做 3D 后仰扶正与纵向 scaleY 微涌，不含横向 skew / 位移', () => {
    usePlayerStore.setState({ currentTime: 0.5, isPlaying: false })
    try {
      render(
        <AppleCssLyrics
          {...createProps({
            styleNumber: 6,
            lyricLines: [
              { time: 0, text: '一二三四' },
              { time: 10_000, text: '下一句' },
            ],
            lineIndex: 0,
          })}
        />
      )
      expect(document.querySelector('[data-lyrics-style="apple-css"]')).toBeInTheDocument()
      expect(document.querySelector('[data-apple-css-variant="6-1-2b6"]')).toBeInTheDocument()
      const glyphs = Array.from(
        document.querySelectorAll<HTMLElement>(
          '.lyrics-apple-line.is-active .lyrics-apple-line-text-base .lyrics-apple-glyph'
        )
      )
      expect(glyphs).toHaveLength(4)
      expect(glyphs[0].style.transform).toContain('perspective(900px) rotateX(')
      expect(glyphs[0].style.transform).not.toContain('skewX(')
      expect(glyphs[0].style.transform).not.toContain('translate3d')
      expect(glyphs[0].style.transform).not.toContain('translateX')
      // 尚未扫到的末字保持 6.8° 后仰、scaleY 为 1（transform 省略 scale）
      expect(glyphs[3].style.transform).toContain('rotateX(6.8deg)')
      expect(glyphs[3].style.transform).not.toContain('scale(')
      // 至少一个正在过光的字处于纵向微涌（scaleY 1.000–1.008 的轻微上涌）
      const scales = glyphs
        .map((glyph) => glyph.style.transform.match(/scale\([^,]+,\s*([\d.]+)\)/))
        .filter((match): match is RegExpMatchArray => Boolean(match))
        .map((match) => Number(match[1]))
      expect(scales.some((value) => value > 1.0005 && value <= 1.0085)).toBe(true)
    } finally {
      usePlayerStore.setState({ currentTime: 0, isPlaying: false })
    }
  })

  it('暂停时切换 样式 6 定稿 / 6-2 历史变体以及同一句内 seek 都会立即重算当前句逐字状态', () => {
    usePlayerStore.setState({ currentTime: 0.5, isPlaying: false })
    try {
      const baseProps = createProps({
        styleNumber: 6,
        lyricLines: [
          { time: 0, text: '一二三四' },
          { time: 4000, text: '下一句' },
        ],
        lineIndex: 0,
      })
      const { rerender } = render(<AppleCssLyrics {...baseProps} />)
      const baseToken = document.querySelector(
        '.lyrics-apple-line.is-active .lyrics-apple-line-text-base .lyrics-apple-glyph'
      ) as HTMLElement
      const sweepToken = document.querySelector(
        '.lyrics-apple-line.is-active .lyrics-apple-line-text-sweep .lyrics-apple-glyph'
      ) as HTMLElement
      const transform61 = baseToken.style.transform
      expect(transform61).not.toBe('')

      rerender(<AppleCssLyrics {...baseProps} appleCssVariant="6-2" />)
      const transform62 = baseToken.style.transform
      expect(transform62).not.toBe(transform61)
      expect(sweepToken.style.transform).toBe(transform62)

      act(() => {
        usePlayerStore.setState({ currentTime: 2.8, isPlaying: false })
      })
      expect(baseToken.style.transform).not.toBe(transform62)
    } finally {
      usePlayerStore.setState({ currentTime: 0, isPlaying: false })
    }
  })

  it('6-1-1 当前行逐字带平面斜切并随扫光扶正，根节点与样式标识区分', () => {
    usePlayerStore.setState({ currentTime: 0.5, isPlaying: false })
    try {
      render(
        <AppleCssLyrics
          {...createProps({
            styleNumber: 6,
            appleCssVariant: '6-1-1',
            lyricLines: [
              { time: 0, text: '一二三四' },
              { time: 10_000, text: '下一句' },
            ],
            lineIndex: 0,
          })}
        />
      )
      expect(document.querySelector('[data-lyrics-style="apple-css-611"]')).toBeInTheDocument()
      expect(document.querySelector('[data-apple-css-variant="6-1-1"]')).toBeInTheDocument()
      const glyphs = Array.from(
        document.querySelectorAll<HTMLElement>(
          '.lyrics-apple-line.is-active .lyrics-apple-line-text-base .lyrics-apple-glyph'
        )
      )
      expect(glyphs).toHaveLength(4)
      expect(glyphs[0].style.transform).toContain('skewX(')
      // 最后几个字尚未被光扫到：保持降低后的起始倾斜，不产生上浮/拉伸
      expect(glyphs[3].style.transform).toContain('skewX(')
      expect(glyphs[3].style.transform).not.toContain('translate3d')
      expect(glyphs[3].style.transform).not.toContain('scale(')
    } finally {
      usePlayerStore.setState({ currentTime: 0, isPlaying: false })
    }
  })

  it('6-1-2 当前行逐字带轻 3D 后仰扶正', () => {
    usePlayerStore.setState({ currentTime: 0.5, isPlaying: false })
    try {
      render(
        <AppleCssLyrics
          {...createProps({
            styleNumber: 6,
            appleCssVariant: '6-1-2',
            lyricLines: [{ time: 0, text: '一二三四' }],
            lineIndex: 0,
          })}
        />
      )
      expect(document.querySelector('[data-lyrics-style="apple-css-612"]')).toBeInTheDocument()
      expect(document.querySelector('[data-apple-css-variant="6-1-2"]')).toBeInTheDocument()
      const glyph = document.querySelector<HTMLElement>(
        '.lyrics-apple-line.is-active .lyrics-apple-line-text-base .lyrics-apple-glyph'
      )
      expect(glyph?.style.transform).toContain('perspective(900px) rotateX(')
      expect(glyph?.style.transform).not.toContain('skewX(')
    } finally {
      usePlayerStore.setState({ currentTime: 0, isPlaying: false })
    }
  })

  it('6-2 clean 档字体端正：当前行保留逐字扫光节点，但不写任何逐字形变与辉光', () => {
    usePlayerStore.setState({ currentTime: 0.5, isPlaying: false })
    try {
      render(
        <AppleCssLyrics
          {...createProps({
            styleNumber: 6,
            appleCssVariant: '6-2-clean',
            lyricLines: [{ time: 0, text: '一二三四' }],
            lineIndex: 0,
          })}
        />
      )
      expect(document.querySelector('[data-lyrics-style="apple-css-2"]')).toBeInTheDocument()
      expect(document.querySelector('[data-apple-css-variant="6-2-clean"]')).toBeInTheDocument()
      expect(
        document.querySelectorAll('.lyrics-apple-line.is-active .lyrics-apple-line-text-sweep')
      ).toHaveLength(1)
      const glyphs = Array.from(
        document.querySelectorAll<HTMLElement>('.lyrics-apple-line.is-active .lyrics-apple-glyph')
      )
      expect(glyphs).toHaveLength(8)
      for (const glyph of glyphs) {
        expect(glyph.style.transform).toBe('')
        expect(glyph.style.textShadow).toBe('')
      }
    } finally {
      usePlayerStore.setState({ currentTime: 0, isPlaying: false })
    }
  })

  it('样式 7 整行两档：7-1 写宽羽化扫光变量，7-2 写整行进度变量且不再按词拆分', () => {
    usePlayerStore.setState({ currentTime: 0.5, isPlaying: false })
    try {
      const { unmount } = render(
        <AppleTokenLyrics
          {...createProps({
            styleNumber: 7,
            appleTokenVariant: '7-1',
            lyricLines: [{ time: 0, text: '一二三四' }],
            lineIndex: 0,
          })}
        />
      )
      expect(document.querySelector('[data-lyrics-style="apple-token-71"]')).toBeInTheDocument()
      const line71 = document.querySelector<HTMLElement>('.lyrics-apple-token-line-71')
      expect(line71).not.toBeNull()
      expect(
        parseFloat(line71?.style.getPropertyValue('--apple-token-sweep') ?? '')
      ).toBeGreaterThan(-12)
      expect(document.querySelectorAll('.lyrics-apple-token-line-71-sweep')).toHaveLength(1)
      unmount()

      render(
        <AppleTokenLyrics
          {...createProps({
            styleNumber: 7,
            appleTokenVariant: '7-2',
            lyricLines: [{ time: 0, text: '一二三四' }],
            lineIndex: 0,
          })}
        />
      )
      expect(document.querySelector('[data-lyrics-style="apple-token-72"]')).toBeInTheDocument()
      const line72 = document.querySelector<HTMLElement>('.lyrics-apple-token-line-72')
      expect(line72).not.toBeNull()
      const progress = parseFloat(line72?.style.getPropertyValue('--apple-token-progress') ?? 'NaN')
      expect(progress).toBeGreaterThan(0)
      expect(progress).toBeLessThanOrEqual(1)
      expect(document.querySelectorAll('[data-apple-token]')).toHaveLength(1)
    } finally {
      usePlayerStore.setState({ currentTime: 0, isPlaying: false })
    }
  })
})
