import { useEffect, useMemo, useRef, useState } from 'react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invokeRaw } from '../api/core'
import { usePlayerStore } from '../stores/playerStore'
import { useCoverStore } from '../stores/coverStore'
import { useRetainedSongCover } from './useSongCover'
import { coverDataUrl } from '../utils/coverImage'
import { isMacOS } from '../utils/platform'
import type { NativeMiniSnapshot, NativeMiniStatus } from '../utils/nativeMini'

export interface NativeMiniCapability {
  checked: boolean
  available: boolean
  error: string | null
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
        setState({
          checked: true,
          available,
          error: available ? null : (status?.error ?? 'macOS 原生 Mini 模块不可用'),
        })
        if (!available) {
          console.warn('[native-mini] 原生模块不可用，使用 React Mini:', status?.error)
        }
      })
      .catch((err) => {
        if (cancelled) return
        const message = err instanceof Error ? err.message : String(err)
        setState({ checked: true, available: false, error: message })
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
  onExit: () => void
  onFailure: (error: string) => void
}

async function restoreMainWindow(): Promise<void> {
  const win = getCurrentWindow()
  try {
    await win.show()
    await win.setFocus()
  } catch (err) {
    console.error('[native-mini] 恢复主窗口失败:', err)
  }
}

/**
 * 前端与 SwiftUI 原生 Mini 面板的桥接：
 * - 展示期间把精简快照（歌名/歌手/封面/播放态）推给 Rust → Swift；
 * - 监听 Swift 回传的动作意图，复用现有 playerStore / Mini 状态机；
 * - 原生 Mini 展示时隐藏主窗口（不动主窗口尺寸），退出时恢复主窗口；
 * - 任何 step 失败都会回退 React Mini，不阻塞用户退出。
 */
export function useNativeMiniBridge({
  enabled,
  visible,
  onExit,
  onFailure,
}: NativeMiniBridgeOptions) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const cover = useRetainedSongCover(currentSong?.path, 'xlarge', enabled)
  const accentColor = useCoverStore((s) => s.colors.main)

  const snapshot = useMemo<NativeMiniSnapshot>(
    () => ({
      title: currentSong?.title?.trim() || '未在播放',
      artist: currentSong?.artist || '',
      isPlaying,
      coverDataUrl: coverDataUrl(cover.cover),
      accentColor: accentColor ?? null,
    }),
    [currentSong?.title, currentSong?.artist, isPlaying, cover.cover, accentColor]
  )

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

  // 监听 SwiftUI 面板回传的用户动作（独立于显示生命周期，只注册一次）
  useEffect(() => {
    if (!isMacOS) return
    let disposed = false
    let unlisten: UnlistenFn | null = null
    void listen<unknown>('native_mini_action', (event) => {
      let payload: unknown = event.payload
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload)
        } catch {
          // 忽略格式异常的回传
        }
      }
      const action =
        typeof payload === 'object' && payload !== null
          ? (payload as { action?: unknown }).action
          : undefined
      if (action === 'toggle_play') {
        void usePlayerStore.getState().togglePlay()
      } else if (action === 'exit') {
        onExitRef.current()
      }
    })
      .then((fn) => {
        if (disposed) fn()
        else unlisten = fn
      })
      .catch((err) => {
        if (!disposed) console.warn('[native-mini] 注册动作监听失败:', err)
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
        void invokeRaw<boolean>('native_mini_hide').catch(() => {})
        if (mainHiddenRef.current) {
          mainHiddenRef.current = false
          void restoreMainWindow()
        }
      }
      return
    }

    if (shownRef.current) return
    const seq = ++showRequestSeqRef.current
    void (async () => {
      try {
        const ok = await invokeRaw<boolean>('native_mini_show', {
          snapshot: snapshotRef.current,
        })
        if (!ok) throw new Error('SwiftUI Mini 显示未返回成功')
        shownRef.current = true

        // show 的过程中状态可能又变了（切歌/暂停），补推一次最新快照
        await invokeRaw<boolean>('native_mini_update', {
          snapshot: snapshotRef.current,
        }).catch(() => {})

        // 若 show 返回前用户已经退出 mini，立即收起面板，避免残留
        if (seq !== showRequestSeqRef.current || !(enabledRef.current && visibleRef.current)) {
          shownRef.current = false
          await invokeRaw<boolean>('native_mini_hide').catch(() => {})
          return
        }

        if (!mainHiddenRef.current) {
          try {
            await getCurrentWindow().hide()
            mainHiddenRef.current = true
          } catch (err) {
            console.error('[native-mini] 隐藏主窗口失败:', err)
          }
        }
      } catch (err) {
        if (seq !== showRequestSeqRef.current) return
        const message = err instanceof Error ? err.message : String(err)
        console.warn('[native-mini] 显示原生 Mini 失败，回退 React Mini:', message)
        onFailureRef.current(message)
      }
    })()
  }, [enabled, visible])

  // 展示期间推送状态更新（歌名 / 歌手 / 播放态 / 封面变化）
  useEffect(() => {
    if (!isMacOS || !enabled || !visible || !shownRef.current) return
    void invokeRaw<boolean>('native_mini_update', { snapshot }).catch((err) => {
      const message = err instanceof Error ? err.message : String(err)
      console.warn('[native-mini] 更新原生 Mini 失败，回退 React Mini:', message)
      shownRef.current = false
      void invokeRaw<boolean>('native_mini_hide').catch(() => {})
      if (mainHiddenRef.current) {
        mainHiddenRef.current = false
        void restoreMainWindow()
      }
      onFailureRef.current(message)
    })
  }, [snapshot, enabled, visible])

  // 应用卸载时清理已显示的原生面板
  useEffect(() => {
    return () => {
      if (shownRef.current) {
        shownRef.current = false
        void invokeRaw<boolean>('native_mini_hide').catch(() => {})
      }
    }
  }, [])
}
