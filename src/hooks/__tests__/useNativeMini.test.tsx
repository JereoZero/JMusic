import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  invokeRaw: vi.fn(),
  win: {
    hide: vi.fn(),
    show: vi.fn(),
    setFocus: vi.fn(),
  },
  listen: vi.fn(),
  handlers: new Map<string, (event: { payload: unknown }) => void>(),
  player: {
    currentSong: {
      path: '/music/demo.flac',
      title: 'Demo Song',
      artist: 'Demo Artist',
    },
    isPlaying: false,
    togglePlay: vi.fn(),
  },
}))

vi.mock('../../utils/platform', () => ({ isMacOS: true }))
vi.mock('../../api/core', () => ({ invokeRaw: (...args: unknown[]) => mocks.invokeRaw(...args) }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => mocks.win,
}))
vi.mock('@tauri-apps/api/event', () => ({
  listen: (event: string, handler: (e: { payload: unknown }) => void) => {
    mocks.handlers.set(event, handler)
    return Promise.resolve(vi.fn())
  },
}))
vi.mock('../useSongCover', () => ({
  useRetainedSongCover: () => ({ cover: 'QUJD', isLoading: false, isSettled: true }),
}))
vi.mock('../../stores/coverStore', () => ({
  useCoverStore: (selector: (state: { colors: { main: string } }) => unknown) =>
    selector({ colors: { main: '#336699' } }),
}))
vi.mock('../../stores/playerStore', () => ({
  usePlayerStore: Object.assign(
    (selector: (state: typeof mocks.player) => unknown) => selector(mocks.player),
    { getState: () => mocks.player }
  ),
}))

import { useNativeMiniBridge, useNativeMiniCapability } from '../useNativeMini'

describe('useNativeMiniCapability', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.handlers.clear()
    mocks.player.isPlaying = false
    mocks.win.hide.mockResolvedValue(undefined)
    mocks.win.show.mockResolvedValue(undefined)
    mocks.win.setFocus.mockResolvedValue(undefined)
  })

  it('Rust 报告已加载时标记原生 Mini 可用', async () => {
    mocks.invokeRaw.mockResolvedValue({
      supported: true,
      loaded: true,
      available: true,
      error: null,
      abiVersion: 1,
    })
    const { result } = renderHook(() => useNativeMiniCapability())
    await waitFor(() => expect(result.current.checked).toBe(true))
    expect(result.current.available).toBe(true)
    expect(result.current.error).toBeNull()
    expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_status')
  })

  it('加载失败时回退为不可用', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.invokeRaw.mockResolvedValue({
      supported: true,
      loaded: false,
      available: false,
      error: 'dylib missing',
    })
    const { result } = renderHook(() => useNativeMiniCapability())
    await waitFor(() => expect(result.current.checked).toBe(true))
    expect(result.current.available).toBe(false)
    expect(result.current.error).toBe('dylib missing')
    warnSpy.mockRestore()
  })
})

describe('useNativeMiniBridge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.handlers.clear()
    mocks.player.isPlaying = false
    mocks.win.hide.mockResolvedValue(undefined)
    mocks.win.show.mockResolvedValue(undefined)
    mocks.win.setFocus.mockResolvedValue(undefined)
    mocks.invokeRaw.mockResolvedValue(true)
  })

  it('进入 Mini 时显示原生面板、隐藏主窗口，退出时隐藏面板并恢复主窗口', async () => {
    const onExit = vi.fn()
    const onFailure = vi.fn()
    const { rerender, unmount } = renderHook(
      ({ enabled, visible }) => useNativeMiniBridge({ enabled, visible, onExit, onFailure }),
      { initialProps: { enabled: true, visible: true } }
    )

    await waitFor(() => expect(mocks.win.hide).toHaveBeenCalledTimes(1))
    expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_show', {
      snapshot: {
        title: 'Demo Song',
        artist: 'Demo Artist',
        isPlaying: false,
        coverDataUrl: 'data:image/jpeg;base64,QUJD',
        accentColor: '#336699',
      },
    })
    expect(mocks.invokeRaw).toHaveBeenCalledWith(
      'native_mini_update',
      expect.objectContaining({ snapshot: expect.objectContaining({ title: 'Demo Song' }) })
    )
    expect(onFailure).not.toHaveBeenCalled()

    rerender({ enabled: true, visible: false })
    await waitFor(() => expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_hide'))
    await waitFor(() => expect(mocks.win.show).toHaveBeenCalled())
    expect(mocks.win.setFocus).toHaveBeenCalled()
    unmount()
  })

  it('回传 toggle_play / exit 动作并复用现有播放与退出逻辑', async () => {
    const onExit = vi.fn()
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit, onFailure: vi.fn() })
    )
    await waitFor(() => expect(mocks.handlers.has('native_mini_action')).toBe(true))
    const handler = mocks.handlers.get('native_mini_action')!

    act(() => handler({ payload: { action: 'toggle_play' } }))
    expect(mocks.player.togglePlay).toHaveBeenCalledTimes(1)
    act(() => handler({ payload: { action: 'exit' } }))
    expect(onExit).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('原生 show 返回失败时触发回退回调且不隐藏主窗口', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onFailure = vi.fn()
    mocks.invokeRaw.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === 'native_mini_show' ? false : true)
    )
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit: vi.fn(), onFailure })
    )
    await waitFor(() => expect(onFailure).toHaveBeenCalledTimes(1))
    expect(mocks.win.hide).not.toHaveBeenCalled()
    expect(mocks.invokeRaw).not.toHaveBeenCalledWith('native_mini_hide')
    warnSpy.mockRestore()
    unmount()
  })
})
