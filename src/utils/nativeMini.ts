/**
 * macOS 原生 Mini（SwiftUI）相关的纯判定工具。
 * 与平台检测 / store 解耦，方便单测覆盖。
 */

export interface NativeMiniStatus {
  supported: boolean
  available: boolean
  loaded: boolean
  error: string | null
  abiVersion?: number | null
}

export interface NativeMiniQueueItem {
  title: string
  artist?: string
}

export interface NativeMiniSnapshot {
  title: string
  artist: string
  isPlaying: boolean
  coverDataUrl: string | null
  accentColor?: string | null
  isLiked?: boolean
  playMode?: string
  showLyrics?: boolean
  lyrics?: string[]
  activeLyricIndex?: number
  hasLyrics?: boolean
  showQueue?: boolean
  queue?: NativeMiniQueueItem[]
  queueIndex?: number
  duration?: number
}

/**
 * 是否启用 macOS 原生 Mini：
 * - 仅 macOS；
 * - 隐藏功能开关 `native-mini` 开启（默认开启, 独立于开发者模式）；
 * - Rust 侧已成功加载 SwiftUI dylib；
 * - 本次运行中未发生过原生窗口失败（失败后回退 React Mini，不反复抖动）。
 */
export function shouldUseNativeMini(input: {
  isMacOS: boolean
  switchEnabled: boolean
  nativeAvailable: boolean
  failed: boolean
}): boolean {
  return input.isMacOS && input.switchEnabled && input.nativeAvailable && !input.failed
}

/** 设置页该开关是否应禁用：非 macOS 永远不可用；macOS 仅受高级开关锁定影响 */
export function isNativeMiniSwitchDisabled(isMac: boolean, advancedSwitch: boolean): boolean {
  if (!isMac) return true
  return !advancedSwitch
}

/** Windows（以及非 macOS 的测试环境）在开关旁显示的不可用标记 */
export function nativeMiniUnavailableBadge(isMac: boolean): string | null {
  return isMac ? null : 'Windows 端不可用'
}
