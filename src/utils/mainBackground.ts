import { colord } from 'colord'
import { THEMES } from '../config/themes'

type GradientLevel = 1 | 2 | 3
type BlurLevel = 1 | 2 | 3 | 4
export type GradientBackgroundMode = `gradient-${GradientLevel}`
export type BlurBackgroundMode = `blur-${BlurLevel}`

export type MainBackgroundMode = 'default' | GradientBackgroundMode | BlurBackgroundMode

export type MainBackgroundKind = 'default' | 'gradient' | 'blur'

export interface MainBackgroundOption {
  id: MainBackgroundMode
  label: string
  group: 'default' | 'gradient' | 'blur'
  groupLabel: string
  description: string
}

export const DEFAULT_MAIN_BACKGROUND_MODE: MainBackgroundMode = 'default'

/** 没有专辑封面 / 提取不到颜色时的默认背景：主题色 1 的 Logo 蓝 + 深蓝底 */
export const NO_COVER_BACKGROUND_BASE = '#0b1c2c'
export const NO_COVER_BACKGROUND_ACCENT = THEMES.blue.primary

export const MAIN_BACKGROUND_OPTIONS: readonly MainBackgroundOption[] = [
  {
    id: 'default',
    label: '默认',
    group: 'default',
    groupLabel: '当前模式',
    description: '专辑色调的纯色背景（原效果）',
  },
  {
    id: 'gradient-1',
    label: '渐变 1',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '最深档：左上大面积纯黑，专辑色只在右下角极淡透出',
  },
  {
    id: 'gradient-2',
    label: '渐变 2',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '暗档（原渐变 1）：左上暗部仍宽，右下专辑色克制',
  },
  {
    id: 'gradient-3',
    label: '渐变 3',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '平衡档（原渐变 3）：暗部与右下专辑色过渡居中',
  },
  {
    id: 'blur-1',
    label: '封面 1',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '最亮档：沿用原封面 4 的模糊强度，提亮遮罩',
  },
  {
    id: 'blur-2',
    label: '封面 2',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '亮档：沿用原封面 5 的模糊强度，提亮遮罩',
  },
  {
    id: 'blur-3',
    label: '封面 3',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '原封面 4：重度放大模糊，遮罩更深',
  },
  {
    id: 'blur-4',
    label: '封面 4',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '原封面 5：最暗档，极重度放大模糊',
  },
]

const GRADIENT_MODES: readonly GradientBackgroundMode[] = ['gradient-1', 'gradient-2', 'gradient-3']

const BLUR_MODES: readonly BlurBackgroundMode[] = ['blur-1', 'blur-2', 'blur-3', 'blur-4']

/**
 * 1.4.0 的 5+5 档 → 新版 3+4 档迁移：
 * - 渐变：原渐变 1 → 新渐变 2；原渐变 3 → 新渐变 3；其余就近收拢
 * - 封面：原封面 4 → 新封面 3；原封面 5 → 新封面 4；更早的旧档收拢到最亮的封面 1
 */
const LEGACY_MODE_MIGRATION: Record<string, MainBackgroundMode> = {
  default: 'default',
  'gradient-1': 'gradient-2',
  'gradient-2': 'gradient-2',
  'gradient-3': 'gradient-3',
  'gradient-4': 'gradient-3',
  'gradient-5': 'gradient-3',
  'blur-1': 'blur-1',
  'blur-2': 'blur-1',
  'blur-3': 'blur-1',
  'blur-4': 'blur-3',
  'blur-5': 'blur-4',
}

export function migrateLegacyMainBackgroundMode(value: unknown): MainBackgroundMode {
  if (typeof value !== 'string') return DEFAULT_MAIN_BACKGROUND_MODE
  return LEGACY_MODE_MIGRATION[value] ?? DEFAULT_MAIN_BACKGROUND_MODE
}

export function isMainBackgroundMode(value: unknown): value is MainBackgroundMode {
  return MAIN_BACKGROUND_OPTIONS.some((option) => option.id === value)
}

export function getMainBackgroundKind(mode: MainBackgroundMode): MainBackgroundKind {
  if (mode.startsWith('gradient-')) return 'gradient'
  if (mode.startsWith('blur-')) return 'blur'
  return 'default'
}

export function getMainBackgroundOption(mode: MainBackgroundMode): MainBackgroundOption {
  return MAIN_BACKGROUND_OPTIONS.find((option) => option.id === mode) ?? MAIN_BACKGROUND_OPTIONS[0]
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

/**
 * 3 档渐变：渐变 1 比原渐变 1 深很多（左上大面积近黑），
 * 渐变 2 保留原渐变 1，渐变 3 保留原渐变 3，仍比旧版高亮档更克制。
 */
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
  'gradient-3': {
    darkMix: 28,
    darkStop: 24,
    accentStart: 6,
    accentMid: 17,
    accentEnd: 29,
    glow: 12,
  },
}

/**
 * 用专辑色铺一层「左上暗、右下亮」的整体对角渐变（135deg）。
 * 暗部按档位从上到下收向左上角（64% → 52% → 24%），整屏只保留一条连续过渡，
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
 * 4 档放大模糊封面：
 * - 封面 1 / 2：分别在原封面 4 / 5 的模糊强度上提亮遮罩（同 scale / blur / saturation）
 * - 封面 3 / 4：原封面 4 / 5 原样保留
 */
export const BLUR_BACKGROUND_PRESETS: Record<BlurBackgroundMode, BlurBackgroundPreset> = {
  'blur-1': {
    scale: 1.52,
    blur: 76,
    saturation: 1.16,
    brightness: 0.88,
    overlayTop: 0.42,
    overlayBottom: 0.68,
    tint: 34,
  },
  'blur-2': {
    scale: 1.66,
    blur: 92,
    saturation: 1.2,
    brightness: 0.82,
    overlayTop: 0.48,
    overlayBottom: 0.72,
    tint: 40,
  },
  'blur-3': {
    scale: 1.52,
    blur: 76,
    saturation: 1.16,
    brightness: 0.76,
    overlayTop: 0.56,
    overlayBottom: 0.79,
    tint: 44,
  },
  'blur-4': {
    scale: 1.66,
    blur: 92,
    saturation: 1.2,
    brightness: 0.7,
    overlayTop: 0.62,
    overlayBottom: 0.83,
    tint: 50,
  },
}

export function getBlurPreset(mode: MainBackgroundMode): BlurBackgroundPreset | null {
  if (!(BLUR_MODES as readonly string[]).includes(mode)) return null
  return BLUR_BACKGROUND_PRESETS[mode as BlurBackgroundMode]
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
