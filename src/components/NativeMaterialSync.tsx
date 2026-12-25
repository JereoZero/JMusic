import { useEffect } from 'react'
import { invokeRaw } from '../api/core'
import { isMacOS } from '../utils/platform'

/** 挂在 <html> 上的原生材质激活标记，供 background-theme.css 调整壳层透明度 */
export const NATIVE_MATERIAL_ROOT_ATTR = 'data-native-material'

/**
 * 同步开发者模式「macOS 原生材质」开关：
 * - `enabled` 为 true（macOS + 开发者模式 + 开关开启 + 非平面主题 + 非 mini）：
 *   写入根属性并通知 Rust 在主窗口 WebView 后层安装 NSVisualEffectView；
 * - 否则移除根属性并通知 Rust 移除原生视图，回退原有 CSS 主题背景。
 */
export default function NativeMaterialSync({
  enabled,
  onFailure,
}: {
  enabled: boolean
  /** Rust 安装失败时通知上层完整回退 CSS 背景 */
  onFailure?: () => void
}) {
  useEffect(() => {
    if (!isMacOS) return
    const root = document.documentElement
    const active = enabled
    if (active) root.setAttribute(NATIVE_MATERIAL_ROOT_ATTR, 'on')
    else root.removeAttribute(NATIVE_MATERIAL_ROOT_ATTR)

    let cancelled = false
    invokeRaw<boolean>('set_native_material', { enabled: active }).catch((err) => {
      console.warn('[native-material] 切换 macOS 原生材质失败，回退 CSS 主题背景', err)
      if (!cancelled && active) {
        root.removeAttribute(NATIVE_MATERIAL_ROOT_ATTR)
        onFailure?.()
      }
    })

    return () => {
      cancelled = true
      if (active) root.removeAttribute(NATIVE_MATERIAL_ROOT_ATTR)
    }
  }, [enabled, onFailure])

  return null
}
