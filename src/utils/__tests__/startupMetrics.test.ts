import { describe, it, expect, vi, beforeEach } from 'vitest'

const { reportFrontendLogMock } = vi.hoisted(() => ({
  reportFrontendLogMock: vi.fn(),
}))

vi.mock('../diagnostics', () => ({
  reportFrontendLog: reportFrontendLogMock,
}))

import {
  markStartupPhase,
  formatStartupMetricsDetail,
  getStartupMetricsSnapshot,
  __resetStartupMetricsForTests,
} from '../startupMetrics'

beforeEach(() => {
  __resetStartupMetricsForTests()
  reportFrontendLogMock.mockClear()
})

describe('startupMetrics（S5-21）', () => {
  it('同一阶段只记录首次时间；可交互 + 关键数据 + 播放恢复都完成后只上报一次', () => {
    markStartupPhase('script-start')
    const firstScript = getStartupMetricsSnapshot().phases['script-start']
    expect(firstScript).toBeTypeOf('number')

    markStartupPhase('script-start')
    expect(getStartupMetricsSnapshot().phases['script-start']).toBe(firstScript)

    markStartupPhase('app-interactive')
    markStartupPhase('critical-data-ready')
    expect(reportFrontendLogMock).not.toHaveBeenCalled()

    markStartupPhase('playback-restored')
    expect(reportFrontendLogMock).toHaveBeenCalledTimes(1)
    expect(reportFrontendLogMock).toHaveBeenCalledWith(
      'INFO',
      '[启动耗时]',
      expect.stringContaining('React首帧可交互=')
    )
    expect(getStartupMetricsSnapshot().reported).toBe(true)

    markStartupPhase('scale-ready')
    expect(reportFrontendLogMock).toHaveBeenCalledTimes(1)
  })

  it('汇总文本按阶段顺序拼接，并带首帧/FCP 占位', () => {
    markStartupPhase('script-start')
    markStartupPhase('app-interactive')
    const detail = formatStartupMetricsDetail({ firstPaint: 88.5, fcp: 91 })
    expect(detail).toContain('脚本开始=')
    expect(detail).toContain('React首帧可交互=')
    expect(detail).toContain('首帧=88.5ms')
    expect(detail).toContain('FCP=91ms')
    expect(detail.indexOf('脚本开始')).toBeLessThan(detail.indexOf('React首帧可交互'))
  })

  it('缺少 paint timing 时显示未记录而不抛错', () => {
    expect(formatStartupMetricsDetail({ firstPaint: null, fcp: null })).toContain('FCP=未记录')
  })
})
