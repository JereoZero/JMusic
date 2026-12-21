import { describe, it, expect } from 'vitest'
import { computeMiniResizeFrame } from '../miniWindowResize'

describe('computeMiniResizeFrame', () => {
  it('东/南边拖动时固定左上角，窗口原点不移动', () => {
    expect(
      computeMiniResizeFrame({ handle: 'e', startSide: 320, dx: 40, dy: 99, minSide: 240 })
    ).toEqual({
      side: 360,
      offsetX: 0,
      offsetY: 0,
    })
    expect(
      computeMiniResizeFrame({ handle: 's', startSide: 320, dx: 99, dy: -30, minSide: 240 })
    ).toEqual({
      side: 290,
      offsetX: 0,
      offsetY: 0,
    })
  })

  it('西/北边拖动时反向移动窗口原点，保持对边固定', () => {
    expect(
      computeMiniResizeFrame({ handle: 'w', startSide: 320, dx: -40, dy: 0, minSide: 240 })
    ).toEqual({
      side: 360,
      offsetX: -40,
      offsetY: 0,
    })
    expect(
      computeMiniResizeFrame({ handle: 'n', startSide: 320, dx: 0, dy: -20, minSide: 240 })
    ).toEqual({
      side: 340,
      offsetX: 0,
      offsetY: -20,
    })
  })

  it('四角拖动始终输出正方形，并按受影响方向移动原点', () => {
    expect(
      computeMiniResizeFrame({ handle: 'se', startSide: 320, dx: 50, dy: 10, minSide: 240 })
    ).toEqual({
      side: 370,
      offsetX: 0,
      offsetY: 0,
    })
    expect(
      computeMiniResizeFrame({ handle: 'sw', startSide: 320, dx: -30, dy: 5, minSide: 240 })
    ).toEqual({
      side: 350,
      offsetX: -30,
      offsetY: 0,
    })
    expect(
      computeMiniResizeFrame({ handle: 'ne', startSide: 320, dx: 20, dy: -45, minSide: 240 })
    ).toEqual({
      side: 365,
      offsetX: 0,
      offsetY: -45,
    })
    expect(
      computeMiniResizeFrame({ handle: 'nw', startSide: 320, dx: -25, dy: -25, minSide: 240 })
    ).toEqual({
      side: 345,
      offsetX: -25,
      offsetY: -25,
    })
  })

  it('缩小触底最小值时原点只回移实际生效的距离，非法位移回退初始边长', () => {
    // 从左上角向右下拖是缩小；触底 240 后原点只回移实际生效的 10px，不随指针漂移 80px
    expect(
      computeMiniResizeFrame({ handle: 'nw', startSide: 250, dx: 80, dy: 80, minSide: 240 })
    ).toEqual({
      side: 240,
      offsetX: 10,
      offsetY: 10,
    })
    expect(
      computeMiniResizeFrame({
        handle: 'se',
        startSide: 300,
        dx: Number.NaN,
        dy: Number.NaN,
        minSide: 240,
      })
    ).toEqual({ side: 300, offsetX: 0, offsetY: 0 })
  })

  it('支持最大边长限制：放大到上限后不再增长，偏移按实际生效边长计算', () => {
    expect(
      computeMiniResizeFrame({
        handle: 'se',
        startSide: 960,
        dx: 200,
        dy: 0,
        minSide: 240,
        maxSide: 1000,
      })
    ).toEqual({ side: 1000, offsetX: 0, offsetY: 0 })
    expect(
      computeMiniResizeFrame({
        handle: 'nw',
        startSide: 960,
        dx: -200,
        dy: -200,
        minSide: 240,
        maxSide: 1000,
      })
    ).toEqual({ side: 1000, offsetX: -40, offsetY: -40 })
    expect(
      computeMiniResizeFrame({
        handle: 'e',
        startSide: 1000,
        dx: 120,
        dy: 0,
        minSide: 240,
        maxSide: 1000,
      })
    ).toEqual({ side: 1000, offsetX: 0, offsetY: 0 })
  })
})
