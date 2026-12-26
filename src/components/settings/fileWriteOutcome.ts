import { toast } from 'sonner'
import { reportFrontendError } from '../../utils/diagnostics'
import { isUnknownWriteOutcome } from '../../utils/writeOutcome'

/**
 * 文件/导出类写命令超时（结果未知）的专用提示：没有可刷新页面，直接提示检查目标位置。
 * 不修改 D5 通用 writeOutcome 工具，避免跨域；非超时错误返回 false 由调用方按普通失败处理。
 */
export function handleFileExportUnknownOutcome(
  error: unknown,
  action: string,
  fileLocationHint: string
): boolean {
  if (!isUnknownWriteOutcome(error)) return false
  reportFrontendError(action, error, '写命令前端超时，结果可能已提交；文件导出需检查目标位置')
  toast.warning(`${action}结果未确认`, {
    description: `操作可能已生效，${fileLocationHint}，不要立即重复导出。`,
    duration: 7000,
  })
  return true
}
