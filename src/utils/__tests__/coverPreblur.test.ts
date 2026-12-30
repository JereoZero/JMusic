import { describe, expect, it } from 'vitest'
import { boxBlurRgb } from '../coverPreblur'

describe('boxBlurRgb', () => {
  it('常量色场模糊后保持不变，边缘不压暗', () => {
    const width = 12
    const height = 8
    const src = new Float32Array(width * height * 3)
    for (let i = 0; i < width * height; i += 1) {
      src[i * 3] = 0.25
      src[i * 3 + 1] = 0.5
      src[i * 3 + 2] = 0.75
    }
    const out = boxBlurRgb(src, width, height, 3, 3)
    for (let i = 0; i < width * height; i += 1) {
      expect(out[i * 3]).toBeCloseTo(0.25, 5)
      expect(out[i * 3 + 1]).toBeCloseTo(0.5, 5)
      expect(out[i * 3 + 2]).toBeCloseTo(0.75, 5)
    }
  })

  it('单点能量被均匀摊到邻域并跨通道保持一致', () => {
    const src = new Float32Array(5 * 3)
    src[2 * 3] = 1
    src[2 * 3 + 1] = 1
    src[2 * 3 + 2] = 1
    const out = boxBlurRgb(src, 5, 1, 1, 1)
    const expected = [0, 1 / 3, 1 / 3, 1 / 3, 0]
    for (let x = 0; x < 5; x += 1) {
      expect(out[x * 3]).toBeCloseTo(expected[x], 5)
      expect(out[x * 3 + 1]).toBeCloseTo(expected[x], 5)
      expect(out[x * 3 + 2]).toBeCloseTo(expected[x], 5)
    }
  })

  it('半径或 pass 为 0 时返回一份拷贝，不共享原数组', () => {
    const src = new Float32Array([0.1, 0.2, 0.3])
    const out = boxBlurRgb(src, 1, 1, 0, 3)
    expect(Array.from(out)).toEqual(Array.from(src))
    expect(out).not.toBe(src)
  })
})
