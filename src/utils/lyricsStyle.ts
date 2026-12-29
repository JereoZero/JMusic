import { IS_PRO_EDITION } from '../config/edition'
import { PLATFORM, type Platform } from './platform'
import { readStorageString, writeStorageString } from './storage'

/**
 * 放大歌词（沉浸）界面的视觉风格（官方编号）：
 * - 1 classic：原版玻璃光晕 + 黑胶舞台，适合 macOS 无边框窗口
 * - 2 flat-fx：平面 + 特效（专辑色底、错版描边回声、扫光、动态纹理）
 * - 3 windows：Windows 适配版，纯平面排版（专辑色底 + 色块 + 超大当前行）
 * - 4 wild：狂野平面，参考样式 3 的平面海报但更夸张：超大当前句、更少更小的上下文行、超大播放按钮
 * - 6-1 apple-css：Apple 原生歌词 · 旧版克制逐字上浮（标准版保留）
 * - 6-1-1 apple-css-611：Apple 原生歌词 · 平面倾斜扶正 + 轻微过冲（Pro 试验档）
 * - 6-1-2 apple-css-612：Apple 原生歌词 · 轻 3D 后仰倾斜扶正 + 轻微过冲（Pro 试验档）
 * - 6-2 apple-css-2：Apple 原生歌词 · 双版可用；Pro 试验档为纯白光优雅扫光（标准版保留旧强化逐字）
 * - 7-1 apple-token-71：Apple 原生歌词 · 整行柔光扫过（Pro 试验档）
 * - 7-2 apple-token-72：Apple 原生歌词 · 整行柔和渐亮与轻浮（Pro 试验档）
 *
 * 样式 4 与 7–10 仅 Pro 构建可用；6-1/6-2 双版均可使用，Pro 试验分版从 6-1-1 / 6-1-2 / 7-1 / 7-2 选择。
 * 6 的所有子档共用数字 6、7 的所有子档共用数字 7 供 Agent/CLI 兼容。
 */
export type ImmersiveLyricsStyle =
  | 'classic'
  | 'windows'
  | 'flat-fx'
  | 'wild'
  | 'apple-css'
  | 'apple-css-611'
  | 'apple-css-612'
  | 'apple-css-2'
  | 'apple-token'
  | 'apple-token-71'
  | 'apple-token-72'

/** 当前构建可用的官方样式编号；5 号保留不复用 */
export type ImmersiveLyricsStyleNumber = 1 | 2 | 3 | 4 | 6 | 7

/** 兼容映射：1 classic / 2 flat-fx / 3 windows / 4 wild / 6 均映射到 Apple CSS 路线 / 7 apple-token */
export const IMMERSIVE_STYLE_NUMBER: Record<ImmersiveLyricsStyle, ImmersiveLyricsStyleNumber> = {
  classic: 1,
  'flat-fx': 2,
  windows: 3,
  wild: 4,
  'apple-css': 6,
  'apple-css-611': 6,
  'apple-css-612': 6,
  'apple-css-2': 6,
  'apple-token': 7,
  'apple-token-71': 7,
  'apple-token-72': 7,
}

const IMMERSIVE_STYLE_BY_NUMBER: Record<ImmersiveLyricsStyleNumber, ImmersiveLyricsStyle> = {
  1: 'classic',
  2: 'flat-fx',
  3: 'windows',
  4: 'wild',
  6: IS_PRO_EDITION ? 'apple-css-611' : 'apple-css',
  7: IS_PRO_EDITION ? 'apple-token-71' : 'apple-token',
}

export function getImmersiveLyricsStyleNumber(
  style: ImmersiveLyricsStyle
): ImmersiveLyricsStyleNumber {
  return IMMERSIVE_STYLE_NUMBER[style]
}

export function getImmersiveLyricsStyleByNumber(
  styleNumber: ImmersiveLyricsStyleNumber
): ImmersiveLyricsStyle {
  return IMMERSIVE_STYLE_BY_NUMBER[styleNumber]
}

/** 当前构建支持的全屏歌词样式编号上限（标准版 6，Pro 版 7；5 号跳过不可用） */
export const MAX_IMMERSIVE_LYRICS_STYLE_NUMBER = IS_PRO_EDITION ? 7 : 6
/** 界面说明用的编号范围文案（与历史文案保持 en dash 格式） */
export const IMMERSIVE_STYLE_RANGE_LABEL = IS_PRO_EDITION ? '1–4、6–7' : '1–3、6'

const STANDARD_IMMERSIVE_STYLE_OPTIONS: Array<{
  value: ImmersiveLyricsStyle
  label: string
}> = [
  { value: 'classic', label: '1' },
  { value: 'flat-fx', label: '2' },
  { value: 'windows', label: '3' },
  { value: 'apple-css', label: '6-1' },
  { value: 'apple-css-2', label: '6-2' },
]

/** 放大歌词界面风格选项：统一在歌词右键菜单中切换；样式4、7 仅在 Pro 构建追加，样式6 双版可用 */
export const IMMERSIVE_STYLE_OPTIONS: Array<{
  value: ImmersiveLyricsStyle
  label: string
}> = IS_PRO_EDITION
  ? [
      { value: 'classic', label: '1' },
      { value: 'flat-fx', label: '2' },
      { value: 'windows', label: '3' },
      { value: 'wild', label: '4' },
      { value: 'apple-css-611', label: '6-1-1' },
      { value: 'apple-css-612', label: '6-1-2' },
      { value: 'apple-css-2', label: '6-2' },
      { value: 'apple-token-71', label: '7-1' },
      { value: 'apple-token-72', label: '7-2' },
    ]
  : STANDARD_IMMERSIVE_STYLE_OPTIONS

/** 当前构建中可用的官方样式编号（Agent / CLI 入参白名单，5 号空缺不合法） */
export function isSupportedImmersiveLyricsStyleNumber(
  value: unknown
): value is ImmersiveLyricsStyleNumber {
  return IMMERSIVE_STYLE_OPTIONS.some(
    (option) => getImmersiveLyricsStyleNumber(option.value) === value
  )
}

export const IMMERSIVE_LYRICS_STYLE_KEY = 'jlocal:lyrics-immersive-style'

/** 未手动选择时按平台给默认风格：Windows 用适配版，其余平台保持原版 */
export function defaultImmersiveLyricsStyle(platform: Platform = PLATFORM): ImmersiveLyricsStyle {
  return platform === 'windows' ? 'windows' : 'classic'
}

/** 把历史值迁到当前构建的对应试验档：Pro 的旧 6-1 / 7 分别落到 6-1-1 / 7-1 */
export function normalizeImmersiveLyricsStyle(style: ImmersiveLyricsStyle): ImmersiveLyricsStyle {
  if (!IS_PRO_EDITION) return style
  if (style === 'apple-css') return 'apple-css-611'
  if (style === 'apple-token') return 'apple-token-71'
  return style
}

/** 判断一个值是否是当前构建可用的沉浸风格；标准版会把 Pro 保存的 wild / 试验档视为非法并回退 */
export function isImmersiveLyricsStyle(value: unknown): value is ImmersiveLyricsStyle {
  return (
    value === 'classic' ||
    value === 'windows' ||
    value === 'flat-fx' ||
    value === 'apple-css' ||
    value === 'apple-css-2' ||
    (IS_PRO_EDITION &&
      (value === 'wild' ||
        value === 'apple-token' ||
        value === 'apple-css-611' ||
        value === 'apple-css-612' ||
        value === 'apple-token-71' ||
        value === 'apple-token-72'))
  )
}

/** 读取持久化的风格偏好；无记录 / 非法值 / 当前构建不支持 / localStorage 不可用时回退平台默认 */
export function readImmersiveLyricsStyle(): ImmersiveLyricsStyle {
  const saved = readStorageString('local', IMMERSIVE_LYRICS_STYLE_KEY)
  if (isImmersiveLyricsStyle(saved)) return normalizeImmersiveLyricsStyle(saved)
  return defaultImmersiveLyricsStyle()
}

export function writeImmersiveLyricsStyle(style: ImmersiveLyricsStyle): void {
  if (!isImmersiveLyricsStyle(style)) return
  writeStorageString('local', IMMERSIVE_LYRICS_STYLE_KEY, normalizeImmersiveLyricsStyle(style))
}
