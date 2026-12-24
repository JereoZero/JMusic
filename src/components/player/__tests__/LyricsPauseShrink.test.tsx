import { describe, it, expect, vi } from 'vitest'
import { render } from '../../../test/utils'
import LyricsFlatImmersive, { type LyricsFlatImmersiveProps } from '../LyricsFlatImmersive'
import LyricsWildImmersive from '../LyricsWildImmersive'

const palette = {
  canvas: '#111111',
  panel: '#222222',
  band: '#333333',
  dock: '#444444',
  overlay: 'rgba(0, 0, 0, 0.6)',
}

const baseProps: LyricsFlatImmersiveProps = {
  palette,
  accent: '#4aa3b8',
  styleVars: {},
  coverSrc: null,
  title: '测试歌曲',
  album: '测试专辑',
  albumRaw: '测试专辑',
  artist: '测试歌手',
  artistNames: ['测试歌手'],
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

describe('歌词样式 3 / 4 暂停缩小', () => {
  it('样式 3 播放时铺满，暂停时缩小 20%', () => {
    const { rerender } = render(<LyricsFlatImmersive {...baseProps} isPlaying />)
    const wrap = document.querySelector('.lyrics-pause-scale') as HTMLElement
    expect(wrap).toBeInTheDocument()
    expect(wrap).not.toHaveClass('is-paused')
    rerender(<LyricsFlatImmersive {...baseProps} isPlaying={false} />)
    expect(document.querySelector('.lyrics-pause-scale')).toHaveClass('is-paused')
  })

  it('样式 4 暂停时歌词缩小且播放键去掉外框、放大图标', () => {
    const { rerender } = render(<LyricsWildImmersive {...baseProps} isPlaying={false} />)
    expect(document.querySelector('.lyrics-pause-scale')).toHaveClass('is-paused')
    const play = document.querySelector('.lyrics-wild-play') as HTMLElement
    expect(play).toHaveAttribute('data-playing', 'false')
    expect(play.style.backgroundColor).toBe('')
    expect(play.style.boxShadow).toBe('')
    expect(play.querySelector('svg')?.getAttribute('width')).toBe('46')
    rerender(<LyricsWildImmersive {...baseProps} isPlaying />)
    expect(document.querySelector('.lyrics-pause-scale')).not.toHaveClass('is-paused')
  })
})
