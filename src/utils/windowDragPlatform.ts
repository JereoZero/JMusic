import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isMacOS, isWindows } from './platform'

/** 拖动阈值：按下后先不启动系统拖动，移动超过该距离才真正拖窗口 */
export const DRAG_START_THRESHOLD_PX = 6
/** 顶栏双击最大化只作用于视口最上方这一带（主界面顶栏 56–72px，留出缩放 / 侧栏余量） */
export const TITLEBAR_DOUBLE_CLICK_MAX_Y = 96
/** 双击第二下按下到抬起允许的微小抖动，超过视为拖动 / 取消最大化 */
export const TITLEBAR_CLICK_JITTER_PX = 4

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
  getCurrentWindow()
    .startDragging()
    .catch((err) => {
      console.error('[useDragRegion] startDragging failed:', err)
    })
  return true
}

/** 顶栏双击最大化 / 还原：macOS 走 Rust 无动画 setFrame，Windows 走系统最大化 */
export function toggleTitlebarMaximized(): Promise<void> {
  return (
    isMacOS
      ? invoke<void>('toggle_main_window_maximized_fast')
      : getCurrentWindow().toggleMaximize()
  ) as Promise<void>
}
