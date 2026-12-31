// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  clampMiniQueueScrollTop,
  isMiniQueueScrollSettled,
  normalizeMiniQueueWheelDelta,
  stepMiniQueueScroll,
} from '../miniQueueScroll'

describe('miniQueueScroll', () => {
  it('鼠标整格滚轮按 1.35 倍放大，线/页模式换算成足够快的像素距离', () => {
    expect(normalizeMiniQueueWheelDelta(100, 0, 224)).toBeCloseTo(135)
    expect(normalizeMiniQueueWheelDelta(-100, 0, 224)).toBeCloseTo(-135)
    expect(normalizeMiniQueueWheelDelta(3, 1, 224)).toBeCloseTo(3 * 36 * 1.35)
    expect(normalizeMiniQueueWheelDelta(1, 2, 224)).toBeCloseTo(224 * 0.9 * 1.35)
    expect(normalizeMiniQueueWheelDelta(0, 0, 224)).toBe(0)
    expect(normalizeMiniQueueWheelDelta(Number.NaN, 0, 224)).toBe(0)
  })

  it('触控板细粒度像素增量只做温和放大', () => {
    expect(normalizeMiniQueueWheelDelta(20, 0, 224)).toBeCloseTo(22.4)
    expect(normalizeMiniQueueWheelDelta(-8, 0, 224)).toBeCloseTo(-8 * 1.12)
  })

  it('滚动位置与单帧缓动都被限制在边界内，无过冲', () => {
    expect(clampMiniQueueScrollTop(-20, 400)).toBe(0)
    expect(clampMiniQueueScrollTop(500, 400)).toBe(400)
    expect(clampMiniQueueScrollTop(Number.NaN, 400)).toBe(0)

    const firstFrame = stepMiniQueueScroll(0, 135, 16.67)
    expect(firstFrame).toBeGreaterThan(25)
    expect(firstFrame).toBeLessThan(35)
    // 第一帧只走一部分，形成可感知的惯性滑行
    expect(firstFrame).toBeLessThan(135)
    // dt 即使极大也不会越过目标
    expect(stepMiniQueueScroll(0, 135, 1000)).toBeLessThan(135)
    expect(stepMiniQueueScroll(135, 0, 16.67)).toBeGreaterThan(0)
    // 首帧拿到 0 或负帧间隔时不跳动
    expect(stepMiniQueueScroll(42, 135, 0)).toBe(42)
    expect(stepMiniQueueScroll(42, 135, -8)).toBe(42)

    // 连续按 180Hz 真实帧间隔推进可稳定收敛到目标，不会停滞
    let position = 0
    let frames = 0
    while (!isMiniQueueScrollSettled(position, 135) && frames < 120) {
      position = stepMiniQueueScroll(position, 135, 5.56)
      frames++
    }
    expect(isMiniQueueScrollSettled(position, 135)).toBe(true)
    expect(135 - position).toBeLessThanOrEqual(0.35)
    expect(frames).toBeLessThan(110)

    expect(isMiniQueueScrollSettled(134.8, 135)).toBe(true)
    expect(isMiniQueueScrollSettled(130, 135)).toBe(false)
  })
})
