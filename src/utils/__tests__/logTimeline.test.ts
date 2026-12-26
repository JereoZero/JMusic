import { describe, expect, it } from 'vitest'
import type { AppLog } from '../../api/modules/types'
import type { OperationLog } from '../logFormat'
import {
  filterUnifiedLogs,
  formatLogDateTime,
  formatOperationLogLine,
  formatUnifiedLogLine,
  mergeLogTimeline,
} from '../logFormat'

const systemLog = (overrides: Partial<AppLog> = {}): AppLog => ({
  id: 1,
  level: 'INFO',
  message: '系统消息',
  target: 'jlocal::scan',
  created_at: '2026-12-26T04:00:00.000Z',
  ...overrides,
})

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

  it('formats operation log line with source, level, action, detail and error', () => {
    const line = formatOperationLogLine(operationLog())
    expect(line).toMatch(
      /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\] \[操作\] \[ERROR\] \[播放失败\] 起风了 \[错误: file not found\]$/
    )
  })

  it('merges system and operation logs newest first', () => {
    const entries = mergeLogTimeline(
      [systemLog({ id: 1, created_at: '2026-12-26T04:00:00.000Z' })],
      [operationLog({ id: 'op-1', createdAt: '2026-12-26T04:00:02.000Z' })]
    )
    expect(entries).toHaveLength(2)
    expect(entries[0].source).toBe('operation')
    expect(entries[0].id).toBe('operation-op-1')
    expect(entries[1].source).toBe('system')
    expect(entries[1].id).toBe('system-1')
  })

  it('filters by source and level', () => {
    const systemLogs = [
      systemLog({ id: 1, level: 'ERROR', message: '系统错误' }),
      systemLog({ id: 2, level: 'INFO', message: '系统信息' }),
    ]
    const operationLogs = [operationLog({ id: 'op-1' })]

    expect(mergeLogTimeline(systemLogs, operationLogs, 'system', 'all')).toHaveLength(2)
    expect(mergeLogTimeline(systemLogs, operationLogs, 'operation', 'all')).toHaveLength(1)
    const errors = mergeLogTimeline(systemLogs, operationLogs, 'all', 'error')
    expect(errors).toHaveLength(2)
    expect(errors.every((entry) => entry.level === 'ERROR')).toBe(true)
    expect(mergeLogTimeline(systemLogs, operationLogs, 'system', 'error')).toHaveLength(1)
  })

  it('formats structured fields and duration on unified line', () => {
    const [entry] = mergeLogTimeline(
      [
        systemLog({
          id: 2,
          fields: { count: '3', path: '/music/a.mp3' },
        }),
      ],
      []
    )
    const systemLine = formatUnifiedLogLine(entry)
    expect(systemLine).toContain('[字段: count=3, path=/music/a.mp3]')

    const operationLine = formatOperationLogLine(
      operationLog({ id: 'op-2', fields: { song: '起风了' }, durationMs: 1250 })
    )
    expect(operationLine).toContain('[字段: song=起风了]')
    expect(operationLine).toContain('[耗时: 1.25s]')
  })

  it('filters unified logs by keyword across fields, error and context', () => {
    const entries = mergeLogTimeline(
      [systemLog({ id: 1, message: '扫描完成', target: 'jlocal::scan' })],
      [
        operationLog({
          id: 'op-3',
          action: '切换主题',
          detail: 'adaptive → dark',
          error: undefined,
          fields: { from: 'adaptive', to: 'dark' },
        }),
      ]
    )
    expect(filterUnifiedLogs(entries, 'dark')).toHaveLength(1)
    expect(filterUnifiedLogs(entries, 'dark')[0].context).toBe('切换主题')
    expect(filterUnifiedLogs(entries, 'JLOCAL::SCAN')).toHaveLength(1)
    expect(filterUnifiedLogs(entries, '不存在')).toHaveLength(0)
  })

  it('formats unified line with source tag and error', () => {
    const [entry] = mergeLogTimeline([], [operationLog()], 'all', 'all')
    const line = formatUnifiedLogLine(entry)
    expect(line).toContain('[操作]')
    expect(line).toContain('[ERROR]')
    expect(line).toContain('[播放失败]')
    expect(line).toContain('起风了')
    expect(line).toContain('[错误: file not found]')
  })
})
