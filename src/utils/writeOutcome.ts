import { toast } from 'sonner'
import { InvokeTimeoutError } from '../api/modules/types'
import { reportFrontendError } from './diagnostics'

export interface HandleUnknownWriteOutcomeOptions {
  /** 操作名称，用于提示与日志，例如「恢复曲库备份」 */
  action: string
  /** 超时后重新拉取后端真源；失败不会抛出，只提示用户手动刷新 */
  resync?: () => Promise<void> | void
}

/** 是否为「写命令前端超时、后端结果未知」：调用方不能按普通失败直接回滚或断言失败 */
export function isUnknownWriteOutcome(error: unknown): error is InvokeTimeoutError {
  if (error instanceof InvokeTimeoutError) return error.outcomeUnknown
  // 兼容模块重载/跨 bundle 同名错误：按结构化字段识别，不只依赖 instanceof
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { name?: unknown; outcomeUnknown?: unknown; mode?: unknown }
  return (
    candidate.name === 'InvokeTimeoutError' &&
    candidate.outcomeUnknown === true &&
    candidate.mode === 'write'
  )
}

/**
 * 统一处理写命令超时（outcomeUnknown）：
 * - 上报诊断日志，不把「结果未知」伪装成确定失败；
 * - 可选执行 resync 重新拉取后端真源，让本地状态跟随后端实际结果；
 * - 用 warning toast 告知「结果未确认」，而不是 error toast 误导用户重试（重试可能重复提交）。
 *
 * @returns true 表示该错误已按 unknown outcome 处理，调用方应停止后续失败分支
 */
export async function handleUnknownWriteOutcome(
  error: unknown,
  options: HandleUnknownWriteOutcomeOptions
): Promise<boolean> {
  if (!isUnknownWriteOutcome(error)) return false

  reportFrontendError(options.action, error, '写命令前端超时，结果可能已提交；按真源重新同步')
  let resynced = false
  if (options.resync) {
    try {
      await options.resync()
      resynced = true
    } catch (resyncError) {
      reportFrontendError(options.action, resyncError, '写命令超时后的重新同步失败')
    }
  }

  const description = options.resync
    ? resynced
      ? '操作可能已生效，已刷新最新数据，请核对。'
      : '操作可能已生效，但自动刷新失败，请手动刷新核对。'
    : '操作可能已生效，请刷新后核对。'
  toast.warning(`${options.action}结果未确认`, { description, duration: 7000 })
  return true
}
