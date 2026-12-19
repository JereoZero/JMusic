import { PLATFORM, type Platform } from './platform'

/**
 * 放大歌词（沉浸）界面的两套视觉风格：
 * - classic：原版玻璃光晕 + 黑胶舞台，适合 macOS 无边框窗口
 * - windows：适配 Windows 原生标题栏的 Fluent 极简布局
 */
export type ImmersiveLyricsStyle = 'classic' | 'windows'

export const IMMERSIVE_LYRICS_STYLE_KEY = 'jlocal:lyrics-immersive-style'

/** 未手动选择时按平台给默认风格：Windows 用适配版，其余平台保持原版 */
export function defaultImmersiveLyricsStyle(platform: Platform = PLATFORM): ImmersiveLyricsStyle {
  return platform === 'windows' ? 'windows' : 'classic'
}

export function isImmersiveLyricsStyle(value: unknown): value is ImmersiveLyricsStyle {
  return value === 'classic' || value === 'windows'
}

/** 读取持久化的风格偏好；无记录 / 非法值 / localStorage 不可用时回退平台默认 */
export function readImmersiveLyricsStyle(): ImmersiveLyricsStyle {
  try {
    const saved = localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)
    if (isImmersiveLyricsStyle(saved)) return saved
  } catch {
    // localStorage 不可用时静默忽略
  }
  return defaultImmersiveLyricsStyle()
}

export function writeImmersiveLyricsStyle(style: ImmersiveLyricsStyle): void {
  try {
    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, style)
  } catch {
    // localStorage 不可用时静默忽略
  }
}
