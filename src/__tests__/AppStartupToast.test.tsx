import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, waitFor } from '../test/utils'
import { createTauriCoreMock } from '../test/tauriMocks'
import App from '../App'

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

// 曲库 store：启动加载用到的五个 fetch 动作由测试控制 resolve / reject
const { libraryFetchFns } = vi.hoisted(() => ({
  libraryFetchFns: {
    songs: [] as unknown[],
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
vi.mock('../components/settings/EffectDiagnosticsSync', () => ({ default: () => null }))
vi.mock('../components/MacFullscreenExitHint', () => ({ default: () => null }))
vi.mock('../components/MainBackground', () => ({ default: () => null }))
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

vi.mock('../stores/libraryStore', () => ({
  useLibraryStore: (selector: (s: typeof libraryFetchFns) => unknown) => selector(libraryFetchFns),
}))

vi.mock('../stores/playerStore', () => {
  const state = {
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
    currentSong: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
  }
  const usePlayerStore = (selector: (s: typeof state) => unknown) => selector(state)
  usePlayerStore.getState = () => state
  return { usePlayerStore, trackInitialLibraryLoad: trackInitialLibraryLoadMock }
})

vi.mock('../stores/coverStore', () => {
  const state = { colors: {} }
  const useCoverStore = (selector: (s: typeof state) => unknown) => selector(state)
  useCoverStore.getState = () => state
  return { useCoverStore, initCoverStore: vi.fn() }
})

vi.mock('../stores/uiStore', () => {
  const state = {
    scale: 1,
    sidebarCollapsed: false,
    developerMode: false,
    setQueuePanelOpen: vi.fn(),
  }
  const useUiStore = (selector: (s: typeof state) => unknown) => selector(state)
  useUiStore.getState = () => state
  return { useUiStore, UI_SCALE_CONFIG: { 1: { zoom: 1 } } }
})

vi.mock('../stores/entityNavStore', () => ({
  useEntityNavStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ request: null, consume: vi.fn() }),
}))

vi.mock('../stores/backgroundStore', () => ({
  useBackgroundStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ mode: 'gradient-1', setMode: vi.fn(), hiddenFeatures: {}, glass: true }),
}))

// Tauri 事件 / WebView / IPC 桩掉
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(() => Promise.resolve(() => undefined)),
}))
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({ setZoom: vi.fn().mockResolvedValue(undefined) }),
}))
vi.mock('@tauri-apps/api/core', () =>
  createTauriCoreMock({ invoke: () => Promise.resolve({ success: true, data: null }) })
)

beforeEach(() => {
  toastMock.mockClear()
  toastErrorMock.mockClear()
  toastWarningMock.mockClear()
  trackInitialLibraryLoadMock.mockClear()
  Object.values(libraryFetchFns).forEach((value) => {
    if (vi.isMockFunction(value)) value.mockResolvedValue(undefined)
  })
})

describe('App 启动加载通知', () => {
  it('初始 5 个 fetch 全部成功时，不弹「加载完成」toast，也不弹 error', async () => {
    render(<App />)

    await waitFor(() => {
      expect(libraryFetchFns.fetchSongs).toHaveBeenCalled()
    })
    // 等待成功路径的微任务全部走完
    await act(async () => {
      await Promise.resolve()
    })

    expect(toastMock).not.toHaveBeenCalled()
    expect(toastErrorMock).not.toHaveBeenCalled()
    expect(toastMock).not.toHaveBeenCalledWith('加载完成')
  })

  it('任一初始 fetch 失败时，调用 toast.error 并带上 Error.message', async () => {
    libraryFetchFns.fetchSongs.mockRejectedValue(new Error('曲库初始化失败'))

    render(<App />)

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('曲库初始化失败')
    })
    expect(toastMock).not.toHaveBeenCalledWith('加载完成')
  })

  it('失败原因不是 Error 时，toast.error 使用默认「初始化数据失败」', async () => {
    libraryFetchFns.fetchLikedPaths.mockRejectedValue('network down')

    render(<App />)

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('初始化数据失败')
    })
    expect(toastMock).not.toHaveBeenCalledWith('加载完成')
  })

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
    await waitFor(() => expect(trackInitialLibraryLoadMock).toHaveBeenCalled())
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
    await waitFor(() => expect(restoredDependencyReady).toBe(true))
  })
})
