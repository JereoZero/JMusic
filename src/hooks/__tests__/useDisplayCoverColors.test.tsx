import { describe, it, expect, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useCoverStore } from '../../stores/coverStore'
import { NULL_COLORS } from '../../utils/coverColors'
import { useDisplayCoverColors } from '../useDisplayCoverColors'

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

describe('useDisplayCoverColors', () => {
  it('已解析封面色时直接返回当前颜色', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    const { result } = renderHook(() => useDisplayCoverColors())
    expect(result.current).toEqual(COLORS_A)
  })

  it('切歌且新取色未完成时保留上一首已解析的颜色', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    const { result } = renderHook(() => useDisplayCoverColors())
    expect(result.current).toEqual(COLORS_A)

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        colors: NULL_COLORS,
        colorsPath: null,
        isLoading: true,
      })
    })
    expect(result.current).toEqual(COLORS_A)
  })

  it('切歌 pending 期间新挂载的 hook 也拿到共享的上一首颜色', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    useCoverStore.setState({
      path: '/music/b.flac',
      colors: NULL_COLORS,
      colorsPath: null,
      isLoading: true,
    })

    const { result } = renderHook(() => useDisplayCoverColors())
    expect(result.current).toEqual(COLORS_A)
  })

  it('清空当前歌曲后共享保留色复位，下一次 pending 不残留上一首颜色', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    useCoverStore.setState({ path: null, colors: NULL_COLORS, colorsPath: null })
    useCoverStore.setState({
      path: '/music/c.flac',
      colors: NULL_COLORS,
      colorsPath: null,
      isLoading: true,
    })

    const { result } = renderHook(() => useDisplayCoverColors())
    expect(result.current).toEqual(NULL_COLORS)
  })

  it('新歌确认无封面（colorsPath 对齐且颜色为空）后回退默认颜色', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    const { result } = renderHook(() => useDisplayCoverColors())

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        colors: NULL_COLORS,
        colorsPath: '/music/b.flac',
        isLoading: false,
      })
    })
    expect(result.current).toEqual(NULL_COLORS)
  })

  it('没有当前歌曲时清空保留颜色', () => {
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    const { result } = renderHook(() => useDisplayCoverColors())

    act(() => {
      useCoverStore.setState({
        path: null,
        colors: NULL_COLORS,
        colorsPath: null,
      })
    })
    expect(result.current).toEqual(NULL_COLORS)
  })
})
