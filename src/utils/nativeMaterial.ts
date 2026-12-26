import { getMainBackgroundKind, type MainBackgroundMode } from './mainBackground'

/** 原生材质激活时根节点覆盖的半透明暗色遮罩（让 NSVisualEffectView 透出同时保证文字对比度） */
export const NATIVE_MATERIAL_ROOT_SCRIM = 'rgba(8, 10, 14, 0.5)'

export interface NativeMaterialInputs {
  isMacOS: boolean
  /** 隐藏功能开关「macOS 原生材质」（默认开启；与开发者模式无关） */
  hiddenFeatureEnabled: boolean
  mode: MainBackgroundMode
}

/**
 * 是否启用系统原生背景材质：
 * - 仅 macOS 使用现有的 NSVisualEffectView；
 * - 仅当整屏主题选择「Mac 液态玻璃（开发中）」时启用（主题本身控制整屏背景）；
 * - 隐藏功能子开关独立生效，不依赖 developerMode；关闭开发者模式不会回退材质；
 * - Windows 不使用系统原生材质命令，改走 Win11 风格 CSS 背景层。
 */
export function shouldUseNativeMaterial({
  isMacOS,
  hiddenFeatureEnabled,
  mode,
}: NativeMaterialInputs): boolean {
  return isMacOS && hiddenFeatureEnabled && getMainBackgroundKind(mode) === 'glass'
}
