import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '../test/utils'
import { createTauriCoreMock } from '../test/tauriMocks'
import { IS_PRO_EDITION } from '../config/edition'
import App from '../App'

// 完整 App 首屏在 jsdom 下冷启动可达 4 秒以上；单独放宽等待上限，避免与断言无关的超时抖动
const APP_STARTUP_WAIT = { timeout: 15_000 }

// ---------------------------------------------------------------------------
// Mock 声明（vi.mock 会被提升到文件顶部，工厂内只能引用 vi.hoisted 的变量）
// ---------------------------------------------------------------------------
const { toastMock, toastErrorMock, toastWarningMock, trackInitialLibraryLoadMock } = vi.hoisted(
  () => ({
    toastMock: vi.fn(),
    toastErrorMock: vi.fn(),
    toastWarningMock: vi.fn(),
    trackInitialLibraryLoadMock: vi.fn(),
  })
)

// 原生材质失败回退与相关 store 状态（可在单个用例中调整）
const { uiState, backgroundState, coreInvokeMock } = vi.hoisted(() => ({
  uiState: {
    scale: 1,
    sidebarCollapsed: false,
    developerMode: false,
    setQueuePanelOpen: vi.fn(),
  },
  backgroundState: {
    mode: 'gradient',
    setMode: vi.fn(),
    hiddenFeatures: { 'native-material': true } as Record<string, boolean>,
    glass: true,
  },
  coreInvokeMock: vi.fn((..._args: unknown[]) => Promise.resolve({ success: true, data: null })),
}))

// 曲库 store：启动加载用到的五个 fetch 动作由测试控制 resolve / reject；
// 同时提供 useStartupWarmup 通过 getState/subscribe 读取的预热字段。
const { libraryFetchFns } = vi.hoisted(() => ({
  libraryFetchFns: {
    songs: [] as unknown[],
    likedPaths: new Set<string>(),
    hiddenPaths: new Set<string>(),
    playCounts: new Map<string, number>(),
    lastPlayedAt: new Map<string, number>(),
    artistCovers: {} as Record<string, string>,
    isLoading: false,
    fetchSongs: vi.fn(),
    fetchSongsAfterScan: vi.fn(),
    fetchLikedPaths: vi.fn(),
    fetchHiddenPaths: vi.fn(),
    fetchPlayCounts: vi.fn(),
    fetchArtistCovers: vi.fn(),
  },
}))

vi.mock('sonner', () => ({
  Toaster: () => null,
  toast: Object.assign(toastMock, { error: toastErrorMock, warning: toastWarningMock }),
}))

// 重型子组件一律 no-op，避免整树渲染拉入视图 / 播放器 / 菜单等实现
vi.mock('../components/Sidebar', () => ({ default: () => null }))
vi.mock('../components/PlayerBar', () => ({ default: () => null }))
vi.mock('../components/SongContextMenu', () => ({ default: () => null }))
vi.mock('../components/PlaylistPickerPopover', () => ({ default: () => null }))
vi.mock('../components/WindowControls', () => ({ default: () => null }))
vi.mock('../components/ErrorBoundary', () => ({
  default: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock('../components/AlbumSurfaceThemeSync', () => ({ default: () => null }))
vi.mock('../components/ThemeShellSync', () => ({ default: () => null }))
vi.mock('../components/MacFullscreenExitHint', () => ({ default: () => null }))
vi.mock('../components/MainBackground', () => ({
  default: () => <div data-testid="main-background" />,
}))
vi.mock('../components/ContextMenuHoverHint', () => ({ default: () => null }))
vi.mock('../views/LikedView', () => ({ default: () => null }))

// 与启动加载无关的自定义 Hook 做最小桩件
vi.mock('../hooks/useTheme', () => ({ useTheme: () => undefined }))
vi.mock('../hooks/useDragRegion', () => ({ useDragRegion: () => undefined }))
vi.mock('../hooks/useBlankAreaContextHint', () => ({ useBlankAreaContextHint: () => undefined }))
vi.mock('../hooks/useCursorProbe', () => ({ useCursorProbe: () => undefined }))
vi.mock('../hooks/useFileDropImport', () => ({
  useFileDropImport: () => ({ osDragActive: false }),
}))
vi.mock('../hooks/useMiniWindow', () => ({
  useMiniWindow: () => ({ miniReady: false, normalReady: true }),
}))
vi.mock('../hooks/useMiniTransition', () => ({
  useMiniTransition: () => ({
    phase: 'normal',
    enteringNormal: false,
    windowMini: false,
    isMiniActive: false,
    enterMini: vi.fn(),
    exitMini: vi.fn(),
    cancelToNormal: vi.fn(),
    finishNormalEnter: vi.fn(),
  }),
}))
vi.mock('../hooks', () => ({
  useUpdateCheck: () => ({ updateInfo: null, checkUpdate: vi.fn() }),
  CLEAR_SEARCH_EVENT: 'jlocal:clear-search',
  CLOSE_LYRICS_EVENT: 'jlocal:close-lyrics',
  LOCATE_CURRENT_EVENT: 'jlocal:locate-current',
  RESET_SONG_LIST_SCROLL_EVENT: 'jlocal:reset-song-list-scroll',
}))

vi.mock('../stores/libraryStore', async () => {
  const { createStoreMock } = await import('../test/storeMocks')
  return { useLibraryStore: createStoreMock(libraryFetchFns) }
})

vi.mock('../stores/playerStore', async () => {
  const { createStoreMock } = await import('../test/storeMocks')
  const usePlayerStore = createStoreMock({
    togglePlay: vi.fn(),
    playNext: vi.fn(),
    playPrev: vi.fn(),
    setVolume: vi.fn(),
    seek: vi.fn(),
    initMediaSession: vi.fn(),
    restoreLastSong: vi.fn().mockResolvedValue(undefined),
    initEventListeners: vi.fn(),
    cleanupEventListeners: vi.fn(),
    refreshPlaybackSettings: vi.fn().mockResolvedValue(undefined),
    volume: 0.8,
    currentSong: null as null | { path?: string },
    isPlaying: false,
    currentTime: 0,
    duration: 0,
  })
  return { usePlayerStore, trackInitialLibraryLoad: trackInitialLibraryLoadMock }
})

vi.mock('../stores/coverStore', async () => {
  const { createStoreMock } = await import('../test/storeMocks')
  return {
    useCoverStore: createStoreMock({
      path: null as string | null,
      cover: null as string | null,
      xlargeCover: null as string | null,
      colorsPath: null as string | null,
      colors: {},
    }),
    initCoverStore: vi.fn(),
  }
})

vi.mock('../stores/uiStore', async () => {
  const { createStoreMock } = await import('../test/storeMocks')
  return {
    useUiStore: createStoreMock(uiState),
    UI_SCALE_CONFIG: { 1: { zoom: 1 } },
  }
})

vi.mock('../stores/entityNavStore', () => ({
  useEntityNavStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ request: null, consume: vi.fn() }),
}))

vi.mock('../stores/backgroundStore', async () => {
  const { createStoreMock } = await import('../test/storeMocks')
  return { useBackgroundStore: createStoreMock(backgroundState) }
})

// Tauri 事件 / WebView / IPC 桩掉
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(() => Promise.resolve(() => undefined)),
}))
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({ setZoom: vi.fn().mockResolvedValue(undefined) }),
}))
vi.mock('@tauri-apps/api/core', () =>
  createTauriCoreMock({ invoke: (...args) => coreInvokeMock(...args) })
)
// 原生材质仅在 Pro 版 macOS + Mac 液态玻璃主题下触发：本文件其余用例默认 gradient，不影响启动测试
vi.mock('../utils/platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/platform')>()
  return { ...actual, isMacOS: true }
})

beforeEach(() => {
  toastMock.mockClear()
  toastErrorMock.mockClear()
  toastWarningMock.mockClear()
  trackInitialLibraryLoadMock.mockClear()
  uiState.developerMode = false
  backgroundState.mode = 'gradient'
  backgroundState.hiddenFeatures = { 'native-material': true }
  coreInvokeMock.mockReset()
  coreInvokeMock.mockImplementation(() => Promise.resolve({ success: true, data: null }))
  Object.values(libraryFetchFns).forEach((value) => {
    if (vi.isMockFunction(value)) value.mockResolvedValue(undefined)
  })
})

describe('App 启动加载通知', () => {
  it('初始 5 个 fetch 全部成功时，不弹「加载完成」toast，也不弹 error', async () => {
    render(<App />)

    await waitFor(() => {
      expect(libraryFetchFns.fetchSongs).toHaveBeenCalled()
    }, APP_STARTUP_WAIT)
    // 等待成功路径的微任务全部走完
    await act(async () => {
      await Promise.resolve()
    })

    expect(toastMock).not.toHaveBeenCalled()
    expect(toastErrorMock).not.toHaveBeenCalled()
    expect(toastMock).not.toHaveBeenCalledWith('加载完成')
  }, 15_000)

  it('任一初始 fetch 失败时，调用 toast.error 并带上 Error.message', async () => {
    libraryFetchFns.fetchSongs.mockRejectedValue(new Error('曲库初始化失败'))

    render(<App />)

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('曲库初始化失败')
    }, APP_STARTUP_WAIT)
    expect(toastMock).not.toHaveBeenCalledWith('加载完成')
  }, 15_000)

  it('失败原因不是 Error 时，toast.error 使用默认「初始化数据失败」', async () => {
    libraryFetchFns.fetchLikedPaths.mockRejectedValue('network down')

    render(<App />)

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('初始化数据失败')
    }, APP_STARTUP_WAIT)
    expect(toastMock).not.toHaveBeenCalledWith('加载完成')
  }, 15_000)

  it('整库加载登记 Promise 只等歌曲与隐藏列表，不被慢的播放次数/歌手封面拖住（S5-15）', async () => {
    let resolveSongs!: (v: unknown) => void
    let resolveHidden!: (v: unknown) => void
    libraryFetchFns.fetchSongs.mockReturnValue(
      new Promise((resolve) => {
        resolveSongs = resolve
      })
    )
    libraryFetchFns.fetchHiddenPaths.mockReturnValue(
      new Promise((resolve) => {
        resolveHidden = resolve
      })
    )
    // 慢增强读取永不 resolve：恢复当前曲不应等待它们
    libraryFetchFns.fetchPlayCounts.mockReturnValue(new Promise(() => {}))
    libraryFetchFns.fetchArtistCovers.mockReturnValue(new Promise(() => {}))

    render(<App />)
    await waitFor(() => expect(trackInitialLibraryLoadMock).toHaveBeenCalled(), APP_STARTUP_WAIT)
    const calls = trackInitialLibraryLoadMock.mock.calls
    const tracked = calls[calls.length - 1][0] as Promise<unknown>
    let restoredDependencyReady = false
    void tracked.then(() => {
      restoredDependencyReady = true
    })

    await act(async () => {
      resolveSongs(undefined)
      resolveHidden(undefined)
      await Promise.resolve()
    })
    await waitFor(() => expect(restoredDependencyReady).toBe(true), APP_STARTUP_WAIT)
  }, 15_000)

  it('Pro 版 macOS 原生材质安装失败时完整回退 CSS 背景；标准版 / Aura 不请求原生材质与液态玻璃覆盖层', async () => {
    backgroundState.mode = 'liquid-glass'
    coreInvokeMock.mockImplementation((...args: unknown[]) => {
      const [cmd, payload] = args
      if (
        cmd === 'set_native_material' &&
        (payload as { enabled?: boolean } | undefined)?.enabled
      ) {
        return Promise.reject(new Error('native material unavailable'))
      }
      return Promise.resolve({ success: true, data: null })
    })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('main-background')).toBeInTheDocument()
      }, APP_STARTUP_WAIT)
      expect(screen.queryByTestId('main-background')).not.toBeNull()
      expect(document.documentElement.hasAttribute('data-native-material')).toBe(false)
      const root = document.querySelector('[data-mini-phase]') as HTMLElement
      expect(root.style.backgroundColor).not.toContain('8, 10, 14')
      const nativeCalls = coreInvokeMock.mock.calls.filter(([cmd]) => {
        const name = String(cmd)
        return name === 'set_native_material' || name.startsWith('native_glass')
      })
      if (IS_PRO_EDITION) {
        expect(
          nativeCalls.some(
            ([cmd, payload]) =>
              cmd === 'set_native_material' && (payload as { enabled?: boolean }).enabled === true
          )
        ).toBe(true)
      } else {
        // 标准版 / Aura 不挂载原生材质与玻璃覆盖层同步组件，不向 Rust 发任何相关命令
        expect(nativeCalls).toEqual([])
      }
    } finally {
      warnSpy.mockRestore()
    }
  }, 15_000)
})
