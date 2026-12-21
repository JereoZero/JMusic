import { describe, it, expect, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useCoverStore } from '../../stores/coverStore'
import {
  usePlayerBarSurface,
  raisedPlayerBarSurface,
  DEFAULT_PLAYER_BAR_SURFACE,
} from '../usePlayerBarSurface'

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

  it('raisedPlayerBarSurface 生成更亮一档的派生色，非法输入回退', () => {
    const raised = raisedPlayerBarSurface('#102030')
    expect(raised).toMatch(/^#[0-9a-f]{6}$/i)
    expect(raised).not.toBe('#102030')
    expect(raisedPlayerBarSurface('not-a-color', 0.05, '#222222')).toBe('#222222')
    vi.restoreAllMocks()
  })
})
