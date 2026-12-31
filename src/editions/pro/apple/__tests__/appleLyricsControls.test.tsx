import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '../../../../test/utils'
import { buildFlatLyricsPalette } from '../../../../utils/lyricsPalette'
import { usePlayerStore } from '../../../../stores/playerStore'
import type { LyricsAppleImmersiveProps } from '../../../lyricsAppleTypes'
import AppleTokenLyrics from '../AppleTokenLyrics'

function createProps(
  overrides: Partial<LyricsAppleImmersiveProps> = {}
): LyricsAppleImmersiveProps {
  return {
    styleNumber: 7,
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

describe('样式 7 Token 点亮 共用播控区', () => {
  it('播控顺序为 模式 / 上一首 / 播放 / 下一首 / 喜欢，模式循环与点赞回调可用', () => {
    const onCyclePlayMode = vi.fn()
    const onToggleLike = vi.fn()
    const props = createProps({
      styleNumber: 7,
      onCyclePlayMode,
      onToggleLike,
    })
    render(<AppleTokenLyrics {...props} />)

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
      <AppleTokenLyrics
        {...createProps({
          styleNumber: 7,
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

  it('底部工具按钮：样式 7 保留并写一次性微弹标记', () => {
    render(
      <AppleTokenLyrics
        {...createProps({
          styleNumber: 7,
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
      <AppleTokenLyrics
        {...createProps({
          styleNumber: 7,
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
      styleNumber: 7,
      onCoverClick,
    })
    render(<AppleTokenLyrics {...props} />)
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
      <AppleTokenLyrics
        {...createProps({
          styleNumber: 7,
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
      <AppleTokenLyrics
        {...createProps({
          styleNumber: 7,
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
        <AppleTokenLyrics
          {...createProps({
            styleNumber: 7,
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
