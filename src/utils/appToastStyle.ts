import type { CSSProperties } from 'react'

/**
 * 标准版 / Pro 右下角提示：只做细长外形，保留原有背景、边框、圆角、字号与阴影。
 * Sonner 默认上下左右 padding 为 16px，这里只收窄垂直内边距、保持水平内边距不变。
 */
export const APP_TOAST_STYLE: CSSProperties = {
  // 右键空白区 / 操作提示：保留一点专辑主题色倾向，但整体压暗一大档
  background: 'color-mix(in srgb, var(--theme-surface-2, #17171b) 34%, #050506)',
  color: '#fff',
  border: '1px solid rgba(255, 255, 255, 0.18)',
  borderRadius: '16px',
  fontSize: '13px',
  padding: '7px 16px',
  boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 16px 40px -14px rgba(0, 0, 0, 0.65)',
}
