import { create } from 'zustand'
import {
  formatOperationLogLine,
  type OperationLog,
  type OperationLogLevel,
} from '../utils/logFormat'

export type { OperationLog, OperationLogLevel }

interface OperationLogStore {
  logs: OperationLog[]
  log: (action: string, detail?: string, error?: string) => void
  clear: () => void
  getAll: () => string[]
}

let nextOperationLogId = 1

function createOperationLog(action: string, detail?: string, error?: string): OperationLog {
  const level: OperationLogLevel = error ? 'error' : 'info'
  return {
    id: `op-${nextOperationLogId++}`,
    createdAt: new Date().toISOString(),
    level,
    action,
    detail,
    error,
  }
}

export const useOperationLogStore = create<OperationLogStore>((set, get) => ({
  logs: [],

  log: (action, detail, error) => {
    const entry = createOperationLog(action, detail, error)
    set((state) => ({
      logs: [...state.logs.slice(-199), entry],
    }))
    // 操作错误只保存在操作日志（与系统日志统一时间线展示/导出），不再镜像到
    // reportFrontendLog 的 `[操作失败]` 系统日志，避免同一错误重复出现。
  },

  clear: () => {
    set({ logs: [] })
  },

  getAll: () => {
    return get().logs.map(formatOperationLogLine)
  },
}))
