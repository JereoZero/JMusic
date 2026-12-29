import { describe, it, expect } from 'vitest'
import {
  SCROLL_SPRING_CSS_EASE,
  SCROLL_SPRING_PRESETS,
  resolveScrollMotion,
  resolveScrollMotionTransition,
  type ScrollMotionPlan,
} from '../scrollMotion'

function samplePeak(plan: ScrollMotionPlan): number {
  let peak = plan.from
  const steps = Math.max(1, Math.ceil(plan.durationMs))
  for (let t = 0; t <= steps; t += 1) {
    const pos = plan.positionAt(Math.min(t, plan.durationMs))
    if (pos > peak) peak = pos
  }
  return peak
}

function sampleTrough(plan: ScrollMotionPlan): number {
  let trough = plan.from
  const steps = Math.max(1, Math.ceil(plan.durationMs))
  for (let t = 0; t <= steps; t += 1) {
    const pos = plan.positionAt(Math.min(t, plan.durationMs))
    if (pos < trough) trough = pos
  }
  return trough
}

describe('scrollMotion 共享弹性滚动规范', () => {
  it('预设包含歌词与轨道两套，且参数有效', () => {
    for (const preset of Object.values(SCROLL_SPRING_PRESETS)) {
      expect(preset.stiffness).toBeGreaterThan(0)
      expect(preset.mass).toBeGreaterThan(0)
      expect(preset.maxOvershootPx).toBeGreaterThanOrEqual(preset.minOvershootPx)
      expect(preset.maxDurationMs).toBeGreaterThan(0)
    }
    expect(SCROLL_SPRING_PRESETS.lyrics.maxOvershootPx).toBeGreaterThan(
      SCROLL_SPRING_PRESETS.rail.maxOvershootPx
    )
  })

  it('reduced-motion 与低性能模式直接落位，不做运动', () => {
    const reduced = resolveScrollMotion(0, 800, 'lyrics', { reducedMotion: true })
    expect(reduced.durationMs).toBe(0)
    expect(reduced.overshootPx).toBe(0)
    expect(reduced.positionAt(0)).toBe(800)
    expect(reduced.positionAt(120)).toBe(800)
    expect(reduced.isDone(0)).toBe(true)

    const low = resolveScrollMotion(120, 0, 'rail', { lowPerformance: true })
    expect(low.durationMs).toBe(0)
    expect(low.positionAt(0)).toBe(0)
    expect(low.isDone(0)).toBe(true)
  })

  it('从当前位置起步、终点精确落位，非瞬间跳变', () => {
    const plan = resolveScrollMotion(120, 720, 'lyrics')
    expect(plan.durationMs).toBeGreaterThan(250)
    expect(plan.durationMs).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.lyrics.maxDurationMs)
    expect(plan.positionAt(0)).toBe(120)
    expect(plan.isDone(0)).toBe(false)
    const early = plan.positionAt(Math.round(plan.durationMs * 0.25))
    expect(early).toBeGreaterThan(120)
    expect(early).toBeLessThan(720)
    expect(plan.positionAt(plan.durationMs)).toBe(720)
    expect(plan.positionAt(plan.durationMs + 500)).toBe(720)
    expect(plan.isDone(plan.durationMs)).toBe(true)
  })

  it('长距离正向定位有轻微过冲并被 maxOvershootPx 封顶，随后回弹落定', () => {
    const plan = resolveScrollMotion(0, 1200, 'lyrics')
    const peak = samplePeak(plan)
    expect(peak).toBeGreaterThan(1200)
    expect(peak - 1200).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.lyrics.maxOvershootPx + 0.5)
    expect(plan.overshootPx).toBeGreaterThan(0)
    expect(plan.overshootPx).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.lyrics.maxOvershootPx + 0.5)
    // 接近终点前已明显减速：末段位移远小于同长度前半段
    const halfway = plan.positionAt(plan.durationMs / 2)
    const nearEnd = plan.positionAt(plan.durationMs * 0.85)
    expect(1200 - nearEnd).toBeLessThan((halfway - 0) * 0.2)
    expect(plan.positionAt(plan.durationMs)).toBe(1200)
  })

  it('反向定位向目标另一侧过冲且同样封顶', () => {
    const plan = resolveScrollMotion(900, 0, 'lyrics')
    const trough = sampleTrough(plan)
    expect(trough).toBeLessThan(0)
    expect(-trough).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.lyrics.maxOvershootPx + 0.5)
    expect(plan.positionAt(plan.durationMs)).toBe(0)
  })

  it('短距离仍有轻微回弹；轨道预设比歌词预设更紧促', () => {
    const shortPlan = resolveScrollMotion(0, 20, 'lyrics')
    expect(shortPlan.durationMs).toBeGreaterThan(0)
    expect(shortPlan.overshootPx).toBeGreaterThan(0)
    expect(shortPlan.overshootPx).toBeLessThanOrEqual(
      SCROLL_SPRING_PRESETS.lyrics.minOvershootPx + 0.5
    )

    const rail = resolveScrollMotion(0, 600, 'rail')
    const lyrics = resolveScrollMotion(0, 600, 'lyrics')
    expect(rail.durationMs).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.rail.maxDurationMs)
    expect(rail.durationMs).toBeLessThan(lyrics.durationMs)
  })

  it('起点与终点相同、距离极小或非法数值直接落位', () => {
    expect(resolveScrollMotion(300, 300, 'rail').durationMs).toBe(0)
    expect(resolveScrollMotion(300, 300, 'rail').positionAt(10)).toBe(300)
    expect(resolveScrollMotion(0, 0.1, 'lyrics').durationMs).toBe(0)
    expect(resolveScrollMotion(Number.NaN, 100, 'lyrics').positionAt(0)).toBe(100)
  })

  it('初速度参与求解且仍会在上限内落定', () => {
    const plan = resolveScrollMotion(0, 300, 'rail', { initialVelocity: 600 })
    expect(plan.durationMs).toBeGreaterThan(0)
    expect(plan.durationMs).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.rail.maxDurationMs)
    expect(plan.positionAt(plan.durationMs)).toBe(300)
    expect(samplePeak(plan)).toBeGreaterThan(300)
  })

  it('locate 定位保留轻微过冲与回弹，长距离过冲封顶并完整落定', () => {
    const plan = resolveScrollMotion(0, 5000, 'locate')
    expect(plan.durationMs).toBeGreaterThan(0)
    expect(plan.durationMs).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.locate.maxDurationMs)
    expect(plan.durationMs).toBeLessThan(SCROLL_SPRING_PRESETS.locate.maxDurationMs)
    expect(plan.dampingRatio).toBeLessThan(1)
    expect(plan.overshootPx).toBeGreaterThan(0)
    expect(plan.overshootPx).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.locate.maxOvershootPx + 0.5)
    const peak = samplePeak(plan)
    expect(peak).toBeGreaterThan(5000)
    expect(peak - 5000).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.locate.maxOvershootPx + 0.5)
    expect(plan.positionAt(plan.durationMs)).toBe(5000)
    expect(plan.isDone(plan.durationMs)).toBe(true)

    // 过冲峰出现在中后段，随后回弹落定（不是无过冲直线，也不是落定前硬切）
    let peakAt = 0
    let maxPos = -Infinity
    for (let t = 0; t <= plan.durationMs; t += 4) {
      const pos = plan.positionAt(t)
      if (pos > maxPos) {
        maxPos = pos
        peakAt = t
      }
    }
    expect(peakAt).toBeGreaterThan(plan.durationMs * 0.45)
    expect(peakAt).toBeLessThan(plan.durationMs * 0.8)
    expect(plan.positionAt(plan.durationMs - 4)).toBeGreaterThan(5000 - 1)
  })

  it('locate 短距离仍有轻微 q 弹，反向定位对称过冲，降级模式直接落位', () => {
    const shortPlan = resolveScrollMotion(0, 50, 'locate')
    expect(shortPlan.durationMs).toBeGreaterThan(0)
    expect(shortPlan.overshootPx).toBeGreaterThan(0)
    expect(shortPlan.overshootPx).toBeLessThanOrEqual(
      SCROLL_SPRING_PRESETS.locate.minOvershootPx + 0.5
    )

    const reverse = resolveScrollMotion(5000, 1200, 'locate')
    expect(reverse.positionAt(0)).toBe(5000)
    expect(reverse.positionAt(reverse.durationMs)).toBe(1200)
    const trough = sampleTrough(reverse)
    expect(trough).toBeLessThan(1200)
    expect(1200 - trough).toBeLessThanOrEqual(SCROLL_SPRING_PRESETS.locate.maxOvershootPx + 0.5)

    expect(resolveScrollMotion(0, 8000, 'locate', { reducedMotion: true }).durationMs).toBe(0)
    expect(resolveScrollMotion(0, 8000, 'locate', { lowPerformance: true }).positionAt(0)).toBe(
      8000
    )
    expect(resolveScrollMotion(0, 0.1, 'locate').durationMs).toBe(0)
  })

  it('CSS transition 适配器沿用同一弹簧时长与减速过冲曲线', () => {
    const css = resolveScrollMotionTransition(0, 600, 'lyrics')
    const plan = resolveScrollMotion(0, 600, 'lyrics')
    expect(css.animated).toBe(true)
    expect(css.durationMs).toBe(plan.durationMs)
    expect(css.transition).toBe(`transform ${plan.durationMs}ms ${SCROLL_SPRING_CSS_EASE}`)
    expect(css.transition).toContain('cubic-bezier')
    expect(resolveScrollMotionTransition(0, 600, 'lyrics', { reducedMotion: true })).toEqual({
      transition: 'none',
      durationMs: 0,
      animated: false,
    })
    expect(resolveScrollMotionTransition(0, 600, 'lyrics', { lowPerformance: true }).animated).toBe(
      false
    )
    expect(resolveScrollMotionTransition(0, 0, 'lyrics').animated).toBe(false)
    expect(
      resolveScrollMotionTransition(0, 200, 'lyrics', { property: 'opacity' }).transition
    ).toBe(
      `opacity ${resolveScrollMotion(0, 200, 'lyrics').durationMs}ms ${SCROLL_SPRING_CSS_EASE}`
    )
  })
})
