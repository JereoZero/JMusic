import { describe, it, expect, afterEach } from 'vitest'
import { render } from '../../test/utils'
import AlbumSurfaceThemeSync from '../../components/AlbumSurfaceThemeSync'
import { useCoverStore } from '../../stores/coverStore'
import { deriveAlbumSurfaceVars } from '../useAlbumSurfaceTheme'
import { DEFAULT_PLAYER_BAR_SURFACE } from '../usePlayerBarSurface'
import { __resetAlbumSurfaceChannelForTests } from '../albumSurfaceChannel'

const INITIAL_COVER_STATE = {
  path: null,
  cover: null,
  colors: {
    lyrics: null,
    playerBar: null,
    main: null,
    sidebar: null,
    accent: null,
  },
  colorsPath: null,
  isLoading: false,
}

afterEach(() => {
  useCoverStore.setState(INITIAL_COVER_STATE)
  __resetAlbumSurfaceChannelForTests()
})

describe('useAlbumSurfaceTheme', () => {
  it('从专辑底栏色推导出带色相的深色表面阶梯与遮罩色，而不是中性黑灰', () => {
    const vars = deriveAlbumSurfaceVars('#231712')
    expect(vars['--surface-1']).toBe('#231712')
    expect(vars['--surface-0']).not.toBe('#0b0b0d')
    expect(vars['--surface-2']).not.toBe('#17171b')
    expect(vars['--surface-3']).not.toBe('#1e1e23')
    expect(vars['--scrim']).toMatch(/^rgba\(/)
    expect(vars['--scrim']).not.toBe('rgba(9, 9, 12, 0.72)')
    // 各层级保持递增的明度关系，避免抬高后反而比底层更暗
    expect(vars['--surface-0']).not.toBe(vars['--surface-1'])
    expect(vars['--surface-2']).not.toBe(vars['--surface-1'])
    expect(vars['--surface-3']).not.toBe(vars['--surface-2'])
    // 保留一份不透明别名，供整屏背景主题派生半透明玻璃表面（不能用 --surface-* 自引用）
    expect(vars['--theme-surface-0']).toBe(vars['--surface-0'])
    expect(vars['--theme-surface-1']).toBe(vars['--surface-1'])
    expect(vars['--theme-surface-2']).toBe(vars['--surface-2'])
    expect(vars['--theme-surface-3']).toBe(vars['--surface-3'])
  })

  it('非法颜色回退到底栏默认表面色', () => {
    expect(deriveAlbumSurfaceVars('not-a-color')['--surface-1']).toBe(DEFAULT_PLAYER_BAR_SURFACE)
  })

  it('把当前专辑主题色备同步到 documentElement，--surface-* 留给 CSS 按主题派生，卸载时清理', () => {
    useCoverStore.setState({
      path: '/music/a.flac',
      colorsPath: '/music/a.flac',
      colors: {
        lyrics: '#2a1c11',
        playerBar: '#231712',
        main: '#2e1e12',
        sidebar: '#281a11',
        accent: '#e0a15a',
      },
    })
    const { unmount } = render(<AlbumSurfaceThemeSync />)
    const root = document.documentElement
    // --surface-* 不能再写成 html 内联变量，否则会盖掉主题 / 玻璃类及 portal 继承
    expect(root.style.getPropertyValue('--surface-1')).toBe('')
    expect(root.style.getPropertyValue('--surface-2')).toBe('')
    expect(root.style.getPropertyValue('--scrim')).toContain('rgba(')
    expect(root.style.getPropertyValue('--theme-surface-0')).toBeTruthy()
    expect(root.style.getPropertyValue('--theme-surface-1')).toBe('#231712')
    expect(root.style.getPropertyValue('--theme-surface-2')).toBeTruthy()
    expect(root.style.getPropertyValue('--theme-surface-3')).toBeTruthy()

    unmount()
    expect(root.style.getPropertyValue('--scrim')).toBe('')
    expect(root.style.getPropertyValue('--theme-surface-1')).toBe('')
    expect(root.style.getPropertyValue('--theme-surface-3')).toBe('')
  })
})
