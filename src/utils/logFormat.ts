export type OperationLogLevel = 'info' | 'warn' | 'error'

/** 前端操作日志（按时间顺序保存，最多 500 条；持久化到本地，重启后仍可排查） */
export interface OperationLog {
  /** 稳定唯一 id，用于列表 key 与复制/导出定位 */
  id: string
  /** 完整时间（ISO 字符串；展示时格式化为本地日期时间） */
  createdAt: string
  level: OperationLogLevel
  action: string
  detail?: string
  error?: string
  /** 结构化上下文：目标对象、参数 from/to、结果等，统一转为字符串展示与导出 */
  fields?: Record<string, string>
  /** 操作耗时（毫秒）；仅异步操作耗时明显时填写 */
  durationMs?: number
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function pad3(value: number): string {
  return String(value).padStart(3, '0')
}

/** 将任意可解析时间格式化为完整本地日期时间 `YYYY-MM-DD HH:mm:ss.SSS` */
export function formatLogDateTime(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value : ''
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}.${pad3(date.getMilliseconds())}`
}

function formatLogDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) return ''
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`
  return `${(durationMs / 1000).toFixed(2)}s`
}

function formatFieldsText(fields: Record<string, string>): string {
  return Object.entries(fields)
    .map(([key, value]) => `${key}=${value}`)
    .join(', ')
}

/** 操作日志单行文本（随完整诊断报告一起复制到剪贴板） */
export function formatOperationLogLine(log: OperationLog): string {
  const parts = [
    `[${formatLogDateTime(log.createdAt)}]`,
    '[操作]',
    `[${(log.level || 'info').trim().toUpperCase()}]`,
  ]
  if (log.action) parts.push(`[${log.action}]`)
  if (log.detail) parts.push(log.detail)
  let line = parts.join(' ')
  if (log.fields && Object.keys(log.fields).length > 0) {
    line += ` [字段: ${formatFieldsText(log.fields)}]`
  }
  if (
    typeof log.durationMs === 'number' &&
    Number.isFinite(log.durationMs) &&
    log.durationMs >= 0
  ) {
    line += ` [耗时: ${formatLogDuration(log.durationMs)}]`
  }
  if (log.error) line += ` [错误: ${log.error}]`
  return line
}
