import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act } from '../../test/utils'
import MainBackground from '../MainBackground'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { useCoverStore } from '../../stores/coverStore'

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
      cover: 'QUJD',
      colors: {
        main: '#121212',
        sidebar: '#171717',
        playerBar: '#1a1a1a',
        accent: '#ff3355',
      } as never,
    })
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
})
