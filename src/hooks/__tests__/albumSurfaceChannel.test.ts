import { describe, it, expect, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useCoverStore } from '../../stores/coverStore'
import { useAlbumSurfaceBase, __resetAlbumSurfaceChannelForTests } from '../albumSurfaceChannel'
import { DEFAULT_PLAYER_BAR_SURFACE } from '../usePlayerBarSurface'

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

describe('albumSurfaceChannel 单例驱动器', () => {
  it('首次订阅直接采用当前 coverStore 的底栏色，不做首帧淡入', () => {
    act(() => {
      useCoverStore.setState({
        path: '/music/a.flac',
        colorsPath: '/music/a.flac',
        colors: { ...INITIAL_COVER_STATE.colors, playerBar: '#231712' },
      })
    })
    const { result } = renderHook(() => useAlbumSurfaceBase())
    expect(result.current).toBe('#231712')
  })

  it('多个订阅者共享同一份快照：切歌后两者都平滑到同一目标色', async () => {
    act(() => {
      useCoverStore.setState({
        path: '/music/a.flac',
        colorsPath: '/music/a.flac',
        colors: { ...INITIAL_COVER_STATE.colors, playerBar: '#102030' },
      })
    })
    const first = renderHook(() => useAlbumSurfaceBase(120))
    const second = renderHook(() => useAlbumSurfaceBase(120))
    expect(first.result.current).toBe('#102030')
    expect(second.result.current).toBe('#102030')

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        colorsPath: '/music/b.flac',
        colors: { ...INITIAL_COVER_STATE.colors, playerBar: '#302010' },
      })
    })
    await waitFor(
      () => {
        expect(first.result.current).toBe('#302010')
        expect(second.result.current).toBe('#302010')
      },
      { timeout: 1200 }
    )
  })

  it('目标为 null（新歌取色未完成）时保持当前显示色', async () => {
    act(() => {
      useCoverStore.setState({
        path: '/music/a.flac',
        colorsPath: '/music/a.flac',
        colors: { ...INITIAL_COVER_STATE.colors, playerBar: '#102030' },
      })
    })
    const { result } = renderHook(() => useAlbumSurfaceBase())
    expect(result.current).toBe('#102030')

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        colorsPath: null,
        colors: { ...INITIAL_COVER_STATE.colors, playerBar: null },
      })
    })
    expect(result.current).toBe('#102030')
  })

  it('清空队列（没有当前歌曲）后回落默认表面色，不残留上一首颜色', async () => {
    act(() => {
      useCoverStore.setState({
        path: '/music/a.flac',
        colorsPath: '/music/a.flac',
        colors: { ...INITIAL_COVER_STATE.colors, playerBar: '#102030' },
      })
    })
    const { result } = renderHook(() => useAlbumSurfaceBase(120))
    expect(result.current).toBe('#102030')

    act(() => {
      useCoverStore.setState({
        path: null,
        colors: INITIAL_COVER_STATE.colors,
        colorsPath: null,
      })
    })
    await waitFor(() => expect(result.current).toBe(DEFAULT_PLAYER_BAR_SURFACE), {
      timeout: 1200,
    })
  })

  it('无封面且路径未对齐时首帧回退默认表面色，不出现空串', () => {
    const { result } = renderHook(() => useAlbumSurfaceBase())
    expect(result.current).toBe(DEFAULT_PLAYER_BAR_SURFACE)
  })
})
