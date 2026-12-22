import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act } from '../../test/utils'
import MainBackground from '../MainBackground'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { useCoverStore } from '../../stores/coverStore'

vi.mock('../../hooks/useSongCover', () => ({
  useRetainedSongCover: () => ({ cover: 'QUJD', isLoading: false, isSettled: true }),
  useSongCover: () => ({ cover: 'QUJD', isLoading: false, isSettled: true }),
  prefetchCovers: vi.fn(),
}))

describe('MainBackground', () => {
  beforeEach(() => {
    useBackgroundStore.setState({ mode: 'default' })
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

  it('默认模式只渲染纯色底，不叠加渐变/模糊层', () => {
    const { container } = render(<MainBackground baseColor="#121212" />)
    expect(container.querySelector('[data-background-mode]')).toBeNull()
    expect(container.querySelector('[data-main-background-kind]')).toHaveAttribute(
      'data-main-background-kind',
      'default'
    )
  })

  it('渐变模式渲染专辑色渐变层', () => {
    act(() => useBackgroundStore.setState({ mode: 'gradient-3' }))
    const { container } = render(<MainBackground baseColor="#121212" />)
    const layer = container.querySelector('[data-background-mode="gradient-3"]') as HTMLElement
    expect(layer).not.toBeNull()
    expect(layer.style.backgroundImage).toContain('linear-gradient(135deg')
    expect(layer.style.backgroundImage).toContain('color-mix')
    expect(container.querySelector('[data-main-background-kind]')).toHaveAttribute(
      'data-main-background-kind',
      'gradient'
    )
  })

  it('模糊模式放大并模糊专辑图，按档位应用对应 blur 半径', () => {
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
