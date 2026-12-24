import { lazy, Suspense, useState, useEffect, useCallback, useRef, useTransition } from 'react'
import type { AnimationEvent } from 'react'
import { Toaster, toast } from 'sonner'
import { useHotkeys } from 'react-hotkeys-hook'
import Sidebar from './components/Sidebar'
import PlayerBar from './components/PlayerBar'
import SongContextMenu from './components/SongContextMenu'
import PlaylistPickerPopover from './components/PlaylistPickerPopover'
import WindowControls from './components/WindowControls'
import ErrorBoundary from './components/ErrorBoundary'
import AlbumSurfaceThemeSync from './components/AlbumSurfaceThemeSync'
import ThemeShellSync from './components/ThemeShellSync'
import MacFullscreenExitHint from './components/MacFullscreenExitHint'
import MainBackground from './components/MainBackground'
import ContextMenuHoverHint from './components/ContextMenuHoverHint'
import { acquireAgentControlListener, notifyAgentControlUiReady } from './agent/agentController'
import { registerAgentUiHandlers, type AgentViewTarget } from './agent/agentUiBridge'
import { writeImmersiveLyricsStyle, type ImmersiveLyricsStyle } from './utils/lyricsStyle'
import LikedView from './views/LikedView'
import { APP_CONFIG } from './config'
import { usePlayerStore, trackInitialLibraryLoad } from './stores/playerStore'
import { useLibraryStore } from './stores/libraryStore'
import { useCoverStore, initCoverStore } from './stores/coverStore'
import { useTheme } from './hooks/useTheme'
import {
  CLEAR_SEARCH_EVENT,
  CLOSE_LYRICS_EVENT,
  LOCATE_CURRENT_EVENT,
  RESET_SONG_LIST_SCROLL_EVENT,
  useUpdateCheck,
} from './hooks'
import * as api from './api/modules'
import { createErrorHandler } from './utils/errorHandler'
import { useDragRegion } from './hooks/useDragRegion'
import { useBlankAreaContextHint } from './hooks/useBlankAreaContextHint'
import { useCursorProbe } from './hooks/useCursorProbe'
import { useMiniWindow } from './hooks/useMiniWindow'
import { useMiniTransition } from './hooks/useMiniTransition'
import { useEntityNavStore } from './stores/entityNavStore'
import {
  isEditableElement,
  isInteractiveHotkeyTarget,
  isSongListKeyboardTarget,
} from './utils/keyboard'
import { useUiStore, UI_SCALE_CONFIG } from './stores/uiStore'
import { useMiniLyricsStore } from './stores/miniLyricsStore'
import { openMiniQueuePanel, restoreMiniPanels, suspendMiniPanels } from './stores/miniPanels'
import { useMiniQueueStore } from './stores/miniQueueStore'
import { useBackgroundStore } from './stores/backgroundStore'
import { DEFAULT_MAIN_BACKGROUND_MODE } from './utils/mainBackground'
import { prefetchLyrics } from './utils/lyricsCache'
import { preblurMiniControlCover } from './utils/miniControlBlur'
import {
  getBackgroundTone,
  getMainBackgroundKind,
  NO_COVER_BACKGROUND_ACCENT,
  NO_COVER_BACKGROUND_BASE,
} from './utils/mainBackground'
import { HOTKEYS } from './config/hotkeys'
import { requestNavigateBack, requestNavigateForward } from './utils/navigationEvents'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { listen } from '@tauri-apps/api/event'
import type { ViewType } from './types'
import type { ScanSummary } from './types/generated/ScanSummary'

// 仅在实际切到对应视图/进入歌词页时才加载：
// LyricsView 依赖 lrc-file-parser，SettingsView 体积较大，都无需进首屏关键路径。
// 首屏默认渲染的 LikedView 保持静态引入，避免组件懒加载反而增加首屏开销。
const loadLocalView = () => import('./views/LocalView')
const loadAlbumsView = () => import('./views/AlbumsView')
const loadPlaylistsView = () => import('./views/PlaylistsView')
const loadHiddenView = () => import('./views/HiddenView')
const loadHistoryView = () => import('./views/HistoryView')
const loadSettingsView = () => import('./views/SettingsView')
const loadLyricsView = () => import('./views/LyricsView')
const loadMiniPlayerView = () => import('./views/MiniPlayerView')
const LocalView = lazy(loadLocalView)
const AlbumsView = lazy(loadAlbumsView)
const PlaylistsView = lazy(loadPlaylistsView)
const HiddenView = lazy(loadHiddenView)
const HistoryView = lazy(loadHistoryView)
const SettingsView = lazy(loadSettingsView)
const LyricsView = lazy(loadLyricsView)
const MiniPlayerView = lazy(loadMiniPlayerView)
// 弹层也懒加载：它们是 framer-motion 在首屏的唯一静态消费者，
// 拆出后 motion-vendor（gzip 41.6KB）不再进首屏。首次打开才加载，
// 加载后保持挂载（AnimatePresence 的退出动画依赖组件存活）
const loadAlertDialog = () => import('./components/AlertDialog')
const loadPlaylistDialogs = () => import('./components/PlaylistDialogs')
const loadArtistCoverDialog = () => import('./components/ArtistCoverDialog')
const loadShortcutsHelp = () => import('./components/ShortcutsHelp')
const loadCommandPalette = () => import('./components/GlobalCommandPalette')
const AlertDialog = lazy(loadAlertDialog)
const PlaylistDialogs = lazy(loadPlaylistDialogs)
const ArtistCoverDialog = lazy(loadArtistCoverDialog)
const ShortcutsHelp = lazy(loadShortcutsHelp)
const GlobalCommandPalette = lazy(loadCommandPalette)

// 侧栏导航顺序：用于决定切入动画方向（向下点从右滑入，向上点从左滑入）
const VIEW_ENTER_ORDER: ViewType[] = [
  'liked',
  'history',
  'local',
  'albums',
  'playlists',
  'hidden',
  'settings',
]

function resolveEnterDirection(from: ViewType, to: ViewType): 'left' | 'right' {
  const fromIndex = VIEW_ENTER_ORDER.indexOf(from)
  const toIndex = VIEW_ENTER_ORDER.indexOf(to)
  if (fromIndex < 0 || toIndex < 0) return 'right'
  return toIndex >= fromIndex ? 'right' : 'left'
}

// 按视图预加载：Sidebar 悬停 / 聚焦时只加载对应 chunk；空闲时再统一预热全部
const VIEW_LOADERS: Partial<Record<ViewType, () => Promise<unknown>>> = {
  local: loadLocalView,
  albums: loadAlbumsView,
  playlists: loadPlaylistsView,
  hidden: loadHiddenView,
  history: loadHistoryView,
  settings: loadSettingsView,
}

// 启动后第一批优先预热 mini 与歌词页：这两个界面首次进入最容易看到转圈
const IDLE_PRIORITY_PREFETCH_LOADERS: Array<() => Promise<unknown>> = [
  loadMiniPlayerView,
  loadLyricsView,
]

// 其余视图 / 弹层 chunk 在第一批完成后按低优先级串行加载，避免 8G 内存机器启动期一次性抢占
const IDLE_SECONDARY_PREFETCH_LOADERS: Array<() => Promise<unknown>> = [
  loadLocalView,
  loadAlbumsView,
  loadPlaylistsView,
  loadHiddenView,
  loadHistoryView,
  loadSettingsView,
  loadAlertDialog,
  loadPlaylistDialogs,
  loadArtistCoverDialog,
  loadShortcutsHelp,
  loadCommandPalette,
]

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
  const currentViewRef = useRef<ViewType>('liked')
  const previousViewRef = useRef<ViewType>('liked')
  const [showLyrics, setShowLyrics] = useState(false)
  const [agentLyricsRequest, setAgentLyricsRequest] = useState<{
    style: ImmersiveLyricsStyle
    seq: number
  } | null>(null)
  const agentLyricsSeqRef = useRef(0)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showCommandPalette, setShowCommandPalette] = useState(false)
  const viewHistoryRef = useRef<{ entries: ViewType[]; index: number }>({
    entries: ['liked'],
    index: 0,
  })
  // 视图切换用 transition：新 view chunk 还在加载时保留旧界面并轻微压暗，加载完再丝滑切入
  const [isViewPending, startViewTransition] = useTransition()
  const [viewEnterDir, setViewEnterDir] = useState<'left' | 'right'>('right')
  const [osDragActive, setOsDragActive] = useState(false)
  const dropImportQueueRef = useRef<string[]>([])
  const dropImportRunningRef = useRef(false)

  useEffect(() => {
    currentViewRef.current = currentView
  }, [currentView])

  // 窗口失焦 / 隐藏时给 <html> 打标记：CSS 侧暂停装饰动画并撤掉大面毛玻璃，回到前台自动恢复
  useEffect(() => {
    const syncWindowActive = () => {
      const inactive = document.hidden || !document.hasFocus()
      const root = document.documentElement
      if (inactive) {
        root.dataset.windowInactive = 'true'
      } else {
        delete root.dataset.windowInactive
      }
    }
    syncWindowActive()
    window.addEventListener('focus', syncWindowActive)
    window.addEventListener('blur', syncWindowActive)
    document.addEventListener('visibilitychange', syncWindowActive)
    return () => {
      window.removeEventListener('focus', syncWindowActive)
      window.removeEventListener('blur', syncWindowActive)
      document.removeEventListener('visibilitychange', syncWindowActive)
      delete document.documentElement.dataset.windowInactive
    }
  }, [])

  // 首屏绘制完成后按低优先级分步预热：先 mini / 歌词，再预取当前歌曲歌词与 mini 玻璃素材，
  // 最后才串行预热其它懒加载视图 / 弹层 chunk，避免启动期与曲库扫描、封面解码互相抢资源。
  useEffect(() => {
    let cancelled = false
    let timer: number | null = null
    const schedule = (fn: () => void, delay: number) => {
      timer = window.setTimeout(() => {
        timer = null
        if (!cancelled) fn()
      }, delay)
    }
    const runPriorityWarmup = async () => {
      await Promise.allSettled(IDLE_PRIORITY_PREFETCH_LOADERS.map((loader) => loader()))
      if (cancelled) return

      // mini：封面一旦就绪就提前烘焙按钮玻璃底图，鼠标靠近前已可用
      const coverState = useCoverStore.getState()
      const cover = coverState.xlargeCover ?? coverState.cover
      if (cover) void preblurMiniControlCover(cover)

      // 歌词：启动阶段先缓存当前歌曲歌词，首次打开歌词页不再等待 IPC
      const currentSong = usePlayerStore.getState().currentSong
      prefetchLyrics(currentSong?.path)

      // 剩余 chunk 串行加载，每个之间留出短间隔，让主线程优先响应用户操作
      let index = 0
      const loadNext = () => {
        if (cancelled || index >= IDLE_SECONDARY_PREFETCH_LOADERS.length) return
        const loader = IDLE_SECONDARY_PREFETCH_LOADERS[index]
        index += 1
        void loader()
          .catch(() => {})
          .finally(() => {
            if (!cancelled) schedule(loadNext, 120)
          })
      }
      schedule(loadNext, 220)
    }
    schedule(() => void runPriorityWarmup(), 800)
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [])

  const prefetchView = useCallback((view: ViewType) => {
    const loader = VIEW_LOADERS[view]
    if (!loader) return
    void loader().catch(() => {})
  }, [])
  const {
    phase: miniPhase,
    enteringNormal,
    windowMini,
    isMiniActive,
    enterMini,
    exitMini,
    cancelToNormal,
    finishNormalEnter,
  } = useMiniTransition()

  // 热键 / 事件回调里需要读最新的 showLyrics 与 mini 状态，但不希望它们进依赖数组
  // （那样每次开关都会重建回调、破坏 Sidebar 的 memo）
  const showLyricsRef = useRef(showLyrics)
  showLyricsRef.current = showLyrics
  const miniModeRef = useRef(isMiniActive)
  miniModeRef.current = isMiniActive

  // 退出 mini 后收起 mini 歌词 / 正在播放列表面板，但保留用户上次的开关记忆；
  // 下次进入 mini 时由 restoreMiniPanels() 恢复，不再被主界面状态牵制
  useEffect(() => {
    if (miniPhase === 'normal') suspendMiniPanels()
  }, [miniPhase])

  // mini 模式没有底栏与播放队列面板：进入 mini 时一并关闭队列面板（运行时状态）
  useEffect(() => {
    if (miniPhase === 'entering-mini' || miniPhase === 'mini') {
      useUiStore.getState().setQueuePanelOpen(false)
    }
  }, [miniPhase])

  // 歌词关闭后清掉 Agent 指定样式请求，避免下次手动打开歌词时自动进入沉浸模式
  useEffect(() => {
    if (!showLyrics && agentLyricsRequest !== null) setAgentLyricsRequest(null)
  }, [showLyrics, agentLyricsRequest])

  // 界面缩放：webview 原生缩放，px/rem 全部等比跟随（等价浏览器 Ctrl +/-）
  const uiScale = useUiStore((s) => s.scale)
  useEffect(() => {
    getCurrentWebview()
      .setZoom(UI_SCALE_CONFIG[uiScale].zoom)
      .catch((e) => console.error('Failed to apply UI scale:', e))
  }, [uiScale])

  // 启用全局窗口拖动（macOS titleBarStyle=Overlay 模式）
  useDragRegion()

  // 空白处右键：显示轻量提示，替代空操作 / WebView 原生右键菜单
  useBlankAreaContextHint()

  // 未聚焦窗口的 hover 合成（macOS）：后端推送光标位置，这里补上 hover 反馈
  useCursorProbe()

  // mini 模式：窗口缩成一张专辑图大小，页面背景转透明（圆角外透出桌面）
  // 传 windowMini 而不是逻辑状态：等旧界面淡出后才缩窗口 / 退出时等 mini 淡出才恢复
  // miniReady / normalReady 保证 mini 专辑图只在窗口缩好后挂载、正常界面只在窗口恢复后入场
  const { miniReady, normalReady } = useMiniWindow(windowMini, exitMini)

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
  const refreshPlaybackSettings = usePlayerStore((s) => s.refreshPlaybackSettings)
  const fetchSongs = useLibraryStore((s) => s.fetchSongs)
  const fetchSongsAfterScan = useLibraryStore((s) => s.fetchSongsAfterScan)
  const fetchLikedPaths = useLibraryStore((s) => s.fetchLikedPaths)
  const fetchPlayCounts = useLibraryStore((s) => s.fetchPlayCounts)
  const fetchArtistCovers = useLibraryStore((s) => s.fetchArtistCovers)
  const fetchHiddenPaths = useLibraryStore((s) => s.fetchHiddenPaths)

  // C8 修复：订阅全局 coverStore 获取背景色，避免 4 处独立调用 useSongCover+useAlbumColor
  const coverAccent = useCoverStore((s) => s.colors.accent)
  const mainBgColor = useCoverStore((s) => s.colors.main) ?? NO_COVER_BACKGROUND_BASE
  // 边缘（侧栏 / 底栏）也跟着专辑变色，但亮度比内容区更低一档，避免和内容抢视线
  const sidebarBgColor = useCoverStore((s) => s.colors.sidebar) ?? undefined
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed)
  const playerBarBgColor = useCoverStore((s) => s.colors.playerBar) ?? undefined
  // 主题设置是整屏主题：渐变 / 模糊档位下侧栏、底栏、歌词界面一起透出整屏背景；玻璃质感由独立开关控制
  const backgroundMode = useBackgroundStore((s) => s.mode)
  const setBackgroundMode = useBackgroundStore((s) => s.setMode)
  const hiddenFeatures = useBackgroundStore((s) => s.hiddenFeatures)
  const developerMode = useUiStore((s) => s.developerMode)
  const backgroundKind = getMainBackgroundKind(backgroundMode)
  const glassEnabled = useBackgroundStore((s) => s.glass)
  // 平面主题（平面 1 / 平面 2）使用不透明专辑表面色；渐变 / 模糊主题让整屏背景穿透
  const isThemeBackground = backgroundKind !== 'plane'
  // 随封面强调色亮度给整屏主题切换灰度文字提亮档位（避免亮背景上灰字看不见）
  const backgroundTone = getBackgroundTone(coverAccent ?? NO_COVER_BACKGROUND_ACCENT)

  // 初始化主题
  useTheme()

  // 平面主题只有在开发者模式开启且对应隐藏功能开关打开时才可用；否则回落到默认主题
  useEffect(() => {
    if (!backgroundMode.startsWith('plane-')) return
    const featureId = backgroundMode as 'plane-1' | 'plane-2'
    if (!developerMode || !hiddenFeatures[featureId]) {
      setBackgroundMode(DEFAULT_MAIN_BACKGROUND_MODE)
    }
  }, [backgroundMode, developerMode, hiddenFeatures, setBackgroundMode])

  // 初始化 coverStore（订阅 playerStore.currentSong 变化）
  useEffect(() => {
    initCoverStore()
  }, [])

  // 启动后自动检查新版本（只提示、不自动更新）：缓存 5 分钟内有效，避免频繁请求
  const { updateInfo, checkUpdate } = useUpdateCheck()
  const toastedUpdateRef = useRef<string | null>(null)
  useEffect(() => {
    void checkUpdate()
  }, [checkUpdate])
  useEffect(() => {
    if (!updateInfo?.hasUpdate) return
    if (toastedUpdateRef.current === updateInfo.latestVersion) return
    toastedUpdateRef.current = updateInfo.latestVersion
    toast(`发现新版本 v${updateInfo.latestVersion}`, {
      description: '前往「设置 → 关于」查看更新内容并下载',
      duration: 8000,
    })
  }, [updateInfo])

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

  // 原生文件拖入：歌曲不在主目录时后端会自动将所在文件夹添加为副文件夹，再扫描并刷新曲库
  const flushDroppedImports = useCallback(async () => {
    if (dropImportRunningRef.current) return
    dropImportRunningRef.current = true
    const reportError = createErrorHandler('导入拖入的歌曲')
    try {
      while (dropImportQueueRef.current.length > 0) {
        const paths = dropImportQueueRef.current.splice(0)
        try {
          const result = await api.importDroppedPaths(paths)
          await fetchSongsAfterScan()
          const secondary = result.added_secondary_folders.length
          const ignored = result.ignored_paths.length
          if (ignored >= paths.length) {
            toast('没有可导入的音频文件', { description: `已忽略 ${ignored} 项` })
            continue
          }
          const details: string[] = []
          if (secondary > 0) details.push(`已自动添加 ${secondary} 个副文件夹`)
          if (ignored > 0) details.push(`已忽略 ${ignored} 项`)
          if (result.summary.metadata_errors > 0) {
            details.push(`${result.summary.metadata_errors} 首元数据读取失败`)
          }
          toast.success('已导入拖入的内容并刷新曲库', {
            description: details.length > 0 ? details.join('；') : undefined,
          })
        } catch (error) {
          reportError(error)
        }
      }
    } finally {
      dropImportRunningRef.current = false
    }
  }, [fetchSongsAfterScan])

  useEffect(() => {
    let cancelled = false
    let unlisten: (() => void) | null = null
    const register = async () => {
      try {
        const fn = await getCurrentWebview().onDragDropEvent((event) => {
          if (cancelled) return
          const payload = event.payload
          if (payload.type === 'enter' || payload.type === 'over') {
            setOsDragActive(true)
          } else if (payload.type === 'leave') {
            setOsDragActive(false)
          } else if (payload.type === 'drop') {
            setOsDragActive(false)
            if (payload.paths.length > 0) {
              dropImportQueueRef.current.push(...payload.paths)
              void flushDroppedImports()
            }
          }
        })
        if (cancelled) fn()
        else unlisten = fn
      } catch (error) {
        console.error('注册文件拖入监听失败:', error)
      }
    }
    void register()
    return () => {
      cancelled = true
      unlisten?.()
      setOsDragActive(false)
    }
  }, [flushDroppedImports])

  useEffect(() => {
    let cancelled = false
    const loadData = async () => {
      // 登记整库加载 Promise：restoreLastSong 需要整库数据时会 await 同一个请求，
      // 避免冷启动时与这里并发、把全量歌曲拉两遍（库越大越明显）。
      const libraryLoad = Promise.all([
        fetchSongs(),
        fetchLikedPaths(),
        fetchHiddenPaths(),
        fetchPlayCounts(),
        fetchArtistCovers(),
      ])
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
  }, [fetchSongs, fetchLikedPaths, fetchHiddenPaths, fetchPlayCounts, fetchArtistCovers])

  useEffect(() => {
    let cancelled = false
    const initPlayer = async () => {
      initEventListeners()
      initMediaSession()
      void refreshPlaybackSettings()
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
  }, [
    initEventListeners,
    initMediaSession,
    refreshPlaybackSettings,
    restoreLastSong,
    cleanupEventListeners,
  ])

  useHotkeys(
    HOTKEYS.playPause,
    (e) => {
      // 焦点在按钮 / 链接 / 菜单项上时让原生 Space 激活控件，避免与全局播放暂停叠加。
      // 注意不能给 useHotkeys 传 preventDefault: true：它会在回调前就 preventDefault，
      // 即使这里 return 也会阻止按钮的原生 Space 激活；改为只在自己处理时阻止滚动。
      if (isInteractiveHotkeyTarget(e.target)) return
      e.preventDefault()
      togglePlay()
    },
    { enableOnFormTags: false },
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
      if (!searchInput) {
        toast('当前页面没有可搜索的列表', { duration: 1500 })
        return
      }
      searchInput.focus()
      searchInput.select()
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
    (e) => {
      if (isSongListKeyboardTarget(e.target)) return
      e.preventDefault()
      const v = usePlayerStore.getState().volume
      setVolume(Math.min(1, v + APP_CONFIG.player.volumeStep))
    },
    { enableOnFormTags: false },
    [setVolume]
  )
  useHotkeys(
    HOTKEYS.volumeDown,
    (e) => {
      if (isSongListKeyboardTarget(e.target)) return
      e.preventDefault()
      const v = usePlayerStore.getState().volume
      setVolume(Math.max(0, v - APP_CONFIG.player.volumeStep))
    },
    { enableOnFormTags: false },
    [setVolume]
  )

  const pushViewHistory = useCallback((view: ViewType) => {
    const history = viewHistoryRef.current
    if (history.entries[history.index] === view) return
    const entries = history.entries.slice(0, history.index + 1)
    entries.push(view)
    if (entries.length > 60) entries.shift()
    viewHistoryRef.current = { entries, index: entries.length - 1 }
  }, [])

  const handleViewChange = useCallback(
    (view: ViewType) => {
      // 明确点了某个导航项就是想看那个视图，mini 卡片不该继续占着主内容区
      cancelToNormal()
      pushViewHistory(view)
      const from = currentViewRef.current
      if (view !== 'settings') {
        previousViewRef.current = view
      }
      currentViewRef.current = view
      setViewEnterDir(resolveEnterDirection(from, view))
      // 重新点击已激活的「本地 / 我喜欢」：回到列表顶部，不触发「正在播放」的定位锁定
      if (from === view && (view === 'local' || view === 'liked')) {
        window.dispatchEvent(new Event(RESET_SONG_LIST_SCROLL_EVENT))
      }
      startViewTransition(() => {
        setShowLyrics(false)
        setAgentLyricsRequest(null)
        setCurrentView(view)
      })
    },
    [cancelToNormal, pushViewHistory]
  )

  // 视图返回 / 前进：先让当前视图的详情页消费，否则按视图历史切换
  const navigateViewHistory = useCallback(
    (delta: -1 | 1) => {
      if (delta < 0) {
        if (requestNavigateBack()) return
        if (showLyricsRef.current) {
          window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
          return
        }
      } else if (requestNavigateForward()) {
        return
      }
      const history = viewHistoryRef.current
      const nextIndex = history.index + delta
      if (nextIndex < 0 || nextIndex >= history.entries.length) return
      const target = history.entries[nextIndex]
      const from = currentViewRef.current
      history.index = nextIndex
      if (target === from) return
      cancelToNormal()
      if (target !== 'settings') {
        previousViewRef.current = target
      }
      currentViewRef.current = target
      setViewEnterDir(resolveEnterDirection(from, target))
      startViewTransition(() => {
        setShowLyrics(false)
        setAgentLyricsRequest(null)
        setCurrentView(target)
      })
    },
    [cancelToNormal]
  )

  // 点击侧栏空白处：歌词模式下退出歌词页。
  // 走事件而不是直接 setShowLyrics(false)，让 LyricsView 自己播完 200ms 退场动画。
  // 非歌词模式下什么都不做（空白处点击不该有副作用）。
  const handleSidebarBlankClick = useCallback(() => {
    if (!showLyricsRef.current) return
    window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
  }, [])

  // 列表行内点击「专辑名 / 歌手名」或全局搜索选择歌单：切到对应视图，详情由视图消费请求后打开
  const entityNavRequest = useEntityNavStore((s) => s.request)
  const consumeEntityNav = useEntityNavStore((s) => s.consume)
  const [pendingLocateView, setPendingLocateView] = useState<ViewType | null>(null)
  useEffect(() => {
    if (!entityNavRequest) return
    if (entityNavRequest.type === 'view') {
      handleViewChange(entityNavRequest.view)
      if (entityNavRequest.locateCurrent) setPendingLocateView(entityNavRequest.view)
      consumeEntityNav()
      return
    }
    if (entityNavRequest.type === 'playlist') {
      handleViewChange('playlists')
    } else {
      handleViewChange('albums')
    }
  }, [entityNavRequest, handleViewChange, consumeEntityNav])

  // 顶层视图切换完成、列表组件挂载后再触发一次定位（子组件 effect 先于父组件 effect 注册监听）
  useEffect(() => {
    if (!pendingLocateView || currentView !== pendingLocateView) return
    setPendingLocateView(null)
    window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT))
  }, [pendingLocateView, currentView])

  // 进场动画结束会回调 finishNormalEnter；动画被跳过 / 页面不可见时用定时器兜底，避免状态卡住
  useEffect(() => {
    if (!enteringNormal || !normalReady) return
    const timer = window.setTimeout(() => finishNormalEnter(), 900)
    return () => window.clearTimeout(timer)
  }, [enteringNormal, normalReady, finishNormalEnter])

  // 点击 Logo：进入 / 退出 mini 模式。进入时收起歌词页，避免两张卡片叠在主内容区。
  const handleToggleMini = useCallback(() => {
    if (miniModeRef.current) {
      exitMini()
      return
    }
    setShowLyrics(false)
    setAgentLyricsRequest(null)
    useUiStore.getState().setQueuePanelOpen(false)
    restoreMiniPanels()
    // 先把 MiniPlayerView 的懒加载 chunk 预热起来，配合 160ms 淡出窗口期隐藏首次加载耗时
    void loadMiniPlayerView().catch(() => {})
    enterMini()
  }, [enterMini, exitMini])

  // mini 模式下双击专辑封面：只退出，不做进入
  const handleExitMini = useCallback(() => {
    exitMini()
  }, [exitMini])

  // ESC 兜底（浮层 / 多选 / 详情 / 歌词通过 useEscapeLayer 分层栈优先消费）：
  // 退出 mini → 设置输入框失焦 / 退出设置 → 清空搜索
  useHotkeys(
    HOTKEYS.escape,
    () => {
      if (showLyrics) {
        setShowLyrics(false)
        return
      }
      if (miniPhase !== 'normal') {
        exitMini()
        return
      }
      if (currentView === 'settings') {
        const active = document.activeElement
        if (isEditableElement(active)) {
          ;(active as HTMLElement).blur()
          return
        }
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
    [showLyrics, miniPhase, exitMini, currentView, handleViewChange]
  )

  const handleToggleSettings = useCallback(() => {
    cancelToNormal()
    const from = currentViewRef.current
    let target: ViewType
    if (from === 'settings') {
      target = previousViewRef.current
      const history = viewHistoryRef.current
      if (history.index > 0 && history.entries[history.index - 1] === target) {
        history.index -= 1
      } else {
        pushViewHistory(target)
      }
    } else {
      previousViewRef.current = from
      target = 'settings'
      pushViewHistory(target)
    }
    currentViewRef.current = target
    setViewEnterDir(resolveEnterDirection(from, target))
    startViewTransition(() => {
      setShowLyrics(false)
      setAgentLyricsRequest(null)
      setCurrentView(target)
    })
  }, [cancelToNormal, pushViewHistory])

  const handleToggleLyrics = useCallback(() => {
    if (showLyricsRef.current) {
      setShowLyrics(false)
      setAgentLyricsRequest(null)
    } else {
      setShowLyrics(true)
    }
  }, [])

  const handleLyricsClosed = useCallback(() => {
    setShowLyrics(false)
    setAgentLyricsRequest(null)
  }, [])

  // ==================== Agent 白名单界面桥 ====================
  const handleAgentOpenLyrics = useCallback(() => {
    // mini 模式下的「打开歌词」作用于专辑底部的 mini 歌词，不再退出 mini
    if (miniModeRef.current) {
      useMiniLyricsStore.getState().setOpen(true)
      useMiniQueueStore.getState().setOpen(false)
      return
    }
    setAgentLyricsRequest(null)
    setShowLyrics(true)
  }, [])

  const handleAgentCloseLyrics = useCallback(() => {
    if (miniModeRef.current) useMiniLyricsStore.getState().setOpen(false)
    if (!showLyricsRef.current) return
    window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
  }, [])

  const handleAgentOpenMiniLyrics = useCallback(() => {
    useMiniLyricsStore.getState().setOpen(true)
    useMiniQueueStore.getState().setOpen(false)
  }, [])

  const handleAgentCloseMiniLyrics = useCallback(() => {
    useMiniLyricsStore.getState().setOpen(false)
  }, [])

  const handleAgentOpenMiniQueue = useCallback(() => {
    openMiniQueuePanel()
  }, [])

  const handleAgentCloseMiniQueue = useCallback(() => {
    useMiniQueueStore.getState().setOpen(false)
  }, [])

  const handleAgentSetLyricsStyle = useCallback(
    (styleNumber: 1 | 2 | 3 | 4) => {
      const style: ImmersiveLyricsStyle =
        styleNumber === 1
          ? 'classic'
          : styleNumber === 2
            ? 'flat-fx'
            : styleNumber === 3
              ? 'windows'
              : 'wild'
      useMiniLyricsStore.getState().suspend()
      if (miniModeRef.current) exitMini()
      writeImmersiveLyricsStyle(style)
      agentLyricsSeqRef.current += 1
      setAgentLyricsRequest({ style, seq: agentLyricsSeqRef.current })
      setShowLyrics(true)
    },
    [exitMini]
  )

  const handleAgentEnterMini = useCallback(() => {
    if (miniModeRef.current) return
    restoreMiniPanels()
    useUiStore.getState().setQueuePanelOpen(false)
    setShowLyrics(false)
    setAgentLyricsRequest(null)
    void loadMiniPlayerView().catch(() => {})
    enterMini()
  }, [enterMini])

  const handleAgentExitMini = useCallback(() => {
    suspendMiniPanels()
    exitMini()
  }, [exitMini])

  const handleAgentOpenView = useCallback(
    (view: AgentViewTarget) => {
      if (view === 'albums' || view === 'artists') {
        // 走跨视图实体导航：App 切到专辑视图，AlbumsView 消费后切浏览方式并关闭详情
        useEntityNavStore.getState().navigate({ type: 'browse', mode: view })
        return
      }
      handleViewChange(view)
    },
    [handleViewChange]
  )

  // 进入歌手 / 专辑详情：由实体导航 effect 切到专辑视图，AlbumsView 打开对应详情并停留在那里
  const handleAgentOpenArtist = useCallback((artistKey: string) => {
    useEntityNavStore.getState().navigate({ type: 'artist', key: artistKey })
  }, [])

  const handleAgentOpenAlbum = useCallback((albumKey: string) => {
    useEntityNavStore.getState().navigate({ type: 'album', key: albumKey })
  }, [])

  const handleAgentOpenPlaylist = useCallback((playlistId: string) => {
    useEntityNavStore.getState().navigate({ type: 'playlist', id: playlistId })
  }, [])

  const handleAgentSetSidebarCollapsed = useCallback((collapsed: boolean) => {
    useUiStore.getState().setSidebarCollapsed(collapsed)
  }, [])

  const handleAgentSetQueuePanelOpen = useCallback(
    (open: boolean) => {
      if (open && miniModeRef.current) {
        // mini 没有底栏：先退出 mini 再打开播放队列面板；只收起面板，不覆盖记忆
        suspendMiniPanels()
        exitMini()
      }
      useUiStore.getState().setQueuePanelOpen(open)
    },
    [exitMini]
  )

  const handleAgentLocateCurrent = useCallback(() => {
    window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT))
  }, [])

  useEffect(() => {
    const releaseListener = acquireAgentControlListener()
    const unregisterUi = registerAgentUiHandlers({
      openLyrics: handleAgentOpenLyrics,
      closeLyrics: handleAgentCloseLyrics,
      setLyricsStyle: handleAgentSetLyricsStyle,
      openMiniLyrics: handleAgentOpenMiniLyrics,
      closeMiniLyrics: handleAgentCloseMiniLyrics,
      openMiniQueue: handleAgentOpenMiniQueue,
      closeMiniQueue: handleAgentCloseMiniQueue,
      enterMini: handleAgentEnterMini,
      exitMini: handleAgentExitMini,
      openView: handleAgentOpenView,
      openArtist: handleAgentOpenArtist,
      openAlbum: handleAgentOpenAlbum,
      openPlaylist: handleAgentOpenPlaylist,
      setSidebarCollapsed: handleAgentSetSidebarCollapsed,
      setQueuePanelOpen: handleAgentSetQueuePanelOpen,
      locateCurrent: handleAgentLocateCurrent,
      getUiState: () => ({
        lyricsOpen: showLyricsRef.current,
        mini: miniModeRef.current,
        miniLyricsOpen: useMiniLyricsStore.getState().open,
        miniQueueOpen: useMiniQueueStore.getState().open,
        currentView: currentViewRef.current,
        sidebarCollapsed: useUiStore.getState().sidebarCollapsed,
        queuePanelOpen: useUiStore.getState().queuePanelOpen,
      }),
    })
    return () => {
      unregisterUi()
      releaseListener()
    }
  }, [
    handleAgentOpenLyrics,
    handleAgentCloseLyrics,
    handleAgentSetLyricsStyle,
    handleAgentOpenMiniLyrics,
    handleAgentCloseMiniLyrics,
    handleAgentOpenMiniQueue,
    handleAgentCloseMiniQueue,
    handleAgentEnterMini,
    handleAgentExitMini,
    handleAgentOpenView,
    handleAgentOpenArtist,
    handleAgentOpenAlbum,
    handleAgentOpenPlaylist,
    handleAgentSetSidebarCollapsed,
    handleAgentSetQueuePanelOpen,
    handleAgentLocateCurrent,
  ])

  // 曲库首屏加载完成后通知本机控制服务「界面可接收命令」，CLI 冷启动会等待这个信号
  const libraryLoading = useLibraryStore((s) => s.isLoading)
  useEffect(() => {
    if (libraryLoading) return
    void notifyAgentControlUiReady()
  }, [libraryLoading])

  // #8 修复：useCallback 稳定引用，避免破坏 Sidebar memo
  const handleShowShortcuts = useCallback(() => {
    setShowShortcuts(true)
  }, [])
  const handleCloseCommandPalette = useCallback(() => {
    setShowCommandPalette(false)
  }, [])

  // 扩展热键：Cmd/Ctrl+K 全局搜索、Cmd+, 设置、Cmd+L 歌词、Cmd+Shift+M mini
  useHotkeys(
    HOTKEYS.commandPalette,
    (e) => {
      e.preventDefault()
      setShowCommandPalette((v) => !v)
    },
    { enableOnFormTags: true },
    []
  )
  useHotkeys(
    HOTKEYS.settings,
    (e) => {
      e.preventDefault()
      handleToggleSettings()
    },
    { enableOnFormTags: true },
    [handleToggleSettings]
  )
  useHotkeys(
    HOTKEYS.lyrics,
    (e) => {
      e.preventDefault()
      if (miniModeRef.current) exitMini()
      handleToggleLyrics()
    },
    { enableOnFormTags: true },
    [exitMini, handleToggleLyrics]
  )
  useHotkeys(
    HOTKEYS.mini,
    (e) => {
      e.preventDefault()
      handleToggleMini()
    },
    { enableOnFormTags: true },
    [handleToggleMini]
  )

  // Ctrl+1..6 直接切换前 6 个视图
  useHotkeys(
    'ctrl+1',
    (e) => {
      e.preventDefault()
      handleViewChange('liked')
    },
    { enableOnFormTags: false },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+2',
    (e) => {
      e.preventDefault()
      handleViewChange('history')
    },
    { enableOnFormTags: false },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+3',
    (e) => {
      e.preventDefault()
      handleViewChange('local')
    },
    { enableOnFormTags: false },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+4',
    (e) => {
      e.preventDefault()
      handleViewChange('albums')
    },
    { enableOnFormTags: false },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+5',
    (e) => {
      e.preventDefault()
      handleViewChange('playlists')
    },
    { enableOnFormTags: false },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+6',
    (e) => {
      e.preventDefault()
      handleViewChange('hidden')
    },
    { enableOnFormTags: false },
    [handleViewChange]
  )

  // Alt+← / Alt+→ 与鼠标侧键：详情返回 / 视图历史前进后退
  useHotkeys(
    'alt+left',
    (e) => {
      e.preventDefault()
      navigateViewHistory(-1)
    },
    { enableOnFormTags: false },
    [navigateViewHistory]
  )
  useHotkeys(
    'alt+right',
    (e) => {
      e.preventDefault()
      navigateViewHistory(1)
    },
    { enableOnFormTags: false },
    [navigateViewHistory]
  )
  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault()
        navigateViewHistory(-1)
      } else if (e.button === 4) {
        e.preventDefault()
        navigateViewHistory(1)
      }
    }
    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) e.preventDefault()
    }
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('auxclick', onAuxClick)
    return () => {
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('auxclick', onAuxClick)
    }
  }, [navigateViewHistory])

  const renderView = () => {
    if (showLyrics) {
      return <LyricsView onClose={handleLyricsClosed} agentStyleRequest={agentLyricsRequest} />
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
        return <SettingsView onShowShortcuts={handleShowShortcuts} />
      default:
        return <LikedView />
    }
  }

  const inMiniPhase = miniPhase === 'mini' || miniPhase === 'exiting-mini'
  // mini 层只在窗口真的缩成正方形后挂载：避免先以旧大窗口尺寸显示超大专辑图再突然缩小
  const showMiniLayer = inMiniPhase && miniReady
  // 正常层一回到 normal 阶段就先挂载：窗口还在恢复尺寸 / 正常界面 chunk 还在渲染时先以 hidden 预热，
  // 避免旧实现等 normalReady 后才整页挂载导致的「黑一下 + 卡一下」；恢复完成再淡入。
  const showNormalShell = !inMiniPhase
  const normalShellPreparing = enteringNormal && !normalReady

  const normalShellMotion =
    miniPhase === 'entering-mini'
      ? 'mode-fade-out'
      : normalShellPreparing
        ? 'mode-enter-preparing'
        : enteringNormal
          ? 'mode-enter-normal'
          : ''

  const handleNormalShellAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && event.animationName === 'normal-mode-enter') {
      finishNormalEnter()
    }
  }

  return (
    <>
      <AlbumSurfaceThemeSync />
      <ThemeShellSync />
      <MacFullscreenExitHint />
      <ContextMenuHoverHint />
      <div
        className="relative h-screen flex flex-col text-white overflow-hidden select-none"
        style={{ backgroundColor: showMiniLayer ? 'transparent' : mainBgColor }}
        data-mini-phase={miniPhase}
      >
        {/* 正常模式整层：进入 mini 时先淡出缩小，退出 mini 后等窗口恢复完成再弹性入场 */}
        {showNormalShell && (
          <div
            className={`relative flex-1 min-h-0 flex flex-col ${normalShellMotion} ${
              isThemeBackground ? 'main-bg-theme-shell' : ''
            } ${glassEnabled ? 'main-bg-glass-shell' : ''}`}
            data-main-background-kind={backgroundKind}
            data-main-background-mode={backgroundMode}
            data-main-bg-tone={isThemeBackground ? backgroundTone : undefined}
            data-fun-context-hint
            onAnimationEnd={handleNormalShellAnimationEnd}
          >
            {/* 背景层放在正常模式层内：进入 mini 时跟界面一起淡出，mini 模式下不会涂满圆角外 */}
            <MainBackground baseColor={mainBgColor} />
            <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
              <Sidebar
                currentView={currentView}
                onViewChange={handleViewChange}
                onToggleSettings={handleToggleSettings}
                onPrefetchView={prefetchView}
                backgroundColor={sidebarBgColor}
                onLogoClick={handleToggleMini}
                miniMode={isMiniActive}
                onBlankClick={handleSidebarBlankClick}
              />
              <main
                className={`flex-1 overflow-hidden min-w-0 ${
                  isViewPending ? 'view-shell-pending' : ''
                }`}
                aria-busy={isViewPending || undefined}
                data-view-pending={isViewPending ? 'true' : undefined}
              >
                {/* 视图级错误隔离：单个视图崩溃不影响 Sidebar/PlayerBar，切视图自动重置 */}
                <ErrorBoundary
                  key={showLyrics ? 'lyrics' : currentView}
                  fullScreen={false}
                  title="页面加载出错"
                >
                  {/* 方向感知入场：淡入 + 轻滑入 + 上浮（尊重 reduce-motion） */}
                  <div
                    key={showLyrics ? 'lyrics-view' : currentView}
                    className={`view-enter h-full ${
                      viewEnterDir === 'left' ? 'view-enter-left' : 'view-enter-right'
                    }`}
                  >
                    <Suspense fallback={<ViewLoadingFallback />}>{renderView()}</Suspense>
                  </div>
                </ErrorBoundary>
              </main>
            </div>

            {/* 底栏：整条铺满窗口宽度、贴底、直角（不再是悬浮圆角条） */}
            <div className="relative z-10 flex-shrink-0">
              <PlayerBar onToggleLyrics={handleToggleLyrics} backgroundColor={playerBarBgColor} />
            </div>
          </div>
        )}

        {/* mini 模式：整个窗口只剩专辑图；退出时先淡出缩小，再恢复正常界面 */}
        {showMiniLayer && (
          <div
            className={`absolute inset-0 z-10 ${
              miniPhase === 'exiting-mini' ? 'mini-mode-leave' : 'mini-mode-enter'
            }`}
          >
            <Suspense fallback={<ViewLoadingFallback />}>
              <MiniPlayerView onExit={handleExitMini} />
            </Suspense>
          </div>
        )}

        {/* Windows 去掉原生标题栏后：正常界面右上角自绘 - □ ×；mini 模式不显示 */}
        {showNormalShell && !isMiniActive && !normalShellPreparing && (
          <WindowControls
            backgroundColor={sidebarBgColor}
            showMacTrafficPill={sidebarCollapsed}
            keepMacTrafficPillMounted
          />
        )}

        {/* 弹层懒加载：fallback 用 null 而非 spinner，避免加载瞬间闪烁加载态 */}
        <Suspense fallback={null}>
          <AlertDialog />
        </Suspense>

        <Suspense fallback={null}>
          <PlaylistDialogs />
        </Suspense>

        <Suspense fallback={null}>
          <ArtistCoverDialog />
        </Suspense>

        {/* 歌曲右键菜单：全局只挂一次，任意列表 / 队列右键都可唤起 */}
        <SongContextMenu />

        {/* 「加入歌单」小浮层：贴着触发按钮弹出，不遮挡整屏 */}
        <PlaylistPickerPopover />

        <Suspense fallback={null}>
          <ShortcutsHelp open={showShortcuts} onClose={() => setShowShortcuts(false)} />
        </Suspense>

        <Suspense fallback={null}>
          <GlobalCommandPalette open={showCommandPalette} onClose={handleCloseCommandPalette} />
        </Suspense>

        {osDragActive && (
          <div className="pointer-events-none fixed inset-3 z-[200] flex items-center justify-center rounded-[24px] border-2 border-dashed border-white/50 bg-[var(--scrim)]">
            <div className="theme-overlay rounded-[20px] border border-[color:var(--hairline)] bg-[var(--surface-2)] px-6 py-4 text-center shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)]">
              <p className="text-[15px] font-semibold text-white">松开导入到曲库</p>
              <p className="mt-1 text-[12px] text-zinc-400">
                歌曲不在主目录时会自动把所在文件夹添加为副文件夹
              </p>
            </div>
          </div>
        )}

        <Toaster
          position="bottom-right"
          offset={{ bottom: 96, right: 24 }}
          toastOptions={{
            style: {
              // 右键空白区 / 操作提示：保留一点专辑主题色倾向，但整体压暗一大档
              background: 'color-mix(in srgb, var(--theme-surface-2, #17171b) 34%, #050506)',
              color: '#fff',
              border: '1px solid rgba(255, 255, 255, 0.12)',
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
