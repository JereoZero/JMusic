import { describe, it, expect, vi, afterEach } from 'vitest'
import { animateElasticScroll } from '../elasticScroll'

function makeScroller() {
  const el = document.createElement('div')
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 300 })
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 3000 })
  el.scrollTop = 0
  return el
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('animateElasticScroll', () => {
  it('无布局尺寸时直接落位并同步回调', () => {
    const el = makeScroller()
    // 无布局尺寸环境（测试 DOM / 隐藏元素）直接写入
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 0 })
    const onDone = vi.fn()
    animateElasticScroll(el, 420, { preset: 'rail', onDone })
    expect(el.scrollTop).toBe(420)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('用户滚轮中断动画：不吸附目标，触发 onCancel 而不是 onDone', () => {
    const el = makeScroller()
    const onDone = vi.fn()
    const onCancel = vi.fn()
    animateElasticScroll(el, 1200, { preset: 'rail', onDone, onCancel })
    el.dispatchEvent(new Event('wheel'))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('连续定位同一元素会取消上一段动画', () => {
    const el = makeScroller()
    const firstCancel = vi.fn()
    const firstDone = vi.fn()
    animateElasticScroll(el, 800, { preset: 'rail', onDone: firstDone })
    // 第二次定位开始前会清掉第一个 active，旧动画不能再回调
    const stop = animateElasticScroll(el, 1600, { preset: 'rail', onDone: firstCancel })
    expect(firstDone).not.toHaveBeenCalled()
    expect(firstCancel).not.toHaveBeenCalled()
    stop()
  })
})
