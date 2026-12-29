import { useEffect, useMemo, useRef, useState } from 'react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invokeRaw } from '../api/core'
import { usePlayerStore } from '../stores/playerStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { flushPrimaryColorTarget } from './primaryColorChannel'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../stores/playQueueStore'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { useRetainedSongCover } from './useSongCover'
import { resolveSongAlbumCoverPath } from '../utils/albumCoverCache'
import { useCurrentLyricWindow } from './useCurrentLyricLine'
import { coverDataUrl } from '../utils/coverImage'
import { isMacOS } from '../utils/platform'
import { showMiniSongMenu } from '../utils/miniContextMenu'
import { toggleSongLike, openAddSongsDialog } from '../utils/songActions'
import { anchorFromPoint } from '../utils/anchor'
import { reportFrontendLog } from '../utils/diagnostics'
import type { NativeMiniQueueItem, NativeMiniSnapshot, NativeMiniStatus } from '../utils/nativeMini'
import {
  computeMiniExitMotion,
  readMotionRect,
  type MiniExitMotion,
} from '../utils/miniTransitionMotion'

export interface NativeMiniCapability {
  checked: boolean
  available: boolean
  error: string | null
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function parseExitMotion(payload: Record<string, unknown> | null): MiniExitMotion | undefined {
  const mini = readMotionRect(payload?.miniFrame)
  const main = readMotionRect(payload?.mainFrame)
  if (!mini || !main) return undefined
  // Swift 面板与 Rust 主窗 frame 均为 Cocoa 屏幕坐标（原点左下、y 向上）
  return computeMiniExitMotion({ mini, main, yAxis: 'up' })
}

function parseActionPayload(payload: unknown): Record<string, unknown> | null {
  let value = payload
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

/**
 * 启动时向 Rust 查询 macOS SwiftUI Mini 模块是否可用。
 * 非 macOS 不发请求；查询失败 / 未加载时前端自动回退 React Mini。
 */
export function useNativeMiniCapability(): NativeMiniCapability {
  const [state, setState] = useState<NativeMiniCapability>(() => ({
    checked: !isMacOS,
    available: false,
    error: null,
  }))

  useEffect(() => {
    if (!isMacOS) return
    let cancelled = false
    void invokeRaw<NativeMiniStatus>('native_mini_status')
      .then((status) => {
        if (cancelled) return
        const available = Boolean(status?.supported && status?.loaded && status?.available)
        const error = available ? null : (status?.error ?? 'macOS 原生 Mini 模块不可用')
        setState({ checked: true, available, error })
        if (!available) {
          reportFrontendLog('WARN', 'native-mini 不可用，使用 React Mini', error ?? undefined)
          console.warn('[native-mini] 原生模块不可用，使用 React Mini:', status?.error)
        }
      })
      .catch((err) => {
        if (cancelled) return
        const message = errorMessage(err)
        setState({ checked: true, available: false, error: message })
        reportFrontendLog('WARN', 'native-mini 查询模块状态失败，使用 React Mini', message)
        console.warn('[native-mini] 查询原生模块状态失败，使用 React Mini:', message)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return state
}

interface NativeMiniBridgeOptions {
  /** 当前是否处于原生 Mini 模式（macOS + 开关开启 + 模块可用 + 未失败） */
  enabled: boolean
  /** Mini 层是否已经该显示（进入 mini 且过渡相位就绪，退出时到 normal 前保持显示） */
  visible: boolean
  onExit: (motion?: MiniExitMotion) => void
  onFailure: (error: string) => void
}

/** 主窗口内容退场 / NSWindow alpha 淡出时长（160ms）；稍后隐藏主窗口，让原生面板入场与其产生短重叠过渡 */
export const NATIVE_MINI_OUT_MS = 170
const NATIVE_MINI_REVEAL_MAIN_CMD = 'native_mini_reveal_main'

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function restoreMainWindow(): Promise<void> {
  const win = getCurrentWindow()
  // 让 Rust 先给主窗口做原生 alpha 0→1 淡入（同时负责 orderFront），失败时回退直接 show。
  // 并行发起 unminimize：若进入原生 Mini 前主窗口被最小化，仍可保证它不停留在 Dock。
  const unminimize = win.unminimize().catch(() => {})
  let nativeRevealed = false
  if (isMacOS) {
    try {
      nativeRevealed = Boolean(await invokeRaw<boolean>(NATIVE_MINI_REVEAL_MAIN_CMD))
    } catch (err) {
      console.warn('[native-mini] 主窗口原生淡入失败，回退直接显示:', err)
    }
  }
  try {
    await Promise.all([nativeRevealed ? Promise.resolve() : win.show(), unminimize])
    // 原生 Mini 展示期间主窗口被隐藏，rAF 主色过渡可能停摆；
    // 窗口重新显示后立刻把 --primary-color 落定到最终目标，避免底栏按钮停在默认蓝/旧色
    flushPrimaryColorTarget()
    await win.setFocus()
  } catch (err) {
    const message = errorMessage(err)
    reportFrontendLog('WARN', 'native-mini 恢复主窗口失败', message)
    console.error('[native-mini] 恢复主窗口失败:', err)
  }
}

function hideNativePanel(reason: string): void {
  void invokeRaw<boolean>('native_mini_hide')
    .then((ok) => {
      if (!ok) reportFrontendLog('WARN', 'native-mini 隐藏失败', `${reason}: 返回 false`)
    })
    .catch((err) => {
      reportFrontendLog('WARN', 'native-mini 隐藏失败', `${reason}: ${errorMessage(err)}`)
    })
}

function reportActionFailure(label: string, err: unknown): void {
  const message = errorMessage(err)
  reportFrontendLog('WARN', `native-mini 动作失败: ${label}`, message)
  console.warn(`[native-mini] 动作失败 ${label}:`, message)
}

/**
 * 前端与 SwiftUI 原生 Mini 面板的桥接：
 * - 展示期间把完整快照（歌曲/封面/播放态/喜欢/播放模式/歌词/队列）推给 Rust → Swift；
 * - 播放进度用独立轻量命令高频推送，避免反复传输封面与队列；
 * - 监听 Swift 回传的动作意图，复用现有 playerStore / Mini 状态机 / 右键菜单；
 * - 原生 Mini 展示时隐藏主窗口（不动主窗口尺寸），退出时恢复主窗口；
 * - 任何 step 失败都会落持久日志并回退 React Mini，不阻塞用户退出。
 */
export function useNativeMiniBridge({
  enabled,
  visible,
  onExit,
  onFailure,
}: NativeMiniBridgeOptions) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const cover = useRetainedSongCover(
    currentSong ? resolveSongAlbumCoverPath(currentSong) : undefined,
    'xlarge',
    enabled
  )
  const accentColor = useThemeStore(selectPrimaryColor)
  const isLiked = useLibraryStore((s) =>
    currentSong?.path ? s.likedPaths.has(currentSong.path) : false
  )
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const showLyrics = useMiniLyricsStore((s) => s.open)
  const showQueue = useMiniQueueStore((s) => s.open)
  const queue = usePlayQueueStore((s) => s.queue)
  const queueIndex = usePlayQueueStore((s) => s.currentIndex)
  // 仅原生 Mini 实际显示时才加载/订阅当前歌曲歌词，避免正常模式下按歌词行重渲染 App
  const active = enabled && visible
  const lyricWindow = useCurrentLyricWindow(active && showLyrics ? currentSong?.path : undefined, 1)

  const durationRaw = currentSong?.duration ?? 0
  const duration = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0

  const snapshot = useMemo<NativeMiniSnapshot>(() => {
    const queueItems: NativeMiniQueueItem[] | undefined =
      showQueue && active
        ? queue.map((song) => ({
            title: song.title?.trim() || '未知歌曲',
            artist: song.artist || '',
          }))
        : undefined
    const lyrics = showLyrics && active ? lyricWindow.lines : []
    return {
      title: currentSong?.title?.trim() || '未在播放',
      artist: currentSong?.artist || '',
      isPlaying,
      coverDataUrl: coverDataUrl(cover.cover),
      accentColor: accentColor ?? null,
      isLiked,
      playMode,
      showLyrics,
      lyrics,
      activeLyricIndex: showLyrics && active ? lyricWindow.activeIndex : -1,
      hasLyrics: showLyrics && active ? lyricWindow.hasLyrics : false,
      showQueue,
      ...(queueItems
        ? {
            queue: queueItems,
            queueIndex,
          }
        : {}),
      duration,
    }
  }, [
    currentSong?.title,
    currentSong?.artist,
    isPlaying,
    cover.cover,
    accentColor,
    isLiked,
    playMode,
    showLyrics,
    showQueue,
    queue,
    queueIndex,
    active,
    lyricWindow.lines,
    lyricWindow.activeIndex,
    lyricWindow.hasLyrics,
    duration,
  ])

  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const onExitRef = useRef(onExit)
  onExitRef.current = onExit
  const onFailureRef = useRef(onFailure)
  onFailureRef.current = onFailure
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const visibleRef = useRef(visible)
  visibleRef.current = visible

  const shownRef = useRef(false)
  const mainHiddenRef = useRef(false)
  const showRequestSeqRef = useRef(0)
  const failureReportedRef = useRef(false)
  const disposedRef = useRef(false)

  const restoreMainIfOwned = useRef<() => void>(() => {})
  restoreMainIfOwned.current = () => {
    if (!mainHiddenRef.current) return
    mainHiddenRef.current = false
    void restoreMainWindow()
  }

  // 从原生面板返回主界面时立即发起主窗口恢复，不等待隐藏 WebView 里的 React 过渡 effect；
  // 原生面板自身负责缩小淡出，主窗口同时以原生 alpha + CSS 缩放/上浮入场。
  const exitToMainRef = useRef<(motion?: MiniExitMotion) => void>(() => {})
  exitToMainRef.current = (motion) => {
    restoreMainIfOwned.current()
    onExitRef.current(motion)
  }

  // 失败回退统一入口：落持久日志、收起原生面板、恢复主窗口、通知上层切回 React Mini
  const failRef = useRef<(stage: string, err: unknown) => void>(() => {})
  failRef.current = (stage: string, err: unknown) => {
    if (failureReportedRef.current || disposedRef.current) return
    failureReportedRef.current = true
    const message = errorMessage(err)
    reportFrontendLog('WARN', `native-mini ${stage}失败，回退 React Mini`, message)
    console.warn(`[native-mini] ${stage}失败，回退 React Mini:`, message)
    shownRef.current = false
    showRequestSeqRef.current += 1
    hideNativePanel(stage)
    restoreMainIfOwned.current()
    onFailureRef.current(message)
  }

  // 监听 SwiftUI 面板回传的用户动作（独立于显示生命周期，只注册一次）
  useEffect(() => {
    if (!isMacOS) return
    let disposed = false
    let unlisten: UnlistenFn | null = null
    void listen<unknown>('native_mini_action', (event) => {
      const payload = parseActionPayload(event.payload)
      const action = payload?.action
      if (typeof action !== 'string') return
      const player = usePlayerStore.getState()
      const currentSongNow = player.currentSong
      switch (action) {
        case 'toggle_play':
          void Promise.resolve(player.togglePlay()).catch((err) => reportActionFailure(action, err))
          break
        case 'play_next':
          void Promise.resolve(player.playNext()).catch((err) => reportActionFailure(action, err))
          break
        case 'play_prev':
          void Promise.resolve(player.playPrev()).catch((err) => reportActionFailure(action, err))
          break
        case 'exit':
          exitToMainRef.current(parseExitMotion(payload))
          break
        case 'cycle_play_mode':
          try {
            usePlayQueueStore.getState().cyclePlayMode()
          } catch (err) {
            reportActionFailure(action, err)
          }
          break
        case 'toggle_like': {
          if (!currentSongNow?.path) break
          void Promise.resolve(toggleSongLike(currentSongNow.path)).catch((err) =>
            reportActionFailure(action, err)
          )
          break
        }
        case 'seek': {
          const fraction = toFiniteNumber(payload?.fraction)
          if (fraction === null) break
          const playerState = usePlayerStore.getState()
          const total =
            playerState.duration > 0
              ? playerState.duration
              : (playerState.currentSong?.duration ?? 0)
          if (!Number.isFinite(total) || total <= 0) break
          const target = Math.max(0, Math.min(1, fraction)) * total
          void Promise.resolve(playerState.seek(target)).catch((err) =>
            reportActionFailure(action, err)
          )
          break
        }
        case 'play_queue_index': {
          const rawIndex = toFiniteNumber(payload?.index)
          if (rawIndex === null) break
          const index = Math.trunc(rawIndex)
          const queueState = usePlayQueueStore.getState()
          if (index < 0 || index >= queueState.queue.length) break
          try {
            const result = player.playSongAtIndex(index)
            if (result && typeof (result as Promise<void>).then === 'function') {
              void (result as Promise<void>).catch((err) => reportActionFailure(action, err))
            }
          } catch (err) {
            reportActionFailure(action, err)
          }
          break
        }
        case 'hide_queue':
          useMiniQueueStore.getState().setOpen(false)
          break
        case 'context_menu': {
          const x = toFiniteNumber(payload?.x) ?? 0
          const y = toFiniteNumber(payload?.y) ?? 0
          void showMiniSongMenu(currentSongNow, {
            x,
            y,
            onBackToMain: () => exitToMainRef.current(),
            onMinimize: () => {
              void invokeRaw<boolean>('native_mini_minimize')
                .then((ok) => {
                  if (!ok) throw new Error('原生 Mini 最小化未返回成功')
                })
                .catch((err) => reportActionFailure('minimize', err))
            },
            // 主窗口处于隐藏状态：新建歌单先写入对话框状态再返回主界面，避免表单开在隐藏窗口里
            ...(currentSongNow
              ? {
                  onCreatePlaylist: () => {
                    openAddSongsDialog([currentSongNow.path], anchorFromPoint(x, y), true)
                    exitToMainRef.current()
                  },
                }
              : {}),
          }).catch((err) => reportActionFailure(action, err))
          break
        }
        default:
          break
      }
    })
      .then((fn) => {
        if (disposed) fn()
        else unlisten = fn
      })
      .catch((err) => {
        if (!disposed) {
          reportFrontendLog('WARN', 'native-mini 注册动作监听失败', errorMessage(err))
          console.warn('[native-mini] 注册动作监听失败:', err)
        }
      })
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  // 显示 / 隐藏生命周期：进入 mini 时 show，退出或停用后 hide 并恢复主窗口
  useEffect(() => {
    if (!isMacOS) return
    const wantShow = enabled && visible

    if (!wantShow) {
      showRequestSeqRef.current += 1
      if (shownRef.current || mainHiddenRef.current) {
        shownRef.current = false
        hideNativePanel('lifecycle')
        restoreMainIfOwned.current()
      }
      return
    }

    if (shownRef.current) return
    const seq = ++showRequestSeqRef.current
    failureReportedRef.current = false
    void (async () => {
      try {
        const ok = await invokeRaw<boolean>('native_mini_show', {
          snapshot: snapshotRef.current,
        })
        if (!ok) throw new Error('SwiftUI Mini 显示未返回成功')

        // show 开始后 Rust 已启动主窗口 alpha 淡出；从这里起无论取消 / 卸载都归本次流程负责还原
        const stillActive = () =>
          !disposedRef.current &&
          seq === showRequestSeqRef.current &&
          enabledRef.current &&
          visibleRef.current

        if (!stillActive()) {
          await invokeRaw<boolean>('native_mini_hide').catch(() => {})
          void restoreMainWindow()
          return
        }
        mainHiddenRef.current = true

        // show 的过程中状态可能又变了（切歌/暂停），补推一次最新快照
        const updated = await invokeRaw<boolean>('native_mini_update', {
          snapshot: snapshotRef.current,
        })
        if (!updated) throw new Error('SwiftUI Mini 初始快照更新未返回成功')

        if (!stillActive()) {
          await invokeRaw<boolean>('native_mini_hide').catch(() => {})
          restoreMainIfOwned.current()
          return
        }

        shownRef.current = true

        // 先让主窗口内容退场与面板弹性入场同时进行，再隐藏主窗口，消除两窗之间的硬切；
        // 等待期间如果用户已退出 / 卸载，由生命周期 effect 或上面的 restore 还原主窗口。
        await wait(NATIVE_MINI_OUT_MS)
        if (!stillActive()) {
          restoreMainIfOwned.current()
          return
        }
        try {
          await getCurrentWindow().hide()
        } catch (err) {
          const message = errorMessage(err)
          reportFrontendLog('WARN', 'native-mini 隐藏主窗口失败', message)
          console.error('[native-mini] 隐藏主窗口失败:', err)
        }
      } catch (err) {
        if (disposedRef.current || seq !== showRequestSeqRef.current) return
        failRef.current('显示', err)
      }
    })()
  }, [enabled, visible])

  // 展示期间推送完整状态更新（歌曲/喜欢/播放模式/歌词/队列/封面变化）
  useEffect(() => {
    if (!isMacOS || !enabled || !visible || !shownRef.current) return
    void invokeRaw<boolean>('native_mini_update', { snapshot })
      .then((ok) => {
        if (!ok) throw new Error('SwiftUI Mini 更新未返回成功')
      })
      .catch((err) => failRef.current('状态更新', err))
  }, [snapshot, enabled, visible])

  // 展示期间推送轻量进度（单独命令，避免每 250ms 重传封面/队列）
  useEffect(() => {
    if (!isMacOS || !enabled || !visible) return
    let cancelled = false
    let lastSentAt = 0
    let lastPosition = Number.NaN
    let lastDuration = Number.NaN

    const pushProgress = (force: boolean) => {
      if (cancelled || disposedRef.current || !shownRef.current || failureReportedRef.current) {
        return
      }
      const state = usePlayerStore.getState()
      const position = Number.isFinite(state.currentTime) ? state.currentTime : 0
      const durationValue =
        Number.isFinite(state.duration) && state.duration > 0
          ? state.duration
          : (state.currentSong?.duration ?? 0)
      const nextDuration = Number.isFinite(durationValue) && durationValue > 0 ? durationValue : 0
      const now = Date.now()
      const positionChanged =
        !Number.isFinite(lastPosition) || Math.abs(position - lastPosition) >= 0.01
      const durationChanged =
        !Number.isFinite(lastDuration) || Math.abs(nextDuration - lastDuration) >= 0.01
      if (!force && !positionChanged && !durationChanged) return
      if (!force && now - lastSentAt < 120) return
      lastSentAt = now
      lastPosition = position
      lastDuration = nextDuration
      void invokeRaw<boolean>('native_mini_progress', {
        position,
        duration: nextDuration,
      })
        .then((ok) => {
          if (!ok) throw new Error('SwiftUI Mini 进度更新未返回成功')
        })
        .catch((err) => failRef.current('进度更新', err))
    }

    pushProgress(true)
    const unsubscribe = usePlayerStore.subscribe((state, prev) => {
      if (
        state.currentTime !== prev.currentTime ||
        state.duration !== prev.duration ||
        state.currentSong !== prev.currentSong
      ) {
        pushProgress(false)
      }
    })
    const timer = window.setInterval(() => pushProgress(false), 250)
    return () => {
      cancelled = true
      unsubscribe()
      window.clearInterval(timer)
    }
  }, [enabled, visible])

  // 应用卸载时清理已显示的原生面板，并取消在途 show 的后续动作
  useEffect(() => {
    disposedRef.current = false
    return () => {
      disposedRef.current = true
      showRequestSeqRef.current += 1
      if (shownRef.current) {
        shownRef.current = false
        hideNativePanel('unmount')
      }
      restoreMainIfOwned.current()
    }
  }, [])
}
