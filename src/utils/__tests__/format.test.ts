// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { formatDuration } from '../format'

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [1, '0:01'],
    [59, '0:59'],
    [60, '1:00'],
    [90.5, '1:30'],
    [185.9, '3:05'],
    [3600, '1:00:00'],
    [3661, '1:01:01'],
    [7325, '2:02:05'],
  ])('把 %s 秒格式化为 %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })

  it.each([-1, -100, NaN, Infinity])('非法输入 %s 回退为 0:00', (value) => {
    expect(formatDuration(value)).toBe('0:00')
  })
})
