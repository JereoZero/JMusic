import { describe, it, expect, afterEach } from 'vitest'
import { IS_PRO_EDITION } from '../../config/edition'
import { act, render } from '../../test/utils'
import { createPortal } from 'react-dom'
import ThemeShellSync from '../ThemeShellSync'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { useCoverStore } from '../../stores/coverStore'
import { NULL_COLORS } from '../../utils/coverColors'
import { DEFAULT_MAIN_BACKGROUND_MODE } from '../../utils/mainBackground'

afterEach(() => {
  act(() => {
    useBackgroundStore.setState({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      glass: false,
      logoFollowTheme: false,
    })
    useCoverStore.setState({
      path: null,
      cover: null,
      xlargeCover: null,
      colors: NULL_COLORS,
      colorsPath: null,
      isLoading: false,
    })
  })
  const root = document.documentElement
  root.classList.remove('main-bg-theme-shell', 'main-bg-glass-shell')
  delete root.dataset.mainBackgroundKind
  delete root.dataset.mainBackgroundMode
  delete root.dataset.mainBgTone
})

describe('ThemeShellSync', () => {
  it('把保留后的渐变 / 模糊与 Pro 玻璃状态同步到 html，portal 也能继承同一套主题表面', () => {
    const { unmount } = render(<ThemeShellSync />)
    const root = document.documentElement
    expect(root).toHaveClass('main-bg-theme-shell')
    expect(root.dataset.mainBackgroundKind).toBe('gradient')
    expect(root.dataset.mainBackgroundMode).toBe('gradient')
    expect(root.dataset.mainBgTone).toBeTruthy()

    act(() => {
      useBackgroundStore.setState({ mode: 'blur', glass: true })
    })
    expect(root).toHaveClass('main-bg-theme-shell')
    expect(root.classList.contains('main-bg-glass-shell')).toBe(IS_PRO_EDITION)
    expect(root.dataset.mainBackgroundKind).toBe('blur')
    expect(root.dataset.mainBackgroundMode).toBe('blur')

    if (IS_PRO_EDITION) {
      act(() => {
        useBackgroundStore.setState({ mode: 'liquid-glass', glass: false })
      })
      expect(root).toHaveClass('main-bg-theme-shell')
      expect(root).not.toHaveClass('main-bg-glass-shell')
      expect(root.dataset.mainBackgroundKind).toBe('glass')
      expect(root.dataset.mainBackgroundMode).toBe('liquid-glass')
      expect(root.dataset.mainBgTone).toBeTruthy()

      act(() => {
        useBackgroundStore.setState({ mode: 'plane-1', glass: true })
      })
      expect(root).not.toHaveClass('main-bg-theme-shell')
      expect(root).toHaveClass('main-bg-glass-shell')
      expect(root.dataset.mainBackgroundKind).toBe('plane')
    }

    unmount()
    expect(root).not.toHaveClass('main-bg-theme-shell', 'main-bg-glass-shell')
    expect(root.dataset.mainBackgroundKind).toBeUndefined()
  })

  it('文字提亮 tone 只写在根 html，body 下的 portal 弹窗同样处于选择器作用范围', () => {
    const portalHost = document.createElement('div')
    portalHost.setAttribute('data-test-portal', 'true')
    document.body.appendChild(portalHost)
    const { unmount } = render(
      <>
        <ThemeShellSync />
        {createPortal(
          <div data-test-portal-content="true" className="text-zinc-400" />,
          portalHost
        )}
      </>
    )
    const root = document.documentElement
    expect(root).toHaveClass('main-bg-theme-shell')
    expect(root.dataset.mainBgTone).toBeTruthy()
    // portal 挂在 body 下，但仍是 html 的后代，能继承根 html 的主题壳层与 tone 选择器
    const portalContent = portalHost.querySelector('[data-test-portal-content]')
    expect(portalContent).not.toBeNull()
    expect(root.contains(portalContent)).toBe(true)
    unmount()
    portalHost.remove()
  })

  it('文字提亮档位随保留后的背景与封面平均亮度更新', () => {
    render(<ThemeShellSync />)
    const root = document.documentElement
    const baseColors = { ...NULL_COLORS, main: '#1a1512', accent: '#ffd400' }

    act(() => {
      useBackgroundStore.setState({ mode: 'blur' })
      useCoverStore.setState({
        path: '/music/a.flac',
        colorsPath: '/music/a.flac',
        colors: { ...baseColors, coverLuma: 100 },
      })
    })
    expect(root.dataset.mainBgTone).toBe('mid')

    act(() => {
      useCoverStore.setState({ colors: { ...baseColors, coverLuma: 5 } })
    })
    expect(root.dataset.mainBgTone).toBe('dark')
  })

  it('切歌取色未完成时沿用上一首封面色的明暗档，不闪回默认暗档', () => {
    render(<ThemeShellSync />)
    const root = document.documentElement
    act(() => {
      useBackgroundStore.setState({ mode: 'blur' })
      useCoverStore.setState({
        path: '/music/a.flac',
        colorsPath: '/music/a.flac',
        colors: { ...NULL_COLORS, main: '#1a1512', accent: '#ffd400', coverLuma: 100 },
      })
    })
    expect(root.dataset.mainBgTone).toBe('mid')

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        colors: NULL_COLORS,
        colorsPath: null,
        isLoading: true,
      })
    })
    expect(root.dataset.mainBgTone).toBe('mid')
  })
})
