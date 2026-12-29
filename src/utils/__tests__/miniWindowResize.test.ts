import { describe, it, expect } from 'vitest'
import { computeMiniResizeFrame, setMiniResizeCursor } from '../miniWindowResize'

describe('computeMiniResizeFrame', () => {
  it('右下角拖动固定左上角，按主轴位移输出正方形边长', () => {
    expect(computeMiniResizeFrame({ startSide: 320, dx: 50, dy: 10, minSide: 240 })).toEqual({
      side: 370,
    })
    expect(computeMiniResizeFrame({ startSide: 320, dx: 10, dy: 30, minSide: 240 })).toEqual({
      side: 350,
    })
    expect(computeMiniResizeFrame({ startSide: 320, dx: -40, dy: 8, minSide: 240 })).toEqual({
      side: 280,
    })
    expect(computeMiniResizeFrame({ startSide: 320, dx: -12, dy: -45, minSide: 240 })).toEqual({
      side: 275,
    })
  })

  it('缩小触底最小值后不再继续缩小，非法位移回退初始边长', () => {
    expect(computeMiniResizeFrame({ startSide: 250, dx: -80, dy: -80, minSide: 240 })).toEqual({
      side: 240,
    })
    expect(
      computeMiniResizeFrame({
        startSide: 300,
        dx: Number.NaN,
        dy: Number.NaN,
        minSide: 240,
      })
    ).toEqual({ side: 300 })
  })

  it('支持最大边长限制：放大到上限后不再增长', () => {
    expect(
      computeMiniResizeFrame({
        startSide: 960,
        dx: 200,
        dy: 0,
        minSide: 240,
        maxSide: 1000,
      })
    ).toEqual({ side: 1000 })
    expect(
      computeMiniResizeFrame({
        startSide: 1000,
        dx: 120,
        dy: 0,
        minSide: 240,
        maxSide: 1000,
      })
    ).toEqual({ side: 1000 })
  })
})

describe('setMiniResizeCursor', () => {
  it('只在拖拽期间写入右下角斜向光标标记', () => {
    setMiniResizeCursor(true)
    expect(document.documentElement.dataset.miniResizeCursor).toBe('se')
    setMiniResizeCursor(false)
    expect(document.documentElement.dataset.miniResizeCursor).toBeUndefined()
  })
})
