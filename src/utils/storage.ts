/**
 * 统一本地持久化读写入口。
 *
 * 封装 localStorage / sessionStorage：存储不可用（SSR、隐私模式、配额满）时静默降级，
 * JSON 坏值回退调用方默认值。不引入异步写或延迟写，读写时序与原直连实现一致。
 */

type StorageKind = 'local' | 'session'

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

/** 写入原始字符串；存储不可用 / 配额满时静默降级 */
export function writeStorageString(kind: StorageKind, key: string, value: string): void {
  try {
    resolveStorage(kind)?.setItem(key, value)
  } catch {
    // 与既有各点一致：静默忽略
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

/** 写入 JSON（序列化失败时由 writeStorageString 的静默降级兜底） */
export function writeStorageJSON(kind: StorageKind, key: string, value: unknown): void {
  writeStorageString(kind, key, JSON.stringify(value))
}

/** 删除条目；存储不可用时静默忽略 */
export function removeStorageItem(kind: StorageKind, key: string): void {
  try {
    resolveStorage(kind)?.removeItem(key)
  } catch {
    // ignore
  }
}
