/**
 * 轻量平台判断（不依赖 Tauri OS 插件，避免额外 IPC / 包体）。
 * WebView2 的 UA 含 Windows；WKWebView 的 UA 含 Macintosh。
 */
export type Platform = 'macos' | 'windows' | 'other'

export function detectPlatform(userAgent?: string, navigatorPlatform?: string): Platform {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  const platform = navigatorPlatform ?? (typeof navigator !== 'undefined' ? navigator.platform : '')
  if (/Windows/i.test(ua) || /^Win/i.test(platform)) return 'windows'
  if (/Macintosh|Mac OS X/i.test(ua) || /^Mac/i.test(platform)) return 'macos'
  return 'other'
}

export const PLATFORM: Platform = detectPlatform()
export const isMacOS = PLATFORM === 'macos'
export const isWindows = PLATFORM === 'windows'

/** 快捷键文案：macOS 用 ⌘ / ⇧，Windows / Linux 用 Ctrl / Shift */
export const MOD_KEY_LABEL = isMacOS ? '⌘' : 'Ctrl'
export const SHIFT_KEY_LABEL = isMacOS ? '⇧' : 'Shift'

/** 在 <html> 上挂平台类名，供样式做 Windows 字体 / 滚动条 / mini 背景适配 */
export function applyPlatformClass(
  root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null
): void {
  if (!root) return
  root.classList.add(`platform-${PLATFORM}`)
}

/** 同时兼容 Windows 反斜杠与 Unix 正斜杠，仅用于日志里显示文件名 */
export function fileNameFromPath(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}
