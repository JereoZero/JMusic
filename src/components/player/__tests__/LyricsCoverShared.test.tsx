import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import LyricsCoverArt from '../lyrics/LyricsCoverArt'
import LyricsCoverHoverBadge from '../lyrics/LyricsCoverHoverBadge'
import LyricsNormalLayout from '../LyricsNormalLayout'
import LyricsClassicImmersive from '../LyricsClassicImmersive'
import LyricsWindowsImmersive from '../LyricsWindowsImmersive'

const palette = {
  canvas: '#111111',
  panel: '#222222',
  band: '#333333',
  dock: '#444444',
  overlay: 'rgba(0, 0, 0, 0.6)',
}

const songMeta = {
  title: '测试歌曲',
  album: '测试专辑',
  albumRaw: '测试专辑',
  artist: '测试歌手',
  artistNames: ['测试歌手'],
}

const sharedLayoutProps = {
  coverSrc: 'COVER_A' as string | null,
  ...songMeta,
  isPlaying: true,
  duration: 180,
  leaving: false,
  closing: false,
  onExit: vi.fn(),
  onCoverClick: vi.fn(),
  onOpenAlbum: vi.fn(),
  onOpenArtist: () => vi.fn(),
  onPrev: vi.fn(),
  onNext: vi.fn(),
  onSeek: vi.fn(),
  lyricsPane: <div data-testid="pane">歌词</div>,
  controls: null,
  fontMenuPortal: null,
}

describe('LyricsCoverArt / LyricsCoverHoverBadge 共享组件', () => {
  it('有封面渲染 CrossfadeImage 并透传 alt/class，无封面回退占位图标', () => {
    const { rerender, container } = render(
      <LyricsCoverArt
        coverSrc="COVER_A"
        title="歌曲标题"
        imageClassName="cover-img"
        placeholderIconClassName="placeholder-icon"
      />
    )
    const img = document.querySelector('[data-lyrics-cover-art="image"]') as HTMLImageElement
    expect(img).toBeInTheDocument()
    expect(img.tagName).toBe('IMG')
    expect(img).toHaveAttribute('alt', '歌曲标题')
    expect(img).toHaveAttribute('draggable', 'false')
    expect(img).toHaveClass('cover-img')

    rerender(
      <LyricsCoverArt
        coverSrc={null}
        title="歌曲标题"
        placeholderIconClassName="placeholder-icon"
      />
    )
    expect(document.querySelector('[data-lyrics-cover-art="image"]')).toBeNull()
    const placeholder = container.querySelector(
      '[data-lyrics-cover-art="placeholder"]'
    ) as HTMLElement
    expect(placeholder).toBeInTheDocument()
    const svg = placeholder.querySelector('svg') as SVGElement
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveClass('placeholder-icon')
  })

  it('播放中显示暂停徽章、暂停中显示播放徽章，支持布局自定义遮罩样式/类名', () => {
    const { rerender } = render(<LyricsCoverHoverBadge isPaused={false} iconSize={24} />)
    let badge = document.querySelector('[data-lyrics-cover-badge]') as HTMLElement
    expect(badge).toHaveAttribute('data-lyrics-cover-badge', 'pause')
    expect(badge).toHaveAttribute('aria-hidden', 'true')
    expect(badge).toHaveClass('bg-black/25', 'group-hover:opacity-100')
    expect(badge.querySelector('span')).toHaveClass('h-14', 'w-14')
    expect(badge.querySelector('svg')).toHaveAttribute('width', '24')

    rerender(
      <LyricsCoverHoverBadge
        isPaused
        iconSize={20}
        overlayClassName="custom-overlay"
        overlayStyle={{ backgroundColor: 'rgba(1, 2, 3, 0.4)' }}
        badgeClassName="custom-badge"
      />
    )
    badge = document.querySelector('[data-lyrics-cover-badge]') as HTMLElement
    expect(badge).toHaveAttribute('data-lyrics-cover-badge', 'play')
    expect(badge).toHaveClass('custom-overlay')
    expect(badge.style.backgroundColor).toBe('rgba(1, 2, 3, 0.4)')
    const inner = badge.querySelector('span') as HTMLElement
    expect(inner).toHaveClass('custom-badge')
    const svg = badge.querySelector('svg') as SVGElement
    expect(svg).toHaveAttribute('width', '20')
    expect(svg).toHaveClass('ml-0.5')
  })
})

describe('Classic / Windows / Normal 大封面复用共享组件与样式回归（S3-03）', () => {
  it('普通歌词页：大封面与悬停徽章复用共享组件，点击仍切换播放且占位样式保持', () => {
    const onCoverClick = vi.fn()
    const base = {
      rootClassName: 'root',
      bgColor: '#000000',
      usesThemeBackground: false,
      backgroundKind: 'plane' as const,
      backgroundMode: 'plane-1' as const,
      accent: '#4aa3b8',
      onContextMenu: vi.fn(),
      onEnterImmersive: vi.fn(),
      onOpenAlbum: vi.fn(),
      onOpenArtist: () => vi.fn(),
      primaryColor: '#4aa3b8',
      lyricsPane: <div data-testid="pane">歌词</div>,
      fontSizeControls: null,
      fontMenuPortal: null,
      ...songMeta,
    }
    const { rerender } = render(
      <LyricsNormalLayout
        {...base}
        isPaused={false}
        coverSrc="COVER_A"
        onCoverClick={onCoverClick}
      />
    )
    expect(document.querySelectorAll('[data-lyrics-cover-art="image"]')).toHaveLength(1)
    const badge = document.querySelector('[data-lyrics-cover-badge]') as HTMLElement
    expect(badge).toHaveAttribute('data-lyrics-cover-badge', 'pause')
    expect(badge.querySelector('span')).toHaveClass('w-12', 'h-12', 'backdrop-blur-sm')
    expect(badge.querySelector('svg')).toHaveAttribute('width', '22')
    const coverBtn = screen.getByRole('button', { name: '暂停' })
    expect(coverBtn).toContainElement(badge)
    fireEvent.click(coverBtn)
    expect(onCoverClick).toHaveBeenCalledTimes(1)

    rerender(<LyricsNormalLayout {...base} isPaused coverSrc={null} onCoverClick={onCoverClick} />)
    expect(document.querySelectorAll('[data-lyrics-cover-art="placeholder"]')).toHaveLength(1)
    expect(document.querySelector('[data-lyrics-cover-art="placeholder"] svg')).toHaveClass(
      'w-20',
      'h-20',
      'text-zinc-700'
    )
    const pausedBadge = document.querySelector('[data-lyrics-cover-badge]') as HTMLElement
    expect(pausedBadge).toHaveAttribute('data-lyrics-cover-badge', 'play')
    expect(pausedBadge.querySelector('span')).toHaveClass('w-12', 'h-12', 'backdrop-blur-sm')
  })

  it('经典沉浸：大封面与默认徽章复用共享组件，封面/徽章样式保持', () => {
    const onCoverClick = vi.fn()
    const props = {
      ...sharedLayoutProps,
      onCoverClick,
      accent: '#4aa3b8',
      accentGlow: '#4aa3b8',
      accentSoft: '#4aa3b8',
      playBg: '#4aa3b8',
      styleVars: {},
      bgColor: '#111111',
      isPaused: false,
      actions: null,
      topControls: null,
    }
    const { rerender } = render(<LyricsClassicImmersive {...props} />)
    const coverBtn = screen.getByRole('button', { name: '暂停' })
    // 大封面舞台内部复用共享封面与徽章；底栏小封面同样复用 LyricsCoverArt
    expect(coverBtn.querySelectorAll('[data-lyrics-cover-art="image"]')).toHaveLength(1)
    expect(coverBtn.querySelector('[data-lyrics-cover-art="image"]')).toHaveClass(
      'absolute',
      'inset-0',
      'h-full',
      'w-full',
      'object-cover'
    )
    const badge = coverBtn.querySelector('[data-lyrics-cover-badge]') as HTMLElement
    expect(badge).toHaveAttribute('data-lyrics-cover-badge', 'pause')
    expect(badge).toHaveClass('bg-black/25', 'group-hover:opacity-100')
    expect(badge.querySelector('span')).toHaveClass(
      'h-14',
      'w-14',
      'border-white/15',
      'backdrop-blur-md'
    )
    expect(badge.querySelector('svg')).toHaveAttribute('width', '24')
    fireEvent.click(coverBtn)
    expect(onCoverClick).toHaveBeenCalledTimes(1)

    rerender(<LyricsClassicImmersive {...props} isPaused coverSrc={null} />)
    const pausedCoverBtn = screen.getByRole('button', { name: '播放' })
    expect(pausedCoverBtn.querySelector('[data-lyrics-cover-art="placeholder"] svg')).toHaveClass(
      'w-20',
      'h-20',
      'text-white/20'
    )
    expect(pausedCoverBtn.querySelector('[data-lyrics-cover-badge]')).toHaveAttribute(
      'data-lyrics-cover-badge',
      'play'
    )
  })

  it.each(['flat', 'fx'] as const)(
    'Windows 沉浸（%s）：大封面与按专辑色染底的徽章复用共享组件，样式保持',
    (variant) => {
      const onCoverClick = vi.fn()
      const props = {
        ...sharedLayoutProps,
        variant,
        onCoverClick,
        palette,
        accent: '#4aa3b8',
        styleVars: {},
        isPaused: false,
        actions: null,
        styleSwitcher: null,
        topControls: null,
      }
      const { rerender } = render(<LyricsWindowsImmersive {...props} />)
      const coverBtn = screen.getByRole('button', { name: '暂停' })
      expect(coverBtn.querySelectorAll('[data-lyrics-cover-art="image"]')).toHaveLength(1)
      expect(coverBtn.querySelector('[data-lyrics-cover-art="image"]')).toHaveClass(
        'absolute',
        'inset-0',
        'h-full',
        'w-full',
        'object-cover'
      )
      const badge = coverBtn.querySelector('[data-lyrics-cover-badge]') as HTMLElement
      expect(badge).toHaveAttribute('data-lyrics-cover-badge', 'pause')
      expect(badge).toHaveClass('duration-200', 'group-hover:opacity-100')
      expect(badge.style.backgroundColor).not.toBe('')
      const inner = badge.querySelector('span') as HTMLElement
      expect(inner).toHaveClass('lg-glass', 'h-12', 'w-12')
      expect(badge.querySelector('svg')).toHaveAttribute('width', '20')
      fireEvent.click(coverBtn)
      expect(onCoverClick).toHaveBeenCalledTimes(1)

      rerender(<LyricsWindowsImmersive {...props} isPlaying={false} coverSrc={null} />)
      const pausedCoverBtn = screen.getByRole('button', { name: '播放' })
      expect(pausedCoverBtn.querySelector('[data-lyrics-cover-art="placeholder"] svg')).toHaveClass(
        'h-16',
        'w-16',
        'text-white/20'
      )
      expect(pausedCoverBtn.querySelector('[data-lyrics-cover-badge]')).toHaveAttribute(
        'data-lyrics-cover-badge',
        'play'
      )
    }
  )
})
