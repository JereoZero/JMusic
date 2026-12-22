export type MainBackgroundMode =
  | 'default'
  | 'gradient-1'
  | 'gradient-2'
  | 'gradient-3'
  | 'blur-1'
  | 'blur-2'
  | 'blur-3'

export type MainBackgroundKind = 'default' | 'gradient' | 'blur'

export interface MainBackgroundOption {
  id: MainBackgroundMode
  label: string
  group: 'default' | 'gradient' | 'blur'
  groupLabel: string
  description: string
}

export const DEFAULT_MAIN_BACKGROUND_MODE: MainBackgroundMode = 'default'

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
    description: '轻度渐变，保留暗色底',
  },
  {
    id: 'gradient-2',
    label: '渐变 2',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '中等渐变，专辑色更明显',
  },
  {
    id: 'gradient-3',
    label: '渐变 3',
    group: 'gradient',
    groupLabel: '专辑色渐变',
    description: '强渐变，整屏铺开专辑色',
  },
  {
    id: 'blur-1',
    label: '封面 1',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '轻度放大模糊，封面轮廓较清楚',
  },
  {
    id: 'blur-2',
    label: '封面 2',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '中度放大模糊，色彩更柔和',
  },
  {
    id: 'blur-3',
    label: '封面 3',
    group: 'blur',
    groupLabel: '放大模糊专辑图',
    description: '重度放大模糊，只留下氛围色',
  },
]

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
  glow: number
  from: number
  to: number
  corner: number
}

const GRADIENT_PRESETS: Record<'gradient-1' | 'gradient-2' | 'gradient-3', GradientPreset> = {
  'gradient-1': { glow: 13, from: 10, to: 16, corner: 8 },
  'gradient-2': { glow: 22, from: 20, to: 28, corner: 14 },
  'gradient-3': { glow: 34, from: 34, to: 44, corner: 24 },
}

/** 用专辑色在底色上叠 3 档渐变；base 允许是 CSS 变量（由 root 上的专辑表面色提供） */
export function buildGradientBackground(
  accent: string,
  base: string,
  mode: MainBackgroundMode
): string | undefined {
  if (mode !== 'gradient-1' && mode !== 'gradient-2' && mode !== 'gradient-3') return undefined
  const preset = GRADIENT_PRESETS[mode]
  const gradient = `linear-gradient(135deg, color-mix(in srgb, ${accent} ${preset.from}%, ${base}) 0%, ${base} 50%, color-mix(in srgb, ${accent} ${preset.to}%, ${base}) 100%)`
  const glow = `radial-gradient(120% 88% at 8% 0%, color-mix(in srgb, ${accent} ${preset.glow}%, transparent) 0%, transparent 58%)`
  const corner = `radial-gradient(95% 95% at 100% 100%, color-mix(in srgb, ${accent} ${preset.corner}%, transparent) 0%, transparent 62%)`
  return `${glow}, ${corner}, ${gradient}`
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

export const BLUR_BACKGROUND_PRESETS: Record<'blur-1' | 'blur-2' | 'blur-3', BlurBackgroundPreset> =
  {
    'blur-1': {
      scale: 1.14,
      blur: 24,
      saturation: 1.1,
      brightness: 0.96,
      overlayTop: 0.34,
      overlayBottom: 0.62,
      tint: 24,
    },
    'blur-2': {
      scale: 1.36,
      blur: 46,
      saturation: 1.14,
      brightness: 0.88,
      overlayTop: 0.43,
      overlayBottom: 0.7,
      tint: 34,
    },
    'blur-3': {
      scale: 1.64,
      blur: 72,
      saturation: 1.18,
      brightness: 0.8,
      overlayTop: 0.52,
      overlayBottom: 0.77,
      tint: 46,
    },
  }

export function getBlurPreset(mode: MainBackgroundMode): BlurBackgroundPreset | null {
  if (mode !== 'blur-1' && mode !== 'blur-2' && mode !== 'blur-3') return null
  return BLUR_BACKGROUND_PRESETS[mode]
}
