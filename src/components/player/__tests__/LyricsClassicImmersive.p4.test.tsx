import { describe, it, expect, vi } from 'vitest'
import { render, waitFor } from '../../../test/utils'
import LyricsClassicImmersive from '../LyricsClassicImmersive'

const baseProps = {
  accent: '#7ce8d0',
  accentGlow: 'rgba(124,232,208,0.4)',
  accentSoft: 'rgba(124,232,208,0.16)',
  styleVars: {},
  fieldAccent: '#ff5a36',
  bgColor: '#0b3b36',
  coverSrc: 'COVER_A',
  title: 'GLORIA',
  album: '启示录',
  albumRaw: '启示录',
  artist: 'G.E.M. 邓紫棋',
  artistNames: ['G.E.M. 邓紫棋'],
  isPlaying: true,
  isPaused: false,
  duration: 244,
  leaving: false,
  closing: false,
  onCoverClick: vi.fn(),
  onOpenAlbum: vi.fn(),
  onOpenArtist: () => vi.fn(),
  onPrev: vi.fn(),
  onNext: vi.fn(),
  onSeek: vi.fn(),
  lyricsPane: <div data-testid="pane">歌词</div>,
  topControls: null,
  fontMenuPortal: null,
}

describe('歌词一 P4 光场背景与切歌过渡', () => {
  it('使用设计稿光场渐变背景，不再渲染专辑封面模糊底图', async () => {
    const { container } = render(<LyricsClassicImmersive {...baseProps} />)
    await waitFor(() => {
      const field = container.querySelector('[data-p4-field-layer="active"]') as HTMLElement
      expect(field).toBeInTheDocument()
      expect(field.style.getPropertyValue('--p4-warm')).toBe('#ffbe9b')
      // 暖色封面会转成冷色对比光，避免整屏停留在封面同色系
      expect(field.style.getPropertyValue('--p4-accent')).not.toBe('#ff5a36')
    })
    expect(container.querySelector('.lyrics-immersive-bg-preblur')).toBeNull()
    expect(container.querySelector('.lyrics-immersive-bg')).toBeNull()
    expect(container.querySelector('.lg-liquid-scene')).toBeNull()
  })

  it('切歌换光场时保留旧背景在底层，新背景叠在上层淡入，不硬切', async () => {
    const { rerender, container } = render(<LyricsClassicImmersive {...baseProps} />)
    await waitFor(() => {
      expect(container.querySelectorAll('.lyrics-classic-field')).toHaveLength(1)
    })
    const before = container.querySelector('[data-p4-field-layer="active"]') as HTMLElement
    const oldAccent = before.style.getPropertyValue('--p4-accent')

    rerender(
      <LyricsClassicImmersive
        {...baseProps}
        fieldAccent="#7ce8d0"
        bgColor="#351f52"
        title="Counting Stars"
      />
    )

    await waitFor(() => {
      const layers = Array.from(
        container.querySelectorAll('.lyrics-classic-field')
      ) as HTMLElement[]
      expect(layers).toHaveLength(2)
      expect(layers[0]).toHaveAttribute('data-p4-field-layer', 'previous')
      expect(layers[0].style.getPropertyValue('--p4-accent')).toBe(oldAccent)
      expect(layers[1]).toHaveAttribute('data-p4-field-layer', 'active')
      expect(layers[1].style.getPropertyValue('--p4-accent')).not.toBe(oldAccent)
      expect(layers[1]).toHaveClass('lyrics-classic-field-enter')
    })
  })
})
