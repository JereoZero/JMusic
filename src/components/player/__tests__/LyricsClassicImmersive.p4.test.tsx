import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor, act } from '../../../test/utils'
import LyricsClassicImmersive from '../LyricsClassicImmersive'

const preblur = vi.hoisted(() => ({
  cache: new Map<string, string>(),
  pending: new Map<string, (value: string | null) => void>(),
}))

vi.mock('../../../utils/coverPreblur', () => ({
  getCachedPreblurredCover: (cover: string) => preblur.cache.get(cover) ?? null,
  preblurCover: (cover: string) =>
    new Promise<string | null>((resolve) => {
      preblur.pending.set(cover, resolve)
    }),
}))

const baseProps = {
  accent: '#7ce8d0',
  accentGlow: 'rgba(124,232,208,0.4)',
  accentSoft: 'rgba(124,232,208,0.16)',
  styleVars: {},
  bgColor: '#0b3b36',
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

describe('歌词一 P4 切歌背景顺滑过渡', () => {
  beforeEach(() => {
    preblur.cache.clear()
    preblur.pending.clear()
  })

  it('新封面预模糊未就绪时保留旧背景，就绪后新旧两层交叉淡入，不闪黑/不硬切', async () => {
    preblur.cache.set('COVER_A', 'data:image/jpeg;base64,PRE_A')
    const { rerender, container } = render(
      <LyricsClassicImmersive {...baseProps} coverSrc="COVER_A" />
    )

    await waitFor(
      () => {
        const bg = container.querySelector('.lyrics-immersive-bg-preblur') as HTMLImageElement
        expect(bg).toBeInTheDocument()
        expect(bg).toHaveAttribute('src', 'data:image/jpeg;base64,PRE_A')
      },
      { timeout: 3000 }
    )

    // 切到 B：预模糊异步生成中，旧 A 背景继续留在画面上
    rerender(
      <LyricsClassicImmersive
        {...baseProps}
        coverSrc="COVER_B"
        bgColor="#351f52"
        title="Counting Stars"
      />
    )
    const duringSwitch = container.querySelector('.lyrics-immersive-bg-preblur') as HTMLImageElement
    expect(duringSwitch).toBeInTheDocument()
    expect(duringSwitch).toHaveAttribute('src', 'data:image/jpeg;base64,PRE_A')
    expect(container.querySelectorAll('.lyrics-immersive-bg-preblur')).toHaveLength(1)
    expect(preblur.pending.has('COVER_B')).toBe(true)

    // B 预模糊完成：CrossfadeImage 保留 A 底图，新 B 层带淡入动画覆盖上来
    await act(async () => {
      preblur.pending.get('COVER_B')?.('data:image/jpeg;base64,PRE_B')
      await Promise.resolve()
    })
    await waitFor(
      () => {
        const layers = Array.from(
          container.querySelectorAll('.lyrics-immersive-bg-preblur')
        ) as HTMLImageElement[]
        expect(layers).toHaveLength(2)
        expect(layers[0]).toHaveAttribute('src', 'data:image/jpeg;base64,PRE_A')
        expect(layers[0]).toHaveAttribute('data-crossfade-active', 'false')
        expect(layers[1]).toHaveAttribute('src', 'data:image/jpeg;base64,PRE_B')
        expect(layers[1]).toHaveClass('crossfade-image-enter')
      },
      { timeout: 3000 }
    )
  })
})
