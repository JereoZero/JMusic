import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useAlbumSurfaceBase, __resetAlbumSurfaceChannelForTests } from '../albumSurfaceChannel'
import {
  setPrimaryColorTarget,
  __getPrimaryColorChannelForTests,
  __resetPrimaryColorChannelForTests,
} from '../primaryColorChannel'
import { useSmoothedColor } from '../useSmoothedColor'
import { useCoverStore } from '../../stores/coverStore'
import { REDUCED_MOTION_QUERY } from '../../utils/accessibilityPreferences'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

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

describe('运行中切换减少动态效果：中止 JS 颜色过渡并立即落最终值', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
    __resetAlbumSurfaceChannelForTests()
    __resetPrimaryColorChannelForTests()
    document.documentElement.style.removeProperty('--primary-color')
    useCoverStore.setState(INITIAL_COVER_STATE)
  })

  afterEach(() => {
    __resetAlbumSurfaceChannelForTests()
    __resetPrimaryColorChannelForTests()
    useCoverStore.setState(INITIAL_COVER_STATE)
    document.documentElement.style.removeProperty('--primary-color')
    vi.useRealTimers()
  })

  it('专辑表面色通道（albumSurfaceChannel）立即跳到最终表面色', () => {
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false })
    act(() => {
      useCoverStore.setState({
        path: '/music/a.flac',
        colorsPath: '/music/a.flac',
        colors: { ...INITIAL_COVER_STATE.colors, playerBar: '#102030' },
      })
    })
    const { result } = renderHook(() => useAlbumSurfaceBase(320))
    expect(result.current).toBe('#102030')

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        colorsPath: '/music/b.flac',
        colors: { ...INITIAL_COVER_STATE.colors, playerBar: '#302010' },
      })
    })
    expect(result.current).not.toBe('#302010')

    act(() => {
      media.setMatches(REDUCED_MOTION_QUERY, true)
    })
    expect(result.current).toBe('#302010')
    expect(media.modernListenerCount(REDUCED_MOTION_QUERY)).toBe(0)
  })

  it('主色通道（primaryColorChannel）立即把根变量落定到最终主色', () => {
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false })
    setPrimaryColorTarget('#00acff')
    setPrimaryColorTarget('#ff8a00', { duration: 320 })
    expect(__getPrimaryColorChannelForTests()).toBe('#00acff')

    media.setMatches(REDUCED_MOTION_QUERY, true)
    expect(__getPrimaryColorChannelForTests()).toBe('#ff8a00')
    expect(document.documentElement.style.getPropertyValue('--primary-color')).toBe('#ff8a00')
    expect(media.modernListenerCount(REDUCED_MOTION_QUERY)).toBe(0)
  })

  it('useSmoothedColor 立即跳到目标色，不继续逐帧插值', () => {
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false })
    const { result, rerender } = renderHook(
      ({ target }) => useSmoothedColor(target, '#000000', 1000),
      {
        initialProps: { target: '#1f5f8b' },
      }
    )
    rerender({ target: '#8b3a1f' })
    expect(result.current).toBe('#1f5f8b')

    act(() => {
      media.setMatches(REDUCED_MOTION_QUERY, true)
    })
    expect(result.current).toBe('#8b3a1f')
  })
})
