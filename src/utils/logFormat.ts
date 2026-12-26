import type { AppLog } from '../api/modules/types'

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

export type UnifiedLogSource = 'system' | 'operation'

export interface UnifiedLogEntry {
  id: string
  source: UnifiedLogSource
  createdAt: string
  timestampMs: number
  /** 统一大写级别：INFO / WARN / ERROR / DEBUG / TRACE / PANIC */
  level: string
  /** 系统日志 target，或操作日志 action */
  context: string
  /** 系统日志 message，或操作日志 detail */
  message: string
  error?: string
  /** 系统 tracing 结构化字段或操作日志结构化上下文 */
  fields?: Record<string, string>
  /** 操作耗时（毫秒） */
  durationMs?: number
}

export type UnifiedLogLevelFilter = 'all' | 'info' | 'warn' | 'error' | 'debug'
export type UnifiedLogSourceFilter = 'all' | 'system' | 'operation'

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

/** 解析时间戳；兼容无时区的 `YYYY-MM-DD HH:mm:ss(.SSS)`（按本地时间）与 ISO UTC 字符串 */
export function parseLogTimestamp(value: string): number {
  if (!value) return 0
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(value)
    ? value.replace(' ', 'T')
    : value
  const time = Date.parse(normalized)
  return Number.isNaN(time) ? 0 : time
}

export function normalizeLogLevel(level: string): string {
  return level.trim().toUpperCase() || 'INFO'
}

export function formatLogDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) return ''
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`
  return `${(durationMs / 1000).toFixed(2)}s`
}

function hasFields(
  fields: Record<string, string> | null | undefined
): fields is Record<string, string> {
  return !!fields && Object.keys(fields).length > 0
}

/** 过滤 ts-rs 生成的可选值映射中的 undefined，统一为 Record<string, string> */
function compactOptionalFields(
  fields: Record<string, string | undefined> | null | undefined
): Record<string, string> | undefined {
  if (!fields) return undefined
  const entries = Object.entries(fields).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string'
  )
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

function formatFieldsText(fields: Record<string, string>): string {
  return Object.entries(fields)
    .map(([key, value]) => `${key}=${value}`)
    .join(', ')
}

/** 操作日志统一文本行：与统一时间线共用同一格式（日期时间+毫秒 + 来源 + 级别 + 动作/详情/字段/耗时/错误） */
export function formatOperationLogLine(log: OperationLog): string {
  return formatUnifiedLogLine(operationLogToUnified(log))
}

export function systemLogToUnified(log: AppLog): UnifiedLogEntry {
  return {
    id: `system-${log.id}`,
    source: 'system',
    createdAt: log.created_at,
    timestampMs: parseLogTimestamp(log.created_at),
    level: normalizeLogLevel(log.level),
    context: log.target ?? '',
    message: log.message,
    fields: compactOptionalFields(log.fields),
  }
}

export function operationLogToUnified(log: OperationLog): UnifiedLogEntry {
  return {
    id: `operation-${log.id}`,
    source: 'operation',
    createdAt: log.createdAt,
    timestampMs: parseLogTimestamp(log.createdAt),
    level: normalizeLogLevel(log.level),
    context: log.action,
    message: log.detail ?? '',
    error: log.error,
    fields: compactOptionalFields(log.fields),
    durationMs: log.durationMs,
  }
}

/** 合并系统日志与操作日志为统一时间线：时间倒序，支持来源筛选与级别筛选 */
export function mergeLogTimeline(
  systemLogs: AppLog[],
  operationLogs: OperationLog[],
  sourceFilter: UnifiedLogSourceFilter = 'all',
  levelFilter: UnifiedLogLevelFilter = 'all'
): UnifiedLogEntry[] {
  if (sourceFilter === 'operation' && levelFilter === 'all') {
    return operationLogs
      .map(operationLogToUnified)
      .sort(
        (a, b) =>
          b.timestampMs - a.timestampMs || b.id.localeCompare(a.id, undefined, { numeric: true })
      )
  }
  const entries = [
    ...(sourceFilter === 'operation' ? [] : systemLogs.map(systemLogToUnified)),
    ...(sourceFilter === 'system' ? [] : operationLogs.map(operationLogToUnified)),
  ]
  const targetLevel = levelFilter === 'all' ? null : levelFilter.toUpperCase()
  return entries
    .filter((entry) => !targetLevel || entry.level === targetLevel)
    .sort(
      (a, b) =>
        b.timestampMs - a.timestampMs || b.id.localeCompare(a.id, undefined, { numeric: true })
    )
}

/** 关键词搜索：在动作/目标、消息、错误、结构化字段中不区分大小写匹配 */
export function filterUnifiedLogs(entries: UnifiedLogEntry[], query: string): UnifiedLogEntry[] {
  const keyword = query.trim().toLowerCase()
  if (!keyword) return entries
  return entries.filter((entry) => {
    const haystack = [
      entry.level,
      entry.context,
      entry.message,
      entry.error ?? '',
      entry.source === 'system' ? '系统' : '操作',
      entry.fields ? formatFieldsText(entry.fields) : '',
    ]
      .join('\n')
      .toLowerCase()
    return haystack.includes(keyword)
  })
}

/** 统一时间线单行文本（复制/导出共用格式） */
export function formatUnifiedLogLine(entry: UnifiedLogEntry): string {
  const parts = [
    `[${formatLogDateTime(entry.createdAt)}]`,
    `[${entry.source === 'system' ? '系统' : '操作'}]`,
    `[${entry.level}]`,
  ]
  if (entry.context) parts.push(`[${entry.context}]`)
  if (entry.message) parts.push(entry.message)
  let line = parts.join(' ')
  if (hasFields(entry.fields)) line += ` [字段: ${formatFieldsText(entry.fields)}]`
  if (typeof entry.durationMs === 'number' && Number.isFinite(entry.durationMs)) {
    line += ` [耗时: ${formatLogDuration(entry.durationMs)}]`
  }
  if (entry.error) line += ` [错误: ${entry.error}]`
  return line
}

export function formatUnifiedLogsText(entries: UnifiedLogEntry[]): string {
  return entries.map(formatUnifiedLogLine).join('\n')
}
