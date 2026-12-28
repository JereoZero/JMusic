import { invokeRaw } from '../api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isMacOS, isWindows } from './platform'

/** 拖动阈值：按下后先不启动系统拖动，移动超过该距离才真正拖窗口 */
export const DRAG_START_THRESHOLD_PX = 6
/** 顶栏双击最大化作用于视口最上方这一带（macOS 顶栏 72px / Windows 顶栏 94px，再留出余量） */
export const TITLEBAR_DOUBLE_CLICK_MAX_Y = 120
/** 双击两次按下之间允许的位移，手抖略大也算同一次双击 */
export const TITLEBAR_DOUBLE_CLICK_RADIUS_PX = 12
/** 两次按下之间允许的最长时间间隔：比系统默认双击间隔略宽松 */
export const TITLEBAR_DOUBLE_CLICK_INTERVAL_MS = 600
/** 双击第二下按下到抬起允许的微小抖动，超过视为拖动 / 取消最大化 */
export const TITLEBAR_CLICK_JITTER_PX = 8

/** 顶栏双击是否允许切换最大化：Windows 始终允许，macOS 全屏时留给退出全屏 */
export function canToggleTitlebarMaximize(isMacNativeFullscreen: boolean): boolean {
  return isWindows || !isMacNativeFullscreen
}

/**
 * 按下拖动区时尝试立即启动系统窗口拖动。
 * - Windows：返回 false，由调用方等到指针移动超过阈值再拖（避免吞掉双击 / mouseup）
 * - macOS / Linux：非全屏时按下即拖（系统要求 mouseDown 上下文），全屏时跳过；均返回 true 表示已处理
 */
export function tryStartPlatformWindowDrag(
  event: MouseEvent,
  isMacNativeFullscreen: boolean
): boolean {
  if (isWindows) return false
  if (isMacNativeFullscreen) return true
  event.preventDefault()
  const dragPromise = isMacOS
    ? invokeRaw<void>('start_mac_window_drag')
    : getCurrentWindow().startDragging()
  dragPromise.catch((err) => {
    console.error('[useDragRegion] startDragging failed:', err)
  })
  return true
}

/** 顶栏双击最大化 / 还原：macOS 走 Rust 无动画 setFrame，Windows 走系统最大化 */
export function toggleTitlebarMaximized(): Promise<void> {
  return (
    isMacOS
      ? invokeRaw<void>('toggle_main_window_maximized_fast')
      : getCurrentWindow().toggleMaximize()
  ) as Promise<void>
}
