import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render } from '../../test/utils'
import MainBackground from '../MainBackground'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { useCoverStore } from '../../stores/coverStore'
import { REDUCED_MOTION_QUERY } from '../../utils/accessibilityPreferences'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

const preblurMocks = vi.hoisted(() => ({
  cache: new Map<string, string>(),
  resolvers: new Map<string, (url: string | null) => void>(),
}))

vi.mock('../../utils/performance', () => ({
  isLowPerformanceDevice: () => false,
}))

vi.mock('../../utils/coverPreblur', () => ({
  getCachedPreblurredCover: (cover: string) => preblurMocks.cache.get(cover) ?? null,
  preblurCover: (cover: string) =>
    new Promise<string | null>((resolve) => {
      preblurMocks.resolvers.set(cover, resolve)
    }),
}))

describe('MainBackground blur 切歌交叉淡入', () => {
  beforeEach(() => {
    preblurMocks.cache.clear()
    preblurMocks.resolvers.clear()
    useBackgroundStore.setState({ mode: 'blur-2', glass: false })
    useCoverStore.setState({
      cover: 'QUFB',
      xlargeCover: null,
      colors: {
        main: '#121212',
        sidebar: '#171717',
        playerBar: '#1a1a1a',
        accent: '#ff3355',
        lyrics: null,
      } as never,
    })
  })

  it('新预模糊图生成期间保留旧图，就绪后旧图在底层、新图淡入叠上', async () => {
    preblurMocks.cache.set('QUFB', 'data:image/jpeg;base64,OLD')
    const { container, unmount } = render(<MainBackground baseColor="#121212" />)

    let layers = container.querySelectorAll('[data-background-art]')
    expect(layers).toHaveLength(1)
    expect((layers[0] as HTMLElement).style.backgroundImage).toContain('OLD')
    expect(layers[0]).toHaveAttribute('data-background-preblurred', 'true')

    // 切到新封面：预模糊尚未完成时旧图不卸载、不闪回原始封面
    act(() => {
      useCoverStore.setState({ cover: 'QkJC' })
    })
    layers = container.querySelectorAll('[data-background-art]')
    expect(layers).toHaveLength(1)
    expect((layers[0] as HTMLElement).style.backgroundImage).toContain('OLD')

    const resolveNew = preblurMocks.resolvers.get('QkJC')
    expect(resolveNew).toBeTypeOf('function')
    await act(async () => {
      resolveNew!('data:image/jpeg;base64,NEW')
    })

    layers = container.querySelectorAll('[data-background-art]')
    expect(layers).toHaveLength(2)
    expect((layers[0] as HTMLElement).style.backgroundImage).toContain('OLD')
    expect(layers[0]).not.toHaveClass('bg-preblur-crossfade-enter')
    expect((layers[1] as HTMLElement).style.backgroundImage).toContain('NEW')
    expect(layers[1]).toHaveClass('bg-preblur-crossfade-enter')
    expect(layers[1]).toHaveAttribute('data-background-preblurred', 'true')
    unmount()
  })

  it('reduced-motion 下切歌直接替换封面层，不保留旧层也不加淡入动画类', async () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })
    preblurMocks.cache.set('QUFB', 'data:image/jpeg;base64,OLD')
    const { container, unmount } = render(<MainBackground baseColor="#121212" />)

    act(() => {
      useCoverStore.setState({ cover: 'QkJC' })
    })
    const resolveNew = preblurMocks.resolvers.get('QkJC')
    expect(resolveNew).toBeTypeOf('function')
    await act(async () => {
      resolveNew!('data:image/jpeg;base64,NEW')
    })

    const layers = container.querySelectorAll('[data-background-art]')
    expect(layers).toHaveLength(1)
    expect((layers[0] as HTMLElement).style.backgroundImage).toContain('NEW')
    expect(layers[0]).not.toHaveClass('bg-preblur-crossfade-enter')
    unmount()
    matchMediaSpy.mockRestore()
  })

  it('运行中开启减少动态效果立即移除正在淡入的旧模糊图', async () => {
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false })
    preblurMocks.cache.set('QUFB', 'data:image/jpeg;base64,OLD')
    const { container, unmount } = render(<MainBackground baseColor="#121212" />)

    act(() => {
      useCoverStore.setState({ cover: 'QkJC' })
    })
    await act(async () => {
      preblurMocks.resolvers.get('QkJC')!('data:image/jpeg;base64,NEW')
    })
    expect(container.querySelectorAll('[data-background-art]')).toHaveLength(2)

    act(() => {
      media.setMatches(REDUCED_MOTION_QUERY, true)
    })
    const layers = container.querySelectorAll('[data-background-art]')
    expect(layers).toHaveLength(1)
    expect((layers[0] as HTMLElement).style.backgroundImage).toContain('NEW')
    unmount()
  })
})
