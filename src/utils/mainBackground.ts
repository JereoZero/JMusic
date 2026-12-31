import { colord } from 'colord'
import { THEMES } from '../config/themes'
import { IS_PRO_EDITION } from '../config/edition'

type PlaneLevel = 1 | 2
export type PlaneBackgroundMode = `plane-${PlaneLevel}`
/** 基础渐变背景：仅保留原第一档视觉 */
export type GradientBackgroundMode = 'gradient'
/** 基础模糊背景：仅保留原界面「模糊 1」（旧内部 id blur-2）视觉 */
export type BlurBackgroundMode = 'blur'
/** Pro 版「Mac 液态玻璃（Pre-Alpha）」：macOS 原生材质 / Windows Win11 风格透光背景 */
export type GlassBackgroundMode = 'liquid-glass'

export type MainBackgroundMode =
  PlaneBackgroundMode | GradientBackgroundMode | BlurBackgroundMode | GlassBackgroundMode

export type MainBackgroundKind = 'plane' | 'gradient' | 'blur' | 'glass'

export interface MainBackgroundOption {
  id: MainBackgroundMode
  label: string
  group: MainBackgroundKind
  groupLabel: string
  description: string
}

/** 首次使用默认：渐变（纯 CSS 渐变，比模糊主题更省性能） */
export const DEFAULT_MAIN_BACKGROUND_MODE: MainBackgroundMode = 'gradient'

/** 没有专辑封面 / 提取不到颜色时的默认背景：主题色 1 的 Logo 蓝 + 深蓝底 */
export const NO_COVER_BACKGROUND_BASE = '#0b1c2c'
export const NO_COVER_BACKGROUND_ACCENT = THEMES.blue.primary

const BASE_MAIN_BACKGROUND_OPTIONS: readonly MainBackgroundOption[] = [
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
    id: 'gradient',
    label: '渐变',
    group: 'gradient',
    groupLabel: '渐变',
    description: '左上近黑，右下极淡专辑色',
  },
  {
    id: 'blur',
    label: '模糊',
    group: 'blur',
    groupLabel: '模糊',
    description: '重模糊封面，暗调偏深',
  },
]

/** 标准版 / Aura 不包含 Mac 液态玻璃主题，旧入口与遗留开关一并移除 */
const PRO_ONLY_BACKGROUND_OPTIONS: readonly MainBackgroundOption[] = IS_PRO_EDITION
  ? [
      {
        id: 'liquid-glass',
        label: 'Mac 液态玻璃',
        group: 'glass',
        groupLabel: '液态玻璃',
        description: 'macOS 原生材质 / Windows Win11 风格透光背景',
      },
    ]
  : []

export const MAIN_BACKGROUND_OPTIONS: readonly MainBackgroundOption[] = [
  ...BASE_MAIN_BACKGROUND_OPTIONS,
  ...PRO_ONLY_BACKGROUND_OPTIONS,
]

const PLANE_MODES: readonly PlaneBackgroundMode[] = ['plane-1', 'plane-2']
const GRADIENT_MODES: readonly GradientBackgroundMode[] = ['gradient']
const BLUR_MODES: readonly BlurBackgroundMode[] = ['blur']

export function isMainBackgroundMode(value: unknown): value is MainBackgroundMode {
  return MAIN_BACKGROUND_OPTIONS.some((option) => option.id === value)
}

export function getMainBackgroundKind(mode: MainBackgroundMode): MainBackgroundKind {
  if (mode.startsWith('plane-')) return 'plane'
  if (mode === 'gradient') return 'gradient'
  if (mode === 'liquid-glass') return 'glass'
  return 'blur'
}

export function isGlassBackgroundMode(mode: MainBackgroundMode): mode is GlassBackgroundMode {
  return IS_PRO_EDITION && mode === 'liquid-glass'
}

export function getMainBackgroundOption(mode: MainBackgroundMode): MainBackgroundOption {
  return (
    MAIN_BACKGROUND_OPTIONS.find((option) => option.id === mode) ??
    MAIN_BACKGROUND_OPTIONS.find((option) => option.id === DEFAULT_MAIN_BACKGROUND_MODE) ??
    MAIN_BACKGROUND_OPTIONS[0]
  )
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

/** 唯一保留的渐变预设：沿用原「渐变 1」的左上大面积近黑 → 右下专辑色克制过渡 */
const GRADIENT_PRESETS: Record<GradientBackgroundMode, GradientPreset> = {
  gradient: {
    darkMix: 76,
    darkStop: 64,
    accentStart: 0,
    accentMid: 2,
    accentEnd: 6,
    glow: 0,
  },
}

/**
 * 用专辑色铺一层「左上暗、右下亮」的整体对角渐变（135deg）。
 * 暗部收向左上角（64%），整屏只保留一条连续过渡，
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
 * 唯一保留的放大模糊封面预设：沿用原界面「模糊 1」（旧内部 id blur-2）的更深压暗，
 * 更低亮度、更重遮罩与 tint（scale 1.66 / blur 92）。
 */
export const BLUR_BACKGROUND_PRESETS: Record<BlurBackgroundMode, BlurBackgroundPreset> = {
  blur: {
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

export type BackgroundTone = 'bright' | 'mid' | 'dark'

export interface BackgroundToneInput {
  mode: MainBackgroundMode
  /** 专辑深色底色（colors.main / 无封面兜底） */
  base?: string | null
  /** 封面强调色（colors.accent / 无封面兜底），用于估算渐变右下亮部 */
  accent?: string | null
  /** 64×64 封面采样的平均感知亮度 0–100；模糊背景用真实封面亮度估算 */
  coverLuma?: number | null
}

/** 代表背景色亮度分档阈值（HSL L，按保留的平面 / 渐变 / 模糊背景实际渲染后的深色区间校准） */
const TONE_BRIGHT_LIGHTNESS = 17
const TONE_MID_LIGHTNESS = 11
const OVERLAY_DARK_LIGHTNESS = colord('#06080c').toHsl().l

function mixSrgb(a: string, b: string, weight: number): string {
  const from = colord(a).toRgb()
  const to = colord(b).toRgb()
  const w = Math.min(1, Math.max(0, weight))
  return colord({
    r: from.r + (to.r - from.r) * w,
    g: from.g + (to.g - from.g) * w,
    b: from.b + (to.b - from.b) * w,
  }).toHex()
}

/**
 * 估算当前背景「最亮区域」的实际背景亮度（HSL L，0–100）。
 * - 平面：真实底色（平面 2 含 lighten 0.02）
 * - 渐变：右下端按预设 accentEnd + glow 混色后的颜色
 * - 模糊：按封面平均亮度 × 预设 brightness，再叠深色遮罩平均 alpha 与 base tint
 *   无封面 / 采样不可用时按 MainBackground 同一套保留渐变兜底背景估算
 */
export function estimateBackgroundLightness(input: BackgroundToneInput): number | null {
  const base = input.base && colord(input.base).isValid() ? input.base : NO_COVER_BACKGROUND_BASE
  const accent =
    input.accent && colord(input.accent).isValid() ? input.accent : NO_COVER_BACKGROUND_ACCENT
  const kind = getMainBackgroundKind(input.mode)

  if (kind === 'plane') {
    const plane = buildPlaneBackgroundColor(accent, base, input.mode) ?? base
    return colord(plane).toHsl().l
  }

  if (kind === 'gradient') {
    const preset = GRADIENT_PRESETS[input.mode as GradientBackgroundMode]
    if (!preset) return null
    const sample = mixSrgb(base, accent, (preset.accentEnd + preset.glow) / 100)
    return colord(sample).toHsl().l
  }

  if (kind === 'glass') {
    // 整屏透光背景叠了较深的罩层，按专辑底色少量混入强调色估算最亮区域
    const sample = mixSrgb(base, accent, 0.12)
    return colord(sample).toHsl().l
  }

  const preset = getBlurPreset(input.mode)
  if (!preset) return null
  const luma = input.coverLuma
  if (typeof luma === 'number' && Number.isFinite(luma)) {
    const sharp = Math.min(100, Math.max(0, luma)) * preset.brightness
    const overlayAlpha = (preset.overlayTop + preset.overlayBottom) / 2
    const overlaid = sharp * (1 - overlayAlpha) + OVERLAY_DARK_LIGHTNESS * overlayAlpha
    const baseLightness = colord(base).toHsl().l
    return overlaid * (1 - preset.tint / 100) + baseLightness * (preset.tint / 100)
  }
  const fallback = GRADIENT_PRESETS.gradient
  const sample = mixSrgb(base, accent, (fallback.accentEnd + fallback.glow) / 100)
  return colord(sample).toHsl().l
}

/** 依据当前背景与真实表面亮度给整屏主题选择灰度文字的提亮档位 */
export function getBackgroundTone(input: BackgroundToneInput): BackgroundTone {
  const lightness = estimateBackgroundLightness(input)
  if (lightness === null) return 'dark'
  if (lightness >= TONE_BRIGHT_LIGHTNESS) return 'bright'
  if (lightness >= TONE_MID_LIGHTNESS) return 'mid'
  return 'dark'
}
