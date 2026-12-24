import { PLATFORM, type Platform } from './platform'

/**
 * 放大歌词（沉浸）界面的三套视觉风格：
 * - classic：原版玻璃光晕 + 黑胶舞台，适合 macOS 无边框窗口
 * - windows：纯平面排版（专辑色底 + 色块 + 超大当前行）
 * - flat-fx：平面 + 特效（专辑色底、错版描边回声、扫光、动态纹理）
 * - wild：样式4，参考样式2 的平面海报但更夸张：超大当前句、更少更小的上下文行、超大播放按钮
 */
export type ImmersiveLyricsStyle = 'classic' | 'windows' | 'flat-fx' | 'wild'

/** 放大歌词界面风格选项：统一在歌词右键菜单中切换，后续新增歌词格式只需往这里追加 */
export const IMMERSIVE_STYLE_OPTIONS: Array<{
  value: ImmersiveLyricsStyle
  label: string
}> = [
  { value: 'classic', label: '1' },
  { value: 'flat-fx', label: '2' },
  { value: 'windows', label: '3' },
  { value: 'wild', label: '4' },
]

export const IMMERSIVE_LYRICS_STYLE_KEY = 'jlocal:lyrics-immersive-style'

/** 未手动选择时按平台给默认风格：Windows 用适配版，其余平台保持原版 */
export function defaultImmersiveLyricsStyle(platform: Platform = PLATFORM): ImmersiveLyricsStyle {
  return platform === 'windows' ? 'windows' : 'classic'
}

export function isImmersiveLyricsStyle(value: unknown): value is ImmersiveLyricsStyle {
  return value === 'classic' || value === 'windows' || value === 'flat-fx' || value === 'wild'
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
