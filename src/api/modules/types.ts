import { invokeRaw } from '../core'
import type { Song } from '../../types'

export type { Song }

// 从 ts-rs 自动生成的类型重新导出（与后端 Rust 结构体保持一致）
// 运行 `npm run gen:types` 重新生成
export type { AppLog } from '../../types/generated/AppLog'
export type { PlayHistory } from '../../types/generated/PlayHistory'
export type { SongFileInfo } from '../../types/generated/SongFileInfo'
export type { DropImportResult } from '../../types/generated/DropImportResult'
export type { M3uImportResult } from '../../types/generated/M3uImportResult'
export type { RefreshSummary } from '../../types/generated/RefreshSummary'

// 扫描统计（后端 ScanSummary：只含计数，不再回传整库歌曲/封面）
import type { ScanSummary } from '../../types/generated/ScanSummary'
export type ScanFolderResult = ScanSummary

// 以下为前端独有类型，后端无对应结构体
export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
}

export interface LyricSource {
  type: 'embedded' | 'external' | 'none'
  content: string
  /** 外挂翻译文件原文（如 song.trans.lrc / song.zh.lrc）；无翻译文件时缺省/为 null */
  translation?: string | null
  /** 来源细分类：library = JlocalData/lyrics、sidecar = 音频同目录 .lrc、embedded = 内嵌歌词 */
  origin?: 'library' | 'sidecar' | 'embedded' | null
  /** 外挂歌词文件路径；内嵌歌词缺省/为 null */
  source_path?: string | null
  /** 歌词未加载时的可见原因（如超过 1 MB 上限）；正常歌词缺省/为 null */
  notice?: string | null
}

/** 封面原图磁盘缓存占用（后端 CoverCacheStats，camelCase 序列化） */
export interface CoverCacheStats {
  fileCount: number
  totalBytes: number
}

/**
 * 统一的 invoke 封装：自动处理 ApiResponse 的 success 校验和错误抛出。
 * 消除各模块中重复的 `if (!response.success) throw new Error(response.error)` 模式。
 *
 * 超时策略区分读写（#209）：
 * - 读命令：默认 15 秒超时（长耗时读操作可传更大 timeout）。
 * - 写命令：默认不设前端超时，等待后端真实完成/失败，避免前端先拒绝而本地回滚、
 *   后端继续提交造成状态分叉；只有显式传入 timeoutMs 时才兜底超时，且抛出的
 *   `InvokeTimeoutError.outcomeUnknown = true` 提示调用方结果可能已提交。
 */
export const DEFAULT_INVOKE_TIMEOUT_MS = 15_000

export interface InvokeApiOptions {
  /** 未传时：读命令用 DEFAULT_INVOKE_TIMEOUT_MS，写命令不设前端超时 */
  timeoutMs?: number
  /** 命令语义：读（默认）或写（不设默认超时） */
  mode?: 'read' | 'write'
}

export class InvokeTimeoutError extends Error {
  readonly command: string
  readonly timeoutMs: number
  readonly mode: 'read' | 'write'
  /** 写命令超时时，后端可能已经完成提交，调用方应重新拉取真源而不是直接回滚 */
  readonly outcomeUnknown: boolean

  constructor(command: string, timeoutMs: number, mode: 'read' | 'write') {
    super(
      mode === 'write'
        ? `操作超时（结果可能已提交，请刷新确认）: ${command} (${timeoutMs / 1000}s)`
        : `操作超时: ${command} (${timeoutMs / 1000}s)`
    )
    this.name = 'InvokeTimeoutError'
    this.command = command
    this.timeoutMs = timeoutMs
    this.mode = mode
    this.outcomeUnknown = mode === 'write'
  }
}

function normalizeInvokeOptions(timeoutOrOptions?: number | InvokeApiOptions): {
  timeoutMs: number | undefined
  mode: 'read' | 'write'
} {
  if (typeof timeoutOrOptions === 'number') {
    return { timeoutMs: timeoutOrOptions, mode: 'read' }
  }
  return {
    timeoutMs: timeoutOrOptions?.timeoutMs,
    mode: timeoutOrOptions?.mode ?? 'read',
  }
}

export async function invokeApi<T>(
  cmd: string,
  args?: Record<string, unknown>,
  timeoutOrOptions?: number | InvokeApiOptions
): Promise<T> {
  const { timeoutMs, mode } = normalizeInvokeOptions(timeoutOrOptions)
  // 写命令默认不设前端超时：等待后端真实结果，避免“前端已回滚、后端已提交”
  const effectiveTimeout = timeoutMs ?? (mode === 'read' ? DEFAULT_INVOKE_TIMEOUT_MS : undefined)

  // 保存 timer id，Promise resolve 后 clearTimeout 清理，避免每次成功调用残留定时器
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const request = invokeRaw<ApiResponse<T>>(cmd, args)
    const response =
      effectiveTimeout === undefined
        ? await request
        : await Promise.race([
            request,
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new InvokeTimeoutError(cmd, effectiveTimeout, mode)),
                effectiveTimeout
              )
            }),
          ])
    if (!response.success) {
      throw new Error(response.error || `操作失败: ${cmd} 返回未知错误`)
    }
    if (response.data === undefined) {
      throw new Error(`操作失败: ${cmd} 返回数据为空`)
    }
    return response.data
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** 写命令入口：默认等待后端完成（不设前端超时）；传入 timeoutMs 时超时会标记 outcomeUnknown */
export function invokeWriteApi<T>(
  cmd: string,
  args?: Record<string, unknown>,
  timeoutMs?: number
): Promise<T> {
  return invokeApi<T>(cmd, args, { mode: 'write', timeoutMs })
}
