import { describe, it, expect, afterEach } from 'vitest'
import { act, render } from '../../test/utils'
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
    useCoverStore.setState({ colors: NULL_COLORS })
  })
  const root = document.documentElement
  root.classList.remove('main-bg-theme-shell', 'main-bg-glass-shell')
  delete root.dataset.mainBackgroundKind
  delete root.dataset.mainBackgroundMode
  delete root.dataset.mainBgTone
})

describe('ThemeShellSync', () => {
  it('把渐变 / 模糊与玻璃状态同步到 html，portal 也能继承同一套主题表面', () => {
    const { unmount } = render(<ThemeShellSync />)
    const root = document.documentElement
    expect(root).toHaveClass('main-bg-theme-shell')
    expect(root.dataset.mainBackgroundKind).toBe('gradient')
    expect(root.dataset.mainBackgroundMode).toBe('gradient-1')
    expect(root.dataset.mainBgTone).toBeTruthy()

    act(() => {
      useBackgroundStore.setState({ mode: 'blur-2', glass: true })
    })
    expect(root).toHaveClass('main-bg-theme-shell', 'main-bg-glass-shell')
    expect(root.dataset.mainBackgroundKind).toBe('blur')
    expect(root.dataset.mainBackgroundMode).toBe('blur-2')

    act(() => {
      useBackgroundStore.setState({ mode: 'plane-1', glass: true })
    })
    expect(root).not.toHaveClass('main-bg-theme-shell')
    expect(root).toHaveClass('main-bg-glass-shell')
    expect(root.dataset.mainBackgroundKind).toBe('plane')

    unmount()
    expect(root).not.toHaveClass('main-bg-theme-shell', 'main-bg-glass-shell')
    expect(root.dataset.mainBackgroundKind).toBeUndefined()
  })

  it('文字提亮档位随背景档位与封面平均亮度更新（bright 可达）', () => {
    render(<ThemeShellSync />)
    const root = document.documentElement
    const baseColors = { ...NULL_COLORS, main: '#1a1512', accent: '#ffd400' }

    act(() => {
      useBackgroundStore.setState({ mode: 'blur-1' })
      useCoverStore.setState({ colors: { ...baseColors, coverLuma: 100 } })
    })
    expect(root.dataset.mainBgTone).toBe('bright')

    act(() => {
      useCoverStore.setState({ colors: { ...baseColors, coverLuma: 5 } })
    })
    expect(root.dataset.mainBgTone).toBe('dark')
  })
})
