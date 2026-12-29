import { describe, expect, it } from 'vitest'
import { DETAIL_SWAP_MOTION, resolveDetailPanelFrames } from '../detailEntryMotion'

describe('detailEntryMotion', () => {
  it('详情切换面板定稿为沿连线推入 26px / 300ms 的快收参数，封面 360ms 落位', () => {
    expect(DETAIL_SWAP_MOTION.panel).toMatchObject({
      distance: 26,
      scaleFrom: 0.992,
      opacityFrom: 0,
      durationMs: 300,
      easing: 'cubic-bezier(0.27, 1, 0.45, 1)',
    })
    expect(DETAIL_SWAP_MOTION.cover).toMatchObject({
      durationMs: 360,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    })
  })

  it('面板沿点击点 → 封面中心连线方向入场，而不是固定上下左右', () => {
    // 从左下方点击 → 右上方封面：起始位置在左下，沿连线向右上回正
    const diagonal = resolveDetailPanelFrames({ x: 30, y: -40 })
    expect(diagonal[0].transform).toBe('translate3d(-15.6px, 20.8px, 0) scale(0.992)')

    // 从右侧点击 → 左侧封面：起始位置在右侧，沿连线向左回正
    const leftward = resolveDetailPanelFrames({ x: -50, y: 0 })
    expect(leftward[0].transform).toBe('translate3d(26px, 0px, 0) scale(0.992)')
    expect(leftward[1]).toMatchObject({
      opacity: 1,
      transform: 'translate3d(0px, 0px, 0px) scale(1)',
    })
  })

  it('无连线方向时回退为从左侧推入', () => {
    const frames = resolveDetailPanelFrames()
    expect(frames[0].transform).toBe('translate3d(-26px, 0px, 0) scale(0.992)')
  })
})
