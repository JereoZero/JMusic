import { getMainBackgroundKind, type MainBackgroundMode } from './mainBackground'

/** 原生材质激活时根节点覆盖的半透明暗色遮罩（让 NSVisualEffectView 透出同时保证文字对比度） */
export const NATIVE_MATERIAL_ROOT_SCRIM = 'rgba(8, 10, 14, 0.5)'

export interface NativeMaterialInputs {
  isMacOS: boolean
  developerMode: boolean
  /** 开发者模式隐藏功能开关「macOS 原生材质」 */
  hiddenFeatureEnabled: boolean
  mode: MainBackgroundMode
}

/**
 * 是否启用 macOS 原生材质：
 * - 仅 macOS；
 * - 仅开发者模式开启时启用（开发者模式关闭即回退旧 CSS 材质）；
 * - 隐藏功能开关默认开启；
 * - 仅渐变 / 模糊主题生效，平面主题保持原纯色平面背景。
 */
export function shouldUseNativeMaterial({
  isMacOS,
  developerMode,
  hiddenFeatureEnabled,
  mode,
}: NativeMaterialInputs): boolean {
  if (!isMacOS || !developerMode || !hiddenFeatureEnabled) return false
  return getMainBackgroundKind(mode) !== 'plane'
}
