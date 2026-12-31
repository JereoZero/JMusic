// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { HORIZONTAL_VIEW_ENTER_MOTION } from '../viewEnterMotion'

describe('viewEnterMotion', () => {
  it('横向参数只保留给二级详情面板进入，顶层切页不再使用整页入场动画', () => {
    expect(HORIZONTAL_VIEW_ENTER_MOTION).toEqual({
      distanceX: 18,
      distanceY: 0,
      scaleFrom: 0.995,
      opacityFrom: 0,
      durationMs: 300,
      easing: 'cubic-bezier(0.27, 1, 0.45, 1)',
    })
  })
})
