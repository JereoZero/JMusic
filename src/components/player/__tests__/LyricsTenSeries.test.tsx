import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render } from '../../../test/utils'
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

describe('歌词 10 系测试档（11 光场版 / 12 黑胶舞台版）', () => {
  it('11 光场版：播放为方形封面，暂停时封面缩小状态与光盘弹出状态同时生效', () => {
    const onCoverClick = vi.fn()
    const { container, rerender } = render(
      <LyricsClassicImmersive {...baseProps} variant="lightfield" onCoverClick={onCoverClick} />
    )
    const root = container.querySelector('[data-lyrics-mode="immersive"]') as HTMLElement
    expect(root).toHaveAttribute('data-lyrics-style', 'lightfield')
    expect(root).toHaveAttribute('data-lyrics-playing', 'true')
    expect(container.querySelector('.lyrics-classic-field-stack')).toBeInTheDocument()
    expect(container.querySelector('.lyrics-10-cd')).not.toHaveClass('is-popped')
    expect(container.querySelector('.lyrics-10-cover-button')).not.toHaveClass('is-paused')

    const coverButton = container.querySelector(
      '[data-lyrics-10-cover="lightfield"]'
    ) as HTMLButtonElement
    fireEvent.click(coverButton)
    expect(onCoverClick).toHaveBeenCalledTimes(1)

    rerender(
      <LyricsClassicImmersive
        {...baseProps}
        variant="lightfield"
        isPlaying={false}
        isPaused
        onCoverClick={onCoverClick}
      />
    )
    expect(root).toHaveAttribute('data-lyrics-playing', 'false')
    expect(container.querySelector('.lyrics-10-cd')).toHaveClass('is-popped')
    expect(container.querySelector('[data-lyrics-10-cover="lightfield"]')).toHaveClass('is-paused')
  })

  it('11 光场版：切歌时保留旧光场层、新光场层淡入，封面走交叉淡入', () => {
    vi.useFakeTimers()
    try {
      const { container, rerender } = render(
        <LyricsClassicImmersive {...baseProps} variant="lightfield" />
      )
      expect(container.querySelectorAll('.lyrics-classic-field')).toHaveLength(1)
      const before = container.querySelector('[data-p4-field-layer="active"]') as HTMLElement
      const oldAccent = before.style.getPropertyValue('--p4-accent')

      rerender(
        <LyricsClassicImmersive
          {...baseProps}
          variant="lightfield"
          fieldAccent="#7ce8d0"
          bgColor="#351f52"
          title="Counting Stars"
          coverSrc="COVER_B"
        />
      )

      const layers = Array.from(
        container.querySelectorAll('.lyrics-classic-field')
      ) as HTMLElement[]
      expect(layers).toHaveLength(2)
      expect(layers[0]).toHaveAttribute('data-p4-field-layer', 'previous')
      expect(layers[0].style.getPropertyValue('--p4-accent')).toBe(oldAccent)
      expect(layers[1]).toHaveAttribute('data-p4-field-layer', 'active')
      expect(layers[1]).toHaveClass('lyrics-classic-field-enter')
      expect(container.querySelector('.lyrics-10-cover-button .crossfade-image-enter')).toBeTruthy()
      expect(container.querySelector('.lyrics-classic-title')).toHaveTextContent('Counting Stars')
      const newAccent = layers[1].style.getPropertyValue('--p4-accent')

      // 900ms 交叉淡入期间保留旧层；再加 80ms 收尾后只留当前层——用可控时钟推进，不真实等待
      act(() => {
        vi.advanceTimersByTime(900)
      })
      expect(container.querySelectorAll('.lyrics-classic-field')).toHaveLength(2)
      act(() => {
        vi.advanceTimersByTime(80)
      })
      const settled = Array.from(
        container.querySelectorAll('.lyrics-classic-field')
      ) as HTMLElement[]
      expect(settled).toHaveLength(1)
      expect(settled[0]).toHaveAttribute('data-p4-field-layer', 'active')
      expect(settled[0].style.getPropertyValue('--p4-accent')).toBe(newAccent)
    } finally {
      vi.useRealTimers()
    }
  })

  it('12 黑胶舞台版：使用固定 L4 背景和整张黑胶，播放时旋转、暂停时停转', () => {
    const onCoverClick = vi.fn()
    const { container, rerender } = render(
      <LyricsClassicImmersive {...baseProps} variant="vinyl" onCoverClick={onCoverClick} />
    )
    const root = container.querySelector('[data-lyrics-mode="immersive"]') as HTMLElement
    expect(root).toHaveAttribute('data-lyrics-style', 'vinyl')
    expect(container.querySelector('.lyrics-10-l4-field')).toBeInTheDocument()
    expect(container.querySelector('.lyrics-classic-field')).toBeNull()
    expect(container.querySelector('.lg-cover-glass')).toBeNull()
    expect(
      container.querySelector('.lyrics-10-vinyl-label [data-lyrics-cover-art="image"]')
    ).toBeTruthy()

    const disc = container.querySelector('.lyrics-10-vinyl-disc') as HTMLElement
    expect(disc.style.animationPlayState).toBe('running')
    expect(disc).toHaveClass('is-spinning')

    const vinylButton = container.querySelector(
      '[data-lyrics-10-cover="vinyl"]'
    ) as HTMLButtonElement
    // 悬停不再叠加暂停按钮 / 图标，只通过指针进入降速
    expect(vinylButton.querySelector('svg')).toBeNull()
    fireEvent.click(vinylButton)
    expect(onCoverClick).toHaveBeenCalledTimes(1)

    rerender(
      <LyricsClassicImmersive
        {...baseProps}
        variant="vinyl"
        isPlaying={false}
        isPaused
        onCoverClick={onCoverClick}
      />
    )
    expect(disc.style.animationPlayState).toBe('paused')
    expect(disc).toHaveClass('is-paused')
  })

  it('12 黑胶舞台版：切歌时黑胶与固定背景不重挂载，唱片中心封面交叉淡入', () => {
    vi.useFakeTimers()
    try {
      const { container, rerender } = render(
        <LyricsClassicImmersive {...baseProps} variant="vinyl" />
      )
      const discBefore = container.querySelector('.lyrics-10-vinyl-disc')
      const fieldBefore = container.querySelector('.lyrics-10-l4-field')
      expect(discBefore).toBeTruthy()

      rerender(
        <LyricsClassicImmersive
          {...baseProps}
          variant="vinyl"
          title="Counting Stars"
          coverSrc="COVER_B"
          isPlaying={false}
          isPaused
        />
      )

      expect(container.querySelector('.lyrics-10-vinyl-disc')).toBe(discBefore)
      expect(container.querySelector('.lyrics-10-l4-field')).toBe(fieldBefore)
      const labelImages = container.querySelectorAll('.lyrics-10-vinyl-label img')
      expect(labelImages.length).toBe(2)
      expect(container.querySelector('.lyrics-classic-title')).toHaveTextContent('Counting Stars')
    } finally {
      vi.useRealTimers()
    }
  })

  it('10 系上一首 / 下一首：复用样式 6 双层图标，点击后写入左右滚动标记并调用切歌', () => {
    const onNext = vi.fn()
    const { container } = render(
      <LyricsClassicImmersive {...baseProps} variant="lightfield" onNext={onNext} />
    )
    const nextBtn = container.querySelector('button[aria-label="下一首"]') as HTMLButtonElement
    expect(nextBtn.querySelectorAll('.lyrics-apple-skip-layer')).toHaveLength(2)
    fireEvent.click(nextBtn)
    expect(nextBtn).toHaveAttribute('data-skip-flash', 'a')
    expect(nextBtn).toHaveAttribute('data-skip-direction', 'next')
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it('10 系主控布局：歌名与信息后是进度条，播控行位于进度条下方', () => {
    const { container } = render(<LyricsClassicImmersive {...baseProps} variant="lightfield" />)
    const consoleEl = container.querySelector('.lyrics-10-console') as HTMLElement
    const children = Array.from(consoleEl.children)
    const progressIndex = children.findIndex((el) =>
      el.classList.contains('lyrics-classic-progress-wrap')
    )
    const controlsIndex = children.findIndex((el) =>
      el.classList.contains('lyrics-classic-controls-row')
    )
    expect(children[0]).toHaveClass('lyrics-classic-title')
    expect(children[1]).toHaveClass('lyrics-classic-meta')
    expect(progressIndex).toBeGreaterThan(1)
    expect(controlsIndex).toBeGreaterThan(progressIndex)
  })

  it('11 与 12 视觉分叉：11 不显示左上角歌名，12 保留圆润胶囊和重做的唱臂', () => {
    const { container, rerender } = render(
      <LyricsClassicImmersive {...baseProps} variant="lightfield" />
    )
    expect(container.querySelector('.lyrics-classic-badge')).toBeNull()
    expect(container.querySelector('.lyrics-10-now-tag')).toBeNull()
    expect(container.querySelector('.lyrics-classic-badge-pill')).toBeNull()
    expect(container.querySelector('.lyrics-10-vinyl-tonearm')).toBeNull()

    rerender(<LyricsClassicImmersive {...baseProps} variant="vinyl" />)
    expect(container.querySelector('.lyrics-classic-badge-pill')).toBeInTheDocument()
    expect(container.querySelector('.lyrics-10-now-tag')).toBeNull()
    const arm = container.querySelector('.lyrics-10-vinyl-tonearm svg')
    expect(arm).toHaveAttribute('viewBox', '0 0 96 236')
    expect(container.querySelector('#vinyl-arm-cart')).toBeTruthy()
  })
})
