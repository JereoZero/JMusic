import { describe, it, expect } from 'vitest'
import {
  WHEEL_SEEK_INERTIA,
  accumulateWheelSeekImpulse,
  applyInertiaStepToTime,
  createWheelSeekInertiaState,
  stepWheelSeekInertia,
  type WheelSeekInertiaState,
} from '../wheelSeekInertia'

const STEP = 0.5

/** 按 60fps 推进直到滑行停止，返回自身累计滑行距离（秒） */
function simulateCoast(initial: WheelSeekInertiaState): number {
  let state = initial
  let total = 0
  for (let i = 0; i < 200; i += 1) {
    const step = stepWheelSeekInertia(state, 16)
    total += step.distanceSecs
    state = { ...state, velocity: step.velocity }
    if (!step.active) break
  }
  return total
}

describe('wheelSeekInertia 底部进度条滚轮轻惯性', () => {
  it('滚轮方向：向上滚进度向前，向下滚进度向后', () => {
    const up = accumulateWheelSeekImpulse(createWheelSeekInertiaState(), -100, STEP, 0)
    expect(up.stepSecs).toBe(STEP)
    expect(up.state.velocity).toBeGreaterThan(0)
    const down = accumulateWheelSeekImpulse(createWheelSeekInertiaState(), 100, STEP, 0)
    expect(down.stepSecs).toBe(-STEP)
    expect(down.state.velocity).toBeLessThan(0)
  })

  it('单次滚轮滑行距离约为步长的 coastRatio 倍，并最终自然停下', () => {
    const impulse = accumulateWheelSeekImpulse(createWheelSeekInertiaState(), -100, STEP, 0)
    const coast = simulateCoast(impulse.state)
    expect(coast).toBeGreaterThan(STEP * WHEEL_SEEK_INERTIA.coastRatio * 0.85)
    expect(coast).toBeLessThanOrEqual(STEP * WHEEL_SEEK_INERTIA.coastRatio + 1e-6)
    const done = stepWheelSeekInertia({ velocity: 0, lastEventMs: 0 }, 16)
    expect(done.active).toBe(false)
    expect(done.distanceSecs).toBe(0)
  })

  it('快速连续滚动累计更远，但有最大滑行步数封顶', () => {
    const single = accumulateWheelSeekImpulse(createWheelSeekInertiaState(), -100, STEP, 0)
    const singleCoast = simulateCoast(single.state)

    let burst = createWheelSeekInertiaState()
    for (let i = 0; i < 4; i += 1) {
      burst = accumulateWheelSeekImpulse(burst, -100, STEP, i * 10).state
    }
    const burstCoast = simulateCoast(burst)
    expect(burstCoast).toBeGreaterThan(singleCoast * 2)

    let capped = createWheelSeekInertiaState()
    for (let i = 0; i < 40; i += 1) {
      capped = accumulateWheelSeekImpulse(capped, -100, STEP, i * 2).state
    }
    const cappedCoast = simulateCoast(capped)
    expect(cappedCoast).toBeLessThanOrEqual(STEP * WHEEL_SEEK_INERTIA.maxCoastSteps + 0.02)
  })

  it('方向反转、间隔过久会丢弃旧方向速度，避免先冲过头再往回拉', () => {
    let state = createWheelSeekInertiaState()
    state = accumulateWheelSeekImpulse(state, -100, STEP, 0).state
    state = accumulateWheelSeekImpulse(state, -100, STEP, 20).state
    expect(state.velocity).toBeGreaterThan(0)

    const reversed = accumulateWheelSeekImpulse(state, 100, STEP, 40).state
    expect(reversed.velocity).toBeLessThan(0)
    expect(Math.abs(reversed.velocity)).toBeCloseTo(
      (STEP * WHEEL_SEEK_INERTIA.coastRatio) / WHEEL_SEEK_INERTIA.decayMs,
      8
    )

    const afterGap = accumulateWheelSeekImpulse(state, -100, STEP, 1000).state
    expect(Math.abs(afterGap.velocity)).toBeCloseTo(Math.abs(reversed.velocity), 8)
  })

  it('滑行距离夹在 [0, duration]，dt 过大时按 50ms 上限推进', () => {
    expect(applyInertiaStepToTime(99, 5, 100)).toBe(100)
    expect(applyInertiaStepToTime(1, -5, 100)).toBe(0)
    expect(applyInertiaStepToTime(50, 1, 0)).toBe(0)

    const fast = { velocity: 0.01, lastEventMs: 0 }
    const clamped = stepWheelSeekInertia(fast, 5000)
    const maxDt = stepWheelSeekInertia(fast, 50)
    expect(clamped.distanceSecs).toBeCloseTo(maxDt.distanceSecs, 10)
    expect(clamped.velocity).toBeCloseTo(maxDt.velocity, 10)
  })
})
