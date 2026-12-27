import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '../../test/utils'
import MainBackground from '../MainBackground'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { useCoverStore } from '../../stores/coverStore'
import { NULL_COLORS } from '../../utils/coverColors'
import { REDUCED_MOTION_QUERY } from '../../utils/accessibilityPreferences'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

vi.mock('../../utils/performance', () => ({
  isLowPerformanceDevice: () => false,
}))

vi.mock('../../hooks/useSongCover', () => ({
  useRetainedSongCover: () => ({ cover: 'QUJD', isLoading: false, isSettled: true }),
  useSongCover: () => ({ cover: 'QUJD', isLoading: false, isSettled: true }),
  prefetchCovers: vi.fn(),
}))

describe('MainBackground', () => {
  beforeEach(() => {
    useBackgroundStore.setState({ mode: 'plane-1', glass: false })
    useCoverStore.setState({
      path: '/music/a.flac',
      cover: 'QUJD',
      xlargeCover: null,
      colors: {
        main: '#121212',
        sidebar: '#171717',
        playerBar: '#1a1a1a',
        accent: '#ff3355',
        lyrics: '#242424',
        coverLuma: 50,
      } as never,
      colorsPath: '/music/a.flac',
      isLoading: false,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('平面 1 只渲染纯色底，不叠加渐变/模糊层', () => {
    const { container } = render(<MainBackground baseColor="#121212" />)
    expect(container.querySelector('[data-background-mode]')).toBeNull()
    expect(container.querySelector('[data-main-background-kind]')).toHaveAttribute(
      'data-main-background-kind',
      'plane'
    )
  })

  it('平面 2 在纯色底上叠一层更亮的专辑色平面', () => {
    act(() => useBackgroundStore.setState({ mode: 'plane-2' }))
    const { container } = render(<MainBackground baseColor="#121212" />)
    const layer = container.querySelector('[data-background-mode="plane-2"]') as HTMLElement
    expect(layer).not.toBeNull()
    expect(layer.style.backgroundColor).not.toBe('')
    expect(layer.style.backgroundColor).not.toBe('rgb(18, 18, 18)')
    // 右上角叠加压暗渐变，避免平面 2 上半屏过亮
    expect(layer.style.backgroundImage).toContain('radial-gradient')
  })

  it('渐变模式渲染专辑色渐变层', () => {
    act(() => useBackgroundStore.setState({ mode: 'gradient-2' }))
    const { container } = render(<MainBackground baseColor="#121212" />)
    const layer = container.querySelector('[data-background-mode="gradient-2"]') as HTMLElement
    expect(layer).not.toBeNull()
    expect(layer.style.backgroundImage).toContain('linear-gradient(135deg')
    expect(layer.style.backgroundImage).toContain('color-mix')
    expect(container.querySelector('[data-main-background-kind]')).toHaveAttribute(
      'data-main-background-kind',
      'gradient'
    )
  })

  it('Mac 液态玻璃主题渲染 CSS 透光兜底层（Windows / macOS 原生材质关闭时使用）', () => {
    act(() => useBackgroundStore.setState({ mode: 'liquid-glass' }))
    const { container } = render(<MainBackground baseColor="#121212" />)
    expect(container.querySelector('[data-main-background-kind]')).toHaveAttribute(
      'data-main-background-kind',
      'glass'
    )
    const layer = container.querySelector('[data-background-mode="liquid-glass"]') as HTMLElement
    expect(layer).not.toBeNull()
    expect(layer).toHaveAttribute('data-background-glass-fallback')
    const art = layer.querySelector('[data-background-art]') as HTMLElement
    expect(art.style.backgroundImage).toContain('data:image/jpeg;base64,QUJD')
    expect(layer.querySelector('.main-glass-tint')).not.toBeNull()
  })

  it('切歌取色未完成时保留上一首封面色，不闪回无封面默认背景', () => {
    act(() => useBackgroundStore.setState({ mode: 'gradient-2' }))
    const { container } = render(<MainBackground baseColor="#0b1c2c" />)
    const layer = container.querySelector('[data-background-mode="gradient-2"]') as HTMLElement
    const baseLayer = container.querySelector('.main-background > div') as HTMLElement
    const before = layer.style.backgroundImage
    expect(baseLayer.style.backgroundColor).not.toBe('')

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        cover: null,
        xlargeCover: null,
        colors: NULL_COLORS,
        colorsPath: null,
        isLoading: true,
      })
    })
    // 新歌取色未完成：背景渐变与底色继续沿用上一首解析结果，不退回无封面蓝
    expect(layer.style.backgroundImage).toBe(before)
    expect(baseLayer.style.backgroundColor).not.toBe('rgb(11, 28, 44)')
  })

  it('模糊模式放大并模糊专辑图，模糊 2 使用 92px / 1.66', () => {
    act(() => useBackgroundStore.setState({ mode: 'blur-2' }))
    const { container } = render(<MainBackground baseColor="#121212" />)
    const layer = container.querySelector('[data-background-mode="blur-2"]') as HTMLElement
    expect(layer).not.toBeNull()
    const blurred = layer.querySelector('.bg-cover') as HTMLElement
    expect(blurred.style.backgroundImage).toContain('data:image/jpeg;base64,QUJD')
    expect(blurred.style.filter).toContain('blur(92px)')
    expect(blurred.style.transform).toContain('scale(1.66)')
  })

  it('平面 2 取色完成后交叉淡入新背景，320ms 后移除旧层', () => {
    vi.useFakeTimers()
    act(() => useBackgroundStore.setState({ mode: 'plane-2' }))
    const { container } = render(<MainBackground baseColor="#121212" />)
    const initial = container.querySelector('[data-background-mode="plane-2"]') as HTMLElement
    const initialColor = initial.style.backgroundColor
    expect(initial).toHaveClass('main-bg-layer-enter')

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        cover: 'REVG',
        colors: {
          main: '#203040',
          sidebar: '#243444',
          playerBar: '#283848',
          accent: '#33aaff',
          lyrics: '#2a3a4a',
          coverLuma: 40,
        } as never,
        colorsPath: '/music/b.flac',
      })
    })

    const previous = container.querySelector(
      '[data-background-mode-previous="plane-2"]'
    ) as HTMLElement
    const active = container.querySelector('[data-background-mode="plane-2"]') as HTMLElement
    expect(previous).not.toBeNull()
    expect(previous.style.backgroundColor).toBe(initialColor)
    expect(active).not.toBe(initial)
    expect(active.style.backgroundColor).not.toBe(initialColor)
    expect(active).toHaveClass('main-bg-color-layer-enter')
    expect(active).not.toHaveClass('main-bg-layer-enter')

    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(container.querySelector('[data-background-mode-previous="plane-2"]')).toBeNull()
    expect(container.querySelector('[data-background-mode="plane-2"]')).toBe(active)
  })

  it('渐变模式取色完成后保留旧渐变，新渐变层淡入', () => {
    vi.useFakeTimers()
    act(() => useBackgroundStore.setState({ mode: 'gradient-2' }))
    const { container } = render(<MainBackground baseColor="#121212" />)
    const initial = container.querySelector('[data-background-mode="gradient-2"]') as HTMLElement
    const before = initial.style.backgroundImage

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        cover: 'REVG',
        colors: {
          main: '#203040',
          sidebar: '#243444',
          playerBar: '#283848',
          accent: '#33aaff',
          lyrics: '#2a3a4a',
          coverLuma: 40,
        } as never,
        colorsPath: '/music/b.flac',
      })
    })

    const previous = container.querySelector(
      '[data-background-mode-previous="gradient-2"]'
    ) as HTMLElement
    const active = container.querySelector('[data-background-mode="gradient-2"]') as HTMLElement
    expect(previous.style.backgroundImage).toBe(before)
    expect(active.style.backgroundImage).not.toBe(before)
    expect(active).toHaveClass('main-bg-color-layer-enter')

    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(container.querySelector('[data-background-mode-previous="gradient-2"]')).toBeNull()
  })

  it('液态玻璃取色完成后染色层与新封面都交叉淡入', () => {
    vi.useFakeTimers()
    act(() => useBackgroundStore.setState({ mode: 'liquid-glass' }))
    const { container } = render(<MainBackground baseColor="#121212" />)
    const initialTint = container.querySelector('[data-background-tint="active"]') as HTMLElement
    const tintBefore = initialTint.style.backgroundColor
    const artBefore = container.querySelector('[data-glass-art-active="true"]') as HTMLElement
    expect(artBefore.style.backgroundImage).toContain('data:image/jpeg;base64,QUJD')

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        cover: 'REVG',
        colors: {
          main: '#203040',
          sidebar: '#243444',
          playerBar: '#283848',
          accent: '#33aaff',
          lyrics: '#2a3a4a',
          coverLuma: 40,
        } as never,
        colorsPath: '/music/b.flac',
      })
    })

    const previousTint = container.querySelector('[data-background-tint="previous"]') as HTMLElement
    const activeTint = container.querySelector('[data-background-tint="active"]') as HTMLElement
    expect(previousTint.style.backgroundColor).toBe(tintBefore)
    expect(activeTint.style.backgroundColor).not.toBe(tintBefore)
    expect(activeTint).toHaveClass('main-bg-color-layer-enter')

    const artLayers = container.querySelectorAll('[data-background-art]')
    expect(artLayers).toHaveLength(2)
    const activeArt = container.querySelector('[data-glass-art-active="true"]') as HTMLElement
    expect(activeArt.style.backgroundImage).toContain('data:image/jpeg;base64,REVG')
    expect(activeArt).toHaveClass('bg-preblur-crossfade-enter')

    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(container.querySelector('[data-background-tint="previous"]')).toBeNull()
    expect(container.querySelectorAll('[data-background-art]')).toHaveLength(1)
  })

  it('减少动态效果下取色完成后直接替换背景，不保留旧层', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }))
    act(() => useBackgroundStore.setState({ mode: 'plane-2' }))
    const { container } = render(<MainBackground baseColor="#121212" />)

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        cover: 'REVG',
        colors: {
          main: '#203040',
          sidebar: '#243444',
          playerBar: '#283848',
          accent: '#33aaff',
          lyrics: '#2a3a4a',
          coverLuma: 40,
        } as never,
        colorsPath: '/music/b.flac',
      })
    })

    expect(container.querySelector('[data-background-mode-previous="plane-2"]')).toBeNull()
    const active = container.querySelector('[data-background-mode="plane-2"]') as HTMLElement
    expect(active).not.toHaveClass('main-bg-color-layer-enter')
    matchMediaSpy.mockRestore()
  })

  it('运行中开启减少动态效果会立即撤掉正在淡入的旧主背景层', () => {
    vi.useFakeTimers()
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false })
    act(() => useBackgroundStore.setState({ mode: 'plane-2' }))
    const { container } = render(<MainBackground baseColor="#121212" />)

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        cover: 'REVG',
        colors: {
          main: '#203040',
          sidebar: '#243444',
          playerBar: '#283848',
          accent: '#33aaff',
          lyrics: '#2a3a4a',
          coverLuma: 40,
        } as never,
        colorsPath: '/music/b.flac',
      })
    })
    expect(container.querySelector('[data-background-mode-previous="plane-2"]')).not.toBeNull()

    act(() => {
      media.setMatches(REDUCED_MOTION_QUERY, true)
    })
    expect(container.querySelector('[data-background-mode-previous="plane-2"]')).toBeNull()
    const active = container.querySelector('[data-background-mode="plane-2"]') as HTMLElement
    expect(active).not.toHaveClass('main-bg-color-layer-enter')
  })
})
