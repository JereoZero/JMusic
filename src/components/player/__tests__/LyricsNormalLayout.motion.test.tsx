import { describe, it, expect, vi } from 'vitest'
import { render } from '../../../test/utils'
import LyricsNormalLayout from '../LyricsNormalLayout'

const baseProps = {
  rootClassName: 'lyrics-root',
  bgColor: '#101014',
  usesThemeBackground: false,
  backgroundKind: 'plane' as const,
  backgroundMode: 'plane-1' as const,
  accent: '#4da3ff',
  onContextMenu: vi.fn(),
  onEnterImmersive: vi.fn(),
  onCoverClick: vi.fn(),
  onOpenAlbum: vi.fn(),
  onOpenArtist: () => vi.fn(),
  isPaused: false,
  coverSrc: null,
  title: '测试歌曲',
  album: '测试专辑',
  albumRaw: '测试专辑',
  artist: '测试歌手',
  artistNames: ['测试歌手'],
  primaryColor: '#4da3ff',
  lyricsPane: <div>lyrics</div>,
  fontSizeControls: <div>font</div>,
  fontMenuPortal: null,
}

function renderLayout(isPaused: boolean) {
  return render(<LyricsNormalLayout {...baseProps} isPaused={isPaused} />)
}

describe('普通歌词页大封面与暂停指示条惯性动效', () => {
  it('播放 / 暂停切换时封面缩放使用弹簧缓动（过冲后回落），不是无过冲的普通缓出', () => {
    const { container } = renderLayout(true)
    const cover = container.querySelector('[data-lyrics-normal-cover]') as HTMLElement
    expect(cover).toBeInTheDocument()
    expect(cover.style.transition).toContain('transform 400ms cubic-bezier(0.26, 1.4, 0.36, 1)')
    expect(cover.style.transform).toContain('scale(')
    expect(cover.style.transform).not.toContain('scale(1)')
  })

  it('暂停指示条显隐与缩放大封面共用弹簧缓动', () => {
    const { container, unmount } = renderLayout(true)
    const bar = container.querySelector('[data-lyrics-pause-indicator]') as HTMLElement
    expect(bar).toBeInTheDocument()
    expect(bar.style.opacity).toBe('1')
    expect(bar.style.transform).toBe('scaleX(1)')
    expect(bar.style.transition).toContain('transform 480ms var(--md-ease-spring)')
    unmount()

    const playing = renderLayout(false)
    const hiddenBar = playing.container.querySelector(
      '[data-lyrics-pause-indicator]'
    ) as HTMLElement
    expect(hiddenBar.style.opacity).toBe('0')
    expect(hiddenBar.style.transform).toBe('scaleX(0.2)')
  })
})
