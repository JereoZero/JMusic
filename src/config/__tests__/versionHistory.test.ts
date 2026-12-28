import { describe, expect, it } from 'vitest'
import { BRIEF_VERSION_HISTORY, VERSION_HISTORY, VERSION_HISTORY_EN } from '../versionHistory'

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split('.').map(Number)
  const pb = b.replace(/^v/, '').split('.').map(Number)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

describe('versionHistory aggregation', () => {
  it('keeps Chinese history in non-increasing order with oldest entries retained', () => {
    expect(VERSION_HISTORY.length).toBeGreaterThan(100)
    expect(VERSION_HISTORY[VERSION_HISTORY.length - 1]?.version).toBe('v0.8.9')
    expect(VERSION_HISTORY.every((entry) => entry.changes.length > 0)).toBe(true)
    for (let i = 1; i < VERSION_HISTORY.length; i++) {
      expect(
        compareVersions(VERSION_HISTORY[i - 1].version, VERSION_HISTORY[i].version)
      ).toBeGreaterThanOrEqual(0)
    }
  })

  it('keeps English history aligned at the top and ordered', () => {
    expect(VERSION_HISTORY_EN.length).toBeGreaterThan(50)
    expect(VERSION_HISTORY_EN[VERSION_HISTORY_EN.length - 1]?.version).toBe('v1.4.2')
    expect(VERSION_HISTORY_EN[0].version).toBe(VERSION_HISTORY[0].version)
    expect(VERSION_HISTORY_EN.every((entry) => entry.changes.length > 0)).toBe(true)
    for (let i = 1; i < VERSION_HISTORY_EN.length; i++) {
      expect(
        compareVersions(VERSION_HISTORY_EN[i - 1].version, VERSION_HISTORY_EN[i].version)
      ).toBeGreaterThanOrEqual(0)
    }
  })

  it('retains the brief history entries', () => {
    expect(BRIEF_VERSION_HISTORY.map((entry) => entry.version)).toEqual([
      'v0.8.3',
      'v0.8.2',
      'v0.8.1',
      'v0.8.0',
    ])
    expect(BRIEF_VERSION_HISTORY.every((entry) => entry.description.length > 0)).toBe(true)
  })
})
