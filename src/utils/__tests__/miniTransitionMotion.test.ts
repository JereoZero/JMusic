import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MINI_EXIT_MOTION,
  MINI_EXIT_ORIGIN_INSET,
  computeMiniExitMotion,
  readMotionRect,
} from '../miniTransitionMotion'

const main = { x: 200, y: 100, width: 1000, height: 700 }

describe('computeMiniExitMotion', () => {
  it('Mini 与主窗同心时回落到居中 + 上浮 8px', () => {
    const result = computeMiniExitMotion({
      mini: { x: 560, y: 310, width: 280, height: 280 },
      main,
      yAxis: 'down',
    })
    expect(result).toEqual(DEFAULT_MINI_EXIT_MOTION)
  })

  it('Mini 在左上角时主界面从左上方向展开并向左上轻移（y 向下坐标）', () => {
    const result = computeMiniExitMotion({
      mini: { x: 0, y: 0, width: 280, height: 280 },
      main,
      yAxis: 'down',
    })
    expect(result.originX).toBeLessThan(0.2)
    expect(result.originY).toBeLessThan(0.2)
    expect(result.shiftX).toBeLessThan(0)
    expect(result.shiftY).toBeLessThan(0)
    expect(Math.hypot(result.shiftX, result.shiftY)).toBeCloseTo(8, 1)
  })

  it('Mini 在右下角时主界面从右下方向展开并向右下轻移', () => {
    const result = computeMiniExitMotion({
      mini: { x: 1100, y: 720, width: 280, height: 280 },
      main,
      yAxis: 'down',
    })
    expect(result.originX).toBeGreaterThan(0.9)
    expect(result.originY).toBeGreaterThan(0.9)
    expect(result.shiftX).toBeGreaterThan(0)
    expect(result.shiftY).toBeGreaterThan(0)
  })

  it('Mini 完全在主窗外时锚点钳制在安全内缩范围内', () => {
    const result = computeMiniExitMotion({
      mini: { x: -400, y: -300, width: 280, height: 280 },
      main,
      yAxis: 'down',
    })
    expect(result.originX).toBeCloseTo(MINI_EXIT_ORIGIN_INSET, 3)
    expect(result.originY).toBeCloseTo(MINI_EXIT_ORIGIN_INSET, 3)
  })

  it('Cocoa y 向上坐标与等价 y 向下坐标得到完全一致的结果', () => {
    const screenHeight = 900
    // Cocoa: 主窗 y=100 (底边) + h=700 => 顶边 800；Mini 中心 (200, 720)
    const cocoa = computeMiniExitMotion({
      mini: { x: 60, y: 580, width: 280, height: 280 },
      main: { x: 200, y: 100, width: 1000, height: 700 },
      yAxis: 'up',
    })
    // 等价 y 向下：主窗 y=100；Mini 中心 yDown = 900 - 720 = 180 => top = 40
    const tauri = computeMiniExitMotion({
      mini: { x: 60, y: 40, width: 280, height: 280 },
      main: { x: 200, y: 100, width: 1000, height: 700 },
      yAxis: 'down',
    })
    expect(cocoa).toEqual(tauri)
    expect(screenHeight).toBe(900)
  })

  it('几何无效时返回安全默认值', () => {
    expect(computeMiniExitMotion({ mini: null, main })).toEqual(DEFAULT_MINI_EXIT_MOTION)
    expect(computeMiniExitMotion({ mini: { x: 0, y: 0, width: 0, height: 10 }, main })).toEqual(
      DEFAULT_MINI_EXIT_MOTION
    )
  })

  it('readMotionRect 拒绝缺字段与非有限值', () => {
    expect(readMotionRect({ x: 1, y: 2, width: 3, height: 4 })).toEqual({
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    })
    expect(readMotionRect({ x: 1, y: 2, width: '3', height: 4 })).toBeNull()
    expect(readMotionRect({ x: Number.NaN, y: 2, width: 3, height: 4 })).toBeNull()
    expect(readMotionRect(null)).toBeNull()
  })
})
