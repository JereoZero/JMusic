/**
 * 渲染效果诊断：五类可独立开关的视觉效果，用于在开发者模式下逐项定位
 * CPU / GPU / 内存 / 能耗 / 掉帧归因。
 *
 * 约定：所有效果默认开启（`true`），默认状态下不挂任何会改变视觉的诊断标记，
 * 正式体验与改动前完全一致；关闭某一项只是让独立样式层把对应效果降级为无，
 * 不删除功能本身。
 */

export type EffectDiagnosticId =
  | 'backdropGlass'
  | 'coverBlur'
  | 'shadowGlow'
  | 'animation'
  | 'hoverGlass'

export interface EffectDiagnosticOption {
  id: EffectDiagnosticId
  label: string
  description: string
  /** 关闭该项时写到 <html> 上的 data-* 属性（开启时移除，保持中性） */
  dataAttr: string
}

export const EFFECT_DIAGNOSTIC_OPTIONS: readonly EffectDiagnosticOption[] = [
  {
    id: 'backdropGlass',
    label: '毛玻璃（backdrop-filter）',
    description: '侧栏 / 底栏 / 卡片 / 弹窗 / 歌词玻璃的背景模糊与饱和叠加',
    dataAttr: 'data-effect-backdrop-glass',
  },
  {
    id: 'coverBlur',
    label: '封面模糊 / 动态背景',
    description: '整屏放大模糊封面、动态背景层及其装饰滤镜',
    dataAttr: 'data-effect-cover-blur',
  },
  {
    id: 'shadowGlow',
    label: '阴影 / 光效 / 滤镜',
    description: '投影、高光渐变、发光环与装饰性 filter',
    dataAttr: 'data-effect-shadow-glow',
  },
  {
    id: 'animation',
    label: '动画 / 过渡',
    description: '入场动画、均衡器 / 骨架屏 / 脉冲等循环动画与过渡',
    dataAttr: 'data-effect-animation',
  },
  {
    id: 'hoverGlass',
    label: '悬停玻璃',
    description: '按钮悬停状态层、悬停背景模糊与悬停放大 / 光环',
    dataAttr: 'data-effect-hover-glass',
  },
]

export type EffectDiagnosticsState = Record<EffectDiagnosticId, boolean>

/** 默认全部开启：与改动前的正式体验保持一致 */
export const DEFAULT_EFFECT_DIAGNOSTICS: EffectDiagnosticsState = {
  backdropGlass: true,
  coverBlur: true,
  shadowGlow: true,
  animation: true,
  hoverGlass: true,
}

export const EFFECT_DIAGNOSTIC_IDS: readonly EffectDiagnosticId[] = EFFECT_DIAGNOSTIC_OPTIONS.map(
  (option) => option.id
)

export function isValidEffectDiagnosticId(value: unknown): value is EffectDiagnosticId {
  return typeof value === 'string' && (EFFECT_DIAGNOSTIC_IDS as string[]).includes(value)
}

/**
 * 持久化值归一化：缺省项补默认（开启），非法值丢弃。
 * 保证旧版本 / 脏数据不会在默认状态下把视觉效果悄悄降级。
 */
export function normalizeEffectDiagnostics(value: unknown): EffectDiagnosticsState {
  const source = (value ?? {}) as Record<string, unknown>
  const result: EffectDiagnosticsState = { ...DEFAULT_EFFECT_DIAGNOSTICS }
  for (const id of EFFECT_DIAGNOSTIC_IDS) {
    const saved = source[id]
    if (typeof saved === 'boolean') result[id] = saved
  }
  return result
}

/**
 * 开发者模式关闭时诊断一律失效：即使本地保存了关闭项，也不向下游 CSS 生效，
 * 界面恢复默认观感。返回值中每项都表示「当前是否启用该效果」。
 */
export function getActiveEffectDiagnostics(
  developerMode: boolean,
  effects: EffectDiagnosticsState
): EffectDiagnosticsState {
  if (!developerMode) return { ...DEFAULT_EFFECT_DIAGNOSTICS }
  return { ...effects }
}

export function areAllEffectsEnabled(effects: EffectDiagnosticsState): boolean {
  return EFFECT_DIAGNOSTIC_IDS.every((id) => effects[id])
}

export function areAllEffectsDisabled(effects: EffectDiagnosticsState): boolean {
  return EFFECT_DIAGNOSTIC_IDS.every((id) => !effects[id])
}
