// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { GRID_NEIGHBOR_MOTION, computeGridNeighborStrength } from '../gridNeighborHover'

describe('gridNeighborHover', () => {
  it('第 6 档定稿参数保持单卡主导、邻卡轻跟、对角不参与', () => {
    expect(GRID_NEIGHBOR_MOTION).toEqual({
      peakScale: 1.07,
      radius: 1.5,
      liftPx: 4,
      brightness: 0.055,
    })

    const coverWidth = 160
    const pitch = 176
    const strengthAt = (distance: number) =>
      computeGridNeighborStrength(distance, coverWidth, GRID_NEIGHBOR_MOTION.radius)

    const centerStrength = strengthAt(0)
    const adjacentStrength = strengthAt(pitch)
    const diagonalStrength = strengthAt(Math.hypot(pitch, pitch))
    const scaleAt = (strength: number) => 1 + (GRID_NEIGHBOR_MOTION.peakScale - 1) * strength

    expect(scaleAt(centerStrength)).toBeCloseTo(1.07, 5)
    expect(scaleAt(adjacentStrength)).toBeCloseTo(1.0123, 3)
    expect(scaleAt(adjacentStrength)).toBeGreaterThan(1)
    expect(adjacentStrength).toBeLessThan(0.2)
    expect(diagonalStrength).toBe(0)
  })

  it('smoothstep 中心平缓、边缘归零，超出联动半径后不再响应', () => {
    const strength = (distance: number) =>
      computeGridNeighborStrength(distance, 200, GRID_NEIGHBOR_MOTION.radius)

    expect(strength(0)).toBe(1)
    expect(strength(50)).toBeGreaterThan(0.5)
    expect(strength(150)).toBeCloseTo(0.5, 5)
    expect(strength(299.7)).toBe(0)
    expect(strength(300)).toBe(0)
    expect(strength(500)).toBe(0)
    expect(computeGridNeighborStrength(0, 0, 1.5)).toBe(0)
    expect(computeGridNeighborStrength(0, 200, 0)).toBe(0)
  })
})
