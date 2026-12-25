/**
 * 统一本地持久化读写入口。
 *
 * 封装 localStorage / sessionStorage：读取在存储不可用（SSR、隐私模式）时静默降级，
 * JSON 坏值回退调用方默认值；写入返回是否成功，失败时上报日志并限流提示一次，
 * 避免配额满/隐私模式导致关键偏好（语言、歌词偏移等）丢保存却完全无感知。
 */

import { toast } from 'sonner'
import { reportFrontendLog } from './diagnostics'

type StorageKind = 'local' | 'session'

const WRITE_FAILURE_NOTIFY_INTERVAL_MS = 30_000
let lastWriteFailureNotifyAt = 0

function notifyWriteFailure(kind: StorageKind, key: string, reason: string): void {
  const now = Date.now()
  if (now - lastWriteFailureNotifyAt < WRITE_FAILURE_NOTIFY_INTERVAL_MS) return
  lastWriteFailureNotifyAt = now
  reportFrontendLog('WARN', '本地存储写入失败', `${kind}:${key} (${reason})`)
  toast.warning('本地偏好保存失败：存储空间不足或不可用', { id: 'storage-write-failure' })
}

/** 仅供单测重置限流状态 */
export function resetStorageFailureNotificationForTests(): void {
  lastWriteFailureNotifyAt = 0
}

function resolveStorage(kind: StorageKind): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    const storage = kind === 'local' ? window.localStorage : window.sessionStorage
    return storage ?? null
  } catch {
    return null
  }
}

/** 读取原始字符串；不存在或存储不可用返回 null（与直连 getItem 语义一致） */
export function readStorageString(kind: StorageKind, key: string): string | null {
  try {
    return resolveStorage(kind)?.getItem(key) ?? null
  } catch {
    return null
  }
}

/** 写入原始字符串；返回是否确实写入（存储不可用 / 配额满时返回 false 并提示） */
export function writeStorageString(kind: StorageKind, key: string, value: string): boolean {
  try {
    const storage = resolveStorage(kind)
    if (!storage) {
      notifyWriteFailure(kind, key, 'storage unavailable')
      return false
    }
    storage.setItem(key, value)
    return true
  } catch (error) {
    notifyWriteFailure(kind, key, error instanceof Error ? error.message : String(error))
    return false
  }
}

/** 读取 JSON；缺失或坏 JSON 回退 fallback */
export function readStorageJSON<T>(kind: StorageKind, key: string, fallback: T): T {
  const raw = readStorageString(kind, key)
  if (raw === null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** 写入 JSON；序列化失败或底层写入失败时返回 false（不会静默假装成功） */
export function writeStorageJSON(kind: StorageKind, key: string, value: unknown): boolean {
  let raw: string | undefined
  try {
    raw = JSON.stringify(value)
  } catch (error) {
    notifyWriteFailure(kind, key, error instanceof Error ? error.message : String(error))
    return false
  }
  if (raw === undefined) {
    notifyWriteFailure(kind, key, 'value not JSON-serializable')
    return false
  }
  return writeStorageString(kind, key, raw)
}

/** 删除条目；存储不可用时静默忽略 */
export function removeStorageItem(kind: StorageKind, key: string): void {
  try {
    resolveStorage(kind)?.removeItem(key)
  } catch {
    // ignore
  }
}
