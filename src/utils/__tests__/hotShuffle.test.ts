// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { getHotPlayWeight, weightedShuffle } from '../hotShuffle'

describe('getHotPlayWeight', () => {
  it('播放次数不超过 50 权重为 1', () => {
    expect(getHotPlayWeight(0)).toBe(1)
    expect(getHotPlayWeight(50)).toBe(1)
  })

  it('播放次数 51–200 权重为 2', () => {
    expect(getHotPlayWeight(51)).toBe(2)
    expect(getHotPlayWeight(200)).toBe(2)
  })

  it('播放次数超过 200 权重为 3 且封顶', () => {
    expect(getHotPlayWeight(201)).toBe(3)
    expect(getHotPlayWeight(99999)).toBe(3)
  })

  it('非法次数按 1 份处理', () => {
    expect(getHotPlayWeight(Number.NaN)).toBe(1)
  })
})

describe('weightedShuffle', () => {
  it('相同随机数下权重高的排在前面，且保留全部元素', () => {
    const items = [
      { id: 'w1', weight: 1 },
      { id: 'w3', weight: 3 },
      { id: 'w2', weight: 2 },
    ]
    const result = weightedShuffle(
      items,
      (item) => item.weight,
      () => 0.5
    )
    expect(result.map((item) => item.id)).toEqual(['w3', 'w2', 'w1'])
  })

  it('权重越高排在第一位的概率越大（确定性伪随机抽样）', () => {
    let seed = 123456789
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    const items = [
      { id: 'low', weight: 1 },
      { id: 'high', weight: 3 },
    ]
    let highFirst = 0
    const trials = 2000
    for (let i = 0; i < trials; i++) {
      if (weightedShuffle(items, (item) => item.weight, random)[0].id === 'high') highFirst++
    }
    // 理论概率 3/4 = 75%，允许统计波动
    expect(highFirst / trials).toBeGreaterThan(0.68)
    expect(highFirst / trials).toBeLessThan(0.82)
  })

  it('空数组与单元素数组安全返回', () => {
    expect(weightedShuffle([], () => 1)).toEqual([])
    expect(weightedShuffle([{ id: 'a' }], () => 1)).toEqual([{ id: 'a' }])
  })
})
