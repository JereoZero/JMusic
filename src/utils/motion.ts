/**
 * 全局「重力」缓动常量：只配合 transform / opacity 使用（合成器动画，不触发布局）。
 *
 * - GRAVITY_EASE：落体减速，快起慢停，用于入场 / 展开
 * - GRAVITY_IN_EASE：加速下坠，用于退场 / 收起
 * - GRAVITY_SNAP_EASE：轻微回弹，像落到地面弹一下，用于按压 / 卡片悬停
 */
export const GRAVITY_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1]
export const GRAVITY_IN_EASE: [number, number, number, number] = [0.5, 0, 0.75, 0.4]
export const GRAVITY_SNAP_EASE: [number, number, number, number] = [0.34, 1.32, 0.64, 1]

/** 弹层 / 对话框入场：从下方轻微落下并落定 */
export const PANEL_ENTER = {
  initial: { opacity: 0, scale: 0.94, y: 14 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.96, y: 8, transition: { duration: 0.18, ease: GRAVITY_IN_EASE } },
  transition: { duration: 0.36, ease: GRAVITY_EASE },
}
