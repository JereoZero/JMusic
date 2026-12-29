import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { EDITION_PROFILE } from '@edition-profile'
import { listen } from '@tauri-apps/api/event'
import { usePlayerStore, trackInitialLibraryLoad } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { initCoverStore } from '../stores/coverStore'
import { useUiStore } from '../stores/uiStore'
import { useBackgroundStore } from '../stores/backgroundStore'
import { DEFAULT_MAIN_BACKGROUND_MODE } from '../utils/mainBackground'
import { applyUiScale } from '../utils/uiScaleBootstrap'
import { markStartupPhase } from '../utils/startupMetrics'
import { createErrorHandler } from '../utils/errorHandler'
import * as api from '../api/modules'
import { useUpdateCheck } from './index'
import type { ScanSummary } from '../types/generated/ScanSummary'

/**
 * App 级生命周期副作用：窗口焦点 / 可见性降载标记、初始曲库与播放器初始化、
 * 扫描完成 / 失败监听、封面 store 初始化、更新检查提示、平面主题可用性回落、
 * UI 缩放同步。
 *
 * 行为与原 App.tsx 保持一致；各 effect 之间无共享状态，仅在挂载 / 卸载时各自注册清理。
 */
export function useAppLifecycle() {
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

  const fetchSongs = useLibraryStore((s) => s.fetchSongs)
  const fetchSongsAfterScan = useLibraryStore((s) => s.fetchSongsAfterScan)
  const fetchLikedPaths = useLibraryStore((s) => s.fetchLikedPaths)
  const fetchPlayCounts = useLibraryStore((s) => s.fetchPlayCounts)
  const fetchArtistCovers = useLibraryStore((s) => s.fetchArtistCovers)
  const fetchHiddenPaths = useLibraryStore((s) => s.fetchHiddenPaths)
  const fetchSupportedFormats = useLibraryStore((s) => s.fetchSupportedFormats)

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
      void fetchSongsAfterScan(event.payload)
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
      // 歌曲与隐藏列表是 restoreLastSong 恢复队列/当前曲的硬依赖；
      // 播放次数、最近播放时间与歌手封面只是列表/头像增强，不能拖慢当前曲恢复。
      const songsLoad = fetchSongs()
      const hiddenLoad = fetchHiddenPaths()
      const formatLoad =
        typeof fetchSupportedFormats === 'function' ? fetchSupportedFormats() : Promise.resolve()
      const libraryLoad = Promise.all([
        songsLoad,
        fetchLikedPaths(),
        hiddenLoad,
        formatLoad,
        fetchPlayCounts(),
        fetchArtistCovers(),
      ])
      const restoreDeps = Promise.all([songsLoad, hiddenLoad])
      // 保留原始 rejection 给 getSongsForRestore，同时避免无人等待时产生 unhandledrejection
      restoreDeps.catch(() => {})
      // S5-21：标记关键数据就绪（成功/失败都结束等待，供启动耗时基线记录）
      void restoreDeps.then(
        () => markStartupPhase('critical-data-ready'),
        () => markStartupPhase('critical-data-ready')
      )
      trackInitialLibraryLoad(restoreDeps)
      try {
        await libraryLoad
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
  }, [
    fetchSongs,
    fetchLikedPaths,
    fetchHiddenPaths,
    fetchSupportedFormats,
    fetchPlayCounts,
    fetchArtistCovers,
  ])

  const initEventListeners = usePlayerStore((s) => s.initEventListeners)
  const initMediaSession = usePlayerStore((s) => s.initMediaSession)
  const cleanupEventListeners = usePlayerStore((s) => s.cleanupEventListeners)
  const refreshPlaybackSettings = usePlayerStore((s) => s.refreshPlaybackSettings)
  const restoreLastSong = usePlayerStore((s) => s.restoreLastSong)

  useEffect(() => {
    let cancelled = false
    const initPlayer = async () => {
      initEventListeners()
      initMediaSession()
      void refreshPlaybackSettings()
      await restoreLastSong()
      markStartupPhase('playback-restored')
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

  // 初始化 coverStore（订阅 playerStore.currentSong 变化）
  useEffect(() => {
    initCoverStore()
  }, [])

  // 启动后自动检查新版本（只提示、不自动更新）：缓存 5 分钟内有效，避免频繁请求
  // 无设置页的形态（Aura）关闭更新检查，避免提示“前往设置 → 关于”
  const { updateInfo, checkUpdate } = useUpdateCheck()
  const toastedUpdateRef = useRef<string | null>(null)
  useEffect(() => {
    if (!EDITION_PROFILE.capabilities.updateCheck) return
    void checkUpdate()
  }, [checkUpdate])
  useEffect(() => {
    if (!EDITION_PROFILE.capabilities.updateCheck) return
    if (!updateInfo?.hasUpdate) return
    if (toastedUpdateRef.current === updateInfo.latestVersion) return
    toastedUpdateRef.current = updateInfo.latestVersion
    toast(`发现新版本 v${updateInfo.latestVersion}`, {
      description: '前往「设置 → 关于」复制升级提示词',
      duration: 8000,
    })
  }, [updateInfo])

  const backgroundMode = useBackgroundStore((s) => s.mode)
  const setBackgroundMode = useBackgroundStore((s) => s.setMode)
  const hiddenFeatures = useBackgroundStore((s) => s.hiddenFeatures)

  // 平面主题是否可用只看对应隐藏功能子开关；开发者模式只控制开关显示/隐藏，不参与效果判断
  useEffect(() => {
    if (!backgroundMode.startsWith('plane-')) return
    const featureId = backgroundMode as 'plane-1' | 'plane-2'
    if (!hiddenFeatures[featureId]) {
      setBackgroundMode(DEFAULT_MAIN_BACKGROUND_MODE)
    }
  }, [backgroundMode, hiddenFeatures, setBackgroundMode])

  // 界面缩放：webview 原生缩放，px/rem 全部等比跟随（等价浏览器 Ctrl +/-）。
  // 首帧引导已在 main.tsx 中按同一档位应用并缓存，同档位会跳过重复 IPC。
  const uiScale = useUiStore((s) => s.scale)
  useEffect(() => {
    void applyUiScale(uiScale)
  }, [uiScale])
}
