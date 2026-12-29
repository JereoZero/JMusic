/* eslint-disable react-refresh/only-export-components -- Vite 启动入口文件，不导出组件 */
import React, { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import ReactDOM from 'react-dom/client'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { toast } from 'sonner'
import 'sonner/dist/styles.css'
import './styles/index.css'
import MiniPlayerView from './views/MiniPlayerView'
import SongContextMenu from './components/SongContextMenu'
import ThemeShellSync from './components/ThemeShellSync'
import { PrimaryColorSync } from './hooks/useTheme'
import ErrorBoundary from './components/ErrorBoundary'
import { useRetainedSongCover } from './hooks/useSongCover'
import { resolveSongAlbumCoverPath } from './utils/albumCoverCache'
import { applyPlatformClass } from './utils/platform'
import { applyPerformanceClass } from './utils/performance'
import { installGlobalErrorReporting } from './utils/diagnostics'
import { initDomTranslation } from './i18n/domTranslator'
import { applyInitialThemeAndShell } from './utils/themeBootstrap'
import { applyInitialUiScale } from './utils/uiScaleBootstrap'
import { hideStartupSplashForMiniPopup } from './utils/startupShell'
import { isInteractiveHotkeyTarget } from './utils/keyboard'
import { useMiniWindow } from './hooks/useMiniWindow'
import { useDragRegion } from './hooks/useDragRegion'
import { usePlayerStore } from './stores/playerStore'
import { ensurePlayQueueHydrated } from './stores/playQueueStore'
import { useLibraryStore } from './stores/libraryStore'
import { initCoverStore } from './stores/coverStore'
import { suspendMiniPanels } from './stores/miniPanels'
import {
  restoreStartupMiniFromBackend,
  restoreStartupMiniPlayer,
  scheduleStartupMiniQueueHydration,
} from './utils/startupMiniPlayer'
import { invokeRaw } from './api/core'
import * as api from './api/modules'
import { markStartupPhase } from './utils/startupMetrics'
import { IS_AURA_EDITION } from './config/edition'

type StartupStage = 'mini' | 'exiting' | 'mounting' | 'revealing' | 'main'

/** 退出 Mini → 主界面的过渡缓冲：纯深色幕布撑住窗口放大过程并等主界面落定，淡出总时长约 0.3s，最长约 0.9s */
const STARTUP_MAIN_BUFFER_MIN_MS = 160
const STARTUP_MAIN_BUFFER_MAX_MS = 900
const STARTUP_MAIN_CURTAIN_FADE_MS = 160

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      resolve()
      return
    }
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

function waitForMainLibraryReady(deadline: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    let unsubscribe: (() => void) | null = null
    let timer: number | null = null
    const finish = () => {
      if (settled) return
      settled = true
      if (timer !== null) window.clearTimeout(timer)
      unsubscribe?.()
      resolve()
    }
    const check = () => {
      const state = useLibraryStore.getState()
      if (!state.isLoading || state.error !== null || performance.now() >= deadline) {
        finish()
      }
    }
    unsubscribe = useLibraryStore.subscribe(check)
    timer = window.setTimeout(finish, Math.max(0, deadline - performance.now()))
    check()
  })
}

function StartupMainCurtain({ revealing, error }: { revealing: boolean; error: string | null }) {
  return (
    <div
      data-startup-main-curtain
      className="fixed inset-0 z-[9999] flex h-screen w-screen flex-col items-center justify-center gap-3 select-none"
      style={{
        background: '#09090b',
        color: '#f4f7fb',
        opacity: revealing ? 0 : 1,
        pointerEvents: revealing ? 'none' : 'auto',
        transition: `opacity ${STARTUP_MAIN_CURTAIN_FADE_MS}ms ease`,
      }}
    >
      {error && <p className="text-[12px] font-medium tracking-wide text-white/62">{error}</p>}
    </div>
  )
}

function StartupMiniRoot() {
  const [stage, setStage] = useState<StartupStage>('mini')
  const stageRef = useRef<StartupStage>('mini')
  stageRef.current = stage
  const [AppComponent, setAppComponent] = useState<ComponentType | null>(null)
  const [windowRestored, setWindowRestored] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const exitAtRef = useRef(0)
  const sawRestorePendingRef = useRef(false)
  const revealingRef = useRef(false)

  // 启动即 Mini 的窗口：先按保存的位置/尺寸在隐藏状态落位，封面等首屏内容就绪后再 show。
  // 这样用户第一眼看到的就是最终位置的小窗，不会先在屏幕中央闪一下再跳走。
  const { normalReady, initialMiniFrameReady } = useMiniWindow(stage === 'mini', undefined, {
    initialMini: true,
  })
  // 启动页直接挂 MiniPlayerView，不走 App 根组件；这里补挂全局拖动监听，
  // 保证首次从启动进入 mini 就能拖窗，而不是双击退出再回来后才可拖动。
  // 离开 mini 阶段时卸载监听，避免过渡期间与完整 App 的同名监听并存。
  useDragRegion(stage === 'mini')
  const currentPath = usePlayerStore((s) =>
    s.currentSong ? resolveSongAlbumCoverPath(s.currentSong) : undefined
  )
  const { cover: startupCover, isSettled: startupCoverSettled } = useRetainedSongCover(
    currentPath,
    'xlarge'
  )
  const windowShownRef = useRef(false)

  useEffect(() => {
    if (stage !== 'mini' || !initialMiniFrameReady || windowShownRef.current) return
    let cancelled = false
    let timer: number | null = null
    const revealWindow = async () => {
      if (cancelled || windowShownRef.current) return
      // 封面 data URL 较大，先等浏览器解码完再 show，避免第一眼看到占位图/空封面
      if (startupCover && typeof Image !== 'undefined') {
        try {
          const img = new Image()
          img.src = startupCover
          if (typeof img.decode === 'function') await img.decode()
        } catch {
          // 解码失败不阻塞窗口显示，交由 Mini 视图自身兜底
        }
      }
      if (cancelled || windowShownRef.current) return
      windowShownRef.current = true
      const docEl = document.documentElement
      let shown = false
      let opacitySafetyTimer: number | null = null
      try {
        const win = getCurrentWindow()
        // 窗口可见后 WebView 还会先合成一两帧；先把内容置透明，等完整首帧画好再显示，
        // 避免透明小窗第一眼只露出“暂无歌词”之类的文字或空背景。
        docEl.style.opacity = '0'
        opacitySafetyTimer = window.setTimeout(() => {
          docEl.style.opacity = '1'
        }, 400)
        await win.show()
        shown = true
        await new Promise<void>((resolve) => {
          if (typeof requestAnimationFrame !== 'function') {
            resolve()
            return
          }
          let frames = 0
          const onFrame = () => {
            frames += 1
            if (frames >= 4) resolve()
            else requestAnimationFrame(onFrame)
          }
          requestAnimationFrame(onFrame)
        })
        await wait(60)
        docEl.style.opacity = '1'
        await win.setFocus()
      } catch (err) {
        docEl.style.opacity = '1'
        if (!shown) windowShownRef.current = false
        console.error('[startup-mini] 显示迷你窗口失败:', err)
      } finally {
        if (opacitySafetyTimer !== null) window.clearTimeout(opacitySafetyTimer)
      }
    }
    const coverReady = Boolean(currentPath && (startupCover || startupCoverSettled))
    if (coverReady) {
      void revealWindow()
    } else {
      // 封面暂时未就绪（无当前曲 / 后端响应慢）时最多等一小段，避免窗口一直隐藏
      timer = window.setTimeout(() => {
        void revealWindow()
      }, 500)
    }
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [stage, initialMiniFrameReady, currentPath, startupCover, startupCoverSettled])

  // 启动即 Mini 期间同步通知 Rust 界面模式，托盘/单实例恢复按 Mini 窗口处理
  useEffect(() => {
    void invokeRaw<void>('set_interface_mode', { mode: 'mini', nativeMini: false }).catch((err) => {
      console.warn('[startup-mini] 同步界面模式失败:', err)
    })
    const timer = window.setTimeout(() => {
      void useLibraryStore.getState().fetchLikedPaths()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  const handleExit = useCallback(() => {
    if (stageRef.current !== 'mini') return
    ensurePlayQueueHydrated()
    // 启动即 Mini 阶段没有挂 Toaster：期间触发的 toast 状态会留在 sonner 模块里，
    // 若不清空，切到主界面挂载 App 后会突然浮现。退出 Mini 前统一清掉。
    toast.dismiss()
    exitAtRef.current = performance.now()
    document.documentElement.classList.add('mini-startup-exiting')
    stageRef.current = 'exiting'
    setStage('exiting')
    // 主界面首帧与初始曲库请求发出后，再放行 Rust 启动扫描，避免扫描占住数据库拖慢首屏/封面
    window.setTimeout(() => {
      void invokeRaw<void>('trigger_startup_scan').catch((err) => {
        console.warn('[startup-mini] 放行启动扫描失败:', err)
      })
    }, 1000)
    void import('./App')
      .then((mod) => {
        setAppComponent(() => mod.default)
      })
      .catch((error) => {
        console.error('[startup-mini] 主界面模块加载失败:', error)
        if (!revealingRef.current) {
          setLoadError('主界面加载失败，请重启应用')
        }
      })
  }, [])

  // 退出 Mini 后：等窗口恢复完成 + 主界面模块加载完成 → 才挂载完整 App（由深色幕布遮盖）
  useEffect(() => {
    if (stage !== 'exiting') return
    if (!normalReady) {
      sawRestorePendingRef.current = true
      return
    }
    if (sawRestorePendingRef.current) {
      setWindowRestored(true)
    }
  }, [stage, normalReady])

  useEffect(() => {
    if (stage === 'exiting' && windowRestored && AppComponent) {
      stageRef.current = 'mounting'
      setStage('mounting')
    }
  }, [stage, windowRestored, AppComponent])

  // 完整 App 挂载期间先保持幕布，等曲库数据落定且满足最短缓冲后再淡出幕布
  useEffect(() => {
    if (stage !== 'mounting' || !AppComponent) return
    let cancelled = false
    const run = async () => {
      const startedAt = exitAtRef.current || performance.now()
      const remainMin = Math.max(0, STARTUP_MAIN_BUFFER_MIN_MS - (performance.now() - startedAt))
      await wait(remainMin)
      if (cancelled) return
      await waitForMainLibraryReady(startedAt + STARTUP_MAIN_BUFFER_MAX_MS)
      if (cancelled) return
      await nextPaint()
      if (cancelled) return
      revealingRef.current = true
      stageRef.current = 'revealing'
      setStage('revealing')
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [stage, AppComponent])

  // 幕布淡出结束后切换到最终态：卸载幕布并清掉启动期专用类
  useEffect(() => {
    if (stage !== 'revealing') return
    const timer = window.setTimeout(() => {
      stageRef.current = 'main'
      setStage('main')
      document.documentElement.classList.remove('mini-startup', 'mini-startup-exiting')
    }, STARTUP_MAIN_CURTAIN_FADE_MS)
    return () => window.clearTimeout(timer)
  }, [stage])

  // 启动 Mini 期间的播放 / 退出热键（与主界面热键口径保持一致）
  useEffect(() => {
    if (stage !== 'mini') return
    const onKeyDown = (event: KeyboardEvent) => {
      const player = usePlayerStore.getState()
      if (event.code === 'Escape') {
        event.preventDefault()
        handleExit()
        return
      }
      if (event.code === 'Space') {
        if (isInteractiveHotkeyTarget(event.target) || event.repeat) return
        event.preventDefault()
        void player.togglePlay()
        return
      }
      if (event.code === 'ArrowLeft' && event.ctrlKey) {
        event.preventDefault()
        void player.playPrev()
        return
      }
      if (event.code === 'ArrowRight' && event.ctrlKey) {
        event.preventDefault()
        void player.playNext()
        return
      }
      if (event.code === 'KeyM' && event.ctrlKey && event.shiftKey) {
        event.preventDefault()
        handleExit()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stage, handleExit])

  if (stage === 'mini') {
    return (
      <ErrorBoundary>
        <MiniPlayerView onExit={handleExit} />
        {/* 启动即 Mini 不走 App 根组件：补齐主色同步、主题壳层与全局右键菜单，保证首次右键（及弹窗失败退回）都可用 */}
        <PrimaryColorSync />
        <ThemeShellSync />
        <SongContextMenu />
      </ErrorBoundary>
    )
  }

  if (!AppComponent) {
    return <StartupMainCurtain revealing={false} error={loadError} />
  }

  return (
    <>
      <ErrorBoundary>
        <AppComponent />
      </ErrorBoundary>
      {stage !== 'main' && (
        <StartupMainCurtain revealing={stage === 'revealing'} error={loadError} />
      )}
    </>
  )
}

// ---- 启动引导（同步、不等待网络/IPC，尽快画出 Mini 首帧） ----
const earlyStartupAt = (window as Window & { __jlocalStartupT0?: number }).__jlocalStartupT0
markStartupPhase('script-start', typeof earlyStartupAt === 'number' ? earlyStartupAt : undefined)

applyPlatformClass()
applyPerformanceClass()
installGlobalErrorReporting()
initDomTranslation()
applyInitialThemeAndShell(document.documentElement, { applyShell: false })
// 启动即 Mini 首屏只展示封面，不恢复上次的歌词 / 队列浮层，也不改写用户的开关记忆
suspendMiniPanels()
hideStartupSplashForMiniPopup()
document.documentElement.classList.add('mini-mode')
document.documentElement.style.background = 'transparent'
document.body.style.background = 'transparent'
document.documentElement.style.overflow = 'hidden'
document.body.style.overflow = 'hidden'

const initialSong = restoreStartupMiniPlayer()
initCoverStore()
usePlayerStore.getState().initEventListeners()
usePlayerStore.getState().initMediaSession()
void usePlayerStore.getState().refreshPlaybackSettings()
void api.setVolume(usePlayerStore.getState().volume).catch(() => {})
if (!initialSong) {
  void restoreStartupMiniFromBackend()
}
void applyInitialUiScale()

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found in DOM')
markStartupPhase('render-called')
if (IS_AURA_EDITION) {
  // Aura Beta 独立根组件：按需加载，避免把歌词等模块塞进标准/Pro 的启动 Mini 包
  void import('./aura/AuraRoot').then(({ default: AuraRoot }) => {
    ReactDOM.createRoot(root).render(<AuraRoot />)
  })
} else {
  ReactDOM.createRoot(root).render(<StartupMiniRoot />)
}
scheduleStartupMiniQueueHydration()
