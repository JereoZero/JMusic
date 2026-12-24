import { colord } from 'colord'
import { THEMES } from '../config/themes'

type PlaneLevel = 1 | 2
type GradientLevel = 1 | 2
type BlurLevel = 1 | 2
export type PlaneBackgroundMode = `plane-${PlaneLevel}`
export type GradientBackgroundMode = `gradient-${GradientLevel}`
export type BlurBackgroundMode = `blur-${BlurLevel}`

export type MainBackgroundMode = PlaneBackgroundMode | GradientBackgroundMode | BlurBackgroundMode

export type MainBackgroundKind = 'plane' | 'gradient' | 'blur'

export interface MainBackgroundOption {
  id: MainBackgroundMode
  label: string
  group: MainBackgroundKind
  groupLabel: string
  description: string
}

/** 首次使用默认：渐变 1（纯 CSS 渐变，比模糊主题更省性能） */
export const DEFAULT_MAIN_BACKGROUND_MODE: MainBackgroundMode = 'gradient-1'

/** 没有专辑封面 / 提取不到颜色时的默认背景：主题色 1 的 Logo 蓝 + 深蓝底 */
export const NO_COVER_BACKGROUND_BASE = '#0b1c2c'
export const NO_COVER_BACKGROUND_ACCENT = THEMES.blue.primary

export const MAIN_BACKGROUND_OPTIONS: readonly MainBackgroundOption[] = [
  {
    id: 'plane-1',
    label: '平面 1',
    group: 'plane',
    groupLabel: '平面',
    description: '专辑底色纯色平面',
  },
  {
    id: 'plane-2',
    label: '平面 2',
    group: 'plane',
    groupLabel: '平面',
    description: '比平面 1 略亮，右上压暗',
  },
  {
    id: 'gradient-1',
    label: '渐变 1',
    group: 'gradient',
    groupLabel: '渐变',
    description: '左上近黑，右下极淡专辑色',
  },
  {
    id: 'gradient-2',
    label: '渐变 2',
    group: 'gradient',
    groupLabel: '渐变',
    description: '左上暗，右下透出专辑色',
  },
  {
    id: 'blur-2',
    label: '模糊 1',
    group: 'blur',
    groupLabel: '模糊',
    description: '重模糊封面，暗调偏深',
  },
  {
    id: 'blur-1',
    label: '模糊 2',
    group: 'blur',
    groupLabel: '模糊',
    description: '深模糊封面，暗调柔和',
  },
]

const PLANE_MODES: readonly PlaneBackgroundMode[] = ['plane-1', 'plane-2']
const GRADIENT_MODES: readonly GradientBackgroundMode[] = ['gradient-1', 'gradient-2']
const BLUR_MODES: readonly BlurBackgroundMode[] = ['blur-1', 'blur-2']

/**
 * 旧版背景档位迁移到 6 档主题：
 * - 旧 default → 平面 1
 * - 旧渐变 1 / 2 → 新渐变 1 / 2；旧渐变 3+ 收拢到渐变 2
 * - 旧封面 1 → blur-1（界面「模糊 2」）；旧封面 4 / 5 与中间档收拢到 blur-2（界面「模糊 1」）
 */
const LEGACY_MODE_MIGRATION: Record<string, MainBackgroundMode> = {
  default: 'plane-1',
  'plane-1': 'plane-1',
  'plane-2': 'plane-2',
  'gradient-1': 'gradient-1',
  'gradient-2': 'gradient-2',
  'gradient-3': 'gradient-2',
  'gradient-4': 'gradient-2',
  'gradient-5': 'gradient-2',
  'blur-1': 'blur-1',
  'blur-2': 'blur-1',
  'blur-3': 'blur-2',
  'blur-4': 'blur-2',
  'blur-5': 'blur-2',
}

export function migrateLegacyMainBackgroundMode(value: unknown): MainBackgroundMode {
  if (typeof value !== 'string') return DEFAULT_MAIN_BACKGROUND_MODE
  return LEGACY_MODE_MIGRATION[value] ?? DEFAULT_MAIN_BACKGROUND_MODE
}

/** 旧版保存值是否是自动带液态玻璃质感的渐变档（迁移时用来保留原有观感） */
export function isLegacyGradientBackgroundMode(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith('gradient-')
}

export function isMainBackgroundMode(value: unknown): value is MainBackgroundMode {
  return MAIN_BACKGROUND_OPTIONS.some((option) => option.id === value)
}

export function getMainBackgroundKind(mode: MainBackgroundMode): MainBackgroundKind {
  if (mode.startsWith('plane-')) return 'plane'
  if (mode.startsWith('gradient-')) return 'gradient'
  return 'blur'
}

export function getMainBackgroundOption(mode: MainBackgroundMode): MainBackgroundOption {
  return MAIN_BACKGROUND_OPTIONS.find((option) => option.id === mode) ?? MAIN_BACKGROUND_OPTIONS[0]
}

/** 平面 2 右上角压暗遮罩：抵消大屏右上方过亮，整体仍只比平面 1 略亮 */
export const PLANE2_TOP_RIGHT_SHADE =
  'radial-gradient(92% 96% at 100% 0%, rgba(0, 0, 0, 0.2) 0%, rgba(0, 0, 0, 0.08) 40%, rgba(0, 0, 0, 0) 70%)'

/**
 * 平面 2：与平面 1 使用同一张专辑底色，只在明度上轻轻抬一档，
 * 不混入封面强调色，避免两档像完全不同的背景。
 */
export function buildPlaneBackgroundColor(
  _accent: string,
  base: string,
  mode: MainBackgroundMode
): string | undefined {
  if (!(PLANE_MODES as readonly string[]).includes(mode) || mode === 'plane-1') return undefined
  const baseColor = colord(base)
  if (!baseColor.isValid()) return undefined
  return baseColor.lighten(0.02).toHex()
}

interface GradientPreset {
  /** 左上角暗部混黑比例（越大越深） */
  darkMix: number
  /** 暗部收束位置：逐档从偏中间移到左上角，不再形成居中的黑团 */
  darkStop: number
  /** 渐变沿左上 → 右下推进时，专辑色在起点 / 中段 / 终点的占比 */
  accentStart: number
  accentMid: number
  accentEnd: number
  /** 右下角整体氛围光强度 */
  glow: number
}

/** 2 档渐变：保留 1.4.1 的前两档，左上大面积近黑 → 右下专辑色克制过渡 */
const GRADIENT_PRESETS: Record<GradientBackgroundMode, GradientPreset> = {
  'gradient-1': {
    darkMix: 76,
    darkStop: 64,
    accentStart: 0,
    accentMid: 2,
    accentEnd: 6,
    glow: 0,
  },
  'gradient-2': {
    darkMix: 46,
    darkStop: 52,
    accentStart: 1,
    accentMid: 5,
    accentEnd: 14,
    glow: 2,
  },
}

/**
 * 用专辑色铺一层「左上暗、右下亮」的整体对角渐变（135deg）。
 * 暗部按档位从上到下收向左上角（64% → 52%），整屏只保留一条连续过渡，
 * 不再在正中间放暗色 stop；base 允许是 CSS 变量（由 root 上的专辑表面色提供）。
 */
export function buildGradientBackground(
  accent: string,
  base: string,
  mode: MainBackgroundMode
): string | undefined {
  if (!(GRADIENT_MODES as readonly string[]).includes(mode)) return undefined
  const preset = GRADIENT_PRESETS[mode as GradientBackgroundMode]
  const dark = `color-mix(in srgb, ${base} ${100 - preset.darkMix}%, #04060a)`
  const start = `color-mix(in srgb, ${accent} ${preset.accentStart}%, ${base})`
  const mid = `color-mix(in srgb, ${accent} ${preset.accentMid}%, ${base})`
  const end = `color-mix(in srgb, ${accent} ${preset.accentEnd}%, ${base})`
  const midStop = Math.round(preset.darkStop + (100 - preset.darkStop) * 0.45)
  const gradient = `linear-gradient(135deg, ${dark} 0%, ${start} ${preset.darkStop}%, ${mid} ${midStop}%, ${end} 100%)`
  const glow = `radial-gradient(115% 100% at 100% 100%, color-mix(in srgb, ${accent} ${preset.glow}%, transparent) 0%, transparent 66%)`
  return `${glow}, ${gradient}`
}

export interface BlurBackgroundPreset {
  scale: number
  blur: number
  saturation: number
  brightness: number
  overlayTop: number
  overlayBottom: number
  tint: number
}

/**
 * 2 档放大模糊封面（内部键与界面标签按左深右浅对应）：
 * - blur-1 / 界面「模糊 2」：更重的模糊与压暗（scale 1.8 / blur 112），仍比模糊 1 略亮
 * - blur-2 / 界面「模糊 1」：在「模糊 2」基础上再压暗一截（更低亮度、更重遮罩与 tint）
 */
export const BLUR_BACKGROUND_PRESETS: Record<BlurBackgroundMode, BlurBackgroundPreset> = {
  'blur-1': {
    scale: 1.8,
    blur: 112,
    saturation: 1.28,
    brightness: 0.74,
    overlayTop: 0.52,
    overlayBottom: 0.72,
    tint: 45,
  },
  'blur-2': {
    scale: 1.66,
    blur: 92,
    saturation: 1.32,
    brightness: 0.7,
    overlayTop: 0.58,
    overlayBottom: 0.78,
    tint: 52,
  },
}

/** 低性能笔记本的模糊背景降载参数：保持同样的压暗与色调，只减少大面积高斯模糊开销 */
const LOW_PERFORMANCE_BLUR_OVERRIDE = {
  scale: 1.32,
  blur: 40,
  saturation: 1.12,
} as const

export function getBlurPreset(
  mode: MainBackgroundMode,
  lowPerformance = false
): BlurBackgroundPreset | null {
  if (!(BLUR_MODES as readonly string[]).includes(mode)) return null
  const preset = BLUR_BACKGROUND_PRESETS[mode as BlurBackgroundMode]
  if (!lowPerformance) return preset
  return {
    ...preset,
    ...LOW_PERFORMANCE_BLUR_OVERRIDE,
  }
}

/** 依据封面强调色的亮度给整屏主题选择灰度文字的提亮档位 */
export function getBackgroundTone(accent: string): 'bright' | 'mid' | 'dark' {
  const parsed = colord(accent)
  if (!parsed.isValid()) return 'dark'
  const lightness = parsed.toHsl().l
  if (lightness >= 58) return 'bright'
  if (lightness >= 38) return 'mid'
  return 'dark'
}
