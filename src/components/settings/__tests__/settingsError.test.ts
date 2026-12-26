import { describe, it, expect, vi, beforeEach } from 'vitest'

const { toastError, reportFrontendError } = vi.hoisted(() => ({
  toastError: vi.fn(),
  reportFrontendError: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('../../../utils/diagnostics', () => ({ reportFrontendError }))

import { handleSettingsError } from '../settingsError'

describe('handleSettingsError', () => {
  beforeEach(() => {
    toastError.mockClear()
    reportFrontendError.mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('一次失败只弹一条包含动作文案与原始错误详情的 toast，并上报诊断日志', () => {
    const error = new Error('磁盘已满')
    handleSettingsError(error, '导出诊断信息', '导出诊断信息失败')
    expect(toastError).toHaveBeenCalledTimes(1)
    expect(toastError).toHaveBeenCalledWith('导出诊断信息失败：磁盘已满')
    expect(reportFrontendError).toHaveBeenCalledWith('导出诊断信息', error)
  })

  it('错误信息为空或与动作文案相同时只展示动作文案', () => {
    handleSettingsError(new Error(''), '清空日志', '清空失败')
    expect(toastError).toHaveBeenLastCalledWith('清空失败')
    handleSettingsError(new Error('清空失败'), '清空日志', '清空失败')
    expect(toastError).toHaveBeenLastCalledWith('清空失败')
  })
})
