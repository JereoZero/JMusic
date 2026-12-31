import { describe, expect, it } from 'vitest'
import type { LyricLine } from '../../../../utils/lyricsParser'
import { estimateAppleSweepDurationMs } from '../../../../components/player/lyrics/apple/appleCssMotion'
import {
  buildAppleTokenTimeline,
  computeAppleTokenGlow,
  computeAppleTokenProgress,
} from '../appleTokenMotion'

function line(partial: Partial<LyricLine> & Pick<LyricLine, 'time' | 'text'>): LyricLine {
  return partial
}

describe('Apple 歌词样式 7 逐词 Token 时间线', () => {
  it('有增强 LRC 词级时间时按词拆 Token，最后一个词缺结束标签时用下一句时间', () => {
    const active = line({
      time: 12000,
      text: 'I see trees',
      words: [
        { time: 12000, text: 'I ', endTime: 12300 },
        { time: 12300, text: 'see ', endTime: 12650 },
        { time: 12650, text: 'trees' },
      ],
    })
    const next = line({ time: 16000, text: 'next line' })
    expect(buildAppleTokenTimeline(active, next)).toEqual([
      { text: 'I ', startMs: 12000, endMs: 12300 },
      { text: 'see ', startMs: 12300, endMs: 12650 },
      { text: 'trees', startMs: 12650, endMs: 16000 },
    ])
  })

  it('优先使用增强 LRC 的行尾结束时间标签，不拖到下一句', () => {
    const active = line({
      time: 1000,
      text: '你好',
      words: [
        { time: 1000, text: '你', endTime: 1400 },
        { time: 1400, text: '好', endTime: 2100 },
      ],
    })
    const next = line({ time: 5000, text: '下一句' })
    expect(buildAppleTokenTimeline(active, next)).toEqual([
      { text: '你', startMs: 1000, endMs: 1400 },
      { text: '好', startMs: 1400, endMs: 2100 },
    ])
  })

  it('普通行级 LRC 回退为整行单 Token，按整行真实句长估算结束时间', () => {
    const active = line({ time: 1000, text: '普通歌词' })
    const next = line({ time: 5000, text: '下一句' })
    const tokens = buildAppleTokenTimeline(active, next)
    expect(tokens).toHaveLength(1)
    expect(tokens[0].text).toBe('普通歌词')
    expect(tokens[0].startMs).toBe(1000)
    expect(tokens[0].endMs).toBe(1000 + estimateAppleSweepDurationMs('普通歌词', 4000))
  })

  it('Token 进度遵守开始/结束边界并应用歌词偏移', () => {
    const token = { text: '词', startMs: 1000, endMs: 3000 }
    expect(computeAppleTokenProgress(token, 0.5, 0)).toBe(0)
    expect(computeAppleTokenProgress(token, 2, 0)).toBeCloseTo(0.5, 5)
    expect(computeAppleTokenProgress(token, 3, 0)).toBe(1)
    expect(computeAppleTokenProgress(token, 2.5, 500)).toBeCloseTo(0.5, 5)
    expect(computeAppleTokenProgress(undefined, 2, 0)).toBe(0)
  })

  it('当前词柔光只在演唱过程中升起，词前与词后为 0', () => {
    expect(computeAppleTokenGlow(0)).toBe(0)
    expect(computeAppleTokenGlow(0.5)).toBe(1)
    expect(computeAppleTokenGlow(1)).toBe(0)
    expect(computeAppleTokenGlow(2)).toBe(0)
  })
})
