import { describe, it, expect, vi, beforeEach } from 'vitest'
import { InvokeTimeoutError } from '../../../api/modules/types'

const { toastWarning, reportFrontendError } = vi.hoisted(() => ({
  toastWarning: vi.fn(),
  reportFrontendError: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { warning: toastWarning } }))
vi.mock('../../../utils/diagnostics', () => ({ reportFrontendError }))

import { handleFileExportUnknownOutcome } from '../fileWriteOutcome'

describe('handleFileExportUnknownOutcome', () => {
  beforeEach(() => {
    toastWarning.mockClear()
    reportFrontendError.mockClear()
  })

  it('普通错误返回 false，不弹结果未知提示', () => {
    expect(handleFileExportUnknownOutcome(new Error('失败'), '导出诊断信息', '检查桌面')).toBe(
      false
    )
    expect(toastWarning).not.toHaveBeenCalled()
  })

  it('写超时结果未知时提示检查导出文件位置并避免立即重复导出', () => {
    const error = new InvokeTimeoutError('export_diagnostics', 20_000, 'write')
    expect(
      handleFileExportUnknownOutcome(error, '导出诊断信息', '请检查桌面是否已生成诊断文件')
    ).toBe(true)
    expect(toastWarning).toHaveBeenCalledWith('导出诊断信息结果未确认', {
      description: '操作可能已生效，请检查桌面是否已生成诊断文件，不要立即重复导出。',
      duration: 7000,
    })
    expect(reportFrontendError).toHaveBeenCalledWith(
      '导出诊断信息',
      error,
      '写命令前端超时，结果可能已提交；文件导出需检查目标位置'
    )
  })
})
