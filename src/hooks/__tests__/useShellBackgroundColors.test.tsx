import { describe, it, expect, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useCoverStore } from '../../stores/coverStore'
import { NULL_COLORS } from '../../utils/coverColors'
import { NO_COVER_BACKGROUND_BASE } from '../../utils/mainBackground'
import { useShellBackgroundColors } from '../useShellBackgroundColors'

const COLORS_A = {
  ...NULL_COLORS,
  main: '#102030',
  sidebar: '#111111',
  playerBar: '#121212',
  accent: '#ff3355',
  lyrics: '#223344',
}

afterEach(() => {
  act(() => {
    useCoverStore.setState({
      path: null,
      cover: null,
      xlargeCover: null,
      colors: NULL_COLORS,
      colorsPath: null,
      isLoading: false,
    })
  })
})

describe('useShellBackgroundColors', () => {
  it('已解析封面色时返回主容器、侧栏与底栏颜色', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    const { result } = renderHook(() => useShellBackgroundColors())
    expect(result.current).toEqual({
      mainBgColor: COLORS_A.main,
      sidebarBgColor: COLORS_A.sidebar,
      playerBarBgColor: COLORS_A.playerBar,
    })
  })

  it('切歌取色 pending 期间保留上一首三处背景颜色，不回落默认值', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    const { result } = renderHook(() => useShellBackgroundColors())

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        colors: NULL_COLORS,
        colorsPath: null,
        isLoading: true,
      })
    })

    expect(result.current).toEqual({
      mainBgColor: COLORS_A.main,
      sidebarBgColor: COLORS_A.sidebar,
      playerBarBgColor: COLORS_A.playerBar,
    })
  })

  it('无封面时主容器回退默认底色，侧栏/底栏交由 CSS 表面变量兜底', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    useCoverStore.setState({ path: null, colors: NULL_COLORS, colorsPath: null })
    const { result } = renderHook(() => useShellBackgroundColors())
    expect(result.current).toEqual({
      mainBgColor: NO_COVER_BACKGROUND_BASE,
      sidebarBgColor: undefined,
      playerBarBgColor: undefined,
    })
  })
})
