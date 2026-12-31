import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  invokeRaw: vi.fn(),
  win: {
    hide: vi.fn(),
    show: vi.fn(),
    setFocus: vi.fn(),
    unminimize: vi.fn(),
  },
  listen: vi.fn(),
  handlers: new Map<string, (event: { payload: unknown }) => void>(),
  subscribe: vi.fn(),
  player: {
    currentSong: {
      path: '/music/demo.flac',
      title: 'Demo Song',
      artist: 'Demo Artist',
      duration: 180,
    } as {
      path: string
      title: string
      artist: string
      duration?: number
      album?: string
      album_artist?: string
    } | null,
    coverPath: undefined as string | undefined,
    isPlaying: false,
    currentTime: 0,
    duration: 180,
    togglePlay: vi.fn(),
    playNext: vi.fn(),
    playPrev: vi.fn(),
    seek: vi.fn(),
    playSongAtIndex: vi.fn(),
  },
  queue: {
    queue: [
      { path: '/music/demo.flac', title: 'Demo Song', artist: 'Demo Artist' },
      { path: '/music/next.flac', title: 'Next Song', artist: 'Next Artist' },
    ] as Array<{ path: string; title: string; artist?: string; duration?: number }>,
    currentIndex: 0,
    cyclePlayMode: vi.fn(),
  },
  miniQueue: {
    open: false,
    setOpen: vi.fn(),
  },
  toggleSongLike: vi.fn(),
  openAddSongsDialog: vi.fn(),
  showMiniSongMenu: vi.fn(),
  reportFrontendLog: vi.fn(),
  lyricWindow: {
    lines: ['第一句', '第二句', '第三句'],
    activeIndex: 1,
    hasLyrics: true,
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
  useRetainedSongCover: (path?: string) => {
    mocks.player.coverPath = path
    return { cover: 'QUJD', isLoading: false, isSettled: true }
  },
}))
vi.mock('../useCurrentLyricLine', () => ({
  useCurrentLyricWindow: () => mocks.lyricWindow,
}))
vi.mock('../../stores/themeStore', () => ({
  useThemeStore: (selector: (state: { primary: string }) => unknown) =>
    selector({ primary: '#336699' }),
  selectPrimaryColor: (state: { primary: string }) => state.primary,
}))
vi.mock('../../stores/libraryStore', async () => {
  const { createStoreMock } = await import('../../test/storeMocks')
  return {
    useLibraryStore: createStoreMock({
      likedPaths: new Set(['/music/demo.flac']),
    }),
  }
})
vi.mock('../../stores/playQueueStore', () => ({
  usePlayerSettingsStore: (selector: (state: { settings: { playMode: string } }) => unknown) =>
    selector({ settings: { playMode: 'shuffle' } }),
  usePlayQueueStore: Object.assign(
    (selector: (state: typeof mocks.queue) => unknown) => selector(mocks.queue),
    { getState: () => mocks.queue }
  ),
}))
vi.mock('../../stores/miniLyricsStore', () => ({
  useMiniLyricsStore: Object.assign(
    (selector: (state: { open: boolean }) => unknown) => selector({ open: true }),
    { getState: () => ({ open: true, setOpen: vi.fn() }) }
  ),
}))
vi.mock('../../stores/miniQueueStore', () => ({
  useMiniQueueStore: Object.assign(
    (selector: (state: { open: boolean }) => unknown) => selector(mocks.miniQueue),
    { getState: () => mocks.miniQueue }
  ),
}))
vi.mock('../../stores/playerStore', () => ({
  usePlayerStore: Object.assign(
    (selector: (state: typeof mocks.player) => unknown) => selector(mocks.player),
    {
      getState: () => mocks.player,
      subscribe: (listener: unknown) => {
        mocks.subscribe(listener)
        return () => {}
      },
    }
  ),
}))
vi.mock('../../utils/songActions', () => ({
  toggleSongLike: (...args: unknown[]) => mocks.toggleSongLike(...args),
  openAddSongsDialog: (...args: unknown[]) => mocks.openAddSongsDialog(...args),
}))
vi.mock('../../utils/miniContextMenu', () => ({
  showMiniSongMenu: (...args: unknown[]) => mocks.showMiniSongMenu(...args),
}))
vi.mock('../../utils/diagnostics', () => ({
  reportFrontendLog: (...args: unknown[]) => mocks.reportFrontendLog(...args),
}))

import { NATIVE_MINI_OUT_MS, useNativeMiniBridge, useNativeMiniCapability } from '../useNativeMini'
import { clearAlbumCoverPathRegistry, syncAlbumCoverPaths } from '../../utils/albumCoverCache'
import { useLibraryStore } from '../../stores/libraryStore'

function resetMocks() {
  vi.clearAllMocks()
  mocks.handlers.clear()
  mocks.player.isPlaying = false
  mocks.player.currentTime = 0
  mocks.player.duration = 180
  mocks.player.currentSong = {
    path: '/music/demo.flac',
    title: 'Demo Song',
    artist: 'Demo Artist',
    duration: 180,
  }
  mocks.player.coverPath = undefined
  mocks.player.togglePlay.mockResolvedValue(undefined)
  mocks.player.playNext.mockResolvedValue(undefined)
  mocks.player.playPrev.mockResolvedValue(undefined)
  mocks.player.seek.mockResolvedValue(undefined)
  mocks.player.playSongAtIndex.mockImplementation(() => undefined)
  mocks.queue.currentIndex = 0
  mocks.queue.cyclePlayMode.mockReturnValue('hot')
  mocks.miniQueue.open = false
  mocks.miniQueue.setOpen.mockImplementation((open: boolean) => {
    mocks.miniQueue.open = open
  })
  mocks.toggleSongLike.mockResolvedValue(undefined)
  mocks.showMiniSongMenu.mockResolvedValue(undefined)
  mocks.win.hide.mockResolvedValue(undefined)
  mocks.win.show.mockResolvedValue(undefined)
  mocks.win.setFocus.mockResolvedValue(undefined)
  mocks.win.unminimize.mockResolvedValue(undefined)
  mocks.invokeRaw.mockResolvedValue(true)
}

function expectedSnapshot() {
  return {
    title: 'Demo Song',
    artist: 'Demo Artist',
    isPlaying: false,
    coverDataUrl: 'data:image/jpeg;base64,QUJD',
    accentColor: '#336699',
    isLiked: true,
    playMode: 'shuffle',
    showLyrics: true,
    lyrics: ['第一句', '第二句', '第三句'],
    activeLyricIndex: 1,
    hasLyrics: true,
    showQueue: false,
    duration: 180,
  }
}

describe('libraryStore mock', () => {
  it('通过共享 createStoreMock 暴露 getState', () => {
    expect(useLibraryStore.getState().likedPaths.has('/music/demo.flac')).toBe(true)
  })
})

describe('useNativeMiniCapability', () => {
  beforeEach(resetMocks)

  it('Rust 报告已加载时标记原生 Mini 可用', async () => {
    mocks.invokeRaw.mockResolvedValue({
      supported: true,
      loaded: true,
      available: true,
      error: null,
      abiVersion: 4,
    })
    const { result } = renderHook(() => useNativeMiniCapability())
    await waitFor(() => expect(result.current.checked).toBe(true))
    expect(result.current.available).toBe(true)
    expect(result.current.error).toBeNull()
    expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_status')
  })

  it('加载失败时回退为不可用并写入持久日志', async () => {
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
    expect(mocks.reportFrontendLog).toHaveBeenCalledWith(
      'WARN',
      'native-mini 不可用，使用 React Mini',
      'dylib missing'
    )
    warnSpy.mockRestore()
  })
})

describe('useNativeMiniBridge', () => {
  beforeEach(resetMocks)

  it('进入 Mini 时展示完整快照、隐藏主窗口，退出时隐藏面板并恢复主窗口', async () => {
    const onExit = vi.fn()
    const onFailure = vi.fn()
    const { rerender, unmount } = renderHook(
      ({ enabled, visible }) => useNativeMiniBridge({ enabled, visible, onExit, onFailure }),
      { initialProps: { enabled: true, visible: true } }
    )

    await waitFor(() => expect(mocks.win.hide).toHaveBeenCalledTimes(1))
    const showCall = mocks.invokeRaw.mock.calls.find(([cmd]) => cmd === 'native_mini_show')
    expect(showCall?.[1]).toEqual({ snapshot: expectedSnapshot() })
    expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_update', {
      snapshot: expectedSnapshot(),
    })
    expect(onFailure).not.toHaveBeenCalled()

    rerender({ enabled: true, visible: false })
    await waitFor(() => expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_hide'))
    await waitFor(() => expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_reveal_main'))
    expect(mocks.win.show).not.toHaveBeenCalled()
    expect(mocks.win.unminimize).toHaveBeenCalled()
    expect(mocks.win.setFocus).toHaveBeenCalled()
    unmount()
  })

  it('原生 exit 携带 Mini 与主窗 Cocoa frame 时按相对位置计算方向性展开锚点', async () => {
    const onExit = vi.fn()
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit, onFailure: vi.fn() })
    )
    await waitFor(() => expect(mocks.win.hide).toHaveBeenCalledTimes(1))
    const handler = mocks.handlers.get('native_mini_action')!

    act(() =>
      handler({
        payload: {
          action: 'exit',
          miniFrame: { x: 0, y: 720, width: 280, height: 280 },
          mainFrame: { x: 200, y: 100, width: 1000, height: 700 },
        },
      })
    )
    expect(onExit).toHaveBeenCalledTimes(1)
    const motion = onExit.mock.calls[0]?.[0]
    expect(motion).toBeDefined()
    expect(motion.originX).toBeLessThan(0.2)
    expect(motion.originY).toBeLessThan(0.2)
    expect(motion.shiftX).toBeLessThan(0)
    expect(motion.shiftY).toBeLessThan(0)
    unmount()
  })

  it('原生 Mini 快照与主界面共用专辑代表曲目封面路径', async () => {
    const albumSong = {
      id: 'demo',
      path: '/music/demo.flac',
      title: 'Demo Song',
      artist: 'Demo Artist',
      album: '共享专辑',
      album_artist: 'Demo Artist',
      duration: 180,
      created_at: '2026-01-01T00:00:00Z',
    }
    const primarySong = {
      ...albumSong,
      id: 'primary',
      title: 'Primary Song',
      path: '/music/primary.flac',
    }
    syncAlbumCoverPaths([primarySong, albumSong])
    mocks.player.currentSong = albumSong
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit: vi.fn(), onFailure: vi.fn() })
    )

    expect(mocks.player.coverPath).toBe(primarySong.path)
    unmount()
    clearAlbumCoverPathRegistry()
  })

  it('队列打开时快照携带精简队列与当前下标', async () => {
    mocks.miniQueue.open = true
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit: vi.fn(), onFailure: vi.fn() })
    )
    await waitFor(() => expect(mocks.win.hide).toHaveBeenCalledTimes(1))
    const showCall = mocks.invokeRaw.mock.calls.find(([cmd]) => cmd === 'native_mini_show')
    expect(showCall?.[1].snapshot).toMatchObject({
      showQueue: true,
      queueIndex: 0,
      queue: [
        { title: 'Demo Song', artist: 'Demo Artist' },
        { title: 'Next Song', artist: 'Next Artist' },
      ],
    })
    unmount()
  })

  it('回传全套动作并复用现有播放、队列、喜欢与右键菜单逻辑', async () => {
    const onExit = vi.fn()
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit, onFailure: vi.fn() })
    )
    await waitFor(() => expect(mocks.handlers.has('native_mini_action')).toBe(true))
    const handler = mocks.handlers.get('native_mini_action')!

    act(() => handler({ payload: { action: 'toggle_play' } }))
    expect(mocks.player.togglePlay).toHaveBeenCalledTimes(1)

    act(() => handler({ payload: { action: 'play_next' } }))
    expect(mocks.player.playNext).toHaveBeenCalledTimes(1)

    act(() => handler({ payload: { action: 'play_prev' } }))
    expect(mocks.player.playPrev).toHaveBeenCalledTimes(1)

    act(() => handler({ payload: { action: 'cycle_play_mode' } }))
    expect(mocks.queue.cyclePlayMode).toHaveBeenCalledTimes(1)

    act(() => handler({ payload: { action: 'toggle_like' } }))
    expect(mocks.toggleSongLike).toHaveBeenCalledWith('/music/demo.flac')

    act(() => handler({ payload: { action: 'seek', fraction: 0.5 } }))
    expect(mocks.player.seek).toHaveBeenCalledWith(90)

    act(() => handler({ payload: { action: 'play_queue_index', index: 1 } }))
    expect(mocks.player.playSongAtIndex).toHaveBeenCalledWith(1)

    act(() => handler({ payload: { action: 'hide_queue' } }))
    expect(mocks.miniQueue.setOpen).toHaveBeenCalledWith(false)

    act(() => handler({ payload: { action: 'context_menu', x: 12, y: 34 } }))
    expect(mocks.showMiniSongMenu).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/music/demo.flac' }),
      expect.objectContaining({ x: 12, y: 34 })
    )

    act(() => handler({ payload: { action: 'exit' } }))
    expect(onExit).toHaveBeenCalledTimes(1)

    // macOS 原生 Mini 的「最小化」必须操作 SwiftUI 面板，而不是被隐藏的主窗口
    const menuOptions = mocks.showMiniSongMenu.mock.calls[0]?.[1] as {
      onCreatePlaylist?: () => void
      onMinimize?: () => void
    }
    expect(typeof menuOptions.onMinimize).toBe('function')
    act(() => menuOptions.onMinimize?.())
    expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_minimize')

    // 原生 Mini 隐藏主窗口时「新建歌单…」先写入表单状态再退出回主界面
    act(() => menuOptions.onCreatePlaylist?.())
    expect(mocks.openAddSongsDialog).toHaveBeenCalledWith(
      ['/music/demo.flac'],
      { left: 12, top: 34, right: 12, bottom: 34 },
      true
    )
    expect(onExit).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('播放进度通过独立轻量命令推送', async () => {
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit: vi.fn(), onFailure: vi.fn() })
    )
    await waitFor(() => expect(mocks.win.hide).toHaveBeenCalledTimes(1))
    expect(mocks.subscribe).toHaveBeenCalled()
    const listener = mocks.subscribe.mock.calls[0]?.[0] as (
      state: typeof mocks.player,
      prev: typeof mocks.player
    ) => void

    const prevState = { ...mocks.player }
    mocks.player.currentTime = 42
    act(() => {
      listener(mocks.player, prevState)
    })
    await waitFor(() =>
      expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_progress', {
        position: 42,
        duration: 180,
      })
    )
    unmount()
  })

  it('原生 show 返回失败时落日志、隐藏面板并触发回退回调且不隐藏主窗口', async () => {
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
    expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_hide')
    expect(mocks.reportFrontendLog).toHaveBeenCalledWith(
      'WARN',
      'native-mini 显示失败，回退 React Mini',
      expect.stringContaining('显示未返回成功')
    )
    warnSpy.mockRestore()
    unmount()
  })

  it('运行期状态更新失败时隐藏面板、恢复并聚焦主窗口并触发回退回调', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onFailure = vi.fn()
    let updateCalls = 0
    mocks.invokeRaw.mockImplementation((cmd: string) => {
      if (cmd === 'native_mini_update') {
        updateCalls += 1
        return Promise.resolve(updateCalls === 1)
      }
      return Promise.resolve(true)
    })
    const { rerender, unmount } = renderHook(
      ({ enabled, visible }) =>
        useNativeMiniBridge({ enabled, visible, onExit: vi.fn(), onFailure }),
      { initialProps: { enabled: true, visible: true } }
    )
    await waitFor(() => expect(mocks.win.hide).toHaveBeenCalledTimes(1))

    mocks.miniQueue.open = true
    rerender({ enabled: true, visible: true })
    await waitFor(() => expect(onFailure).toHaveBeenCalledTimes(1))

    expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_hide')
    await waitFor(() => expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_reveal_main'))
    expect(mocks.win.show).not.toHaveBeenCalled()
    expect(mocks.win.unminimize).toHaveBeenCalled()
    expect(mocks.win.setFocus).toHaveBeenCalled()
    expect(mocks.reportFrontendLog).toHaveBeenCalledWith(
      'WARN',
      'native-mini 状态更新失败，回退 React Mini',
      expect.stringContaining('更新未返回成功')
    )
    warnSpy.mockRestore()
    unmount()
  })

  it('show 在途时卸载会取消后续流程并隐藏已创建的原生面板，不隐藏主窗口', async () => {
    const deferred: { resolve: ((ok: boolean) => void) | null } = { resolve: null }
    mocks.invokeRaw.mockImplementation((cmd: string) => {
      if (cmd === 'native_mini_show') {
        return new Promise<boolean>((resolve) => {
          deferred.resolve = resolve
        })
      }
      return Promise.resolve(true)
    })
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit: vi.fn(), onFailure: vi.fn() })
    )
    await waitFor(() => expect(deferred.resolve).not.toBeNull())
    unmount()
    deferred.resolve?.(true)
    await waitFor(() => expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_hide'))
    expect(mocks.win.hide).not.toHaveBeenCalled()
  })

  it('原生面板回传 exit 时立即恢复主窗口并回调退出，不等 React 过渡完成', async () => {
    const onExit = vi.fn()
    const { unmount } = renderHook(() =>
      useNativeMiniBridge({ enabled: true, visible: true, onExit, onFailure: vi.fn() })
    )
    await waitFor(() => expect(mocks.win.hide).toHaveBeenCalledTimes(1))
    expect(mocks.handlers.has('native_mini_action')).toBe(true)
    const handler = mocks.handlers.get('native_mini_action')!

    mocks.win.show.mockClear()
    mocks.win.unminimize.mockClear()
    mocks.win.setFocus.mockClear()

    act(() => handler({ payload: { action: 'exit' } }))
    expect(onExit).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_reveal_main'))
    expect(mocks.win.show).not.toHaveBeenCalled()
    expect(mocks.win.unminimize).toHaveBeenCalledTimes(1)
    expect(mocks.win.setFocus).toHaveBeenCalled()
    unmount()
  })

  it('进入 Mini 时主窗口在退场动画结束后才隐藏，避免两窗硬切', async () => {
    vi.useFakeTimers()
    try {
      const { unmount } = renderHook(() =>
        useNativeMiniBridge({ enabled: true, visible: true, onExit: vi.fn(), onFailure: vi.fn() })
      )
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_update', {
        snapshot: expectedSnapshot(),
      })
      expect(mocks.win.hide).not.toHaveBeenCalled()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(NATIVE_MINI_OUT_MS - 1)
      })
      expect(mocks.win.hide).not.toHaveBeenCalled()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      expect(mocks.win.hide).toHaveBeenCalledTimes(1)
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('退场等待期间退出 Mini 会取消主窗口隐藏并恢复主窗口', async () => {
    vi.useFakeTimers()
    try {
      const { rerender, unmount } = renderHook(
        ({ enabled, visible }) =>
          useNativeMiniBridge({ enabled, visible, onExit: vi.fn(), onFailure: vi.fn() }),
        { initialProps: { enabled: true, visible: true } }
      )
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(mocks.win.hide).not.toHaveBeenCalled()

      rerender({ enabled: true, visible: false })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_hide')
      expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_reveal_main')

      await act(async () => {
        await vi.advanceTimersByTimeAsync(NATIVE_MINI_OUT_MS + 20)
      })
      expect(mocks.win.hide).not.toHaveBeenCalled()
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('原生淡入命令返回 false 时回退 win.show 恢复主窗口', async () => {
    mocks.invokeRaw.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === 'native_mini_reveal_main' ? false : true)
    )
    const { rerender, unmount } = renderHook(
      ({ enabled, visible }) =>
        useNativeMiniBridge({ enabled, visible, onExit: vi.fn(), onFailure: vi.fn() }),
      { initialProps: { enabled: true, visible: true } }
    )
    await waitFor(() => expect(mocks.win.hide).toHaveBeenCalledTimes(1))

    rerender({ enabled: false, visible: true })
    await waitFor(() => expect(mocks.win.show).toHaveBeenCalledTimes(1))
    expect(mocks.invokeRaw).toHaveBeenCalledWith('native_mini_reveal_main')
    expect(mocks.win.unminimize).toHaveBeenCalled()
    expect(mocks.win.setFocus).toHaveBeenCalled()
    unmount()
  })
})
