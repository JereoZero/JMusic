import { isTauri } from '@tauri-apps/api/core'
import { invokeRaw } from '../api/core'

/**
 * 前端故障诊断上报：
 * - 把未捕获错误、ErrorBoundary 崩溃、操作失败写入后端持久化日志（jlocal.log）
 * - 走原生 invoke 而不是 invokeApi：静默失败、不弹 toast、不产生递归错误
 * - 带去重（2 秒内相同消息只报一次）和限流（每分钟最多 30 条），避免错误风暴刷屏
 */

const SAME_MESSAGE_WINDOW_MS = 2_000
const MAX_REPORTS_PER_MINUTE = 30
const MAX_MESSAGE_CHARS = 500
const MAX_DETAIL_CHARS = 8_000

let windowStart = 0
let windowCount = 0
let listenersInstalled = false
const recentMessages = new Map<string, number>()

function clip(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}…[truncated]`
}

/** 把任意 thrown 值转成可读字符串（含 stack） */
export function formatUnknownError(error: unknown): string {
  if (error instanceof Error) {
    const header = `${error.name}: ${error.message}`
    return error.stack ? `${header}\n${error.stack}` : header
  }
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

export type FrontendLogLevel = 'INFO' | 'WARN' | 'ERROR'

/** 上报一条前端日志到后端（持久化 + 内存日志）；在非 Tauri 环境下是空操作 */
export function reportFrontendLog(level: FrontendLogLevel, message: string, detail?: string): void {
  try {
    if (!isTauri()) return
    const now = Date.now()
    const key = `${level}|${message}|${(detail ?? '').slice(0, 200)}`
    const last = recentMessages.get(key)
    if (last !== undefined && now - last < SAME_MESSAGE_WINDOW_MS) return

    if (now - windowStart > 60_000) {
      windowStart = now
      windowCount = 0
    }
    if (windowCount >= MAX_REPORTS_PER_MINUTE) return

    recentMessages.set(key, now)
    if (recentMessages.size > 200) {
      for (const [k, t] of recentMessages) {
        if (now - t > 60_000) recentMessages.delete(k)
      }
    }
    windowCount += 1

    void invokeRaw('log_frontend', {
      level,
      message: clip(message, MAX_MESSAGE_CHARS),
      detail: detail ? clip(detail, MAX_DETAIL_CHARS) : undefined,
    }).catch(() => {})
  } catch {
    // 日志上报失败绝不能影响主流程
  }
}

export function reportFrontendError(context: string, error: unknown, extra?: string): void {
  const detail = [formatUnknownError(error), extra ? `附加信息: ${extra}` : '']
    .filter(Boolean)
    .join('\n')
  reportFrontendLog('ERROR', `[${context}]`, detail)
}

/** 安装全局 error / unhandledrejection 监听（幂等） */
export function installGlobalErrorReporting(): void {
  if (listenersInstalled || typeof window === 'undefined') return
  listenersInstalled = true

  window.addEventListener('error', (event) => {
    const location = event.filename
      ? `位置: ${event.filename}:${event.lineno}:${event.colno}`
      : undefined
    const error = event.error ?? event.message ?? '未知脚本错误'
    reportFrontendError('未捕获错误', error, location)
  })

  window.addEventListener('unhandledrejection', (event) => {
    reportFrontendError('未处理的 Promise 拒绝', event.reason)
  })
}

/** 仅供单测重置限流/去重状态 */
export function resetDiagnosticsStateForTests(): void {
  windowStart = 0
  windowCount = 0
  listenersInstalled = false
  recentMessages.clear()
}
