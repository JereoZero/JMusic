import { IS_PRO_EDITION } from '../config/edition'
import { PLATFORM, type Platform } from './platform'
import { readStorageString, writeStorageString } from './storage'

/**
 * 放大歌词（沉浸）界面的视觉风格（官方编号）：
 * - 1 classic：原版玻璃光晕 + 黑胶舞台，适合 macOS 无边框窗口
 * - 2 flat-fx：平面 + 特效（专辑色底、错版描边回声、扫光、动态纹理）
 * - 3 windows：Windows 适配版，纯平面排版（专辑色底 + 色块 + 超大当前行）
 * - 4 wild：狂野平面，参考样式 3 的平面海报但更夸张：超大当前句、更少更小的上下文行、超大播放按钮
 *
 * 样式4 仅 Pro 构建可用；标准版构建不引用对应组件、CSS 与得意黑字体。
 */
export type ImmersiveLyricsStyle = 'classic' | 'windows' | 'flat-fx' | 'wild'

/** 官方编号唯一映射：1 classic / 2 flat-fx / 3 windows / 4 wild */
export const IMMERSIVE_STYLE_NUMBER: Record<ImmersiveLyricsStyle, 1 | 2 | 3 | 4> = {
  classic: 1,
  'flat-fx': 2,
  windows: 3,
  wild: 4,
}

export function getImmersiveLyricsStyleNumber(style: ImmersiveLyricsStyle): 1 | 2 | 3 | 4 {
  return IMMERSIVE_STYLE_NUMBER[style]
}

export function getImmersiveLyricsStyleByNumber(styleNumber: 1 | 2 | 3 | 4): ImmersiveLyricsStyle {
  return styleNumber === 1
    ? 'classic'
    : styleNumber === 2
      ? 'flat-fx'
      : styleNumber === 3
        ? 'windows'
        : 'wild'
}

/** 当前构建支持的全屏歌词样式编号上限（标准版 3，Pro 版 4） */
export const MAX_IMMERSIVE_LYRICS_STYLE_NUMBER = IS_PRO_EDITION ? 4 : 3
/** 界面说明用的编号范围文案（与历史文案保持 en dash 格式） */
export const IMMERSIVE_STYLE_RANGE_LABEL = IS_PRO_EDITION ? '1–4' : '1–3'

const STANDARD_IMMERSIVE_STYLE_OPTIONS: Array<{
  value: ImmersiveLyricsStyle
  label: string
}> = [
  { value: 'classic', label: '1' },
  { value: 'flat-fx', label: '2' },
  { value: 'windows', label: '3' },
]

/** 放大歌词界面风格选项：统一在歌词右键菜单中切换；样式4 仅在 Pro 构建追加 */
export const IMMERSIVE_STYLE_OPTIONS: Array<{
  value: ImmersiveLyricsStyle
  label: string
}> = IS_PRO_EDITION
  ? [...STANDARD_IMMERSIVE_STYLE_OPTIONS, { value: 'wild', label: '4' }]
  : STANDARD_IMMERSIVE_STYLE_OPTIONS

export const IMMERSIVE_LYRICS_STYLE_KEY = 'jlocal:lyrics-immersive-style'

/** 未手动选择时按平台给默认风格：Windows 用适配版，其余平台保持原版 */
export function defaultImmersiveLyricsStyle(platform: Platform = PLATFORM): ImmersiveLyricsStyle {
  return platform === 'windows' ? 'windows' : 'classic'
}

/** 判断一个值是否是当前构建可用的沉浸风格；标准版会把 Pro 保存的 wild 视为非法并回退 */
export function isImmersiveLyricsStyle(value: unknown): value is ImmersiveLyricsStyle {
  return (
    value === 'classic' ||
    value === 'windows' ||
    value === 'flat-fx' ||
    (IS_PRO_EDITION && value === 'wild')
  )
}

/** 读取持久化的风格偏好；无记录 / 非法值 / 当前构建不支持 / localStorage 不可用时回退平台默认 */
export function readImmersiveLyricsStyle(): ImmersiveLyricsStyle {
  const saved = readStorageString('local', IMMERSIVE_LYRICS_STYLE_KEY)
  if (isImmersiveLyricsStyle(saved)) return saved
  return defaultImmersiveLyricsStyle()
}

export function writeImmersiveLyricsStyle(style: ImmersiveLyricsStyle): void {
  if (!isImmersiveLyricsStyle(style)) return
  writeStorageString('local', IMMERSIVE_LYRICS_STYLE_KEY, style)
}
