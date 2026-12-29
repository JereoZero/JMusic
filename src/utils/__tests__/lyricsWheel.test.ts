import { describe, it, expect, vi } from 'vitest'
import {
  accumulateWheelOffset,
  createWheelScrollScheduler,
  computeManualOffsetLimits,
  applyWheelWithRubberBand,
  getOverscrollReboundTarget,
  RUBBER_BAND_MAX_PX,
  RUBBER_BAND_RETURN_PRIORITY,
  LYRICS_WHEEL_RESUME_DELAY_MS,
  LYRICS_WHEEL_INERTIA,
  accumulateLyricsWheelInertia,
  createLyricsWheelInertiaState,
  stepLyricsWheelInertia,
} from '../lyricsWheel'

describe('lyricsWheel accumulateWheelOffset', () => {
  it('滚轮向下减小偏移、向上增大偏移，方向与既有行为一致', () => {
    expect(accumulateWheelOffset(0, 40)).toBe(-40)
    expect(accumulateWheelOffset(-40, 40)).toBe(-80)
    expect(accumulateWheelOffset(-80, -30)).toBe(-50)
  })
})

describe('lyricsWheel createWheelScrollScheduler', () => {
  function makeFakes() {
    const applyFrame = vi.fn()
    const onResumeFollow = vi.fn()
    let frameCb: (() => void) | null = null
    let timerCb: (() => void) | null = null
    let timerId = 0
    let activeTimer: number | null = null
    const clearedTimers = new Set<number>()

    const scheduler = createWheelScrollScheduler({
      applyFrame,
      onResumeFollow,
      scheduleFrame: (cb) => {
        frameCb = cb
        return 1
      },
      cancelFrame: () => {
        frameCb = null
      },
      setTimeout: (cb) => {
        timerCb = cb
        timerId += 1
        activeTimer = timerId
        return timerId as unknown as ReturnType<typeof setTimeout>
      },
      clearTimeout: (t) => {
        if (t) {
          clearedTimers.add(t as number)
          if (t === activeTimer) {
            activeTimer = null
            timerCb = null
          }
        }
      },
    })

    return {
      scheduler,
      applyFrame,
      onResumeFollow,
      flushFrame: () => {
        const cb = frameCb
        frameCb = null
        cb?.()
      },
      fireTimer: () => {
        if (activeTimer === null) return
        const cb = timerCb
        timerCb = null
        activeTimer = null
        cb?.()
      },
      pendingFrame: () => frameCb !== null,
      clearedTimers,
    }
  }

  it('同一帧内多次 requestFrame 只排一次写入', () => {
    const f = makeFakes()
    f.scheduler.requestFrame()
    f.scheduler.requestFrame()
    f.scheduler.requestFrame()
    expect(f.pendingFrame()).toBe(true)
    f.flushFrame()
    expect(f.applyFrame).toHaveBeenCalledTimes(1)
  })

  it('帧写入结束后再次 requestFrame 会重新排帧', () => {
    const f = makeFakes()
    f.scheduler.requestFrame()
    f.flushFrame()
    f.scheduler.requestFrame()
    f.flushFrame()
    expect(f.applyFrame).toHaveBeenCalledTimes(2)
  })

  it('scheduleResume 刷新防抖：旧定时器被清理，延迟结束只恢复一次跟随', () => {
    const f = makeFakes()
    f.scheduler.scheduleResume()
    f.scheduler.scheduleResume()
    f.fireTimer()
    expect(f.onResumeFollow).toHaveBeenCalledTimes(1)
    // 旧定时器应被清理（第二次 scheduleResume 清掉第一次的 timer id）
    expect(f.clearedTimers.size).toBeGreaterThan(0)
  })

  it('cancel 取消未执行的帧与恢复定时器，回调均不触发', () => {
    const f = makeFakes()
    f.scheduler.requestFrame()
    f.scheduler.scheduleResume()
    f.scheduler.cancel()
    expect(f.pendingFrame()).toBe(false)
    f.flushFrame()
    f.fireTimer()
    expect(f.applyFrame).not.toHaveBeenCalled()
    expect(f.onResumeFollow).not.toHaveBeenCalled()
  })

  it('dispose 与 cancel 行为一致', () => {
    const f = makeFakes()
    f.scheduler.requestFrame()
    f.scheduler.scheduleResume()
    f.scheduler.dispose()
    f.flushFrame()
    f.fireTimer()
    expect(f.applyFrame).not.toHaveBeenCalled()
    expect(f.onResumeFollow).not.toHaveBeenCalled()
  })

  it('默认恢复延迟常量与组件既有 6s 行为一致', () => {
    expect(LYRICS_WHEEL_RESUME_DELAY_MS).toBe(6000)
  })
})

describe('lyricsWheel computeManualOffsetLimits', () => {
  it('长内容：首行到顶 / 末行到底两个边界，归一为 min/max', () => {
    // H=600, C=1000, a=222：topEdge=-222, bottomEdge=600-222-1000=-622
    expect(
      computeManualOffsetLimits({ autoOffset: 222, containerHeight: 600, contentHeight: 1000 })
    ).toEqual({
      min: -622,
      max: -222,
    })
  })

  it('短内容居中：上下边界对称', () => {
    // H=600, C=200, a=200（居中）：topEdge=-200, bottomEdge=600-200-200=200
    expect(
      computeManualOffsetLimits({ autoOffset: 200, containerHeight: 600, contentHeight: 200 })
    ).toEqual({
      min: -200,
      max: 200,
    })
  })

  it('autoOffset 为负时边界仍按语义推导', () => {
    // a=-80, H=600, C=1000：topEdge=80, bottomEdge=600+80-1000=-320
    expect(
      computeManualOffsetLimits({ autoOffset: -80, containerHeight: 600, contentHeight: 1000 })
    ).toEqual({
      min: -320,
      max: 80,
    })
  })

  it('容器 / 内容尺寸缺失时区间退化为点，不产生越界', () => {
    expect(
      computeManualOffsetLimits({ autoOffset: 0, containerHeight: 0, contentHeight: 0 })
    ).toEqual({
      min: 0,
      max: 0,
    })
    expect(
      computeManualOffsetLimits({ autoOffset: 50, containerHeight: 0, contentHeight: 0 })
    ).toEqual({
      min: -50,
      max: -50,
    })
  })
})

describe('lyricsWheel applyWheelWithRubberBand 边界内累计', () => {
  const limits = { min: -100, max: 100 }

  it('边界内累计结果与旧 accumulateWheelOffset 行为一致', () => {
    expect(applyWheelWithRubberBand(0, 40, limits)).toEqual({ offset: -40, overscroll: 'none' })
    expect(applyWheelWithRubberBand(-40, -30, limits)).toEqual({ offset: -10, overscroll: 'none' })
    expect(accumulateWheelOffset(0, 40)).toBe(-40)
    expect(accumulateWheelOffset(-40, -30)).toBe(-10)
  })

  it('边界内正向 / 负向增量方向正确', () => {
    expect(applyWheelWithRubberBand(10, -25, limits).offset).toBe(35)
    expect(applyWheelWithRubberBand(-10, 25, limits).offset).toBe(-35)
  })
})

describe('lyricsWheel applyWheelWithRubberBand 越界阻尼', () => {
  const limits = { min: -100, max: 100 }

  it('越过末行边界：增量渐近递减，拉伸量有上限且不越过上界', () => {
    let res = applyWheelWithRubberBand(100, -100, limits)
    expect(res.overscroll).toBe('bottom')
    const out1 = res.offset - 100
    res = applyWheelWithRubberBand(res.offset, -100, limits)
    const out2 = res.offset - 100
    expect(out2).toBeGreaterThan(out1)
    // 第二次增量小于第一次（渐近饱和）
    expect(out2 - out1).toBeLessThan(out1)
    expect(out2).toBeLessThan(RUBBER_BAND_MAX_PX)
    for (let i = 0; i < 20; i++) {
      res = applyWheelWithRubberBand(res.offset, -100, limits)
    }
    expect(res.overscroll).toBe('bottom')
    expect(res.offset - 100).toBeLessThan(RUBBER_BAND_MAX_PX)
  })

  it('越过首行边界：方向对称，同样渐近饱和', () => {
    let res = applyWheelWithRubberBand(-100, 100, limits)
    expect(res.overscroll).toBe('top')
    const out1 = -100 - res.offset
    res = applyWheelWithRubberBand(res.offset, 100, limits)
    const out2 = -100 - res.offset
    expect(out2).toBeGreaterThan(out1)
    expect(out2 - out1).toBeLessThan(out1)
    expect(out2).toBeLessThan(RUBBER_BAND_MAX_PX)
  })

  it('从边界内跨边界：越界部分走阻尼，未越界部分正常累计', () => {
    // offset=90, d=100 → 越过 max 100 的余量 90 被阻尼
    const res = applyWheelWithRubberBand(90, -100, limits)
    expect(res.overscroll).toBe('bottom')
    expect(res.offset).toBeGreaterThan(100)
    expect(res.offset).toBeLessThan(100 + RUBBER_BAND_MAX_PX)
  })
})

describe('lyricsWheel applyWheelWithRubberBand 回拉优先', () => {
  const limits = { min: -100, max: 100 }

  it('底部越界反向回拉：先按优先比例收回越界量，未收完仍标记越界', () => {
    // 越界 50，回拉 back=20 → 优先收回 20*1.5=30，仍越界 20
    const res = applyWheelWithRubberBand(150, 20, limits)
    expect(res.overscroll).toBe('bottom')
    expect(res.offset).toBeCloseTo(120)
  })

  it('底部越界回拉回到边界后，剩余增量进入边界内正常滚动', () => {
    // 越界 50，回拉 back=100 → 先收回 50，剩余 66.67 进入边界内
    const res = applyWheelWithRubberBand(150, 100, limits)
    expect(res.overscroll).toBe('none')
    expect(res.offset).toBeCloseTo(100 - (100 - 50 / RUBBER_BAND_RETURN_PRIORITY))
  })

  it('顶部越界反向回拉：方向对称', () => {
    const partial = applyWheelWithRubberBand(-150, -20, limits)
    expect(partial.overscroll).toBe('top')
    expect(partial.offset).toBeCloseTo(-120)
    const full = applyWheelWithRubberBand(-150, -100, limits)
    expect(full.overscroll).toBe('none')
    expect(full.offset).toBeCloseTo(-(100 - (100 - 50 / RUBBER_BAND_RETURN_PRIORITY)))
  })
})

describe('lyricsWheel getOverscrollReboundTarget', () => {
  const limits = { min: -100, max: 100 }

  it('越界时返回对应边界值，边界内返回 null', () => {
    expect(getOverscrollReboundTarget(150, limits)).toBe(100)
    expect(getOverscrollReboundTarget(-150, limits)).toBe(-100)
    expect(getOverscrollReboundTarget(100, limits)).toBeNull()
    expect(getOverscrollReboundTarget(-100, limits)).toBeNull()
    expect(getOverscrollReboundTarget(0, limits)).toBeNull()
  })
})

describe('lyricsWheel 歌词滚轮轻惯性', () => {
  it('单次滚动停下滑行约 deltaY * coastRatio，方向一致并自然停下', () => {
    const state = accumulateLyricsWheelInertia(createLyricsWheelInertiaState(), -120, 0)
    expect(state.velocity).toBeLessThan(0)
    let current = state
    let total = 0
    for (let i = 0; i < 200; i += 1) {
      const step = stepLyricsWheelInertia(current, 16)
      total += step.deltaY
      current = { ...current, velocity: step.velocity }
      if (!step.active) break
    }
    expect(total).toBeLessThan(0)
    const expected = -120 * LYRICS_WHEEL_INERTIA.coastRatio
    expect(Math.abs(total)).toBeGreaterThan(Math.abs(expected) * 0.85)
    expect(Math.abs(total)).toBeLessThanOrEqual(Math.abs(expected) + 1e-6)
  })

  it('快速连滚滑得更远但封顶；方向反转与间隔过久会重置旧速度', () => {
    const single = accumulateLyricsWheelInertia(createLyricsWheelInertiaState(), -80, 0).velocity
    let burst = createLyricsWheelInertiaState()
    for (let i = 0; i < 5; i += 1) {
      burst = accumulateLyricsWheelInertia(burst, -80, i * 10)
    }
    expect(Math.abs(burst.velocity)).toBeGreaterThan(Math.abs(single))
    for (let i = 0; i < 100; i += 1) {
      burst = accumulateLyricsWheelInertia(burst, -300, i * 1)
    }
    expect(Math.abs(burst.velocity)).toBeLessThanOrEqual(
      LYRICS_WHEEL_INERTIA.maxCoastPx / LYRICS_WHEEL_INERTIA.decayMs + 1e-6
    )

    const reversed = accumulateLyricsWheelInertia({ velocity: 0.5, lastEventMs: 100 }, -100, 110)
    expect(reversed.velocity).toBeLessThan(0)
    const afterGap = accumulateLyricsWheelInertia({ velocity: -0.5, lastEventMs: 100 }, -100, 1000)
    expect(Math.abs(afterGap.velocity)).toBeLessThan(0.5)
    expect(Math.abs(afterGap.velocity)).toBeCloseTo(
      (100 * LYRICS_WHEEL_INERTIA.coastRatio) / LYRICS_WHEEL_INERTIA.decayMs,
      6
    )

    const zero = stepLyricsWheelInertia({ velocity: 0, lastEventMs: null }, 16)
    expect(zero.active).toBe(false)
    expect(zero.deltaY).toBe(0)
  })
})
