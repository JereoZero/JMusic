import { create } from 'zustand'
import { readStorageJSON, writeStorageJSON } from '../utils/storage'
import {
  formatOperationLogLine,
  type OperationLog,
  type OperationLogLevel,
} from '../utils/logFormat'

export type { OperationLog, OperationLogLevel }

/** 操作日志上限（与 Rust 系统日志缓冲 500 条对齐） */
export const MAX_OPERATION_LOGS = 500
/** 本地持久化 key：保留最近操作，重启/升级后仍可排查 */
export const OPERATION_LOG_STORAGE_KEY = 'jlocal-operation-logs'

export type OperationLogFieldValue = string | number | boolean | null | undefined

export interface OperationLogMeta {
  level?: OperationLogLevel
  /** 结构化上下文：自动转成字符串，跳过 null/undefined */
  fields?: Record<string, OperationLogFieldValue>
  durationMs?: number
}

interface OperationLogStore {
  logs: OperationLog[]
  log: (action: string, detail?: string, error?: string, meta?: OperationLogMeta) => void
  clear: () => void
  getAll: () => string[]
}

let nextOperationLogId = 1

function normalizeFields(
  fields: Record<string, OperationLogFieldValue> | undefined
): Record<string, string> | undefined {
  if (!fields) return undefined
  const normalized: Record<string, string> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) continue
    if (typeof value === 'string') {
      if (value.length === 0) continue
      normalized[key] = value.length > 500 ? `${value.slice(0, 500)}…` : value
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      normalized[key] = String(value)
    }
  }
  return Object.keys(normalized).length > 0 ? normalized : undefined
}

function sanitizePersistedLogs(value: unknown): OperationLog[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(
      (item): item is OperationLog =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as OperationLog).id === 'string' &&
        typeof (item as OperationLog).createdAt === 'string' &&
        typeof (item as OperationLog).action === 'string'
    )
    .slice(-MAX_OPERATION_LOGS)
}

function loadPersistedLogs(): OperationLog[] {
  return sanitizePersistedLogs(readStorageJSON<unknown>('local', OPERATION_LOG_STORAGE_KEY, []))
}

function persistLogs(logs: OperationLog[]): void {
  writeStorageJSON('local', OPERATION_LOG_STORAGE_KEY, logs)
}

function createOperationLog(
  action: string,
  detail?: string,
  error?: string,
  meta?: OperationLogMeta
): OperationLog {
  const level: OperationLogLevel = meta?.level ?? (error ? 'error' : 'info')
  const fields = normalizeFields(meta?.fields)
  const durationMs =
    typeof meta?.durationMs === 'number' && Number.isFinite(meta.durationMs) && meta.durationMs >= 0
      ? Math.round(meta.durationMs)
      : undefined
  return {
    id: `op-${Date.now()}-${nextOperationLogId++}`,
    createdAt: new Date().toISOString(),
    level,
    action,
    detail,
    error,
    ...(fields ? { fields } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
  }
}

export const useOperationLogStore = create<OperationLogStore>((set, get) => ({
  logs: loadPersistedLogs(),

  log: (action, detail, error, meta) => {
    const entry = createOperationLog(action, detail, error, meta)
    set((state) => {
      const logs = [...state.logs.slice(-(MAX_OPERATION_LOGS - 1)), entry]
      persistLogs(logs)
      return { logs }
    })
    // 操作错误只保存在操作日志（与系统日志统一时间线展示/导出），不再镜像到
    // reportFrontendLog 的 `[操作失败]` 系统日志，避免同一错误重复出现。
  },

  clear: () => {
    set({ logs: [] })
    persistLogs([])
  },

  getAll: () => {
    return get().logs.map(formatOperationLogLine)
  },
}))
