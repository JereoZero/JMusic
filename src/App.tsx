import { Suspense, useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import Sidebar from './components/Sidebar'
import PlayerBar from './components/PlayerBar'
import SongContextMenu from './components/SongContextMenu'
import PlaylistPickerPopover from './components/PlaylistPickerPopover'
import WindowControls from './components/WindowControls'
import ErrorBoundary from './components/ErrorBoundary'
import AlbumSurfaceThemeSync from './components/AlbumSurfaceThemeSync'
import ThemeShellSync from './components/ThemeShellSync'
import NativeMaterialSync from './components/NativeMaterialSync'
import NativeGlassOverlaySync from './components/NativeGlassOverlaySync'
import MacFullscreenExitHint from './components/MacFullscreenExitHint'
import MainBackground from './components/MainBackground'
import ContextMenuHoverHint from './components/ContextMenuHoverHint'
import LikedView from './views/LikedView'
import {
  LocalView,
  AlbumsView,
  PlaylistsView,
  HiddenView,
  HistoryView,
  SettingsView,
  LyricsView,
  MiniPlayerView,
  AlertDialog,
  PlaylistDialogs,
  ArtistCoverDialog,
  ShortcutsHelp,
  GlobalCommandPalette,
} from './app/lazyViews'
import ViewLoadingFallback from './app/ViewLoadingFallback'
import { useLibraryStore } from './stores/libraryStore'
import { useUiStore } from './stores/uiStore'
import { useBackgroundStore } from './stores/backgroundStore'
import { getMainBackgroundKind } from './utils/mainBackground'
import { NATIVE_MATERIAL_ROOT_SCRIM, shouldUseNativeMaterial } from './utils/nativeMaterial'
import { isMacOS } from './utils/platform'
import { useTheme } from './hooks/useTheme'
import { useShellBackgroundColors } from './hooks/useShellBackgroundColors'
import { useDragRegion } from './hooks/useDragRegion'
import { useBlankAreaContextHint } from './hooks/useBlankAreaContextHint'
import { useCursorProbe } from './hooks/useCursorProbe'
import { useFileDropImport } from './hooks/useFileDropImport'
import { useAppLifecycle } from './hooks/useAppLifecycle'
import { useStartupWarmup } from './hooks/useStartupWarmup'
import { useViewNavigation } from './hooks/useViewNavigation'
import { useMiniShell } from './hooks/useMiniShell'
import { useMiniToastGuard } from './hooks/useMiniToastGuard'
import { useAppHotkeys } from './hooks/useAppHotkeys'
import { useAgentBridge } from '@agent-bridge'
import { useNativeMaterialControl } from './hooks/useNativeMaterialControl'
import { useNativeMiniBridge, useNativeMiniCapability } from './hooks/useNativeMini'
import { useStartupMini } from './hooks/useStartupMini'
import { shouldUseNativeMini } from './utils/nativeMini'
import { pruneLyricOffsetsForLibrary } from './hooks/useLyricOffset'
import { notifyAppInteractive } from './utils/startupShell'
import { invokeRaw } from './api/core'

function AppContent() {
  // 初始化主题
  useTheme()

  // S5-21：React 首帧已提交 → 记录启动耗时；启动壳等 UI 缩放落定后在此后安全退场
  useEffect(() => {
    notifyAppInteractive()
  }, [])

  // 曲库变更后清理已失效路径的歌词偏移，避免旧歌曲记录永久堆积
  const librarySongs = useLibraryStore((s) => s.songs)
  const libraryLoading = useLibraryStore((s) => s.isLoading)
  useEffect(() => {
    if (libraryLoading) return
    pruneLyricOffsetsForLibrary(librarySongs)
  }, [librarySongs, libraryLoading])

  // 启用全局窗口拖动（macOS titleBarStyle=Overlay 模式）
  useDragRegion()

  // 空白处右键：显示轻量提示，替代空操作 / WebView 原生右键菜单
  useBlankAreaContextHint()

  // 未聚焦窗口的 hover 合成（macOS）：后端推送光标位置，这里补上 hover 反馈
  useCursorProbe()

  // 原生文件拖入：歌曲不在主目录时后端会自动将所在文件夹添加为副文件夹，再扫描并刷新曲库
  const fetchSongsAfterScan = useLibraryStore((s) => s.fetchSongsAfterScan)
  const { osDragActive } = useFileDropImport({ fetchSongsAfterScan })

  // 开发者模式隐藏功能 `native-mini`：默认开启，独立于开发者模式；非 macOS 永远回退 React Mini。
  // Rust 加载 SwiftUI dylib 失败或运行期显示/更新失败时也会自动回退，避免 Mini 不可用。
  const nativeMiniSwitchEnabled = useBackgroundStore((s) => s.hiddenFeatures['native-mini'])
  const nativeMiniCapability = useNativeMiniCapability()
  const [nativeMiniRuntimeFailed, setNativeMiniRuntimeFailed] = useState(false)
  const nativeMiniMode = shouldUseNativeMini({
    isMacOS,
    switchEnabled: Boolean(nativeMiniSwitchEnabled),
    nativeAvailable: nativeMiniCapability.available,
    failed: nativeMiniRuntimeFailed,
  })

  const miniShell = useMiniShell({
    closeLyrics: () => nav.setShowLyrics(false),
    nativeMiniMode,
  })
  const nativeMiniModeActive = miniShell.nativeMiniMode
  const nav = useViewNavigation({ cancelToNormal: miniShell.cancelToNormal })

  // 生命周期副作用：窗口降载、初始曲库 / 播放器初始化、扫描监听、更新提示、主题回落、缩放同步
  useAppLifecycle()
  // 启动分步预热与视图 chunk 预取
  const { prefetchView } = useStartupWarmup()
  // 全局热键 / 侧键历史导航
  useAppHotkeys({
    handleViewChange: nav.handleViewChange,
    navigateViewHistory: nav.navigateViewHistory,
    handleToggleSettings: nav.handleToggleSettings,
    handleToggleLyrics: nav.handleToggleLyrics,
    handleToggleMini: miniShell.handleToggleMini,
    exitMini: miniShell.exitMini,
    showLyrics: nav.showLyrics,
    miniPhase: miniShell.miniPhase,
    currentView: nav.currentView,
    miniModeRef: miniShell.miniModeRef,
    previousViewRef: nav.previousViewRef,
    setShowLyrics: nav.setShowLyrics,
    setShowShortcuts: nav.setShowShortcuts,
    setShowCommandPalette: nav.setShowCommandPalette,
  })
  // 本机 Agent 白名单控制：界面动作桥接、状态上报与歌词样式请求
  const { agentLyricsRequest } = useAgentBridge({
    currentViewRef: nav.currentViewRef,
    showLyrics: nav.showLyrics,
    showLyricsRef: nav.showLyricsRef,
    setShowLyrics: nav.setShowLyrics,
    handleViewChange: nav.handleViewChange,
    miniModeRef: miniShell.miniModeRef,
    handleToggleMini: miniShell.handleToggleMini,
    exitMini: miniShell.exitMini,
  })

  // 主容器 / 侧栏 / 底栏统一订阅展示色：取色 pending 期间保留上一首配色，不直接读原始 coverStore.colors
  const { mainBgColor, sidebarBgColor, playerBarBgColor } = useShellBackgroundColors()
  // 边缘（侧栏 / 底栏）也跟着专辑变色，但亮度比内容区更低一档，避免和内容抢视线
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed)
  // 主题设置是整屏主题：渐变 / 模糊 / 液态玻璃档位下侧栏、底栏、歌词界面一起透出整屏背景；玻璃质感由独立开关控制
  const backgroundMode = useBackgroundStore((s) => s.mode)
  const backgroundKind = getMainBackgroundKind(backgroundMode)
  const glassEnabled = useBackgroundStore((s) => s.glass)
  const nativeMaterialEnabled = useBackgroundStore((s) => s.hiddenFeatures['native-material'])
  // 平面主题（平面 1 / 平面 2）使用不透明专辑表面色；渐变 / 模糊 / 液态玻璃主题让整屏背景穿透
  const isThemeBackground = backgroundKind !== 'plane'
  // 仅 macOS 且选择「Mac 液态玻璃」主题时尝试系统原生材质；隐藏功能子开关独立生效，不依赖开发者模式。
  // Windows 不请求系统原生材质，由 MainBackground 的 Win11 风格 CSS 透光背景承接。
  const nativeMaterialRequested = shouldUseNativeMaterial({
    isMacOS,
    hiddenFeatureEnabled: nativeMaterialEnabled,
    mode: backgroundMode,
  })
  // Rust 安装失败时降级 active=false，完整回退 CSS 背景/根遮罩（S2-13）
  const { active: nativeMaterialActive, handleFailure: handleNativeMaterialFailure } =
    useNativeMaterialControl(nativeMaterialRequested)

  const {
    currentView,
    showLyrics,
    isViewPending,
    viewEnterDir,
    showShortcuts,
    showCommandPalette,
    handleViewChange,
    handleToggleSettings,
    handleLyricsClosed,
    handleSidebarBlankClick,
    handleShowShortcuts,
    handleCloseCommandPalette,
  } = nav

  const {
    miniPhase,
    isMiniActive,
    miniReady,
    showMiniLayer,
    showNormalShell,
    normalShellPreparing,
    normalShellMotion,
    handleNormalShellAnimationEnd,
  } = miniShell

  // 主界面的 toast 不进入 Mini 小窗：进出 Mini 清空已有提示，Mini 期间隐藏 Toaster
  const toasterStyle = useMiniToastGuard(isMiniActive)

  // 把当前界面模式同步给 Rust：托盘 / Dock「显示界面」、左键托盘与点 Dock 图标据此恢复
  // Mini（原生面板）/ 主界面 / 全屏歌词；避免原生 Mini 激活时误显示隐藏的空白主窗口。
  useEffect(() => {
    const mode = isMiniActive ? 'mini' : showLyrics ? 'lyrics' : 'main'
    void invokeRaw<void>('set_interface_mode', {
      mode,
      nativeMini: isMiniActive && nativeMiniModeActive,
    }).catch((err) => {
      console.warn('[interface-mode] 同步界面模式失败:', err)
    })
  }, [isMiniActive, showLyrics, nativeMiniModeActive])

  // macOS SwiftUI 原生 Mini：展示时隐藏主窗口并推送快照；关闭开关 / 加载失败自动回退 React Mini
  const handleNativeMiniFailure = (message: string) => {
    console.warn('[native-mini] 原生窗口失败，回退 React Mini:', message)
    setNativeMiniRuntimeFailed(true)
  }
  useNativeMiniBridge({
    enabled: nativeMiniModeActive,
    visible: showMiniLayer,
    onExit: miniShell.handleExitMini,
    onFailure: handleNativeMiniFailure,
  })
  // macOS 冷启动即 Mini（原生优先，不可用回退 React Mini），窗口在状态就绪前保持隐藏
  useStartupMini({
    nativeMiniChecked: nativeMiniCapability.checked,
    nativeMiniModeActive,
    miniActive: isMiniActive,
    miniPhase,
    miniReady,
    handleToggleMini: miniShell.handleToggleMini,
  })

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

  return (
    <>
      <AlbumSurfaceThemeSync />
      <ThemeShellSync />
      <NativeMaterialSync
        enabled={nativeMaterialActive && (!showMiniLayer || nativeMiniModeActive)}
        onFailure={handleNativeMaterialFailure}
      />
      <NativeGlassOverlaySync enabled={glassEnabled && showNormalShell && !isMiniActive} />
      <MacFullscreenExitHint />
      <ContextMenuHoverHint />
      <div
        className="relative h-screen flex flex-col text-white overflow-hidden select-none"
        style={{
          backgroundColor:
            showMiniLayer && !nativeMiniModeActive
              ? 'transparent'
              : nativeMaterialActive
                ? NATIVE_MATERIAL_ROOT_SCRIM
                : mainBgColor,
        }}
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
            data-fun-context-hint
            onAnimationEnd={handleNormalShellAnimationEnd}
          >
            {/* 背景层放在正常模式层内：进入 mini 时跟界面一起淡出，mini 模式下不会涂满圆角外；
                原生材质激活时由 NSVisualEffectView 透出，不再绘制 CSS 整屏背景层；
                「Mac 液态玻璃」叠加一层极淡的专辑色氛围，让系统透光与界面主色同源 */}
            {!nativeMaterialActive && <MainBackground baseColor={mainBgColor} />}
            {nativeMaterialActive && backgroundKind === 'glass' && (
              <div
                aria-hidden="true"
                data-native-material-ambient
                className="native-material-ambient pointer-events-none absolute inset-0 z-0"
              />
            )}
            <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
              <Sidebar
                currentView={currentView}
                onViewChange={handleViewChange}
                onToggleSettings={handleToggleSettings}
                onPrefetchView={prefetchView}
                backgroundColor={sidebarBgColor}
                onLogoClick={miniShell.handleToggleMini}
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
                    <Suspense fallback={null}>{renderView()}</Suspense>
                  </div>
                </ErrorBoundary>
              </main>
            </div>

            {/* 底栏：整条铺满窗口宽度、贴底、直角（不再是悬浮圆角条） */}
            <div className="relative z-10 shrink-0">
              <PlayerBar
                onToggleLyrics={nav.handleToggleLyrics}
                backgroundColor={playerBarBgColor}
              />
            </div>
          </div>
        )}

        {/* mini 模式：整个窗口只剩专辑图；退出时先淡出缩小，再恢复正常界面。
            macOS 原生 SwiftUI Mini 启用时由独立原生面板展示，不挂载 React Mini 层。 */}
        {showMiniLayer && !nativeMiniModeActive && (
          <div
            className={`absolute inset-0 z-10 ${
              miniPhase === 'exiting-mini' ? 'mini-mode-leave' : 'mini-mode-enter'
            }`}
          >
            <Suspense fallback={<ViewLoadingFallback />}>
              <MiniPlayerView onExit={miniShell.handleExitMini} />
            </Suspense>
          </div>
        )}

        {/* Windows 去掉原生标题栏后：正常界面右上角自绘 - □ ×；mini 模式不显示 */}
        {showNormalShell && (!isMiniActive || nativeMiniModeActive) && !normalShellPreparing && (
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
          <ShortcutsHelp open={showShortcuts} onClose={() => nav.setShowShortcuts(false)} />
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
          mobileOffset={{ bottom: 96, right: 24 }}
          style={toasterStyle}
          toastOptions={{
            style: {
              // 右键空白区 / 操作提示：保留一点专辑主题色倾向，但整体压暗一大档
              background: 'color-mix(in srgb, var(--theme-surface-2, #17171b) 34%, #050506)',
              color: '#fff',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              borderRadius: '16px',
              fontSize: '13px',
              boxShadow:
                'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 16px 40px -14px rgba(0, 0, 0, 0.65)',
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
