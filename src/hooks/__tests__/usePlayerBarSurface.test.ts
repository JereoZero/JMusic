import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useCoverStore } from '../../stores/coverStore'
import { __resetAlbumSurfaceChannelForTests } from '../albumSurfaceChannel'
import { useBackgroundStore } from '../../stores/backgroundStore'
import {
  usePlayerBarSurface,
  usePlayerBarSurfaceVars,
  raisedPlayerBarSurface,
  DEFAULT_PLAYER_BAR_SURFACE,
} from '../usePlayerBarSurface'

afterEach(() => {
  act(() => {
    __resetAlbumSurfaceChannelForTests()
  })
})

describe('usePlayerBarSurface', () => {
  it('读取底边栏同源的 colors.playerBar，并随切歌平滑过渡', async () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#102030' } })
    })
    try {
      const { result } = renderHook(() => usePlayerBarSurface(120))
      expect(result.current).toBe('#102030')

      act(() => {
        useCoverStore.setState({ colors: { ...prevColors, playerBar: '#302010' } })
      })
      expect(result.current).toBe('#102030')
      await waitFor(() => expect(result.current).toBe('#302010'), { timeout: 1200 })
    } finally {
      act(() => {
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('两个组件都从同一 coverStore 取色，切歌后收敛到同一目标色', async () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#102030' } })
    })
    try {
      const first = renderHook(() => usePlayerBarSurface())
      const second = renderHook(() => usePlayerBarSurface())
      expect(first.result.current).toBe('#102030')
      expect(second.result.current).toBe('#102030')

      act(() => {
        useCoverStore.setState({ colors: { ...prevColors, playerBar: '#302010' } })
      })
      await waitFor(
        () => {
          expect(first.result.current).toBe('#302010')
          expect(second.result.current).toBe('#302010')
        },
        { timeout: 1200 }
      )
    } finally {
      act(() => {
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('没有栏目颜色时回退底边栏默认表面色', () => {
    const prevColors = useCoverStore.getState().colors
    const prevPath = useCoverStore.getState().path
    const prevColorsPath = useCoverStore.getState().colorsPath
    act(() => {
      useCoverStore.setState({
        colors: { ...prevColors, playerBar: null },
        path: '/music/no-cover.mp3',
        colorsPath: '/music/no-cover.mp3',
      })
    })
    try {
      const { result } = renderHook(() => usePlayerBarSurface(0))
      expect(result.current).toBe(DEFAULT_PLAYER_BAR_SURFACE)
    } finally {
      act(() => {
        useCoverStore.setState({
          colors: prevColors,
          path: prevPath,
          colorsPath: prevColorsPath,
        })
      })
    }
  })

  it('无封面且路径未对齐时首帧回退底边栏默认表面色，不出现空串', () => {
    const prevColors = useCoverStore.getState().colors
    const prevPath = useCoverStore.getState().path
    const prevColorsPath = useCoverStore.getState().colorsPath
    act(() => {
      useCoverStore.setState({
        colors: { ...prevColors, playerBar: null },
        path: null,
        colorsPath: null,
      })
    })
    try {
      const { result } = renderHook(() => usePlayerBarSurface())
      expect(result.current).toBe(DEFAULT_PLAYER_BAR_SURFACE)
    } finally {
      act(() => {
        useCoverStore.setState({
          colors: prevColors,
          path: prevPath,
          colorsPath: prevColorsPath,
        })
      })
    }
  })

  it('raisedPlayerBarSurface 生成更亮一档的派生色，非法输入回退', () => {
    const raised = raisedPlayerBarSurface('#102030')
    expect(raised).toMatch(/^#[0-9a-f]{6}$/i)
    expect(raised).not.toBe('#102030')
    expect(raisedPlayerBarSurface('not-a-color', 0.05, '#222222')).toBe('#222222')
    vi.restoreAllMocks()
  })
})

describe('usePlayerBarSurfaceVars', () => {
  afterEach(() => {
    act(() => {
      useBackgroundStore.setState({ mode: 'gradient-1', glass: false })
    })
  })

  it('平面主题且未开玻璃时注入底栏深度的 --surface-2 / --surface-3', () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#102030' } })
      useBackgroundStore.setState({ mode: 'plane-1', glass: false })
    })
    try {
      const { result } = renderHook(() => usePlayerBarSurfaceVars(0))
      const vars = result.current as Record<string, string>
      expect(vars['--surface-2']).toBe('#102030')
      expect(vars['--surface-3']).toMatch(/^#[0-9a-f]{6}$/i)
    } finally {
      act(() => {
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('渐变 / 模糊主题把表面交给主题壳层 CSS，返回空对象', () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#102030' } })
      useBackgroundStore.setState({ mode: 'gradient-2', glass: false })
    })
    try {
      const { result } = renderHook(() => usePlayerBarSurfaceVars())
      expect(result.current).toEqual({})
    } finally {
      act(() => {
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('平面主题但开启玻璃时同样返回空对象，表面交给毛玻璃壳层派生', () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#102030' } })
      useBackgroundStore.setState({ mode: 'plane-1', glass: true })
    })
    try {
      const { result } = renderHook(() => usePlayerBarSurfaceVars())
      expect(result.current).toEqual({})
    } finally {
      act(() => {
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })
})
