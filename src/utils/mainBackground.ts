import { colord } from 'colord'
import { THEMES } from '../config/themes'

type GradientLevel = 1 | 2 | 3 | 4 | 5
type BlurLevel = 1 | 2 | 3 | 4 | 5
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
    description: '最暗档：左上几乎全黑，专辑色只在右下淡淡透出',
  },
  {
    id: 'gradient-2',
    label: '渐变 2',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '偏暗档：左上暗部仍宽，整体保持低亮度',
  },
  {
    id: 'gradient-3',
    label: '渐变 3',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '平衡档：暗部与右下专辑色过渡居中',
  },
  {
    id: 'gradient-4',
    label: '渐变 4',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '偏亮档：暗部向左上收紧，右下专辑色更明显',
  },
  {
    id: 'gradient-5',
    label: '渐变 5',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '最亮档：仍比旧渐变 2 略暗，适合高对比度封面',
  },
  {
    id: 'blur-1',
    label: '封面 1',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '明显模糊：封面轮廓已经化开，只保留大色块',
  },
  {
    id: 'blur-2',
    label: '封面 2',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '中高强度放大模糊，色彩进一步柔和',
  },
  {
    id: 'blur-3',
    label: '封面 3',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '高强度放大模糊，只留下主题氛围',
  },
  {
    id: 'blur-4',
    label: '封面 4',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '重度放大模糊，接近纯氛围色',
  },
  {
    id: 'blur-5',
    label: '封面 5',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '极重度放大模糊，几乎只剩专辑色氛围',
  },
]

const GRADIENT_MODES: readonly GradientBackgroundMode[] = [
  'gradient-1',
  'gradient-2',
  'gradient-3',
  'gradient-4',
  'gradient-5',
]

const BLUR_MODES: readonly BlurBackgroundMode[] = ['blur-1', 'blur-2', 'blur-3', 'blur-4', 'blur-5']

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
 * 5 档渐变整体比旧版更暗：最亮的渐变 5 仍比旧渐变 2 略暗，
 * 避免亮专辑色下灰色文字被冲淡；渐变 1 是最暗档。
 */
const GRADIENT_PRESETS: Record<GradientBackgroundMode, GradientPreset> = {
  'gradient-1': {
    darkMix: 46,
    darkStop: 52,
    accentStart: 1,
    accentMid: 5,
    accentEnd: 14,
    glow: 2,
  },
  'gradient-2': {
    darkMix: 32,
    darkStop: 34,
    accentStart: 4,
    accentMid: 13,
    accentEnd: 25,
    glow: 8,
  },
  'gradient-3': {
    darkMix: 28,
    darkStop: 24,
    accentStart: 6,
    accentMid: 17,
    accentEnd: 29,
    glow: 12,
  },
  'gradient-4': {
    darkMix: 24,
    darkStop: 14,
    accentStart: 8,
    accentMid: 21,
    accentEnd: 33,
    glow: 15,
  },
  'gradient-5': {
    darkMix: 20,
    darkStop: 6,
    accentStart: 10,
    accentMid: 25,
    accentEnd: 37,
    glow: 18,
  },
}

/**
 * 用专辑色铺一层「左上暗、右下亮」的整体对角渐变（135deg）。
 * 暗部按档位从 52% 一路收向左上角（52% → 34% → 24% → 14% → 6%），整屏只保留一条连续过渡，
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

export const BLUR_BACKGROUND_PRESETS: Record<BlurBackgroundMode, BlurBackgroundPreset> = {
  'blur-1': {
    scale: 1.18,
    blur: 34,
    saturation: 1.08,
    brightness: 0.94,
    overlayTop: 0.38,
    overlayBottom: 0.66,
    tint: 26,
  },
  'blur-2': {
    scale: 1.28,
    blur: 46,
    saturation: 1.1,
    brightness: 0.88,
    overlayTop: 0.44,
    overlayBottom: 0.71,
    tint: 32,
  },
  'blur-3': {
    scale: 1.4,
    blur: 60,
    saturation: 1.13,
    brightness: 0.82,
    overlayTop: 0.5,
    overlayBottom: 0.75,
    tint: 38,
  },
  'blur-4': {
    scale: 1.52,
    blur: 76,
    saturation: 1.16,
    brightness: 0.76,
    overlayTop: 0.56,
    overlayBottom: 0.79,
    tint: 44,
  },
  'blur-5': {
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
