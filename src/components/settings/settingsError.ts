import { toast } from 'sonner'
import { reportFrontendError } from '../../utils/diagnostics'

/**
 * 设置类操作失败统一出口：保留动作级文案与原始错误详情，只弹一条 toast，并照常上报诊断日志。
 */
export function handleSettingsError(error: unknown, context: string, fallback: string): void {
  const message = error instanceof Error ? error.message.trim() : ''
  console.error(`[${context}]`, error)
  reportFrontendError(context, error)
  toast.error(message && message !== fallback ? `${fallback}：${message}` : fallback)
}
