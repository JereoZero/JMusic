export interface GridNeighborMotion {
  /** 峰值放大倍率（指针位于卡片中心时） */
  peakScale: number
  /** 联动半径：以封面边长为单位，从卡片中心向外衰减到 0 */
  radius: number
  /** 峰值向上抬升像素 */
  liftPx: number
  /** 峰值亮度提升（0 表示不调整） */
  brightness: number
}

/**
 * 网格卡片近邻 hover 的定稿参数（预览第 3 批第 6 档）。
 * 中心卡片明确抬起，左右紧邻仅轻微跟随，斜对角不参与，不做 Dock 式大范围联动。
 */
export const GRID_NEIGHBOR_MOTION: Readonly<GridNeighborMotion> = {
  peakScale: 1.07,
  radius: 1.5,
  liftPx: 4,
  brightness: 0.055,
}

/**
 * 按指针到卡片中心的距离计算 0..1 的联动强度。
 * reach 为 `封面边长 * radius`；距离达到 reach 后返回 0，smoothstep 让中心附近变化更柔和。
 */
export function computeGridNeighborStrength(
  distance: number,
  extent: number,
  radius: number
): number {
  const reach = Math.max(0, extent) * radius
  if (reach <= 0 || distance >= reach) return 0
  const raw = Math.max(0, 1 - Math.max(0, distance) / reach)
  const strength = raw * raw * (3 - 2 * raw)
  return strength <= 0.001 ? 0 : strength
}
