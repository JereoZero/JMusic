import { describe, expect, it } from 'vitest'
import type { OperationLog } from '../logFormat'
import { formatLogDateTime, formatOperationLogLine } from '../logFormat'

const operationLog = (overrides: Partial<OperationLog> = {}): OperationLog => ({
  id: 'op-1',
  createdAt: '2026-12-26T04:00:01.000Z',
  level: 'error',
  action: '播放失败',
  detail: '起风了',
  error: 'file not found',
  ...overrides,
})

describe('logFormat', () => {
  it('formats full local date-time with milliseconds', () => {
    expect(formatLogDateTime('2026-12-26 12:34:56')).toBe('2026-12-26 12:34:56.000')
    expect(formatLogDateTime('2026-12-26 12:34:56.789')).toBe('2026-12-26 12:34:56.789')
  })

  it('keeps raw string or empty text for invalid date input', () => {
    expect(formatLogDateTime('not-a-date')).toBe('not-a-date')
    expect(formatLogDateTime(Number.NaN)).toBe('')
  })

  it('formats operation log line with source, level, action, detail and error', () => {
    const line = formatOperationLogLine(operationLog())
    expect(line).toMatch(
      /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\] \[操作\] \[ERROR\] \[播放失败\] 起风了 \[错误: file not found\]$/
    )
  })

  it('defaults missing level to INFO and omits absent optional segments', () => {
    const line = formatOperationLogLine(
      operationLog({
        level: '' as OperationLog['level'],
        action: '',
        detail: undefined,
        error: undefined,
      })
    )
    expect(line).toContain('[操作] [INFO]')
    expect(line).not.toContain('[]')
    expect(line).not.toContain('[错误:')
  })

  it('formats structured fields and duration on operation log line', () => {
    const line = formatOperationLogLine(
      operationLog({
        id: 'op-2',
        fields: { song: '起风了', mode: 'pro' },
        durationMs: 1250,
      })
    )
    expect(line).toContain('[字段: song=起风了, mode=pro]')
    expect(line).toContain('[耗时: 1.25s]')
  })

  it('formats sub-second duration in milliseconds and ignores invalid duration', () => {
    expect(formatOperationLogLine(operationLog({ durationMs: 42 }))).toContain('[耗时: 42ms]')
    expect(formatOperationLogLine(operationLog({ durationMs: -1 }))).not.toContain('[耗时:')
    expect(formatOperationLogLine(operationLog({ durationMs: Number.NaN }))).not.toContain('[耗时:')
  })
})
