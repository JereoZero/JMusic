import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createSonnerMock } from '../../test/tauriMocks'
import { InvokeTimeoutError } from '../../api/modules/types'
import { handleUnknownWriteOutcome, isUnknownWriteOutcome } from '../writeOutcome'

vi.mock('sonner', () => createSonnerMock())

import { toast } from 'sonner'

const writeTimeout = () => new InvokeTimeoutError('scan_folder', 1_800_000, 'write')

describe('writeOutcome', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(toast.warning).mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('只识别写命令超时（outcomeUnknown），普通错误与读超时返回 false', async () => {
    expect(isUnknownWriteOutcome(writeTimeout())).toBe(true)
    expect(isUnknownWriteOutcome(new InvokeTimeoutError('get_x', 100, 'read'))).toBe(false)
    expect(isUnknownWriteOutcome(new Error('failed'))).toBe(false)
    await expect(handleUnknownWriteOutcome(new Error('failed'), { action: '测试' })).resolves.toBe(
      false
    )
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('无 resync 时提示结果未确认，不冒充确定失败', async () => {
    await expect(
      handleUnknownWriteOutcome(writeTimeout(), { action: '导出曲库备份' })
    ).resolves.toBe(true)
    expect(toast.warning).toHaveBeenCalledWith('导出曲库备份结果未确认', {
      description: '操作可能已生效，请刷新后核对。',
      duration: 7000,
    })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('有 resync 时先等待真源刷新完成，再提示已刷新最新数据', async () => {
    let resolveResync!: () => void
    const resync = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveResync = resolve
        })
    )
    const task = handleUnknownWriteOutcome(writeTimeout(), {
      action: '恢复曲库备份',
      resync,
    })
    await Promise.resolve()
    expect(resync).toHaveBeenCalledTimes(1)
    expect(toast.warning).not.toHaveBeenCalled()

    resolveResync()
    await expect(task).resolves.toBe(true)
    expect(toast.warning).toHaveBeenCalledWith('恢复曲库备份结果未确认', {
      description: '操作可能已生效，已刷新最新数据，请核对。',
      duration: 7000,
    })
  })

  it('resync 失败仍返回 true，并提示用户手动刷新核对', async () => {
    const resync = vi.fn().mockRejectedValue(new Error('offline'))
    await expect(
      handleUnknownWriteOutcome(writeTimeout(), { action: '恢复曲库备份', resync })
    ).resolves.toBe(true)
    expect(toast.warning).toHaveBeenCalledWith('恢复曲库备份结果未确认', {
      description: '操作可能已生效，但自动刷新失败，请手动刷新核对。',
      duration: 7000,
    })
  })
})
