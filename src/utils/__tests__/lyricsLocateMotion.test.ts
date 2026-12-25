import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  LYRICS_LOCATE_EASE,
  LYRICS_LOCATE_MAX_DURATION_MS,
  LYRICS_LOCATE_MIN_DURATION_MS,
  getLyricsLocateDurationMs,
  getLyricsLocateTransition,
  prefersReducedLyricsMotion,
} from '../lyricsLocateMotion'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('lyricsLocateMotion', () => {
  it('距离为 0 / 极小或非法值时不需要动画', () => {
    expect(getLyricsLocateDurationMs(0)).toBe(0)
    expect(getLyricsLocateDurationMs(0.4)).toBe(0)
    expect(getLyricsLocateDurationMs(Number.NaN)).toBe(0)
    expect(getLyricsLocateTransition(0, false)).toEqual({
      transition: 'none',
      durationMs: 0,
      animated: false,
    })
  })

  it('距离越远时长越长，并夹在最小/最大区间内', () => {
    const near = getLyricsLocateDurationMs(40)
    const mid = getLyricsLocateDurationMs(400)
    const far = getLyricsLocateDurationMs(5000)
    expect(near).toBeGreaterThanOrEqual(LYRICS_LOCATE_MIN_DURATION_MS)
    expect(mid).toBeGreaterThan(near)
    expect(far).toBe(LYRICS_LOCATE_MAX_DURATION_MS)
    expect(getLyricsLocateDurationMs(-300)).toBe(getLyricsLocateDurationMs(300))
  })

  it('生成带减速过冲缓动的 transform 过渡', () => {
    const motion = getLyricsLocateTransition(-260, false)
    expect(motion.animated).toBe(true)
    expect(motion.transition).toBe(`transform ${motion.durationMs}ms ${LYRICS_LOCATE_EASE}`)
    expect(motion.transition).toContain('cubic-bezier')
  })

  it('prefers-reduced-motion 下直接定位，不生成过渡', () => {
    expect(getLyricsLocateTransition(600, true)).toEqual({
      transition: 'none',
      durationMs: 0,
      animated: false,
    })
  })

  it('matchMedia 不可用或无 reduce 时默认不减少动效', () => {
    expect(prefersReducedLyricsMotion()).toBe(false)
    const original = window.matchMedia
    try {
      window.matchMedia = vi
        .fn()
        .mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia
      expect(prefersReducedLyricsMotion()).toBe(true)
    } finally {
      window.matchMedia = original
    }
  })
})
