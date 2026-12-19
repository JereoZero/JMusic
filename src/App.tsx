import { lazy, Suspense, useState, useEffect, useCallback, useRef } from 'react'
import { Toaster, toast } from 'sonner'
import { useHotkeys } from 'react-hotkeys-hook'
import Sidebar from './components/Sidebar'
import PlayerBar from './components/PlayerBar'
import SongContextMenu from './components/SongContextMenu'
import PlaylistPickerPopover from './components/PlaylistPickerPopover'
import ErrorBoundary from './components/ErrorBoundary'
import LikedView from './views/LikedView'
import { APP_CONFIG } from './config'
import { usePlayerStore, trackInitialLibraryLoad } from './stores/playerStore'
import { useLibraryStore } from './stores/libraryStore'
import { useCoverStore, initCoverStore } from './stores/coverStore'
import { useTheme } from './hooks/useTheme'
import { CLEAR_SEARCH_EVENT, CLOSE_LYRICS_EVENT } from './hooks'
import * as api from './api/modules'
import { createErrorHandler } from './utils/errorHandler'
import { useDragRegion } from './hooks/useDragRegion'
import { useCursorProbe } from './hooks/useCursorProbe'
import { useMiniWindow } from './hooks/useMiniWindow'
import { useEntityNavStore } from './stores/entityNavStore'
import { useUiStore, UI_SCALE_CONFIG } from './stores/uiStore'
import { HOTKEYS } from './config/hotkeys'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { listen } from '@tauri-apps/api/event'
import type { ViewType } from './types'
import type { ScanSummary } from './types/generated/ScanSummary'

// 仅在实际切到对应视图/进入歌词页时才加载：
// LyricsView 依赖 lrc-file-parser，SettingsView 体积较大，都无需进首屏关键路径。
// 首屏默认渲染的 LikedView 保持静态引入，避免组件懒加载反而增加首屏开销。
const LocalView = lazy(() => import('./views/LocalView'))
const AlbumsView = lazy(() => import('./views/AlbumsView'))
const PlaylistsView = lazy(() => import('./views/PlaylistsView'))
const HiddenView = lazy(() => import('./views/HiddenView'))
const HistoryView = lazy(() => import('./views/HistoryView'))
const SettingsView = lazy(() => import('./views/SettingsView'))
const LyricsView = lazy(() => import('./views/LyricsView'))
const MiniPlayerView = lazy(() => import('./views/MiniPlayerView'))
// 弹层也懒加载：它们是 framer-motion 在首屏的唯一静态消费者，
// 拆出后 motion-vendor（gzip 41.6KB）不再进首屏。首次打开才加载，
// 加载后保持挂载（AnimatePresence 的退出动画依赖组件存活）
const AlertDialog = lazy(() => import('./components/AlertDialog'))
const PlaylistDialogs = lazy(() => import('./components/PlaylistDialogs'))
const ShortcutsHelp = lazy(() => import('./components/ShortcutsHelp'))

// 懒加载视图的占位：沿用项目已有的居中 spinner 写法（见 LyricsView 的加载态）
function ViewLoadingFallback() {
  return (
    <div className="h-full flex items-center justify-center">
      <div className="flex items-center gap-2 text-zinc-600">
        <div className="w-4 h-4 border-2 border-zinc-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm">加载中...</p>
      </div>
    </div>
  )
}

function AppContent() {
  const [currentView, setCurrentView] = useState<ViewType>('liked')
  const [previousView, setPreviousView] = useState<ViewType>('liked')
  const previousViewRef = useRef<ViewType>('liked')
  const [showLyrics, setShowLyrics] = useState(false)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [miniMode, setMiniMode] = useState(false)

  // 热键 / 事件回调里需要读最新的 showLyrics 与 miniMode，但不希望它们进依赖数组
  // （那样每次开关都会重建回调、破坏 Sidebar 的 memo）
  const showLyricsRef = useRef(showLyrics)
  showLyricsRef.current = showLyrics
  const miniModeRef = useRef(miniMode)
  miniModeRef.current = miniMode

  // 界面缩放：webview 原生缩放，px/rem 全部等比跟随（等价浏览器 Ctrl +/-）
  const uiScale = useUiStore((s) => s.scale)
  useEffect(() => {
    getCurrentWebview()
      .setZoom(UI_SCALE_CONFIG[uiScale].zoom)
      .catch((e) => console.error('Failed to apply UI scale:', e))
  }, [uiScale])

  // 启用全局窗口拖动（macOS titleBarStyle=Overlay 模式）
  useDragRegion()

  // 未聚焦窗口的 hover 合成（macOS）：后端推送光标位置，这里补上 hover 反馈
  useCursorProbe()

  // mini 模式：窗口缩成一张专辑图大小，页面背景转透明（圆角外透出桌面）
  useMiniWindow(miniMode)

  // C6+C7 修复：移除 currentSong/volume 订阅，避免切歌/调音量整页重渲染
  const togglePlay = usePlayerStore((s) => s.togglePlay)
  const playNext = usePlayerStore((s) => s.playNext)
  const playPrev = usePlayerStore((s) => s.playPrev)
  const setVolume = usePlayerStore((s) => s.setVolume)
  const seek = usePlayerStore((s) => s.seek)
  const initMediaSession = usePlayerStore((s) => s.initMediaSession)
  const restoreLastSong = usePlayerStore((s) => s.restoreLastSong)
  const initEventListeners = usePlayerStore((s) => s.initEventListeners)
  const cleanupEventListeners = usePlayerStore((s) => s.cleanupEventListeners)
  const fetchSongs = useLibraryStore((s) => s.fetchSongs)
  const fetchSongsAfterScan = useLibraryStore((s) => s.fetchSongsAfterScan)
  const fetchLikedPaths = useLibraryStore((s) => s.fetchLikedPaths)
  const fetchHiddenPaths = useLibraryStore((s) => s.fetchHiddenPaths)

  // C8 修复：订阅全局 coverStore 获取背景色，避免 4 处独立调用 useSongCover+useAlbumColor
  const mainBgColor = useCoverStore((s) => s.colors.main) ?? 'var(--surface-0)'
  // 边缘（侧栏 / 底栏）也跟着专辑变色，但亮度比内容区更低一档，避免和内容抢视线
  const sidebarBgColor = useCoverStore((s) => s.colors.sidebar) ?? undefined
  const playerBarBgColor = useCoverStore((s) => s.colors.playerBar) ?? undefined

  // 初始化主题
  useTheme()

  // 初始化 coverStore（订阅 playerStore.currentSong 变化）
  useEffect(() => {
    initCoverStore()
  }, [])

  // 扫描完成通知：后端（启动时的自动扫描）在**写库完成后**广播 scan_complete。
  //
  // 为什么必须监听：启动扫描是后台异步任务，而下面的初始 fetchSongs 在空库时是
  // 毫秒级返回的，扫描却要走文件系统 + 提取元数据 —— 界面会一直停在「曲库为空」，
  // 用户只能手动下拉刷新或进设置重新扫描。
  //
  // 注册顺序有意放在初始 loadData **之前**：若扫描在本监听器注册前就已结束，
  // 说明数据早已落库，那次 fetchSongs 本身就能拿到完整数据，不存在漏更新的窗口。
  useEffect(() => {
    let cancelled = false
    let unlistenComplete: (() => void) | null = null
    let unlistenError: (() => void) | null = null

    listen<ScanSummary>('scan_complete', (event) => {
      if (cancelled) return
      void fetchSongsAfterScan()
      const summary = event.payload
      if (summary.save_failed > 0) {
        toast.error(`扫描完成，但 ${summary.save_failed} 首歌曲未能写入曲库`)
      } else if (summary.metadata_errors > 0) {
        toast.warning(`扫描完成，${summary.metadata_errors} 首歌曲元数据读取失败`)
      }
    })
      .then((fn) => {
        if (cancelled) fn()
        else unlistenComplete = fn
      })
      .catch((e) => console.error('scan_complete listen failed:', e))

    listen<{ message: string }>('scan_error', (event) => {
      if (!cancelled) toast.error(`扫描失败：${event.payload.message}`)
    })
      .then((fn) => {
        if (cancelled) fn()
        else unlistenError = fn
      })
      .catch((e) => console.error('scan_error listen failed:', e))

    return () => {
      cancelled = true
      unlistenComplete?.()
      unlistenError?.()
    }
  }, [fetchSongsAfterScan])

  useEffect(() => {
    let cancelled = false
    const loadData = async () => {
      // 登记整库加载 Promise：restoreLastSong 需要整库数据时会 await 同一个请求，
      // 避免冷启动时与这里并发、把全量歌曲拉两遍（库越大越明显）。
      const libraryLoad = Promise.all([fetchSongs(), fetchLikedPaths(), fetchHiddenPaths()])
      trackInitialLibraryLoad(libraryLoad)
      try {
        await libraryLoad
        if (!cancelled) toast('加载完成')
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : '初始化数据失败'
          toast.error(message)
        }
      }
    }
    loadData()
    return () => {
      cancelled = true
    }
  }, [fetchSongs, fetchLikedPaths, fetchHiddenPaths])

  useEffect(() => {
    let cancelled = false
    const initPlayer = async () => {
      initEventListeners()
      initMediaSession()
      await restoreLastSong()
      if (cancelled) return
    }
    initPlayer()

    const frontendVolume = usePlayerStore.getState().volume
    api.setVolume(frontendVolume).catch(createErrorHandler('启动音量同步'))

    return () => {
      cancelled = true
      cleanupEventListeners()
    }
  }, [initEventListeners, initMediaSession, restoreLastSong, cleanupEventListeners])

  useHotkeys(
    HOTKEYS.playPause,
    () => {
      togglePlay()
    },
    { preventDefault: true, enableOnFormTags: false },
    [togglePlay]
  )

  useHotkeys(HOTKEYS.prev, () => playPrev(), { preventDefault: true, enableOnFormTags: false }, [
    playPrev,
  ])
  useHotkeys(HOTKEYS.next, () => playNext(), { preventDefault: true, enableOnFormTags: false }, [
    playNext,
  ])

  // Cmd+F 聚焦当前视图的搜索框
  useHotkeys(
    HOTKEYS.focusSearch,
    (e) => {
      e.preventDefault()
      const searchInput = document.getElementById('search-input') as HTMLInputElement | null
      searchInput?.focus()
      searchInput?.select()
    },
    { enableOnFormTags: false }
  )

  // Cmd+? 或 Cmd+/ 打开快捷键帮助（表单中也应可用，macOS 系统约定）
  useHotkeys(
    HOTKEYS.shortcutsHelp,
    (e) => {
      e.preventDefault()
      setShowShortcuts((v) => !v)
    },
    { enableOnFormTags: true }
  )

  // C24 修复：热键回调内读 store，依赖数组只保留 setter，避免切歌/调音量重绑监听
  useHotkeys(
    HOTKEYS.seekBack,
    () => {
      const { currentTime, currentSong } = usePlayerStore.getState()
      if (currentSong) seek(Math.max(0, currentTime - APP_CONFIG.player.seekStepSecs))
    },
    { preventDefault: true, enableOnFormTags: false },
    [seek]
  )

  useHotkeys(
    HOTKEYS.seekForward,
    () => {
      const { currentTime, duration, currentSong } = usePlayerStore.getState()
      if (!currentSong) return
      // 时长未知（duration=0）时不能 min(0, ...) 把进度重置回 0：按步进前进，
      // 后端会按实际可 seek 范围处理
      const target =
        duration > 0
          ? Math.min(duration, currentTime + APP_CONFIG.player.seekStepSecs)
          : currentTime + APP_CONFIG.player.seekStepSecs
      seek(target)
    },
    { preventDefault: true, enableOnFormTags: false },
    [seek]
  )

  useHotkeys(
    HOTKEYS.volumeUp,
    () => {
      const v = usePlayerStore.getState().volume
      setVolume(Math.min(1, v + APP_CONFIG.player.volumeStep))
    },
    { preventDefault: true, enableOnFormTags: false },
    [setVolume]
  )
  useHotkeys(
    HOTKEYS.volumeDown,
    () => {
      const v = usePlayerStore.getState().volume
      setVolume(Math.max(0, v - APP_CONFIG.player.volumeStep))
    },
    { preventDefault: true, enableOnFormTags: false },
    [setVolume]
  )

  const handleViewChange = useCallback((view: ViewType) => {
    setShowLyrics(false)
    // 明确点了某个导航项就是想看那个视图，mini 卡片不该继续占着主内容区
    setMiniMode(false)
    if (view !== 'settings') {
      setPreviousView(view)
      previousViewRef.current = view
    }
    setCurrentView(view)
  }, [])

  // 点击侧栏空白处：歌词模式下退出歌词页。
  // 走事件而不是直接 setShowLyrics(false)，让 LyricsView 自己播完 200ms 退场动画。
  // 非歌词模式下什么都不做（空白处点击不该有副作用）。
  const handleSidebarBlankClick = useCallback(() => {
    if (!showLyricsRef.current) return
    window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
  }, [])

  // 列表行内点击「专辑名 / 歌手名」：切到专辑视图，具体详情由 AlbumsView 消费请求后打开
  const entityNavRequest = useEntityNavStore((s) => s.request)
  useEffect(() => {
    if (!entityNavRequest) return
    handleViewChange('albums')
  }, [entityNavRequest, handleViewChange])

  // 点击 Logo：进入 / 退出 mini 模式。进入时收起歌词页，避免两张卡片叠在主内容区。
  const handleToggleMini = useCallback(() => {
    const entering = !miniModeRef.current
    setMiniMode(entering)
    if (entering) setShowLyrics(false)
  }, [])

  // mini 模式下双击专辑封面：只退出，不做进入
  const handleExitMini = useCallback(() => {
    setMiniMode(false)
  }, [])

  // ESC：优先关闭歌词 → 退出 mini 模式 → 退出设置 → 清空搜索
  useHotkeys(
    HOTKEYS.escape,
    () => {
      if (showLyrics) {
        setShowLyrics(false)
        return
      }
      if (miniMode) {
        setMiniMode(false)
        return
      }
      if (currentView === 'settings') {
        handleViewChange(previousViewRef.current)
        return
      }
      // 清空搜索：必须走 React 状态（自定义事件），不能直接改 input.value ——
      // React 19 的 value tracker 会认为值未变化，受控组件收不到 onChange。
      const searchInput = document.getElementById('search-input') as HTMLInputElement | null
      if (searchInput) {
        window.dispatchEvent(new Event(CLEAR_SEARCH_EVENT))
        searchInput.blur()
      }
    },
    { enableOnFormTags: true },
    [showLyrics, miniMode, currentView, handleViewChange]
  )

  const handleToggleSettings = useCallback(() => {
    setShowLyrics(false)
    setMiniMode(false)
    setCurrentView((prev) => {
      if (prev === 'settings') {
        return previousViewRef.current
      } else {
        previousViewRef.current = prev
        setPreviousView(prev)
        return 'settings'
      }
    })
  }, [])

  const handleToggleLyrics = useCallback(() => {
    setShowLyrics((prev) => !prev)
  }, [])

  // #8 修复：useCallback 稳定引用，避免破坏 Sidebar memo
  const handleShowShortcuts = useCallback(() => {
    setShowShortcuts(true)
  }, [])

  const renderView = () => {
    if (showLyrics) {
      return <LyricsView onClose={handleToggleLyrics} />
    }

    if (miniMode) {
      return <MiniPlayerView onExit={handleExitMini} />
    }

    switch (currentView) {
      case 'liked':
        return <LikedView />
      case 'history':
        return <HistoryView />
      case 'local':
        return <LocalView />
      case 'albums':
        return <AlbumsView />
      case 'playlists':
        return <PlaylistsView />
      case 'hidden':
        return <HiddenView />
      case 'settings':
        return <SettingsView onClose={() => setCurrentView(previousView)} />
      default:
        return <LikedView />
    }
  }

  return (
    <>
      {/* C13 修复：背景色独立 fixed 层，避免整页 repaint；降到 300ms 减少过渡时长。
          mini 模式下不渲染：窗口是透明的，这一层会把圆角外也涂满，就不是「只有一张专辑图」了 */}
      {!miniMode && (
        <div
          aria-hidden
          className="fixed inset-0 -z-10 transition-colors duration-300"
          style={{
            backgroundColor: mainBgColor,
            transitionTimingFunction: 'cubic-bezier(0.33, 0, 0.67, 1)',
          }}
        />
      )}
      <div className="h-screen flex flex-col text-white overflow-hidden select-none">
        <div className="flex-1 flex overflow-hidden">
          {/* mini 模式：整个窗口只剩专辑图，侧栏与底栏都不渲染 */}
          {!miniMode && (
            <Sidebar
              currentView={currentView}
              onViewChange={handleViewChange}
              onToggleSettings={handleToggleSettings}
              onShowShortcuts={handleShowShortcuts}
              backgroundColor={sidebarBgColor}
              onLogoClick={handleToggleMini}
              miniMode={miniMode}
              onBlankClick={handleSidebarBlankClick}
            />
          )}
          <main className="flex-1 overflow-hidden min-w-0">
            {/* 视图级错误隔离：单个视图崩溃不影响 Sidebar/PlayerBar，切视图自动重置 */}
            <ErrorBoundary
              key={showLyrics ? 'lyrics' : miniMode ? 'mini' : currentView}
              fullScreen={false}
              title="页面加载出错"
            >
              {/* M3 Expressive 视图入场：淡入 + 轻微上浮（尊重 reduce-motion） */}
              <div
                key={showLyrics ? 'lyrics-view' : miniMode ? 'mini-view' : currentView}
                className="view-enter h-full"
              >
                <Suspense fallback={<ViewLoadingFallback />}>{renderView()}</Suspense>
              </div>
            </ErrorBoundary>
          </main>
        </div>

        {/* 底栏：整条铺满窗口宽度、贴底、直角（不再是悬浮圆角条）；mini 模式不渲染 */}
        {!miniMode && (
          <PlayerBar onToggleLyrics={handleToggleLyrics} backgroundColor={playerBarBgColor} />
        )}

        {/* 弹层懒加载：fallback 用 null 而非 spinner，避免加载瞬间闪烁加载态 */}
        <Suspense fallback={null}>
          <AlertDialog />
        </Suspense>

        <Suspense fallback={null}>
          <PlaylistDialogs />
        </Suspense>

        {/* 歌曲右键菜单：全局只挂一次，任意列表 / 队列右键都可唤起 */}
        <SongContextMenu />

        {/* 「加入歌单」小浮层：贴着触发按钮弹出，不遮挡整屏 */}
        <PlaylistPickerPopover />

        <Suspense fallback={null}>
          <ShortcutsHelp open={showShortcuts} onClose={() => setShowShortcuts(false)} />
        </Suspense>

        <Toaster
          position="bottom-right"
          offset={{ bottom: 96, right: 24 }}
          toastOptions={{
            style: {
              background: 'var(--surface-2)',
              color: '#fff',
              border: '1px solid var(--hairline)',
              borderRadius: '16px',
              fontSize: '13px',
              boxShadow: '0 16px 40px -14px rgba(0, 0, 0, 0.65)',
            },
          }}
        />
      </div>
    </>
  )
}

function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  )
}

export default App
