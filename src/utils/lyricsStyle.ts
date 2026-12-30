import { IS_PRO_EDITION } from '../config/edition'
import { PLATFORM, type Platform } from './platform'
import { readStorageString, writeStorageString } from './storage'

/**
 * 放大歌词（沉浸）界面的视觉风格（官方编号）：
 * - 1 classic：歌词 11 光场版（方形硬壳封面，暂停时封面缩小并弹出动态反光光盘；旧 classic 舞台已停用）
 * - 2 flat-fx：平面 + 特效（专辑色底、错版描边回声、扫光、动态纹理）
 * - 3 windows：Windows 适配版，纯平面排版（专辑色底 + 色块 + 超大当前行）
 * - 4 wild：狂野平面，参考样式 3 的平面海报但更夸张：超大当前句、更少更小的上下文行、超大播放按钮
 * - 6 apple-css：Apple 原生歌词 · 轻 3D 后仰扶正（60 系列 62B6 定稿，标准版 / Pro 共用）
 * - 7-1 apple-token-71：Apple 原生歌词 · 整行柔光扫过（Pro）
 * - 7-2 apple-token-72：Apple 原生歌词 · 整行柔和渐亮与轻浮（Pro）
 * - 12 vinyl：歌词 10 系 · 黑胶舞台版（黄昏暖金固定背景，整张黑胶播放旋转 / 暂停停转）
 *
 * 11 光场版已转正替换原样式 1；持久化里的旧值 lightfield 读取时迁移到 classic（样式 1）。
 * 标准版当前保留 1（光场版）、6（apple-css），并开放 12 黑胶测试档；
 * 旧版保存的其他样式读取时统一回退 1。
 * 样式 2/3 目前仅在 Pro 构建开放，样式 4 与 7–10 仅 Pro 构建可用。
 * 6 的子档共用数字 6、7 的子档共用数字 7 供 Agent/CLI 兼容。
 */
export type ImmersiveLyricsStyle =
  | 'classic'
  | 'windows'
  | 'flat-fx'
  | 'wild'
  | 'apple-css'
  | 'apple-token'
  | 'apple-token-71'
  | 'apple-token-72'
  | 'vinyl'

/** 当前构建可用的官方样式编号；5 号保留不复用，12 为黑胶舞台测试档（11 光场已转正为样式 1） */
export type ImmersiveLyricsStyleNumber = 1 | 2 | 3 | 4 | 6 | 7 | 12

/** 兼容映射：1 classic（现为光场版）/ 2 flat-fx / 3 windows / 4 wild / 6 均映射到 Apple CSS 路线 / 7 apple-token / 12 黑胶 */
export const IMMERSIVE_STYLE_NUMBER: Record<ImmersiveLyricsStyle, ImmersiveLyricsStyleNumber> = {
  classic: 1,
  'flat-fx': 2,
  windows: 3,
  wild: 4,
  'apple-css': 6,
  'apple-token': 7,
  'apple-token-71': 7,
  'apple-token-72': 7,
  vinyl: 12,
}

const IMMERSIVE_STYLE_BY_NUMBER: Record<ImmersiveLyricsStyleNumber, ImmersiveLyricsStyle> = {
  1: 'classic',
  2: 'flat-fx',
  3: 'windows',
  4: 'wild',
  6: 'apple-css',
  7: IS_PRO_EDITION ? 'apple-token-71' : 'apple-token',
  12: 'vinyl',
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
/** 界面说明用的编号范围文案 */
export const IMMERSIVE_STYLE_RANGE_LABEL = IS_PRO_EDITION ? '1–4、6–7' : '1、6'

const STANDARD_IMMERSIVE_STYLE_OPTIONS: Array<{
  value: ImmersiveLyricsStyle
  label: string
}> = [
  { value: 'classic', label: '1' },
  { value: 'vinyl', label: '12' },
  { value: 'apple-css', label: '6' },
]

/** 放大歌词界面风格选项：统一在歌词右键菜单中切换；1 已是光场版，12 黑胶继续作为测试档 */
export const IMMERSIVE_STYLE_OPTIONS: Array<{
  value: ImmersiveLyricsStyle
  label: string
}> = IS_PRO_EDITION
  ? [
      { value: 'classic', label: '1' },
      { value: 'flat-fx', label: '2' },
      { value: 'windows', label: '3' },
      { value: 'wild', label: '4' },
      { value: 'apple-css', label: '6' },
      { value: 'apple-token-71', label: '7-1' },
      { value: 'apple-token-72', label: '7-2' },
      { value: 'vinyl', label: '12' },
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

/** 未手动选择时按平台给默认风格：标准版固定样式 1；Pro 的 Windows 默认样式 3，其余平台样式 1 */
export function defaultImmersiveLyricsStyle(platform: Platform = PLATFORM): ImmersiveLyricsStyle {
  if (!IS_PRO_EDITION) return 'classic'
  return platform === 'windows' ? 'windows' : 'classic'
}

/**
 * 旧版 6 子档（6-1-1 / 6-1-2 / 6-2）已统一收敛为正式歌词 6（60 系列 62B6）。
 * 持久化里残留的旧子档键值读取时迁移到 apple-css，不再作为独立可选项。
 */
const LEGACY_SIX_STYLE_VALUES: ReadonlySet<string> = new Set([
  'apple-css-611',
  'apple-css-612',
  'apple-css-2',
])

/** 已下线的测试档：11 光场已转正为样式 1，旧持久化值读取时迁到 classic */
const RETIRED_LIGHTFIELD_STYLE_VALUE = 'lightfield'

/** 把历史值迁到当前构建的对应档位：Pro 的旧 7 落到 7-1；标准版保留 6 与 12 黑胶测试档，其余归 1 */
export function normalizeImmersiveLyricsStyle(style: ImmersiveLyricsStyle): ImmersiveLyricsStyle {
  if (!IS_PRO_EDITION) {
    if (style === 'apple-css' || style === 'vinyl') return style
    return 'classic'
  }
  if (style === 'apple-token') return 'apple-token-71'
  return style
}

/** 判断一个值是否是当前构建可用的沉浸风格；标准版把 2/3/4/7 视为非法并回退样式 1 */
export function isImmersiveLyricsStyle(value: unknown): value is ImmersiveLyricsStyle {
  if (value === 'classic' || value === 'apple-css' || value === 'vinyl') {
    return true
  }
  if (!IS_PRO_EDITION) return false
  return (
    value === 'windows' ||
    value === 'flat-fx' ||
    value === 'wild' ||
    value === 'apple-token' ||
    value === 'apple-token-71' ||
    value === 'apple-token-72'
  )
}

/** 读取持久化的风格偏好；无记录 / 旧 6 子档 / 已下线 11 测试档 / 非法值 / 当前构建不支持时回退平台默认 */
export function readImmersiveLyricsStyle(): ImmersiveLyricsStyle {
  const saved = readStorageString('local', IMMERSIVE_LYRICS_STYLE_KEY)
  if (saved === RETIRED_LIGHTFIELD_STYLE_VALUE) {
    // 11 光场已转正替换歌词 1：原来选过 11 的用户直接落到样式 1
    return 'classic'
  }
  if (typeof saved === 'string' && LEGACY_SIX_STYLE_VALUES.has(saved)) {
    // Pro 的旧 6 子档迁到唯一正式 6；标准版从未开放这些子档，仍按旧口径回退平台默认（样式 1）
    return IS_PRO_EDITION ? 'apple-css' : defaultImmersiveLyricsStyle()
  }
  if (isImmersiveLyricsStyle(saved)) return normalizeImmersiveLyricsStyle(saved)
  return defaultImmersiveLyricsStyle()
}

export function writeImmersiveLyricsStyle(style: ImmersiveLyricsStyle): void {
  if (!isImmersiveLyricsStyle(style)) return
  writeStorageString('local', IMMERSIVE_LYRICS_STYLE_KEY, normalizeImmersiveLyricsStyle(style))
}
